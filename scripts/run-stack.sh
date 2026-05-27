#!/usr/bin/env bash
# Uruchamia backend + serwowany front tak jak launch_deepview.py (DEEPVIEW_* + uvicorn main:app).
# Lokalnie bez argumentów: http://127.0.0.1:8000
# Na VPS: ./scripts/run-stack.sh --host 0.0.0.0 --port 8000

set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export DEEPVIEW_BUNDLE_DIR="$REPO_ROOT"
export DEEPVIEW_STORAGE_DIR="$REPO_ROOT"
export PYTHONPATH="$REPO_ROOT/backend"
cd "$REPO_ROOT"

if [[ $# -eq 0 ]]; then
  exec python3 -m uvicorn main:app --host 127.0.0.1 --port 8000
fi
exec python3 -m uvicorn main:app "$@"
