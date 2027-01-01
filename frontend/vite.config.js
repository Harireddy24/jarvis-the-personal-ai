import { existsSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const backendDir = path.join(repoRoot, 'backend');
const venvPython = path.join(
  backendDir,
  process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python'
);

let backendProc = null;
let lastSpawnAttempt = 0;
let backendStartPromise = null;
let consecutiveOwnedProcessFailures = 0;
let lastHealthWarning = 0;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isPortOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    socket.setTimeout(600);
    socket.on('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('error', () => {
      socket.destroy();
      resolve(false);
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

function probeBackendHealth() {
  return new Promise((resolve) => {
    let responseBody = '';
    const request = http.get('http://127.0.0.1:8000/api/health', (response) => {
      response.setEncoding('utf8');
      response.on('data', (chunk) => {
        responseBody += chunk;
        if (responseBody.length > 8192) request.destroy();
      });
      response.on('end', () => {
        try {
          const health = JSON.parse(responseBody);
          resolve({
            reachable: response.statusCode === 200,
            ready: response.statusCode === 200 && health.status === 'ok' && health.database_connected === true,
            databaseConnected: health.database_connected === true,
          });
        } catch {
          resolve({ reachable: false, ready: false, databaseConnected: false });
        }
      });
    });

    request.setTimeout(1500, () => request.destroy(new Error('Backend health check timed out.')));
    request.on('error', () => {
      resolve({ reachable: false, ready: false, databaseConnected: false });
    });
  });
}

async function ensureBackendRunning() {
  if (backendStartPromise) return backendStartPromise;

  backendStartPromise = (async () => {
    const health = await probeBackendHealth();
    if (health.ready) {
      consecutiveOwnedProcessFailures = 0;
      return true;
    }

    const now = Date.now();
    if (health.reachable) {
      if (!health.databaseConnected && now - lastHealthWarning > 30000) {
        lastHealthWarning = now;
        console.error(
          '[ZETESIS AI] Backend is responding on port 8000, but its database is unavailable. Check backend/.env and the database service.'
        );
      }
      return false;
    }

    if (backendProc && backendProc.exitCode === null && !backendProc.killed) {
      if (now - lastSpawnAttempt < 25000) return false;
      consecutiveOwnedProcessFailures += 1;
      if (consecutiveOwnedProcessFailures < 3) return false;
      console.warn('[ZETESIS AI] Owned backend process stopped responding; restarting that process.');
      backendProc.kill();
      backendProc = null;
      consecutiveOwnedProcessFailures = 0;
      await delay(500);
      if (await isPortOpen(8000)) return false;
    }

    if (await isPortOpen(8000)) {
      if (now - lastHealthWarning > 30000) {
        lastHealthWarning = now;
        console.error(
          '[ZETESIS AI] Port 8000 is occupied, but it is not the healthy ZETESIS API. Leaving the existing process untouched.'
        );
      }
      return false;
    }

    if (now - lastSpawnAttempt < 5000) return false;
    if (!existsSync(venvPython)) {
      if (now - lastHealthWarning > 30000) {
        lastHealthWarning = now;
        console.error(`[ZETESIS AI] Backend virtual environment not found: ${venvPython}`);
      }
      return false;
    }

    lastSpawnAttempt = now;
    console.log('[ZETESIS AI] Backend is not healthy — starting FastAPI on port 8000...');
    const child = spawn(
      venvPython,
      [
        '-m',
        'uvicorn',
        'app.main:app',
        '--app-dir',
        backendDir,
        '--host',
        '0.0.0.0',
        '--port',
        '8000',
        '--timeout-keep-alive',
        '65',
      ],
      {
        cwd: repoRoot,
        stdio: 'inherit',
        windowsHide: true,
      }
    );
    backendProc = child;
    child.on('error', (error) => {
      console.error(`[ZETESIS AI] Failed to start FastAPI: ${error.message}`);
    });
    child.on('exit', (code, signal) => {
      if (backendProc === child) backendProc = null;
      console.warn(
        `[ZETESIS AI] FastAPI exited (code=${code}, signal=${signal || 'none'}); the health monitor will retry.`
      );
    });

    for (let attempt = 0; attempt < 20; attempt += 1) {
      await delay(1000);
      const startupHealth = await probeBackendHealth();
      if (startupHealth.ready) {
        consecutiveOwnedProcessFailures = 0;
        console.log('[ZETESIS AI] FastAPI and its database are healthy on port 8000.');
        return true;
      }
      if (child.exitCode !== null) break;
    }

    console.error(
      '[ZETESIS AI] FastAPI did not become healthy. Check the backend startup logs and database configuration.'
    );
    return false;
  })().finally(() => {
    backendStartPromise = null;
  });

  return backendStartPromise;
}

function jarvisAutoBackendPlugin() {
  return {
    name: 'jarvis-auto-backend',
    configureServer(server) {
      const startupTimer = setTimeout(() => {
        ensureBackendRunning();
      }, 1500);
      const watchdog = setInterval(() => {
        ensureBackendRunning();
      }, 6000);

      server.httpServer?.on('close', () => {
        clearTimeout(startupTimer);
        clearInterval(watchdog);
        if (backendProc && !backendProc.killed) {
          backendProc.kill();
          backendProc = null;
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), jarvisAutoBackendPlugin()],
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        timeout: 120000,
        proxyTimeout: 120000,
        configure: (proxy) => {
          proxy.on('error', (_err, _req, res) => {
            ensureBackendRunning();
            if (res && !res.headersSent) {
              res.writeHead(503, {
                'Content-Type': 'application/json',
                'Retry-After': '1',
              });
              res.end(
                JSON.stringify({
                  detail:
                    'Backend health check failed. Automatic startup/reconnect is in progress; verify backend configuration if this persists.',
                })
              );
            }
          });
        },
      },
    },
  },
});
