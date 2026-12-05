"""VocalTake · 曲库与作品（take）的目录层。

目录即数据库：`data/library/<id>/meta.json` 与 `recordings/<id>/meta.json`。
`LibraryIndex` 在内存里保存一份索引，读写走这里的方法，前端只需要一次
`/api/state` 就能拿到全部数据，不用每次扫描磁盘。
"""
from __future__ import annotations

import json
import re
import shutil
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

from fastapi import HTTPException

from .config import LIB, LOG, LYRICS_LIBRARY, RECS, TRASH

SID_RE = re.compile(r"[0-9a-f]{12}")
TAKE_RE = re.compile(r"\d{8}-\d{6}-[0-9a-f]{4}")
SONG_LOCK = threading.RLock()


# ---------------------------------------------------------------- 基础读写


def new_song_id() -> str:
    return uuid.uuid4().hex[:12]


def new_take_id() -> str:
    return time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:4]


def song_dir(sid: str) -> Path:
    if not SID_RE.fullmatch(str(sid or "")):
        raise HTTPException(404, "曲目不存在")
    return LIB / sid


def take_dir(tid: str) -> Path:
    if not TAKE_RE.fullmatch(str(tid or "")):
        raise HTTPException(404, "录音不存在")
    return RECS / tid


def write_json(path: Path, data: Dict[str, Any]) -> None:
    """原子写入：先写临时文件再替换，避免断电留下半个 JSON。"""
    temp = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    try:
        temp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


def read_meta(sid: str) -> Dict[str, Any]:
    path = song_dir(sid) / "meta.json"
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise HTTPException(404, "曲目不存在") from None
    except (OSError, ValueError) as error:
        raise HTTPException(500, f"曲目元数据损坏：{error}") from None


def write_meta(sid: str, meta: Dict[str, Any]) -> None:
    write_json(song_dir(sid) / "meta.json", meta)
    INDEX.touch_song(meta)


def read_take(tid: str) -> Dict[str, Any]:
    path = take_dir(tid) / "meta.json"
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise HTTPException(404, "录音不存在") from None
    except (OSError, ValueError) as error:
        raise HTTPException(500, f"录音元数据损坏：{error}") from None


def write_take(meta: Dict[str, Any]) -> Dict[str, Any]:
    tid = str(meta.get("id", ""))
    write_json(take_dir(tid) / "meta.json", meta)
    INDEX.touch_take(meta)
    return meta


def move_to_trash(path: Path, prefix: str = "") -> Optional[Path]:
    """删除一律进回收站目录，误删还能找回来。"""
    if not path.exists():
        return None
    TRASH.mkdir(parents=True, exist_ok=True)
    target = TRASH / f"{prefix}{path.name}_{time.time_ns()}"
    try:
        shutil.move(str(path), str(target))
        return target
    except OSError as error:
        LOG.warning("移入回收站失败 %s: %s", path, error)
        return None


# ---------------------------------------------------------------- 文件名解析


def split_track_name(stem: str) -> Tuple[str, str]:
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


def match_key(text: str) -> str:
    """去掉空白、标点和括号，用来做歌词文件的模糊匹配。"""
    return re.sub(r"[\s\-—–－_·・.，,、:：!！?？'\"“”‘’()（）\[\]【】]+", "", str(text or "")).lower()


def _lyric_stems(title: str, artist: str, filename_stem: str = "") -> List[str]:
    stems: List[str] = []
    for candidate in (filename_stem, f"{artist} - {title}" if artist and title else "", title):
        value = str(candidate or "").strip()
        if value and value not in stems:
            stems.append(value)
    return stems


def find_local_lyrics(title: str, artist: str = "", filename_stem: str = "",
                      lyrics_dir: Optional[Path] = None) -> Optional[Path]:
    root = lyrics_dir or LYRICS_LIBRARY
    if not root.is_dir():
        return None
    stems = _lyric_stems(title, artist, filename_stem)
    for stem in stems:
        path = root / f"{stem}.lrc"
        if path.is_file():
            return path
    wanted = {match_key(stem) for stem in stems if match_key(stem)}
    if not wanted:
        return None
    for path in root.glob("*.lrc"):
        name = path.name.lower()
        if name.endswith(".trans.lrc") or name.endswith(".translated.lrc"):
            continue
        if match_key(re.sub(r"\.lrc$", "", path.name, flags=re.I)) in wanted:
            return path
    return None


