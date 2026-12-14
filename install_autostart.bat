@echo off
setlocal
cd /d "%~dp0"

set "VBS_PATH=%~dp0start_jarvis_silent.vbs"
set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "SHORTCUT_CMD=%STARTUP_DIR%\JARVIS_AutoStart.cmd"

echo Installing J.A.R.V.I.S. automatic Windows login startup...
(
  echo @echo off
  echo start "" wscript.exe "%VBS_PATH%"
) > "%SHORTCUT_CMD%"

echo Starting J.A.R.V.I.S. background watchdog now...
wscript.exe "%VBS_PATH%"

timeout /t 3 /nobreak >nul
start http://localhost:5173

echo.
echo [OK] J.A.R.V.I.S. will now start automatically on every Windows login
echo      and auto-restart FastAPI (port 8000) & Vite (port 5173) if stopped.
echo      Startup script created at: %SHORTCUT_CMD%
pause
