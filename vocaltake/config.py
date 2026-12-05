"""VocalTake · 路径、进程与日志等全局配置。

所有目录都可以用环境变量覆盖，方便把曲库放到别的磁盘，也方便测试时
指向临时目录（`VOTAKE_DATA`）。
"""
from __future__ import annotations

import logging
import logging.handlers
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import List, Optional

# 打包成 exe 后：代码与资源在 PyInstaller 的临时目录（sys._MEIPASS），
# 而曲库、录音、日志这些用户数据放在 exe 自己所在的目录旁边。
FROZEN = bool(getattr(sys, "frozen", False))
if FROZEN:
    APP_DIR = Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent))  # type: ignore[attr-defined]
    ROOT = Path(sys.executable).resolve().parent
else:
    ROOT = Path(__file__).resolve().parent.parent
    APP_DIR = Path(__file__).resolve().parent
STATIC = APP_DIR / "static"


def _load_local_env() -> None:
    """读取应用目录里的 local.cmd：双击 exe 时也能用上 start.cmd 的那套目录设置。"""
    local = ROOT / "local.cmd"
    if not local.is_file():
        return
    try:
        text = local.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return
    pattern = re.compile(r'set\s+"?(VOTAKE_[A-Z0-9_]+)\s*=\s*([^"\r\n]*)"?', re.IGNORECASE)
    for match in pattern.finditer(text):
        key = match.group(1).upper()
        value = match.group(2).strip()
        if value:
            os.environ.setdefault(key, value)


_load_local_env()

# 数据目录：曲库索引、缓存、临时文件、偏好设置都放在这里
DATA = Path(os.environ.get("VOTAKE_DATA") or (ROOT / "data"))
LIB = DATA / "library"
CACHE = DATA / "cache"
TMP = DATA / "tmp"
TRASH = DATA / "_trash"
LOGS = DATA / "logs"
PREFERENCES = DATA / "preferences.json"
RECS = Path(os.environ.get("VOTAKE_RECORDINGS") or (ROOT / "recordings" if not os.environ.get("VOTAKE_DATA") else DATA / "recordings"))

MUSIC_ROOT = Path(os.environ.get("VOTAKE_MUSIC_DIR", str(Path.home() / "Music")))
LYRICS_LIBRARY = Path(os.environ.get("VOTAKE_LYRICS_DIR", str(MUSIC_ROOT / "歌词")))
MUSIC_AUDIO = Path(os.environ.get("VOTAKE_MUSIC_AUDIO", str(MUSIC_ROOT / "音频")))

# 这些目录是从哪里来的：env=local.cmd/环境变量指定，home=系统默认位置
MUSIC_DIRS_FROM_ENV = bool(
    os.environ.get("VOTAKE_MUSIC_DIR") or os.environ.get("VOTAKE_MUSIC_AUDIO")
)

for _directory in (DATA, LIB, CACHE, TMP, TRASH, LOGS, RECS):
    _directory.mkdir(parents=True, exist_ok=True)

AUDIO_EXT = {".mp3", ".m4a", ".wav", ".aiff", ".aif", ".flac", ".ogg", ".opus", ".wma", ".aac"}
VIDEO_EXT = {".mp4", ".mov", ".m4v", ".webm", ".mkv"}
STEMS = ("original", "accompaniment", "vocals")
DEMUCS_MODEL = "htdemucs_ft"
DEMUCS_MODELS = ("htdemucs", "htdemucs_ft", "mdx_extra", "htdemucs_6s")

PEAK_BUCKETS = 1400
# 播放时常用的波形密度：分离完成后一次性预热，切歌时不用再等 ffmpeg
PEAK_PRESETS = (600, 1400, 3000)

# 缓存治理：超过上限时按最久未访问优先清理（只清可再生文件）
CACHE_LIMIT_BYTES = int(float(os.environ.get("VOTAKE_CACHE_LIMIT_GB", "6")) * (1 << 30))
CACHE_KEEP_DAYS = float(os.environ.get("VOTAKE_CACHE_KEEP_DAYS", "45"))
TMP_MAX_AGE_HOURS = 24.0
MAX_UPLOAD_BYTES = int(float(os.environ.get("VOTAKE_MAX_UPLOAD_MB", "2048")) * (1 << 20))

CREATE_NO_WINDOW = 0x08000000 if os.name == "nt" else 0


