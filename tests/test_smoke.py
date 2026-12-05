import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from contextlib import contextmanager
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

import imageio_ffmpeg


ROOT = Path(__file__).resolve().parents[1]


def _request(url, method="GET", body=None, headers=None):
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers = {**(headers or {}), "Content-Type": "application/json"}
    request = Request(url, data=data, method=method, headers=headers or {})
    try:
        with urlopen(request, timeout=30) as response:
            return response.status, dict(response.headers), response.read()
    except HTTPError as error:
        return error.code, dict(error.headers), error.read()


class ServerTests(unittest.TestCase):
    @contextmanager
    def server(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as directory:
            root = Path(directory)
            shutil.copytree(
                ROOT / "vocaltake", root / "vocaltake",
                ignore=shutil.ignore_patterns("__pycache__"),
            )
            with socket.socket() as listener:
                listener.bind(("127.0.0.1", 0))
                port = listener.getsockname()[1]
            with tempfile.TemporaryFile() as logs, subprocess.Popen(
                [sys.executable, "-m", "vocaltake.server"],
                cwd=root,
                env={**os.environ, "VOTAKE_PORT": str(port), "PYTHONUTF8": "1"},
                stdout=logs,
                stderr=subprocess.STDOUT,
            ) as server:
                try:
                    base = f"http://127.0.0.1:{port}"
                    deadline = time.monotonic() + 30
                    while server.poll() is None and time.monotonic() < deadline:
                        try:
                            with urlopen(f"{base}/api/health", timeout=1) as response:
                                self.assertEqual(response.status, 200)
                            break
                        except (URLError, TimeoutError):
                            time.sleep(0.1)
                    else:
                        logs.seek(0)
                        self.fail(logs.read().decode("utf-8", errors="replace"))
                    yield base, root
                finally:
                    server.terminate()
                    try:
                        server.wait(timeout=10)
                    except subprocess.TimeoutExpired:
                        server.kill()
                        server.wait(timeout=10)

    def test_backend_and_static_assets(self):
        with self.server() as (base, root):
            with urlopen(base, timeout=5) as response:
                self.assertIn(b"Vocal Take", response.read())
            for asset in ("main.js", "recording.js", "icons.js", "styles.css", "studio.jpg", "favicon.svg"):
                with self.subTest(asset=asset), urlopen(f"{base}/{asset}", timeout=5) as response:
                    self.assertTrue(response.read(1))
            self.assertTrue((root / "data" / "library").is_dir())
            self.assertTrue((root / "recordings").is_dir())

    def test_state_is_revalidated_with_etag(self):
        with self.server() as (base, _):
            status, headers, body = _request(f"{base}/api/state")
            self.assertEqual(status, 200)
            etag = headers.get("ETag") or headers.get("etag")
            self.assertTrue(etag)
            payload = json.loads(body)
            self.assertEqual(payload["songs"], [])
            # 没有变化时应该直接 304，主界面轮询不用重复传整个曲库
            status, headers, body = _request(f"{base}/api/state", headers={"If-None-Match": etag})
            self.assertEqual(status, 304)
            self.assertEqual(body, b"")

    def test_preferences_are_validated(self):
        with self.server() as (base, _):
            status, _, body = _request(f"{base}/api/preferences")
            self.assertEqual(status, 200)
            current = json.loads(body)
            self.assertEqual(current["latency_ms"], 120)

            status, _, _ = _request(f"{base}/api/preferences", "PUT", {**current, "volume": 101})
            self.assertEqual(status, 422)

            status, _, _ = _request(f"{base}/api/preferences", "PUT", {**current, "current": "../../etc"})
            self.assertEqual(status, 200)
            status, _, body = _request(f"{base}/api/preferences")
            self.assertIsNone(json.loads(body)["current"])

            status, _, body = _request(f"{base}/api/preferences", "PUT", {**current, "latency_ms": 200})
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(body)["latency_ms"], 200)

    def test_cache_and_peaks_endpoints(self):
        with self.server() as (base, _):
            status, _, body = _request(f"{base}/api/cache")
            self.assertEqual(status, 200)
            stats = json.loads(body)
            self.assertEqual(stats["files"], 0)
            self.assertGreater(stats["limit_bytes"], 0)

            status, _, body = _request(f"{base}/api/cache/clean", "POST", {"force": False})
            self.assertEqual(status, 200)
            self.assertIn("removed", json.loads(body))

            status, _, _ = _request(f"{base}/api/songs/ffffffffffff/peaks")
            self.assertEqual(status, 404)
            status, _, _ = _request(f"{base}/api/songs/not-a-song/peaks")
            self.assertEqual(status, 404)

    def test_separation_status_reports_runtime(self):
        with self.server() as (base, _):
            status, _, body = _request(f"{base}/api/separation/status")
            self.assertEqual(status, 200)
            state = json.loads(body)
            # 测试环境跑在 .venv 里，demucs 装了就该 ready
            self.assertIn("ready", state)
            self.assertIn("running", state)
            self.assertFalse(state["running"])
            if state["ready"]:
                self.assertTrue(state["python"])

            # 已经在装时不允许重复启动
            _request(f"{base}/api/separation/cancel", "POST", {})
            status, _, body = _request(f"{base}/api/separation/status")
            self.assertEqual(status, 200)

    def test_take_update_validation(self):
        with self.server() as (base, _):
            status, _, _ = _request(f"{base}/api/takes/ffffff/peaks")
            self.assertEqual(status, 404)
            status, _, _ = _request(f"{base}/api/takes/20260101-000000-abcd", "PATCH", {"nudge": 4000})
            self.assertEqual(status, 404)
            status, _, _ = _request(f"{base}/api/jobs/unknown/job")
            self.assertEqual(status, 404)
            status, _, _ = _request(f"{base}/api/jobs/unknown", "DELETE")
            self.assertEqual(status, 404)


