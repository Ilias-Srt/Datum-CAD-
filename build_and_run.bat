@echo off
setlocal EnableDelayedExpansion
title Datum CAD - OpenCASCADE Parametric 3D CAD Suite

cd /d "%~dp0"
set "DEV_MODE=0"
if /I "%~1"=="--dev" set "DEV_MODE=1"

echo ============================================================
echo   Datum CAD - Desktop Parametric 3D CAD (OpenCASCADE)
echo ============================================================

REM 1. Ensure Python virtual environment exists and dependencies are installed
if not exist "backend\.venv\Scripts\python.exe" (
    echo [1/3] Creating Python virtual environment in backend\.venv...
    where py >nul 2>&1
    if !errorlevel! equ 0 (
        py -3.12 -m venv backend\.venv 2>nul || py -m venv backend\.venv
    ) else (
        python -m venv backend\.venv
    )
    if not exist "backend\.venv\Scripts\python.exe" (
        echo ERROR: Could not create Python virtual environment. Ensure Python 3.11+ is installed.
        pause
        exit /b 1
    )
    echo [1/3] Installing OpenCASCADE (cadquery) and backend requirements...
    backend\.venv\Scripts\python.exe -m pip install --upgrade pip
    backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
) else (
    echo [1/3] Using existing Python environment: backend\.venv
)

REM Ensure Node.js is on PATH if installed in standard Program Files location
if exist "C:\Program Files\nodejs\npm.cmd" (
    set "PATH=C:\Program Files\nodejs;%PATH%"
)

if "%DEV_MODE%"=="1" (
    echo [2/3] Starting in DEV mode (Backend :8000 + Vite HMR :5173)...
    start "Datum CAD Backend" /D "%~dp0backend" cmd /k ".venv\Scripts\python.exe -m uvicorn main:app --reload --host 127.0.0.1 --port 8000"
    if not exist "frontend\node_modules" (
        pushd frontend
        call npm.cmd install
        popd
    )
    start "" /B powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 60;$i++){try{$r=Invoke-WebRequest -Uri 'http://127.0.0.1:5173' -TimeoutSec 1 -UseBasicParsing; if($r.StatusCode -eq 200){Start-Process 'http://127.0.0.1:5173'; break}}catch{}; Start-Sleep -Milliseconds 500}"
    pushd frontend
    call npm.cmd run dev
    popd
    exit /b 0
)

REM 2. Build frontend production bundle if missing
if not exist "frontend\dist\index.html" (
    echo [2/3] Building frontend production bundle (frontend\dist)...
    pushd frontend
    if not exist "node_modules" call npm.cmd install
    call npm.cmd run build
    if !errorlevel! neq 0 (
        echo ERROR: Frontend build failed.
        popd
        pause
        exit /b 1
    )
    popd
) else (
    echo [2/3] Frontend production bundle ready: frontend\dist
)

REM 3. Check if Datum CAD is already running on port 8000
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:8000/api/health' -TimeoutSec 2 -UseBasicParsing; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
if %errorlevel% equ 0 (
    echo [3/3] Datum CAD is already running on http://127.0.0.1:8000 — opening browser!
    start "" "http://127.0.0.1:8000"
    timeout /t 2 /nobreak >nul
    exit /b 0
)

REM 4. Launch readiness watcher that opens browser the exact moment OCCT + FastAPI is ready
echo [3/3] Starting Datum CAD OpenCASCADE Kernel on http://127.0.0.1:8000 ...
echo       (Please wait ~6-8 seconds while OpenCASCADE initializes; browser opens automatically.)
start "" /B powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 90;$i++){try{$r=Invoke-WebRequest -Uri 'http://127.0.0.1:8000/api/health' -TimeoutSec 1 -UseBasicParsing; if($r.StatusCode -eq 200){Start-Process 'http://127.0.0.1:8000'; break}}catch{}; Start-Sleep -Milliseconds 500}"

cd /d "%~dp0backend"
.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000
if %errorlevel% neq 0 (
    echo.
    echo ERROR: Datum CAD server exited unexpectedly (code %errorlevel%).
    pause
)
