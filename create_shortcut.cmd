@echo off
setlocal
cd /d "%~dp0"

if not exist "%~dp0VocalTake.exe" (
  echo Use build_exe.cmd first: VocalTake.exe is missing.
  pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\create_shortcut.ps1"
if errorlevel 1 (
  echo Failed to create the desktop shortcut.
  pause
  exit /b 1
)

echo Desktop shortcut created.
