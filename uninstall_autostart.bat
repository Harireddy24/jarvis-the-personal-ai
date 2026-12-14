@echo off
setlocal
set "SHORTCUT_CMD=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\JARVIS_AutoStart.cmd"

if exist "%SHORTCUT_CMD%" (
  del /F /Q "%SHORTCUT_CMD%"
  echo Removed J.A.R.V.I.S. Windows startup entry.
) else (
  echo No J.A.R.V.I.S. Windows startup entry was found.
)

for /f "tokens=5" %%a in ('netstat -ano ^| findstr /R ":8000 .*LISTENING"') do taskkill /F /PID %%a >nul 2>&1
for /f "tokens=5" %%a in ('netstat -ano ^| findstr /R ":5173 .*LISTENING"') do taskkill /F /PID %%a >nul 2>&1

echo Stopped local J.A.R.V.I.S. servers.
pause
