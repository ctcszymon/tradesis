import os
import sys
from pathlib import Path


APP_NAME = "Manticore"


def get_bundle_base_dir() -> Path:
    bundle_override = os.getenv("DEEPVIEW_BUNDLE_DIR")
    if bundle_override:
        return Path(bundle_override)

    if getattr(sys, "frozen", False):
        return Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent.parent))

    return Path(__file__).resolve().parent.parent


def get_data_base_dir() -> Path:
    storage_override = os.getenv("DEEPVIEW_STORAGE_DIR")
    if storage_override:
        base_dir = Path(storage_override)
    elif getattr(sys, "frozen", False):
        local_app_data = Path(os.getenv("LOCALAPPDATA") or Path.home() / "AppData" / "Local")
        base_dir = local_app_data / APP_NAME
    else:
        base_dir = Path(__file__).resolve().parent.parent

    base_dir.mkdir(parents=True, exist_ok=True)
    return base_dir
