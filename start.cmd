@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" 2>nul
if errorlevel 1 (
  echo [错误] 无法进入程序目录：%~dp0
  pause
  exit /b 1
)
set "PYTHONUTF8=1"
if exist "local.cmd" call "local.cmd"

rem 已经在运行，就不要再开第二个
tasklist /fi "imagename eq VocalTake.exe" 2>nul | find /i "VocalTake.exe" >nul
if not errorlevel 1 goto ALREADY

rem 有 exe 就用 exe，没有再用 .venv 里的 Python 直接跑
if exist "VocalTake.exe" (
  start "" "%CD%\VocalTake.exe"
  popd
  exit /b 0
)

if exist ".venv\Scripts\pythonw.exe" set "VOTAKE_PYTHONW=%CD%\.venv\Scripts\pythonw.exe"
if not defined VOTAKE_PYTHONW goto NO_PYTHON
if not exist "%VOTAKE_PYTHONW%" goto NO_PYTHON
start "" "%VOTAKE_PYTHONW%" -m vocaltake.desktop
set "LAUNCH_STATUS=%ERRORLEVEL%"
popd
exit /b %LAUNCH_STATUS%

:ALREADY
echo Vocal Take 已经在运行了，看看任务栏。
echo 如果窗口不见了，先在任务栏右键关掉它，再重新双击。
ping -n 5 127.0.0.1 >nul
popd
exit /b 0

:NO_PYTHON
echo.
echo [错误] 没有找到可用的运行环境（没有 VocalTake.exe，也没有 .venv）。
echo        请先双击 setup.cmd 安装依赖，或者直接双击 VocalTake.exe。
pause
popd
exit /b 1
