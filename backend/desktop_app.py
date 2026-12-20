"""Datum CAD — Native Windows Desktop Application Host (pywebview + Embedded FastAPI/OpenCASCADE).

Opens an instant native Edge WebView2 desktop window (no browser tabs, no console window),
starts the embedded OpenCASCADE FastAPI kernel on a background thread, and cleanly shuts
down when the desktop window is closed.
"""

from __future__ import annotations

import os
import socket
import sys
import threading
import time
import urllib.request
from pathlib import Path

# Ensure backend directory is on sys.path regardless of launch CWD
BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
os.chdir(str(BACKEND_DIR))

import webview  # noqa: E402


SPLASH_HTML = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%;
    background: linear-gradient(155deg, #f3f5f8 0%, #dfe6f0 100%);
    font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
    display: flex; align-items: center; justify-content: center;
    color: #141923; user-select: none; overflow: hidden;
  }
  .card {
    background: #ffffff; border: 1px solid #d5dce6; border-radius: 12px;
    padding: 36px 46px; box-shadow: 0 20px 50px rgba(15, 23, 42, 0.12);
    text-align: center; width: 380px;
  }
  .logo {
    width: 56px; height: 56px; margin: 0 auto 16px; border-radius: 12px;
    background: #2563eb; display: flex; align-items: center; justify-content: center;
    box-shadow: 0 8px 20px rgba(37, 99, 235, 0.35);
  }
  h1 { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.02em; }
  .sub { margin: 6px 0 22px; font-size: 12px; color: #5b667a; }
  .bar-bg {
    height: 5px; width: 100%; background: #e5eaf1; border-radius: 99px; overflow: hidden;
  }
  .bar-fill {
    height: 100%; width: 42%; background: #2563eb; border-radius: 99px;
    animation: slide 1.2s ease-in-out infinite;
  }
  @keyframes slide {
    0% { transform: translateX(-100%); }
    100% { transform: translateX(260%); }
  }
  .status {
    margin-top: 12px; font-family: Consolas, monospace; font-size: 11px; color: #2563eb;
  }
</style>
</head>
<body>
  <div class="card">
    <div class="logo">
      <svg width="30" height="30" viewBox="0 0 16 16" fill="none">
        <path d="M8 1.5L14 4.8V11.2L8 14.5L2 11.2V4.8L8 1.5Z" stroke="white" stroke-width="1.5" stroke-linejoin="round"/>
        <path d="M8 1.5V8M8 8L14 4.8M8 8L2 4.8" stroke="white" stroke-width="1.2"/>
      </svg>
    </div>
    <h1>Datum CAD</h1>
    <div class="sub">Parametric 3D CAD Suite · OpenCASCADE B-Rep Kernel</div>
    <div class="bar-bg"><div class="bar-fill"></div></div>
    <div class="status" id="st">Initializing OpenCASCADE Kernel…</div>
  </div>
</body>
</html>
"""


def _is_datum_running(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=0.7) as resp:
            if resp.status != 200:
                return False
            import json
            data = json.loads(resp.read().decode("utf-8"))
            return data.get("build") == "stage8-60fps"
    except Exception:
        return False


def _pick_port() -> tuple[int, bool]:
    """Always run a fresh embedded server on port 8000 if free, otherwise an ephemeral free port."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        if s.connect_ex(("127.0.0.1", 8000)) != 0:
            return 8000, True
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1]), True


def main() -> None:
    port, should_start = _pick_port()
    url = f"http://127.0.0.1:{port}/"
    server_holder: list = []

    def _run_server() -> None:
        import uvicorn
        from main import app

        cfg = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning")
        srv = uvicorn.Server(cfg)
        server_holder.append(srv)
        srv.run()

    def _boot_and_navigate(win: webview.Window) -> None:
        if should_start:
            t = threading.Thread(target=_run_server, daemon=True)
            t.start()
        # Wait until FastAPI + OpenCASCADE responds 200 OK
        for _ in range(180):
            if _is_datum_running(port):
                win.load_url(url)
                return
            time.sleep(0.25)

    def _on_closed() -> None:
        if server_holder:
            try:
                server_holder[0].should_exit = True
            except Exception:
                pass

    window = webview.create_window(
        title="Datum CAD — Parametric 3D Engineering Studio",
        html=SPLASH_HTML,
        width=1480,
        height=920,
        min_size=(1024, 680),
        resizable=True,
        background_color="#f3f5f8",
    )
    window.events.closed += _on_closed
    webview.start(_boot_and_navigate, window, gui="edgechromium")


if __name__ == "__main__":
    main()
