@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
  echo [错误] 没有找到 .venv，请先运行 setup.cmd。
  pause
  exit /b 1
)

set PY=".venv\Scripts\python.exe"
echo [1/4] 检查打包工具...
%PY% -c "import PyInstaller" 2>nul
if errorlevel 1 (
  echo 安装 PyInstaller / pywebview / pythonnet...
  ".venv\Scripts\python.exe" -m pip install -r requirements-build.txt
  if errorlevel 1 (
    echo [错误] 安装打包依赖失败。若本机没有 pip，请改用：uv pip install --python .venv\Scripts\python.exe -r requirements-build.txt
    pause
    exit /b 1
  )
)

if not exist "bin\ffmpeg.exe" (
  if not exist "bin\ffmpeg" (
    echo [提示] bin 目录里没有 ffmpeg，打包出来的程序将依赖系统 PATH 里的 ffmpeg。
  )
)

echo [2/4] 准备配套的 uv.exe（首次安装分离环境用）...
if not exist "vendor\uv.exe" (
  if exist ".venv\Scripts\uv.exe" (
    mkdir vendor 2>nul
    copy /y ".venv\Scripts\uv.exe" "vendor\uv.exe" >nul
  ) else (
    where uv >nul 2>nul
    if not errorlevel 1 (
      mkdir vendor 2>nul
      for /f "delims=" %%i in ('where uv') do copy /y "%%i" "vendor\uv.exe" >nul
    )
  )
)
if not exist "vendor\uv.exe" (
  echo [提示] 没有找到 uv.exe：打出来的 exe 会在第一次分离时自己下载它。
)

echo [3/4] 清理旧的构建产物...
if exist build rmdir /s /q build
if exist dist\VocalTake.exe del /q dist\VocalTake.exe

echo [4/4] 开始打包（大约 1-3 分钟）...
%PY% -m PyInstaller VocalTake.spec --noconfirm --clean
if errorlevel 1 (
  echo [错误] 打包失败，请查看上面的输出。
  pause
  exit /b 1
)

echo.
echo 完成：dist\VocalTake.exe
echo 把 exe 放到任意文件夹双击即可；曲库、录音与日志会生成在 exe 旁边。
endlocal
