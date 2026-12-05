@echo off
setlocal enabledelayedexpansion
pushd "%~dp0" || exit /b 1
set "PYTHONUTF8=1"
if exist "local.cmd" call "local.cmd"

rem 默认检测显卡：有 NVIDIA 就装 CUDA 版 torch，否则装 CPU 版。
rem 也可以显式指定：setup.cmd --cuda  或  setup.cmd --cpu
set "WANT=cuda"
if /i "%~1"=="--cpu" set "WANT=cpu"
if /i "%~1"=="--cuda" set "WANT=cuda"
if /i not "%~1"=="" if /i not "%~1"=="--cpu" if /i not "%~1"=="--cuda" goto USAGE

if /i "%WANT%"=="cuda" (
    where nvidia-smi >nul 2>nul
    if errorlevel 1 (
        echo 没有检测到 NVIDIA 显卡，改用 CPU 版。
        set "WANT=cpu"
    )
)

if /i "%WANT%"=="cuda" (
    set "TORCH_INDEX=https://download.pytorch.org/whl/cu128"
    set "TORCH_BUILD=2.11.0+cu128"
) else (
    set "TORCH_INDEX=https://download.pytorch.org/whl/cpu"
    set "TORCH_BUILD=2.11.0+cpu"
)

if exist ".venv\Scripts\python.exe" goto INSTALL
echo 正在创建 .venv 虚拟环境…
if defined VOTAKE_PYTHON (
    "%VOTAKE_PYTHON%" -m venv .venv
) else (
    py -3 -m venv .venv 2>nul || python -m venv .venv
)
if errorlevel 1 goto NO_PYTHON

:INSTALL
echo 正在安装 torch %TORCH_BUILD%（第一次会下载几百 MB，请耐心等待）…
".venv\Scripts\python.exe" -m pip install --retries 6 --timeout 300 --no-deps "torch==%TORCH_BUILD%" --index-url "%TORCH_INDEX%"
if errorlevel 1 goto FAILED
".venv\Scripts\python.exe" -m pip install --retries 6 --timeout 300 -r requirements.txt
if errorlevel 1 goto FAILED
".venv\Scripts\python.exe" -m pip check
if errorlevel 1 goto FAILED
echo.
echo 环境就绪（%TORCH_BUILD%）。双击 VocalTake.exe 或 start.cmd 即可打开。
popd
exit /b 0

:USAGE
echo 用法: setup.cmd [--cuda^|--cpu]
echo   不写参数时自动检测：有 NVIDIA 显卡装 CUDA 版，否则 CPU 版。
:NO_PYTHON
echo.
echo 没找到可用的 Python。请先安装 Python 3.12/3.13（勾选 py launcher），
echo 或用环境变量 VOTAKE_PYTHON 指向一个 python.exe，再运行 setup.cmd。

:FAILED
popd
exit /b 1
