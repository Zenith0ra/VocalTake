# 录唱间 · VocalTake

录唱间是一款 Windows 本地 K 歌和录音软件。导入歌曲，分离伴奏，跟着歌词练唱，再把人声和伴奏混合导出。

## 功能

- 导入音频和 MV，管理本地曲库。
- 通过 Demucs 分离原唱与伴奏，支持 CPU 和 NVIDIA CUDA。
- 同步显示 LRC 歌词和译文，支持本地匹配和在线搜索。
- 升降调、A/B 循环、麦克风录音和分段补录。
- 调整人声与伴奏音量，试听混音并导出 WAV 或 MP3。

## 安装和运行

1. 安装 [Python 3.13（64 位）](https://www.python.org/downloads/windows/) 和 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。
2. 克隆或解压仓库，在项目根目录打开 PowerShell，运行：

   ```powershell
   .\setup.cmd
   .\start.cmd
   ```

   安装脚本默认使用 CPU 版 PyTorch。有兼容 NVIDIA 显卡和驱动时，可以运行 `.\setup.cmd --cuda` 安装 CUDA 12.8 版。之后也可双击 `start.cmd` 打开录唱间。
3. 在点歌台导入歌曲，进入演唱间。录音前请在 Windows 隐私设置中允许桌面应用访问麦克风。

首次安装需要下载 Python 依赖，首次分离伴奏时 Demucs 会下载模型。在线搜索歌词时，搜索词会发送到 [LRCLIB](https://lrclib.net/)。音频处理和录音保存在本机。

## 本地曲库

手动导入可直接选择文件。使用曲库同步时，默认从当前用户主目录下的 `Music/音频/` 扫描歌曲，从 `Music/歌词/` 匹配歌词。可在 PowerShell 里指定自己的目录，再启动应用：

```powershell
$env:VOTAKE_MUSIC_DIR = 'D:\Music'
.\start.cmd
```

也可以分别设置 `VOTAKE_MUSIC_AUDIO` 和 `VOTAKE_LYRICS_DIR`。如需在双击启动时载入配置，可在仓库根目录创建本地 `local.cmd`，使用 `set "VOTAKE_MUSIC_DIR=D:\Music"`。

## 开发

```text
vocaltake/
├── desktop.py     Windows WebView2 启动入口
├── server.py      FastAPI 后端、曲库与音频处理
└── static/        HTML、CSS、JavaScript 与界面资源
tests/             启动和 FFmpeg 检查
.github/workflows/ Windows CI
setup.cmd          安装到项目内的 .venv
start.cmd          打开桌面应用
```

安装依赖后，可以单独运行后端，在浏览器打开 [127.0.0.1:8770](http://127.0.0.1:8770/)：

```powershell
.\.venv\Scripts\python.exe -m vocaltake.server
```

可通过 `VOTAKE_PORT` 修改端口。测试会创建临时数据目录，使用以下命令运行：

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

FFmpeg 按顺序从本地 `bin/`、系统 `PATH`、`imageio-ffmpeg` 依赖中查找。自备 FFmpeg 时，高质量变调、MP3 导出和部分视频转码分别需要 `rubberband`、`libmp3lame` 和 `libx264`。

`data/` 存放导入的曲目副本、设置、缓存和回收站。`recordings/` 存放录音。两个目录由应用创建，并由 Git 忽略。

## 许可

项目自有代码采用 [MIT 许可](LICENSE)。FFmpeg、Demucs、PyTorch 等第三方组件各自适用其许可证。
