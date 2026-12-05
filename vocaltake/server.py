#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""录唱间 VocalTake · 本机录唱后端

流程：导入歌曲 -> 分离伴奏 -> 歌词同步 -> 升降调 -> A/B 循环
-> 麦克风录音 -> 混音试听 -> 导出 WAV。

音频在本机处理。在线歌词搜索和模型下载需要联网。
"""
from __future__ import annotations

import codecs
import hashlib
import json
import math
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid
import urllib.parse
import urllib.request
import wave
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

# ---------------------------------------------------------------- 路径与配置

ROOT = Path(__file__).resolve().parent.parent
APP_DIR = Path(__file__).resolve().parent
STATIC = APP_DIR / "static"
LIB = ROOT / "data" / "library"
CACHE = ROOT / "data" / "cache"
TMP = ROOT / "data" / "tmp"
RECS = ROOT / "recordings"
PREFERENCES = ROOT / "data" / "preferences.json"
MUSIC_ROOT = Path(os.environ.get("VOTAKE_MUSIC_DIR", str(Path.home() / "Music")))
LYRICS_LIBRARY = Path(os.environ.get("VOTAKE_LYRICS_DIR", str(MUSIC_ROOT / "歌词")))
MUSIC_AUDIO = Path(os.environ.get("VOTAKE_MUSIC_AUDIO", str(MUSIC_ROOT / "音频")))
for d in (LIB, CACHE, TMP, RECS):
    d.mkdir(parents=True, exist_ok=True)

AUDIO_EXT = {".mp3", ".m4a", ".wav", ".aiff", ".aif", ".flac", ".ogg", ".opus", ".wma", ".aac"}
VIDEO_EXT = {".mp4", ".mov", ".m4v", ".webm", ".mkv"}
STEMS = ("original", "accompaniment", "vocals")
DEMUCS_MODEL = "htdemucs_ft"


def find_ffmpeg() -> str:
    cand = [ROOT / "bin" / "ffmpeg.exe", ROOT / "bin" / "ffmpeg"]
    for c in cand:
        if c.exists():
            return str(c)
    local = shutil.which("ffmpeg")
    if local:
        return local
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        raise RuntimeError("找不到 FFmpeg。请运行 setup.cmd 安装依赖，或将 FFmpeg 加入 PATH。") from None


FFMPEG = find_ffmpeg()
CREATE_NO_WINDOW = 0x08000000 if os.name == "nt" else 0


def run(cmd: List[str], **kw) -> subprocess.CompletedProcess:
    return subprocess.run(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        creationflags=CREATE_NO_WINDOW,
        **kw,
    )


# ---------------------------------------------------------------- 通用工具


def sid_for(name: str) -> str:
    return uuid.uuid4().hex[:12]


def song_dir(sid: str) -> Path:
    if not re.fullmatch(r"[0-9a-f]{12}", sid):
        raise HTTPException(404, "曲目不存在")
    return LIB / sid


def read_meta(sid: str) -> Dict[str, Any]:
    p = song_dir(sid) / "meta.json"
    if not p.exists():
        raise HTTPException(404, "曲目不存在")
    return json.loads(p.read_text(encoding="utf-8"))


def write_json(path: Path, data: Dict[str, Any]) -> None:
    temp = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    try:
        temp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


def write_meta(sid: str, meta: Dict[str, Any]) -> None:
    write_json(song_dir(sid) / "meta.json", meta)


SONG_LOCK = threading.RLock()


_DUR_RE = re.compile(r"Duration:\s*(\d+):(\d+):(\d+\.?\d*)")


def probe_duration(path: Path) -> float:
    try:
        r = run([FFMPEG, "-hide_banner", "-i", str(path)])
        m = _DUR_RE.search(r.stderr.decode("utf-8", "replace"))
        if m:
            h, mi, s = m.groups()
            return int(h) * 3600 + int(mi) * 60 + float(s)
    except Exception:
        pass
    return 0.0


def validate_media(path: Path, stream: bytes) -> float:
    result = run([FFMPEG, "-hide_banner", "-i", str(path)])
    match = _DUR_RE.search(result.stderr.decode("utf-8", "replace"))
    if stream not in result.stderr or not match:
        return 0.0
    hours, minutes, seconds = map(float, match.groups())
    return hours * 3600 + minutes * 60 + seconds


def poster(path: Path) -> Optional[Path]:
    """视频封面帧。"""
    out = CACHE / f"poster_{hashlib.md5(str(path).encode()).hexdigest()[:10]}.jpg"
    if out.exists():
        return out
    r = run([FFMPEG, "-y", "-v", "error", "-ss", "3", "-i", str(path), "-frames:v", "1", "-q:v", "4", str(out)])
    return out if out.exists() and r.returncode == 0 else None


def split_track_name(stem: str) -> tuple[str, str]:
    """把「歌手 - 歌名」文件名拆成标题和歌手，保留括号里的版本信息。"""
    text = re.sub(r"^\s*【[^】]{1,24}】\s*", "", str(stem or "")).strip()
    text = re.sub(r"^\s*\[[^\]]{1,24}\]\s*", "", text).strip()
    text = re.sub(r"^\s*(?:官方\s*MV|MV|Music\s*Video)\s*[-:：]?\s*", "", text, flags=re.I).strip()
    parts = re.split(r"\s+[-–—－]\s+", text, maxsplit=1)
    if len(parts) == 2 and parts[0].strip() and parts[1].strip():
        artist, title = parts[0].strip(), parts[1].strip()
    else:
        artist, title = "", text
    title = re.sub(r"-[0-9a-f]{16,}(?:-\d+)*(?:-[0-9A-F]+)?$", "", title, flags=re.I).strip()
    title = re.sub(r"\s*\(\d+\)\s*$", "", title).strip()
    return title or text, artist


def _match_key(text: str) -> str:
    return re.sub(r"[\s\-—–－_·・.，,、:：!！?？'\"“”‘’()（）\[\]【】]+", "", str(text or "")).lower()


def find_local_lyrics(title: str, artist: str = "", filename_stem: str = "") -> Optional[Path]:
    if not LYRICS_LIBRARY.is_dir():
        return None
    stems = []
    for candidate in (
        filename_stem,
        f"{artist} - {title}" if artist and title else "",
        title,
    ):
        value = str(candidate or "").strip()
        if value and value not in stems:
            stems.append(value)
    for stem in stems:
        path = LYRICS_LIBRARY / f"{stem}.lrc"
        if path.is_file():
            return path
    wanted = {_match_key(stem) for stem in stems if _match_key(stem)}
    if not wanted:
        return None
    found: List[tuple[int, Path]] = []
    for path in LYRICS_LIBRARY.glob("*.lrc"):
        name = path.name
        if name.endswith(".trans.lrc") or name.endswith(".translated.lrc"):
            continue
        base = re.sub(r"\.lrc$", "", name, flags=re.I)
        if _match_key(base) in wanted:
            found.append((0, path))
    return sorted(found, key=lambda item: item[0])[0][1] if found else None


def find_local_translation(title: str, artist: str = "", filename_stem: str = "") -> Optional[Path]:
    if not LYRICS_LIBRARY.is_dir():
        return None
    stems = []
    for candidate in (
        filename_stem,
        f"{artist} - {title}" if artist and title else "",
        title,
    ):
        value = str(candidate or "").strip()
        if value and value not in stems:
            stems.append(value)
    for stem in stems:
        path = LYRICS_LIBRARY / f"{stem}.trans.lrc"
        if path.is_file():
            return path
    wanted = {_match_key(stem) for stem in stems if _match_key(stem)}
    if not wanted:
        return None
    for path in LYRICS_LIBRARY.glob("*.trans.lrc"):
        base = re.sub(r"\.trans\.lrc$", "", path.name, flags=re.I)
        if _match_key(base) in wanted:
            return path
    return None


def attach_local_lyrics(directory: Path, meta: Dict[str, Any], filename_stem: str = "") -> bool:
    changed = False
    lyrics = directory / "lyrics.lrc"
    source = find_local_lyrics(meta.get("title", ""), meta.get("artist", ""), filename_stem)
    if lyrics.is_file() and lyrics.stat().st_size > 0:
        # 已有歌词：如果本地版本有逐字标签而现有只是行级，则换成更完整的本地版本
        if source:
            try:
                existing = lyrics.read_text(encoding="utf-8", errors="replace")
                local = source.read_text(encoding="utf-8", errors="replace")
                if re.search(r"<\s*\d{1,3}:\d{2}", local) and not re.search(r"<\s*\d{1,3}:\d{2}", existing):
                    lyrics.write_bytes(source.read_bytes())
                    changed = True
            except OSError:
                pass
    elif source:
        try:
            lyrics.write_bytes(source.read_bytes())
            changed = True
        except OSError:
            pass
    translation = find_local_translation(meta.get("title", ""), meta.get("artist", ""), filename_stem)
    trans_path = directory / "lyrics.trans.lrc"
    if translation and not trans_path.is_file():
        try:
            trans_path.write_bytes(translation.read_bytes())
            changed = True
        except OSError:
            pass
    return changed


def extract_cover(src: Path, dst: Path) -> bool:
    """提取音频内嵌专辑封面。"""
    tmp = dst.with_suffix(".part.jpg")
    result = run([
        FFMPEG, "-y", "-v", "error", "-i", str(src),
        "-map", "0:v:0", "-frames:v", "1", "-c:v", "mjpeg", "-q:v", "3", str(tmp),
    ])
    if result.returncode == 0 and tmp.exists() and tmp.stat().st_size > 0:
        tmp.replace(dst)
        return True
    tmp.unlink(missing_ok=True)
    return False


def generate_wave_cover(src: Path, dst: Path) -> bool:
    """没有内嵌封面时，用真实波形生成无文字的透明封面层。"""
    try:
        from PIL import Image, ImageDraw
    except Exception:
        tmp = dst.with_suffix(".part.png")
        result = run([
            FFMPEG, "-y", "-v", "error", "-i", str(src),
            "-filter_complex", "aformat=channel_layouts=mono,showwavespic=s=600x600:colors=#ff4d6d:scale=sqrt",
            "-frames:v", "1", "-c:v", "png", str(tmp),
        ])
        if result.returncode == 0 and tmp.exists() and tmp.stat().st_size > 0:
            tmp.replace(dst)
            return True
        tmp.unlink(missing_ok=True)
        return False
    try:
        import math as _math

        peaks = peaks_for(src, 160)
        size = 600
        image = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        draw = ImageDraw.Draw(image)
        center = size / 2
        inner = size * .18
        max_outer = size * .34
        draw.ellipse(
            [(center - inner, center - inner), (center + inner, center + inner)],
            outline=(255, 255, 255, 44),
            width=1,
        )
        count = len(peaks)
        for index, peak in enumerate(peaks):
            angle = (index / max(1, count)) * _math.tau - _math.pi / 2
            outer = inner + 7 + (max(0.0, min(1.0, float(peak))) ** .7) * (max_outer - inner)
            x1 = center + _math.cos(angle) * inner
            y1 = center + _math.sin(angle) * inner
            x2 = center + _math.cos(angle) * outer
            y2 = center + _math.sin(angle) * outer
            draw.line([(x1, y1), (x2, y2)], fill=(255, 77, 109, 150), width=2)
        image.save(dst)
        return dst.exists() and dst.stat().st_size > 0
    except Exception:
        return False


def migrate_library() -> None:
    """启动时修正旧曲目的「歌手 - 歌名」，并匹配本地逐字歌词。"""
    try:
        dirs = list(LIB.iterdir())
    except OSError:
        return
    for directory in dirs:
        meta_path = directory / "meta.json"
        if not directory.is_dir() or not meta_path.exists():
            continue
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        changed = False
        title = str(meta.get("title", "")).strip()
        artist = str(meta.get("artist", "")).strip()
        if title and not artist:
            next_title, next_artist = split_track_name(title)
            if next_artist:
                meta["title"] = next_title
                meta["artist"] = next_artist
                title, artist = next_title, next_artist
                changed = True
        if attach_local_lyrics(directory, meta):
            pass
        if changed:
            try:
                write_json(meta_path, meta)
            except OSError:
                pass


def to_wav(src: Path, dst: Path, ar: int = 44100, ac: int = 2) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_suffix(".part.wav")
    r = run(
        [FFMPEG, "-y", "-v", "error", "-i", str(src), "-vn",
         "-ac", str(ac), "-ar", str(ar), "-c:a", "pcm_s16le", str(tmp)]
    )
    if r.returncode != 0 or not tmp.exists():
        raise RuntimeError("转码失败: " + r.stderr.decode("utf-8", "replace")[-400:])
    tmp.replace(dst)


def extract_audio(src: Path, dst: Path) -> None:
    """从视频中抽出 192k AAC 音轨，供播放、波形和伴奏分离使用。"""
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_suffix(".part.m4a")
    r = run(
        [FFMPEG, "-y", "-v", "error", "-i", str(src), "-vn",
         "-ac", "2", "-ar", "44100", "-c:a", "aac", "-b:a", "192k", str(tmp)]
    )
    if r.returncode != 0 or not tmp.exists() or tmp.stat().st_size == 0:
        raise RuntimeError("视频没有可用的音轨: " + r.stderr.decode("utf-8", "replace")[-400:])
    tmp.replace(dst)


def normalize_video(src: Path, dst: Path) -> None:
    """把 MV 收成浏览器能直接播放的 MP4；H.264/AAC 只重封装，不重编码。"""
    info = run([FFMPEG, "-hide_banner", "-i", str(src)]).stderr.decode("utf-8", "replace")
    video_codec = re.search(r"Video:\s*([a-zA-Z0-9_]+)", info)
    audio_codec = re.search(r"Audio:\s*([a-zA-Z0-9_]+)", info)
    video_name = video_codec.group(1).lower() if video_codec else ""
    audio_name = audio_codec.group(1).lower() if audio_codec else ""
    copy_video = video_name in {"h264", "avc1"}
    copy_audio = audio_name in {"aac", "mp3"}
    tmp = dst.with_suffix(".part.mp4")
    base = [FFMPEG, "-y", "-v", "error", "-i", str(src), "-map", "0:v:0", "-map", "0:a:0?"]
    if copy_video:
        cmd = [*base, "-c:v", "copy", "-c:a", "copy" if copy_audio else "aac",
               "-b:a", "192k", "-movflags", "+faststart", "-f", "mp4", str(tmp)]
    else:
        cmd = [*base, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
               "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
               "-movflags", "+faststart", "-f", "mp4", str(tmp)]
    result = run(cmd)
    if result.returncode != 0 or not tmp.exists() or tmp.stat().st_size == 0:
        raise RuntimeError("MV 转码失败: " + result.stderr.decode("utf-8", "replace")[-400:])
    tmp.replace(dst)


# ---------------------------------------------------------------- 波形峰值

PEAK_BUCKETS = 1400


def peaks_for(path: Path, buckets: int = PEAK_BUCKETS) -> List[float]:
    if not path.is_file():
        raise HTTPException(404, "音轨文件缺失")
    key = hashlib.md5(f"{path}|{path.stat().st_mtime_ns}|{buckets}".encode()).hexdigest()[:12]
    cache = CACHE / f"peaks_{key}.json"
    if cache.exists():
        try:
            return json.loads(cache.read_text())
        except Exception:
            pass
    raw = run(
        [FFMPEG, "-v", "error", "-i", str(path), "-ac", "1", "-ar", "4000",
         "-f", "s16le", "-acodec", "pcm_s16le", "-"]
    ).stdout
    import array

    a = array.array("h")
    a.frombytes(raw[: len(raw) - (len(raw) % 2)])
    n = len(a)
    if n == 0:
        return [0.0] * buckets
    step = max(1, n // buckets)
    out: List[float] = []
    for i in range(0, n, step):
        chunk = a[i : i + step]
        if not chunk:
            break
        mx = max(max(chunk), -min(chunk))
        out.append(round(min(1.0, mx / 32768.0), 3))
    if len(out) > buckets:
        out = out[:buckets]
    while len(out) < buckets:
        out.append(0.0)
    try:
        cache.write_text(json.dumps(out))
    except Exception:
        pass
    return out


# ---------------------------------------------------------------- 升降调

_PITCH_LOCK = threading.Lock()


def stem_path(sid: str, stem: str) -> Path:
    meta = read_meta(sid)
    d = song_dir(sid)
    if stem == "original":
        return d / meta["file"]
    if stem in {"accompaniment", "vocals"}:
        revision = meta.get("stem_revision", 0)
        return d / (f"{stem}_{revision}.wav" if revision else f"{stem}.wav")
    raise HTTPException(400, "未知音轨")


def transposed(sid: str, stem: str, key: int, fast: bool = False) -> Path:
    src = stem_path(sid, stem)
    if not src.exists():
        raise HTTPException(404, "音轨文件缺失，请先分离伴奏")
    if key == 0:
        return src
    suffix = src.stem.removeprefix(stem) if stem != "original" else ""
    quality = "_preview" if fast else ""
    dst = CACHE / f"{sid}_{stem}_k{key:+d}{suffix}{quality}.wav"
    if dst.exists():
        return dst
    with _PITCH_LOCK:
        if dst.exists():
            return dst
        factor = 2 ** (key / 12.0)
        tmp = dst.with_suffix(".part.wav")
        if fast:
            # 播放用的快速变调：先归一到 44.1k，再用采样率变调 + 时长还原。
            # 音质略低于 rubberband，但换调几乎立即完成；导出仍走高质量。
            audio_filter = f"aresample=44100,asetrate=44100*{factor:.6f},atempo={1 / factor:.6f}"
        else:
            audio_filter = f"rubberband=pitch={factor:.6f}"
        r = run(
            [FFMPEG, "-y", "-v", "error", "-i", str(src),
             "-af", audio_filter, "-ar", "44100", "-ac", "2",
             "-c:a", "pcm_s16le", str(tmp)]
        )
        if r.returncode != 0 or not tmp.exists():
            raise HTTPException(500, "变调失败：" + r.stderr.decode("utf-8", "replace")[-300:])
        tmp.replace(dst)
    return dst


# ---------------------------------------------------------------- 任务队列

JOBS: Dict[str, Dict[str, Any]] = {}
JOBS_LOCK = threading.Lock()


def new_job(kind: str, title: str = "") -> str:
    jid = uuid.uuid4().hex[:10]
    with JOBS_LOCK:
        JOBS[jid] = {"id": jid, "kind": kind, "title": title, "pct": 0.0,
                     "msg": "排队中", "status": "running", "error": None,
                     "started": time.time()}
    return jid


def job_update(jid: str, **kw) -> None:
    with JOBS_LOCK:
        if jid in JOBS:
            JOBS[jid].update(kw)


def job_done(jid: str, msg: str = "完成") -> None:
    job_update(jid, pct=100.0, msg=msg, status="done")


def job_fail(jid: str, err: str) -> None:
    job_update(jid, status="error", error=err, msg="失败")


def gpu_available() -> bool:
    try:
        import torch

        return bool(torch.cuda.is_available())
    except Exception:
        return False


GPU = gpu_available()


def separate_worker(jid: str, sid: str, model: str = DEMUCS_MODEL) -> None:
    outdir = TMP / f"demucs_{jid}"
    try:
        meta = read_meta(sid)
        src = song_dir(sid) / meta["file"]
        input_audio = src
        if src.suffix.lower() != ".wav":
            job_update(jid, pct=1.0, msg="准备音轨")
            input_audio = outdir / "input.wav"
            to_wav(src, input_audio)
        cmd = [
            sys.executable, "-m", "demucs",
            "--two-stems=vocals",
            "-n", model,
            "-o", str(outdir),
            "--filename", "{stem}.{ext}",
            "-d", "cuda" if GPU else "cpu",
            str(input_audio),
        ]
        env = dict(os.environ, PYTHONUTF8="1", PYTHONIOENCODING="utf-8",
                   PATH=f"{Path(FFMPEG).parent}{os.pathsep}{os.environ.get('PATH', '')}")
        proc = subprocess.Popen(
            cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
            creationflags=CREATE_NO_WINDOW, env=env,
        )
        total_models = 4 if model.endswith("_ft") else 1
        bars_done = 0
        cur = 0.0
        downloaded = 0
        decoder = codecs.getincrementaldecoder("utf-8")("replace")
        buf = ""
        diagnostic = ""
        assert proc.stderr is not None
        while True:
            chunk = proc.stderr.read(512)
            if not chunk:
                break
            decoded = decoder.decode(chunk)
            diagnostic = (diagnostic + decoded)[-1500:]
            buf += decoded
            while True:
                idx = min([i for i in (buf.find("\r"), buf.find("\n")) if i >= 0] or [-1])
                if idx < 0:
                    break
                line, buf = buf[:idx], buf[idx + 1:]
                line = line.strip()
                if not line:
                    continue
                if "bag of" in line:
                    m = re.search(r"bag of (\d+) models", line)
                    if m:
                        total_models = int(m.group(1))
                    continue
                if "B/s" in line or "Downloading" in line:
                    downloaded += 1
                    job_update(jid, pct=min(9.0, downloaded * 0.5), msg="下载分离模型")
                    continue
                m = re.search(r"(\d{1,3})%\|", line.replace(" ", "") if "%|" not in line else line)
                if not m:
                    m = re.search(r"(\d{1,3})%", line)
                if not m:
                    continue
                p = float(m.group(1))
                if p >= 99.5:
                    bars_done += 1
                    cur = 0.0
                else:
                    cur = p
                done = bars_done + cur / 100.0
                pct = 10.0 + 85.0 * min(1.0, done / max(1, total_models))
                job_update(jid, pct=min(95.0, pct), msg=f"分离中 {bars_done}/{total_models}")
        code = proc.wait()
        if code != 0:
            raise RuntimeError(f"Demucs 退出码 {code}：{diagnostic.strip()[-550:]}")
        base = outdir / model / input_audio.stem
        voc = base / "vocals.wav"
        acc = base / "no_vocals.wav"
        if not voc.exists() or not acc.exists():
            found = list(outdir.rglob("vocals.wav"))
            if not found:
                raise RuntimeError("未找到分离结果")
            voc = found[0]
            acc = voc.parent / "no_vocals.wav"
        job_update(jid, pct=96.0, msg="整理音轨")
        with SONG_LOCK:
            meta = read_meta(sid)
            old_tracks = [stem_path(sid, stem) for stem in ("vocals", "accompaniment")]
            revision = time.time_ns()
            new_tracks = [song_dir(sid) / f"{stem}_{revision}.wav" for stem in ("vocals", "accompaniment")]
            try:
                for source, target in zip((voc, acc), new_tracks):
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
    except Exception as e:  # noqa: BLE001
        job_fail(jid, str(e))
    finally:
        shutil.rmtree(outdir, ignore_errors=True)


def start_separation(sid: str, model: str = DEMUCS_MODEL) -> str:
    """为曲目创建（或复用）伴奏分离任务，返回 job id。"""
    if model not in ("htdemucs", "htdemucs_ft", "mdx_extra", "htdemucs_6s"):
        model = DEMUCS_MODEL
    with SONG_LOCK:
        read_meta(sid)
        for job in list(JOBS.values()):
            if job.get("sid") == sid and job["status"] == "running":
                return job["id"]
        jid = new_job("separate", sid)
        JOBS[jid]["sid"] = sid
        threading.Thread(target=separate_worker, args=(jid, sid, model), daemon=True).start()
    return jid


# ---------------------------------------------------------------- 歌词

def lrclib_search(q: str) -> List[Dict[str, Any]]:
    url = "https://lrclib.net/api/search?" + urllib.parse.urlencode({"q": q})
    req = urllib.request.Request(url, headers={"User-Agent": "VocalTake/1.0 (local)"})
    with urllib.request.urlopen(req, timeout=15) as r:
        data = json.loads(r.read().decode("utf-8"))
    out = []
    for it in data[:12]:
        if not it.get("syncedLyrics") and not it.get("plainLyrics"):
            continue
        out.append({
            "id": it.get("id"),
            "track": it.get("trackName"),
            "artist": it.get("artistName"),
            "album": it.get("albumName"),
            "duration": it.get("duration"),
            "synced": bool(it.get("syncedLyrics")),
            "syncedLyrics": it.get("syncedLyrics") or "",
            "plainLyrics": it.get("plainLyrics") or "",
        })
    return out


# ---------------------------------------------------------------- App

class Preferences(BaseModel):
    volume: int = Field(default=80, ge=0, le=100)
    auto_next: bool = True
    countdown: bool = True
    queue: list[str] = Field(default_factory=list, max_length=10000)
    current: str | None = None


def preferences() -> Preferences:
    try:
        return Preferences.model_validate_json(PREFERENCES.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return Preferences()


app = FastAPI(title="VocalTake", docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])


@app.middleware("http")
async def local_origin(request: Request, call_next):
    if request.url.path.startswith("/api/"):
        origin = request.headers.get("origin")
        if request.headers.get("sec-fetch-site") in {"cross-site", "same-site"} or (
            origin and origin != f"{request.url.scheme}://{request.url.netloc}"
        ):
            return JSONResponse({"detail": "仅允许从本机应用访问"}, status_code=403)
    return await call_next(request)


@app.get("/api/health")
def api_health():
    return {"app": "VocalTake"}


@app.put("/api/preferences")
def api_preferences(value: Preferences):
    ids = [sid for sid in value.queue if re.fullmatch(r"[0-9a-f]{12}", sid)]
    value.queue = list(dict.fromkeys(ids))
    if value.current and not re.fullmatch(r"[0-9a-f]{12}", value.current):
        value.current = None
    write_json(PREFERENCES, value.model_dump())
    return value


@app.get("/api/state")
def api_state() -> Dict[str, Any]:
    takes_by_song: dict[str, list] = {}
    for path in RECS.glob("*/meta.json"):
        try:
            take = json.loads(path.read_text(encoding="utf-8"))
            takes_by_song.setdefault(take["song_id"], []).append(take)
        except (OSError, ValueError, KeyError, TypeError):
            continue
    songs = []
    for d in LIB.iterdir():
        mp = d / "meta.json"
        if not mp.exists():
            continue
        try:
            m = json.loads(mp.read_text(encoding="utf-8"))
            if m.get("id") != d.name:
                continue
        except (OSError, ValueError, AttributeError):
            continue
        lyrics = d / "lyrics.lrc"
        try:
            has_lyrics = lyrics.stat().st_size > 0
        except OSError:
            has_lyrics = False
        takes = sorted(takes_by_song.get(m["id"], []), key=lambda t: t.get("created", 0), reverse=True)
        songs.append({
            "id": m["id"],
            "title": m.get("title", ""),
            "artist": m.get("artist", ""),
            "duration": m.get("duration", 0),
            "has_stems": bool(m.get("has_stems")),
            "has_lyrics": has_lyrics,
            "has_video": bool(m.get("video")),
            "lyrics_offset": m.get("lyrics_offset", 0),
            "stem_revision": m.get("stem_revision", 0),
            "video_revision": m.get("video_revision", 0),
            "cover_revision": m.get("cover_revision", 0),
            "added": m.get("added", 0),
            "takes": takes,
        })
    return {
        "songs": sorted(songs, key=lambda song: song["added"], reverse=True),
        "preferences": preferences().model_dump(),
        "gpu": GPU,
        "ffmpeg": FFMPEG,
        "root": str(ROOT),
        "model_ready": (Path.home() / ".cache" / "torch" / "hub" / "checkpoints").exists(),
    }


SYNC_LOCK = threading.Lock()
SYNC_STATE: Dict[str, Any] = {
    "status": "idle",
    "total": 0,
    "done": 0,
    "added": 0,
    "updated": 0,
    "skipped": 0,
    "failed": 0,
    "message": "",
    "errors": [],
    "started": 0,
    "finished": 0,
}


def existing_song_index() -> tuple[Dict[str, Dict[str, Any]], set[str]]:
    by_key: Dict[str, Dict[str, Any]] = {}
    by_source: set[str] = set()
    try:
        dirs = list(LIB.iterdir())
    except OSError:
        return by_key, by_source
    for directory in dirs:
        meta_path = directory / "meta.json"
        if not meta_path.exists():
            continue
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        key = _match_key(f"{meta.get('artist', '')}{meta.get('title', '')}")
        if key:
            by_key.setdefault(key, meta)
        source_key = str(meta.get("source_key", "")).strip()
        if source_key:
            by_source.add(source_key)
    return by_key, by_source


def sync_music_worker() -> None:
    errors: List[str] = []
    try:
        if not MUSIC_AUDIO.is_dir():
            raise RuntimeError(f"找不到音乐文件夹：{MUSIC_AUDIO}")
        files = sorted(
            path for path in MUSIC_AUDIO.rglob("*")
            if path.is_file() and path.suffix.lower() not in VIDEO_EXT
        )
        total = len(files)
        with SYNC_LOCK:
            SYNC_STATE.update({
                "status": "running",
                "total": total,
                "done": 0,
                "added": 0,
                "updated": 0,
                "skipped": 0,
                "failed": 0,
                "message": f"正在扫描 {MUSIC_AUDIO}",
                "errors": [],
                "started": time.time(),
                "finished": 0,
            })
        by_key, by_source = existing_song_index()
        for source in files:
            ext = source.suffix.lower()
            if ext not in AUDIO_EXT:
                with SYNC_LOCK:
                    SYNC_STATE["skipped"] += 1
                    SYNC_STATE["done"] += 1
                continue
            stem = source.stem
            title, artist = split_track_name(stem)
            key = _match_key(f"{artist}{title}")
            source_key = _match_key(stem)
            existing = by_key.get(key) or by_key.get(source_key)
            staged: Optional[Path] = None
            try:
                with SONG_LOCK:
                    if existing:
                        directory = LIB / existing["id"]
                        changed = attach_local_lyrics(directory, existing, stem)
                        with SYNC_LOCK:
                            if changed:
                                SYNC_STATE["updated"] += 1
                            else:
                                SYNC_STATE["skipped"] += 1
                    elif source_key in by_source:
                        with SYNC_LOCK:
                            SYNC_STATE["skipped"] += 1
                    else:
                        sid = sid_for(source.name)
                        directory = song_dir(sid)
                        staged = TMP / f"sync_{sid}"
                        staged.mkdir()
                        target = staged / f"original{ext}"
                        shutil.copy2(source, target)
                        duration = probe_duration(target)
                        meta = {
                            "id": sid,
                            "title": title,
                            "artist": artist,
                            "file": target.name,
                            "duration": duration,
                            "added": time.time(),
                            "has_stems": False,
                            "video": None,
                            "source_key": source_key,
                            "source_name": source.name,
                            "music_path": str(source),
                        }
                        write_json(staged / "meta.json", meta)
                        shutil.move(str(staged), str(directory))
                        staged = None
                        attach_local_lyrics(directory, meta, stem)
                        by_key[key] = meta
                        by_source.add(source_key)
                        with SYNC_LOCK:
                            SYNC_STATE["added"] += 1
            except Exception as error:  # noqa: BLE001
                if staged:
                    shutil.rmtree(staged, ignore_errors=True)
                message = f"{source.name}: {error}"
                errors.append(message)
                with SYNC_LOCK:
                    SYNC_STATE["failed"] += 1
                    if len(SYNC_STATE["errors"]) < 20:
                        SYNC_STATE["errors"].append(message)
            finally:
                with SYNC_LOCK:
                    SYNC_STATE["done"] += 1
                    SYNC_STATE["message"] = f"正在同步 {SYNC_STATE['done']} / {SYNC_STATE['total']}"
        with SYNC_LOCK:
            SYNC_STATE.update({
                "status": "done",
                "finished": time.time(),
                "message": f"同步完成：新增 {SYNC_STATE['added']}，更新 {SYNC_STATE['updated']}，跳过 {SYNC_STATE['skipped']}",
            })
    except Exception as error:  # noqa: BLE001
        with SYNC_LOCK:
            SYNC_STATE.update({
                "status": "error",
                "finished": time.time(),
                "message": str(error),
            })


def start_music_sync() -> Dict[str, Any]:
    with SYNC_LOCK:
        if SYNC_STATE["status"] == "running":
            return dict(SYNC_STATE)
        SYNC_STATE.update({
            "status": "running",
            "total": 0,
            "done": 0,
            "added": 0,
            "updated": 0,
            "skipped": 0,
            "failed": 0,
            "message": "正在准备同步",
            "errors": [],
            "started": time.time(),
            "finished": 0,
        })
        threading.Thread(target=sync_music_worker, daemon=True).start()
        return dict(SYNC_STATE)


@app.post("/api/library/sync")
def api_library_sync_start():
    return start_music_sync()


@app.get("/api/library/sync")
def api_library_sync_status():
    with SYNC_LOCK:
        return dict(SYNC_STATE)


@app.post("/api/songs")
async def api_import(file: UploadFile = File(...), title: str = Form(""), artist: str = Form("")):
    name = os.path.basename(file.filename or "track")
    ext = Path(name).suffix.lower()
    is_video = ext in VIDEO_EXT
    if ext not in AUDIO_EXT and not is_video:
        raise HTTPException(400, f"不支持的格式 {ext}")
    sid = sid_for(name)
    d = song_dir(sid)
    staged = TMP / f"song_{sid}"
    staged.mkdir()
    source = staged / (f"video_source{ext}" if is_video else f"original{ext}")
    filename_stem = Path(name).stem
    parsed_title, parsed_artist = split_track_name(filename_stem)
    final_title = title.strip()[:200] or parsed_title
    final_artist = artist.strip()[:200] or parsed_artist
    try:
        with source.open("wb") as f:
            while chunk := await file.read(1 << 20):
                f.write(chunk)

        if is_video:
            video_duration = await run_in_threadpool(validate_media, source, b": Video:")
            if video_duration <= 0:
                raise HTTPException(400, "无法识别视频文件")
            audio = staged / "original.m4a"
            try:
                await run_in_threadpool(extract_audio, source, audio)
            except RuntimeError as error:
                raise HTTPException(400, str(error)) from error
            duration = await run_in_threadpool(probe_duration, audio) or video_duration
            revision = time.time_ns()
            normalized = staged / "video_normalized.mp4"
            try:
                await run_in_threadpool(normalize_video, source, normalized)
            except RuntimeError as error:
                raise HTTPException(400, str(error)) from error
            video_name = f"video_{revision}.mp4"
            normalized.replace(staged / video_name)
            source.unlink(missing_ok=True)
            meta = {
                "id": sid,
                "title": final_title,
                "artist": final_artist,
                "file": "original.m4a",
                "duration": duration,
                "added": time.time(),
                "has_stems": False,
                "video": video_name,
                "video_revision": revision,
            }
            write_json(staged / "meta.json", meta)
            staged.rename(d)
            attach_local_lyrics(d, meta, filename_stem)
            job = None
            try:
                job = start_separation(sid, DEMUCS_MODEL)
            except Exception:
                job = None
            return {**meta, **({"job": job} if job else {})}

        duration = await run_in_threadpool(validate_media, source, b": Audio:")
        if duration <= 0:
            raise HTTPException(400, "无法识别音频或音频文件为空")
        meta = {
            "id": sid,
            "title": final_title,
            "artist": final_artist,
            "file": source.name,
            "duration": duration,
            "added": time.time(),
            "has_stems": False,
            "video": None,
        }
        write_json(staged / "meta.json", meta)
        staged.rename(d)
        attach_local_lyrics(d, meta, filename_stem)
        job = None
        try:
            job = start_separation(sid, DEMUCS_MODEL)
        except Exception:
            job = None
        return {**meta, **({"job": job} if job else {})}
    finally:
        if staged.exists():
            shutil.rmtree(staged, ignore_errors=True)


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
        return move_song_to_trash(sid)


def move_song_to_trash(sid: str):
    d = song_dir(sid)
    if not d.exists():
        return {"ok": True}
    if any(j.get("sid") == sid and j["status"] == "running" for j in list(JOBS.values())):
        raise HTTPException(409, "请等待伴奏分离完成")
    trash = ROOT / "data" / "_trash"
    trash.mkdir(parents=True, exist_ok=True)
    shutil.move(str(d), str(trash / f"{sid}_{time.time_ns()}"))
    for tdir in RECS.iterdir():
        mp = tdir / "meta.json"
        if not mp.exists():
            continue
        try:
            tm = json.loads(mp.read_text(encoding="utf-8"))
        except Exception:
            continue
        if tm.get("song_id") == sid:
            shutil.move(str(tdir), str(trash / f"take_{tdir.name}"))
    return {"ok": True}


@app.post("/api/songs/{sid}/separate")
def api_separate(sid: str, model: str = DEMUCS_MODEL):
    return {"job": start_separation(sid, model)}


@app.get("/api/jobs/{jid}")
def api_job(jid: str):
    j = JOBS.get(jid)
    if not j:
        raise HTTPException(404, "任务不存在")
    return j


@app.get("/api/songs/{sid}/peaks")
def api_peaks(sid: str, stem: str = "accompaniment", buckets: int = Query(PEAK_BUCKETS, ge=200, le=20000)):
    return {"peaks": peaks_for(stem_path(sid, stem), buckets)}


@app.get("/api/songs/{sid}/lyrics")
def api_get_lyrics(sid: str):
    meta = read_meta(sid)
    directory = song_dir(sid)
    p = directory / "lyrics.lrc"
    trans_path = directory / "lyrics.trans.lrc"
    translation = trans_path.read_text(encoding="utf-8", errors="replace") if trans_path.exists() else ""
    if not p.exists():
        return {"lrc": "", "translation": translation, "source": None}
    text = p.read_text(encoding="utf-8", errors="replace")
    source = None
    local = find_local_lyrics(meta.get("title", ""), meta.get("artist", ""))
    try:
        if local and local.is_file() and local.read_bytes() == p.read_bytes():
            source = {
                "kind": "local",
                "name": local.name,
                "path": str(local),
                "word": bool(re.search(r"<\s*\d{1,3}:\d{2}", text)),
            }
    except OSError:
        source = None
    return {"lrc": text, "translation": translation, "source": source}


@app.post("/api/songs/{sid}/lyrics")
def api_set_lyrics(sid: str, payload: Dict[str, Any]):
    text = payload.get("lrc", "")
    if not isinstance(text, str) or len(text) > 1_000_000:
        raise HTTPException(400, "歌词格式无效或文件过大")
    with SONG_LOCK:
        read_meta(sid)
        path = song_dir(sid) / "lyrics.lrc"
        if text.strip():
            temp = path.with_suffix(".new.lrc")
            temp.write_text(text, encoding="utf-8")
            temp.replace(path)
        else:
            path.unlink(missing_ok=True)
    return {"ok": True, "chars": len(text)}


@app.get("/api/lyrics/search")
def api_lyrics_search(q: str):
    try:
        return {"results": lrclib_search(q)}
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"歌词服务不可用：{e}")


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
        with staged.open("wb") as f:
            while chunk := await file.read(1 << 20):
                f.write(chunk)
        if await run_in_threadpool(validate_media, staged, b": Video:") <= 0:
            raise HTTPException(400, "无法识别视频文件")
        try:
            await run_in_threadpool(normalize_video, staged, normalized)
        except RuntimeError as error:
            raise HTTPException(400, str(error)) from error
        with SONG_LOCK:
            meta = read_meta(sid)
            previous = meta.get("video")
            dst = song_dir(sid) / f"video_{revision}.mp4"
            normalized.replace(dst)
            meta.update(video=dst.name, video_revision=revision)
            write_meta(sid, meta)
            if previous:
                try:
                    (song_dir(sid) / previous).unlink(missing_ok=True)
                except OSError:
                    pass
        return {"ok": True, "video": f"video_{revision}.mp4"}
    finally:
        staged.unlink(missing_ok=True)
        normalized.unlink(missing_ok=True)


# ---------------------------------------------------------------- 流式播放


def media_file(path: Path, mime: str) -> Response:
    if not path.is_file():
        raise HTTPException(404, "媒体文件不存在")
    return FileResponse(path, media_type=mime)


MIME = {".wav": "audio/wav", ".mp3": "audio/mpeg", ".m4a": "audio/mp4",
        ".flac": "audio/flac", ".ogg": "audio/ogg", ".opus": "audio/ogg",
        ".aiff": "audio/aiff", ".aif": "audio/aiff", ".aac": "audio/aac",
        ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm",
        ".mkv": "video/x-matroska", ".m4v": "video/mp4"}


@app.get("/api/songs/{sid}/audio")
@app.head("/api/songs/{sid}/audio")
def api_audio(sid: str, stem: str = "accompaniment", key: int = 0):
    p = transposed(sid, stem, max(-6, min(6, key)), fast=True)
    if p.suffix.lower() in {".aiff", ".aif", ".wma", ".aac"}:
        converted = CACHE / f"{sid}_playback.wav"
        with _PITCH_LOCK:
            if not converted.exists():
                to_wav(p, converted)
        p = converted
    return media_file(p, MIME.get(p.suffix.lower()) or mimetypes.guess_type(p.name)[0] or "application/octet-stream")


@app.get("/api/songs/{sid}/video")
def api_video(sid: str):
    meta = read_meta(sid)
    if not meta.get("video"):
        raise HTTPException(404, "无 MV")
    p = song_dir(sid) / meta["video"]
    if p.suffix.lower() != ".mp4":
        with SONG_LOCK:
            meta = read_meta(sid)
            p = song_dir(sid) / meta["video"]
            if p.suffix.lower() != ".mp4":
                if not p.is_file():
                    raise HTTPException(404, "MV 文件不存在")
                revision = meta.get("video_revision") or time.time_ns()
                normalized = p.with_name(f"video_{revision}_play.mp4")
                try:
                    normalize_video(p, normalized)
                except RuntimeError as error:
                    raise HTTPException(500, str(error)) from error
                previous = p
                meta["video"] = normalized.name
                write_meta(sid, meta)
                previous.unlink(missing_ok=True)
                p = normalized
    return media_file(p, "video/mp4")


@app.get("/api/songs/{sid}/cover")
def api_cover(sid: str):
    """专辑封面：优先内嵌原图；没有原图就用真实波形生成无文字封面。"""
    meta = read_meta(sid)
    directory = song_dir(sid)
    if meta.get("video"):
        frame = poster(directory / meta["video"])
        if frame:
            return FileResponse(frame, media_type="image/jpeg")
    with SONG_LOCK:
        meta = read_meta(sid)
        for name, mime in (("cover.jpg", "image/jpeg"), ("cover.png", "image/png")):
            path = directory / name
            if path.is_file() and path.stat().st_size > 0:
                if meta.get("cover") != name or not meta.get("cover_revision"):
                    meta["cover"] = name
                    meta["cover_revision"] = time.time_ns()
                    write_meta(sid, meta)
                return FileResponse(path, media_type=mime)
        source = directory / meta["file"]
        if not source.is_file():
            raise HTTPException(404, "音频文件不存在")
        revision = time.time_ns()
        if extract_cover(source, directory / "cover.jpg"):
            meta["cover"] = "cover.jpg"
            meta["cover_revision"] = revision
            write_meta(sid, meta)
            return FileResponse(directory / "cover.jpg", media_type="image/jpeg")
        if generate_wave_cover(source, directory / "cover.png"):
            meta["cover"] = "cover.png"
            meta["cover_revision"] = revision
            write_meta(sid, meta)
            return FileResponse(directory / "cover.png", media_type="image/png")
    raise HTTPException(404, "无法生成封面")


@app.get("/api/songs/{sid}/poster")
def api_poster(sid: str):
    meta = read_meta(sid)
    if not meta.get("video"):
        raise HTTPException(404, "无 MV")
    p = poster(song_dir(sid) / meta["video"])
    if not p:
        raise HTTPException(404, "无封面")
    return FileResponse(p, media_type="image/jpeg")


# ---------------------------------------------------------------- 录音（take）


def take_dir(tid: str) -> Path:
    if not re.fullmatch(r"\d{8}-\d{6}-[0-9a-f]{4}", tid):
        raise HTTPException(404, "录音不存在")
    return RECS / tid


def read_take(tid: str) -> Dict[str, Any]:
    p = take_dir(tid) / "meta.json"
    if not p.exists():
        raise HTTPException(404, "录音不存在")
    return json.loads(p.read_text(encoding="utf-8"))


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
    tid = time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:4]
    d = TMP / f"take_{tid}"
    d.mkdir(parents=True, exist_ok=True)
    raw = d / "raw.webm"
    with raw.open("wb") as f:
        while True:
            chunk = await file.read(1 << 20)
            if not chunk:
                break
            f.write(chunk)
    wav = d / "vocal.wav"
    try:
        await run_in_threadpool(to_wav, raw, wav, ac=2)
    except Exception as e:  # noqa: BLE001
        shutil.rmtree(d, ignore_errors=True)
        raise HTTPException(500, f"录音转码失败：{e}")
    raw.unlink(missing_ok=True)
    tm = {
        "id": tid,
        "song_id": sid,
        "song_title": "",
        "title": title or time.strftime("%m-%d %H:%M"),
        "offset": float(offset),
        "key": int(key),
        "created": time.time(),
        "duration": await run_in_threadpool(probe_duration, wav),
    }
    try:
        with SONG_LOCK:
            tm["song_title"] = read_meta(sid).get("title", "")
            write_json(d / "meta.json", tm)
            d.rename(take_dir(tid))
    finally:
        if d.exists():
            shutil.rmtree(d, ignore_errors=True)
    return tm


@app.get("/api/takes/{tid}/vocal")
def api_take_vocal(tid: str):
    read_take(tid)
    return media_file(take_dir(tid) / "vocal.wav", "audio/wav")


@app.get("/api/takes/{tid}/peaks")
def api_take_peaks(tid: str, buckets: int = Query(PEAK_BUCKETS, ge=200, le=4000)):
    read_take(tid)
    return {"peaks": peaks_for(take_dir(tid) / "vocal.wav", buckets)}


MIX_LOCK = threading.Lock()


@app.get("/api/takes/{tid}/mix")
def api_take_mix(
    tid: str,
    inst: float = Query(1.0, ge=0.0, le=1.5),
    voc: float = Query(1.0, ge=0.0, le=1.5),
    delay: float = -999.0,
    key: Optional[int] = None,
    fmt: str = "wav",
    download: int = 0,
):
    tm = read_take(tid)
    if delay == -999.0:
        delay = tm.get("offset", 0.0)
    key = tm.get("key", 0) if key is None else key
    if not math.isfinite(delay) or abs(delay) > 86400 or not -6 <= key <= 6 or fmt not in ("wav", "mp3"):
        raise HTTPException(400, "混音参数无效")
    vocal = take_dir(tid) / "vocal.wav"
    song = read_meta(tm["song_id"])
    has_stems = stem_path(tm["song_id"], "accompaniment").is_file()
    signature = f"{tid}|{inst:.3f}|{voc:.3f}|{delay:.3f}|{key}|{fmt}|{has_stems}|{song.get('stem_revision', 0)}"
    sig = hashlib.sha256(signature.encode()).hexdigest()[:12]
    out = CACHE / f"mix_{tid}_{sig}.{fmt}"
    inst_path = transposed(tm["song_id"], "accompaniment" if has_stems else "original", key)

    if not out.exists():
        with MIX_LOCK:
            if not out.exists():
                d_ms = int(round(delay * 1000))
                alignment = f"adelay={d_ms}:all=1" if d_ms >= 0 else f"atrim=start={-d_ms / 1000:.3f},asetpts=PTS-STARTPTS"
                fc = (
                    f"[0:a]volume={inst:.3f}[a];"
                    f"[1:a]volume={voc:.3f},{alignment}[b];"
                    f"[a][b]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.97[out]"
                )
                codec = ["-c:a", "pcm_s16le"] if fmt == "wav" else ["-c:a", "libmp3lame", "-b:a", "192k"]
                tmp = out.with_suffix(f".part.{fmt}")
                r = run([
                    FFMPEG, "-y", "-v", "error",
                    "-i", str(inst_path), "-i", str(vocal),
                    "-filter_complex", fc, "-map", "[out]",
                    "-ar", "44100", "-ac", "2", *codec, str(tmp),
                ])
                if r.returncode != 0 or not tmp.exists():
                    raise HTTPException(500, "混音失败：" + r.stderr.decode("utf-8", "replace")[-300:])
                tmp.replace(out)
    if download:
        fname = f"{tm['song_title'] or 'take'}-{tm['title']}.{fmt}".replace("/", "_")
        return FileResponse(out, media_type="audio/wav" if fmt == "wav" else "audio/mpeg",
                            filename=fname)
    return media_file(out, "audio/wav" if fmt == "wav" else "audio/mpeg")


@app.get("/api/takes/{tid}/vocal/download")
def api_take_vocal_download(tid: str):
    tm = read_take(tid)
    p = take_dir(tid) / "vocal.wav"
    return FileResponse(p, media_type="audio/wav",
                        filename=f"{tm['song_title'] or 'take'}-{tm['title']}-人声.wav")


@app.post("/api/takes/{tid}/punch")
def api_punch_take(
    tid: str,
    source: str = Form(...),
    start: float = Form(...),
    end: float = Form(...),
):
    target = read_take(tid)
    segment = read_take(source)
    if segment.get("song_id") != target.get("song_id"):
        raise HTTPException(400, "片段与作品不属于同一首歌")
    if not (math.isfinite(start) and math.isfinite(end) and end > start):
        raise HTTPException(400, "片段范围无效")
    target_offset = float(target.get("offset", 0.0))
    target_duration = float(target.get("duration", 0.0))
    if start < target_offset - .02 or end > target_offset + target_duration + .02:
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
        if (
            source_params.nchannels != params.nchannels
            or source_params.sampwidth != params.sampwidth
            or source_params.framerate != params.framerate
        ):
            converted = TMP / f"punch_{uuid.uuid4().hex}.wav"
            to_wav(source_vocal, converted, ar=params.framerate, ac=params.nchannels)
            with wave.open(str(converted), "rb") as handle:
                source_frames = handle.readframes(handle.getnframes())

        total_frames = len(target_frames) // frame_size
        start_frame = max(0, min(total_frames, round((start - target_offset) * params.framerate)))
        end_frame = max(start_frame, min(total_frames, round((end - target_offset) * params.framerate)))
        replace_bytes = (end_frame - start_frame) * frame_size
        if len(source_frames) < replace_bytes:
            source_frames += b"\x00" * (replace_bytes - len(source_frames))
        else:
            source_frames = source_frames[:replace_bytes]
        merged = (
            target_frames[: start_frame * frame_size]
            + source_frames
            + target_frames[end_frame * frame_size :]
        )

        new_id = time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:4]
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
        write_json(new_dir / "meta.json", new_meta)
        return new_meta
    finally:
        if converted:
            converted.unlink(missing_ok=True)


@app.delete("/api/takes/{tid}")
def api_delete_take(tid: str):
    d = take_dir(tid)
    with SONG_LOCK:
        if d.exists():
            trash = ROOT / "data" / "_trash"
            trash.mkdir(parents=True, exist_ok=True)
            shutil.move(str(d), str(trash / f"take_{tid}"))
    return {"ok": True}


@app.post("/api/takes/{tid}")
async def api_update_take(tid: str, payload: Dict[str, Any]):
    tm = read_take(tid)
    for k in ("title", "offset"):
        if k in payload:
            tm[k] = payload[k]
    write_json(take_dir(tid) / "meta.json", tm)
    return tm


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


# ---------------------------------------------------------------- 静态资源

migrate_library()

app.mount("/", StaticFiles(directory=str(STATIC), html=True), name="static")


def main() -> None:
    import uvicorn

    port = int(os.environ.get("VOTAKE_PORT", "8770"))
    url = f"http://127.0.0.1:{port}"
    print(f"录唱间 VocalTake  ->  {url}   (GPU: {'on' if GPU else 'off'}, ffmpeg: {FFMPEG})")
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")


if __name__ == "__main__":
    main()
