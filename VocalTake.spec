# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller 打包配置（单文件 exe）。

用法：build_exe.cmd  或  .venv\\Scripts\\python.exe -m PyInstaller VocalTake.spec

打包内容：Python 运行时 + 后端模块 + 前端 static/ + bin/ffmpeg.exe + vendor/uv.exe。
伴奏分离（demucs + torch）体积大，不放进来：第一次用到分离时，程序会用
uv.exe 下载便携 Python 3.12 与 torch/demucs 装到 exe 旁边的 runtime/ 目录。
"""
from pathlib import Path

from PyInstaller.utils.hooks import collect_data_files

# bin/ffmpeg.exe 可能被 .gitignore 忽略、或在别的机器上不存在，
# 这时退回到 imageio-ffmpeg 自带的那份，保证打出来的 exe 能直接转码。
ffmpeg = Path("bin/ffmpeg.exe")
if not ffmpeg.exists():
    import imageio_ffmpeg

    ffmpeg = Path(imageio_ffmpeg.get_ffmpeg_exe())

datas = [
    ("vocaltake/static", "static"),
    (str(ffmpeg), "bin"),
]
# uv.exe 是首次安装分离环境时用的下载器（30 MB，没有它就得让用户自己装 Python）。
# 这里放进去，安装时只下载 CPython + torch + demucs。
uv = Path("vendor/uv.exe")
if uv.exists():
    datas.append((str(uv), "vendor"))
# pywebview 需要它自带的 WebView2 互操作 DLL，pythonnet 需要 Python.Runtime.dll
datas += collect_data_files("webview")
datas += collect_data_files("pythonnet")

hiddenimports = [
    "uvicorn.logging",
    "uvicorn.loops.auto",
    "uvicorn.loops.asyncio",
    "uvicorn.protocols.http.auto",
    "uvicorn.protocols.http.h11_impl",
    "uvicorn.protocols.websockets.auto",
    "uvicorn.lifespan.on",
    "uvicorn.lifespan.off",
    "webview.platforms.winforms",
    "webview.platforms.edgechromium",
    "clr_loader",
    "pythonnet",
]

a = Analysis(
    ["run_app.py"],
    pathex=["."],
    binaries=[],
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[
        "tkinter", "matplotlib", "pytest", "IPython", "pandas",
        # 分离跑在外部 .venv 里，torch 全家都不需要进 exe
        "torch", "torchaudio", "torchvision", "demucs", "sympy", "networkx",
        "huggingface_hub", "safetensors", "julius", "openunmix", "lameenc", "sphn",
    ],
    noarchive=False,
    optimize=1,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name="VocalTake",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    icon="assets/vocaltake.ico",
    version="assets/version_info.txt",
)
