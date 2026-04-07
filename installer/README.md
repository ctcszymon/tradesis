## Windows installer

1. Build the frontend:
   `cd frontend && npm run build`
2. Install Python dependencies:
   `python -m pip install -r requirements.txt`
3. Build the desktop package and, if available, the installer:
   `powershell -ExecutionPolicy Bypass -File scripts/build_windows_package.ps1`

The packaged app starts the FastAPI server locally and opens the UI in the user's browser.
User data is stored in:
`%LOCALAPPDATA%\DeepView\storage`
