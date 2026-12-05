"""VocalTake · 后台任务（伴奏分离、曲库同步）与任务状态。

任务都跑在 daemon 线程里，进度写进内存里的 `JOBS`，前端轮询
`/api/jobs/{id}`。分离任务可以取消：取消时直接结束 demucs 子进程。
"""
from __future__ import annotations

import codecs
import os
import re
import shutil
import subprocess
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

from .config import (
    AUDIO_EXT,
    CREATE_NO_WINDOW,
    DEMUCS_MODEL,
    DEMUCS_MODELS,
    FFMPEG,
    LIB,
    LOG,
    MUSIC_AUDIO,
    TMP,
    VIDEO_EXT,
    python_for_demucs,
    run,
)
from .library import (
    INDEX,
    SONG_LOCK,
    attach_local_lyrics,
    match_key,
    new_song_id,
    read_meta,
    song_dir,
    split_track_name,
    write_json,
    write_meta,
)
from .media import prefetch_song_peaks, probe_duration, stem_path, to_wav

JOBS: Dict[str, Dict[str, Any]] = {}
JOBS_LOCK = threading.Lock()

_INTERNAL = {"proc", "cancel"}


class JobCancelled(Exception):
    pass


def new_job(kind: str, title: str = "", sid: Optional[str] = None) -> str:
    jid = uuid.uuid4().hex[:10]
    with JOBS_LOCK:
        JOBS[jid] = {
            "id": jid, "kind": kind, "title": title, "sid": sid,
            "pct": 0.0, "msg": "排队中", "status": "running", "error": None,
            "started": time.time(), "updated": time.time(),
        }
    return jid


def job_update(jid: str, **kw) -> None:
    with JOBS_LOCK:
        job = JOBS.get(jid)
        if job is not None:
            job.update(kw, updated=time.time())


def job_done(jid: str, msg: str = "完成") -> None:
    job_update(jid, pct=100.0, msg=msg, status="done")


def job_fail(jid: str, error: str) -> None:
    LOG.warning("任务 %s 失败：%s", jid, error)
    job_update(jid, status="error", error=error, msg="失败")


def job_public(job: Dict[str, Any]) -> Dict[str, Any]:
    return {key: value for key, value in job.items() if key not in _INTERNAL}


def running_jobs(pid: Optional[str] = None) -> List[Dict[str, Any]]:
    """正在运行或排队中的任务（排队也算，避免重复提交）。"""
    with JOBS_LOCK:
        return [dict(job) for job in JOBS.values()
                if job.get("status") in ("running", "queued")
                and (pid is None or job.get("sid") == pid)]


def cancel_job(jid: str) -> Dict[str, Any]:
    with JOBS_LOCK:
        job = JOBS.get(jid)
        if job is None:
            return {"ok": False, "error": "任务不存在"}
        if job.get("status") not in ("running", "queued"):
            return {"ok": True, "job": job_public(job)}
        was_queued = job.get("status") == "queued"
        job.update(status="cancelled", msg="已取消", error=None, updated=time.time())
        proc = None if was_queued else job.get("proc")
    if was_queued:
        with SEP_LOCK:
            if jid in SEP_QUEUE:
                SEP_QUEUE.remove(jid)
            SEP_MODELS.pop(jid, None)
        _refresh_queue_positions()
    _kill_tree(proc)
    LOG.info("取消任务 %s", jid)
    return {"ok": True, "job": job_public(job)}


def cancel_all_jobs() -> Dict[str, Any]:
    """把正在跑和排队中的分离任务全部取消。"""
    with JOBS_LOCK:
        targets = [(jid, job.get("status"), job.get("proc"))
                   for jid, job in JOBS.items()
                   if job.get("status") in ("running", "queued")]
    stopped = 0
    for jid, status, proc in targets:
        if status == "running":
            _kill_tree(proc)
        stopped += 1
    with SEP_LOCK:
        SEP_QUEUE.clear()
        SEP_MODELS.clear()
    for jid, _status, _proc in targets:
        job_update(jid, status="cancelled", msg="已取消", error=None)
    _refresh_queue_positions()
    if stopped:
        LOG.info("已取消 %d 个分离任务", stopped)
    return {"ok": True, "cancelled": stopped}



