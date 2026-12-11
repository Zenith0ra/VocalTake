"""VocalTake · 媒体处理（ffmpeg 封装、波形、变调）与缓存治理。"""
from __future__ import annotations

import array
import hashlib
import json
import re
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional, Tuple

from fastapi import HTTPException

from .config import (
    CACHE,
    CACHE_KEEP_DAYS,
    CACHE_LIMIT_BYTES,
    FFMPEG,
    LOG,
    PEAK_BUCKETS,
    PEAK_PRESETS,
    TMP,
    TMP_MAX_AGE_HOURS,
    MediaError,
    human_bytes,
    run,
)
from .library import INDEX, song_dir

_DUR_RE = r"Duration:\s*(\d+):(\d+):(\d+\.?\d*)"


def probe_duration(path: Path) -> float:
    try:
        result = run([FFMPEG, "-hide_banner", "-i", str(path)])
        match = re.search(_DUR_RE, result.stderr.decode("utf-8", "replace"))
        if match:
            hours, minutes, seconds = match.groups()
            return int(hours) * 3600 + int(minutes) * 60 + float(seconds)
    except Exception:  # noqa: BLE001
        pass
    return 0.0


def validate_media(path: Path, stream: bytes) -> float:
    """确认文件里确实有音频/视频流，返回时长。"""
    result = run([FFMPEG, "-hide_banner", "-i", str(path)])
    stderr = result.stderr or b""
    match = re.search(_DUR_RE, stderr.decode("utf-8", "replace"))
    if stream not in stderr or not match:
        return 0.0
    hours, minutes, seconds = map(float, match.groups())
    return hours * 3600 + minutes * 60 + seconds


def poster(path: Path) -> Optional[Path]:
    """视频封面帧。"""
    out = CACHE / f"poster_{hashlib.md5(str(path).encode()).hexdigest()[:10]}.jpg"
    if out.exists():
        return out
    result = run([FFMPEG, "-y", "-v", "error", "-ss", "3", "-i", str(path),
                  "-frames:v", "1", "-q:v", "4", str(out)])
    return out if out.exists() and result.returncode == 0 else None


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


_COVER_PALETTES = (
    ((255, 95, 162), (63, 215, 255), (36, 17, 61), (17, 25, 54)),    # 樱粉 · 星蓝
    ((63, 215, 255), (167, 123, 255), (15, 34, 61), (34, 19, 61)),   # 天青 · 薰紫
    ((255, 210, 63), (255, 95, 162), (53, 28, 41), (26, 18, 54)),    # 柠黄 · 樱粉
    ((76, 242, 176), (63, 215, 255), (14, 44, 48), (26, 20, 58)),    # 薄荷 · 极光
    ((167, 123, 255), (255, 122, 184), (36, 18, 66), (18, 16, 48)),  # 薰紫 · 樱粉
    ((255, 122, 92), (255, 210, 63), (52, 22, 42), (22, 16, 52)),    # 珊瑚 · 柠黄
)


