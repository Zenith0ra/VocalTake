"""Run VocalTake in a native Windows window with a loopback backend."""
import ctypes
import os
import socket
import threading
import time
from ctypes import wintypes
from pathlib import Path

import uvicorn
import webview

from .config import LOG

USER32 = ctypes.windll.user32
SWP_NOSIZE = 0x0001
SWP_NOZORDER = 0x0004
SWP_NOACTIVATE = 0x0010
VK_LBUTTON = 0x01
SPI_GETWORKAREA = 0x0030
WINDOW_TITLE = "Vocal Take"


class WindowState:
    """暴露给前端的 js_api：录音状态 + 无边框窗口的拖动/缩放/最小化。"""

    def __init__(self):
        self.recording = False
        self._window = None
        self._maximized = False
        self._restore_rect = None
        self._hwnd = 0
        self._dragging = False

    def set_recording(self, active):
        self.recording = bool(active)

    # ---- 无边框窗口 -------------------------------------------------------
    def hwnd(self):
        if self._hwnd and USER32.IsWindow(self._hwnd):
            return self._hwnd
        self._hwnd = 0
        # 优先按当前进程 PID 枚举可见顶层窗口，避免 FindWindowW 误命中同名浏览器标签页或其他进程窗口
        my_pid = os.getpid()
        found = []
        WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)

        def enum_cb(h, _lparam):
            if not USER32.IsWindowVisible(h):
                return True
            pid = wintypes.DWORD()
            USER32.GetWindowThreadProcessId(h, ctypes.byref(pid))
            if pid.value == my_pid:
                length = USER32.GetWindowTextLengthW(h)
                buf = ctypes.create_unicode_buffer(length + 1)
                USER32.GetWindowTextW(h, buf, length + 1)
                if buf.value == WINDOW_TITLE:
                    found.insert(0, int(h))
                    return False
                found.append(int(h))
            return True

        USER32.EnumWindows(WNDENUMPROC(enum_cb), 0)
        if found:
            self._hwnd = found[0]
        else:
            handle = USER32.FindWindowW(None, WINDOW_TITLE)
            if handle:
                self._hwnd = int(handle)
        LOG.info("窗口句柄: %s (pid=%s)", self._hwnd, my_pid)
        return self._hwnd

    def window_drag(self):
        """顶栏拖动：后台线程跟着鼠标走，松开即停。

        WinForms 的无边框窗口不响应 WM_NCLBUTTONDOWN/HTCAPTION（系统移动循环进不去），
        所以和缩放一样自己跟手；这里用后台线程，避免长时间占住 JS 桥接线程。
        """
        handle = self.hwnd()
        if not handle:
            return False
        if self._dragging:
            return True
        self._dragging = True
        threading.Thread(target=self._drag_loop, args=(handle,), daemon=True).start()
        return True

    def _drag_loop(self, handle):
        try:
            point = wintypes.POINT()
            USER32.GetCursorPos(ctypes.byref(point))
            if self._maximized and self._restore_rect:
                self._maximized = False
                left, top, right, bottom = self._restore_rect
                width, height = right - left, bottom - top
                USER32.SetWindowPos(
                    handle, 0, point.x - width // 2, max(0, point.y - 18), width, height,
                    SWP_NOZORDER | SWP_NOACTIVATE,
                )
                USER32.GetCursorPos(ctypes.byref(point))
            rect = wintypes.RECT()
            USER32.GetWindowRect(handle, ctypes.byref(rect))
            start_x, start_y = point.x, point.y
            left, top = rect.left, rect.top
            LOG.debug("拖动开始 光标=%s,%s 窗口=%s,%s", start_x, start_y, left, top)
            while USER32.GetAsyncKeyState(VK_LBUTTON) & 0x8000:
                USER32.GetCursorPos(ctypes.byref(point))
                USER32.SetWindowPos(
                    handle, 0, left + (point.x - start_x), top + (point.y - start_y), 0, 0,
                    SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
                )
                time.sleep(0.012)
            LOG.debug("拖动结束 光标=%s,%s", point.x, point.y)
        finally:
            self._dragging = False

    def window_minimize(self):
        if self._window:
            self._window.minimize()
        return True

    def window_toggle_maximize(self):
        """无边框窗口自己处理最大化，避免盖住任务栏。"""
        handle = self.hwnd()
        LOG.info("window_toggle_maximize hwnd=%s max=%s", handle, self._maximized)
        if not handle:
            return False
        if self._maximized and self._restore_rect:
            left, top, right, bottom = self._restore_rect
        else:
            rect = wintypes.RECT()
            USER32.GetWindowRect(handle, ctypes.byref(rect))
            self._restore_rect = (rect.left, rect.top, rect.right, rect.bottom)
            area = wintypes.RECT()
            USER32.SystemParametersInfoW(SPI_GETWORKAREA, 0, ctypes.byref(area), 0)
            left, top, right, bottom = area.left, area.top, area.right, area.bottom
        USER32.SetWindowPos(
            handle, 0, left, top, right - left, bottom - top,
            SWP_NOZORDER | SWP_NOACTIVATE,
        )
        self._maximized = not self._maximized
        return self._maximized

    def window_close(self):
        if self._window:
            self._window.destroy()
        return True

    def window_resize(self, edge):
        """按住窗口边缘拖拽缩放（无边框窗口自带没有尺寸手柄）。"""
        handle = self.hwnd()
        if not handle:
            return False
        edge = str(edge or "")
        point = wintypes.POINT()
        rect = wintypes.RECT()
        USER32.GetCursorPos(ctypes.byref(point))
        USER32.GetWindowRect(handle, ctypes.byref(rect))
        start_x, start_y = point.x, point.y
        left, top, right, bottom = rect.left, rect.top, rect.right, rect.bottom
        min_width, min_height = 780, 600
        while USER32.GetAsyncKeyState(VK_LBUTTON) & 0x8000:
            USER32.GetCursorPos(ctypes.byref(point))
            dx, dy = point.x - start_x, point.y - start_y
            new_left, new_top, new_right, new_bottom = left, top, right, bottom
            if "w" in edge:
                new_left = min(left + dx, right - min_width)
            if "e" in edge:
                new_right = max(right + dx, left + min_width)
            if "n" in edge:
                new_top = min(top + dy, bottom - min_height)
            if "s" in edge:
                new_bottom = max(bottom + dy, top + min_height)
            USER32.SetWindowPos(
                handle, 0, new_left, new_top,
                new_right - new_left, new_bottom - new_top,
                SWP_NOZORDER | SWP_NOACTIVATE,
            )
            time.sleep(0.012)
        return True


