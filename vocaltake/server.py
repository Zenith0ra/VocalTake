#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Vocal Take · 本机录唱后端

流程：导入歌曲 -> 分离伴奏 -> 歌词同步 -> 升降调 -> A/B 循环
-> 麦克风录音 -> 混音试听 -> 导出 WAV。

音频在本机处理。在线歌词搜索和模型下载需要联网。
"""
from __future__ import annotations

import hashlib
import json
import math
import mimetypes
import os
import re
import shutil
import subprocess
import time
import urllib.parse
import urllib.request
import uuid
import wave
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator
from starlette.middleware.gzip import GZipMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import config
from . import provision
from . import tasks as _tasks
from .config import (
    MUSIC_DIRS_FROM_ENV,
    AUDIO_EXT,
    CACHE,
    CREATE_NO_WINDOW,
    FFMPEG,
    FROZEN,
    LIB,
    LOG,
    LYRICS_LIBRARY,
    MAX_UPLOAD_BYTES,
    MUSIC_AUDIO,
    PEAK_BUCKETS,
    PREFERENCES,
    RECS,
    ROOT,
    STATIC,
    TMP,
    VIDEO_EXT,
    MediaError,
    python_for_demucs,
    run,
)
from .library import (
    INDEX,
    SONG_LOCK,
    attach_local_lyrics,
    find_local_lyrics,
    lyrics_paths,
    move_to_trash,
    new_song_id,
    new_take_id,
    read_meta,
    read_take,
    song_dir,
    split_track_name,
    take_dir,
    write_json,
    write_meta,
    write_take,
)
from .media import (
    cache_stats,
    extract_audio,
    extract_cover,
    generate_wave_cover,
    normalize_video,
    peaks_for,
    playable,
    poster,
    prewarm_keys,
    probe_duration,
    prune_cache,
    stem_path,
    take_delay,
    take_latency,
    to_wav,
    transcode_slot,
    transposed,
    validate_media,
)
from .tasks import (
    JOBS,
    GPU,
    GPU_NAME,
    SYNC_STATE,
    cancel_all_jobs,
    cancel_job,
    gpu_ready,
    job_public,
    queue_info,
    running_jobs,
    start_gpu_probe,
    start_music_sync,
    start_separation,
)


class Preferences(BaseModel):
    volume: int = Field(default=80, ge=0, le=100)
    auto_next: bool = True
    countdown: bool = True
    # 麦克风链路延迟补偿（毫秒）：录下来的干声比伴奏晚这么多，混音时提前
    latency_ms: int = Field(default=120, ge=0, le=500)
    # 批量导入时扫描的目录，留空则用默认音乐库
    audio_dir: str = Field(default="", max_length=260)
    lyrics_dir: str = Field(default="", max_length=260)
    queue: list[str] = Field(default_factory=list, max_length=10000)
    current: str | None = None

    @field_validator("audio_dir", "lyrics_dir")
    @classmethod
    def _clean_dir(cls, value: str) -> str:
        return value.strip().strip('"').strip("'")


def preferences() -> Preferences:
    try:
        return Preferences.model_validate_json(PREFERENCES.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return Preferences()


app = FastAPI(title="Vocal Take", docs_url=None, redoc_url=None, openapi_url=None)
start_gpu_probe()  # 打包版在这里异步探一次外部解释器能不能用 CUDA
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])
app.add_middleware(GZipMiddleware, minimum_size=1400)


@app.middleware("http")
async def local_origin(request: Request, call_next):
    path = request.url.path
    if path.startswith("/api/"):
        origin = request.headers.get("origin")
        if request.headers.get("sec-fetch-site") in {"cross-site", "same-site"} or (
            origin and origin != f"{request.url.scheme}://{request.url.netloc}"
        ):
            return JSONResponse({"detail": "仅允许从本机应用访问"}, status_code=403)
    started = time.perf_counter()
    response = await call_next(request)
    elapsed = time.perf_counter() - started
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("X-Frame-Options", "DENY")
    if path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store")
    elif path != "/" and not path.endswith(".html"):
        # index.html 里的资源都带 ?v= 版本号，可以放心长缓存
        if "v=" in request.url.query:
            response.headers.setdefault("Cache-Control", "public, max-age=31536000, immutable")
        else:
            response.headers.setdefault("Cache-Control", "public, max-age=3600")
    if elapsed > 1.0:
        LOG.warning("慢请求 %.2fs  %s %s", elapsed, request.method, path)
    elif elapsed > 0.25:
        LOG.info("请求 %.2fs  %s %s", elapsed, request.method, path)
    return response


# ---------------------------------------------------------------- 基础


@app.get("/api/health")
def api_health():
    return {
        "app": "VocalTake",
        "gpu": _tasks.GPU,
        "gpu_ready": gpu_ready(),
        "gpu_name": _tasks.GPU_NAME,
        "jobs": len(running_jobs()),
    }


@app.get("/api/preferences")
def api_get_preferences():
    return preferences().model_dump()


@app.put("/api/preferences")
def api_preferences(value: Preferences):
    queue = [sid for sid in value.queue if re.fullmatch(r"[0-9a-f]{12}", sid)]
    value.queue = list(dict.fromkeys(queue))
    if value.current and not re.fullmatch(r"[0-9a-f]{12}", value.current):
        value.current = None
    write_json(PREFERENCES, value.model_dump())
    return value


def _pref_stamp() -> int:
    try:
        return PREFERENCES.stat().st_mtime_ns
    except OSError:
        return 0


def _checkpoints() -> Path:
    return Path.home() / ".cache" / "torch" / "hub" / "checkpoints"


def demucs_ready() -> bool:
    """本机是否有能跑 demucs 的 Python（打包版不再自带解释器）。"""
    return python_for_demucs() is not None


def _dir_state(value: str) -> Optional[bool]:
    """null=用默认目录，true/false=自定义目录是否存在（路径选错时前端提示重选）。"""
    if not value:
        return None
    return Path(value).is_dir()


@app.get("/api/state")
def api_state(request: Request) -> Response:
    # 先算 ETag、能命中 304 就直接返回，避免为"没变化"的轮询组装整份曲库
    # 注意顺序：count() 首次调用会建立索引并推进 revision，必须先取数量再取 revision
    count = INDEX.count()
    is_gpu = bool(_tasks.GPU)
    is_gpu_ready = bool(gpu_ready())
    is_demucs = bool(demucs_ready())
    is_model = is_demucs and _checkpoints().exists()
    etag = f'W/"{INDEX.revision}-{count}-{_pref_stamp()}-{int(is_gpu)}{int(is_gpu_ready)}{int(is_demucs)}{int(is_model)}"'
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers={"ETag": etag})
    prefs = preferences()
    payload = {
        "songs": INDEX.songs(),
        "preferences": prefs.model_dump(),
        "gpu": is_gpu,
        "gpu_name": _tasks.GPU_NAME,
        "gpu_ready": is_gpu_ready,
        "jobs": [job_public(job) for job in running_jobs()],
        "ffmpeg": FFMPEG,
        "root": str(ROOT),
        "model_ready": is_model,
        "demucs": is_demucs,
        "revision": INDEX.revision,
        "frozen": FROZEN,
        "defaults": {
            "audio_dir": str(MUSIC_AUDIO),
            "lyrics_dir": str(LYRICS_LIBRARY),
            # env = 由 local.cmd / 环境变量指定；home = 系统默认的音乐目录
            "source": "env" if MUSIC_DIRS_FROM_ENV else "home",
        },
        "folder_state": {
            "audio": _dir_state(prefs.audio_dir),
            "lyrics": _dir_state(prefs.lyrics_dir),
        },
    }
    body = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    return Response(body, media_type="application/json", headers={"ETag": etag})


# ---------------------------------------------------------------- 曲库同步


@app.post("/api/library/sync")
def api_library_sync_start(payload: Optional[Dict[str, Any]] = None):
    audio_dir = (payload or {}).get("audio_dir") or ""
    lyrics_dir = (payload or {}).get("lyrics_dir") or ""
    if audio_dir or lyrics_dir:
        current = preferences()
        current.audio_dir = audio_dir or current.audio_dir
        current.lyrics_dir = lyrics_dir or current.lyrics_dir
        write_json(PREFERENCES, current.model_dump())
    prefs = preferences()
    return start_music_sync(prefs.audio_dir or None, prefs.lyrics_dir or None)


@app.get("/api/jobs")
def api_jobs():
    return {"jobs": [job_public(job) for job in running_jobs()], "queue": queue_info()}


# ---------------------------------------------------------------- 分离环境按需安装


@app.get("/api/separation/status")
def api_separation_status():
    return provision.status()


@app.post("/api/separation/install")
def api_separation_install(payload: Optional[Dict[str, Any]] = None):
    data = payload or {}
    if provision.status().get("running"):
        raise HTTPException(409, "正在安装，请稍候")
    mirror = data.get("mirror") or os.environ.get("VOTAKE_PIP_INDEX") or None
    return provision.start(mirror=mirror)


@app.post("/api/separation/cancel")
def api_separation_cancel():
    provision.cancel()
    return provision.status()


@app.post("/api/system/pick-folder")
async def api_pick_folder(payload: Optional[Dict[str, Any]] = None):
    """弹出 Windows 现代文件资源管理器风格文件夹选择框（IFileOpenDialog + FOS_PICKFOLDERS）。"""
    initial = str((payload or {}).get("initial") or "").strip().replace("'", "''")
    script = (
        "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false);\n"
        "$cs = @'\n"
        "using System;\n"
        "using System.Runtime.InteropServices;\n"
        "public static class ModernFolderPicker {\n"
        '    [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]\n'
        "    private class FileOpenDialog {}\n"
        '    [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]\n'
        "    private interface IFileOpenDialog {\n"
        "        [PreserveSig] int Show(IntPtr parent);\n"
        "        void SetFileTypes(); void SetFileTypeIndex(); void GetFileTypeIndex(); void Advise(); void Unadvise();\n"
        "        void SetOptions(uint fos);\n"
        "        void GetOptions(out uint fos);\n"
        "        void SetDefaultFolder(IShellItem psi);\n"
        "        void SetFolder(IShellItem psi);\n"
        "        void GetFolder(out IShellItem ppsi);\n"
        "        void GetCurrentSelection(out IShellItem ppsi);\n"
        "        void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);\n"
        "        void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);\n"
        "        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);\n"
        "        void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);\n"
        "        void SetFileNameLabel();\n"
        "        void GetResult(out IShellItem ppsi);\n"
        "        void AddPlace(); void SetDefaultExtension(); void Close(); void SetClientGuid(); void ClearClientData(); void SetFilter();\n"
        "    }\n"
        '    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]\n'
        "    private interface IShellItem {\n"
        "        void BindToHandler(); void GetParent();\n"
        "        void GetDisplayName(uint sigdnName, [MarshalAs(UnmanagedType.LPWStr)] out string ppszName);\n"
        "        void GetAttributes(); void Compare();\n"
        "    }\n"
        '    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = true)]\n'
        "    private static extern int SHCreateItemFromParsingName(string pszPath, IntPtr pbc, ref Guid riid, out IShellItem ppv);\n"
        "    public static string Pick(string initialDir) {\n"
        "        var dlg = (IFileOpenDialog)new FileOpenDialog();\n"
        "        uint opt;\n"
        "        dlg.GetOptions(out opt);\n"
        "        dlg.SetOptions(opt | 0x20 | 0x40);\n"
        '        dlg.SetTitle("选择文件夹");\n'
        "        if (!string.IsNullOrEmpty(initialDir) && System.IO.Directory.Exists(initialDir)) {\n"
        "            Guid g = typeof(IShellItem).GUID;\n"
        "            IShellItem folder;\n"
        "            if (SHCreateItemFromParsingName(initialDir, IntPtr.Zero, ref g, out folder) == 0 && folder != null) {\n"
        "                dlg.SetFolder(folder);\n"
        "            }\n"
        "        }\n"
        "        if (dlg.Show(IntPtr.Zero) == 0) {\n"
        "            IShellItem item;\n"
        "            dlg.GetResult(out item);\n"
        "            string path;\n"
        "            item.GetDisplayName(0x80058000, out path);\n"
        '            return path ?? "";\n'
        "        }\n"
        '        return "";\n'
        "    }\n"
        "}\n"
        "'@\n"
        "Add-Type -TypeDefinition $cs -ErrorAction Stop;\n"
        f"[Console]::Out.Write([ModernFolderPicker]::Pick('{initial}'))"
    )
    try:
        proc = await run_in_threadpool(
            subprocess.run,
            ["powershell", "-NoProfile", "-STA", "-Command", script],
            capture_output=True, timeout=300, creationflags=CREATE_NO_WINDOW,
        )
        raw = proc.stdout or b""
        path = raw.decode("utf-8", "replace").strip().lstrip("\ufeff")
        if "\ufffd" in path:
            path = raw.decode("gbk", "ignore").strip()
        return {"path": path}
    except Exception as error:  # noqa: BLE001
        LOG.warning("选择文件夹失败：%s", error)
        return {"path": ""}


@app.get("/api/library/sync")
def api_library_sync_status():
    return dict(SYNC_STATE)


# ---------------------------------------------------------------- 导入 / 编辑


async def _save_upload(upload: UploadFile, target: Path) -> int:
    total = 0
    with target.open("wb") as handle:
        while chunk := await upload.read(1 << 20):
            total += len(chunk)
            if total > MAX_UPLOAD_BYTES:
                handle.close()
                target.unlink(missing_ok=True)
                raise HTTPException(413, "文件太大，请选择 2 GB 以内的音频或视频")
            handle.write(chunk)
    return total


@app.post("/api/songs")
async def api_import(
    file: UploadFile = File(...),
    title: str = Form(""),
    artist: str = Form(""),
    mode: str = Form("ask"),
    target: str = Form(""),
):
    name = os.path.basename(file.filename or "track")
    ext = Path(name).suffix.lower()
    is_video = ext in VIDEO_EXT
    if ext not in AUDIO_EXT and not is_video:
        raise HTTPException(400, f"不支持的格式 {ext}")
    filename_stem = Path(name).stem
    parsed_title, parsed_artist = split_track_name(filename_stem)
    final_title = (title.strip() or parsed_title)[:200]
    final_artist = (artist.strip() or parsed_artist)[:200]
    mode = (mode or "ask").strip().lower()
    if mode not in ("ask", "replace", "keep", "attach"):
        raise HTTPException(400, "未知的导入方式")

    existing = None
    if target.strip():
        if not song_dir(target.strip()).exists():
            raise HTTPException(404, "目标曲目不存在")
        existing = read_meta(target.strip())
    elif mode != "keep":
        existing = find_duplicate(final_title, final_artist)

    # 同名歌曲：默认把 MV 挂到已有曲目上；已经占着同名资源的才让用户决定
    if existing and mode == "ask":
        existing_meta = read_meta(existing["id"])
        has_video = bool(existing_meta.get("video"))
        has_audio = bool(existing_meta.get("file"))
        if is_video and not has_video:
            mode = "attach"
        elif not is_video and not has_audio:
            mode = "attach"
        else:
            raise _duplicate_error(existing, "video" if is_video else "audio")

    sid = new_song_id()
    staged = TMP / f"song_{sid}"
    staged.mkdir(parents=True, exist_ok=True)
    source = staged / (f"video_source{ext}" if is_video else f"original{ext}")
    try:
        await _save_upload(file, source)
        if existing and mode in ("attach", "replace"):
            return await _merge_into(existing, sid, staged, source, is_video, filename_stem)

        if is_video:
            video_duration = await run_in_threadpool(validate_media, source, b": Video:")
            if video_duration <= 0:
                raise HTTPException(400, "无法识别视频文件")
            audio_path = staged / "original.m4a"
            try:
                await run_in_threadpool(extract_audio, source, audio_path)
            except MediaError as error:
                raise HTTPException(400, str(error)) from error
            duration = await run_in_threadpool(probe_duration, audio_path) or video_duration
            revision = time.time_ns()
            normalized = staged / "video_normalized.mp4"
            try:
                await run_in_threadpool(normalize_video, source, normalized)
            except MediaError as error:
                raise HTTPException(400, str(error)) from error
            video_name = f"video_{revision}.mp4"
            normalized.replace(staged / video_name)
            source.unlink(missing_ok=True)
            meta = {
                "id": sid, "title": final_title, "artist": final_artist,
                "file": "original.m4a", "duration": duration, "added": time.time(),
                "has_stems": False, "video": video_name, "video_revision": revision,
            }
            write_json(staged / "meta.json", meta)
            staged.rename(song_dir(sid))
            attach_local_lyrics(song_dir(sid), meta, filename_stem)
            INDEX.touch_song(meta)
            job = _auto_separate(sid)
            return {**meta, **({"job": job} if job else {})}

        duration = await run_in_threadpool(validate_media, source, b": Audio:")
        if duration <= 0:
            raise HTTPException(400, "无法识别音频或音频文件为空")
        meta = {
            "id": sid, "title": final_title, "artist": final_artist,
            "file": source.name, "duration": duration, "added": time.time(),
            "has_stems": False, "video": None,
        }
        write_json(staged / "meta.json", meta)
        staged.rename(song_dir(sid))
        attach_local_lyrics(song_dir(sid), meta, filename_stem)
        INDEX.touch_song(meta)
        job = _auto_separate(sid)
        return {**meta, **({"job": job} if job else {})}
    finally:
        if staged.exists():
            shutil.rmtree(staged, ignore_errors=True)


def _identity(text: str) -> str:
    return re.sub(r"[\s\-_.,，、·・'\"!！?？()（）\[\]【】《》]+", "", (text or "").lower())


def _identity_loose(text: str) -> str:
    """去掉括号里的补充说明再比：“千本桜 (千本樱)” 与 “千本桜” 算同一首。"""
    stripped = re.sub(r"[\(（\[【][^\)）\]】]*[\)）\]】]", "", text or "")
    return _identity(stripped) or _identity(text)


def find_duplicate(title: str, artist: str) -> Optional[Dict[str, Any]]:
    """同名曲目：优先歌手也对得上的，同分时取最早导入的那条（用户眼里的“原版”）。"""
    want_title = _identity(title)
    want_loose = _identity_loose(title)
    if not want_title:
        return None
    want_artist = _identity(artist)
    matches: List[tuple] = []
    for song in INDEX.songs():
        have_title = _identity(song.get("title", ""))
        if have_title != want_title and _identity_loose(song.get("title", "")) != want_loose:
            continue
        have_artist = _identity(song.get("artist", ""))
        if want_artist and have_artist and have_artist != want_artist:
            continue
        score = 1 if (want_artist and have_artist == want_artist) else 0
        matches.append((score, song.get("added", 0), song))
    if not matches:
        return None
    matches.sort(key=lambda item: (-item[0], item[1]))
    return matches[0][2]


def _duplicate_error(song: Dict[str, Any], kind: str) -> HTTPException:
    brief = {
        "id": song.get("id"),
        "title": song.get("title") or "",
        "artist": song.get("artist") or "",
        "duration": song.get("duration") or 0,
        "has_video": bool(song.get("has_video") or song.get("video")),
        "has_stems": bool(song.get("has_stems")),
    }
    return HTTPException(409, {"conflict": kind, "existing": brief})


async def _merge_into(
    existing: Dict[str, Any],
    staged_sid: str,
    staged: Path,
    source: Path,
    is_video: bool,
    filename_stem: str,
) -> Dict[str, Any]:
    """把刚上传的文件挂到已有曲目上：MV 共存，音频则替换并重置分离结果。"""
    sid = existing["id"]
    target_dir = song_dir(sid)
    with SONG_LOCK:
        meta = read_meta(sid)
        if is_video:
            normalized = staged / "video_normalized.mp4"
            try:
                await run_in_threadpool(validate_media, source, b": Video:")
                await run_in_threadpool(normalize_video, source, normalized)
            except MediaError as error:
                raise HTTPException(400, str(error)) from error
            revision = time.time_ns()
            video_name = f"video_{revision}.mp4"
            normalized.replace(target_dir / video_name)
            old_video = meta.get("video")
            meta["video"] = video_name
            meta["video_revision"] = revision
            write_meta(sid, meta)
            if old_video and old_video != video_name:
                (target_dir / old_video).unlink(missing_ok=True)
        else:
            duration = await run_in_threadpool(validate_media, source, b": Audio:")
            if duration <= 0:
                raise HTTPException(400, "无法识别音频或音频文件为空")
            old_file = meta.get("file")
            new_name = f"original{source.suffix.lower()}"
            for stale in target_dir.glob("accompaniment_*.wav"):
                stale.unlink(missing_ok=True)
            for stale in target_dir.glob("vocals_*.wav"):
                stale.unlink(missing_ok=True)
            source.replace(target_dir / new_name)
            if old_file and old_file != new_name:
                (target_dir / old_file).unlink(missing_ok=True)
            meta["file"] = new_name
            meta["duration"] = duration
            meta["has_stems"] = False
            meta.pop("stem_revision", None)
            write_meta(sid, meta)
            attach_local_lyrics(target_dir, meta, filename_stem)
        INDEX.touch_song(meta)
    if not is_video:
        job = _auto_separate(sid)
        return {**meta, "replaced": True, **({"job": job} if job else {})}
    return {**meta, "merged": True}


def _auto_separate(sid: str) -> Optional[str]:
    try:
        return start_separation(sid)
    except Exception as error:  # noqa: BLE001
        LOG.warning("自动分离失败 %s: %s", sid, error)
        return None


@app.patch("/api/songs/{sid}")
def api_update(sid: str, payload: Dict[str, Any]):
    with SONG_LOCK:
        meta = read_meta(sid)
        for name in ("title", "artist"):
            if name in payload:
                value = payload[name]
                if not isinstance(value, str) or len(value) > 200 or (name == "title" and not value.strip()):
                    raise HTTPException(400, "曲目信息无效")
                meta[name] = value.strip()
        if "lyrics_offset" in payload:
            offset = payload["lyrics_offset"]
            if type(offset) is not int or abs(offset) > 10000:
                raise HTTPException(400, "歌词偏移须在正负 10 秒内")
            meta["lyrics_offset"] = offset
        write_meta(sid, meta)
        return meta


@app.delete("/api/songs/{sid}")
def api_delete(sid: str):
    with SONG_LOCK:
        if not song_dir(sid).exists():
            return {"ok": True}
        if running_jobs(sid):
            raise HTTPException(409, "请等待伴奏分离完成")
        if move_to_trash(song_dir(sid), f"{sid}_") is None:
            raise HTTPException(500, "删除失败，请检查文件是否被占用")
        for take in INDEX.takes(sid):
            move_to_trash(take_dir(take["id"]), "take_")
        INDEX.drop_song(sid)
    return {"ok": True}


@app.post("/api/songs/{sid}/separate")
def api_separate(sid: str, model: str = config.DEMUCS_MODEL):
    return {"job": start_separation(sid, model)}


@app.get("/api/jobs/{jid}")
def api_job(jid: str):
    job = JOBS.get(jid)
    if not job:
        raise HTTPException(404, "任务不存在")
    return job_public(job)


@app.delete("/api/jobs")
def api_cancel_all_jobs():
    return cancel_all_jobs()


@app.delete("/api/jobs/{jid}")
def api_cancel_job(jid: str):
    result = cancel_job(jid)
    if not result.get("ok"):
        raise HTTPException(404, result.get("error") or "任务不存在")
    return result


@app.post("/api/songs/{sid}/prewarm")
def api_prewarm(sid: str, payload: Optional[Dict[str, Any]] = None):
    """提前生成相邻调性的预览音轨，按 +/- 时几乎立即响应。"""
    payload = payload or {}
    read_meta(sid)
    keys = payload.get("keys")
    if not isinstance(keys, list):
        keys = [-1, 1]
    keys = sorted({max(-6, min(6, int(key))) for key in keys if isinstance(key, (int, float))} - {0})
    stem = payload.get("stem") if payload.get("stem") in {"original", "accompaniment", "vocals"} else "accompaniment"
    stem = stem if stem_path(sid, stem).exists() else "original"
    if keys:
        import threading

        threading.Thread(target=prewarm_keys, args=(sid, stem, keys), daemon=True).start()
    return {"ok": True, "keys": keys, "stem": stem}


# ---------------------------------------------------------------- 波形 / 歌词


@app.get("/api/songs/{sid}/peaks")
def api_peaks(sid: str, stem: str = "accompaniment",
              buckets: int = Query(PEAK_BUCKETS, ge=200, le=20000)):
    return {"peaks": peaks_for(stem_path(sid, stem), buckets)}


@app.get("/api/songs/{sid}/lyrics")
def api_get_lyrics(sid: str):
    meta = read_meta(sid)
    lyrics, translation_path = lyrics_paths(sid)
    translation = translation_path.read_text(encoding="utf-8", errors="replace") if translation_path.exists() else ""
    if not lyrics.exists():
        return {"lrc": "", "translation": translation, "source": None}
    text = lyrics.read_text(encoding="utf-8", errors="replace")
    has_word = bool(re.search(r"<\s*\d{1,3}:\d{2}", text))
    prefs = preferences()
    custom_dir = Path(prefs.lyrics_dir) if prefs.lyrics_dir else None
    source = None
    local = find_local_lyrics(meta.get("title", ""), meta.get("artist", ""), lyrics_dir=custom_dir)
    if meta.get("lyrics_source_name"):
        source = {"kind": "local", "name": meta["lyrics_source_name"], "word": has_word}
    else:
        try:
            if local and local.is_file() and local.read_bytes() == lyrics.read_bytes():
                source = {
                    "kind": "local", "name": local.name, "path": str(local),
                    "word": has_word,
                }
        except OSError:
            source = None
    if source is None and text.strip():
        source = {"kind": "saved", "name": "已保存歌词", "word": has_word}
    return {"lrc": text, "translation": translation, "source": source}


def _local_lyrics_roots() -> List[Path]:
    prefs = preferences()
    roots: List[Path] = []
    for raw in (prefs.lyrics_dir, str(LYRICS_LIBRARY), prefs.audio_dir, str(MUSIC_AUDIO)):
        if not raw:
            continue
        p = Path(raw)
        if p.is_dir() and p not in roots:
            roots.append(p)
    return roots


@app.get("/api/lyrics/local")
def api_local_lyrics_list(q: str = ""):
    """列出本地歌词目录中的 .lrc 文件供用户手动搜索和选用。"""
    query = q.strip().lower()
    tokens = [tok for tok in re.split(r"\s+", query) if tok]
    results: List[Dict[str, Any]] = []
    seen: set[str] = set()
    roots = _local_lyrics_roots()
    for root in roots:
        try:
            entries = sorted(root.rglob("*.lrc"), key=lambda p: p.name.lower())
        except OSError:
            continue
        for item in entries:
            low = item.name.lower()
            if low.endswith((".trans.lrc", "_tr.lrc", ".tr.lrc", "-tr.lrc")):
                continue
            key = str(item.resolve()).lower()
            if key in seen:
                continue
            if tokens and not all(tok in low for tok in tokens):
                continue
            seen.add(key)
            try:
                head = item.read_text(encoding="utf-8", errors="replace")[:600]
            except OSError:
                continue
            has_word = bool(re.search(r"<\s*\d{1,3}:\d{2}", head))
            preview_lines = [
                re.sub(r"\[[^\]]*\]|<[^>]*>", "", ln).strip()
                for ln in head.splitlines()
                if not re.match(r"^\[(ti|ar|al|by|offset):", ln.strip(), re.I)
            ]
            preview = " / ".join([ln for ln in preview_lines if ln][:2])[:100]
            results.append({
                "name": item.name,
                "stem": item.stem,
                "path": str(item),
                "word": has_word,
                "preview": preview,
            })
            if len(results) >= 40:
                return {"results": results, "dirs": [str(r) for r in roots]}
    return {"results": results, "dirs": [str(r) for r in roots]}


@app.post("/api/songs/{sid}/lyrics/local")
def api_apply_local_lyrics(sid: str, payload: Dict[str, Any]):
    """将本地歌词库里选中的 .lrc（及同名译文）绑定到指定曲目。"""
    raw_path = str(payload.get("path") or "").strip()
    if not raw_path:
        raise HTTPException(400, "未指定歌词文件")
    target = Path(raw_path)
    if not target.is_file() or target.suffix.lower() != ".lrc":
        raise HTTPException(404, "本地歌词文件不存在")
    # 安全校验：确保文件位于允许的本地歌词/音频目录内
    resolved = target.resolve()
    if not any(resolved.is_relative_to(r.resolve()) for r in _local_lyrics_roots()):
        raise HTTPException(403, "只能选用已配置的本地歌词目录中的文件")
    text = target.read_text(encoding="utf-8", errors="replace")
    if len(text) > 1_000_000:
        raise HTTPException(400, "歌词文件过大")
    with SONG_LOCK:
        meta = read_meta(sid)
        lrc_path, trans_path = lyrics_paths(sid)
        tmp = lrc_path.with_suffix(".new.lrc")
        tmp.write_text(text, encoding="utf-8")
        tmp.replace(lrc_path)
        # 顺手检查同目录下是否有同名译文（.trans.lrc / _tr.lrc）
        trans_found = None
        for suffix in (".trans.lrc", "_tr.lrc", ".tr.lrc", "-tr.lrc"):
            cand = target.with_name(target.stem + suffix)
            if cand.is_file():
                trans_found = cand
                break
        if trans_found:
            t_tmp = trans_path.with_suffix(".new.lrc")
            t_tmp.write_text(trans_found.read_text(encoding="utf-8", errors="replace"), encoding="utf-8")
            t_tmp.replace(trans_path)
        meta["has_lyrics"] = True
        meta["lyrics_source_name"] = target.name
        write_meta(sid, meta)
        INDEX.touch_song(meta)
    return {"ok": True, "name": target.name}


@app.post("/api/songs/{sid}/lyrics")
def api_set_lyrics(sid: str, payload: Dict[str, Any]):
    text = payload.get("lrc", "")
    if not isinstance(text, str) or len(text) > 1_000_000:
        raise HTTPException(400, "歌词格式无效或文件过大")
    with SONG_LOCK:
        read_meta(sid)
        path, _ = lyrics_paths(sid)
        if text.strip():
            temp = path.with_suffix(".new.lrc")
            temp.write_text(text, encoding="utf-8")
            temp.replace(path)
        else:
            path.unlink(missing_ok=True)
    INDEX.bump()
    return {"ok": True, "chars": len(text)}


def lrclib_search(query: str) -> List[Dict[str, Any]]:
    url = "https://lrclib.net/api/search?" + urllib.parse.urlencode({"q": query})
    request = urllib.request.Request(url, headers={"User-Agent": "VocalTake/1.0 (local)"})
    with urllib.request.urlopen(request, timeout=15) as response:
        data = json.loads(response.read().decode("utf-8"))
    results = []
    for item in data[:12]:
        if not item.get("syncedLyrics") and not item.get("plainLyrics"):
            continue
        results.append({
            "id": item.get("id"),
            "track": item.get("trackName"),
            "artist": item.get("artistName"),
            "album": item.get("albumName"),
            "duration": item.get("duration"),
            "synced": bool(item.get("syncedLyrics")),
            "syncedLyrics": item.get("syncedLyrics") or "",
            "plainLyrics": item.get("plainLyrics") or "",
        })
    return results


@app.get("/api/lyrics/search")
def api_lyrics_search(q: str):
    if not q.strip():
        return {"results": []}
    try:
        return {"results": lrclib_search(q)}
    except Exception as error:  # noqa: BLE001
        raise HTTPException(502, f"歌词服务不可用：{error}") from error


# ---------------------------------------------------------------- MV


@app.post("/api/songs/{sid}/video")
async def api_upload_video(sid: str, file: UploadFile = File(...)):
    name = os.path.basename(file.filename or "mv.mp4")
    ext = Path(name).suffix.lower()
    if ext not in VIDEO_EXT:
        raise HTTPException(400, "仅支持 mp4 / mov 等视频")
    read_meta(sid)
    revision = time.time_ns()
    staged = TMP / f"video_{uuid.uuid4().hex}{ext}"
    normalized = TMP / f"video_{uuid.uuid4().hex}.mp4"
    try:
        await _save_upload(file, staged)
        if await run_in_threadpool(validate_media, staged, b": Video:") <= 0:
            raise HTTPException(400, "无法识别视频文件")
        try:
            await run_in_threadpool(normalize_video, staged, normalized)
        except MediaError as error:
            raise HTTPException(400, str(error)) from error
        with SONG_LOCK:
            meta = read_meta(sid)
            previous = meta.get("video")
            destination = song_dir(sid) / f"video_{revision}.mp4"
            normalized.replace(destination)
            # 旧封面帧来自旧视频，清掉让下次重新抽帧
            meta.pop("cover", None)
            meta.pop("cover_revision", None)
            meta.update(video=destination.name, video_revision=revision)
            write_meta(sid, meta)
            if previous:
                try:
                    (song_dir(sid) / previous).unlink(missing_ok=True)
                except OSError:
                    pass
        return {"ok": True, "video": destination.name}
    finally:
        staged.unlink(missing_ok=True)
        normalized.unlink(missing_ok=True)


# ---------------------------------------------------------------- 流式播放


MIME = {
    ".wav": "audio/wav", ".mp3": "audio/mpeg", ".m4a": "audio/mp4",
    ".flac": "audio/flac", ".ogg": "audio/ogg", ".opus": "audio/ogg",
    ".aiff": "audio/aiff", ".aif": "audio/aiff", ".aac": "audio/aac",
    ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm",
    ".mkv": "video/x-matroska", ".m4v": "video/mp4",
}


def media_file(path: Path, mime: Optional[str] = None, **kw) -> Response:
    if not path.is_file():
        raise HTTPException(404, "媒体文件不存在")
    mime = mime or MIME.get(path.suffix.lower()) or mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    return FileResponse(path, media_type=mime, **kw)


@app.get("/api/songs/{sid}/audio")
@app.head("/api/songs/{sid}/audio")
def api_audio(sid: str, stem: str = "accompaniment", key: int = 0):
    path = playable(transposed(sid, stem, max(-6, min(6, key)), "preview"), sid)
    return media_file(path)


@app.get("/api/songs/{sid}/video")
def api_video(sid: str):
    meta = read_meta(sid)
    if not meta.get("video"):
        raise HTTPException(404, "无 MV")
    path = song_dir(sid) / meta["video"]
    if path.suffix.lower() != ".mp4" or not path.is_file():
        with SONG_LOCK:
            meta = read_meta(sid)
            path = song_dir(sid) / meta["video"]
            if path.suffix.lower() != ".mp4":
                if not path.is_file():
                    raise HTTPException(404, "MV 文件不存在")
                revision = meta.get("video_revision") or time.time_ns()
                normalized = path.with_name(f"video_{revision}_play.mp4")
                try:
                    normalize_video(path, normalized)
                except MediaError as error:
                    raise HTTPException(500, str(error)) from error
                previous = path
                meta["video"] = normalized.name
                write_meta(sid, meta)
                previous.unlink(missing_ok=True)
                path = normalized
    return media_file(path, "video/mp4")


_COVER_LOCKS_GUARD = None
_COVER_LOCKS: Dict[str, Any] = {}


def _cover_lock(sid: str):
    global _COVER_LOCKS_GUARD
    if _COVER_LOCKS_GUARD is None:
        import threading as _th
        _COVER_LOCKS_GUARD = _th.Lock()
    with _COVER_LOCKS_GUARD:
        lock = _COVER_LOCKS.get(sid)
        if lock is None:
            import threading as _th
            lock = _th.Lock()
            _COVER_LOCKS[sid] = lock
        return lock


@app.get("/api/songs/{sid}/cover")
def api_cover(sid: str):
    """专辑封面：优先内嵌原图；没有原图就用舞台单曲碟默认封面（不占全局 SONG_LOCK）。"""
    meta = read_meta(sid)
    directory = song_dir(sid)
    if meta.get("video"):
        frame = poster(directory / meta["video"])
        if frame:
            return FileResponse(frame, media_type="image/jpeg")

    jpg = directory / "cover.jpg"
    if jpg.is_file() and jpg.stat().st_size > 0:
        return FileResponse(jpg, media_type="image/jpeg")
    png = directory / "cover.png"
    if png.is_file() and png.stat().st_size > 0 and meta.get("cover_style") == "stage_a":
        return FileResponse(png, media_type="image/png")

    with _cover_lock(sid):
        meta = read_meta(sid)
        if jpg.is_file() and jpg.stat().st_size > 0:
            return FileResponse(jpg, media_type="image/jpeg")
        if png.is_file() and png.stat().st_size > 0 and meta.get("cover_style") == "stage_a":
            return FileResponse(png, media_type="image/png")
        source = directory / meta["file"]
        if not source.is_file():
            raise HTTPException(404, "音频文件不存在")
        revision = time.time_ns()
        if extract_cover(source, jpg):
            with SONG_LOCK:
                m = read_meta(sid)
                m.update(cover="cover.jpg", cover_revision=revision)
                write_meta(sid, m)
            return FileResponse(jpg, media_type="image/jpeg")
        if generate_wave_cover(source, png):
            with SONG_LOCK:
                m = read_meta(sid)
                m.update(cover="cover.png", cover_style="stage_a", cover_revision=revision)
                write_meta(sid, m)
            return FileResponse(png, media_type="image/png")
    raise HTTPException(404, "无法生成封面")


@app.get("/api/songs/{sid}/poster")
def api_poster(sid: str):
    meta = read_meta(sid)
    if not meta.get("video"):
        raise HTTPException(404, "无 MV")
    frame = poster(song_dir(sid) / meta["video"])
    if not frame:
        raise HTTPException(404, "无封面")
    return FileResponse(frame, media_type="image/jpeg")


# ---------------------------------------------------------------- 录音（take）


@app.post("/api/songs/{sid}/takes")
async def api_new_take(
    sid: str,
    file: UploadFile = File(...),
    offset: float = Form(0.0),
    key: int = Form(0),
    title: str = Form(""),
):
    read_meta(sid)
    if not math.isfinite(offset) or not 0 <= offset <= 86400 or not -6 <= key <= 6:
        raise HTTPException(400, "录音参数无效")
    tid = new_take_id()
    directory = TMP / f"take_{tid}"
    directory.mkdir(parents=True, exist_ok=True)
    raw = directory / "raw.webm"
    await _save_upload(file, raw)
    wav = directory / "vocal.wav"
    try:
        await run_in_threadpool(to_wav, raw, wav, ac=2)
    except Exception as error:  # noqa: BLE001
        shutil.rmtree(directory, ignore_errors=True)
        raise HTTPException(500, f"录音转码失败：{error}") from error
    raw.unlink(missing_ok=True)
    meta = {
        "id": tid,
        "song_id": sid,
        "song_title": "",
        "title": (title.strip()[:120] or time.strftime("%m-%d %H:%M")),
        "offset": round(float(offset), 3),
        "key": int(key),
        "latency": round(preferences().latency_ms / 1000.0, 3),
        "nudge": 0,
        "created": time.time(),
        "duration": await run_in_threadpool(probe_duration, wav),
    }
    try:
        with SONG_LOCK:
            meta["song_title"] = read_meta(sid).get("title", "")
            write_json(directory / "meta.json", meta)
            directory.rename(take_dir(tid))
        INDEX.touch_take(meta)
    finally:
        if directory.exists():
            shutil.rmtree(directory, ignore_errors=True)
    return meta


@app.get("/api/takes/{tid}/vocal")
def api_take_vocal(tid: str):
    read_take(tid)
    return media_file(take_dir(tid) / "vocal.wav", "audio/wav")


@app.get("/api/takes/{tid}/peaks")
def api_take_peaks(tid: str, buckets: int = Query(PEAK_BUCKETS, ge=200, le=4000)):
    read_take(tid)
    return {"peaks": peaks_for(take_dir(tid) / "vocal.wav", buckets)}


@app.get("/api/takes/{tid}/mix")
def api_take_mix(
    tid: str,
    inst: float = Query(1.0, ge=0.0, le=1.5),
    voc: float = Query(1.0, ge=0.0, le=1.5),
    delay: float = -999.0,
    key: Optional[int] = None,
    fmt: str = "wav",
    hq: int = 0,
    download: int = 0,
):
    take = read_take(tid)
    if delay == -999.0:
        delay = take_delay(take)
    key = take.get("key", 0) if key is None else key
    if not math.isfinite(delay) or abs(delay) > 86400 or not -6 <= key <= 6 or fmt not in ("wav", "mp3"):
        raise HTTPException(400, "混音参数无效")
    quality = "hq" if (hq or download) else "preview"
    vocal = take_dir(tid) / "vocal.wav"
    if not vocal.is_file():
        raise HTTPException(404, "录音干声文件缺失")
    song = read_meta(take["song_id"])
    has_stems = stem_path(take["song_id"], "accompaniment").is_file()
    signature = (
        f"{tid}|{inst:.3f}|{voc:.3f}|{delay:.3f}|{key}|{fmt}|{has_stems}|"
        f"{song.get('stem_revision', 0)}|{quality}"
    )
    sig = hashlib.sha256(signature.encode()).hexdigest()[:12]
    out = CACHE / f"mix_{tid}_{sig}.{fmt}"
    inst_path = transposed(take["song_id"], "accompaniment" if has_stems else "original", key, quality)

    if not out.exists():
        tmp = out.with_name(f"{out.name}.part.{fmt}")
        delay_ms = int(round(delay * 1000))
        if delay_ms >= 0:
            alignment = f"adelay={delay_ms}:all=1"
        else:
            alignment = f"atrim=start={-delay_ms / 1000:.3f},asetpts=PTS-STARTPTS"
        filter_complex = (
            f"[0:a]volume={inst:.3f}[a];"
            f"[1:a]volume={voc:.3f},{alignment}[b];"
            f"[a][b]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.97[out]"
        )
        codec = ["-c:a", "pcm_s16le"] if fmt == "wav" else ["-c:a", "libmp3lame", "-b:a", "192k"]
        with transcode_slot():
            result = run([
                FFMPEG, "-y", "-v", "error",
                "-i", str(inst_path), "-i", str(vocal),
                "-filter_complex", filter_complex, "-map", "[out]",
                "-ar", "44100", "-ac", "2", *codec, str(tmp),
            ])
        if result.returncode != 0 or not tmp.exists():
            tmp.unlink(missing_ok=True)
            raise HTTPException(500, "混音失败：" + (result.stderr or b"").decode("utf-8", "replace")[-300:])
        tmp.replace(out)
    if download:
        filename = f"{take.get('song_title') or 'take'}-{take.get('title') or 'mix'}.{fmt}".replace("/", "_")
        return FileResponse(out, media_type="audio/wav" if fmt == "wav" else "audio/mpeg",
                            filename=filename)
    return media_file(out, "audio/wav" if fmt == "wav" else "audio/mpeg")


@app.get("/api/takes/{tid}/vocal/download")
def api_take_vocal_download(tid: str):
    take = read_take(tid)
    path = take_dir(tid) / "vocal.wav"
    return FileResponse(path, media_type="audio/wav",
                        filename=f"{take.get('song_title') or 'take'}-{take.get('title')}-人声.wav")


def _vocal_frame_time(take: Dict[str, Any], song_time: float) -> float:
    """歌曲时间 -> 干声文件里的秒数（补偿录音链路延迟）。"""
    return song_time - float(take.get("offset") or 0.0) + take_latency(take)


@app.post("/api/takes/{tid}/punch")
def api_punch_take(tid: str, source: str = Form(...), start: float = Form(...), end: float = Form(...)):
    target = read_take(tid)
    segment = read_take(source)
    if segment.get("song_id") != target.get("song_id"):
        raise HTTPException(400, "片段与作品不属于同一首歌")
    if not (math.isfinite(start) and math.isfinite(end) and end > start):
        raise HTTPException(400, "片段范围无效")
    first = _vocal_frame_time(target, start)
    last = _vocal_frame_time(target, end)
    duration = float(target.get("duration", 0.0))
    if first < -0.02 or last > duration + 0.02:
        raise HTTPException(400, "片段超出这条作品的范围")
    source_vocal = take_dir(source) / "vocal.wav"
    target_vocal = take_dir(tid) / "vocal.wav"
    if not source_vocal.is_file() or not target_vocal.is_file():
        raise HTTPException(404, "录音干声文件缺失")

    converted: Optional[Path] = None
    try:
        with wave.open(str(target_vocal), "rb") as handle:
            params = handle.getparams()
            target_frames = handle.readframes(handle.getnframes())
        if params.nchannels not in (1, 2) or params.sampwidth != 2:
            raise HTTPException(500, "作品干声格式暂不支持")
        frame_size = params.nchannels * params.sampwidth
        with wave.open(str(source_vocal), "rb") as handle:
            source_params = handle.getparams()
            source_frames = handle.readframes(handle.getnframes())
        if (source_params.nchannels != params.nchannels or source_params.sampwidth != params.sampwidth
                or source_params.framerate != params.framerate):
            converted = TMP / f"punch_{uuid.uuid4().hex}.wav"
            to_wav(source_vocal, converted, ar=params.framerate, ac=params.nchannels)
            with wave.open(str(converted), "rb") as handle:
                source_frames = handle.readframes(handle.getnframes())

        total_frames = len(target_frames) // frame_size
        start_frame = max(0, min(total_frames, round(first * params.framerate)))
        end_frame = max(start_frame, min(total_frames, round(last * params.framerate)))
        replace_bytes = (end_frame - start_frame) * frame_size
        if len(source_frames) < replace_bytes:
            source_frames += b"\x00" * (replace_bytes - len(source_frames))
        else:
            source_frames = source_frames[:replace_bytes]
        merged = target_frames[: start_frame * frame_size] + source_frames + target_frames[end_frame * frame_size:]

        new_id = new_take_id()
        new_dir = take_dir(new_id)
        new_dir.mkdir(parents=True, exist_ok=True)
        with wave.open(str(new_dir / "vocal.wav"), "wb") as handle:
            handle.setnchannels(params.nchannels)
            handle.setsampwidth(params.sampwidth)
            handle.setframerate(params.framerate)
            handle.writeframes(merged)
        new_meta = dict(target)
        new_meta.update(
            id=new_id,
            title=f"{target.get('title') or '录音'} · 重录",
            created=time.time(),
            duration=round(len(merged) / frame_size / params.framerate, 3),
            punch={"source": source, "start": start, "end": end},
        )
        write_take(new_meta)
        return new_meta
    finally:
        if converted:
            converted.unlink(missing_ok=True)


@app.delete("/api/takes/{tid}")
def api_delete_take(tid: str):
    with SONG_LOCK:
        if not take_dir(tid).exists():
            return {"ok": True}
        if move_to_trash(take_dir(tid), "take_") is None:
            raise HTTPException(500, "删除失败，请检查文件是否被占用")
        INDEX.drop_take(tid)
    return {"ok": True}


@app.post("/api/takes/{tid}")
@app.patch("/api/takes/{tid}")
async def api_update_take(tid: str, payload: Dict[str, Any]):
    with SONG_LOCK:
        take = read_take(tid)
        if "title" in payload:
            value = payload["title"]
            if not isinstance(value, str) or not value.strip() or len(value) > 120:
                raise HTTPException(400, "作品名称无效")
            take["title"] = value.strip()
        if "offset" in payload:
            value = payload["offset"]
            if not isinstance(value, (int, float)) or isinstance(value, bool) or not math.isfinite(value):
                raise HTTPException(400, "起点无效")
            if not 0 <= float(value) <= 86400:
                raise HTTPException(400, "起点超出范围")
            take["offset"] = round(float(value), 3)
        if "nudge" in payload:
            value = payload["nudge"]
            if not isinstance(value, (int, float)) or isinstance(value, bool) or not math.isfinite(value):
                raise HTTPException(400, "对齐偏移无效")
            if not -2000 <= float(value) <= 2000:
                raise HTTPException(400, "对齐偏移须在正负 2 秒内")
            take["nudge"] = int(round(float(value)))
        return write_take(take)


@app.post("/api/open-folder")
async def api_open_folder(payload: Dict[str, Any]):
    target = {"library": LIB, "recordings": RECS}.get(payload.get("location"), ROOT)
    if payload.get("song"):
        target = song_dir(payload["song"])
    elif payload.get("take"):
        target = take_dir(payload["take"])
    if not target.is_dir():
        raise HTTPException(404, "文件夹不存在")
    if os.name == "nt":
        os.startfile(str(target))  # noqa: S606
    return {"ok": True, "path": str(target)}


# ---------------------------------------------------------------- 缓存


@app.get("/api/cache")
def api_cache():
    return cache_stats()


@app.post("/api/cache/clean")
def api_cache_clean():
    return prune_cache(force=True)


# ---------------------------------------------------------------- 静态资源

from .library import migrate_library  # noqa: E402

migrate_library()

# 启动时在后台收拾一次缓存（残留 .part、超期文件、超出上限的部分）
import threading  # noqa: E402

threading.Thread(target=prune_cache, daemon=True).start()

app.mount("/", StaticFiles(directory=str(STATIC), html=True), name="static")


def main() -> None:
    import uvicorn

    port = int(os.environ.get("VOTAKE_PORT", "8770"))
    url = f"http://127.0.0.1:{port}"
    print(f"Vocal Take  ->  {url}   (GPU: {'on' if GPU else 'off'}, ffmpeg: {FFMPEG})")
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")


if __name__ == "__main__":
    main()
