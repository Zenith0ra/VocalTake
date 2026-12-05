"""打包入口：PyInstaller 从这里启动桌面窗口。

单独放一个顶层脚本，是因为 `python -m vocaltake.desktop` 的入口在
PyInstaller 里会以 `__main__` 运行，包内的相对导入（`from .server import app`）
会失效。
"""
from __future__ import annotations

import ctypes
import sys


def main() -> int:
    from vocaltake.desktop import main as run_desktop

    try:
        run_desktop()
    except Exception as error:  # noqa: BLE001 - 窗口版没有控制台，只能弹框
        ctypes.windll.user32.MessageBoxW(None, str(error), "录唱间无法启动", 0x10)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
