@echo off
setlocal
pushd "%~dp0" || exit /b 1
set "PYTHONUTF8=1"
if exist "local.cmd" call "local.cmd"
set "TORCH_INDEX=https://download.pytorch.org/whl/cpu"
set "TORCH_BUILD=2.11.0+cpu"

if "%~1"=="" goto OPTIONS_DONE
if /i "%~1"=="--cuda" if "%~2"=="" (
    set "TORCH_INDEX=https://download.pytorch.org/whl/cu128"
    set "TORCH_BUILD=2.11.0+cu128"
    goto OPTIONS_DONE
)
echo Usage: setup.cmd [--cuda]
goto FAILED

:OPTIONS_DONE
if exist ".venv\Scripts\python.exe" goto INSTALL
if defined VOTAKE_PYTHON (
    "%VOTAKE_PYTHON%" -m venv .venv
) else (
    py -3.13 -m venv .venv
)
if errorlevel 1 goto NO_PYTHON

:INSTALL
".venv\Scripts\python.exe" -m pip install --retries 6 --timeout 120 --no-deps "torch==%TORCH_BUILD%" --index-url "%TORCH_INDEX%"
if errorlevel 1 goto FAILED
".venv\Scripts\python.exe" -m pip install --retries 6 --timeout 120 -r requirements.txt
if errorlevel 1 goto FAILED
".venv\Scripts\python.exe" -m pip check
if errorlevel 1 goto FAILED
echo VocalTake is ready. Run start.cmd to open it.
popd
exit /b 0

:NO_PYTHON
echo Install Python 3.13 for Windows with the py launcher, then run setup.cmd again.

:FAILED
popd
exit /b 1