def find_local_translation(title: str, artist: str = "", filename_stem: str = "",
                           lyrics_dir: Optional[Path] = None) -> Optional[Path]:
    root = lyrics_dir or LYRICS_LIBRARY
    if not root.is_dir():
        return None
    stems = _lyric_stems(title, artist, filename_stem)
    for stem in stems:
        path = root / f"{stem}.trans.lrc"
        if path.is_file():
            return path
    wanted = {match_key(stem) for stem in stems if match_key(stem)}
    if not wanted:
        return None
    for path in root.glob("*.trans.lrc"):
        if match_key(re.sub(r"\.trans\.lrc$", "", path.name, flags=re.I)) in wanted:
            return path
    return None


_HAS_WORD_TIMING = re.compile(r"<\s*\d{1,3}:\d{2}")


def attach_local_lyrics(directory: Path, meta: Dict[str, Any], filename_stem: str = "",
                        lyrics_dir: Optional[Path] = None) -> bool:
    """把本地歌词库里的 .lrc / .trans.lrc 挂到曲目目录。"""
    changed = False
    lyrics = directory / "lyrics.lrc"
    source = find_local_lyrics(meta.get("title", ""), meta.get("artist", ""), filename_stem, lyrics_dir)
    if lyrics.is_file() and lyrics.stat().st_size > 0:
        # 已有歌词：如果本地版本带逐字标签而现有只是行级，换成更完整的版本
        if source:
            try:
                existing = lyrics.read_text(encoding="utf-8", errors="replace")
                local = source.read_text(encoding="utf-8", errors="replace")
                if _HAS_WORD_TIMING.search(local) and not _HAS_WORD_TIMING.search(existing):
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
    translation = find_local_translation(meta.get("title", ""), meta.get("artist", ""), filename_stem,
                                         lyrics_dir)
    trans_path = directory / "lyrics.trans.lrc"
    if translation and not trans_path.is_file():
        try:
            trans_path.write_bytes(translation.read_bytes())
            changed = True
        except OSError:
            pass
    return changed


def lyrics_paths(sid: str) -> Tuple[Path, Path]:
    directory = song_dir(sid)
    return directory / "lyrics.lrc", directory / "lyrics.trans.lrc"


def has_lyrics(directory: Path) -> bool:
    try:
        return (directory / "lyrics.lrc").stat().st_size > 0
    except OSError:
        return False


# ---------------------------------------------------------------- 内存索引


def _song_state(meta: Dict[str, Any], takes: Iterable[Dict[str, Any]]) -> Dict[str, Any]:
    directory = LIB / str(meta.get("id"))
    return {
        "id": meta["id"],
        "title": meta.get("title", ""),
        "artist": meta.get("artist", ""),
        "duration": meta.get("duration", 0),
        "has_stems": bool(meta.get("has_stems")),
        "has_lyrics": has_lyrics(directory),
        "has_video": bool(meta.get("video")),
        "lyrics_offset": meta.get("lyrics_offset", 0),
        "stem_revision": meta.get("stem_revision", 0),
        "video_revision": meta.get("video_revision", 0),
        "cover_revision": meta.get("cover_revision", 0),
        "added": meta.get("added", 0),
        "takes": sorted(takes, key=lambda take: take.get("created", 0), reverse=True),
    }


