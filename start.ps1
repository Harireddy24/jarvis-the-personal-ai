$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $RootDir "backend"
$FrontendDir = Join-Path $RootDir "frontend"
$PythonExe = Join-Path $BackendDir ".venv\Scripts\python.exe"

if (-not (Test-Path $PythonExe)) {
    Write-Error "Backend virtual environment not found at $PythonExe. Run: cd backend; python -m venv .venv; .\.venv\Scripts\pip install -r requirements.txt"
}

Write-Host "Starting ZETESIS AI FastAPI backend on http://0.0.0.0:8000 ..." -ForegroundColor Cyan
$backendProc = Start-Process -FilePath $PythonExe `
    -ArgumentList "-m", "uvicorn", "app.main:app", "--reload", "--reload-dir", "app", "--host", "0.0.0.0", "--port", "8000", "--timeout-keep-alive", "65" `
    -WorkingDirectory $BackendDir `
    -PassThru

Start-Sleep -Seconds 2

try {
    Write-Host "Starting ZETESIS AI Vite frontend on http://localhost:5173 ..." -ForegroundColor Cyan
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