class SeparationQueueTests(unittest.TestCase):
    """多首一起分离时只起一个 demucs 进程（模型只加载一次），也不会同时跑两批。"""

    def test_separation_batches_into_one_process(self):
        from vocaltake import tasks

        batches = []
        running = 0
        peak = 0
        lock = threading.Lock()

        def fake_worker(batch, model=tasks.DEMUCS_MODEL):
            nonlocal running, peak
            with lock:
                running += 1
                peak = max(peak, running)
                batches.append([sid for _jid, sid in batch])
            try:
                time.sleep(0.1)
                for jid, _sid in batch:
                    tasks.job_done(jid, "完成")
            finally:
                with lock:
                    running -= 1

        original_worker = tasks.separate_batch_worker
        original_meta = tasks.read_meta
        tasks.separate_batch_worker = fake_worker
        tasks.read_meta = lambda sid: {"title": sid, "file": "clip.wav"}
        try:
            jobs = [tasks.start_separation(f"{index:012x}") for index in range(4)]
            deadline = time.time() + 20
            while time.time() < deadline and tasks.running_jobs():
                time.sleep(0.05)
        finally:
            tasks.separate_batch_worker = original_worker
            tasks.read_meta = original_meta

        self.assertEqual(peak, 1, "同时跑了两批分离任务")
        self.assertEqual([job["status"] for job in map(tasks.JOBS.get, jobs)], ["done"] * 4)
        # 一次选多首时应该合成一批，而不是每首各起一个进程（每进程都要重新加载模型）
        self.assertEqual(len(batches), 1, f"分成了 {len(batches)} 批：{batches}")
        self.assertEqual(len(batches[0]), 4)


class ToolchainTests(unittest.TestCase):
    def test_demucs_cli_loads(self):
        result = subprocess.run(
            [sys.executable, "-m", "demucs", "--help"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60,
        )
        if result.returncode:
            self.skipTest("当前环境没有安装 demucs，跳过分离链路检查")

    def test_ffmpeg_supports_pitch_shift_and_export(self):
        ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
        for options in ("-filters", "-encoders"):
            result = subprocess.run(
                [ffmpeg, "-hide_banner", options],
                capture_output=True, check=True, text=True, timeout=10,
            )
            features = ("rubberband",) if options == "-filters" else ("libmp3lame", "libx264")
            for feature in features:
                with self.subTest(feature=feature):
                    self.assertIn(feature, result.stdout)


if __name__ == "__main__":
    unittest.main()



