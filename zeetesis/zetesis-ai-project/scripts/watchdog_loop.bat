@echo off
cd /d "%~dp0\.."
if "%~1"=="backend" goto backend_loop
if "%~1"=="frontend" goto frontend_loop
exit /b 1

:backend_loop
backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000 --timeout-keep-alive 65
echo [ZETESIS AI] Backend on port 8000 exited, restarting in 2s...
timeout /t 2 /nobreak >nul
goto backend_loop

:frontend_loop
call npm.cmd --prefix frontend run dev
echo [ZETESIS AI] Frontend on port 5173 exited, restarting in 2s...
timeout /t 2 /nobreak >nul
goto frontend_loop
