# Vocal Take

Vocal Take 是一款 Windows 本地 K 歌和录音软件。导入歌曲，分离伴奏，跟着歌词练唱，再把人声和伴奏混合导出。

## 功能

- 导入音频和 MV，管理本地曲库（支持 3D 舞台封面轮播、网格/列表视图、多选批量操作与目录同步）；同名歌曲会自动合并，重复导入时可选择替换、保留为新歌或挂载为附属资源；无封面歌曲会自动生成「舞台聚光单曲碟」风格默认封面。
- 通过 Demucs 分离原唱与伴奏，支持 CPU 和 NVIDIA CUDA。
- 同步显示 LRC 歌词，支持本地匹配、在线搜索与手动编辑；演唱舞台提供「居中滚动」与「日式 KTV 双行テロップ」两种逐字高亮模式，支持原文 / 原文+译文 / 原文+假名切换，并配备整曲波形、歌词段落与 A/B 选区时间轴。
- 双轨伴唱独立推子（伴奏 / 原唱叠唱）、升降调 ±6 半音、A/B 循环、麦克风录音（带 16 根应援棒实时电平表与耳机返听）及片段补录。
- 作品台提供「实时混音」与「双轨对比（支持 M 静音 / S 独听）」两套视图，支持导出混音 WAV / MP3 以及纯干声 WAV。
- 录音自动补偿麦克风延迟，作品台支持 ±2000 ms（步进 5 ms / 快捷 ±10 ms、±50 ms）对齐微调与人声起点调整后再导出。
- 应援舞台视觉风格，内置「暗夜舞台 / 白昼排练室」双主题与 8 款可切换应援色；波形和变调结果缓存在 `data/cache/`，超过上限或太久没用会自动清理，也可在设置里手动清理。

## 双击即用的 exe