def find_ffmpeg() -> str:
    for base in (APP_DIR, ROOT):
        for candidate in (base / "bin" / "ffmpeg.exe", base / "bin" / "ffmpeg"):
            if candidate.exists():
                return str(candidate)
    local = shutil.which("ffmpeg")
    if local:
        return local
    try:  # 最后兜底：pip 的 imageio-ffmpeg 自带一份
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        raise RuntimeError("找不到 FFmpeg。请运行 setup.cmd 安装依赖，或将 FFmpeg 加入 PATH。") from None


FFMPEG = find_ffmpeg()

_DEMUCS_PYTHON: Optional[str] = None
_DEMUCS_PYTHON_CHECKED = False


def reset_demucs_lookup() -> None:
    """装完分离环境后清掉缓存，让下一次查找能看到新的解释器。"""
    global _DEMUCS_PYTHON, _DEMUCS_PYTHON_CHECKED
    _DEMUCS_PYTHON = None
    _DEMUCS_PYTHON_CHECKED = False


def python_for_demucs() -> Optional[str]:
    """找一个装了 demucs 的 Python 解释器。

    打包成 exe 后 ``sys.executable`` 就是本程序本身，不能再拿它 ``-m demucs``，
    否则会递归启动自己。此时依次尝试：环境变量 ``VOTAKE_PYTHON``、
    exe 旁边的 runtime/python.exe 与 .venv、PATH 里的 python。
    找不到就返回 None，由调用方给出可读的错误提示。
    """
    global _DEMUCS_PYTHON, _DEMUCS_PYTHON_CHECKED
    if _DEMUCS_PYTHON_CHECKED:
        return _DEMUCS_PYTHON
    _DEMUCS_PYTHON_CHECKED = True
    if not FROZEN:
        _DEMUCS_PYTHON = sys.executable
        return _DEMUCS_PYTHON

    candidates: List[List[str]] = []
    configured = os.environ.get("VOTAKE_PYTHON")
    if configured:
        candidates.append([configured])
    for relative in (
        "runtime/venv/Scripts/python.exe",
        "runtime/Scripts/python.exe",
        "runtime/python.exe",
        "python/python.exe",
        ".venv/Scripts/python.exe",
    ):
        candidates.append([str(ROOT / relative)])
    launcher = shutil.which("py.exe")
    if launcher:
        candidates.append([launcher, "-3"])
    for name in ("python.exe", "python3.exe"):
        found = shutil.which(name)
        if found and Path(found).resolve() != Path(sys.executable).resolve():
            candidates.append([found])

    for command in candidates:
        if not Path(command[0]).exists():
            continue
        try:
            probe = run(command + ["-c", "import demucs"], timeout=25)
        except (OSError, MediaError):
            continue
        if probe.returncode == 0:
            _DEMUCS_PYTHON = command[0]
            LOG.info("分离使用的 Python：%s", " ".join(command))
            return _DEMUCS_PYTHON
    LOG.warning("没有找到装有 demucs 的 Python，伴奏分离将不可用")
    return None


class MediaError(RuntimeError):
    """ffmpeg 处理失败；消息可以直接展示给用户。"""


def run(cmd: List[str], timeout: Optional[float] = None, **kw) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            creationflags=CREATE_NO_WINDOW,
            timeout=timeout,
            **kw,
        )
    except subprocess.TimeoutExpired as error:
        raise MediaError("处理超时，文件可能过大或已损坏") from error


def _setup_logging() -> logging.Logger:
    logger = logging.getLogger("vocaltake")
    if logger.handlers:
        return logger
    level = getattr(logging, os.environ.get("VOTAKE_LOG", "INFO").upper(), logging.INFO)
    logger.setLevel(level)
    formatter = logging.Formatter("%(asctime)s %(levelname)-7s %(name)s: %(message)s", "%Y-%m-%d %H:%M:%S")
    try:
        handler = logging.handlers.RotatingFileHandler(
            LOGS / "vocaltake.log", maxBytes=2 << 20, backupCount=3, encoding="utf-8"
        )
        handler.setFormatter(formatter)
        logger.addHandler(handler)
    except OSError:
        pass
    if sys.stderr is not None:  # pythonw 下 stderr 为 None
        stream = logging.StreamHandler(sys.stderr)
        stream.setFormatter(formatter)
        stream.setLevel(max(level, logging.WARNING))
        logger.addHandler(stream)
    logger.propagate = False
    return logger


LOG = _setup_logging()


def human_bytes(size: float) -> str:
    for unit in ("B", "KB", "MB", "GB"):
        if size < 1024 or unit == "GB":
            return f"{size:.0f} {unit}" if unit == "B" else f"{size:.1f} {unit}"
        size /= 1024
    return f"{size:.1f} GB"
