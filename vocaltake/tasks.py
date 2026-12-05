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


def _demucs_env() -> Dict[str, str]:
    # 限制子进程的线程数：demucs 默认会把所有核心占满，开着别的应用会明显卡顿
    threads = max(2, min(8, (os.cpu_count() or 4) // 2))
    return dict(os.environ, PYTHONUTF8="1", PYTHONIOENCODING="utf-8",
                OMP_NUM_THREADS=str(threads), MKL_NUM_THREADS=str(threads),
                OPENBLAS_NUM_THREADS=str(threads), NUMEXPR_NUM_THREADS=str(threads),
                PATH=f"{Path(FFMPEG).parent}{os.pathsep}{os.environ.get('PATH', '')}")


def separate_batch_worker(batch: List[Any], model: str = DEMUCS_MODEL) -> None:
    """一批同一模型的任务只起一个 demucs 进程。

    demucs 每启动一次都要 import torch 再把模型权重读进显存（约 20 秒），
    逐首起进程会让「分离 20 首」里有一半时间在重复加载模型。这里把队列里
    同一模型的歌一次性喂给 demucs（它本来就能接收多个文件），模型只加载一次。
    """
    jobs = [(str(item[0]), str(item[1])) for item in batch]
    workdir = TMP / f"demucs_{uuid.uuid4().hex[:8]}"
    input_dir = workdir / "input"
    outdir = workdir / "out"
    input_dir.mkdir(parents=True, exist_ok=True)
    outdir.mkdir(parents=True, exist_ok=True)
    proc: Optional[subprocess.Popen] = None
    prepared: List[Any] = []  # (jid, sid, 输入文件)
    diagnostic = ""
    try:
        interpreter = python_for_demucs()
        if not interpreter:
            raise RuntimeError(
                "没有找到可用的伴奏分离环境。打包版请在本机安装 Python 与 demucs"
                "（pip install -r requirements.txt），或把解释器路径写进环境变量 VOTAKE_PYTHON。"
            )
        for jid, sid in jobs:
            if _cancelled(jid):
                continue
            meta = read_meta(sid)
            source = song_dir(sid) / meta["file"]
            # 用 sid 当文件名：demucs 按输入文件名建输出子目录，同名会互相覆盖
            target = input_dir / f"{sid}.wav"
            job_update(jid, pct=1.0, msg="准备音轨")
            if source.suffix.lower() == ".wav":
                shutil.copy2(source, target)
            else:
                to_wav(source, target)
            prepared.append((jid, sid, target))
        if not prepared:
            return

        command = [
            interpreter, "-m", "demucs",
            "--two-stems=vocals",
            "-n", model,
            "-o", str(outdir),
            # {track} = 输入文件名（我们用的是 sid），每首歌一个子目录，不会互相覆盖
            "--filename", "{track}/{stem}.{ext}",
            "-d", "cuda" if (GPU or external_cuda(interpreter)) else "cpu",
            *[str(path) for _jid, _sid, path in prepared],
        ]
        # demucs 的「Separating track …」打在 stdout、进度条打在 stderr，
        # 合成一路读才不会漏（PYTHONUNBUFFERED 保证顺序不乱）
        proc = subprocess.Popen(
            command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            creationflags=CREATE_NO_WINDOW, env=dict(_demucs_env(), PYTHONUNBUFFERED="1"),
        )
        for index, (jid, _sid, _path) in enumerate(prepared):
            # 批次里只有正在跑的那首显示「加载分离模型」，排队的保持排队提示
            if index == 0:
                job_update(jid, proc=proc, pct=2.0, msg="加载分离模型")
            else:
                job_update(jid, proc=proc)

        total_models = 4 if model.endswith("_ft") else 1
        bars_done = 0
        current_pct = 0.0
        downloaded = 0
        active: Optional[str] = None
        active_label = ""
        decoder = codecs.getincrementaldecoder("utf-8")("replace")
        buffer = ""
        assert proc.stdout is not None
        while True:
            chunk = proc.stdout.read(512)
            if not chunk:
                break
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
                if "Separating track" in line:
                    # 换下一首歌：进度条重新计数，队列里把它标成「正在分离」
                    name = line.split("Separating track", 1)[1].strip().strip('"').strip("'")
                    stem = Path(name.replace("\\", "/")).stem
                    match = next(((index, item) for index, item in enumerate(prepared)
                                  if item[1] == stem), None)
                    if match:
                        slot, item = match
                        active = item[0]
                        bars_done = 0
                        current_pct = 0.0
                        active_label = f"第 {slot + 1}/{len(prepared)} 首 · " if len(prepared) > 1 else ""
                        _begin_batch_item(item[0], slot + 1, len(prepared))
                    continue
                if "bag of" in line:
                    found = re.search(r"bag of (\d+) models", line)
                    if found:
                        total_models = int(found.group(1))
                    continue
                if "B/s" in line or "Downloading" in line:
                    downloaded += 1
                    if active:
                        job_update(active, pct=min(9.0, downloaded * 0.5), msg="下载分离模型")
                    continue
                found = re.search(r"(\d{1,3})%", line.replace(" ", ""))
                if not found or not active:
                    continue
                percent = float(found.group(1))
                if percent >= 99.5:
                    bars_done += 1
                    current_pct = 0.0
                else:
                    current_pct = percent
                done = bars_done + current_pct / 100.0
                pct = 10.0 + 85.0 * min(1.0, done / max(1, total_models))
                job_update(active, pct=min(95.0, pct),
                           msg=f"{active_label}分离中 {min(bars_done, total_models)}/{total_models}")

        code = proc.wait()
        # 进程结束后统一收结果：中途被取消时，已经跑完的那几首仍然要装上
        for jid, sid, path in prepared:
            if _cancelled(jid):
                continue
            if (JOBS.get(jid) or {}).get("status") == "queued":
                # 这一批还没轮到它（例如正在跑的那首被取消，整个进程被结束），
                # 留在队列里让下一批接着跑，不能算失败
                continue
            base = outdir / model / sid
            if not (base / "vocals.wav").exists() or not (base / "no_vocals.wav").exists():
                job_fail(jid, f"Demucs 没有输出结果（退出码 {code}）：{diagnostic.strip()[-400:]}")
                continue
            try:
                _install_stems(jid, sid, model, outdir, path)
            except Exception as error:  # noqa: BLE001
                job_fail(jid, str(error))
    except Exception as error:  # noqa: BLE001
        LOG.exception("分离任务失败")
        for jid, _sid in jobs:
            if not _cancelled(jid):
                job_fail(jid, str(error))
    finally:
        _kill_tree(proc)
        shutil.rmtree(workdir, ignore_errors=True)
        for jid, _sid in jobs:
            job_update(jid, proc=None)


def _begin_batch_item(jid: str, index: int = 1, total: int = 1) -> None:
    """batched demucs 里轮到某一首：把它从排队中移到正在分离。"""
    with SEP_LOCK:
        if jid in SEP_QUEUE:
            SEP_QUEUE.remove(jid)
        global SEP_ACTIVE
        SEP_ACTIVE = jid
    message = f"分离中 · 第 {index}/{total} 首" if total > 1 else "分离中"
    job_update(jid, status="running", pct=10.0, msg=message)
    _refresh_queue_positions()


# ---------------------------------------------------------------- 分离队列
# demucs 单个任务就会吃满显卡/CPU 和一大块内存，多首一起跑会让整台电脑卡死，
# 所以这里做串行队列：同一时刻只跑一个分离任务，其余排队。

# 一次 demucs 进程最多带几首歌：模型只加载一次，队列里有几首就能省几份加载时间
SEP_BATCH_MAX = 16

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


def _run_separation(batch: List[Any], model: str) -> None:
    try:
        separate_batch_worker(batch, model)
    finally:
        with SEP_LOCK:
            global SEP_ACTIVE
            SEP_ACTIVE = None
            for jid, _sid in batch:
                job = JOBS.get(str(jid)) or {}
                if job.get("status") == "queued":
                    # 这一批没轮到它（例如进程被取消），留在队列里下一批继续
                    continue
                SEP_MODELS.pop(str(jid), None)
                if jid in SEP_QUEUE:
                    SEP_QUEUE.remove(jid)
        _refresh_queue_positions()
        _next_separation()


def _queued_batch(model: str, limit: int) -> List[Any]:
    """从队首挑出同一模型、同一时刻能一起跑的任务（不改动队列）。"""
    if limit <= 0:
        return []
    picked: List[Any] = []
    with SEP_LOCK:
        for jid in list(SEP_QUEUE):
            job = JOBS.get(jid)
            if not job or job.get("status") != "queued":
                continue
            if SEP_MODELS.get(jid, DEMUCS_MODEL) != model:
                continue
            picked.append((jid, job.get("sid") or ""))
            if len(picked) >= limit:
                break
    return picked


def _next_separation() -> None:
    """有空位时从队列里取出下一个任务开跑（同一模型的多首合成一批）。"""
    with SEP_LOCK:
        global SEP_ACTIVE
        if SEP_ACTIVE is not None:
            return
        head: Optional[Any] = None
        while SEP_QUEUE:
            jid = SEP_QUEUE.pop(0)
            job = JOBS.get(jid)
            if not job or job.get("status") != "queued":
                SEP_MODELS.pop(jid, None)
                continue
            SEP_ACTIVE = jid
            head = (jid, job.get("sid") or "")
            model = SEP_MODELS.get(jid, DEMUCS_MODEL)
            break
    if head is None:
        return
    batch_head = head
    job_update(batch_head[0], status="running", pct=0.0, msg="准备音轨")
    threading.Thread(target=_delayed_start, args=(batch_head, model), daemon=True).start()
    _refresh_queue_positions()


# 多选一次提交的是几十个并发请求，先等一小会儿把同一批任务收进队列，
# 再合成一次 demucs 调用；否则第一批只装进一两首，省不下模型加载时间。
BATCH_GRACE = 1.4


def _delayed_start(head: Any, model: str) -> None:
    time.sleep(BATCH_GRACE)
    batch = [head, *_queued_batch(model, SEP_BATCH_MAX - 1)]
    LOG.info("开始分离 %d 首（队列还剩 %d）", len(batch), len(SEP_QUEUE))
    _run_separation(batch, model)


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