def _kill_tree(proc: Optional[subprocess.Popen]) -> None:
    """连同子进程一起结束：demucs 会再拉起解释器进程，只 kill 父进程会留下孤儿。"""
    if proc is None or proc.poll() is not None:
        return
    try:
        if os.name == "nt":
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                           creationflags=CREATE_NO_WINDOW, timeout=15)
        else:
            proc.kill()
    except (OSError, subprocess.SubprocessError):
        try:
            proc.kill()
        except OSError:
            pass

_CUDA_CACHE: Dict[str, bool] = {}


def nvidia_gpu_name() -> str:
    """通过 nvidia-smi 读出显卡型号（不依赖 torch，几十毫秒）。"""
    try:
        probe = run(
            ["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"],
            timeout=10,
        )
        names = probe.stdout.decode("utf-8", "ignore").strip().splitlines()
        if names:
            return names[0].strip()
    except Exception:  # noqa: BLE001
        pass
    return ""


def gpu_available() -> bool:
    """当前进程能否直接用 CUDA（开发模式）。打包版没有 torch，走外部解释器探测。"""
    try:
        # 动态 import：避免 PyInstaller 把整份 torch 打进 exe
        torch = __import__("torch")
        return bool(torch.cuda.is_available())
    except Exception:  # noqa: BLE001
        return False


def external_cuda(interpreter: str) -> bool:
    """问一下外部解释器里的 torch 有没有可用的 CUDA。"""
    if interpreter in _CUDA_CACHE:
        return _CUDA_CACHE[interpreter]
    available = False
    try:
        probe = run(
            [interpreter, "-c", "import torch; print(1 if torch.cuda.is_available() else 0)"],
            timeout=180,
        )
        available = probe.stdout.decode("utf-8", "ignore").strip().endswith("1")
    except Exception:  # noqa: BLE001
        available = False
    _CUDA_CACHE[interpreter] = available
    return available


GPU_NAME = nvidia_gpu_name()
GPU = gpu_available()
GPU_READY = GPU  # 外部解释器探测是异步的，好了以后置 True
_GPU_LOCK = threading.Lock()


def gpu_ready() -> bool:
    with _GPU_LOCK:
        return GPU_READY


def detect_gpu() -> bool:
    """探测「分离任务能不能用 GPU」：优先本进程，其次外部解释器。"""
    global GPU, GPU_READY
    usable = gpu_available()
    if not usable:
        interpreter = python_for_demucs()
        usable = bool(interpreter and external_cuda(interpreter))
    with _GPU_LOCK:
        GPU = usable
        GPU_READY = True
    if usable:
        LOG.info("检测到 GPU 加速：%s", GPU_NAME or "CUDA 设备")
    return usable


def start_gpu_probe() -> None:
    """放进后台线程跑，别拖慢启动。"""
    threading.Thread(target=detect_gpu, daemon=True).start()

# ---------------------------------------------------------------- 伴奏分离


def _cancelled(jid: str) -> bool:
    with JOBS_LOCK:
        job = JOBS.get(jid)
        return job is None or job.get("status") == "cancelled"


def _install_stems(jid: str, sid: str, model: str, outdir: Path, input_audio: Path) -> None:
    base = outdir / model / input_audio.stem
    vocals = base / "vocals.wav"
    accompaniment = base / "no_vocals.wav"
    if not vocals.exists() or not accompaniment.exists():
        found = list(outdir.rglob("vocals.wav"))
        if not found:
            raise RuntimeError("未找到分离结果")
        vocals = found[0]
        accompaniment = vocals.parent / "no_vocals.wav"
    job_update(jid, pct=96.0, msg="整理音轨")
    with SONG_LOCK:
        meta = read_meta(sid)
        old_tracks = [stem_path(sid, stem) for stem in ("vocals", "accompaniment")]
        revision = time.time_ns()
        new_tracks = [song_dir(sid) / f"{stem}_{revision}.wav" for stem in ("vocals", "accompaniment")]
        try:
            for source, target in zip((vocals, accompaniment), new_tracks):
                shutil.copy2(source, target)
            meta.update(has_stems=True, stem_model=model, stem_revision=revision)
            write_meta(sid, meta)
        except Exception:
            for target in new_tracks:
                target.unlink(missing_ok=True)
            raise
        for target in old_tracks:
            try:
                target.unlink(missing_ok=True)
            except OSError:
                pass
    job_done(jid, "伴奏已就绪")
    # 后台把波形算好，切歌时不用再等
    threading.Thread(target=prefetch_song_peaks, args=(sid,), daemon=True).start()


