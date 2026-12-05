"""按需安装伴奏分离环境。

主程序只有一百多兆：Demucs 需要的 PyTorch 有两百多兆，所以不在 exe 里，
等到第一次真正要用分离时才下载。下载的东西全部放在 exe / 项目旁边的
``runtime/`` 目录里（便携 Python 解释器 + 装好 torch、demucs 的虚拟环境），
删掉这个目录就等于卸载，不会碰系统里的 Python。

流程：uv（自带的下载器）→ 便携 CPython 3.12 → venv → torch/torchaudio/demucs。
每一步的进度都写进 ``STATE``，前端轮询 ``/api/separation/status`` 显示。
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import threading
import time
import urllib.request
import zipfile
from pathlib import Path
from typing import Dict, List, Optional

from .config import (
    APP_DIR,
    CREATE_NO_WINDOW,
    LOG,
    ROOT,
    TMP,
    human_bytes,
    python_for_demucs,
    reset_demucs_lookup,
)

RUNTIME = ROOT / "runtime"
VENV = RUNTIME / "venv"
PY_INSTALL_DIR = RUNTIME / "_python"
MARKER = RUNTIME / ".demucs-ready"

UV_URL = os.environ.get(
    "VOTAKE_UV_URL",
    "https://github.com/astral-sh/uv/releases/latest/download/uv-x86_64-pc-windows-msvc.zip",
)

TORCH_VERSION = "2.11.0"
# 首次安装大约要下载这么多字节，用来估算进度条（torch 109 MB + 其它依赖）。
EXPECTED_BYTES = 135 * 1024 * 1024

STATE: Dict[str, object] = {
    "running": False,
    "pct": 0,
    "stage": "",
    "error": None,
    "done": False,
    "started": 0.0,
    "downloaded": 0,
}
_LOCK = threading.Lock()
_THREAD: Optional[threading.Thread] = None
_CANCEL = threading.Event()
_PROC: Optional[subprocess.Popen] = None


def runtime_python() -> Optional[str]:
    for relative in ("runtime/venv/Scripts/python.exe", "runtime/Scripts/python.exe", "runtime/python.exe"):
        candidate = ROOT / relative
        if candidate.exists():
            return str(candidate)
    return None


def installed() -> bool:
    """能用就行：本机已有装了 demucs 的 Python，或我们装好的 runtime 在。"""
    if runtime_python() and MARKER.exists():
        return True
    try:
        return python_for_demucs() is not None
    except Exception:  # noqa: BLE001 - 探测失败按没装处理
        return False


def _update(**kw) -> None:
    with _LOCK:
        STATE.update(kw)


def _progress(pct: float, stage: str, downloaded: Optional[int] = None) -> None:
    patch: Dict[str, object] = {"pct": max(0, min(99, int(pct))), "stage": stage}
    if downloaded is not None:
        patch["downloaded"] = downloaded
    _update(**patch)


def _uv() -> str:
    """找到 uv：优先用打包进 exe 的那一份，其次 exe 旁边的 vendor，最后现下。"""
    for candidate in (APP_DIR / "vendor" / "uv.exe", ROOT / "vendor" / "uv.exe", ROOT / "runtime" / "uv.exe"):
        if candidate.exists():
            return str(candidate)
    found = shutil.which("uv.exe") or shutil.which("uv")
    if found:
        return found

    _progress(2, "下载安装工具")
    target_dir = TMP / "uv"
    target_dir.mkdir(parents=True, exist_ok=True)
    archive = target_dir / "uv.zip"
    with urllib.request.urlopen(UV_URL, timeout=120) as response, open(archive, "wb") as handle:
        total = int(response.headers.get("Content-Length") or 0)
        done = 0
        while True:
            if _CANCEL.is_set():
                raise RuntimeError("已取消")
            chunk = response.read(262144)
            if not chunk:
                break
            handle.write(chunk)
            done += len(chunk)
            pct = 2 + (4 * done / total if total else 2)
            _progress(pct, f"下载安装工具 {human_bytes(done)}")
    with zipfile.ZipFile(archive) as bundle:
        for member in bundle.namelist():
            if member.endswith("uv.exe"):
                bundle.extract(member, target_dir)
                extracted = target_dir / member
                target = target_dir / "uv.exe"
                if extracted != target:
                    shutil.copy2(extracted, target)
                return str(target)
    raise RuntimeError("下载下来的安装工具里没有 uv.exe")


def _spawn(cmd: List[str], env: Optional[Dict[str, str]] = None) -> subprocess.Popen:
    global _PROC
    _PROC = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        stdin=subprocess.DEVNULL,
        creationflags=CREATE_NO_WINDOW,
        env=env,
    )
    return _PROC


def _stream(proc: subprocess.Popen, on_line) -> int:
    assert proc.stdout is not None
    for raw in proc.stdout:
        text = raw.decode("utf-8", "replace").strip()
        if not text:
            continue
        on_line(text)
        if _CANCEL.is_set():
            proc.kill()
            break
    proc.wait()
    return proc.returncode


_SIZE_RE = re.compile(r"\((\d+(?:\.\d+)?)\s*(B|KiB|MiB|GiB)\)")
_UNITS = {"B": 1, "KiB": 1024, "MiB": 1024**2, "GiB": 1024**3}


def _worker(mirror: Optional[str]) -> None:
    env = dict(os.environ)
    env["UV_PYTHON_INSTALL_DIR"] = str(PY_INSTALL_DIR)
    env["UV_NO_PROGRESS"] = "1"
    env["PYTHONUTF8"] = "1"
    try:
        RUNTIME.mkdir(parents=True, exist_ok=True)
        uv = _uv()

        _progress(6, "准备 Python 运行环境")
        code = _stream(_spawn([uv, "python", "install", "3.12"], env), lambda line: None)
        if code != 0:
            raise RuntimeError("下载 Python 运行环境失败，请检查网络后重试")
        if _CANCEL.is_set():
            raise RuntimeError("已取消")

        _progress(12, "创建运行环境")
        if VENV.exists():
            shutil.rmtree(VENV, ignore_errors=True)
        code = _stream(
            _spawn([uv, "venv", str(VENV), "--python", "3.12", "--python-preference", "only-managed"], env),
            lambda line: None,
        )
        python = runtime_python()
        if code != 0 or not python:
            raise RuntimeError("创建运行环境失败")
        if _CANCEL.is_set():
            raise RuntimeError("已取消")

        # numpy 是 demucs 直接 import 的，torch 的元数据里没有依赖它，得显式装
        packages = [f"torch=={TORCH_VERSION}", f"torchaudio=={TORCH_VERSION}", "demucs", "numpy"]
        command = [uv, "pip", "install", "--python", python, *packages]
        if mirror:
            command += ["--index-url", mirror]
        _progress(15, "下载 PyTorch 与 Demucs")
        seen: set[str] = set()
        downloaded = [0]

        def on_line(line: str) -> None:
            match = _SIZE_RE.search(line)
            if match and ("Downloading" in line or "Downloaded" in line):
                key = line.split("Downloading")[-1].split("Downloaded")[-1].strip()[:60]
                if key not in seen:
                    seen.add(key)
                    downloaded[0] += int(float(match.group(1)) * _UNITS[match.group(2)])
                    pct = 15 + 75 * min(1.0, downloaded[0] / EXPECTED_BYTES)
                    _progress(pct, f"下载组件 {human_bytes(downloaded[0])}", downloaded[0])
                return
            if line.startswith("Installed ") or line.startswith("Prepared "):
                _progress(92, "安装组件")

        code = _stream(_spawn(command, env), on_line)
        if _CANCEL.is_set():
            raise RuntimeError("已取消")
        if code != 0:
            raise RuntimeError("安装 PyTorch / Demucs 失败，请检查网络后重试")

        _progress(96, "检查安装结果")
        probe = subprocess.run(
            [python, "-c", "import torch, demucs; print(torch.__version__)"],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            creationflags=CREATE_NO_WINDOW,
            timeout=180,
        )
        if probe.returncode != 0:
            raise RuntimeError("安装完成但无法导入 demucs，请重试")
        MARKER.write_text(time.strftime("%Y-%m-%d %H:%M:%S") + "\n" + probe.stdout.decode("utf-8", "replace").strip(), "utf-8")
        reset_demucs_lookup()
        _progress(100, "分离环境已就绪")
        _update(done=True, running=False)
        LOG.info("伴奏分离环境安装完成：%s", python)
    except Exception as error:  # noqa: BLE001 - 任何失败都要显示给用户
        cancelled = _CANCEL.is_set() or "已取消" in str(error)
        LOG.warning("安装分离环境失败：%s", error)
        _update(
            running=False,
            done=False,
            error="已取消" if cancelled else str(error),
            stage="已取消" if cancelled else "安装失败",
            pct=0 if cancelled else STATE.get("pct", 0),
        )
    finally:
        global _THREAD
        _THREAD = None


def status() -> Dict[str, object]:
    python = runtime_python() or python_for_demucs()
    with _LOCK:
        snapshot = dict(STATE)
    snapshot["ready"] = installed()
    snapshot["python"] = python
    snapshot["size"] = human_bytes(_dir_size(RUNTIME)) if RUNTIME.exists() else "0 B"
    return snapshot


def _dir_size(path: Path) -> float:
    total = 0.0
    for item in path.rglob("*"):
        try:
            if item.is_file():
                total += item.stat().st_size
        except OSError:
            continue
    return total


def start(mirror: Optional[str] = None) -> Dict[str, object]:
    """开始安装；已经在装就直接返回当前状态。"""
    global _THREAD
    with _LOCK:
        if STATE["running"]:
            return status()
        STATE.update({"running": True, "pct": 0, "stage": "准备中", "error": None, "done": False,
                      "started": time.time(), "downloaded": 0})
    _CANCEL.clear()
    _THREAD = threading.Thread(target=_worker, args=(mirror,), name="provision", daemon=True)
    _THREAD.start()
    return status()


def cancel() -> None:
    _CANCEL.set()
    proc = _PROC
    if proc and proc.poll() is None:
        try:
            proc.kill()
        except OSError:
            pass