想省掉命令行的话，可直接前往 **[GitHub Releases](https://github.com/Zenith0ra/VocalTake/releases/latest)** 下载最新版 `VocalTake.exe`（约 130 MB，自带 Python 运行时、FFmpeg 和分离环境的下载器）：

1. 双击 `VocalTake.exe`。窗口没有系统标题栏，最小化 / 最大化 / 关闭和拖动都在应用顶部那条栏上（按住顶部栏拖动就是移动窗口，双击可以最大化 / 还原，四边四角可以拖拽改变大小）。曲库、录音与日志会生成在 exe 同一层目录里，所以把 exe 放在项目根目录就能直接沿用现有的 `data/` 和 `recordings/`。
2. 伴奏分离要 PyTorch + Demucs（装好约 600 MB），没有塞进 exe：第一次点「分离伴奏」时会弹出安装引导，点「现在安装」就自动下载便携 Python 3.12 和 CPU 版 torch/demucs（约 120 MB 下载 / 约 600 MB 落盘），装到 exe 旁边的 `runtime\` 里，安装弹窗实时显示进度，装完自动继续分离；就绪状态可在「设置 → 本地引擎状态」里查看，删掉 `runtime\` 就等于卸载。
   - 想先装一份 CUDA 版、或者机器上已经有装了 demucs 的 Python，把 `python.exe` 路径写进环境变量 `VOTAKE_PYTHON`，程序会优先用它。
   - 下载慢的话，把 PyPI 镜像写进 `VOTAKE_PIP_INDEX`（如 `https://pypi.tuna.tsinghua.edu.cn/simple`）。

### 换一台电脑

只把 `VocalTake.exe` 拷过去就能打开：运行时、FFmpeg 和前端都在包里，**不需要装 Python**。需要知道的三点：

- 需要 Windows 10 1903+ / Windows 11（64 位）和 WebView2 运行时。Windows 11 自带；Windows 10 只要装过 Edge 就有。exe 没有代码签名，第一次运行 Windows 可能提示「已保护你的电脑」，点「更多信息 → 仍要运行」。
- 首次启动会先解压到临时目录，本机实测 3 秒左右出窗口；曲库和录音会在 exe 旁边新建 `data/`、`recordings/`。
- **伴奏分离要联网装一次**：Demucs + PyTorch 有 1–4 GB，没有打进包。新电脑上第一次分离会提示下载分离环境（约 120 MB 下载 / 约 600 MB 落盘，装到 exe 旁的 `runtime\`），之后离线可用；分离模型（htdemucs_ft）首次使用时也会自动下载。不想装就把现成 Python 环境的路径写进 `VOTAKE_PYTHON`。

自己重新打包：

```powershell
.\build_exe.cmd
```

产物在 `dist\VocalTake.exe`。打包配置在 `VocalTake.spec`：前端 `static/`、`bin/ffmpeg.exe` 和 `vendor/uv.exe` 会一起塞进 exe，入口脚本是 `run_app.py`。`build_exe.cmd` 会自动把 `.venv` 或 PATH 里的 `uv.exe` 复制到 `vendor/`（没有也能打，只是首次安装分离环境时要现下）。

## 安装和运行

1. 安装 [Python 3.13（64 位）](https://www.python.org/downloads/windows/) 和 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。
2. 克隆或解压仓库，在项目根目录打开 PowerShell，运行：

   ```powershell
   .\setup.cmd
   .\start.cmd
   ```

   安装脚本会自动检测显卡：检测到 NVIDIA 就安装 CUDA 12.8 版 PyTorch，否则装 CPU 版；也可以用 `.\setup.cmd --cuda` 或 `.\setup.cmd --cpu` 强制指定。之后也可双击 `start.cmd` 打开 Vocal Take。
3. 顶栏分为 **选歌（3D 轮播 / 全部曲库）/ 点歌台 / 演唱 / 作品 / 设置** 五个工作面，点击右上角「导入」或直接拖入音频/MV 文件即可开始；录音前请在 Windows 隐私设置中允许桌面应用访问麦克风。

首次安装需要下载 Python 依赖，首次分离伴奏时 Demucs 会下载模型。在线搜索歌词时，搜索词会发送到 [LRCLIB](https://lrclib.net/)。音频处理和录音保存在本机。

## 本地曲库

手动导入可直接点击顶栏「导入」或拖拽文件进窗口。曲库同步（批量导入）可在「设置 → 本地目录与缓存管理」里选择音频目录和歌词目录，再点击顶栏右上角「同步」即可批量扫描并匹配同名 `.lrc` 歌词。

不通过界面时，也可以用环境变量指定默认目录：

```powershell
$env:VOTAKE_MUSIC_DIR = 'D:\Music'
.\start.cmd
```

也可以分别设置 `VOTAKE_MUSIC_AUDIO` 和 `VOTAKE_LYRICS_DIR`。如需在双击启动时载入配置，可在仓库根目录创建本地 `local.cmd`，使用 `set "VOTAKE_MUSIC_DIR=D:\Music"`。

## 开发

```text
vocaltake/
├── desktop.py     Windows WebView2 启动入口（单实例、无边框窗口、关闭前确认）
├── server.py      FastAPI 路由、请求校验、中间件
├── config.py      路径、FFmpeg 查找、日志、缓存上限等全局配置
├── library.py     曲库索引与原子读写（data/library、recordings）
├── media.py       波形、舞台默认封面、转码、变调与缓存治理
├── provision.py   首次伴奏分离环境按需安装与状态查询
├── tasks.py       Demucs 分离任务、取消、曲库同步
└── static/        应援舞台前端（index.html、engine.js、main.js、styles.css 与图标）
scripts/           图标生成脚本（make_icons.py）
tests/             启动、接口与 FFmpeg 检查
.github/workflows/ Windows CI 与 Tag 自动打包 Release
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

单元测试只覆盖启动、状态协商和接口校验。要跑真实的录音 / 混音 / 补录链路，先启动一份后端（用一份测试数据目录更稳妥），另开一个终端执行：

```powershell
$env:VOTAKE_DATA = "$PWD\.test-data"
.\.venv\Scripts\python.exe -m vocaltake.server
```

```powershell
.\.venv\Scripts\python.exe tests\e2e.py http://127.0.0.1:8770
```

脚本会挑一首已分离伴奏的歌，创建作品、微调对齐、补录、导出 WAV / MP3，并检查缓存与任务接口，最后清理自己创建的作品。没有已分离伴奏的歌时会跳过相关检查。

FFmpeg 按顺序从本地 `bin/`、系统 `PATH`、`imageio-ffmpeg` 依赖中查找。自备 FFmpeg 时，高质量变调、MP3 导出和部分视频转码分别需要 `rubberband`、`libmp3lame` 和 `libx264`。

`data/` 存放导入的曲目副本、设置、缓存和回收站。`recordings/` 存放录音。两个目录由应用创建，并由 Git 忽略。

常用环境变量：

| 变量 | 作用 |
| --- | --- |
| `VOTAKE_MUSIC_DIR` / `VOTAKE_MUSIC_AUDIO` / `VOTAKE_LYRICS_DIR` | 曲库同步的扫描目录 |
| `VOTAKE_DATA` | 数据目录（曲库、缓存、偏好设置），测试时指向临时目录 |
| `VOTAKE_RECORDINGS` | 录音目录，默认 `recordings/` |
| `VOTAKE_CACHE_LIMIT_GB` | 波形 / 变调缓存上限，默认 `6` |
| `VOTAKE_CACHE_KEEP_DAYS` | 缓存最长保留天数，默认 `45` |
| `VOTAKE_MAX_UPLOAD_MB` | 单个导入文件上限，默认 `2048` |

几个实现上的取舍：

- 曲库索引常驻内存，靠目录时间戳和每次写入时的增量更新保持新鲜；`GET /api/state` 带 ETag，前端再次拉取时通常是 304，只传变更标识。
- 播放时的升调先用 `asetrate + atempo` 快速生成，导出时改用 `rubberband` 的高质量模式；同一目标的转码会加锁，避免重复解码，打开歌曲时还会预生成相邻半音。
- 波形按 `路径 + 修改时间 + 密度` 缓存；分离完成后在后台预热常用密度，切歌时不再等 FFmpeg。
- 录音时记录录音链路的延迟补偿值（设置里的「延迟补偿」），作品台可以按 5 ms / ±10 ms / ±50 ms 精细微调对齐后再导出，导出会按调整后的对齐生成。
- 分离任务串行排队、不会同时起多个 Demucs 进程；一次选中多首时，队列里同一模型的歌会合并成一次 Demucs 调用，模型只加载一次（每次加载约 20–50 秒），所以一次分 10 首只付一次加载时间。批次里当前歌曲在跑，其余显示排队位置，可以单独取消。
- 缓存超过上限或过期时，启动后会自动清理可再生文件；`data/logs/vocaltake.log` 记录慢请求与后台任务。


## 许可

项目自有代码采用 [MIT 许可](LICENSE)。FFmpeg、Demucs、PyTorch 等第三方组件各自适用其许可证。
