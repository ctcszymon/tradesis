import socket
import os
import sys
import threading
import time
import webbrowser
from pathlib import Path

import uvicorn


def _resolve_base_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
    return Path(__file__).resolve().parent


def _resolve_data_dir() -> Path:
    if getattr(sys, "frozen", False):
        local_app_data = Path(os.getenv("LOCALAPPDATA") or Path.home() / "AppData" / "Local")
        return local_app_data / "DeepView"
    return BASE_DIR


BASE_DIR = _resolve_base_dir()
DATA_DIR = _resolve_data_dir()
DATA_DIR.mkdir(parents=True, exist_ok=True)
os.environ["DEEPVIEW_BUNDLE_DIR"] = str(BASE_DIR)
os.environ["DEEPVIEW_STORAGE_DIR"] = str(DATA_DIR)
BACKEND_DIR = BASE_DIR / "backend"

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from env_loader import load_local_env  # noqa: E402


load_local_env(BASE_DIR)
from main import app  # noqa: E402


HOST = "127.0.0.1"
PORT = 8000


def _wait_for_server(host: str, port: int, timeout_seconds: float = 20.0) -> bool:
    deadline = time.time() + timeout_seconds
    while time.time() < deadline:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.settimeout(0.5)
            if sock.connect_ex((host, port)) == 0:
                return True
        time.sleep(0.25)
    return False


def _open_browser_when_ready():
    if _wait_for_server(HOST, PORT):
        webbrowser.open(f"http://{HOST}:{PORT}")


if __name__ == "__main__":
    threading.Thread(target=_open_browser_when_ready, daemon=True).start()
    uvicorn.run(app, host=HOST, port=PORT, log_level="info")