def separate_worker(jid: str, sid: str, model: str = DEMUCS_MODEL) -> None:
    outdir = TMP / f"demucs_{jid}"
    outdir.mkdir(parents=True, exist_ok=True)  # to_wav / demucs 都要往这里写
    proc: Optional[subprocess.Popen] = None
    try:
        meta = read_meta(sid)
        source = song_dir(sid) / meta["file"]
        input_audio = source
        if source.suffix.lower() != ".wav":
            job_update(jid, pct=1.0, msg="准备音轨")
            input_audio = outdir / "input.wav"
            to_wav(source, input_audio)

        interpreter = python_for_demucs()
        if not interpreter:
            raise RuntimeError(
                "没有找到可用的伴奏分离环境。打包版请在本机安装 Python 与 demucs"
                "（pip install -r requirements.txt），或把解释器路径写进环境变量 VOTAKE_PYTHON。"
            )
        command = [
            interpreter, "-m", "demucs",
            "--two-stems=vocals",
            "-n", model,
            "-o", str(outdir),
            "--filename", "{stem}.{ext}",
            "-d", "cuda" if (GPU or external_cuda(interpreter)) else "cpu",
            str(input_audio),
        ]
        # 限制子进程的线程数：demucs 默认会把所有核心占满，开着别的应用会明显卡顿
        threads = max(2, min(8, (os.cpu_count() or 4) // 2))
        env = dict(os.environ, PYTHONUTF8="1", PYTHONIOENCODING="utf-8",
                   OMP_NUM_THREADS=str(threads), MKL_NUM_THREADS=str(threads),
                   OPENBLAS_NUM_THREADS=str(threads), NUMEXPR_NUM_THREADS=str(threads),
                   PATH=f"{Path(FFMPEG).parent}{os.pathsep}{os.environ.get('PATH', '')}")
        proc = subprocess.Popen(
            command, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
            creationflags=CREATE_NO_WINDOW, env=env,
        )
        job_update(jid, proc=proc, pct=2.0, msg="加载分离模型")
        total_models = 4 if model.endswith("_ft") else 1
        bars_done = 0
        current = 0.0
        downloaded = 0
        decoder = codecs.getincrementaldecoder("utf-8")("replace")
        buffer = ""
        diagnostic = ""
        assert proc.stderr is not None
        while True:
            chunk = proc.stderr.read(512)
            if not chunk:
                break
            if _cancelled(jid):
                raise JobCancelled()
            decoded = decoder.decode(chunk)
            diagnostic = (diagnostic + decoded)[-1500:]
            buffer += decoded
            while True:
                indexes = [index for index in (buffer.find("\r"), buffer.find("\n")) if index >= 0]
                if not indexes:
                    break
                index = min(indexes)
                line, buffer = buffer[:index].strip(), buffer[index + 1:]
                if not line:
                    continue
                if "bag of" in line:
                    match = re.search(r"bag of (\d+) models", line)
                    if match:
                        total_models = int(match.group(1))
                    continue
                if "B/s" in line or "Downloading" in line:
                    downloaded += 1
                    job_update(jid, pct=min(9.0, downloaded * 0.5), msg="下载分离模型")
                    continue
                match = re.search(r"(\d{1,3})%", line.replace(" ", ""))
                if not match:
                    continue
                percent = float(match.group(1))
                if percent >= 99.5:
                    bars_done += 1
                    current = 0.0
                else:
                    current = percent
                done = bars_done + current / 100.0
                pct = 10.0 + 85.0 * min(1.0, done / max(1, total_models))
                job_update(jid, pct=min(95.0, pct), msg=f"分离中 {min(bars_done, total_models)}/{total_models}")

        code = proc.wait()
        if _cancelled(jid):
            raise JobCancelled()
        if code != 0:
            raise RuntimeError(f"Demucs 退出码 {code}：{diagnostic.strip()[-550:]}")
        _install_stems(jid, sid, model, outdir, input_audio)
    except JobCancelled:
        job_update(jid, status="cancelled", msg="已取消", pct=0.0)
        LOG.info("分离任务 %s 已取消", jid)
    except Exception as error:  # noqa: BLE001
        job_fail(jid, str(error))
    finally:
        _kill_tree(proc)
        shutil.rmtree(outdir, ignore_errors=True)
        job_update(jid, proc=None)


# ---------------------------------------------------------------- 分离队列
# demucs 单个任务就会吃满显卡/CPU 和一大块内存，多首一起跑会让整台电脑卡死，
# 所以这里做串行队列：同一时刻只跑一个分离任务，其余排队。

SEP_QUEUE: List[str] = []
SEP_MODELS: Dict[str, str] = {}
SEP_LOCK = threading.Lock()
SEP_ACTIVE: Optional[str] = None


def _refresh_queue_positions() -> None:
    """把排队任务的提示刷新成「排队中 · 前面还有 N 首」。"""
    with SEP_LOCK:
        waiting = [jid for jid in SEP_QUEUE if JOBS.get(jid, {}).get("status") == "queued"]
        active = SEP_ACTIVE
    for index, jid in enumerate(waiting):
        if index == 0 and active is None:
            msg = "排队中 · 马上开始"
        else:
            msg = f"排队中 · 前面还有 {index + (1 if active else 0)} 首"
        job_update(jid, status="queued", pct=0.0, msg=msg)


def queue_info() -> Dict[str, Any]:
    with SEP_LOCK:
        waiting = len([jid for jid in SEP_QUEUE if JOBS.get(jid, {}).get("status") == "queued"])
        return {"active": SEP_ACTIVE, "queued": waiting}


def _run_separation(jid: str, sid: str, model: str) -> None:
    try:
        separate_worker(jid, sid, model)
    finally:
        with SEP_LOCK:
            global SEP_ACTIVE
            if SEP_ACTIVE == jid:
                SEP_ACTIVE = None
            SEP_MODELS.pop(jid, None)
        _refresh_queue_positions()
        _next_separation()


def _next_separation() -> None:
    """有空位时从队列里取出下一个任务开跑。"""
    with SEP_LOCK:
        global SEP_ACTIVE
        if SEP_ACTIVE is not None:
            return
        while SEP_QUEUE:
            jid = SEP_QUEUE.pop(0)
            job = JOBS.get(jid)
            if not job or job.get("status") != "queued":
                SEP_MODELS.pop(jid, None)
                continue
            SEP_ACTIVE = jid
            sid = job.get("sid") or ""
            model = SEP_MODELS.get(jid, DEMUCS_MODEL)
            job_update(jid, status="running", pct=0.0, msg="准备音轨")
            LOG.info("开始分离任务 %s（队列还剩 %d）", jid, len(SEP_QUEUE))
            threading.Thread(target=_run_separation, args=(jid, sid, model), daemon=True).start()
            break
    _refresh_queue_positions()


def start_separation(sid: str, model: str = DEMUCS_MODEL) -> str:
    """为曲目创建（或复用）伴奏分离任务，返回 job id。真正开跑由队列调度。"""
    if model not in DEMUCS_MODELS:
        model = DEMUCS_MODEL
    with SONG_LOCK:
        meta = read_meta(sid)
        for job in running_jobs(sid):
            if job.get("kind") == "separate":
                return job["id"]
        jid = new_job("separate", meta.get("title", ""), sid)
        job_update(jid, status="queued", pct=0.0, msg="排队中")
        with SEP_LOCK:
            SEP_QUEUE.append(jid)
            SEP_MODELS[jid] = model
    _refresh_queue_positions()
    _next_separation()
    return jid


# ---------------------------------------------------------------- 曲库同步

SYNC_LOCK = threading.Lock()
SYNC_STATE: Dict[str, Any] = {
    "status": "idle", "total": 0, "done": 0, "added": 0, "updated": 0,
    "skipped": 0, "failed": 0, "message": "", "errors": [], "started": 0, "finished": 0,
}


def _sync(**kw) -> None:
    with SYNC_LOCK:
        SYNC_STATE.update(kw)


def _sync_add(key: str) -> None:
    with SYNC_LOCK:
        SYNC_STATE[key] = int(SYNC_STATE.get(key, 0)) + 1


def sync_music_worker(audio_dir: Optional[str] = None, lyrics_dir: Optional[str] = None) -> None:
    root = Path(audio_dir).expanduser() if audio_dir else MUSIC_AUDIO
    lyric_root = Path(lyrics_dir).expanduser() if lyrics_dir else None
    try:
        if not root.is_dir():
            raise RuntimeError(f"找不到音乐文件夹：{root}")
        files = sorted(
            path for path in root.rglob("*")
            if path.is_file() and path.suffix.lower() not in VIDEO_EXT
        )
        _sync(status="running", total=len(files), done=0, added=0, updated=0, skipped=0,
              failed=0, message=f"正在扫描 {root}", errors=[], started=time.time(), finished=0)
        by_key, by_source = INDEX.by_match_key()
        for source in files:
            ext = source.suffix.lower()
            if ext not in AUDIO_EXT:
                _sync_add("skipped")
                _sync_add("done")
                continue
            stem = source.stem
            title, artist = split_track_name(stem)
            key = match_key(f"{artist}{title}")
            source_key = match_key(stem)
            existing = by_key.get(key) or by_key.get(source_key)
            staged: Optional[Path] = None
            try:
                if existing:
                    directory = LIB / existing["id"]
                    if attach_local_lyrics(directory, existing, stem, lyric_root):
                        INDEX.touch_song(existing)
                        _sync_add("updated")
                    else:
                        _sync_add("skipped")
                elif source_key in by_source:
                    _sync_add("skipped")
                else:
                    sid = new_song_id()
                    directory = song_dir(sid)
                    staged = TMP / f"sync_{sid}"
                    staged.mkdir()
                    target = staged / f"original{ext}"
                    shutil.copy2(source, target)
                    duration = probe_duration(target)
                    meta = {
                        "id": sid, "title": title, "artist": artist,
                        "file": target.name, "duration": duration,
                        "added": time.time(), "has_stems": False, "video": None,
                        "source_key": source_key, "source_name": source.name,
                        "music_path": str(source),
                    }
                    write_json(staged / "meta.json", meta)
                    shutil.move(str(staged), str(directory))
                    staged = None
                    attach_local_lyrics(directory, meta, stem, lyric_root)
                    by_key[key] = meta
                    by_source.add(source_key)
                    INDEX.touch_song(meta)
                    _sync_add("added")
            except Exception as error:  # noqa: BLE001
                if staged:
                    shutil.rmtree(staged, ignore_errors=True)
                message = f"{source.name}: {error}"
                LOG.warning("同步失败 %s", message)
                with SYNC_LOCK:
                    SYNC_STATE["failed"] += 1
                    if len(SYNC_STATE["errors"]) < 20:
                        SYNC_STATE["errors"].append(message)
            finally:
                with SYNC_LOCK:
                    SYNC_STATE["done"] += 1
                    SYNC_STATE["message"] = f"正在同步 {SYNC_STATE['done']} / {SYNC_STATE['total']}"
        with SYNC_LOCK:
            SYNC_STATE.update(
                status="done", finished=time.time(),
                message=f"同步完成：新增 {SYNC_STATE['added']}，更新 {SYNC_STATE['updated']}，跳过 {SYNC_STATE['skipped']}",
            )
    except Exception as error:  # noqa: BLE001
        LOG.warning("曲库同步失败：%s", error)
        _sync(status="error", finished=time.time(), message=str(error))


def start_music_sync(audio_dir: Optional[str] = None, lyrics_dir: Optional[str] = None) -> Dict[str, Any]:
    with SYNC_LOCK:
        if SYNC_STATE["status"] == "running":
            return dict(SYNC_STATE)
        SYNC_STATE.update(status="running", total=0, done=0, added=0, updated=0, skipped=0,
                          failed=0, message="正在准备同步", errors=[], started=time.time(), finished=0)
        threading.Thread(target=sync_music_worker, args=(audio_dir, lyrics_dir), daemon=True).start()
        return dict(SYNC_STATE)


__all__ = [
    "JOBS", "JOBS_LOCK", "GPU", "GPU_NAME", "GPU_READY", "cancel_all_jobs", "cancel_job", "detect_gpu",
    "gpu_ready", "job_done", "job_fail", "job_public", "job_update", "new_job",
    "running_jobs", "queue_info", "start_gpu_probe", "start_music_sync", "start_separation",
    "sync_music_worker", "SYNC_STATE", "SYNC_LOCK",
]
