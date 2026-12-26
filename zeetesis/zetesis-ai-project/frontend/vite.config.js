import { existsSync } from 'node:fs';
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

async function ensureBackendRunning() {
  const now = Date.now();
  if (now - lastSpawnAttempt < 5000) return;
  if (backendProc && !backendProc.killed) return;
  if (!existsSync(venvPython)) return;

  const open = await isPortOpen(8000);
  if (open) return;

  lastSpawnAttempt = now;
  console.log('[ZETESIS AI] Port 8000 offline — auto-starting FastAPI backend...');
  backendProc = spawn(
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
      stdio: 'ignore',
      windowsHide: true,
    }
  );
  backendProc.on('exit', () => {
    backendProc = null;
  });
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
              res.writeHead(503, { 'Content-Type': 'application/json' });
              res.end(
                JSON.stringify({
                  detail:
                    'Backend server on port 8000 is starting or reconnecting automatically...',
                })
              );
            }
          });
        },
      },
    },
  },
});
