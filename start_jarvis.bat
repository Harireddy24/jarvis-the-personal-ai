@echo off
echo Starting J.A.R.V.I.S. AI Personal Assistant...

cd /d "%~dp0"

start "JARVIS Backend (Port 8000)" cmd /k "backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --reload --host 0.0.0.0 --port 8000"
timeout /t 2 /nobreak >nul
start "JARVIS Frontend (Port 5173)" cmd /k "npm.cmd --prefix frontend run dev"
timeout /t 3 /nobreak >nul
start http://localhost:5173

echo JARVIS is running at http://localhost:5173
