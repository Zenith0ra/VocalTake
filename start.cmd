@echo off
setlocal
pushd "%~dp0" || exit /b 1
set "PYTHONUTF8=1"
if exist "local.cmd" call "local.cmd"
if exist ".venv\Scripts\pythonw.exe" set "VOTAKE_PYTHONW=%CD%\.venv\Scripts\pythonw.exe"

if not defined VOTAKE_PYTHONW goto NO_PYTHON
if not exist "%VOTAKE_PYTHONW%" goto NO_PYTHON
start "" "%VOTAKE_PYTHONW%" -m vocaltake.desktop
set "LAUNCH_STATUS=%ERRORLEVEL%"
popd
exit /b %LAUNCH_STATUS%

:NO_PYTHON
echo Run setup.cmd from a terminal before opening VocalTake.
pause
popd
exit /b 1
