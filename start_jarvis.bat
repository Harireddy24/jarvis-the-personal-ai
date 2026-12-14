@echo off
setlocal
echo Starting J.A.R.V.I.S. AI Personal Assistant (Auto-Recover Mode)...

cd /d "%~dp0"

REM Free ports 8000 and 5173 if stale processes exist
for /f "tokens=5" %%a in ('netstat -ano ^| findstr /R ":8000 .*LISTENING"') do taskkill /F /PID %%a >nul 2>&1
for /f "tokens=5" %%a in ('netstat -ano ^| findstr /R ":5173 .*LISTENING"') do taskkill /F /PID %%a >nul 2>&1

REM Start FastAPI in a self-restarting watchdog window (without --reload so SQLite writes never trigger restarts)
start "JARVIS Backend (Port 8000)" cmd /k "call ""%~dp0scripts\watchdog_loop.bat"" backend"

timeout /t 3 /nobreak >nul

REM Start Vite frontend dev server
start "JARVIS Frontend (Port 5173)" cmd /k "call ""%~dp0scripts\watchdog_loop.bat"" frontend"

timeout /t 3 /nobreak >nul
start http://localhost:5173

echo JARVIS is running at http://localhost:5173 (Backend: http://localhost:8000)