def generate_wave_cover(src: Path, dst: Path) -> bool:
    """没有内嵌封面时，生成「应援舞台 · 单曲碟」风格默认封面（极速纯内存绘制，不阻塞音频）。"""
    try:
        from PIL import Image, ImageDraw, ImageFilter
    except Exception:
        return False
    try:
        import math as _math

        seed_bytes = hashlib.sha1((src.parent.name or src.name).encode("utf-8")).digest()
        pa, pc, bg1, bg2 = _COVER_PALETTES[seed_bytes[0] % len(_COVER_PALETTES)]
        # 基于歌曲 ID 确定性生成自然律动包络（避免为几百首无封面歌曲并发起 ffmpeg）
        seed_int = int.from_bytes(seed_bytes[:4], "big") or 1
        peaks = []
        s_val = seed_int
        for i in range(72):
            s_val = (s_val * 1664525 + 1013904223) & 0xFFFFFFFF
            r_val = s_val / 4294967296.0
            env = 0.25 + 0.75 * abs(_math.sin(i * 0.27 + (seed_bytes[1] / 40.0)))
            peaks.append(min(1.0, max(0.12, env * (0.45 + 0.55 * r_val))))

        S = 600
        cx = cy = S / 2

        # 1. 小图绘制对角渐变 + 双束聚光灯 + 中心柔光晕后双线性放大（速度提升 20 倍）
        B = 150
        base = Image.new("RGBA", (B, B))
        px = base.load()
        for y in range(B):
            for x in range(B):
                t = (x + y) / (2.0 * (B - 1))
                px[x, y] = (
                    int(bg1[0] + (bg2[0] - bg1[0]) * t),
                    int(bg1[1] + (bg2[1] - bg1[1]) * t),
                    int(bg1[2] + (bg2[2] - bg1[2]) * t),
                    255,
                )
        lights = Image.new("RGBA", (B, B), (0, 0, 0, 0))
        ld = ImageDraw.Draw(lights)
        ld.polygon([(B * .17, 0), (B * .45, 0), (B * .68, B), (B * .27, B)], fill=(*pa, 34))
        ld.polygon([(B * .60, 0), (B * .88, 0), (B * .70, B), (B * .38, B)], fill=(*pc, 30))
        gr_b = B * .34
        ld.ellipse([(B / 2 - gr_b, B / 2 - gr_b), (B / 2 + gr_b, B / 2 + gr_b)], fill=(*pa, 82))
        lights = lights.filter(ImageFilter.GaussianBlur(radius=9))
        img = Image.alpha_composite(base, lights).resize((S, S), Image.BILINEAR)

        draw = ImageDraw.Draw(img)

        # 2. 居中黑胶单曲唱片 + 细唱片纹
        disc_r = S * .20
        draw.ellipse(
            [(cx - disc_r, cy - disc_r), (cx + disc_r, cy + disc_r)],
            fill=(18, 13, 36, 255),
            outline=(*pa, 165),
            width=3,
        )
        for ratio in (.175, .15, .125):
            gr = S * ratio
            draw.ellipse([(cx - gr, cy - gr), (cx + gr, cy + gr)], outline=(255, 255, 255, 24), width=1)
        lbl_r = S * .072
        draw.ellipse([(cx - lbl_r, cy - lbl_r), (cx + lbl_r, cy + lbl_r)], fill=(*pa, 235))
        hole_r = S * .024
        draw.ellipse([(cx - hole_r, cy - hole_r), (cx + hole_r, cy + hole_r)], fill=(18, 13, 36, 255))

        # 3. 环绕双应援色声波射线
        inner = S * .215
        max_len = S * .175
        for idx, peak in enumerate(peaks):
            ang = (idx / len(peaks)) * _math.tau - _math.pi / 2
            outer = inner + S * .018 + (peak ** 0.75) * max_len
            color = pa if idx % 2 == 0 else pc
            alpha = int(175 + peak * 80)
            x1, y1 = cx + _math.cos(ang) * inner, cy + _math.sin(ang) * inner
            x2, y2 = cx + _math.cos(ang) * outer, cy + _math.sin(ang) * outer
            draw.line([(x1, y1), (x2, y2)], fill=(*color, alpha), width=5)
            cap = 2.5
            draw.ellipse([(x2 - cap, y2 - cap), (x2 + cap, y2 + cap)], fill=(*color, alpha))

        # 4. 四角星芒点缀
        def star4(sx: float, sy: float, r: float, fill: tuple) -> None:
            ir = r * 0.28
            draw.polygon([
                (sx, sy - r), (sx + ir, sy - ir), (sx + r, sy), (sx + ir, sy + ir),
                (sx, sy + r), (sx - ir, sy + ir), (sx - r, sy), (sx - ir, sy - ir),
            ], fill=fill)

        star4(S * .84, S * .16, S * .055, (255, 255, 255, 235))
        star4(S * .15, S * .83, S * .034, (*pc, 220))

        # 5. 底部斜切双色应援角标
        draw.polygon([(0, S * .94), (S * .38, S * .94), (S * .34, S), (0, S)], fill=(*pa, 255))
        draw.polygon([(S * .41, S * .94), (S * .50, S * .94), (S * .46, S), (S * .37, S)], fill=(*pc, 255))

        tmp = dst.with_suffix(".part.png")
        img.convert("RGB").save(tmp, "PNG")
        tmp.replace(dst)
        return dst.exists() and dst.stat().st_size > 0
    except Exception:  # noqa: BLE001
        return False


# ---------------------------------------------------------------- 转码


