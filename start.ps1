$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $RootDir "backend"
$FrontendDir = Join-Path $RootDir "frontend"
$UvicornExe = Join-Path $BackendDir ".venv\Scripts\uvicorn.exe"

if (-not (Test-Path $UvicornExe)) {
    Write-Error "Backend virtual environment not found at $UvicornExe. Run: cd backend; python -m venv .venv; .\.venv\Scripts\pip install -r requirements.txt"
}

Write-Host "Starting JARVIS FastAPI backend on http://127.0.0.1:8000 ..." -ForegroundColor Cyan
$backendProc = Start-Process -FilePath $UvicornExe `
    -ArgumentList "app.main:app", "--reload", "--host", "0.0.0.0", "--port", "8000" `
    -WorkingDirectory $BackendDir `
    -PassThru

try {
    Write-Host "Starting JARVIS Vite frontend on http://localhost:5173 ..." -ForegroundColor Cyan
    Push-Location $FrontendDir
    npm.cmd run dev
}
finally {
    Pop-Location
    if ($backendProc -and -not $backendProc.HasExited) {
        Write-Host "Stopping FastAPI backend (PID $($backendProc.Id))..." -ForegroundColor Yellow
        Stop-Process -Id $backendProc.Id -Force -ErrorAction SilentlyContinue
    }
}
