import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen

import imageio_ffmpeg


ROOT = Path(__file__).resolve().parents[1]


class SmokeTests(unittest.TestCase):
    def test_demucs_cli_loads(self):
        subprocess.run(
            [sys.executable, "-m", "demucs", "--help"],
            stdout=subprocess.DEVNULL, check=True, timeout=30,
        )

    def test_backend_and_static_assets(self):
        with tempfile.TemporaryDirectory() as directory:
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

                    with urlopen(base, timeout=5) as response:
                        self.assertIn(b"VocalTake", response.read())
                    for asset in ("main.js", "recording.js", "icons.js", "styles.css", "studio.jpg", "favicon.svg"):
                        with self.subTest(asset=asset), urlopen(f"{base}/{asset}", timeout=5) as response:
                            self.assertTrue(response.read(1))
                    self.assertTrue((root / "data" / "library").is_dir())
                    self.assertTrue((root / "recordings").is_dir())
                finally:
                    server.terminate()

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
