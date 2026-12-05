"""Run VocalTake in a native Windows window with a loopback backend."""
import ctypes
import os
import socket
import threading
import time
from pathlib import Path

import uvicorn
import webview


class WindowState:
    def __init__(self):
        self.recording = False

    def set_recording(self, active):
        self.recording = bool(active)


def main():
    if os.name != "nt":
        raise RuntimeError("桌面启动器需要 Windows 和 Microsoft Edge WebView2。")

    from webview.platforms.winforms import is_chromium
    if not is_chromium:
        raise RuntimeError("请先安装 Microsoft Edge WebView2 Runtime，再打开录唱间。")

    from .server import JOBS, app

    lock = socket.socket()
    port = int(os.environ.get("VOTAKE_PORT", "8770"))
    lock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
    try:
        lock.bind(("127.0.0.1", port))
    except OSError as error:
        lock.close()
        raise RuntimeError(f"无法启动本地服务。请关闭已有的录唱间窗口或释放端口 {port}。") from error

    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning",
                                          timeout_graceful_shutdown=3))
    worker = threading.Thread(target=server.run, kwargs={"sockets": [lock]}, daemon=True)
    worker.start()
    try:
        deadline = time.monotonic() + 15
        while not server.started and worker.is_alive() and time.monotonic() < deadline:
            time.sleep(0.05)
        if not server.started:
            raise RuntimeError("本地服务启动失败。")

        webview.settings["ALLOW_DOWNLOADS"] = True
        profile = Path(os.environ["LOCALAPPDATA"]) / "VocalTake" / "WebView2"
        state = WindowState()
        window = webview.create_window(
            "录唱间 · VocalTake", f"http://127.0.0.1:{port}/", js_api=state,
            width=1320, height=850, min_size=(780, 600), background_color="#07080c",
        )

        def can_close():
            if state.recording or any(job["status"] == "running" for job in JOBS.copy().values()):
                ctypes.windll.user32.MessageBoxW(
                    None, "请结束并保存录音，或等待伴奏分离完成后再关闭窗口。", "录唱间", 0x40030,
                )
                return False
            return True

        window.events.closing += can_close
        webview.start(gui="edgechromium", private_mode=False, storage_path=str(profile))
    finally:
        server.should_exit = True
        worker.join(timeout=5)
        lock.close()


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        ctypes.windll.user32.MessageBoxW(None, str(error), "录唱间无法启动", 0x10)
        raise SystemExit(1) from error
