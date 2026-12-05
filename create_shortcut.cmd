@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" 2>nul
if errorlevel 1 (
  echo [错误] 无法进入程序目录：%~dp0
  pause
  exit /b 1
)

if not exist "%~dp0VocalTake.exe" (
  echo [错误] 还没有 VocalTake.exe，请先双击 build_exe.cmd 打包。
  pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\create_shortcut.ps1"
if errorlevel 1 (
  echo [错误] 创建快捷方式失败，上面是 PowerShell 的输出。
  pause
  exit /b 1
)

echo 桌面上已经有 Vocal Take 的快捷方式了。
ping -n 5 127.0.0.1 >nul
exit /b 0
