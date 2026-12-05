@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul
pushd "%~dp0" 2>nul
if errorlevel 1 (
  echo [错误] 无法进入程序目录：%~dp0
  pause
  exit /b 1
)
set "PYTHONUTF8=1"
if exist "local.cmd" call "local.cmd"

rem 默认自动检测显卡：有 NVIDIA 就装 CUDA 版 torch，否则装 CPU 版。
rem 也可以显式指定：setup.cmd --cuda   或   setup.cmd --cpu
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
set "VPY=.venv\Scripts\python.exe"
rem uv 建的 .venv 里没有 pip，先补一个
"%VPY%" -m pip --version >nul 2>nul
if errorlevel 1 (
    echo 正在给 .venv 补装 pip…
    "%VPY%" -m ensurepip --upgrade
    "%VPY%" -m pip --version >nul 2>nul
    if errorlevel 1 goto NO_PIP
)

rem 已经装好同版本、同类型的 torch 就不用再下一次 2.7 GB 的包
"%VPY%" -c "import torch,sys;v=torch.__version__;want=('%WANT%'=='cuda');sys.exit(0 if (v.startswith('2.11.') and ((torch.version.cuda is not None)==want)) else 3)" >nul 2>nul
if not errorlevel 1 (
    echo 已经装好 torch %WANT% 版，跳过下载。
    goto REQS
)

echo 正在安装 torch %TORCH_BUILD%（第一次会下载几百 MB，请耐心等待）…
"%VPY%" -m pip install --retries 6 --timeout 300 --no-deps "torch==%TORCH_BUILD%" "torchaudio==%TORCH_BUILD%" --index-url "%TORCH_INDEX%"
if errorlevel 1 (
    echo 普通安装失败（旧版本缺少 pip 记录时会这样），改用强制重装…
    "%VPY%" -m pip install --retries 6 --timeout 300 --no-deps --force-reinstall "torch==%TORCH_BUILD%" "torchaudio==%TORCH_BUILD%" --index-url "%TORCH_INDEX%"
    if errorlevel 1 goto FAILED
)

:REQS
"%VPY%" -m pip install --retries 6 --timeout 300 -r requirements.txt
if errorlevel 1 goto FAILED
"%VPY%" -m pip check
if errorlevel 1 echo [提醒] 依赖检查有一点提示，但环境一般可以直接用。

echo.
echo 环境就绪（%TORCH_BUILD%）。双击 VocalTake.exe 或 start.cmd 就能打开。
popd
ping -n 4 127.0.0.1 >nul
exit /b 0

:USAGE
echo 用法: setup.cmd [--cuda^|--cpu]
echo   不写参数时自动检测：有 NVIDIA 显卡装 CUDA 版，否则 CPU 版。
pause
popd
exit /b 1

:NO_PYTHON
echo.
echo [错误] 没找到可用的 Python。请先安装 Python 3.12/3.13（安装时勾选 py launcher），
echo        或者用环境变量 VOTAKE_PYTHON 指向一个 python.exe，再运行 setup.cmd。
pause
popd
exit /b 1

:NO_PIP
echo.
echo [错误] 这个 .venv 里装不上 pip。可以删掉 .venv 目录后重新运行 setup.cmd，
echo        或者手动执行：uv pip install --python "%VPY%" -r requirements.txt
pause
popd
exit /b 1

:FAILED
echo.
echo [错误] 依赖安装失败（多半是网络或镜像问题）。上面是 pip 的输出，可以再运行一次重试。
pause
popd
exit /b 1
