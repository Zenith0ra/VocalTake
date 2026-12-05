"""端到端接口检查：作品创建、微调、补录、混音导出、缓存与任务取消。

先启动一份后端（例如 `python -m vocaltake.server`，端口 8770），再运行：

    python tests/e2e.py                 # 默认 http://127.0.0.1:8770
    python tests/e2e.py http://127.0.0.1:8771
    VOTAKE_E2E_BASE=http://127.0.0.1:8771 python tests/e2e.py

要求曲库里至少有 1 首已经分离出伴奏的歌（用来测变调、试听与混音）；
没有这样的歌时会跳过需要伴奏的检查，并给出提示。
"""
from __future__ import annotations

import io
import math
import os
import sys
import wave

import httpx

BASE = os.environ.get("VOTAKE_E2E_BASE") or (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8770")
ok = 0
skipped = 0
failed: list[str] = []


def check(name: str, condition: bool, detail: object = "") -> None:
    global ok
    if condition:
        ok += 1
        print(f"  ok   {name}")
    else:
        failed.append(name)
        print(f"  FAIL {name} {detail}")


def skip(name: str, reason: str) -> None:
    global skipped
    skipped += 1
    print(f"  skip {name}（{reason}）")


def sine_wav(seconds: float = 12.0, rate: int = 44100, freq: float = 220.0) -> bytes:
    frames = bytearray()
    for index in range(int(seconds * rate)):
        value = int(12000 * math.sin(2 * math.pi * freq * index / rate))
        frames += value.to_bytes(2, "little", signed=True) * 2
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as handle:
        handle.setnchannels(2)
        handle.setsampwidth(2)
        handle.setframerate(rate)
        handle.writeframes(bytes(frames))
    return buffer.getvalue()


created_takes: list[str] = []

with httpx.Client(base_url=BASE, timeout=120) as client:
    print(f"· 目标 {BASE}")
    health = client.get("/api/health")
    if health.status_code != 200:
        print("后端没有响应，先运行 python -m vocaltake.server")
        sys.exit(2)

    state = client.get("/api/state").json()
    songs = state.get("songs") or []
    if not songs:
        print("曲库是空的：先在点歌台导入一首歌，再跑这个脚本")
        sys.exit(2)
    with_stems = [song for song in songs if song.get("has_stems")]
    SID = (with_stems[0] if with_stems else songs[0])["id"]
    print(f"· 使用曲目 {SID}（{'有伴奏' if with_stems else '没有分离伴奏'}）")

    print("· 偏好设置")
    prefs = client.get("/api/preferences").json()
    check("GET /api/preferences", "latency_ms" in prefs, prefs)
    bad = client.put("/api/preferences", json={"volume": 101})
    check("PUT 越界被拒", bad.status_code == 422, bad.status_code)
    saved = client.put("/api/preferences", json={**prefs, "latency_ms": 150}).json()
    check("PUT 保存 latency_ms", saved["latency_ms"] == 150, saved)

    print("· 状态与 ETag")
    first = client.get("/api/state")
    etag = first.headers.get("etag")
    check("state 带 ETag", bool(etag), etag)
    again = client.get("/api/state", headers={"If-None-Match": etag})
    check("If-None-Match 返回 304", again.status_code == 304, again.status_code)

    print("· 波形与预热")
    peaks = client.get(f"/api/songs/{SID}/peaks?buckets=600").json()
    check("peaks buckets=600", len(peaks.get("peaks", [])) == 600, len(peaks.get("peaks", [])))
    if with_stems:
        warm = client.post(f"/api/songs/{SID}/prewarm", json={"stem": "accompaniment", "keys": [2], "quality": "preview"})
        check("POST prewarm 接受", warm.status_code == 200, warm.text[:120])
        warmed = client.get(f"/api/songs/{SID}/audio?stem=accompaniment&key=2")
        check("预热后直接可用", warmed.status_code == 200 and int(warmed.headers.get("content-length", 0)) > 1000, warmed.status_code)
    else:
        skip("预热变调", "这首曲目还没分离伴奏")

    print("· 作品")
    created = client.post(
        f"/api/songs/{SID}/takes",
        data={"offset": "5.0", "key": "0", "title": "e2e"},
        files={"file": ("vocal.wav", sine_wav(), "audio/wav")},
    )
    check("创建作品", created.status_code == 200, created.text[:200])
    take = created.json()
    created_takes.append(take["id"])
    check("作品记录延迟补偿", take.get("latency") == 0.15, take.get("latency"))

    patched = client.patch(f"/api/takes/{take['id']}", json={"nudge": 40, "offset": 6.0}).json()
    check("PATCH 微调", patched["nudge"] == 40 and patched["offset"] == 6.0, patched)
    rejected = client.patch(f"/api/takes/{take['id']}", json={"nudge": 99999})
    check("PATCH 越界被拒", rejected.status_code == 400, rejected.status_code)

    if with_stems:
        mix = client.get(f"/api/takes/{take['id']}/mix?fmt=wav&download=1")
        check("导出混音（含 HQ 变调）", mix.status_code == 200 and mix.content[:4] == b"RIFF", mix.status_code)
        mp3 = client.get(f"/api/takes/{take['id']}/mix?fmt=mp3&download=1")
        check("导出 MP3", mp3.status_code == 200 and len(mp3.content) > 4000, mp3.status_code)
    else:
        skip("导出混音", "没有伴奏音轨")

    print("· 补录")
    segment = client.post(
        f"/api/songs/{SID}/takes",
        data={"offset": "7.0", "key": "0", "title": "segment"},
        files={"file": ("segment.wav", sine_wav(2.0, freq=330), "audio/wav")},
    ).json()
    created_takes.append(segment["id"])
    punch = client.post(
        f"/api/takes/{take['id']}/punch",
        data={"source": segment["id"], "start": "7.0", "end": "9.0"},
    )
    check("补录拼接生成新作品", punch.status_code == 200 and punch.json()["id"] != take["id"], punch.text[:200])
    if punch.status_code == 200:
        merged = punch.json()
        created_takes.append(merged["id"])
        check("补录时长保持", abs(merged["duration"] - take["duration"]) < 0.25, (merged["duration"], take["duration"]))

    print("· 缓存")
    stats = client.get("/api/cache").json()
    check("缓存有统计", stats["bytes"] > 0 and stats["files"] > 0, stats)
    cleaned = client.post("/api/cache/clean", json={"force": False})
    check("清理接口返回", "removed" in cleaned.json(), cleaned.text[:160])

    print("· 任务")
    unknown = client.delete("/api/jobs/not-a-job")
    check("取消未知任务 404", unknown.status_code == 404, unknown.status_code)

    print("· 媒体探测（伪造音频）")
    bad_upload = client.post(
        "/api/songs",
        files={"file": ("fake.mp3", b"not really audio", "audio/mpeg")},
    )
    check("非法音频被拒", bad_upload.status_code == 400, bad_upload.status_code)

    # 收拾现场：删掉脚本创建的测试作品
    for tid in created_takes:
        client.delete(f"/api/takes/{tid}")
    client.put("/api/preferences", json=prefs)

print(f"\n通过 {ok} 项，跳过 {skipped} 项，失败 {len(failed)} 项")
for name in failed:
    print(" -", name)
sys.exit(1 if failed else 0)