def _transcode(cmd: List[str], dst: Path, message: str) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(dst.name + ".part" + dst.suffix)
    result = run([*cmd, str(tmp)])
    if result.returncode != 0 or not tmp.exists() or tmp.stat().st_size == 0:
        tmp.unlink(missing_ok=True)
        detail = (result.stderr or b"").decode("utf-8", "replace")[-400:]
        raise MediaError(f"{message}：{detail}")
    tmp.replace(dst)


def to_wav(src: Path, dst: Path, ar: int = 44100, ac: int = 2) -> None:
    """统一成 44.1k / 双声道 / PCM，供变调、分离和混音使用。"""
    _transcode(
        [FFMPEG, "-y", "-v", "error", "-i", str(src), "-vn",
         "-ac", str(ac), "-ar", str(ar), "-c:a", "pcm_s16le"],
        dst, "转码失败",
    )


def extract_audio(src: Path, dst: Path) -> None:
    """从视频中抽出 192k AAC 音轨，供播放、波形和伴奏分离使用。"""
    _transcode(
        [FFMPEG, "-y", "-v", "error", "-i", str(src), "-vn",
         "-ac", "2", "-ar", "44100", "-c:a", "aac", "-b:a", "192k"],
        dst, "视频没有可用的音轨",
    )


def normalize_video(src: Path, dst: Path) -> None:
    """把 MV 收成浏览器能直接播放的 MP4；H.264/AAC 只重封装，不重编码。"""
    info = (run([FFMPEG, "-hide_banner", "-i", str(src)]).stderr or b"").decode("utf-8", "replace")
    video = re.search(r"Video:\s*([a-zA-Z0-9_]+)", info)
    audio = re.search(r"Audio:\s*([a-zA-Z0-9_]+)", info)
    copy_video = bool(video) and video.group(1).lower() in {"h264", "avc1"}
    copy_audio = bool(audio) and audio.group(1).lower() in {"aac", "mp3"}
    base = [FFMPEG, "-y", "-v", "error", "-i", str(src), "-map", "0:v:0", "-map", "0:a:0?"]
    if copy_video:
        cmd = [*base, "-c:v", "copy", "-c:a", "copy" if copy_audio else "aac",
               "-b:a", "192k", "-movflags", "+faststart", "-f", "mp4"]
    else:
        cmd = [*base, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
               "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
               "-movflags", "+faststart", "-f", "mp4"]
    _transcode(cmd, dst, "MV 转码失败")


# ---------------------------------------------------------------- 波形峰值

_peak_locks: Dict[str, threading.Lock] = {}
_peak_guard = threading.Lock()


def _peak_lock(key: str) -> threading.Lock:
    with _peak_guard:
        return _peak_locks.setdefault(key, threading.Lock())


def _peaks_path(path: Path, buckets: int) -> Tuple[Path, str]:
    try:
        stamp = path.stat().st_mtime_ns
    except OSError:
        raise HTTPException(404, "音轨文件缺失") from None
    key = hashlib.md5(f"{path}|{stamp}|{buckets}".encode()).hexdigest()[:12]
    return CACHE / f"peaks_{key}.json", key


