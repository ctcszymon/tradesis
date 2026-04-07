$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$frontend = Join-Path $root "frontend"
$distRoot = Join-Path $root "dist"
$pyInstallerDist = Join-Path $distRoot "pyinstaller"

Write-Host "==> Building frontend"
Push-Location $frontend
cmd /c npm run build
Pop-Location

Write-Host "==> Installing Python dependencies"
python -m pip install -r (Join-Path $root "requirements.txt")

Write-Host "==> Building Windows desktop package"
python -m PyInstaller `
  --noconfirm `
  --clean `
  --onedir `
  --windowed `
  --name DeepView `
  --distpath $pyInstallerDist `
  --workpath (Join-Path $distRoot "build") `
  --specpath $distRoot `
  --add-data "$root\backend;backend" `
  --add-data "$root\frontend\dist;frontend\dist" `
  $root\launch_deepview.py

Write-Host "==> Package ready at $pyInstallerDist\\DeepView"
if (Get-Command iscc -ErrorAction SilentlyContinue) {
  Write-Host "==> Building installer with Inno Setup"
  & iscc (Join-Path $root "installer\DeepView.iss")
  Write-Host "==> Installer ready at $distRoot\\installer"
}
else {
  Write-Host "==> Inno Setup not found. Compile installer\\DeepView.iss manually."
}
