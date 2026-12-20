#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

DEV_MODE=0
if [[ "${1:-}" == "--dev" ]]; then
  DEV_MODE=1
fi

echo "============================================================"
echo "  Datum CAD - Desktop Parametric 3D CAD (OpenCASCADE)"
echo "============================================================"

if [[ ! -x "backend/.venv/bin/python" ]]; then
  echo "[1/3] Creating Python virtual environment in backend/.venv..."
  PYTHON_BIN="$(command -v python3.12 || command -v python3.11 || command -v python3)"
  "$PYTHON_BIN" -m venv backend/.venv
  backend/.venv/bin/python -m pip install --upgrade pip
  backend/.venv/bin/python -m pip install -r backend/requirements.txt
else
  echo "[1/3] Using existing Python environment: backend/.venv"
fi

open_browser() {
  local url="$1"
  if command -v open >/dev/null 2>&1; then
    open "$url" >/dev/null 2>&1 || true
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$url" >/dev/null 2>&1 || true
  fi
}

wait_and_open() {
  local url="$1"
  local probe="$2"
  for _ in $(seq 1 90); do
    if curl -fsS "$probe" >/dev/null 2>&1; then
      open_browser "$url"
      return 0
    fi
    sleep 0.5
  done
}

if [[ "$DEV_MODE" -eq 1 ]]; then
  echo "[2/3] Starting in DEV mode (Backend :8000 + Vite HMR :5173)..."
  (cd backend && .venv/bin/python -m uvicorn main:app --reload --host 127.0.0.1 --port 8000) &
  BACK_PID=$!
  trap 'kill "$BACK_PID" 2>/dev/null || true' EXIT
  cd frontend
  [[ -d node_modules ]] || npm install
  wait_and_open "http://127.0.0.1:5173" "http://127.0.0.1:5173" &
  npm run dev
  exit 0
fi

if [[ ! -f "frontend/dist/index.html" ]]; then
  echo "[2/3] Building frontend production bundle (frontend/dist)..."
  cd frontend
  [[ -d node_modules ]] || npm install
  npm run build
  cd "$ROOT_DIR"
else
  echo "[2/3] Frontend production bundle ready: frontend/dist"
fi

if curl -fsS "http://127.0.0.1:8000/api/health" >/dev/null 2>&1; then
  echo "[3/3] Datum CAD is already running on http://127.0.0.1:8000 — opening browser!"
  open_browser "http://127.0.0.1:8000"
  exit 0
fi

echo "[3/3] Starting Datum CAD OpenCASCADE Kernel on http://127.0.0.1:8000 ..."
wait_and_open "http://127.0.0.1:8000" "http://127.0.0.1:8000/api/health" &
cd backend
exec .venv/bin/python -m uvicorn main:app --host 127.0.0.1 --port 8000
