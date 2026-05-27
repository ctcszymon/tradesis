# Uruchamia backend + serwowany front tak jak launch_deepview.py (DEEPVIEW_* + uvicorn main:app).
# Lokalnie bez argumentow: http://127.0.0.1:8000
# Przyklad VPS: .\scripts\run-stack.ps1 --host 0.0.0.0 --port 8000

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$env:DEEPVIEW_BUNDLE_DIR = $RepoRoot
$env:DEEPVIEW_STORAGE_DIR = $RepoRoot
$env:PYTHONPATH = (Join-Path $RepoRoot "backend")
Set-Location $RepoRoot

if ($args.Count -eq 0) {
  python -m uvicorn main:app --host 127.0.0.1 --port 8000
} else {
  python -m uvicorn main:app @args
}