def main():
    if os.name != "nt":
        raise RuntimeError("桌面启动器需要 Windows 和 Microsoft Edge WebView2。")

    from webview.platforms.winforms import is_chromium
    if not is_chromium:
        raise RuntimeError("请先安装 Microsoft Edge WebView2 Runtime，再打开 Vocal Take。")

    from .server import JOBS, app

    lock = socket.socket()
    port = int(os.environ.get("VOTAKE_PORT", "8770"))
    lock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
    try:
        lock.bind(("127.0.0.1", port))
    except OSError as error:
        lock.close()
        raise RuntimeError(f"无法启动本地服务。请关闭已有的 Vocal Take 窗口或释放端口 {port}。") from error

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
            WINDOW_TITLE, f"http://127.0.0.1:{port}/", js_api=state,
            width=1320, height=850, min_size=(780, 600), background_color="#07080c",
            frameless=True, easy_drag=False, shadow=True,
        )
        state._window = window

        def can_close():
            if state.recording or any(job["status"] == "running" for job in JOBS.copy().values()):
                ctypes.windll.user32.MessageBoxW(
                    None, "请结束并保存录音，或等待伴奏分离完成后再关闭窗口。", "Vocal Take", 0x40030,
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
        ctypes.windll.user32.MessageBoxW(None, str(error), "Vocal Take 无法启动", 0x10)
        raise SystemExit(1) from error
