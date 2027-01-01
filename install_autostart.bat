@echo off
setlocal
cd /d "%~dp0"

set "VBS_PATH=%~dp0start_jarvis_silent.vbs"
set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "SHORTCUT_CMD=%STARTUP_DIR%\JARVIS_AutoStart.cmd"

echo Installing J.A.R.V.I.S. automatic Windows login startup...
if not exist "%STARTUP_DIR%" mkdir "%STARTUP_DIR%"
(
  echo @echo off
  echo start "" wscript.exe "%VBS_PATH%"
) > "%SHORTCUT_CMD%"

REM Free ports 8000 and 5173 if old IDE/manual instances are running so the watchdog owns them cleanly
for /f "tokens=5" %%a in ('netstat -ano ^| findstr /R ":8000 .*LISTENING"') do taskkill /F /PID %%a >nul 2>&1
for /f "tokens=5" %%a in ('netstat -ano ^| findstr /R ":5173 .*LISTENING"') do taskkill /F /PID %%a >nul 2>&1

echo Starting J.A.R.V.I.S. standalone background watchdog now...
start "" wscript.exe "%VBS_PATH%"

timeout /t 4 /nobreak >nul
if /i not "%~1"=="--no-pause" start http://localhost:5173

echo.
echo [OK] J.A.R.V.I.S. is installed in Windows Startup:
echo      %SHORTCUT_CMD%
echo      Ports 8000 (FastAPI) and 5173 (Vite) will auto-start on login and auto-recover if stopped.
if /i not "%~1"=="--no-pause" pause