def peaks_for(path: Path, buckets: int = PEAK_BUCKETS) -> List[float]:
    """把整曲解码成 4kHz 单声道，按桶取峰值；结果按文件指纹缓存。"""
    if not path.is_file():
        raise HTTPException(404, "音轨文件缺失")
    buckets = max(100, min(20000, int(buckets)))
    cache, key = _peaks_path(path, buckets)
    if cache.exists():
        try:
            return json.loads(cache.read_text())
        except Exception:  # noqa: BLE001
            cache.unlink(missing_ok=True)
    # 同一文件同一密度并发请求时只解码一次，其余等待结果
    with _peak_lock(key):
        if cache.exists():
            try:
                return json.loads(cache.read_text())
            except Exception:  # noqa: BLE001
                pass
        raw = (run([FFMPEG, "-v", "error", "-i", str(path), "-ac", "1", "-ar", "4000",
                    "-f", "s16le", "-acodec", "pcm_s16le", "-"]).stdout or b"")
        samples = array.array("h")
        samples.frombytes(raw[: len(raw) - (len(raw) % 2)])
        total = len(samples)
        if total == 0:
            return [0.0] * buckets
        step = max(1, total // buckets)
        out: List[float] = []
        for start in range(0, total, step):
            chunk = samples[start:start + step]
            if not chunk:
                break
            out.append(round(min(1.0, max(max(chunk), -min(chunk)) / 32768.0), 3))
        del out[buckets:]
        out.extend([0.0] * (buckets - len(out)))
        _write_cache(cache, json.dumps(out))
        return out


def _write_cache(path: Path, text: str) -> None:
    tmp = path.with_name(f".{path.name}.tmp")
    try:
        tmp.write_text(text, encoding="utf-8")
        tmp.replace(path)
    except OSError as error:
        LOG.debug("写缓存失败 %s: %s", path, error)
        tmp.unlink(missing_ok=True)


def prefetch_peaks(path: Path, buckets=PEAK_PRESETS) -> None:
    """后台预热常用波形，切歌/对比时直接用缓存。"""
    if not path.is_file():
        return
    for value in buckets:
        try:
            peaks_for(path, value)
        except Exception as error:  # noqa: BLE001
            LOG.debug("预热波形失败 %s: %s", path, error)
            return


def prefetch_song_peaks(sid: str) -> None:
    meta = INDEX.meta(sid)
    directory = song_dir(sid)
    revision = meta.get("stem_revision", 0)
    targets = [directory / meta["file"]] if meta.get("file") else []
    if meta.get("has_stems"):
        targets += [directory / (f"{stem}_{revision}.wav" if revision else f"{stem}.wav")
                    for stem in ("accompaniment", "vocals")]
    for path in targets:
        prefetch_peaks(path)


# ---------------------------------------------------------------- 升降调

# 同一个输出文件只让一个 ffmpeg 干活；同时最多 2 个转码，避免把 CPU 打满
_pitch_locks: Dict[str, threading.Lock] = {}
_pitch_guard = threading.Lock()
_pitch_slots = threading.Semaphore(2)


@contextmanager
def transcode_slot() -> Iterator[None]:
    """整曲转码共用的并发额度：同时最多两路，避免把 CPU 压满拖垮播放。"""
    with _pitch_slots:
        yield


def _pitch_lock(dst: Path) -> threading.Lock:
    with _pitch_guard:
        return _pitch_locks.setdefault(str(dst), threading.Lock())


def stem_path(sid: str, stem: str) -> Path:
    meta = INDEX.meta(sid)
    directory = song_dir(sid)
    if stem == "original":
        return directory / meta["file"]
    if stem in {"accompaniment", "vocals"}:
        revision = meta.get("stem_revision", 0)
        return directory / (f"{stem}_{revision}.wav" if revision else f"{stem}.wav")
    raise HTTPException(400, "未知音轨")


def transposed(sid: str, stem: str, key: int, quality: str = "preview") -> Path:
    """返回变调后的音轨路径；quality='preview' 快，'hq' 保音色（导出用）。"""
    key = max(-6, min(6, int(key)))
    src = stem_path(sid, stem)
    if not src.exists():
        raise HTTPException(404, "音轨文件缺失，请先分离伴奏")
    if key == 0:
        return src
    suffix = src.stem[len(stem):] if stem != "original" else ""
    tag = "hq" if quality == "hq" else "preview"
    dst = CACHE / f"{sid}_{stem}_k{key:+d}{suffix}_{tag}.wav"
    if dst.exists():
        return dst
    with _pitch_lock(dst):
        if dst.exists():
            return dst
        factor = 2 ** (key / 12.0)
        if quality == "hq":
            # 导出：高质量重采样，并保留共振峰（声音不会变“花栗鼠”）
            audio_filter = f"rubberband=pitch={factor:.6f}:pitchq=quality:formant=preserved"
        else:
            # 试听：采样率变调 + 时长还原，不到 1 秒就能出结果，之后命中缓存
            audio_filter = f"aresample=44100,asetrate=44100*{factor:.6f},atempo={1 / factor:.6f}"
        tmp = dst.with_name(dst.name + ".part.wav")
        with _pitch_slots:
            result = run([
                FFMPEG, "-y", "-v", "error", "-i", str(src), "-af", audio_filter,
                "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", str(tmp),
            ])
        if result.returncode != 0 or not tmp.exists():
            tmp.unlink(missing_ok=True)
            detail = (result.stderr or b"").decode("utf-8", "replace")[-300:]
            raise HTTPException(500, "变调失败：" + detail)
        tmp.replace(dst)
        LOG.debug("变调完成 %s x%s (%s)", Path(src).name, key, quality)
    return dst


def prewarm_keys(sid: str, stem: str, keys: List[int]) -> None:
    """后台把相邻调性提前转好，用户按 +/- 时基本是瞬时的。"""
    for key in keys:
        try:
            transposed(sid, stem, key, "preview")
        except Exception as error:  # noqa: BLE001
            LOG.debug("预热变调失败 %s %s: %s", sid, key, error)
            return


def playable(path: Path, sid: str) -> Path:
    """浏览器能直接播的格式；其余（aiff/wma/aac）转成 wav 放缓存。"""
    if path.suffix.lower() not in {".aiff", ".aif", ".wma", ".aac"}:
        return path
    converted = CACHE / f"{sid}_playback.wav"
    if converted.exists():
        return converted
    with _pitch_lock(converted):
        if not converted.exists():
            to_wav(path, converted)
    return converted


# ---------------------------------------------------------------- 混音时间轴


def take_latency(take: Dict[str, Any]) -> float:
    """这条录音需要提前多少秒，才能和伴奏对齐。"""
    latency = take.get("latency")
    if latency is None:
        latency = 0.0
    try:
        value = float(latency) + float(take.get("nudge") or 0) / 1000.0
    except (TypeError, ValueError):
        value = 0.0
    return max(-2.0, min(5.0, value))


def take_delay(take: Dict[str, Any]) -> float:
    """混音时人声要延迟多少秒（负数表示把开头裁掉）。"""
    return round(float(take.get("offset") or 0.0) - take_latency(take), 3)


# ---------------------------------------------------------------- 缓存治理


def _iter_files(root: Path) -> List[Path]:
    try:
        return [path for path in root.iterdir() if path.is_file()]
    except OSError:
        return []


def cache_stats() -> Dict[str, Any]:
    files = _iter_files(CACHE)
    total = sum(path.stat().st_size for path in files if path.exists())
    return {
        "bytes": total,
        "size": human_bytes(total),
        "files": len(files),
        "limit_bytes": CACHE_LIMIT_BYTES,
        "limit": human_bytes(CACHE_LIMIT_BYTES),
        "keep_days": CACHE_KEEP_DAYS,
    }


def prune_cache(force: bool = False) -> Dict[str, Any]:
    """清理残留的 .part 文件和超期/超量的缓存（都是可再生的）。"""
    now = time.time()
    removed = 0
    freed = 0

    def drop(path: Path) -> None:
        nonlocal removed, freed
        try:
            size = path.stat().st_size
            path.unlink()
            removed += 1
            freed += size
        except OSError:
            pass

    for root, max_age in ((CACHE, None), (TMP, TMP_MAX_AGE_HOURS * 3600)):
        for path in _iter_files(root):
            try:
                age = now - path.stat().st_mtime
            except OSError:
                continue
            if ".part" in path.name or path.name.startswith("."):
                if age > 3600:
                    drop(path)
            elif max_age and age > max_age:
                drop(path)

    files = [path for path in _iter_files(CACHE) if ".part" not in path.name]
    sizes: Dict[Path, Tuple[float, int]] = {}
    for path in files:
        try:
            stat = path.stat()
        except OSError:
            continue
        sizes[path] = (stat.st_mtime, stat.st_size)
    total = sum(size for _, size in sizes.values())
    limit = CACHE_LIMIT_BYTES * (0.85 if force else 1.0)
    if total > limit:
        for path, (mtime, size) in sorted(sizes.items(), key=lambda item: item[1][0]):
            if total <= limit:
                break
            # 只删能再生的东西：波形、变调、混音和封面缓存
            if path.suffix in {".json", ".wav", ".mp3", ".jpg", ".png"}:
                drop(path)
                total -= size
    if removed:
        LOG.info("缓存清理：删除 %d 个文件，释放 %s", removed, human_bytes(freed))
    stats = cache_stats()
    stats.update(removed=removed, freed=human_bytes(freed))
    return stats