class LibraryIndex:
    """曲目 / 作品的只读索引；写入时增量更新，磁盘变动时整体重载。"""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._load_lock = threading.Lock()
        self._songs: Dict[str, Dict[str, Any]] = {}
        self._takes: Dict[str, Dict[str, Any]] = {}
        self._stamp: Optional[Tuple[int, int]] = None
        self.revision = 0

    # -- 内部 ---------------------------------------------------------
    def _stamps(self) -> Tuple[int, int]:
        try:
            lib = LIB.stat().st_mtime_ns
        except OSError:
            lib = 0
        try:
            recs = RECS.stat().st_mtime_ns
        except OSError:
            recs = 0
        return lib, recs

    def ensure(self) -> None:
        stamps = self._stamps()
        if self._stamp == stamps:
            return
        with self._load_lock:
            if self._stamp == self._stamps():
                return
            self._load()

    def _load(self) -> None:
        songs: Dict[str, Dict[str, Any]] = {}
        takes: Dict[str, Dict[str, Any]] = {}
        try:
            directories = list(LIB.iterdir())
        except OSError:
            directories = []
        for directory in directories:
            path = directory / "meta.json"
            if not path.is_file():
                continue
            try:
                meta = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                LOG.warning("跳过损坏的曲目元数据 %s", path)
                continue
            if not isinstance(meta, dict) or meta.get("id") != directory.name:
                continue
            songs[meta["id"]] = meta
        try:
            take_dirs = list(RECS.iterdir())
        except OSError:
            take_dirs = []
        for directory in take_dirs:
            path = directory / "meta.json"
            if not path.is_file():
                continue
            try:
                take = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            if isinstance(take, dict) and take.get("id"):
                takes[take["id"]] = take
        with self._lock:
            self._songs, self._takes = songs, takes
            self._stamp = self._stamps()
            self.revision += 1
        LOG.info("曲库索引：%d 首歌 / %d 条录音", len(songs), len(takes))

    # -- 读取 ---------------------------------------------------------
    def count(self) -> int:
        """只要数量时用它，不必为每首歌组装展示用的 state 字典。"""
        self.ensure()
        with self._lock:
            return len(self._songs)

    def songs(self) -> List[Dict[str, Any]]:
        self.ensure()
        with self._lock:
            takes_by_song: Dict[str, List[Dict[str, Any]]] = {}
            for take in self._takes.values():
                takes_by_song.setdefault(str(take.get("song_id")), []).append(take)
            entries = [
                _song_state(meta, takes_by_song.get(sid, []))
                for sid, meta in self._songs.items()
            ]
        return sorted(entries, key=lambda song: song.get("added", 0), reverse=True)

    def meta(self, sid: str) -> Dict[str, Any]:
        self.ensure()
        with self._lock:
            meta = self._songs.get(sid)
            return dict(meta) if meta else read_meta(sid)

    def takes(self, sid: Optional[str] = None) -> List[Dict[str, Any]]:
        self.ensure()
        with self._lock:
            values = list(self._takes.values())
        if sid is not None:
            values = [take for take in values if take.get("song_id") == sid]
        return sorted(values, key=lambda take: take.get("created", 0), reverse=True)

    def take(self, tid: str) -> Optional[Dict[str, Any]]:
        self.ensure()
        with self._lock:
            return self._takes.get(tid)

    def exists(self, sid: str) -> bool:
        self.ensure()
        with self._lock:
            return sid in self._songs

    def by_match_key(self) -> Tuple[Dict[str, Dict[str, Any]], set]:
        """同步音乐目录时用来判重。"""
        self.ensure()
        with self._lock:
            metas = [dict(meta) for meta in self._songs.values()]
        by_key: Dict[str, Dict[str, Any]] = {}
        by_source: set = set()
        for meta in metas:
            key = match_key(f"{meta.get('artist', '')}{meta.get('title', '')}")
            if key:
                by_key.setdefault(key, meta)
            source_key = str(meta.get("source_key", "")).strip()
            if source_key:
                by_source.add(source_key)
        return by_key, by_source

    # -- 写入后的增量更新 ---------------------------------------------
    def touch_song(self, meta: Dict[str, Any]) -> None:
        with self._lock:
            self._songs[str(meta.get("id"))] = dict(meta)
            self.revision += 1

    def drop_song(self, sid: str) -> None:
        with self._lock:
            self._songs.pop(sid, None)
            for tid in [tid for tid, take in self._takes.items() if take.get("song_id") == sid]:
                self._takes.pop(tid, None)
            self.revision += 1

    def touch_take(self, meta: Dict[str, Any]) -> None:
        with self._lock:
            self._takes[str(meta.get("id"))] = dict(meta)
            self.revision += 1

    def drop_take(self, tid: str) -> None:
        with self._lock:
            self._takes.pop(tid, None)
            self.revision += 1

    def bump(self) -> None:
        """标注索引内容变化（例如歌词改写），让 /api/state 的 ETag 失效。"""
        with self._lock:
            self.revision += 1


INDEX = LibraryIndex()


# ---------------------------------------------------------------- 启动迁移


def migrate_library() -> None:
    """启动时修正旧曲目的「歌手 - 歌名」，并匹配本地逐字歌词。"""
    try:
        directories = list(LIB.iterdir())
    except OSError:
        return
    fixed = 0
    for directory in directories:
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
        attach_local_lyrics(directory, meta)
        if changed:
            try:
                write_json(meta_path, meta)
                fixed += 1
            except OSError:
                pass
    if fixed:
        LOG.info("迁移曲目信息：%d 首", fixed)
