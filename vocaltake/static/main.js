import { icon } from './icons.js?v=49';
import { createRecorder } from './recording.js?v=49';

/* ==========================================================================
   0. 基础工具
   ========================================================================== */
const $ = id => document.getElementById(id);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const iconSpan = name => `<span data-icon>${icon(name)}</span>`;
const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);
const fmt = value => {
  const n = Math.floor(Math.max(0, Number.isFinite(value) ? value : 0));
  return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
};
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const firstChar = value => {
  const characters = Array.from(String(value || '').trim());
  return characters[0] || '♪';
};
const hashString = value => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const artistName = song => song?.artist || '未知歌手';
const songPath = id => '/api/songs/' + encodeURIComponent(id);
const takePath = id => '/api/takes/' + encodeURIComponent(id);
const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const store = {
  get(key, fallback) { try { return localStorage.getItem(key) || fallback; } catch (error) { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch (error) { /* 忽略隐私模式 */ } },
};
const dateLabel = seconds => {
  if (!seconds) return '—';
  const date = new Date(seconds * 1000);
  const now = new Date();
  const time = date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === now.toDateString()) return '今天 ' + time;
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return '昨天 ' + time;
  if (date.getFullYear() === now.getFullYear()) return `${date.getMonth() + 1}月${date.getDate()}日`;
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
};
const shortDate = seconds => {
  if (!seconds) return '—';
  const date = new Date(seconds * 1000);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return '今天';
  return `${date.getMonth() + 1}/${date.getDate()}`;
};
const keyLabel = (value, compact = false) => {
  if (!value) return '原调';
  return (value > 0 ? '+' : '') + value + (compact ? '' : ' 半音');
};

/* ==========================================================================
   1. 常量与状态
   ========================================================================== */
const THEMES = ['night', 'light', 'ocean'];
const THEME_NAMES = { night: '暗夜舞台', light: '晨光', ocean: '深海蓝' };
const THEME_META = { night: '#07080c', light: '#f3f3f6', ocean: '#050b15' };
const THEME_ICONS = { night: 'moon', light: 'sun', ocean: 'palette' };
const MODES = ['order', 'one', 'shuffle'];
const MODE_NAMES = { order: '顺序播放', one: '单曲循环', shuffle: '随机播放' };
const MODE_ICONS = { order: 'repeat', one: 'repeatOne', shuffle: 'shuffle' };
const LYRIC_SIZES = ['s', 'm', 'l'];
const LYRIC_SIZE_NAMES = { s: '小', m: '标准', l: '大' };
const STEM_NAMES = { original: '原唱', accompaniment: '伴奏', vocals: '纯人声' };
const PAGES = {
  home: { title: '发现', subtitle: '今晚，唱点什么' },
  library: { title: '点歌台', subtitle: '挑一首歌，开始你的演唱' },
  stage: { title: '演唱间', subtitle: '灯光、歌词、麦克风，都准备好了' },
  takes: { title: '我的作品', subtitle: '回听、混音、导出每一次演唱' },
  settings: { title: '设置', subtitle: '外观、播放与本机文件' },
};
const COVER_PALETTES = [
  ['#ff8a5b', '#ff3d6e', '#2a0b18'],
  ['#5eead4', '#0ea5e9', '#06202a'],
  ['#c4b5fd', '#7c3aed', '#140a2e'],
  ['#fcd34d', '#f97316', '#2a1608'],
  ['#fda4af', '#e11d48', '#2a0710'],
  ['#86efac', '#10b981', '#052018'],
  ['#93c5fd', '#2563eb', '#081a33'],
  ['#fca5a5', '#7c2d12', '#22100a'],
  ['#f9a8d4', '#a21caf', '#2b0826'],
  ['#a5b4fc', '#4338ca', '#0c1030'],
];

const audio = new Audio();
audio.preload = 'metadata';
audio.id = 'mainAudio';
audio.hidden = true;
document.body.append(audio);
const guideAudio = new Audio();
guideAudio.preload = 'metadata';
guideAudio.volume = 0;
guideAudio.id = 'guideAudio';
guideAudio.hidden = true;
document.body.append(guideAudio);
const video = $('video');
const mixAudio = $('mixAudio');
const mixInstAudio = $('mixInstAudio');
const mixTakeAudio = $('mixTakeAudio');
const compareRefAudio = $('compareRefAudio');
const compareTakeAudio = $('compareTakeAudio');

let prefs = { volume: 80, auto_next: true, countdown: true, queue: [], current: null };
let serverInfo = { gpu: false, model_ready: false, demucs: true, root: '' };
let connected = false;
let songs = new Map();
let current = null;
let page = 'home';
let ready = false;
let playMode = MODES.includes(store.get('votake-mode')) ? store.get('votake-mode') : 'order';
let stem = 'original';
let pitch = 0;
let masterVolume = 80;
let instLevel = store.get('vt-inst-level') == null ? 100 : clamp(Number(store.get('vt-inst-level')) || 0, 0, 100);
let vocalLevel = clamp(Number(store.get('vt-vocal-level')) || 0, 0, 100);
let guideSource = '';
let peaks = [];
let vocalPeaks = [];
let peaksToken = 0;
let lyrics = [];
let lyricBase = 0;
let lineIndex = -1;
let activeSegLine = -1;
let activeSegIndex = -2;
let lyricsMode = 'original';
let lyricsHasTranslation = false;
let lyricsHasKana = false;
let lyricsIsJapanese = false;
let lyricRequest = 0;
let ab = { a: null, b: null, on: false };
let take = null;
let punchContext = null;
let libraryFilter = 'all';
let sortMode = ['recent', 'title', 'artist'].includes(store.get('vt-sort')) ? store.get('vt-sort') : 'recent';
let viewMode = store.get('vt-view') === 'list' ? 'list' : 'grid';
let takeFilter = 'all';
let selectedSongs = new Set();
let syncPoll = null;
let settingsTab = store.get('vt-settings-tab') || 'appearance';
let searchQuery = '';
let changing = false;
let sourceVersion = 0;
let seekPending = null;
let resumeSource = false;
let history = [];
let frame = 0;
let stageMode = 'lyrics';
let toastTimer = 0;
let settingsWrites = Promise.resolve();
let lyricsSearchResults = [];
let lyricsLoadedText = '';
let importing = false;
let dragDepth = 0;
let mixSource = '';
let mixTab = 'compare';
let mixLiveTime = 0;
let mixLiveDuration = 0;
let mixLivePlaying = false;
let mixInstUrl = '';
let mixTakeUrl = '';
let compareToken = 0;
let compareDuration = 0;
let compareTime = 0;
let compareOffset = 0;
let compareLead = 0;
let compareRate = 1;
let compareReady = false;
let compareLoading = false;
let compareRefUrl = '';
let compareTakeUrl = '';
let compareRefStem = 'vocals';
let comparePeaks = { ref: [], take: [] };
let compareMutes = { ref: false, take: false };
let compareSolos = { ref: false, take: false };
let audioErrorFor = null;
let videoErrorFor = null;

const jobs = new Map();
const serverJobs = new Set();
let serverJobList = [];
let lastQueueInfo = null;
let jobsTimer = 0;
let jobsBusy = false;

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const narrowConsole = matchMedia('(max-width: 1080px)');

/* ==========================================================================
   2. API / 封面 / 提示
   ========================================================================== */
async function api(path, options) {
  const response = await fetch(path, options);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const detail = body?.detail;
    const message = typeof detail === 'string'
      ? detail
      : detail?.conflict
        ? `曲库里已经有《${detail.existing?.title || ''}》了`
        : '请求失败（' + response.status + '）';
    const error = new Error(message);
    error.status = response.status;
    error.detail = detail;
    throw error;
  }
  if (response.status === 204) return null;
  const type = response.headers.get('content-type') || '';
  return type.includes('application/json') ? response.json() : response;
}
const guard = promise => Promise.resolve(promise).catch(error => toast(error.message || '操作失败', 'error'));
const run = action => (...args) => guard(Promise.resolve().then(() => action(...args)));

function toast(message, type = 'ok', sticky = false) {
  const element = $('toast');
  clearTimeout(toastTimer);
  $('toastText').textContent = message;
  element.classList.toggle('error', type === 'error');
  element.querySelector('.toast-icon').innerHTML = icon(type === 'error' ? 'alert' : 'checkCircle');
  element.classList.add('show');
  // sticky：下载安装这种长时间任务，进度条一直挂着，直到主动收掉
  if (!sticky) toastTimer = setTimeout(() => element.classList.remove('show'), 4200);
}

function paletteFor(song) {
  return COVER_PALETTES[hashString(`${song?.title || ''}|${song?.artist || ''}`) % COVER_PALETTES.length];
}
function coverStyle(song) {
  const palette = paletteFor(song);
  return `--c1:${palette[0]};--c2:${palette[1]};--c3:${palette[2]}`;
}
function coverHTML(song, extraClass = '') {
  if (!song) {
    return `<span class="cover ${extraClass}" style="${coverStyle(null)}"></span>`;
  }
  const source = song.has_video
    ? `${songPath(song.id)}/poster?v=${song.video_revision || 0}`
    : `${songPath(song.id)}/cover?v=${song.cover_revision || 0}`;
  return `<span class="cover ${extraClass} has-img" style="${coverStyle(song)}">` +
    `<img class="cover-img" alt="" loading="lazy" src="${source}" onerror="this.style.display='none';this.parentElement.classList.remove('has-img')">` +
    '</span>';
}
function jobText(song) {
  const job = jobs.get(song.id);
  if (!job) return '';
  if (String(job.msg || '').startsWith('排队')) return '排队中';
  const pct = Math.max(0, Math.min(100, Math.round(job.pct || 0)));
  return pct > 0 ? `分离 ${pct}%` : '分离中';
}
function jobPill(song) {
  const label = jobText(song);
  return label ? `<span class="pill accent" data-job-pill="${esc(song.id)}">${label}</span>` : '';
}
function resourcePills(song) {
  return [
    jobPill(song),
    song.has_stems ? '<span class="pill success">伴奏</span>' : '<span class="pill neutral">原唱</span>',
    song.has_lyrics ? '<span class="pill neutral">歌词</span>' : '',
    song.has_video ? '<span class="pill neutral">MV</span>' : '',
  ].filter(Boolean).join('');
}
function refreshJobPills() {
  $$('[data-job-pill]').forEach(pill => {
    const song = songs.get(pill.dataset.jobPill);
    const label = song ? jobText(song) : '';
    if (label) pill.textContent = label;
    else pill.remove();
  });
  updateBatchProgress();
}

function applyServerJobs(list) {
  serverJobList = (list || []).filter(job => job && job.sid);
  const active = new Set();
  for (const job of list) {
    if (!job.sid) continue;
    active.add(job.sid);
    jobs.set(job.sid, { pct: job.pct || 0, msg: job.msg || '分离中' });
  }
  let finished = false;
  for (const sid of [...serverJobs]) {
    if (!active.has(sid)) { serverJobs.delete(sid); jobs.delete(sid); finished = true; }
  }
  for (const sid of active) serverJobs.add(sid);
  refreshJobPills();
  renderJobsDrawer();
  if (finished) {
    reloadData({ fallbackSelect: false }).catch(() => {});
    if (current) renderControls();
  }
  return active.size;
}

async function watchJobs() {
  clearTimeout(jobsTimer);
  if (jobsBusy) return;
  jobsBusy = true;
  let running = 0;
  try {
    const { jobs: list } = await api('/api/jobs');
    running = applyServerJobs(list || []);
  } catch (error) {
    running = 1;
  } finally {
    jobsBusy = false;
  }
  if (running) jobsTimer = setTimeout(watchJobs, 1400);
}

function kickJobs() {
  clearTimeout(jobsTimer);
  jobsTimer = setTimeout(watchJobs, 350);
}

/* 分离环境在后台探测 CUDA，就绪后把「CPU 模式」换成实际显卡名 */
let gpuPolls = 0;
async function watchGpuReady() {
  if (serverInfo.gpu_ready || gpuPolls > 20) return;
  gpuPolls += 1;
  try {
    const health = await api('/api/health');
    if (health.jobs) kickJobs();
    if (health.gpu_ready) {
      serverInfo = { ...serverInfo, gpu: true, gpu_ready: true, gpu_name: health.gpu_name || serverInfo.gpu_name };
      renderServerStatus();
      renderHome();
      return;
    }
  } catch (error) {
    /* 下次再试 */
  }
  setTimeout(watchGpuReady, 4000);
}
function metaChip(iconName, text, extraClass = '') {
  return `<span class="meta-chip ${extraClass}">${iconSpan(iconName)}<span>${esc(text)}</span></span>`;
}
function playingBarsHTML() {
  return '<span class="playing-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
}
function eqHTML() {
  return '<div class="eq">' + '<i></i>'.repeat(12) + '</div>';
}
function allTakes() {
  const entries = [];
  for (const song of songs.values()) {
    for (const entry of song.takes || []) entries.push({ ...entry, song });
  }
  entries.sort((a, b) => (b.created || 0) - (a.created || 0));
  return entries;
}

/* ==========================================================================
   3. 主题 / 字号 / 播放模式
   ========================================================================== */
function currentTheme() {
  return THEMES.includes(document.documentElement.dataset.theme) ? document.documentElement.dataset.theme : 'night';
}
function syncThemeOptions() {
  const next = currentTheme();
  $$('[data-theme-option]').forEach(option => {
    const active = option.dataset.themeOption === next;
    option.classList.toggle('active', active);
    option.setAttribute('aria-checked', String(active));
  });
}
function applyTheme(theme, announce = false, options = {}) {
  const next = THEMES.includes(theme) ? theme : 'night';
  document.documentElement.dataset.theme = next;
  if (options.persist !== false) {
    store.set('votake-theme', next);
    store.set('votake-skin', next === 'night' ? 'dark' : next === 'ocean' ? 'blue' : 'light');
  }
  $('themeColor')?.setAttribute('content', THEME_META[next]);
  for (const id of ['themeToggle', 'stageTheme']) {
    const toggle = $(id);
    if (!toggle) continue;
    toggle.innerHTML = icon(THEME_ICONS[next]);
    toggle.title = '切换主题：' + THEME_NAMES[next];
    toggle.setAttribute('aria-label', toggle.title);
  }
  syncThemeOptions();
  drawWaveform();
  laneBitmapKey = '';
  drawLyricLane();
  if (announce) toast('已切换到「' + THEME_NAMES[next] + '」');
}
function cycleTheme() {
  const index = THEMES.indexOf(currentTheme());
  applyTheme(THEMES[(index + 1) % THEMES.length], true);
}
function applyLyricSize(size, announce = false) {
  const next = LYRIC_SIZES.includes(size) ? size : 'm';
  document.documentElement.dataset.lyricSize = next;
  store.set('votake-lyric-size', next);
  $$('[data-lyric-size-option]').forEach(option => {
    const active = option.dataset.lyricSizeOption === next;
    option.classList.toggle('active', active);
    option.setAttribute('aria-checked', String(active));
  });
  requestAnimationFrame(() => layoutLyrics());
  const button = $('lyricSize');
  if (button) {
    button.title = '歌词字号：' + LYRIC_SIZE_NAMES[next];
    button.setAttribute('aria-label', button.title);
  }
  if (announce) toast('歌词字号：' + LYRIC_SIZE_NAMES[next]);
}
function renderMode() {
  const button = $('modeToggle');
  if (button) {
    button.innerHTML = icon(MODE_ICONS[playMode]);
    button.title = '播放模式：' + MODE_NAMES[playMode];
    button.setAttribute('aria-label', button.title);
  }
  $$('#modeSeg [data-mode]').forEach(option => {
    const active = option.dataset.mode === playMode;
    option.classList.toggle('active', active);
    option.setAttribute('aria-checked', String(active));
  });
}
function setMode(mode) {
  playMode = MODES.includes(mode) ? mode : 'order';
  store.set('votake-mode', playMode);
  renderMode();
}

/* ==========================================================================
   4. 偏好保存 / 通知 / 页面路由
   ========================================================================== */
function persist(patch) {
  Object.assign(prefs, patch);
  if (!ready) return;
  settingsWrites = settingsWrites
    .catch(() => {})
    .then(() => api('/api/preferences', json('PUT', prefs)))
    .catch(() => toast('无法保存本地设置', 'error'));
}
function notifyPywebview(active) {
  try {
    const result = window.pywebview?.api?.set_recording?.(active);
    if (result && typeof result.catch === 'function') result.catch(() => {});
  } catch (error) { /* 浏览器预览时不存在 */ }
}
function routeFromHash() {
  const raw = location.hash.replace(/^#\/?/, '').split('?')[0];
  if (PAGES[raw]) return raw;
  const queryPage = new URLSearchParams(location.search).get('page');
  return PAGES[queryPage] ? queryPage : 'home';
}
function applyHashPanel() {
  const hash = location.hash;
  const queryIndex = hash.indexOf('?');
  if (queryIndex < 0) return;
  const params = new URLSearchParams(hash.slice(queryIndex + 1));
  const mixId = params.get('mix');
  if (mixId) openMix(mixId);
  if (params.get('queue') === '1') showQueue(true);
  if (mixId || params.get('queue') === '1') {
    window.history.replaceState(null, '', '#/' + page);
  }
}
function closeMenus() {
  $$('details.menu[open]').forEach(menu => { menu.open = false; });
}
function syncScrim() {
  const open = $('queueDrawer').classList.contains('open')
    || $('mixDrawer').classList.contains('open')
    || $('jobsDrawer').classList.contains('open');
  $('scrim').classList.toggle('show', open);
}
function closeConsole() {
  $('stageConsole').classList.remove('open');
}
function closeQueueDrawer() {
  $('queueDrawer').classList.remove('open');
  $('queueDrawer').setAttribute('aria-hidden', 'true');
  const toggle = $('queueToggle');
  toggle.classList.remove('is-on');
  toggle.setAttribute('aria-expanded', 'false');
  syncScrim();
}
function closeMixDrawer() {
  ++compareToken;
  pauseCompare();
  pauseMixPreview();
  mixInstUrl = '';
  mixTakeUrl = '';
  mixLivePlaying = false;
  mixLiveTime = 0;
  mixInstAudio.removeAttribute('src');
  mixInstAudio.load();
  mixTakeAudio.removeAttribute('src');
  mixTakeAudio.load();
  compareRefAudio.removeAttribute('src');
  compareRefAudio.load();
  compareTakeAudio.removeAttribute('src');
  compareTakeAudio.load();
  compareReady = false;
  compareLoading = false;
  mixAudio.pause();
  mixAudio.removeAttribute('src');
  mixAudio.load();
  mixSource = '';
  take = null;
  $('mixDrawer').classList.remove('open');
  $('mixDrawer').setAttribute('aria-hidden', 'true');
  $('mixToggle').innerHTML = icon('play');
  $('mixToggle').setAttribute('aria-label', '播放混音');
  $('mixStatus').textContent = '';
  syncScrim();
}
function go(name) {
  if (!PAGES[name]) name = 'home';
  closeMenus();
  closeQueueDrawer();
  closeMixDrawer();
  closeConsole();
  if (location.hash === '#/' + name) {
    page = name;
    applyPage();
  } else {
    page = name;
    location.hash = '#/' + name;
    applyPage();
  }
}
function applyPage() {
  closeMenus();
  closeQueueDrawer();
  closeMixDrawer();
  $$('.view').forEach(view => { view.hidden = view.dataset.view !== page; });
  $$('[data-nav]').forEach(item => {
    const active = item.dataset.nav === page;
    item.classList.toggle('active', active);
    if (active) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });
  const stagePage = page === 'stage';
  $('app').classList.toggle('on-stage', stagePage);
  const meta = PAGES[page] || PAGES.home;
  $('pageTitle').textContent = meta.title;
  $('pageSubtitle').textContent = meta.subtitle;
  document.title = meta.title + ' · Vocal Take';
  $('viewport').scrollTop = 0;
  closeMenus();
  if (!stagePage) {
    closeConsole();
    video.pause();
  }
  if (page === 'home') renderHome();
  else if (page === 'library') renderLibrary();
  else if (page === 'stage') { renderStage(); syncLyrics(true); syncVideo(true); }
  else if (page === 'takes') renderTakes();
  else if (page === 'settings') renderSettings();
  renderPlayer();
  positionRecordBar();
}

/* ==========================================================================
   5. 渲染：导航 / 统计 / 首页
   ========================================================================== */
function renderNav() {
  const songCount = songs.size;
  const takeCount = allTakes().length;
  const songBadge = $('navSongCount');
  songBadge.hidden = !songCount;
  songBadge.textContent = String(songCount);
  const takeBadge = $('navTakeCount');
  takeBadge.hidden = !takeCount;
  takeBadge.textContent = String(takeCount);
}
function renderServerStatus(isConnected) {
  if (typeof isConnected === 'boolean') connected = isConnected;
  const dot = $('engineDot');
  if (!connected) {
    dot.className = 'engine-dot';
    $('engineTitle').textContent = '本机录音棚';
    $('engineText').textContent = '本地服务未连接';
    $('statEngine').textContent = '—';
    $('statEngineNote').textContent = '本地服务未连接';
    $('engineStatus').textContent = '未连接';
    $('modelStatus').textContent = '未连接';
    return;
  }
  dot.className = 'engine-dot online';
  $('engineTitle').textContent = '本机录音棚';
  const gpuName = (serverInfo.gpu_name || '').replace(/^NVIDIA\s+/i, '');
  if (serverInfo.demucs === false) {
    // 只有 exe、没有 Python 分离环境时，别谎报“GPU 加速中”
    $('engineText').textContent = '未安装分离环境';
    $('statEngine').textContent = '—';
    $('statEngineNote').textContent = gpuName ? `${gpuName} · 分离环境可一键下载` : '分离环境可一键下载';
    $('engineStatus').textContent = gpuName ? `${gpuName} · 未安装分离环境` : '未安装分离环境';
  } else if (serverInfo.gpu_ready) {
    $('engineText').textContent = 'GPU 加速中';
    $('statEngine').textContent = 'GPU';
    $('statEngineNote').textContent = gpuName || 'CUDA 加速';
    $('engineStatus').textContent = gpuName ? `GPU 加速 · ${gpuName}` : 'GPU 加速（CUDA）';
  } else {
    $('engineText').textContent = serverInfo.gpu ? 'GPU 加速' : 'CPU 模式';
    $('statEngine').textContent = serverInfo.gpu ? 'GPU' : 'CPU';
    $('statEngineNote').textContent = gpuName && !serverInfo.gpu
      ? `${gpuName} · 正在检测 CUDA`
      : serverInfo.demucs ? (serverInfo.model_ready ? '分离模型已就绪' : '首次分离自动下载模型') : '未安装分离环境';
    $('engineStatus').textContent = serverInfo.gpu ? 'GPU 加速（CUDA）' : (gpuName ? `CPU 模式 · 检测到 ${gpuName}` : 'CPU 模式');
  }
  $('modelStatus').textContent = !serverInfo.demucs
    ? '未安装 · 到「本机文件」里一键下载'
    : serverInfo.model_ready ? '分离模型已就绪' : '首次分离时自动下载';
}
function renderHome() {
  const hero = $('homeHero');
  const heroArt = $('heroArt');
  const song = current;
  if (song) {
    const palette = paletteFor(song);
    hero.style.setProperty('--c1', palette[0]);
    hero.style.setProperty('--c2', palette[1]);
    $('heroEyebrow').textContent = '继续演唱';
    $('heroTitle').textContent = song.title;
    $('heroSub').textContent = `${artistName(song)} · ${fmt(song.duration)} · ${song.has_stems ? '伴奏已就绪' : '原唱音轨'}`;
    const firstLine = lyrics.find(line => line.body)?.body;
    $('heroQuote').hidden = !firstLine;
    $('heroQuote').textContent = firstLine ? `“${firstLine}”` : '';
    $('heroActionText').textContent = '进入演唱间';
    $('heroSecondary').hidden = false;
    heroArt.innerHTML =
      `<div class="hero-cover-ghost">${coverHTML(song)}</div>` +
      `<div class="hero-cover-main">${coverHTML(song)}</div>` +
      `<div class="hero-float"><i></i>${song.has_stems ? '伴奏已就绪' : (song.has_lyrics ? '歌词已就绪' : '原唱音轨')}</div>` +
      `<div class="hero-eq eq">${'<i></i>'.repeat(12)}</div>`;
    $('heroMeta').innerHTML =
      metaChip('clock', fmt(song.duration)) +
      (song.has_stems ? metaChip('wave', '伴奏已分离', 'success') : metaChip('music', '原唱音轨')) +
      (song.has_lyrics ? metaChip('lyrics', '歌词已就绪') : '') +
      (song.has_video ? metaChip('video', 'MV 已添加') : '');
  } else {
    hero.style.removeProperty('--c1');
    hero.style.removeProperty('--c2');
    $('heroEyebrow').textContent = '你的本地录音棚';
    $('heroTitle').textContent = '把喜欢的歌，唱成自己的版本';
    $('heroSub').textContent = '导入音频或 MV，自动分离伴奏、同步歌词，录下属于你的演唱。';
    $('heroQuote').hidden = true;
    $('heroActionText').textContent = '导入第一首歌';
    $('heroSecondary').hidden = true;
    heroArt.innerHTML = `<div class="hero-empty-art"><div class="hero-empty-icon">${iconSpan('mic')}</div></div>`;
    $('heroMeta').innerHTML =
      metaChip('shield', '本地处理，不上传') +
      metaChip('wave', '自动分离伴奏') +
      metaChip('lyrics', '在线歌词');
  }

  const takeEntries = allTakes();
  $('statSongs').textContent = String(songs.size);
  $('statStems').textContent = String([...songs.values()].filter(item => item.has_stems).length);
  $('statTakes').textContent = String(takeEntries.length);

  const recentSongs = [...songs.values()].sort((a, b) => (b.added || 0) - (a.added || 0)).slice(0, 4);
  $('homeSongList').innerHTML = recentSongs.map(homeSongLineHTML).join('') +
    '<button class="import-tile" type="button" data-action="import">' +
      `<span class="import-tile-icon">${iconSpan('plus')}</span>` +
      '<span class="import-tile-copy"><strong>导入更多歌曲 / MV</strong><small>音频 / MP4 / MOV</small></span>' +
    '</button>';

  if (takeEntries.length) {
    $('homeTakeList').innerHTML = takeEntries.slice(0, 3).map(takeMiniHTML).join('');
  } else {
    $('homeTakeList').innerHTML =
      `<div class="empty-mini"><span class="empty-icon">${iconSpan('mic')}</span><strong>还没有作品</strong><p>去演唱间开麦，第一首属于你的歌会出现在这里。</p>` +
      `<button class="btn btn-sm" type="button" data-go="stage">去演唱间</button></div>`;
  }
}
function homeSongLineHTML(song) {
  return `<div class="song-line" data-id="${esc(song.id)}" role="button" tabindex="0" aria-label="演唱 ${esc(song.title)}">` +
    coverHTML(song, 'song-line-cover') +
    `<span class="song-line-info"><span class="song-line-title">${esc(song.title)}</span><span class="song-line-artist">${esc(artistName(song))}</span></span>` +
    `<span class="song-line-actions">` +
      `<button class="icon-btn" type="button" data-action="play" title="立即播放" aria-label="立即播放">${iconSpan('play')}</button>` +
      `<button class="icon-btn" type="button" data-action="enqueue" title="加入点歌队列" aria-label="加入点歌队列">${iconSpan('plus')}</button>` +
    `</span></div>`;
}
function takeMiniHTML(entry) {
  return `<div class="take-mini" data-take="${esc(entry.id)}" data-song="${esc(entry.song.id)}" role="button" tabindex="0" aria-label="打开 ${esc(entry.song.title)} 的录音">` +
    coverHTML(entry.song, 'take-mini-cover') +
    `<span class="take-mini-info"><span class="take-mini-title">${esc(entry.song.title)}</span><span class="take-mini-meta">${esc(dateLabel(entry.created))} · ${fmt(entry.duration)}</span></span>` +
    `<span class="take-mini-actions"><button class="icon-btn" type="button" data-action="mix" title="打开作品台" aria-label="打开作品台">${iconSpan('sliders')}</button></span>` +
    `</div>`;
}

/* ==========================================================================
   6. 渲染：点歌台
   ========================================================================== */
function filteredSongs() {
  const query = searchQuery.trim().toLocaleLowerCase();
  let entries = [...songs.values()];
  if (query) entries = entries.filter(song => (song.title + ' ' + song.artist).toLocaleLowerCase().includes(query));
  if (libraryFilter === 'stems') entries = entries.filter(song => song.has_stems);
  else if (libraryFilter === 'lyrics') entries = entries.filter(song => song.has_lyrics);
  else if (libraryFilter === 'video') entries = entries.filter(song => song.has_video);
  entries.sort((a, b) => {
    if (sortMode === 'title') return (a.title || '').localeCompare(b.title || '', 'zh-CN');
    if (sortMode === 'artist') return (a.artist || '').localeCompare(b.artist || '', 'zh-CN');
    return (b.added || 0) - (a.added || 0);
  });
  return entries;
}
function updateBatchBar(entries = filteredSongs()) {
  for (const id of [...selectedSongs]) if (!songs.has(id)) selectedSongs.delete(id);
  const visibleIds = entries.map(song => song.id);
  const allVisible = visibleIds.length > 0 && visibleIds.every(id => selectedSongs.has(id));
  const anyVisible = visibleIds.some(id => selectedSongs.has(id));
  $('selectAllSongs').checked = allVisible;
  $('selectAllSongs').indeterminate = !allVisible && anyVisible;
  const show = viewMode === 'list' && selectedSongs.size > 0;
  $('batchBar').hidden = !show;
  $('batchCount').textContent = `已选 ${selectedSongs.size} 首`;
  updateBatchProgress();
}
function updateBatchProgress() {
  const el = $('batchProgress');
  if (!el) return;
  const ids = [...selectedSongs].filter(id => jobs.has(id));
  if (!ids.length) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  const running = ids.filter(id => !String(jobs.get(id)?.msg || '').startsWith('排队'));
  const queued = ids.length - running.length;
  const pcts = running.map(id => jobs.get(id)?.pct || 0);
  const avg = pcts.length
    ? Math.round(pcts.reduce((sum, value) => sum + value, 0) / pcts.length)
    : 0;
  el.hidden = false;
  const parts = [];
  if (running.length) parts.push(`分离中 ${running.length} 首 · ${avg}%`);
  if (queued) parts.push(`排队 ${queued} 首`);
  el.textContent = parts.join(' · ');
}
function renderLibrary() {
  const entries = filteredSongs();
  const stems = [...songs.values()].filter(song => song.has_stems).length;
  $('librarySub').textContent = songs.size
    ? `共 ${songs.size} 首歌曲 · ${stems} 首伴奏已就绪`
    : '导入本地音乐，建立你的专属曲库';
  $('countAll').textContent = String(songs.size);
  $$('#libraryFilters [data-filter]').forEach(chip => {
    chip.classList.toggle('active', chip.dataset.filter === libraryFilter);
  });
  $('sort').value = sortMode;
  $('viewGrid').classList.toggle('active', viewMode === 'grid');
  $('viewList').classList.toggle('active', viewMode === 'list');

  const empty = entries.length === 0;
  $('libraryEmpty').hidden = !empty;
  $('libraryEmptyTitle').textContent = songs.size ? '没有匹配的歌曲' : '曲库还是空的';
  $('libraryEmptyText').textContent = songs.size
    ? '换个关键词，或选择其他筛选条件再试试。'
    : '把音乐或 MV 拖进窗口，或点击右上角「导入歌曲 / MV」。';
  $('libraryEmptyAction').hidden = false;
  if (songs.size) {
    $('libraryEmptyAction').innerHTML = iconSpan('refresh') + '清除筛选';
  } else {
    $('libraryEmptyAction').innerHTML = iconSpan('upload') + '导入歌曲 / MV';
  }
  $('songGrid').hidden = empty || viewMode !== 'grid';
  $('songTable').hidden = empty || viewMode !== 'list';
  paintLibrary(entries);
  updateBatchBar(entries);
}

/* 点歌台分块渲染：曲库上千首时只先画一屏多的卡片，滚到底再续，
   搜索/筛选时也不会因为一次插入几千个节点卡住主线程。 */
const LIB_CHUNK = 72;
let libEntries = [];
let libShown = 0;
let searchTimer = 0;
const IMPORT_CARD = `<button class="song-card import-card" type="button" data-action="import">` +
  `<span class="empty-icon">${iconSpan('plus')}</span><strong>导入更多歌曲 / MV</strong><small>音频 / MP4 / MOV</small></button>`;

function paintLibrary(entries) {
  libEntries = entries;
  libShown = 0;
  $('songGrid').innerHTML = '';
  $('songList').innerHTML = '';
  if (entries.length) appendLibraryChunk();
}
function appendLibraryChunk() {
  if (libShown >= libEntries.length) return;
  const chunk = libEntries.slice(libShown, libShown + LIB_CHUNK);
  if (viewMode === 'list') {
    $('songList').insertAdjacentHTML('beforeend', chunk.map(songRowHTML).join(''));
  } else {
    $('songGrid').insertAdjacentHTML('beforeend', chunk.map(songCardHTML).join(''));
  }
  libShown = Math.min(libEntries.length, libShown + LIB_CHUNK);
  if (libShown >= libEntries.length && viewMode !== 'list' && libEntries.length < 8) {
    $('songGrid').insertAdjacentHTML('beforeend', IMPORT_CARD);
  }
}
function bindLibraryScroll() {
  const viewport = $('viewport');
  let queued = false;
  viewport.addEventListener('scroll', () => {
    if (queued || page !== 'library' || libShown >= libEntries.length) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 700) appendLibraryChunk();
    });
  }, { passive: true });
}
function songCardHTML(song) {
  const isCurrent = current?.id === song.id;
  const jobRunning = jobs.has(song.id);
  const canSeparate = !song.has_stems && !jobRunning;
  return `<article class="song-card${isCurrent ? ' is-current' : ''}" data-id="${esc(song.id)}" tabindex="0" role="button" aria-label="演唱 ${esc(song.title)}">` +
    `<div class="song-card-cover">${coverHTML(song)}` +
      `<span class="cover-duration">${fmt(song.duration)}</span>` +
      '<div class="cover-overlay">' +
        `<button class="cover-play" type="button" data-action="play" title="立即播放" aria-label="立即播放">${iconSpan('play')}</button>` +
        `<button class="cover-sing" type="button" data-action="stage" title="进入演唱间">${iconSpan('mic')}演唱</button>` +
      '</div>' +
    '</div>' +
    `<div class="song-card-body"><div class="song-card-title">${esc(song.title)}</div><div class="song-card-artist">${esc(artistName(song))}</div>` +
      `<div class="song-card-tags">${resourcePills(song)}</div>` +
      '<div class="song-card-foot">' +
        `<button class="text-btn" type="button" data-action="enqueue">${iconSpan('plus')}加入队列</button>` +
        `<button class="text-btn" type="button" data-action="separate"${jobRunning ? ' disabled' : ''}>${iconSpan('sparkles')}${song.has_stems ? '重新分离' : '分离伴奏'}</button>` +
        '<details class="menu"><summary aria-label="更多操作" title="更多操作">' + iconSpan('more') + '</summary><div class="menu-panel">' +
          (canSeparate ? `<button class="menu-item" type="button" data-action="separate">${iconSpan('sparkles')}分离伴奏</button>` : '') +
          `<button class="menu-item" type="button" data-action="edit">${iconSpan('edit')}编辑曲目信息</button>` +
          `<button class="menu-item" type="button" data-action="folder">${iconSpan('folder')}打开文件夹</button>` +
          `<button class="menu-item danger" type="button" data-action="delete">${iconSpan('trash')}移出曲库</button>` +
        '</div></details>' +
      '</div>' +
    '</div>' +
  '</article>';
}
function songRowHTML(song) {
  const isCurrent = current?.id === song.id;
  const jobRunning = jobs.has(song.id);
  const canSeparate = !song.has_stems && !jobRunning;
  const selected = selectedSongs.has(song.id);
  return `<div class="table-row${isCurrent ? ' is-current' : ''}${selected ? ' is-selected' : ''}" data-id="${esc(song.id)}" tabindex="0" role="button" aria-label="演唱 ${esc(song.title)}">` +
    `<label class="table-check" title="选择这首歌"><input type="checkbox" data-select-song="${esc(song.id)}"${selected ? ' checked' : ''} aria-label="选择 ${esc(song.title)}"></label>` +
    '<button class="table-track" type="button" data-action="stage" title="进入演唱间">' +
      coverHTML(song, 'table-cover') +
      `<span class="table-names"><span class="table-title">${esc(song.title)}</span><span class="table-artist">${esc(artistName(song))}</span></span>` +
    '</button>' +
    `<div class="table-resources">${resourcePills(song)}</div>` +
    `<span class="table-time">${fmt(song.duration)}</span>` +
    `<span class="table-added">${shortDate(song.added)}</span>` +
    '<div class="table-actions">' +
      `<button class="icon-btn" type="button" data-action="separate" title="${song.has_stems ? '重新分离伴奏' : '一键分离伴奏'}" aria-label="分离伴奏"${jobRunning ? ' disabled' : ''}>${iconSpan('sparkles')}</button>` +
      `<button class="icon-btn play-inline" type="button" data-action="play" title="立即播放" aria-label="立即播放">${iconSpan('play')}</button>` +
      `<button class="icon-btn" type="button" data-action="enqueue" title="加入点歌队列" aria-label="加入点歌队列">${iconSpan('plus')}</button>` +
      '<details class="menu"><summary aria-label="更多操作" title="更多操作">' + iconSpan('more') + '</summary><div class="menu-panel">' +
        (canSeparate ? `<button class="menu-item" type="button" data-action="separate">${iconSpan('sparkles')}分离伴奏</button>` : '') +
        `<button class="menu-item" type="button" data-action="edit">${iconSpan('edit')}编辑曲目信息</button>` +
        `<button class="menu-item" type="button" data-action="folder">${iconSpan('folder')}打开文件夹</button>` +
        `<button class="menu-item danger" type="button" data-action="delete">${iconSpan('trash')}移出曲库</button>` +
      '</div></details>' +
    '</div>' +
  '</div>';
}

/* ==========================================================================
   7. 渲染：演唱间
   ========================================================================== */
function renderStage() {
  const view = $('view-stage');
  const empty = !current;
  view.classList.toggle('is-empty', empty);
  $('stageEmpty').hidden = !empty;
  $('stageContent').hidden = empty;
  if (empty) {
    $('stageBackdrop').style.removeProperty('--c1');
    $('stageBackdrop').style.removeProperty('--c2');
    $('stageBackdropImg').hidden = true;
    $('stageBackdropImg').removeAttribute('src');
    video.pause();
    return;
  }
  $('stageTitle').textContent = current.title;
  $('stageArtist').textContent = artistName(current);
  $('stagePills').innerHTML = resourcePills(current) + `<span class="pill neutral">${fmt(current.duration)}</span>`;
  const poster = current.has_video ? `${songPath(current.id)}/poster?v=${current.video_revision || 0}` : '';
  if (poster) $('stageVisual').style.setProperty('--stage-mv-poster', `url("${poster}")`);
  else $('stageVisual').style.removeProperty('--stage-mv-poster');
  const backdropImage = $('stageBackdropImg');
  if (poster) {
    if (backdropImage.getAttribute('src') !== poster) backdropImage.src = poster;
    backdropImage.hidden = false;
  } else {
    backdropImage.hidden = true;
    backdropImage.removeAttribute('src');
  }
  $('stageArtCover').innerHTML = coverHTML(current);
  $('stageArtTitle').textContent = current.title;
  $('stageArtMeta').textContent = `${artistName(current)} · ${current.has_stems ? '伴奏' : '原唱'} · ${fmt(current.duration)}`;
  $('lyricsEmpty').hidden = lyrics.length > 0;
  $('lyricLines').hidden = lyrics.length === 0;
  setupVideo();
  renderControls();
}
function renderControls() {
  const busy = recording.active();
  const locked = busy || changing;
  const stems = current?.has_stems ? ['accompaniment', 'original', 'vocals'] : ['original'];
  const stemSeg = $('stemSeg');
  if (stemSeg) {
    stemSeg.innerHTML = stems.map(name =>
      `<button type="button" data-stem="${name}" class="${name === stem ? 'active' : ''}"${locked || !current ? ' disabled' : ''}>${STEM_NAMES[name]}</button>`
    ).join('');
  }
  const playerStem = $('playerStem');
  if (playerStem) {
    playerStem.innerHTML = stems.map(name => `<option value="${name}">${STEM_NAMES[name]}</option>`).join('');
    playerStem.value = stem;
    playerStem.disabled = locked || !current;
  }
  const keyText = changing ? '处理中' : keyLabel(pitch);
  $('keyValue').textContent = keyText;
  $('plKeyValue').textContent = changing ? '处理中' : keyLabel(pitch, true);
  $('lyricOffset').textContent = `${current?.lyrics_offset || 0} ms`;
  $('lyricsSync').hidden = !current?.has_lyrics;
  $('lyricSyncValue').textContent = lyricOffsetLabel(current?.lyrics_offset || 0);
  $('keyDown').disabled = locked || !current || pitch <= -6;
  $('keyUp').disabled = locked || !current || pitch >= 6;
  $('plKeyDown').disabled = locked || !current || pitch <= -6;
  $('plKeyUp').disabled = locked || !current || pitch >= 6;

  const mixReady = guideMixReady() && !changing;
  $('instMix').disabled = !mixReady;
  $('vocalMix').disabled = !mixReady;
  $('instMix').value = instLevel;
  $('vocalMix').value = vocalLevel;
  $('instMixValue').textContent = `${instLevel}%`;
  $('vocalMixValue').textContent = `${vocalLevel}%`;
  const mixTitle = !current?.has_stems
    ? '分离伴奏后可调节两条轨道'
    : stem !== 'accompaniment'
      ? '切到伴奏音轨后可调节'
      : '伴奏与人声各自独立调节，互不影响';
  $('instMix').title = mixTitle;
  $('vocalMix').title = mixTitle;
  paintRange($('instMix'));
  paintRange($('vocalMix'));

  const record = $('record');
  if (record) {
    record.innerHTML = `<span class="record-dot"></span><span>${busy ? '结束录音' : '开始录音'}</span>`;
    record.classList.toggle('is-on', busy);
    record.disabled = !current || changing;
  }
  const barRecord = $('barRecord');
  if (barRecord) {
    barRecord.classList.toggle('is-on', busy);
    barRecord.disabled = !current || changing;
    barRecord.title = busy ? '结束录音' : '开始录音';
    barRecord.setAttribute('aria-label', barRecord.title);
  }
  const micOn = recording.micOn();
  const barMic = $('barMic');
  if (barMic) {
    barMic.innerHTML = icon(micOn ? 'mic' : 'micOff');
    barMic.classList.toggle('is-on', micOn);
    barMic.title = micOn ? '关闭麦克风' : '启用麦克风';
    barMic.setAttribute('aria-label', barMic.title);
  }
  const micButton = $('mic');
  if (micButton) {
    micButton.textContent = micOn ? '停用麦克风' : '启用麦克风';
    micButton.classList.toggle('is-on', micOn);
  }
  const badge = $('micStateBadge');
  if (badge) {
    badge.textContent = micOn ? '已连接' : '未连接';
    badge.classList.toggle('on', micOn);
  }
  const job = current ? jobs.get(current.id) : null;
  const noStems = Boolean(current) && !current.has_stems;
  $('separateInline').hidden = !noStems;
  $('separateInline').disabled = !noStems || Boolean(job) || busy || changing;
  $('separateInlineLabel').textContent = job ? '分离中…' : '一键分离伴奏';
  $('separate').disabled = busy || changing || !current || Boolean(job);
  $('separate').textContent = job ? '分离中…' : current?.has_stems ? '重新分离' : '分离伴奏';
  $('separationStatus').textContent = job
    ? (job.pct ? `${job.msg} · ${Math.round(job.pct)}%` : '正在分离…')
    : '';
  $('uploadVideo').textContent = current?.has_video ? '更换 MV' : '添加 MV';
  $('uploadVideo').disabled = busy || !current;
  $('openSongFolder').disabled = !current;
  $('lyricsEdit').disabled = !current;
  $('lyricsAdd').disabled = !current;
  renderAB();
}
function renderAB() {
  $('abStatus').textContent = ab.a === null
    ? '在播放进度上选取 A、B 两个时间点'
    : ab.b === null
      ? `A ${fmt(ab.a)} · 等待 B 点`
      : `A ${fmt(ab.a)} — B ${fmt(ab.b)}`;
  $('loop').disabled = ab.b === null || recording.active();
  $('setA').disabled = recording.active() || changing;
  $('setB').disabled = recording.active() || changing;
  $('clearAB').disabled = recording.active() || changing;
  $('loop').checked = ab.on;
  const latestTake = current?.takes?.[0];
  const rangeReady = ab.a !== null && ab.b !== null && ab.b > ab.a;
  const insideTake = Boolean(latestTake) && rangeReady
    && ab.a >= Number(latestTake.offset || 0) - .02
    && ab.b <= Number(latestTake.offset || 0) + Number(latestTake.duration || 0) + .02;
  $('punchRecord').disabled = !insideTake || recording.active() || changing;
  $('punchHint').textContent = !current
    ? '先完整录一遍，再用片段重录。'
    : !latestTake
      ? '这首歌还没有完整作品；先完整录一遍，再重录某个片段。'
      : !rangeReady
        ? '先设 A、B 点，再重录这一小段。'
        : !insideTake
          ? 'A/B 超出最近一条作品的范围，请重新选点。'
          : `将重录 ${fmt(ab.a)}–${fmt(ab.b)} 并合并到最近一条作品，原作品保留。`;
  drawWaveform();
}

/* ==========================================================================
   8. 渲染：我的作品 / 设置 / 队列 / 播放器
   ========================================================================== */
function renderTakes() {
  const entries = allTakes();
  $('takesSub').textContent = entries.length
    ? `共 ${entries.length} 条录音 · 最近一次 ${dateLabel(entries[0].created)}`
    : '每一次演唱，都值得被留下来';
  const songsWithTakes = [...songs.values()].filter(song => (song.takes || []).length);
  if (takeFilter !== 'all' && !songsWithTakes.some(song => song.id === takeFilter)) takeFilter = 'all';
  $('takeFilters').innerHTML =
    `<button class="chip ${takeFilter === 'all' ? 'active' : ''}" type="button" data-take-filter="all">全部 <span class="chip-count">${entries.length}</span></button>` +
    songsWithTakes.map(song =>
      `<button class="chip ${takeFilter === song.id ? 'active' : ''}" type="button" data-take-filter="${esc(song.id)}">${esc(song.title)} <span class="chip-count">${song.takes.length}</span></button>`
    ).join('');
  const filtered = takeFilter === 'all' ? entries : entries.filter(entry => entry.song.id === takeFilter);
  $('takeCount').textContent = `${filtered.length} 条作品`;
  const empty = filtered.length === 0;
  $('takeEmpty').hidden = !empty;
  const newTakeCard = `<button class="take-card take-new" type="button" data-go="stage">` +
    `<span class="empty-icon">${iconSpan('mic')}</span><strong>再唱一首</strong><small>打开演唱间，录一条新的作品</small></button>`;
  $('takeGrid').innerHTML = filtered.map(takeCardHTML).join('') + (filtered.length > 0 && filtered.length < 6 ? newTakeCard : '');
  if (empty) {
    const title = $('takeEmpty').querySelector('h3');
    const copy = $('takeEmpty').querySelector('p');
    if (entries.length) {
      title.textContent = '这个筛选下还没有作品';
      copy.textContent = '换一个曲目筛选，或去演唱间录一首新的。';
    } else {
      title.textContent = '还没有作品';
      copy.textContent = '去演唱间开麦，第一首属于你的歌就会出现在这里。';
    }
  }
}
function takeCardHTML(entry) {
  return `<article class="take-card" data-take="${esc(entry.id)}" data-song="${esc(entry.song.id)}" tabindex="0" role="button" aria-label="打开 ${esc(entry.song.title)} 的作品台">` +
    `<div class="take-cover">${coverHTML(entry.song)}` +
      `<span class="take-duration">${fmt(entry.duration)}</span>` +
      `<button class="take-play" type="button" data-action="mix" title="打开作品台（双轨对比）" aria-label="打开作品台">${iconSpan('play')}</button>` +
    '</div>' +
    `<div class="take-body"><div class="take-title">${esc(entry.song.title)}</div><div class="take-sub">${esc(entry.title || '未命名作品')}</div>` +
      `<div class="take-meta"><span>${esc(shortDate(entry.created))}</span><span>${keyLabel(entry.key)}</span><span>${fmt(entry.duration)}</span></div>` +
    '</div>' +
    '<div class="take-actions">' +
      `<button class="btn" type="button" data-action="mix">${iconSpan('sliders')}作品台</button>` +
      '<details class="menu"><summary aria-label="更多操作" title="更多操作">' + iconSpan('more') + '</summary><div class="menu-panel">' +
        `<button class="menu-item" type="button" data-action="raw">${iconSpan('download')}导出人声</button>` +
        `<button class="menu-item" type="button" data-action="folder">${iconSpan('folder')}打开文件夹</button>` +
        `<button class="menu-item danger" type="button" data-action="delete">${iconSpan('trash')}删除录音</button>` +
      '</div></details>' +
    '</div>' +
  '</article>';
}
function applySettingsTab(tab) {
  const valid = ['appearance', 'playback', 'files', 'shortcuts'].includes(tab) ? tab : 'appearance';
  settingsTab = valid;
  store.set('vt-settings-tab', valid);
  $$('[data-settings-tab]').forEach(button => {
    const active = button.dataset.settingsTab === valid;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
  });
  $$('[data-settings-panel]').forEach(panel => {
    panel.hidden = panel.dataset.settingsPanel !== valid;
  });
}
function paintFolderSetting(inputId, hintId, value, fallback) {
  const input = $(inputId);
  const hint = $(hintId);
  input.value = value || '';
  const isAudio = inputId === 'audioDir';
  const defaultDir = serverInfo.defaults?.[isAudio ? 'audio_dir' : 'lyrics_dir'] || fallback;
  const exists = serverInfo.folder_state?.[isAudio ? 'audio' : 'lyrics'];
  input.placeholder = defaultDir ? `默认：${defaultDir}` : '未设置';
  if (value && exists === false) {
    hint.textContent = `默认文件夹：${defaultDir || '未设置'}（当前文件夹不存在，请重新选择）`;
    hint.classList.add('is-warn');
    return;
  }
  hint.classList.remove('is-warn');
  const source = serverInfo.defaults?.source === 'env'
    ? '（来自 local.cmd / 环境变量 VOTAKE_MUSIC_DIR）'
    : '（系统默认的音乐位置）';
  hint.textContent = value
    ? `默认文件夹：${defaultDir || '未设置'}`
    : `当前使用默认文件夹：${defaultDir || '未设置'}${source}`;
}
function renderSettings() {
  syncThemeOptions();
  applySettingsTab(settingsTab);
  $$('[data-lyric-size-option]').forEach(option => {
    const active = option.dataset.lyricSizeOption === document.documentElement.dataset.lyricSize;
    option.classList.toggle('active', active);
    option.setAttribute('aria-checked', String(active));
  });
  $$('#modeSeg [data-mode]').forEach(option => {
    const active = option.dataset.mode === playMode;
    option.classList.toggle('active', active);
    option.setAttribute('aria-checked', String(active));
  });
  $('settingsVolume').value = prefs.volume;
  $('settingsVolumeValue').textContent = prefs.volume + '%';
  paintRange($('settingsVolume'));
  $('autoNext').checked = Boolean(prefs.auto_next);
  const latency = clamp(Number(prefs.latency_ms) || 0, 0, 500);
  $('latency').value = latency;
  $('latencyValue').textContent = `${latency} ms`;
  paintRange($('latency'));
  paintFolderSetting('audioDir', 'audioDirHint', prefs.audio_dir, '系统音乐文件夹');
  paintFolderSetting('lyricsDir', 'lyricsDirHint', prefs.lyrics_dir, '音乐文件夹/歌词');
  renderServerStatus();
  void renderCacheStatus();
  void refreshProvision();
}

/* 缓存面板：只在打开设置页时统计一次，清理后立刻刷新 */
async function renderCacheStatus() {
  const target = $('cacheStatus');
  if (!target || !connected) return;
  try {
    const stats = await api('/api/cache');
    const files = Number(stats.files) || 0;
    const bytes = Number(stats.bytes) || 0;
    target.textContent = files ? `${humanSize(bytes)} · ${files} 个文件` : '空';
  } catch (error) {
    target.textContent = '统计失败';
  }
}

function humanSize(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`;
  if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  return `${(value / 1024 ** 3).toFixed(2)} GB`;
}
function renderQueue() {
  const count = prefs.queue.length;
  $('queueCount').textContent = `${count} 首待播`;
  $('clearQueue').hidden = !count;
  $('queueToggle').dataset.count = String(count);
  $('queueToggle').setAttribute('aria-expanded', String($('queueDrawer').classList.contains('open')));
  if (current) {
    $('queueCurrent').innerHTML =
      `<div class="queue-current-card" data-go="stage" role="button" tabindex="0">` +
        coverHTML(current, 'queue-current-cover') +
        `<span class="queue-current-info"><strong>${esc(current.title)}</strong><small>${esc(artistName(current))} · ${fmt(current.duration)}</small></span>` +
        `<span class="queue-status">${audio.paused ? '已选中' : '播放中'}</span>` +
      '</div>';
  } else {
    $('queueCurrent').innerHTML = `<div class="queue-empty">${iconSpan('music')}<p>还没有选中的曲目</p></div>`;
  }
  $('queueList').innerHTML = prefs.queue.length
    ? prefs.queue.map((id, index) => {
      const song = songs.get(id);
      if (!song) return '';
      return `<div class="queue-item" data-id="${esc(id)}">` +
        `<span class="queue-index">${index + 1}</span>` +
        coverHTML(song, 'queue-item-cover') +
        `<span class="queue-item-info"><strong>${esc(song.title)}</strong><small>${esc(artistName(song))} · ${fmt(song.duration)}</small></span>` +
        '<span class="queue-item-actions">' +
          `<button class="icon-btn" type="button" data-action="up" title="上移" aria-label="上移"${index === 0 ? ' disabled' : ''}>${iconSpan('arrowUp')}</button>` +
          `<button class="icon-btn" type="button" data-action="remove" title="移出队列" aria-label="移出队列">${iconSpan('close')}</button>` +
        '</span></div>';
    }).join('')
    : `<div class="queue-empty">${iconSpan('queue')}<p>在点歌台点「加入队列」，排好今晚的曲目。</p></div>`;
}
function renderPlayer() {
  const playing = Boolean(current) && !audio.paused;
  $('playerTitle').textContent = current?.title || '未选择曲目';
  $('playerArtist').textContent = current ? artistName(current) : '—';
  $('playerCover').innerHTML = current
    ? coverHTML(current) + playingBarsHTML()
    : `<span class="np-empty">${iconSpan('music')}</span>`;
  const playButton = $('play');
  playButton.innerHTML = icon(playing ? 'pause' : 'play');
  playButton.setAttribute('aria-label', playing ? '暂停' : '播放');
  playButton.disabled = !current || recording.active() || changing;
  $('previous').disabled = !current || recording.active() || changing;
  $('next').disabled = !prefs.queue.length || recording.active();
  $('seek').disabled = !current || recording.active() || changing;
  $('app').classList.toggle('is-playing', playing);
  $('queueToggle').dataset.count = String(prefs.queue.length);
  renderMute();
  renderBarLyric();
  updatePosition();
}
function renderMute() {
  const muted = audio.muted || masterVolume === 0;
  $('mute').innerHTML = icon(muted ? 'volumeX' : 'volume');
  $('mute').setAttribute('aria-label', muted ? '取消静音' : '静音');
}

/* ==========================================================================
   9. 播放 / 进度 / 波形
   ========================================================================== */
function audioUrl(song, track, key) {
  return songPath(song.id) + '/audio?stem=' + encodeURIComponent(track) + '&key=' + key +
    '&v=' + (track === 'original' ? 0 : song.stem_revision || 0);
}
function playAudio() {
  pauseCompare();
  pauseMixPreview();
  mixAudio.pause();
  audio.play().catch(error => {
    if (error.name !== 'AbortError') toast('播放失败：' + error.message, 'error');
  });
}
function assignSource(url, position, autoplay) {
  seekPending = position;
  audio.src = url;
  if (autoplay) playAudio();
  updatePosition();
}
function guideMixReady() {
  return Boolean(current?.has_stems) && stem === 'accompaniment';
}
function vocalMixActive() {
  return guideMixReady() && vocalLevel > 0;
}
function applyMixVolumes() {
  const master = masterVolume / 100;
  if (guideMixReady()) {
    audio.volume = master * (instLevel / 100);
    guideAudio.volume = master * (vocalLevel / 100);
  } else {
    audio.volume = master;
    guideAudio.volume = 0;
  }
  guideAudio.muted = audio.muted;
  renderMute();
}
function clearGuide() {
  const hadSource = Boolean(guideSource);
  guideSource = '';
  guideAudio.pause();
  if (hadSource) {
    guideAudio.removeAttribute('src');
    guideAudio.load();
  }
  guideAudio.volume = 0;
}
function syncGuideTime() {
  if (!guideSource) return;
  try {
    if (Math.abs(guideAudio.currentTime - audio.currentTime) > .05) guideAudio.currentTime = audio.currentTime;
  } catch (error) { /* 音轨还没准备好 */ }
}
function syncGuideSource(force = false) {
  if (!vocalMixActive()) {
    guideAudio.pause();
    if (guideSource) {
      guideSource = '';
      guideAudio.removeAttribute('src');
      guideAudio.load();
    }
    applyMixVolumes();
    return;
  }
  const url = audioUrl(current, 'vocals', pitch);
  if (force || guideSource !== url) {
    guideSource = url;
    guideAudio.src = url;
    syncGuideTime();
  }
  guideAudio.volume = (masterVolume / 100) * (vocalLevel / 100);
  guideAudio.muted = audio.muted;
  applyMixVolumes();
  if (!audio.paused) {
    syncGuideTime();
    guideAudio.play().catch(() => {});
  }
}
function selectSong(id, autoplay = false, remember = true, options = {}) {
  const song = songs.get(id);
  if (!song) return false;
  if (recording.active()) { toast('请先结束当前录音', 'error'); return false; }
  if (current?.id === id) {
    if (autoplay && changing) { toast('音轨正在准备中'); return false; }
    if (autoplay) playAudio();
    return true;
  }
  if (current && remember) history.push(current.id);
  if (current) closeMixDrawer();
  ++sourceVersion;
  changing = false;
  mixAudio.pause();
  audio.pause();
  clearGuide();
  current = song;
  stem = song.has_stems ? 'accompaniment' : 'original';
  pitch = 0;
  ab = { a: null, b: null, on: false };
  stageMode = song.has_video ? 'mv' : 'lyrics';
  peaks = [];
  lyrics = [];
  lyricBase = 0;
  lineIndex = -1;
  audioErrorFor = null;
  videoErrorFor = null;
  applyMixVolumes();
  assignSource(audioUrl(song, stem, 0), 0, autoplay);
  if (options.persistCurrent !== false) persist({ current: id });
  renderAll();
  renderLyrics();
  void loadLyrics();
  void loadPeaks();
  if (song.has_stems) void prewarmNeighbours('accompaniment', 0);
  setupVideo();
  return true;
}
function playQueued(id) {
  if (!selectSong(id, true)) return;
  persist({ queue: prefs.queue.filter(item => item !== id) });
  renderQueue();
  renderPlayer();
}
function seek(seconds) {
  if (!current || recording.active() || changing) return;
  const duration = Number($('seek').max) || current.duration || 0;
  const position = clamp(seconds, 0, duration);
  if (audio.readyState) audio.currentTime = position;
  else seekPending = position;
  if (guideSource) {
    try { guideAudio.currentTime = position; } catch (error) { /* 等待元数据 */ }
  }
  updatePosition();
  syncVideo(true);
}
function togglePlay() {
  if ($('play').disabled) return;
  if (audio.paused) playAudio();
  else audio.pause();
}
function updatePosition() {
  const duration = current ? (Number.isFinite(audio.duration) ? audio.duration : current.duration || 0) : 0;
  const position = current ? (seekPending ?? audio.currentTime) : 0;
  const seekInput = $('seek');
  seekInput.max = duration;
  if (document.activeElement !== seekInput) seekInput.value = position;
  seekInput.style.setProperty('--progress', (duration ? (position / duration) * 100 : 0) + '%');
  $('elapsed').textContent = fmt(position);
  $('duration').textContent = fmt(duration);
  drawWaveform();
  syncLyrics();
}
function loadPeaks() {
  if (!current) { peaks = []; vocalPeaks = []; drawWaveform(); return; }
  const token = ++peaksToken;
  const song = current;
  const track = stem;
  const base = songPath(song.id) + '/peaks?stem=';
  const jobs = [api(base + encodeURIComponent(track))];
  // 分离过的歌同时取人声波形：底部进度条显示“伴奏垫底 + 人声在前”，起伏更明显
  jobs.push(song.has_stems ? api(base + 'vocals').catch(() => null) : Promise.resolve(null));
  Promise.all(jobs)
    .then(([main, vocal]) => {
      if (token !== peaksToken || current?.id !== song.id || stem !== track) return;
      peaks = Array.isArray(main?.peaks) ? main.peaks : [];
      vocalPeaks = Array.isArray(vocal?.peaks) ? vocal.peaks : [];
      drawWaveform();
    })
    .catch(() => {
      if (token !== peaksToken || current?.id !== song.id || stem !== track) return;
      peaks = [];
      vocalPeaks = [];
      drawWaveform();
    });
}
function drawWaveform() {
  const canvas = $('waveform');
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const scale = devicePixelRatio || 1;
  const pixelWidth = Math.round(width * scale);
  const pixelHeight = Math.round(height * scale);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  const context = canvas.getContext('2d');
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.clearRect(0, 0, width, height);
  const styles = getComputedStyle(document.documentElement);
  const playedColor = styles.getPropertyValue('--primary').trim() || '#ff4d6d';
  const restColor = styles.getPropertyValue('--line-strong').trim() || 'rgba(255,255,255,.13)';
  const abColor = styles.getPropertyValue('--primary-soft').trim() || 'rgba(255,77,109,.14)';
  const duration = Number($('seek').max) || 1;
  const progress = clamp(Number($('seek').value) / duration, 0, 1);
  if (!current) return;
  if (ab.b !== null) {
    context.fillStyle = abColor;
    context.fillRect((ab.a / duration) * width, 0, ((ab.b - ab.a) / duration) * width, height);
  }
  if (!peaks.length) {
    const lineY = Math.round(height / 2);
    context.fillStyle = restColor;
    context.fillRect(0, lineY, width, 1);
    context.fillStyle = playedColor;
    context.fillRect(0, lineY, width * progress, 1);
    return;
  }
  const sample = (list, index, count) => list[Math.floor(index * list.length / count)] || 0;
  const barX = (index, count) => index * width / count;
  if (vocalPeaks.length) {
    // 下：伴奏（低、偏暗）；上：人声（高、品牌色），已唱过的部分更亮
    const bars = Math.min(Math.floor(width / 3), Math.max(peaks.length, vocalPeaks.length));
    context.globalAlpha = 1;
    for (let index = 0; index < bars; index += 1) {
      const played = index / bars <= progress;
      const bed = sample(peaks, index, bars);
      const bedHeight = 2 + Math.sqrt(bed) * (height - 6) * 0.55;
      context.fillStyle = played ? 'rgba(255, 255, 255, .30)' : 'rgba(255, 255, 255, .15)';
      context.fillRect(barX(index, bars), (height - bedHeight) / 2, 2, bedHeight);
      const peak = sample(vocalPeaks, index, bars);
      const barHeight = 2 + Math.sqrt(peak) * (height - 6);
      context.fillStyle = played ? playedColor : 'rgba(255, 77, 109, .34)';
      context.fillRect(barX(index, bars), (height - barHeight) / 2, 2, barHeight);
    }
  } else {
    const bars = Math.min(Math.floor(width / 3), peaks.length);
    for (let index = 0; index < bars; index += 1) {
      const peak = sample(peaks, index, bars);
      const barHeight = 2 + Math.sqrt(peak) * (height - 4);
      context.fillStyle = index / bars <= progress ? playedColor : restColor;
      context.fillRect(barX(index, bars), (height - barHeight) / 2, 2, barHeight);
    }
  }
  context.globalAlpha = 1;
  context.fillStyle = playedColor;
  context.fillRect(progress * width - 1, 2, 2, height - 4);
}
/* 换音轨 / 变调：把目标 URL 直接交给浏览器，服务端按需生成；
   配合预热点缓存，相邻半音基本是秒开。不再先发 HEAD 空等。 */
let sourceTimer = 0;
let pendingSource = null;
function requestSource(track, key) {
  if (!current || recording.active()) return;
  key = clamp(Math.round(key), -6, 6);
  if (track === stem && key === pitch && !changing) return;
  pendingSource = { track, key };
  clearTimeout(sourceTimer);
  sourceTimer = setTimeout(() => {
    const next = pendingSource;
    pendingSource = null;
    if (next && current) guard(changeSource(next.track, next.key));
  }, 80);
}
/* 防抖期间连点升 / 降调时，以上一次的目标为基准，避免丢失步数 */
function activeSource() {
  return pendingSource ?? { track: stem, key: pitch };
}
function changeSource(track, key) {
  if (!current || recording.active()) return Promise.resolve();
  const version = ++sourceVersion;
  const position = seekPending ?? audio.currentTime;
  if (!changing) resumeSource = !audio.paused;
  changing = true;
  clearTimeout(sourceTimer);
  audio.pause();
  guideAudio.pause();
  stem = track;
  pitch = key;
  assignSource(audioUrl(current, track, key), position, resumeSource);
  syncGuideSource(true);
  void loadPeaks();
  renderControls();
  renderPlayer();
  void prewarmNeighbours(track, key);
  return waitForSource(version);
}
function waitForSource(version) {
  return new Promise(resolve => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      for (const name of ['loadedmetadata', 'canplay', 'error']) audio.removeEventListener(name, finish);
      if (version === sourceVersion) {
        changing = false;
        renderControls();
        renderPlayer();
      }
      resolve();
    };
    const timer = setTimeout(finish, 20000);
    for (const name of ['loadedmetadata', 'canplay', 'error']) audio.addEventListener(name, finish);
  });
}
function prewarmNeighbours(track, key) {
  if (!current) return;
  const keys = [key - 1, key + 1].filter(value => value !== 0 && Math.abs(value) <= 6);
  if (!keys.length) return;
  api(songPath(current.id) + '/prewarm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keys, stem: track }),
  }).catch(() => {});
}
function advance() {
  if (playMode === 'one') { seek(0); playAudio(); return; }
  if (!prefs.auto_next) return;
  if (!prefs.queue.length) return;
  const id = playMode === 'shuffle'
    ? prefs.queue[Math.floor(Math.random() * prefs.queue.length)]
    : prefs.queue[0];
  playQueued(id);
}
function setVolume(value, options = {}) {
  const volume = clamp(Math.round(Number(value) || 0), 0, 100);
  prefs.volume = volume;
  masterVolume = volume;
  mixAudio.volume = volume / 100;
  audio.muted = false;
  guideAudio.muted = false;
  mixAudio.muted = false;
  applyMixVolumes();
  applyCompareGains();
  applyMixPreviewGains();
  $('volume').value = volume;
  $('settingsVolume').value = volume;
  $('settingsVolumeValue').textContent = volume + '%';
  if ($('mixMaster')) {
    $('mixMaster').value = volume;
    $('mixMasterValue').textContent = volume + '%';
    paintRange($('mixMaster'));
  }
  paintRange($('volume'));
  paintRange($('settingsVolume'));
  renderMute();
  if (options.save) persist({ volume });
}
function toggleMute() {
  if (audio.muted || masterVolume === 0) {
    audio.muted = false;
    guideAudio.muted = false;
    mixAudio.muted = false;
    setVolume(prefs.volume || 80);
  } else {
    audio.muted = true;
    guideAudio.muted = true;
    mixAudio.muted = true;
    applyCompareGains();
    applyMixPreviewGains();
    renderMute();
  }
}
function paintRange(input) {
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const ratio = max > min ? (Number(input.value) - min) / (max - min) : 0;
  input.style.setProperty('--progress', (clamp(ratio, 0, 1) * 100).toFixed(1) + '%');
}

/* ==========================================================================
   10. 歌词
   ========================================================================== */
const lyricTiming = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const lyricCharTiming = /<\s*(?:(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?|(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+))\s*>/g;
function lyricClock(minutes, seconds, fraction = '') {
  const frac = fraction ? Number(`0.${fraction}`) : 0;
  return Number(minutes) * 60 + Number(seconds) + frac;
}
function parseLyricText(text) {
  const timed = [];
  const plain = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line) continue;
    const lineMatches = [...line.matchAll(lyricTiming)];
    const markers = [...line.matchAll(lyricCharTiming)];
    const segments = [];
    for (let index = 0; index < markers.length; index += 1) {
      const marker = markers[index];
      const at = marker[1] !== undefined
        ? lyricClock(marker[1], marker[2], marker[3] || '')
        : Number(marker[4]) / 1000;
      const start = marker.index + marker[0].length;
      const end = index + 1 < markers.length ? markers[index + 1].index : line.length;
      const content = line.slice(start, end);
      if (content) segments.push({ at, text: content });
    }
    const body = segments.length
      ? segments.map(segment => segment.text).join('')
      : line.replace(lyricTiming, '').replace(lyricCharTiming, '').trim();
    if (!body) continue;
    if (lineMatches.length) {
      for (const match of lineMatches) {
        const item = { at: lyricClock(match[1], match[2], match[3] || ''), body };
        if (segments.length) item.segments = segments.map(segment => ({ ...segment }));
        timed.push(item);
      }
    } else if (segments.length) {
      timed.push({ at: segments[0].at, body, segments });
    } else if (!/^\[[a-z]+:.*\]$/i.test(body)) {
      plain.push({ body });
    }
  }
  return timed.length ? timed.sort((a, b) => a.at - b.at) : plain;
}
function lyricOffset() {
  return (lyricBase + (current?.lyrics_offset || 0)) / 1000;
}
/* 逐字/逐行的时间窗：每段唱到下一段开始为止，最后一段唱到下一行为止。 */
function prepareLyricTiming(lines) {
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const next = lines[index + 1];
    const until = Math.min(next ? next.at : line.at + 4, line.at + 9);
    line.end = Math.max(line.at + 0.35, until);
    if (!line.segments?.length) continue;
    for (let part = 0; part < line.segments.length; part += 1) {
      const segment = line.segments[part];
      const following = line.segments[part + 1];
      const cap = segment.at + 2.5;
      segment.end = Math.min(following ? following.at : line.end, line.end, cap);
      if (!(segment.end > segment.at)) segment.end = segment.at + 0.1;
    }
  }
}
function lyricOffsetLabel(ms) {
  const seconds = Math.round(Number(ms) || 0) / 1000;
  return `${seconds > 0 ? '+' : ''}${seconds.toFixed(1)}s`;
}
function isCreditLine(body) {
  const text = String(body || '').trim();
  if (!text) return true;
  // 「音频编辑：xxx」「联合制作人：xxx」「鸣谢：xxx」这类制作信息，冒号前是标签
  const label = text.match(/^([^:：]{1,12})\s*[:：]/);
  if (label) {
    const key = label[1].replace(/\s+/g, '');
    if (!text.slice(label[0].length).trim()) return true;  // 「念白：」这种只有标题没有内容
    if (/(?:作词|作曲|编曲|制作|监制|出品|录音|混音|母带|和声|和音|配唱|演唱|吟唱|音频|吉他|贝斯|键盘|弦乐|统筹|企划|策划|宣发|美术|视觉|封面|摄影|导演|后期|版权|发行|鸣谢|致谢|词|曲)/.test(key)) {
      return true;
    }
  }
  if (/^(?:作词|作曲|词|曲|编曲|制作人|制作|监制|出品人|出品|录音师|录音棚|录音助理|录音|混音师|混音助理|混音|母带工程师|母带制作|母带|和声编写|和声设计|和声|和音|配唱|人声|吟唱|演唱|原唱|翻唱|吉他|贝斯|鼓|键盘|弦乐|合唱|统筹|企划|策划|宣发|美术|视觉|封面|摄影|导演|后期|版权|发行|OP|SP)\s*[:：]/i.test(text)) {
    return true;
  }
  if (/(?:^|[\s・/&])(?:produce(?:r|d)?|production|sound|recording|mixing|mix(?:ed|ing)?|master(?:ed|ing)?|record(?:ed|ing)?|arrang(?:ed|ement)|compos(?:ed|er)|writ(?:ten|er)|lyrics?|lyricist|vocals?|chorus|backing\s+vocals?|guitars?|bass|drums?|piano|keyboards?|strings|programm(?:ing|er)|director|engineer|studio|label|publisher|distribut(?:ed|ion)|instruments?|synthesizers?|percussion|flute|violin|viola|cello|trumpet|saxophone|trombone|harmonica|accordion|mandolin|banjo|ukulele|whistle|shaker|tambourine)\b[^:：]{0,45}[:：]/i.test(text)) {
    return true;
  }
  if (!current) return false;
  const names = [current.artist, current.title]
    .flatMap(value => String(value || '').split(/[、,，]/))
    .map(value => value.trim().toLowerCase())
    .filter(Boolean);
  if (!names.length) return false;
  const compact = text.replace(/\s+/g, '').toLowerCase();
  const plainCompact = compact.replace(/[-–—－]/g, '');
  const artistTitle = `${current.artist}${current.title}`.replace(/\s+/g, '').toLowerCase();
  const titleArtist = `${current.title}${current.artist}`.replace(/\s+/g, '').toLowerCase();
  if (plainCompact === artistTitle || plainCompact === titleArtist) return true;
  const titleOnly = String(current.title || '').replace(/[\s\-–—－]/g, '').toLowerCase();
  const preface = text.match(/^[^-–—]{1,40}?\s*[-–—]\s*/);
  if (titleOnly && preface) {
    const head = preface[0].replace(/[\s\-–—－]/g, '').toLowerCase();
    if (plainCompact === head + titleOnly || plainCompact === titleOnly + head) return true;
    // 「歌名 - 歌手/公司/出品」这种标题行，别当歌词唱
    if (head === titleOnly) return true;
  }
  return names.some(name => compact === name);
}

const HAN_RE = /[\u3400-\u9fff]/;
const LATIN_RE = /[A-Za-z]/;
const KANA_RE = /[\u3040-\u30ff]/;
const HANGUL_RE = /[\uac00-\ud7af]/;
const ROMAJI_TABLE = Object.freeze({
  a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お',
  ka: 'か', ki: 'き', ku: 'く', ke: 'け', ko: 'こ',
  sa: 'さ', shi: 'し', su: 'す', se: 'せ', so: 'そ',
  ta: 'た', chi: 'ち', tsu: 'つ', te: 'て', to: 'と',
  na: 'な', ni: 'に', nu: 'ぬ', ne: 'ね', no: 'の',
  ha: 'は', hi: 'ひ', fu: 'ふ', he: 'へ', ho: 'ほ',
  ma: 'ま', mi: 'み', mu: 'む', me: 'め', mo: 'も',
  ya: 'や', yu: 'ゆ', yo: 'よ',
  ra: 'ら', ri: 'り', ru: 'る', re: 'れ', ro: 'ろ',
  wa: 'わ', wo: 'を', n: 'ん',
  ga: 'が', gi: 'ぎ', gu: 'ぐ', ge: 'げ', go: 'ご',
  za: 'ざ', ji: 'じ', zu: 'ず', ze: 'ぜ', zo: 'ぞ',
  da: 'だ', di: 'ぢ', du: 'づ', de: 'で', do: 'ど',
  ba: 'ば', bi: 'び', bu: 'ぶ', be: 'べ', bo: 'ぼ',
  pa: 'ぱ', pi: 'ぴ', pu: 'ぷ', pe: 'ぺ', po: 'ぽ',
  kya: 'きゃ', kyu: 'きゅ', kyo: 'きょ',
  sha: 'しゃ', shu: 'しゅ', sho: 'しょ',
  cha: 'ちゃ', chu: 'ちゅ', cho: 'ちょ',
  nya: 'にゃ', nyu: 'にゅ', nyo: 'にょ',
  hya: 'ひゃ', hyu: 'ひゅ', hyo: 'ひょ',
  bya: 'びゃ', byu: 'びゅ', byo: 'びょ',
  pya: 'ぴゃ', pyu: 'ぴゅ', pyo: 'ぴょ',
  mya: 'みゃ', myu: 'みゅ', myo: 'みょ',
  rya: 'りゃ', ryu: 'りゅ', ryo: 'りょ',
  gya: 'ぎゃ', gyu: 'ぎゅ', gyo: 'ぎょ',
  ja: 'じゃ', ju: 'じゅ', jo: 'じょ',
  fa: 'ふぁ', fi: 'ふぃ', fe: 'ふぇ', fo: 'ふぉ',
  va: 'ゔぁ', vi: 'ゔぃ', ve: 'ゔぇ', vo: 'ゔぉ',
  wi: 'うぃ', we: 'うぇ', she: 'しぇ', che: 'ちぇ', je: 'じぇ',
});
const ROMAJI_PUNCT = { ',': '、', '.': '。', '?': '？', '!': '！', '(': '（', ')': '）', '[': '「', ']': '」', '-': 'ー', '~': '〜', ':': '：', ';': '；' };
function romajiTokenToKana(token) {
  const text = String(token || '').toLowerCase().replace(/[’]/g, "'");
  if (!text) return '';
  if (ROMAJI_TABLE[text]) return ROMAJI_TABLE[text];
  let output = '';
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === "'") {
      if (/[bcdfghjklmnpqrstvwxyz]/.test(text[index + 1] || '')) output += 'っ';
      index += 1;
      continue;
    }
    const three = text.slice(index, index + 3);
    if (ROMAJI_TABLE[three]) { output += ROMAJI_TABLE[three]; index += 3; continue; }
    const two = text.slice(index, index + 2);
    if (ROMAJI_TABLE[two]) { output += ROMAJI_TABLE[two]; index += 2; continue; }
    if (ROMAJI_TABLE[char]) { output += ROMAJI_TABLE[char]; index += 1; continue; }
    if (/[bcdfghjklmnpqrstvwxyz]/.test(char) && text[index + 1] === char) {
      output += 'っ';
      index += 1;
      continue;
    }
    if (char === 'n' && (index + 1 >= text.length || /[bcdfghjklmnpqrstvwxyz]/.test(text[index + 1]))) {
      output += 'ん';
      index += 1;
      continue;
    }
    if (ROMAJI_PUNCT[char]) { output += ROMAJI_PUNCT[char]; index += 1; continue; }
    if (char === ' ') { index += 1; continue; }
    output += char;
    index += 1;
  }
  return output;
}
function romajiToKana(text) {
  return String(text || '')
    .split(/\s+/)
    .map(token => romajiTokenToKana(token))
    .join('');
}
function parseTranslationText(text) {
  const entries = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line) continue;
    const body = line.replace(lyricTiming, '').replace(lyricCharTiming, '').trim();
    if (!body) continue;
    for (const match of line.matchAll(lyricTiming)) {
      entries.push({ at: lyricClock(match[1], match[2], match[3] || ''), body });
    }
  }
  return entries.sort((a, b) => a.at - b.at);
}
function hanCount(text) {
  return (String(text).match(/[\u3400-\u9fff]/g) || []).length;
}
function pickTranslationGroup(group) {
  const bodies = group.map(item => item.body.trim()).filter(Boolean);
  const pureChinese = bodies.filter(body => HAN_RE.test(body) && !LATIN_RE.test(body));
  const withChinese = bodies.filter(body => HAN_RE.test(body));
  let translation = '';
  if (pureChinese.length) {
    translation = pureChinese.sort((a, b) => hanCount(b) - hanCount(a))[0];
  } else if (withChinese.length) {
    translation = withChinese.sort((a, b) => Number(LATIN_RE.test(a)) - Number(LATIN_RE.test(b)) || hanCount(b) - hanCount(a))[0];
  }
  const romaji = bodies.find(body =>
    LATIN_RE.test(body) && !HAN_RE.test(body) && !KANA_RE.test(body) && !HANGUL_RE.test(body)
    && /[aeiou]/i.test(body) && /^[\x20-\x7e'’.,!?()\-]+$/.test(body)
  ) || '';
  return { translation, romaji };
}
function attachTranslations(lines, translationEntries, japanese) {
  if (!translationEntries.length) return lines;
  const groups = new Map();
  for (const entry of translationEntries) {
    const key = Math.round(entry.at * 20);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  for (const line of lines) {
    let group = groups.get(Math.round(line.at * 20));
    if (!group) {
      let nearest = null;
      for (const [key, entries] of groups) {
        const distance = Math.abs(key / 20 - line.at);
        if (distance <= 0.16 && (!nearest || distance < nearest.distance)) nearest = { distance, entries };
      }
      group = nearest?.entries;
    }
    if (!group?.length) continue;
    const picked = pickTranslationGroup(group);
    if (picked.translation) line.translation = picked.translation;
    if (picked.romaji && japanese) {
      line.romaji = picked.romaji;
      line.kana = romajiToKana(picked.romaji);
    }
  }
  return lines;
}
function updateLyricsModeControl() {
  const wrap = $('stageLyricsModeWrap');
  const select = $('stageLyricsMode');
  const options = [['original', '原文']];
  if (lyricsHasTranslation) options.push(['translation', '原文 + 翻译']);
  if (lyricsHasKana) options.push(['kana', '原文 + 假名']);
  if (options.length === 1) {
    wrap.hidden = true;
    lyricsMode = 'original';
    return;
  }
  wrap.hidden = false;
  select.innerHTML = options.map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
  if (!options.some(([value]) => value === lyricsMode)) lyricsMode = 'original';
  select.value = lyricsMode;
}
function loadLyrics() {
  if (!current) return;
  const id = current.id;
  const request = ++lyricRequest;
  api(songPath(id) + '/lyrics')
    .then(result => {
      if (current?.id !== id || lyricRequest !== request) return;
      const mainLines = parseLyricText(result.lrc || '').filter(line => !isCreditLine(line.body));
      lyricsIsJapanese = mainLines.some(line => KANA_RE.test(line.body));
      lyricsHasTranslation = false;
      lyricsHasKana = false;
      lyrics = attachTranslations(
        mainLines,
        parseTranslationText(result.translation || ''),
        lyricsIsJapanese
      );
      lyricsHasTranslation = lyrics.some(line => Boolean(line.translation));
      lyricsHasKana = lyricsIsJapanese && lyrics.some(line => Boolean(line.kana));
      prepareLyricTiming(lyrics);
      lyricsMode = store.get('vt-lyrics-mode') || 'original';
      lyricBase = Number(result.lrc.match(/\[offset:\s*([+-]?\d+)\]/i)?.[1] || 0);
      updateLyricsModeControl();
      renderLyrics();
      renderHome();
    })
    .catch(error => {
      if (current?.id === id && lyricRequest === request) {
        lyrics = [];
        renderLyrics();
        toast('歌词读取失败：' + error.message, 'error');
      }
    });
}
let lyricRows = [];
let lyricActive = -1;
let lyricTrackEl = null;

function lyricTimed() {
  return lyrics.length > 0 && lyrics[0]?.at !== undefined;
}
function renderLyrics() {
  lineIndex = -1;
  lyricActive = -1;
  lyricRows = [];
  lyricTrackEl = null;
  const timed = lyricTimed();
  $('lyricLines').hidden = !lyrics.length;
  $('lyricsEmpty').hidden = Boolean(lyrics.length);
  if (!timed) {
    $('lyricLaneWrap').hidden = true;
    $('lyricLines').innerHTML = lyrics.length
      ? `<div class="lyric-track">${lyrics.map(line => `<p class="lyric-line"><span class="lyric-text">${esc(line.body) || '&nbsp;'}</span></p>`).join('')}</div>`
      : '';
    lyricTrackEl = $('lyricLines').firstElementChild;
    layoutLyrics();
    syncLyrics(true);
    return;
  }
  const rows = lyrics.map((line, index) => {
    const body = line.segments?.length
      ? line.segments.map(segment => `<span class="lyric-seg">${esc(segment.text)}</span>`).join('')
      : `<span class="lyric-text">${esc(line.body) || '&nbsp;'}</span>`;
    const extra = lyricsMode === 'translation' && line.translation
      ? `<span class="lyric-translation">${esc(line.translation)}</span>`
      : lyricsMode === 'kana' && line.kana
        ? `<span class="lyric-kana">${esc(line.kana)}</span>`
        : '';
    return `<button class="lyric-line" type="button" data-index="${index}">${body}${extra}</button>`;
  }).join('');
  $('lyricLines').innerHTML = `<div class="lyric-track">${rows}</div>`;
  lyricTrackEl = $('lyricLines').firstElementChild;
  const nodes = lyricTrackEl.children;
  lyricRows = lyrics.map((line, index) => {
    const el = nodes[index];
    const segs = line.segments?.length
      ? [...el.querySelectorAll('.lyric-seg')].map((node, part) => ({
          el: node,
          at: line.segments[part].at,
          end: line.segments[part].end,
          progress: -1
        }))
      : [];
    return { el, at: line.at, end: line.end, segs, textEl: el.querySelector('.lyric-text'), text: line.body || '', progress: -1 };
  });
  $('lyricLaneWrap').hidden = false;
  ensureLanePeaks();
  layoutLyrics();
  syncLyrics(true);
}
function renderBarLyric() {
  const timed = lyrics.length > 0 && lyrics[0]?.at !== undefined;
  const index = timed ? Math.max(lineIndex, 0) : 0;
  const line = lyrics[index]?.body;
  $('barLyricCurrent').textContent = line || (lyrics.length ? '♪' : '选择一首歌，开始演唱');
  $('barLyricNext').textContent = timed
    ? (lyrics[index + 1]?.body || '')
    : (lyrics.length ? '歌词未同步时间轴' : '');
}
/* 居中：整条歌词用 transform 平移，避免逐行 scrollTo 的抖动。 */
function layoutLyrics() {
  if (!lyricTrackEl) return;
  centerLyricRow(lyricActive, true);
}
function centerLyricRow(index, instant) {
  if (!lyricTrackEl) return;
  // 还没唱到第一句时，把第一行摆到中间，而不是让整条歌词停在顶部
  const row = lyricRows[index] || (index < 0 ? lyricRows[0] : null);
  const box = $('lyricLines');
  // 面板还没显示(高度为 0)时先不动，等 ResizeObserver 再来一次
  if (!box.clientHeight) return;
  const offset = row
    ? box.clientHeight / 2 - (row.el.offsetTop + row.el.offsetHeight / 2)
    : 0;
  if (instant || reduceMotion.matches) {
    lyricTrackEl.style.transition = 'none';
    lyricTrackEl.style.transform = `translate3d(0, ${Math.round(offset)}px, 0)`;
    void lyricTrackEl.offsetWidth;
    lyricTrackEl.style.transition = '';
    return;
  }
  lyricTrackEl.style.transform = `translate3d(0, ${Math.round(offset)}px, 0)`;
}
function setActiveLyric(index, force = false) {
  if (index === lyricActive && !force) return;
  const previous = lyricActive;
  lyricRows[previous]?.el.classList.remove('current');
  lyricActive = index;
  lineIndex = index;
  const row = lyricRows[index];
  if (row) {
    row.el.classList.add('current');
    // 拖动进度条跨越多行时直接落位，避免长长的一段滑动
    const jump = force || previous < 0 || Math.abs(index - previous) > 3;
    centerLyricRow(index, jump);
  } else {
    centerLyricRow(-1, force);
  }
  renderBarLyric();
}
/* 逐字填充：只动当前行，用 CSS 变量驱动文字渐变，60fps 也不会重排。 */
function paintLyricFill(time) {
  const row = lyricRows[lyricActive];
  if (!row) return;
  if (row.segs.length) {
    for (const seg of row.segs) {
      const span = seg.end - seg.at;
      const value = span > 0 ? clamp((time - seg.at) / span, 0, 1) : (time >= seg.at ? 1 : 0);
      if (Math.abs(value - seg.progress) < 0.004) continue;
      seg.progress = value;
      seg.el.style.setProperty('--p', value.toFixed(3));
    }
    return;
  }
  const line = lyrics[lyricActive];
  const span = Math.max(0.25, line.end - line.at);
  const value = clamp((time - line.at) / span, 0, 1);
  if (Math.abs(value - row.progress) < 0.004) return;
  row.progress = value;
  row.textEl?.style.setProperty('--p', value.toFixed(3));
}
/* 歌词时间轴：把「此刻之前 1.6s + 之后 8.4s」放大成一条进度带。
   底纹是这一段的声线波形，上面按时间画出每一句和每个字的起唱位置。 */
const LANE_PAST = 1.6;
const LANE_AHEAD = 8.4;
let lanePeaks = [];
let lanePeaksSong = '';
let laneBitmap = null;
let laneBitmapKey = '';
let laneFont = '';

function laneVar(name, fallback) {
  // 主题变量挂在 .view-stage 上，从时间轴自己的元素取才能继承到
  const host = document.getElementById('lyricLaneWrap') || document.documentElement;
  const value = getComputedStyle(host).getPropertyValue(name).trim();
  return value || fallback;
}
let lanePaletteCache = null;
let lanePaletteKey = '';
// 浅色主题下歌词块不能再用白色，跟着主题变量走
function lanePalette() {
  const key = document.documentElement.dataset.theme || 'night';
  if (lanePaletteCache && lanePaletteKey === key) return lanePaletteCache;
  lanePaletteKey = key;
  lanePaletteCache = {
    primary: laneVar('--primary', '#ff4d6d'),
    block: laneVar('--lane-block', 'rgba(255,255,255,.06)'),
    blockLive: laneVar('--lane-block-live', 'rgba(255,255,255,.11)'),
    blockPast: laneVar('--lane-block-past', 'rgba(255,255,255,.03)'),
    text: laneVar('--lane-text', 'rgba(255,255,255,.62)'),
    textLive: laneVar('--lane-text-live', 'rgba(255,255,255,.96)'),
    textPast: laneVar('--lane-text-past', 'rgba(255,255,255,.34)'),
    tick: laneVar('--lane-tick', 'rgba(255,255,255,.22)'),
    tickPast: laneVar('--lane-tick', 'rgba(255,255,255,.10)'),
    hint: laneVar('--lane-hint', 'rgba(255,255,255,.5)'),
  };
  return lanePaletteCache;
}
function buildLaneBitmap() {
  const key = `${document.documentElement.dataset.theme}|${lanePeaks.length}`;
  if (key === laneBitmapKey && laneBitmap) return;
  laneBitmapKey = key;
  const color = lanePalette().primary;
  const count = lanePeaks.length;
  if (!count) { laneBitmap = null; return; }
  // 峰值有多密就用多密，别把整首歌压到一张小图上——放大 10 秒片段时才不会糊
  const width = Math.min(20000, count);
  const height = 96;
  const off = document.createElement('canvas');
  off.width = width;
  off.height = height;
  const context = off.getContext('2d');
  context.fillStyle = color;
  for (let index = 0; index < width; index += 1) {
    const peak = Math.sqrt(clamp(Number(lanePeaks[Math.floor(index * count / width)]) || 0, 0, 1));
    const half = Math.max(0.8, peak * (height / 2 - 2));
    context.fillRect(index, height / 2 - half, 1.2, half * 2);
  }
  laneBitmap = off;
}
function ensureLanePeaks() {
  if (!current || lanePeaksSong === current.id) return;
  const id = current.id;
  lanePeaksSong = id;
  lanePeaks = [];
  laneBitmap = null;
  laneBitmapKey = '';
  const track = current.has_stems ? 'vocals' : 'original';
  // 每秒 80 个采样点：10 秒窗口在 2 倍屏上也能一个点对 2 个像素
  const buckets = clamp(Math.round((Number(current.duration) || 240) * 80), 4000, 20000);
  api(`${songPath(id)}/peaks?stem=${track}&buckets=${buckets}`)
    .then(result => {
      if (lanePeaksSong !== id) return;
      lanePeaks = Array.isArray(result?.peaks) ? result.peaks : [];
      buildLaneBitmap();
      drawLyricLane();
    })
    .catch(() => {});
}
function drawLyricLane() {
  const wrap = $('lyricLaneWrap');
  const canvas = $('lyricLane');
  if (!wrap || !canvas || wrap.hidden) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 40 || rect.height < 18) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pixelWidth = Math.round(rect.width * dpr);
  const pixelHeight = Math.round(rect.height * dpr);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  const context = canvas.getContext('2d');
  const width = rect.width;
  const height = rect.height;
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, width, height);
  if (!current || !lyricRows.length) return;
  const palette = lanePalette();
  const primary = palette.primary;
  const time = (seekPending ?? audio.currentTime) - lyricOffset();
  const span = LANE_PAST + LANE_AHEAD;
  const headX = (LANE_PAST / span) * width;
  const xAt = value => headX + ((value - time) / span) * width;
  const duration = Number(current.duration) || 0;

  if (!laneBitmap && lanePeaks.length) buildLaneBitmap();
  if (laneBitmap && duration > 0) {
    const total = laneBitmap.width;
    let sourceX = ((time - LANE_PAST) / duration) * total;
    let sourceWidth = (span / duration) * total;
    let destX = 0;
    let destWidth = width;
    if (sourceX < 0) {
      const cut = Math.min(destWidth, (-sourceX / sourceWidth) * width);
      destX += cut;
      destWidth -= cut;
      sourceWidth += sourceX;
      sourceX = 0;
    }
    if (sourceX + sourceWidth > total) {
      const overflow = sourceX + sourceWidth - total;
      destWidth = Math.max(0, destWidth - (overflow / sourceWidth) * destWidth);
      sourceWidth = total - sourceX;
    }
    if (sourceWidth > 0 && destWidth > 0) {
      const paint = alpha => {
        context.save();
        context.globalAlpha = alpha;
        context.drawImage(laneBitmap, sourceX, 0, sourceWidth, laneBitmap.height, destX, 4, destWidth, height - 11);
        context.restore();
      };
      paint(0.2);
      // 已经唱过的那一半再亮一层，进度一眼可读
      context.save();
      context.beginPath();
      context.rect(0, 0, headX, height);
      context.clip();
      paint(0.42);
      context.restore();
    }
  }

  const top = 9;
  const bottom = height - 13;
  laneFont = laneFont || `600 13px ${getComputedStyle(lyricRows[0]?.el || document.body).fontFamily}`;
  context.font = laneFont;
  context.textBaseline = 'middle';
  for (const row of lyricRows) {
    const startX = xAt(row.at);
    const endX = xAt(row.end);
    if (endX < -30 || startX > width + 30) continue;
    const x1 = Math.max(2, startX);
    const x2 = Math.min(width - 2, Math.max(x1 + 3, endX));
    const live = time >= row.at && time < row.end;
    const past = time >= row.end;
    context.beginPath();
    if (context.roundRect) context.roundRect(x1, top, x2 - x1, bottom - top, 7);
    else context.rect(x1, top, x2 - x1, bottom - top);
    context.fillStyle = live ? palette.blockLive : past ? palette.blockPast : palette.block;
    context.fill();
    if (live) {
      context.save();
      context.clip();
      context.globalAlpha = 0.17;
      context.fillStyle = primary;
      context.fillRect(x1, top, clamp(xAt(time), x1, x2) - x1, bottom - top);
      context.restore();
    }
    if (row.segs.length && x2 - x1 > 26) {
      context.save();
      context.beginPath();
      context.rect(x1, top, x2 - x1, bottom - top);
      context.clip();
      context.strokeStyle = past ? palette.tickPast : palette.tick;
      context.lineWidth = 1;
      for (const seg of row.segs) {
        const tickX = Math.round(xAt(seg.at)) + 0.5;
        if (tickX <= x1 + 1 || tickX >= x2 - 1) continue;
        context.beginPath();
        context.moveTo(tickX, top + 4);
        context.lineTo(tickX, bottom - 4);
        context.stroke();
      }
      context.restore();
    }
    if (row.text && x2 - x1 > 34) {
      context.save();
      context.beginPath();
      context.rect(x1, top, x2 - x1, bottom - top);
      context.clip();
      context.fillStyle = live ? palette.textLive : past ? palette.textPast : palette.text;
      context.fillText(row.text, Math.round(x1) + 8, Math.round((top + bottom) / 2) + 0.5);
      context.restore();
    }
  }
  // 前奏太长、下一句还不在窗口里时给个提示，别让带子空着
  const upcoming = lyricRows.find(row => row.at > time + LANE_AHEAD);
  const anyVisible = lyricRows.some(row => row.end > time - LANE_PAST && row.at < time + LANE_AHEAD);
  if (!anyVisible && upcoming) {
    const seconds = Math.max(1, Math.round(upcoming.at - time));
    const label = `${seconds} 秒后：${upcoming.text || ''}`;
    const boxWidth = Math.min(width - 20, context.measureText(label).width + 22);
    const x = width - boxWidth - 8;
    context.beginPath();
    if (context.roundRect) context.roundRect(x, top, boxWidth, bottom - top, 7);
    else context.rect(x, top, boxWidth, bottom - top);
    context.fillStyle = palette.block;
    context.fill();
    context.save();
    context.beginPath();
    context.rect(x, top, boxWidth, bottom - top);
    context.clip();
    context.fillStyle = palette.hint;
    context.fillText(label, x + 11, (top + bottom) / 2 + 0.5);
    context.restore();
  }
  const playX = Math.round(headX * dpr) / dpr;
  context.fillStyle = primary;
  context.fillRect(playX - 1, 3, 2, height - 9);
  context.beginPath();
  context.arc(playX, 4, 3, 0, Math.PI * 2);
  context.fill();
}
function syncLyrics(force = false) {
  if (!current || !lyricRows.length) {
    $('lyricLaneWrap').hidden = true;
    renderBarLyric();
    return;
  }
  const time = (seekPending ?? audio.currentTime) - lyricOffset();
  let index = -1;
  for (let cursor = 0; cursor < lyricRows.length; cursor += 1) {
    if (lyricRows[cursor].at <= time) index = cursor;
    else break;
  }
  if (index !== lyricActive || force) setActiveLyric(index, force);
  paintLyricFill(time);
  drawLyricLane();
}
function tick() {
  frame = 0;
  if (audio.paused) return;
  syncLyrics();
  frame = requestAnimationFrame(tick);
}

/* ==========================================================================
   11. 视频同步
   ========================================================================== */
function setupVideo() {
  const hasVideo = Boolean(current?.has_video);
  const url = hasVideo ? `${songPath(current.id)}/video?v=${current.video_revision || 0}` : '';
  if (url !== (video.getAttribute('src') || '')) {
    if (url) video.src = url;
    else { video.removeAttribute('src'); video.load(); }
  }
  if (hasVideo) video.poster = `${songPath(current.id)}/poster?v=${current.video_revision || 0}`;
  else video.removeAttribute('poster');
  const visible = Boolean(url) && stageMode === 'mv' && videoErrorFor !== current?.id;
  const failed = Boolean(url) && stageMode === 'mv' && videoErrorFor === current?.id;
  video.hidden = !visible;
  $('stageMain').classList.toggle('is-mv', Boolean(url) && stageMode === 'mv');
  $('stageVideoFallback').hidden = !failed;
  $('stageVideoNote').hidden = !failed;
  if (failed) {
    $('stageVideoFallback').src = `${songPath(current.id)}/poster?v=${current.video_revision || 0}`;
  } else {
    $('stageVideoFallback').removeAttribute('src');
  }
  $('stageView').hidden = !hasVideo;
  $('stageView').innerHTML = icon(stageMode === 'mv' ? 'lyrics' : 'video');
  $('stageView').title = stageMode === 'mv' ? '切换到歌词' : '切换到 MV 画面';
  $('stageView').setAttribute('aria-label', $('stageView').title);
  if (!visible) video.pause();
  syncVideo(true);
}
function syncVideo(force = false) {
  if (video.hidden || page !== 'stage') { video.pause(); return; }
  if (video.readyState && (force || Math.abs(audio.currentTime - video.currentTime) > .35)) {
    video.currentTime = Math.max(0, audio.currentTime);
  }
  if (audio.paused) video.pause();
  else if (video.paused) video.play().catch(() => {});
}

/* ==========================================================================
   12. 录音（模块回调）
   ========================================================================== */
/* 录音条浮在播放栏上方；演唱间底部还有一条歌词时间轴，别让它们叠在一起。 */
function positionRecordBar() {
  const bar = $('recordBar');
  if (!bar) return;
  const lane = $('lyricLaneWrap');
  let lift = 0;
  if (page === 'stage' && lane && !lane.hidden) {
    const box = lane.getBoundingClientRect();
    if (box.height > 0) lift = box.height + 12;
  }
  document.documentElement.style.setProperty('--record-lift', `${Math.round(lift)}px`);
}
const recording = createRecorder({
  $, audio, api, songPath, fmt, toast,
  current: () => current,
  pitch: () => pitch,
  ready: () => !changing,
  beforeStart: () => { pauseMixPreview(); mixAudio.pause(); if (ab.a !== null) audio.currentTime = ab.a; },
  onState: () => {
    $('app').classList.toggle('is-recording', recording.active());
    positionRecordBar();
    renderControls();
    renderPlayer();
    notifyPywebview(recording.active());
  },
  onSaved: async saved => {
    if (punchContext) {
      const context = punchContext;
      punchContext = null;
      try {
        const form = new FormData();
        form.append('source', saved.id);
        form.append('start', String(context.start));
        form.append('end', String(context.end));
        const merged = await api(takePath(context.takeId) + '/punch', { method: 'POST', body: form });
        await api(takePath(saved.id), { method: 'DELETE' }).catch(() => {});
        await reloadData({ fallbackSelect: false });
        go('takes');
        openMix(merged.id, 'mix');
        toast('片段已重录并合并到作品');
      } catch (error) {
        await reloadData({ fallbackSelect: false });
        toast('片段重录合并失败：' + error.message, 'error');
        openMix(saved.id);
      }
      return;
    }
    await reloadData({ fallbackSelect: false });
    go('takes');
    openMix(saved.id, 'mix');
  },
});

/* ==========================================================================
   13. 数据刷新 / 全部渲染
   ========================================================================== */
function renderAll() {
  renderNav();
  renderHome();
  renderLibrary();
  renderStage();
  renderTakes();
  renderSettings();
  renderPlayer();
  renderQueue();
  renderControls();
}
function resetPlayback() {
  ++sourceVersion;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  video.pause();
  video.removeAttribute('src');
  video.load();
  video.hidden = true;
  current = null;
  seekPending = null;
  peaks = [];
  lyrics = [];
  lyricBase = 0;
  lineIndex = -1;
  ab = { a: null, b: null, on: false };
  changing = false;
  renderAll();
  renderLyrics();
  updatePosition();
}
/* 曲库状态用 ETag 协商：内容没变时后端只回 304，前端跳过整棵重绘 */
let stateTag = null;
async function loadState() {
  const response = await fetch('/api/state', {
    headers: stateTag ? { 'If-None-Match': stateTag } : {},
  });
  if (response.status === 304) return null;
  if (!response.ok) throw new Error(`曲库读取失败（${response.status}）`);
  stateTag = response.headers.get('ETag') || null;
  return response.json();
}

async function reloadData(options = {}) {
  await settingsWrites.catch(() => {});
  const state = await loadState();
  if (!state) {
    // 曲库没有变化（304），省掉一次全量重绘
    renderServerStatus();
    return null;
  }
  serverInfo = state;
  connected = true;
  prefs = { ...prefs, ...state.preferences };
  songs.clear();
  for (const song of state.songs || []) songs.set(song.id, song);
  prefs.queue = [...new Set((prefs.queue || []).filter(id => songs.has(id)))];
  if (current && !songs.has(current.id)) resetPlayback();
  if (current) current = songs.get(current.id);
  if (!current && songs.size && options.fallbackSelect !== false) {
    selectSong([...songs.keys()][0], false, false);
  } else {
    renderAll();
  }
  renderServerStatus();
  return state;
}

/* ==========================================================================
   14. 曲目操作：导入 / 编辑 / 删除 / 文件夹 / 分离 / MV
   ========================================================================== */
function setImporting(busy, done = 0, total = 0) {
  const label = busy ? (total > 1 ? `导入中 ${done}/${total}` : '导入中…') : '导入歌曲 / MV';
  for (const id of ['import', 'importLibrary']) {
    const button = $(id);
    if (!button) continue;
    button.disabled = busy;
    button.innerHTML = iconSpan('upload') + label;
  }
}
function uploadSong(file, options = {}) {
  const form = new FormData();
  form.append('file', file);
  if (options.mode) form.append('mode', options.mode);
  if (options.target) form.append('target', options.target);
  return api('/api/songs', { method: 'POST', body: form });
}

/** 同名歌曲的导入策略：问清楚再决定替换 / 另存，避免曲库里堆一串重复条目。 */
async function resolveImportConflict(file, error) {
  const conflict = error.detail?.conflict;
  const existing = error.detail?.existing || {};
  const label = existing.artist ? `${existing.title} · ${existing.artist}` : existing.title;
  if (conflict === 'video') {
    const answer = await chooseAction(
      '这首歌已经有 MV 了',
      `${label} 已经有一个 MV。替换后旧视频会被移除，音频、歌词和作品都不受影响。`,
      [
        { value: 'replace', label: '替换 MV', primary: true },
        { value: 'cancel', label: '跳过' },
      ]
    );
    if (answer !== 'replace') return null;
    return uploadSong(file, { mode: 'replace', target: existing.id });
  }
  const answer = await chooseAction(
    '曲库里已经有这首歌',
    `${label} 已经在曲库里了。替换音频会按新文件重新做伴奏分离，歌词和 MV 保留；也可以另存一份，用来对比不同版本。`,
    [
      { value: 'replace', label: '替换音频', primary: true },
      { value: 'keep', label: '另存一份' },
      { value: 'cancel', label: '跳过' },
    ]
  );
  if (answer === 'cancel') return null;
  if (answer === 'keep') return uploadSong(file, { mode: 'keep' });
  return uploadSong(file, { mode: 'replace', target: existing.id });
}

async function importFiles(files) {
  if (importing || !files.length) return;
  importing = true;
  setImporting(true, 0, files.length);
  const added = [];
  const failed = [];
  const pendingJobs = [];
  try {
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      setImporting(true, index + 1, files.length);
      try {
        let result;
        try {
          result = await uploadSong(file);
        } catch (error) {
          if (error.status !== 409 || !error.detail?.conflict) throw error;
          result = await resolveImportConflict(file, error);
          if (!result) continue;
        }
        added.push(result);
        if (result.job) {
          jobs.set(result.id, { pct: 0, msg: '排队中' });
          pendingJobs.push({ sid: result.id, job: result.job, title: result.title || file.name });
        }
      } catch (error) {
        failed.push(`${file.name}：${error.message}`);
      }
    }
    await reloadData();
    if (added.length) go('library');
    if (added.length) {
      const videoNote = pendingJobs.length ? `，正在后台分离 ${pendingJobs.length} 首曲目的伴奏` : '';
      const failureNote = failed.length ? ` · ${failed.length} 个失败` : '';
      toast(`已导入 ${added.length} 首${videoNote}${failureNote}`);
    } else {
      toast(failed[0] || '导入失败', 'error');
    }
    for (const pending of pendingJobs) void runSeparation(pending.sid, pending.job, pending.title);
  } finally {
    importing = false;
    setImporting(false);
    $('audioFiles').value = '';
  }
}
function openDetails(id) {
  const song = songs.get(id);
  if (!song) return;
  $('detailsDialog').dataset.song = id;
  $('editTitle').value = song.title;
  $('editArtist').value = song.artist || '';
  $('detailsDialog').showModal();
  setTimeout(() => $('editTitle').focus(), 20);
}
async function saveDetails() {
  const id = $('detailsDialog').dataset.song;
  const title = $('editTitle').value.trim();
  if (!id) return;
  if (!title) { $('editTitle').focus(); return; }
  $('detailsSave').disabled = true;
  try {
    await api(songPath(id), json('PATCH', { title, artist: $('editArtist').value.trim() }));
    $('detailsDialog').close();
    await reloadData({ fallbackSelect: false });
    toast('曲目信息已保存');
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    $('detailsSave').disabled = false;
  }
}
async function deleteSong(id) {
  const song = songs.get(id);
  if (!song) return;
  if (recording.active() || jobs.has(id) || changing) {
    toast('请先结束录音或等待音轨处理完成', 'error');
    return;
  }
  const confirmed = await confirmAction(`移出「${song.title}」？`, '曲目和关联录音会移入本地回收文件夹，不会立刻删除。');
  if (!confirmed) return;
  const wasCurrent = current?.id === id;
  if (wasCurrent) {
    closeMixDrawer();
    resetPlayback();
  }
  try {
    await api(songPath(id), { method: 'DELETE' });
  } catch (error) {
    if (wasCurrent) await reloadData();
    throw error;
  }
  persist({ queue: prefs.queue.filter(item => item !== id), ...(wasCurrent ? { current: null } : {}) });
  selectedSongs.delete(id);
  await reloadData();
  toast('曲目已移出曲库');
}
async function startMusicSync() {
  const button = $('syncMusic');
  const label = $('syncMusicText');
  if (button.disabled) return;
  const defaults = serverInfo.defaults || {};
  const audioDir = prefs.audio_dir || defaults.audio_dir || '系统音乐文件夹';
  const lyricsDir = prefs.lyrics_dir || defaults.lyrics_dir || '音乐文件夹/歌词';
  const confirmed = await confirmAction(
    '从这两个文件夹导入歌曲？',
    `音频从「${audioDir}」复制进曲库，歌词在「${lyricsDir}」里按文件名匹配；已经导入过的会跳过。`
      + '两个文件夹都可以在「设置 → 本机文件」里更换。'
  );
  if (!confirmed) return;
  button.disabled = true;
  label.textContent = '同步中…';
  try {
    const status = await api('/api/library/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audio_dir: prefs.audio_dir || '', lyrics_dir: prefs.lyrics_dir || '' }),
    });
    if (status.status === 'running') pollMusicSync();
  } catch (error) {
    button.disabled = false;
    label.textContent = '同步 Music';
    toast('同步失败：' + error.message, 'error');
  }
}
async function pickFolder(inputId, key) {
  const { path } = await api('/api/system/pick-folder', { method: 'POST' });
  if (!path) return;
  $(inputId).value = path;
  await persist({ [key]: path });
  paintFolderSetting(inputId, `${inputId}Hint`, path);
  toast('已更新，下次同步时使用这个文件夹');
}
async function resetFolder(inputId, key) {
  $(inputId).value = '';
  await persist({ [key]: '' });
  paintFolderSetting(inputId, `${inputId}Hint`, '');
  toast('已恢复默认文件夹');
}
async function pollMusicSync() {
  clearTimeout(syncPoll);
  const button = $('syncMusic');
  const label = $('syncMusicText');
  try {
    const status = await api('/api/library/sync');
    if (status.status === 'running') {
      label.textContent = status.total ? `同步中 ${status.done}/${status.total}` : '同步中…';
      syncPoll = setTimeout(pollMusicSync, 700);
      return;
    }
    button.disabled = false;
    label.textContent = '同步 Music';
    if (status.status === 'done') {
      await reloadData({ fallbackSelect: false });
      renderLibrary();
      toast(`Music 同步完成：新增 ${status.added} 首，更新 ${status.updated} 首，跳过 ${status.skipped} 首`);
      if (status.failed) {
        toast(`有 ${status.failed} 首导入失败，点开控制台可看原因`, 'error');
      }
    } else if (status.status === 'error') {
      toast('同步失败：' + status.message, 'error');
    }
  } catch (error) {
    button.disabled = false;
    label.textContent = '同步 Music';
    toast('同步状态读取失败：' + error.message, 'error');
  }
}
function queueSelectedSongs() {
  const ids = [...selectedSongs].filter(id => songs.has(id));
  if (!ids.length) return;
  const additions = ids.filter(id => !prefs.queue.includes(id));
  if (!additions.length) { toast('所选项已经在点歌队列里'); return; }
  persist({ queue: [...prefs.queue, ...additions] });
  renderQueue();
  renderPlayer();
  toast(`已把 ${additions.length} 首加入点歌队列`);
}
async function deleteSelectedSongs() {
  const ids = [...selectedSongs].filter(id => songs.has(id));
  if (!ids.length) return;
  if (recording.active() || changing || ids.some(id => jobs.has(id))) {
    toast('请先结束录音或等待音轨处理完成', 'error');
    return;
  }
  const confirmed = await confirmAction(
    `移出所选 ${ids.length} 首歌曲？`,
    '所选曲目和关联录音会一起移入本地回收文件夹，不会立刻删除。'
  );
  if (!confirmed) return;
  const wasCurrent = Boolean(current && ids.includes(current.id));
  if (wasCurrent) {
    closeMixDrawer();
    resetPlayback();
  }
  let failed = 0;
  for (const id of ids) {
    try {
      await api(songPath(id), { method: 'DELETE' });
    } catch (error) {
      failed += 1;
    }
  }
  const removed = new Set(ids);
  persist({
    queue: prefs.queue.filter(id => !removed.has(id)),
    ...(wasCurrent ? { current: null } : {}),
  });
  selectedSongs.clear();
  await reloadData();
  toast(
    failed ? `已移出 ${ids.length - failed} 首 · ${failed} 首失败` : `已移出 ${ids.length} 首歌曲`,
    failed ? 'error' : 'ok'
  );
}
async function deleteTake(id) {
  const entry = allTakes().find(item => item.id === id);
  if (!entry) return;
  const confirmed = await confirmAction('删除这条录音？', '录音会移入本地回收文件夹。');
  if (!confirmed) return;
  await api(takePath(id), { method: 'DELETE' });
  if (take?.id === id) closeMixDrawer();
  await reloadData({ fallbackSelect: false });
  toast('录音已删除');
}
function openFolder(body) {
  return api('/api/open-folder', json('POST', body));
}
function openSeparate(id = current?.id) {
  const song = id ? songs.get(id) : null;
  if (!song) return;
  const dialog = $('separationDialog');
  dialog.dataset.song = song.id;
  const copy = dialog.querySelector('.dialog-head p');
  if (copy) copy.textContent = `为「${song.title}」在本机生成伴奏与人声两条音轨。`;
  dialog.showModal();
}
async function runSeparation(sid, job, title) {
  const label = title || songs.get(sid)?.title || '曲目';
  jobs.set(sid, { pct: 0, msg: '排队中' });
  renderLibrary();
  if (current?.id === sid) renderControls();
  try {
    let failures = 0;
    while (true) {
      await delay(950);
      let status;
      try {
        status = await api('/api/jobs/' + encodeURIComponent(job));
      } catch (error) {
        failures += 1;
        if (failures < 4) continue;
        throw error;
      }
      failures = 0;
      if (status.status === 'error') throw new Error(status.error || '伴奏分离失败');
      if (status.status === 'cancelled') throw new Error('分离已取消');
      if (status.status === 'done') break;
      jobs.set(sid, { pct: status.pct || 0, msg: status.msg || '分离中' });
      refreshJobPills();
      if (current?.id === sid) $('separationStatus').textContent =
        `${status.msg || '分离中'} · ${Math.round(status.pct || 0)}%`;
    }
    await reloadData({ fallbackSelect: false });
    if (current?.id === sid && !recording.active()) await changeSource('accompaniment', pitch);
    toast(`「${label}」伴奏与人声已分离`);
  } catch (error) {
    toast(`「${label}」分离失败：${error.message}`, 'error');
  } finally {
    jobs.delete(sid);
    if (current?.id === sid) renderControls();
    renderLibrary();
  }
}
async function separate() {
  const id = $('separationDialog').dataset.song;
  if (!id) return;
  if (serverInfo.demucs === false) {
    $('separationDialog').close();
    await ensureSeparationEnv(() => openSeparate(id));
    return;
  }
  const model = document.querySelector('input[name="model"]:checked')?.value || 'htdemucs';
  const title = songs.get(id)?.title || '曲目';
  $('separationDialog').close();
  jobs.set(id, { pct: 0, msg: '正在启动' });
  if (current?.id === id) renderControls();
  try {
    const { job } = await api(songPath(id) + '/separate?model=' + encodeURIComponent(model), { method: 'POST' });
    await runSeparation(id, job, title);
  } catch (error) {
    jobs.delete(id);
    if (current?.id === id) renderControls();
    toast('伴奏分离失败：' + error.message, 'error');
  }
}
/* ---- 分离环境按需安装（Demucs 的 PyTorch 太大，第一次用到时再下） ---- */
let provBusy = false;
let provPoll = 0;

function paintProvision(state) {
  const label = $('provState');
  const hint = $('provHint');
  const bar = $('provBar');
  const button = $('provInstall');
  if (!label) return;
  const ready = Boolean(state?.ready) || serverInfo.demucs !== false;
  bar.hidden = !state?.running;
  if (bar.hidden) bar.querySelector('i').style.width = '0%';
  else bar.querySelector('i').style.width = `${Math.max(2, state.pct || 0)}%`;
  if (state?.running) {
    button.disabled = true;
    button.innerHTML = `${icon('refresh')}安装中 ${Math.round(state.pct || 0)}%`;
    label.textContent = state.stage || '正在安装…';
    hint.textContent = '正在下载，可以继续用其它功能；装完会自己继续。';
    return;
  }
  button.disabled = false;
  if (state?.error) {
    button.innerHTML = `${icon('download')}重新安装`;
    label.textContent = state.error;
    label.classList.add('is-warn');
    hint.textContent = '检查网络后重试；也可以把已有的 python.exe 写进环境变量 VOTAKE_PYTHON。';
    return;
  }
  label.classList.remove('is-warn');
  button.innerHTML = ready ? `${icon('refresh')}重新安装` : `${icon('download')}下载安装`;
  if (ready) {
    label.textContent = `已就绪 · ${state?.size || '已安装'}`;
    hint.textContent = '伴奏分离可以用了：在点歌台点「分离伴奏」或演唱间的「曲目资源」。';
  } else {
    label.textContent = '未安装';
    hint.textContent = '下载约 120 MB、占约 600 MB（PyTorch + Demucs），装一次以后都能用。';
  }
}

async function refreshProvision() {
  try {
    const state = await api('/api/separation/status');
    paintProvision(state);
    return state;
  } catch {
    return null;
  }
}

function stopProvisionWatch() {
  if (provPoll) { clearTimeout(provPoll); provPoll = 0; }
  provBusy = false;
}

async function watchProvision(onDone) {
  if (provBusy) return;
  provBusy = true;
  let failures = 0;
  const tick = async () => {
    const state = await refreshProvision();
    if (!state) {
      failures += 1;
      if (failures < 8) { provPoll = setTimeout(tick, 1600); return; }
      stopProvisionWatch();
      toast('读取安装进度失败', 'error');
      return;
    }
    failures = 0;
    if (serverInfo.demucs !== true && state.ready) {
      serverInfo.demucs = true;
      await reloadData({ fallbackSelect: false });
      renderServerStatus();
      renderSettings();
      renderControls();
    }
    if (state.running) {
      toast(`正在安装分离环境 ${Math.round(state.pct || 0)}%${state.stage ? ' · ' + state.stage : ''}`, 'ok', true);
      if ($('separationStatus') && current) {
        $('separationStatus').textContent = `分离环境安装中 · ${Math.round(state.pct || 0)}%`;
      }
      provPoll = setTimeout(tick, 1200);
      return;
    }
    stopProvisionWatch();
    if (state.ready || state.done) {
      toast('伴奏分离环境已就绪');
      if (onDone) setTimeout(() => void onDone(), 400);
    } else if (state.error) {
      toast('安装失败：' + state.error, 'error');
    }
  };
  void tick();
}

async function startProvision(onDone) {
  const state = await api('/api/separation/install', { method: 'POST', body: JSON.stringify({}) });
  paintProvision(state);
  guard(watchProvision(onDone));
}

async function ensureSeparationEnv(retry) {
  const state = await refreshProvision();
  if (state?.running) { void watchProvision(retry); toast('正在安装分离环境，装完会自动继续'); return; }
  if (state?.ready) {
    serverInfo.demucs = true;
    if (retry) retry();
    return;
  }
  const choice = await chooseAction(
    '需要先安装伴奏分离环境',
    '分离伴奏要用 Demucs（PyTorch 神经网络），运行时约 600 MB，所以没有塞进主程序。'
      + '现在下载安装一次，以后都能直接用；装完会自动继续。',
    [
      { label: '现在安装', value: 'install', primary: true },
      { label: '稍后再说', value: 'cancel' },
    ],
  );
  if (choice !== 'install') return;
  toast('开始下载分离环境，约 120 MB');
  await startProvision(retry);
}

async function separateSelected() {
  const ids = [...selectedSongs].filter(id => songs.has(id) && !songs.get(id).has_stems && !jobs.has(id));
  if (!ids.length) { toast('所选的歌都已经有伴奏了'); return; }
  if (serverInfo.demucs === false) {
    await ensureSeparationEnv(() => separateSelected());
    return;
  }
  if (recording.active()) { toast('先结束录音，再批量分离', 'error'); return; }
  if (changing) { toast('等当前曲目加载完再试', 'error'); return; }
  const model = document.querySelector('input[name="model"]:checked')?.value || 'htdemucs_ft';
  let started = 0;
  for (const id of ids) {
    jobs.set(id, { pct: 0, msg: '排队中' });
    renderLibrary();
    try {
      await api(songPath(id) + '/separate?model=' + encodeURIComponent(model), { method: 'POST' });
      serverJobs.add(id);
      started += 1;
    } catch (error) {
      jobs.delete(id);
      toast(`「${songs.get(id)?.title || '曲目'}」分离启动失败：${error.message}`, 'error');
    }
  }
  refreshJobPills();
  kickJobs();
  if (started) toast(`已加入分离队列 ${started} 首，一次只跑一首，不会拖慢电脑`);
  if (started > 1) showJobs(true);
}
async function uploadVideo(file) {
  if (!current || !file) return;
  const id = current.id;
  const form = new FormData();
  form.append('file', file);
  toast('正在导入 MV…');
  try {
    await api(songPath(id) + '/video', { method: 'POST', body: form });
    if (current?.id === id) {
      stageMode = 'mv';
      videoErrorFor = null;
    }
    await reloadData({ fallbackSelect: false });
    setupVideo();
    renderControls();
    toast('MV 已导入');
  } catch (error) {
    toast('MV 导入失败：' + error.message, 'error');
  }
}

/* ==========================================================================
   15. 歌词对话框
   ========================================================================== */
function setLyricsSource(source) {
  const element = $('lyricsSource');
  if (!source) {
    element.hidden = true;
    element.replaceChildren();
    return;
  }
  element.hidden = false;
  element.innerHTML = `${iconSpan('folder')}<div><strong>自动匹配本地${source.word ? '逐字' : ''}歌词</strong>` +
    `<span class="lyrics-source-path">${esc(source.path || source.name || '')}</span></div>`;
}
function renderLyricsPreview(text) {
  const parsed = parseLyricText(text || '').filter(line => !isCreditLine(line.body));
  $('lyricsPreviewBody').innerHTML = parsed.length
    ? parsed.map(line => `<p>${esc(line.body)}</p>`).join('')
    : '<p class="hint">还没有可预览的歌词</p>';
}
function setLyricsMode(mode) {
  const preview = mode === 'preview';
  const hasText = Boolean($('lyricsText').value.trim());
  $('lyricsPreview').hidden = !preview;
  $('lyricsText').hidden = preview;
  $('lyricsModeToggle').hidden = !hasText;
  $('lyricsModeToggle').textContent = preview ? '编辑原文' : '预览歌词';
  if (!preview) $('lyricsText').focus();
}
async function openLyrics() {
  if (!current) return;
  const dialog = $('lyricsDialog');
  const id = current.id;
  dialog.dataset.song = id;
  $('lyricsSongName').textContent = `${current.title} · ${artistName(current)}`;
  $('lyricsQuery').value = [current.title, current.artist].filter(Boolean).join(' ');
  $('lyricsResults').replaceChildren();
  lyricsLoadedText = '';
  $('lyricsText').value = '';
  $('lyricsText').disabled = true;
  $('lyricsText').hidden = false;
  $('lyricsSave').disabled = true;
  $('lyricsHint').textContent = '正在读取歌词…';
  setLyricsSource(null);
  renderLyricsPreview('');
  $('lyricsPreview').hidden = true;
  $('lyricsModeToggle').hidden = true;
  lyricsSearchResults = [];
  dialog.showModal();
  try {
    const result = await api(songPath(id) + '/lyrics');
    if (dialog.open && dialog.dataset.song === id) {
      lyricsLoadedText = result.lrc || '';
      $('lyricsText').value = lyricsLoadedText;
      setLyricsSource(result.source);
      renderLyricsPreview(lyricsLoadedText);
      setLyricsMode(lyricsLoadedText.trim() ? 'preview' : 'edit');
      $('lyricsHint').textContent = `${lyricsLoadedText.length} 字符`;
    }
  } catch (error) {
    $('lyricsHint').textContent = '歌词读取失败';
  } finally {
    $('lyricsText').disabled = false;
    $('lyricsSave').disabled = false;
  }
}
async function searchLyrics() {
  const query = $('lyricsQuery').value.trim();
  if (!query) return;
  const results = $('lyricsResults');
  const button = $('lyricsSearch');
  button.disabled = true;
  results.innerHTML = '<p class="hint">正在搜索…</p>';
  try {
    const response = await api('/api/lyrics/search?q=' + encodeURIComponent(query));
    lyricsSearchResults = response.results || [];
    results.innerHTML = '';
    if (!lyricsSearchResults.length) {
      results.innerHTML = '<p class="hint">没有找到匹配的歌词。可以手动粘贴，或导入 LRC 文件。</p>';
      return;
    }
    for (const match of lyricsSearchResults) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'lyric-result';
      item.innerHTML = `<strong>${esc(match.track || '未命名')}</strong><span>${esc(match.artist || '未知歌手')} · ${match.synced ? '同步歌词' : '纯文本'}</span>`;
      item.onclick = () => {
        $('lyricsText').value = match.syncedLyrics || match.plainLyrics || '';
        lyricsLoadedText = $('lyricsText').value;
        setLyricsSource(null);
        renderLyricsPreview(lyricsLoadedText);
        setLyricsMode('preview');
        $('lyricsHint').textContent = `${lyricsLoadedText.length} 字符 · 保存后替换本机歌词`;
        results.querySelector('.selected')?.classList.remove('selected');
        item.classList.add('selected');
      };
      results.append(item);
    }
  } catch (error) {
    results.innerHTML = `<p class="hint">搜索失败：${esc(error.message)}</p>`;
  } finally {
    button.disabled = false;
  }
}
async function saveLyrics(value, id) {
  if (!id) return;
  $('lyricsSave').disabled = true;
  try {
    await api(songPath(id) + '/lyrics', json('POST', { lrc: value }));
    $('lyricsDialog').close();
    await reloadData({ fallbackSelect: false });
    if (current?.id === id) await loadLyrics();
    toast('歌词已保存');
  } catch (error) {
    toast('歌词保存失败：' + error.message, 'error');
  } finally {
    $('lyricsSave').disabled = false;
  }
}
async function saveLyricsDirect(text, id) {
  await api(songPath(id) + '/lyrics', json('POST', { lrc: text }));
  await reloadData({ fallbackSelect: false });
  if (current?.id === id) await loadLyrics();
  toast('歌词已导入');
}
function adjustLyrics(delta) {
  if (!current) return;
  const id = current.id;
  const offset = clamp((current.lyrics_offset || 0) + delta, -10000, 10000);
  current.lyrics_offset = offset;
  $('lyricOffset').textContent = `${offset} ms`;
  $('lyricSyncValue').textContent = lyricOffsetLabel(offset);
  syncLyrics(true);
  guard(api(songPath(id), json('PATCH', { lyrics_offset: offset })).catch(async error => {
    await reloadData({ fallbackSelect: false });
    throw error;
  }));
}

/* ==========================================================================
   16. 点歌队列
   ========================================================================== */
function addToQueue(song) {
  if (!song) return;
  if (prefs.queue.includes(song.id)) { toast('这首歌已经在队列里了'); return; }
  persist({ queue: [...prefs.queue, song.id] });
  renderQueue();
  renderPlayer();
  toast('已加入点歌队列');
}
function showQueue(open) {
  if (open) {
    closeMixDrawer();
    showJobs(false);
    $('queueDrawer').classList.add('open');
    $('queueDrawer').setAttribute('aria-hidden', 'false');
    $('queueToggle').classList.add('is-on');
    $('queueToggle').setAttribute('aria-expanded', 'true');
    closeMenus();
  } else {
    closeQueueDrawer();
  }
  syncScrim();
}

/* 分离队列：同时只跑一个 demucs，其余排队；这里能看到进度并逐个/批量取消 */
function closeJobsDrawer() {
  $('jobsDrawer').classList.remove('open');
  $('jobsDrawer').setAttribute('aria-hidden', 'true');
  $('jobQueueBtn').classList.remove('is-on');
  syncScrim();
}

function showJobs(open) {
  if (open) {
    closeMixDrawer();
    closeQueueDrawer();
    renderJobsDrawer();
    closeMenus();
  }
  $('jobsDrawer').classList.toggle('open', Boolean(open));
  $('jobsDrawer').setAttribute('aria-hidden', String(!open));
  $('jobQueueBtn').classList.toggle('is-on', Boolean(open));
  syncScrim();
}

function jobStateLabel(job) {
  if (job.status === 'running') {
    const pct = Math.max(0, Math.min(100, Math.round(job.pct || 0)));
    return pct > 0 ? `分离中 ${pct}%` : '分离中';
  }
  return '排队中';
}

function jobRowHTML(job) {
  const running = job.status === 'running';
  const pct = running ? Math.max(0, Math.min(100, Number(job.pct) || 0)) : 0;
  const title = job.title || songs.get(job.sid)?.title || '未命名曲目';
  const rawMeta = String(job.msg || '');
  const meta = running
    ? rawMeta.replace(/^分离中\s*/, '') || '准备音轨'
    : rawMeta.replace(/^排队中\s*·\s*/, '') || '等待前面的任务完成';
  const bar = running
    ? `<div class="job-bar"><i style="width:${pct}%"></i></div>`
    : '<div class="job-bar is-waiting"></div>';
  return `<div class="job-row${running ? '' : ' is-queued'}">
    <div class="job-row-body">
      <div class="job-row-head">
        <strong>${esc(title)}</strong>
        <small class="${running ? 'is-live' : ''}">${esc(jobStateLabel(job))}</small>
      </div>
      ${bar}
      <div class="job-row-meta">${esc(meta)}</div>
    </div>
    <button class="icon-btn" type="button" title="取消" aria-label="取消"
      data-cancel-job="${esc(job.id)}" data-cancel-title="${esc(title)}">${iconSpan('close')}</button>
  </div>`;
}

function renderJobsDrawer() {
  const button = $('jobQueueBtn');
  const text = $('jobQueueText');
  const total = serverJobList.length;
  if (button && text) {
    button.hidden = total === 0;
    const running = serverJobList.filter(job => job.status === 'running').length;
    const waiting = total - running;
    text.textContent = waiting
      ? `分离队列 · ${running ? `1 进行中 · ` : ''}${waiting} 排队`
      : `分离队列 · ${running} 个进行中`;
  }
  const list = $('jobsList');
  const count = $('jobsCount');
  if (!list || !count) return;
  if (!total) {
    count.textContent = '没有正在进行的分离';
    list.innerHTML = '<div class="queue-empty">' + iconSpan('sparkles')
      + '<p>在点歌台选中歌曲后点「分离伴奏」，任务会排在这里逐个处理。</p></div>';
    $('cancelAllJobs').hidden = true;
    return;
  }
  const running = serverJobList.filter(job => job.status === 'running');
  const waiting = serverJobList.filter(job => job.status !== 'running');
  count.textContent = running.length
    ? `正在分离 1 首 · ${waiting.length} 首排队`
    : `${waiting.length} 首排队`;
  $('cancelAllJobs').hidden = false;
  const parts = [];
  if (running.length) {
    parts.push('<section class="jobs-section"><h4>正在分离</h4>'
      + running.map(jobRowHTML).join('') + '</section>');
  }
  if (waiting.length) {
    parts.push('<section class="jobs-section"><h4>排队中</h4>'
      + waiting.map(jobRowHTML).join('') + '</section>');
  }
  list.innerHTML = parts.join('');
}

async function cancelJob(jid, title) {
  try {
    await api('/api/jobs/' + encodeURIComponent(jid), { method: 'DELETE' });
    toast(title ? `已取消「${title}」的分离` : '已取消分离任务');
  } catch (error) {
    toast('取消失败：' + error.message, 'error');
    return;
  }
  await refreshJobs();
}

async function cancelAllJobs() {
  if (!serverJobList.length) { toast('没有正在进行的分离'); return; }
  const ok = await confirmAction('取消全部分离？', '正在分离和排队中的任务都会停下，已经完成的伴奏会保留。', '全部取消');
  if (!ok) return;
  try {
    const result = await api('/api/jobs', { method: 'DELETE' });
    toast(`已取消 ${result.cancelled || 0} 个分离任务`);
  } catch (error) {
    toast('取消失败：' + error.message, 'error');
    return;
  }
  await refreshJobs();
}

async function refreshJobs() {
  try {
    const { jobs: list, queue } = await api('/api/jobs');
    applyServerJobs(list || []);
    if (queue) lastQueueInfo = queue;
  } catch (error) {
    // 服务端可能正在重启，下一轮轮询会补上
  }
  renderJobsDrawer();
}

/* ==========================================================================
   17. 混音台
   ========================================================================== */
/* 录音链路延迟（毫秒）：麦克风采集 + 系统混音带来的干声滞后。
   后端在录音时把当时的补偿值写进 take.latency，手工微调记在 take.nudge。 */
function takeLatency(entry) {
  const latency = Number(entry?.latency) || 0;
  const nudge = (Number(entry?.nudge) || 0) / 1000;
  return clamp(latency + nudge, -2, 5);
}
function takeDelay(entry) {
  return (Number(entry?.offset) || 0) - takeLatency(entry);
}
function paintNudge() {
  if (!take) return;
  const nudge = Number(take.nudge) || 0;
  $('delay').value = takeDelay(take).toFixed(3);
  const mixStart = $('mixStartValue');
  if (mixStart) mixStart.textContent = fmt(Number(take.offset) || 0);
  const mixInput = $('nudgeInput');
  if (mixInput && document.activeElement !== mixInput) mixInput.value = String(nudge);
  const hint = $('mixLatencyHint');
  if (hint) {
    const latency = Math.round((Number(take.latency) || 0) * 1000);
    const parts = [`补偿 ${latency} ms`];
    if (nudge) parts.push(`微调 ${nudge > 0 ? '+' : ''}${nudge} ms`);
    hint.textContent = parts.join(' · ');
  }
  syncOffsetUI();
  updateMixTakePlayhead();
}
/* 对比面板和导出面板共用同一份数据：起点固定（录音时写入），只有微调能改。 */
function syncOffsetUI() {
  if (!take) return;
  const start = fmt(Number(take.offset) || 0);
  const compareStart = $('compareStartLabel');
  if (compareStart) compareStart.textContent = start;
  const mixStart = $('mixStartValue');
  if (mixStart) mixStart.textContent = start;
  const nudge = Number(take.nudge) || 0;
  [['nudgeInput', 'nudgeFwd', 'nudgeBack'], ['compareNudgeInput', 'compareNudgeFwd', 'compareNudgeBack']].forEach(([inputId]) => {
    const input = $(inputId);
    if (input && document.activeElement !== input) input.value = String(nudge);
  });
  const meta = $('compareOffsetMeta');
  if (meta) {
    const latency = Math.round((Number(take.latency) || 0) * 1000);
    const delay = takeDelay(take);
    const shift = delay < 0
      ? `干声提前 ${Math.abs(delay).toFixed(2)} 秒`
      : delay > 0.0001
        ? `干声在歌曲 ${delay.toFixed(2)} 秒处开始`
        : '干声与歌曲同时开始';
    meta.textContent = `${shift} · 补偿 ${latency} ms`;
  }
}
/* 起点/微调改完，双轨对比的参考切片和正在播放的两条轨道都要跟着挪 */
function refreshCompareAlignment() {
  if (!take) return;
  const delay = takeDelay(take);
  const total = Number(take.duration) || 0;
  compareOffset = Math.max(0, delay);
  compareLead = Math.max(0, -delay);
  compareDuration = Math.max(.5, total - compareLead);
  compareTime = Math.min(compareTime, compareDuration);
  drawCompare();
  if (!compareTakeAudio.paused) seekCompare(compareTime);
  syncMixTake(mixInstAudio.currentTime || mixLiveTime);
}
function applyNudge(value) {
  return guard((async () => {
    if (!take) return;
    const next = clamp(Math.round(Number(value) || 0), -2000, 2000);
    if (next === (Number(take.nudge) || 0)) { paintNudge(); return; }
    const saved = await api(takePath(take.id), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nudge: next }),
    });
    Object.assign(take, saved || { nudge: next });
    const entry = allTakes().find(item => item.id === take.id);
    if (entry) entry.nudge = take.nudge;
    paintNudge();
    refreshCompareAlignment();
    $('mixStatus').textContent = '对齐已更新，导出会按新的对齐生成';
  })());
}
function shiftNudge(delta) {
  return applyNudge((Number(take?.nudge) || 0) + delta);
}
function openMix(id, initialTab = 'compare') {
  const entry = allTakes().find(item => item.id === id);
  if (!entry) { toast('找不到这条录音', 'error'); return; }
  closeQueueDrawer();
  closeMixDrawer();
  take = entry;
  $('mixTitle').textContent = '作品台 · ' + entry.song.title;
  $('mixSub').textContent = `录音 · ${dateLabel(entry.created)}`;
  $('mixCover').innerHTML = coverHTML(entry.song);
  $('mixMeta').innerHTML =
    `<span class="pill neutral">${fmt(entry.duration)}</span>` +
    `<span class="pill neutral">起点 ${fmt(entry.offset)}</span>` +
    `<span class="pill ${entry.key ? 'primary' : 'neutral'}">${keyLabel(entry.key)}</span>`;
  $('inst').value = 100;
  $('voc').value = 100;
  $('instValue').textContent = '100%';
  $('vocValue').textContent = '100%';
  $('delay').value = takeDelay(entry).toFixed(3);
  paintRange($('inst'));
  paintRange($('voc'));
  paintNudge();
  $('mixStatus').textContent = '推子调整会实时生效';
  $('mixElapsed').textContent = fmt(entry.offset || 0);
  $('mixDuration').textContent = fmt(entry.song.duration || entry.duration);
  $('mixSeek').max = entry.song.duration || entry.duration || 0;
  $('mixSeek').value = entry.offset || 0;
  paintRange($('mixSeek'));
  $('mixAudio').removeAttribute('src');
  $('mixAudio').load();
  $('mixToggle').innerHTML = icon('play');
  $('mixToggle').setAttribute('aria-label', '播放实时混音');
  $('mixDrawer').classList.add('open');
  $('mixDrawer').setAttribute('aria-hidden', 'false');
  prepareMixPreview(entry);
  switchMixTab(initialTab);
  void prepareCompare(entry);
  const mixBody = $('mixDrawer').querySelector('.mix-body');
  if (mixBody) mixBody.scrollTop = 0;
  syncScrim();
}
function prepareMixPreview(entry) {
  const song = entry.song;
  const stemName = song.has_stems ? 'accompaniment' : 'original';
  mixInstUrl = audioUrl(song, stemName, entry.key || 0);
  mixTakeUrl = takePath(entry.id) + '/vocal';
  mixLiveDuration = Number(song.duration) || (Number(entry.offset) + Number(entry.duration)) || 0;
  // 从「干声第 0 秒落在歌里的位置」开始，和双轨对比的起点完全一致
  mixLiveTime = clamp(takeDelay(entry), 0, mixLiveDuration);
  mixLivePlaying = false;
  mixInstAudio.pause();
  mixTakeAudio.pause();
  if (mixInstAudio.getAttribute('src') !== mixInstUrl) mixInstAudio.src = mixInstUrl;
  if (mixTakeAudio.getAttribute('src') !== mixTakeUrl) mixTakeAudio.src = mixTakeUrl;
  try { mixInstAudio.currentTime = mixLiveTime; } catch (error) { /* 等待元数据 */ }
  try { mixTakeAudio.currentTime = 0; } catch (error) { /* 等待元数据 */ }
  applyMixPreviewGains();
  $('mixSeek').max = mixLiveDuration;
  $('mixSeek').value = mixLiveTime;
  $('mixDuration').textContent = fmt(mixLiveDuration);
  updateMixPreviewTime(mixLiveTime);
  $('mixToggle').innerHTML = icon('play');
  $('mixToggle').setAttribute('aria-label', '播放实时混音');
  $('mixStatus').textContent = '实时试听已就绪，从录音起点开始';
  requestAnimationFrame(drawMixTakeWave);
}
function applyMixPreviewGains() {
  const master = masterVolume / 100;
  const instGain = Number($('inst').value) / 100;
  const vocGain = Number($('voc').value) / 100;
  mixInstAudio.volume = clamp(master * instGain, 0, 1);
  mixTakeAudio.volume = clamp(master * vocGain, 0, 1);
  mixInstAudio.muted = audio.muted;
  mixTakeAudio.muted = audio.muted;
}
function updateMixPreviewTime(value) {
  mixLiveTime = clamp(Number(value) || 0, 0, mixLiveDuration || 0);
  $('mixSeek').value = mixLiveTime;
  paintRange($('mixSeek'));
  $('mixElapsed').textContent = fmt(mixLiveTime);
  updateMixTakePlayhead();
}
function updateMixTakePlayhead() {
  if (!take) return;
  const duration = Number(take.duration) || 0;
  const local = mixLiveTime - (Number($('delay').value) || 0);
  const ratio = duration > 0 ? clamp(local / duration, 0, 1) : 0;
  const head = $('mixTakePlayhead');
  if (head) head.style.left = `${(ratio * 100).toFixed(3)}%`;
}
function drawMixTakeWave() {
  if (!take) return;
  const canvas = $('mixTakeCanvas');
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width) return;
  const color = compareColor('--primary', '#ff4d6d');
  drawCompareLane(canvas, comparePeaks.take || [], color);
  $('mixTakeCaption').textContent = fmt(Number(take.duration) || 0);
  updateMixTakePlayhead();
}
function syncMixTake(time) {
  if (!take) return;
  const delay = Number($('delay').value);
  if (!Number.isFinite(delay)) return;
  const target = time - delay;
  const duration = Number(take.duration) || 0;
  if (target >= -.02 && target < duration - .02) {
    if (!mixTakeAudio.paused && Math.abs(mixTakeAudio.currentTime - target) > .06) {
      try { mixTakeAudio.currentTime = target; } catch (error) { /* 等待 */ }
    } else if (mixTakeAudio.paused) {
      try { mixTakeAudio.currentTime = Math.max(0, target); } catch (error) { /* 等待 */ }
      if (mixLivePlaying) mixTakeAudio.play().catch(() => {});
    }
  } else {
    mixTakeAudio.pause();
    try { mixTakeAudio.currentTime = 0; } catch (error) { /* 等待 */ }
  }
}
async function playMixPreview(fromStart = false) {
  if (!take || recording.active()) return;
  audio.pause();
  pauseCompare();
  if (fromStart) {
    const start = Number($('delay').value);
    mixLiveTime = clamp(Number.isFinite(start) ? start : take.offset, 0, mixLiveDuration);
  }
  try { mixInstAudio.currentTime = mixLiveTime; } catch (error) { /* 等待 */ }
  applyMixPreviewGains();
  mixLivePlaying = true;
  mixTakeAudio.pause();
  syncMixTake(mixLiveTime);
  updateMixPreviewTime(mixLiveTime);
  $('mixToggle').innerHTML = icon('pause');
  $('mixToggle').setAttribute('aria-label', '暂停实时混音');
  $('mixStatus').textContent = '实时试听中 · 推子即时生效';
  try {
    await mixInstAudio.play();
  } catch (error) {
    mixLivePlaying = false;
    $('mixToggle').innerHTML = icon('play');
    $('mixStatus').textContent = '伴奏音轨加载失败，请检查文件';
  }
}
function pauseMixPreview() {
  mixLivePlaying = false;
  mixInstAudio.pause();
  mixTakeAudio.pause();
  $('mixToggle').innerHTML = icon('play');
  $('mixToggle').setAttribute('aria-label', '播放实时混音');
}
function switchMixTab(tab) {
  mixTab = tab === 'mix' ? 'mix' : 'compare';
  $$('[data-mix-tab]').forEach(button => {
    const active = button.dataset.mixTab === mixTab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
  });
  $$('[data-mix-pane]').forEach(pane => { pane.hidden = pane.dataset.mixPane !== mixTab; });
  if (mixTab === 'mix') {
    pauseCompare();
    requestAnimationFrame(drawMixTakeWave);
  } else {
    pauseMixPreview();
    mixAudio.pause();
    requestAnimationFrame(drawCompare);
  }
}
function fmtTenths(seconds) {
  const total = Math.max(0, Number(seconds) || 0);
  const minutes = Math.floor(total / 60);
  const rest = total - minutes * 60;
  return `${minutes}:${rest < 10 ? '0' : ''}${rest.toFixed(1)}`;
}
function applyCompareGains() {
  const anySolo = compareSolos.ref || compareSolos.take;
  const refOn = !compareMutes.ref && (!anySolo || compareSolos.ref);
  const takeOn = !compareMutes.take && (!anySolo || compareSolos.take);
  const master = masterVolume / 100;
  compareRefAudio.volume = refOn ? master : 0;
  compareTakeAudio.volume = takeOn ? master : 0;
  compareRefAudio.muted = audio.muted;
  compareTakeAudio.muted = audio.muted;
  $('compareRefMute').classList.toggle('is-on', compareMutes.ref);
  $('compareRefSolo').classList.toggle('is-on', compareSolos.ref);
  $('compareTakeMute').classList.toggle('is-on', compareMutes.take);
  $('compareTakeSolo').classList.toggle('is-on', compareSolos.take);
  $('compareRefMute').setAttribute('aria-pressed', String(compareMutes.ref));
  $('compareRefSolo').setAttribute('aria-pressed', String(compareSolos.ref));
  $('compareTakeMute').setAttribute('aria-pressed', String(compareMutes.take));
  $('compareTakeSolo').setAttribute('aria-pressed', String(compareSolos.take));
  const refLane = document.querySelector('[data-compare-lane="ref"]');
  const takeLane = document.querySelector('[data-compare-lane="take"]');
  if (refLane) refLane.classList.toggle('is-muted', !refOn);
  if (takeLane) takeLane.classList.toggle('is-muted', !takeOn);
}
function updateCompareTime(value) {
  compareTime = clamp(Number(value) || 0, 0, compareDuration || 0);
  $('compareNow').textContent = fmtTenths(compareTime);
  const ratio = compareDuration > 0 ? compareTime / compareDuration : 0;
  $('comparePlayhead').style.left = `${(ratio * 100).toFixed(3)}%`;
  $('comparePlayhead').classList.toggle('is-ready', compareReady && compareDuration > 0);
}
function updateCompareUI() {
  const playing = !compareTakeAudio.paused;
  $('comparePlay').disabled = !compareReady;
  $('comparePlay').innerHTML = icon(playing ? 'pause' : 'play');
  $('comparePlay').setAttribute('aria-label', playing ? '暂停双轨' : '播放双轨');
  $('compareNow').textContent = fmtTenths(compareTime);
  $('compareTotal').textContent = fmtTenths(compareDuration);
  $$('[data-compare-rate]').forEach(button => {
    const active = Number(button.dataset.compareRate) === compareRate;
    button.classList.toggle('active', active);
    button.disabled = !compareReady;
  });
  $('compareRefMute').disabled = !compareReady;
  $('compareRefSolo').disabled = !compareReady;
  $('compareTakeMute').disabled = !compareReady;
  $('compareTakeSolo').disabled = !compareReady;
  applyCompareGains();
  updateCompareTime(compareTime);
}
function compareColor(name, fallback) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}
function drawCompareLane(canvas, peaks, color) {
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(1, rect.width);
  const height = Math.max(1, rect.height);
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const context = canvas.getContext('2d');
  if (!context) return;
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, width, height);
  context.globalAlpha = .28;
  context.fillStyle = color;
  context.fillRect(0, height / 2, width, 1);
  context.globalAlpha = 1;
  if (!peaks.length) return;
  const bars = Math.max(24, Math.floor(width / 2.4));
  const step = peaks.length / bars;
  const barWidth = Math.max(1, (width / bars) * .64);
  context.fillStyle = color;
  for (let index = 0; index < bars; index += 1) {
    const from = Math.floor(index * step);
    const to = Math.max(from + 1, Math.floor((index + 1) * step));
    let peak = 0;
    for (let cursor = from; cursor < to && cursor < peaks.length; cursor += 1) {
      if (peaks[cursor] > peak) peak = peaks[cursor];
    }
    const barHeight = Math.max(1, peak * (height - 12));
    context.fillRect(index * (width / bars), (height - barHeight) / 2, barWidth, barHeight);
  }
}
function drawCompare() {
  if (!take) return;
  const refColor = compareColor('--accent', '#ffb26b');
  const takeColor = compareColor('--primary', '#ff4d6d');
  let refPeaks = comparePeaks.ref || [];
  if (compareReady && refPeaks.length && compareDuration > 0) {
    const songDuration = Number(take.song.duration) || (compareOffset + compareDuration);
    const start = clamp(compareOffset, 0, songDuration) / songDuration * refPeaks.length;
    const end = clamp(compareOffset + compareDuration, 0, songDuration) / songDuration * refPeaks.length;
    refPeaks = refPeaks.slice(Math.floor(start), Math.max(Math.floor(start) + 1, Math.ceil(end)));
  }
  drawCompareLane($('compareRefCanvas'), refPeaks, refColor);
  let takePeaks = comparePeaks.take || [];
  if (compareReady && takePeaks.length && compareDuration > 0 && compareLead > 0) {
    const total = Number(take?.duration) || compareDuration + compareLead;
    const from = clamp(compareLead / Math.max(.01, total), 0, 1) * takePeaks.length;
    const length = clamp(compareDuration / Math.max(.01, total), 0, 1) * takePeaks.length;
    takePeaks = takePeaks.slice(Math.floor(from), Math.floor(from + length));
  }
  drawCompareLane($('compareTakeCanvas'), takePeaks, takeColor);
  const labels = [0, .25, .5, .75, 1].map(ratio => `<span>${fmtTenths(compareDuration * ratio)}</span>`).join('');
  $('compareRuler').innerHTML = labels;
}
function pauseCompare() {
  compareTakeAudio.pause();
  compareRefAudio.pause();
  if ($('comparePlay')) {
    $('comparePlay').innerHTML = icon('play');
    $('comparePlay').setAttribute('aria-label', '播放双轨');
  }
}
function seekCompare(seconds) {
  const position = clamp(Number(seconds) || 0, 0, compareDuration || 0);
  compareTime = position;
  try {
    compareTakeAudio.currentTime = compareLead + position;
    compareRefAudio.currentTime = compareOffset + position;
  } catch (error) { /* 元数据尚未加载 */ }
  updateCompareTime(position);
}
async function playCompare() {
  if (!take || !compareReady || recording.active()) return;
  if (!compareTakeAudio.paused) { pauseCompare(); return; }
  if (compareTime >= compareDuration - .03) compareTime = 0;
  audio.pause();
  mixAudio.pause();
  pauseMixPreview();
  compareTakeAudio.playbackRate = compareRate;
  compareRefAudio.playbackRate = compareRate;
  applyCompareGains();
  try {
    compareTakeAudio.currentTime = compareLead + compareTime;
    compareRefAudio.currentTime = compareOffset + compareTime;
  } catch (error) { /* 等 metadata 再对齐 */ }
  try {
    await compareTakeAudio.play();
    await compareRefAudio.play().catch(() => {});
  } catch (error) {
    $('compareHint').textContent = '录音加载失败，请重新打开这条作品。';
    pauseCompare();
  }
}
function toggleCompareMute(lane) {
  compareMutes[lane] = !compareMutes[lane];
  applyCompareGains();
}
function toggleCompareSolo(lane) {
  compareSolos[lane] = !compareSolos[lane];
  applyCompareGains();
}
async function prepareCompare(entry) {
  const token = ++compareToken;
  compareLoading = true;
  compareReady = false;
  compareTime = 0;
  compareRate = 1;
  const startDelay = takeDelay(entry);
  compareOffset = Math.max(0, startDelay);
  compareLead = Math.max(0, -startDelay);
  compareDuration = Math.max(.5, (Number(entry.duration) || 0) - compareLead);
  compareMutes = { ref: false, take: false };
  compareSolos = { ref: false, take: false };
  compareRefStem = entry.song.has_stems ? 'vocals' : 'original';
  comparePeaks = { ref: [], take: [] };
  pauseCompare();
  compareRefAudio.removeAttribute('src');
  compareRefAudio.load();
  compareTakeAudio.removeAttribute('src');
  compareTakeAudio.load();
  compareRefUrl = audioUrl(entry.song, compareRefStem, entry.key || 0);
  compareTakeUrl = takePath(entry.id) + '/vocal';
  syncOffsetUI();
  $('compareTotal').textContent = fmtTenths(compareDuration);
  $('compareNow').textContent = fmtTenths(0);
  $('compareRefName').textContent = entry.song.has_stems ? '原唱人声' : '原曲参考';
  $('compareRefLaneName').textContent = entry.song.has_stems ? '原唱人声' : '原曲参考';
  $('compareRefHint').textContent = entry.song.has_stems ? '参考' : '含伴奏';
  $('compareHint').textContent = '正在准备双轨波形…';
  compareTakeAudio.src = compareTakeUrl;
  compareRefAudio.src = compareRefUrl;
  compareTakeAudio.playbackRate = 1;
  compareRefAudio.playbackRate = 1;
  if ('preservesPitch' in compareTakeAudio) {
    compareTakeAudio.preservesPitch = true;
    compareRefAudio.preservesPitch = true;
  }
  drawCompare();
  updateCompareUI();
  try {
    const [refData, takeData] = await Promise.all([
      api('/api/songs/' + encodeURIComponent(entry.song.id) + '/peaks?stem=' + compareRefStem + '&buckets=10000'),
      api(takePath(entry.id) + '/peaks'),
    ]);
    if (token !== compareToken || take?.id !== entry.id) return;
    comparePeaks = { ref: refData.peaks || [], take: takeData.peaks || [] };
    compareLoading = false;
    compareReady = true;
    const songLength = Number(entry.song.duration) || 0;
    const beyond = songLength > 0 && compareOffset + compareDuration >= songLength - .5;
    $('compareHint').textContent = beyond
      ? '这条录音的起点在歌曲结束之后，没有可对比的原唱片段；干声可以直接在「混音导出」里导出。'
      : entry.song.has_stems
        ? '两轨共用一条时间线。左右对齐看快慢；M 静音、S 独听，方便比较音高与语气。'
        : '这首歌未分离人声，原曲参考轨包含伴奏；M 静音、S 独听仍可对比你的干声。';
    updateCompareUI();
    drawCompare();
    drawMixTakeWave();
  } catch (error) {
    if (token !== compareToken) return;
    compareLoading = false;
    compareReady = false;
    $('compareHint').textContent = '双轨准备失败：' + error.message;
    updateCompareUI();
  }
}
function mixUrl(format = 'wav', download = false) {
  if (!take) throw new Error('还没有选择录音');
  const delayValue = Number($('delay').value);
  if (!Number.isFinite(delayValue) || Math.abs(delayValue) > 86400) throw new Error('请输入有效的人声起点');
  const query = new URLSearchParams({
    inst: String(Number($('inst').value) / 100),
    voc: String(Number($('voc').value) / 100),
    delay: String(delayValue),
    key: String(take.key || 0),
    fmt: format,
    download: String(download ? 1 : 0),
  });
  return takePath(take.id) + '/mix?' + query.toString();
}
function invalidateMix() {
  mixAudio.pause();
  mixSource = '';
  $('mixStatus').textContent = '参数已更新，点击试听重新生成混音。';
  $('mixToggle').innerHTML = icon('play');
}
async function playMix() {
  if (recording.active()) { toast('请先结束当前录音', 'error'); return; }
  if (!take) return;
  const url = mixUrl('wav');
  audio.pause();
  pauseCompare();
  if (mixSource !== url) {
    mixSource = url;
    $('mixAudio').src = url;
    $('mixStatus').textContent = '正在生成混音…';
  }
  $('mixAudio').volume = audio.volume;
  try {
    await $('mixAudio').play();
  } catch (error) {
    if (error.name !== 'AbortError') $('mixStatus').textContent = '混音生成失败，请重试。';
  }
}
function toggleMix() {
  if (!take) return;
  if ($('mixAudio').paused) void playMix();
  else $('mixAudio').pause();
}
function download(url) {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = '';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
}

/* ==========================================================================
   18. 对话框 / 确认
   ========================================================================== */
function chooseAction(title, text, choices) {
  const dialog = $('confirmDialog');
  const footer = $('confirmActions');
  $('confirmTitle').textContent = title;
  $('confirmText').textContent = text;
  footer.innerHTML = '';
  choices.forEach((choice, index) => {
    const button = document.createElement('button');
    button.className = `btn${choice.danger ? ' btn-danger' : choice.primary ? ' btn-primary' : ''}`;
    button.value = choice.value;
    button.textContent = choice.label;
    if (index === 0) button.setAttribute('autofocus', '');
    footer.appendChild(button);
  });
  dialog.returnValue = 'cancel';
  dialog.showModal();
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true });
  });
}

async function confirmAction(title, text, confirmLabel = '确认') {
  const answer = await chooseAction(title, text, [
    { value: 'cancel', label: '取消' },
    { value: 'confirm', label: confirmLabel, danger: true },
  ]);
  return answer === 'confirm';
}

/* ==========================================================================
   18.5 桌面版无边框窗口
   ========================================================================== */
function initDesktopFrame() {
  const bridge = window.pywebview && window.pywebview.api;
  if (!bridge || typeof bridge.window_minimize !== 'function') return;
  document.body.classList.add('has-frame');
  const frame = $('appFrame');
  const drag = () => { try { bridge.window_drag(); } catch (error) { /* 忽略拖动失败 */ } };
  frame.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.target.closest('button')) return;
    drag();
  });
  frame.addEventListener('dblclick', event => {
    if (event.target.closest('button')) return;
    bridge.window_toggle_maximize();
  });
  $('winMin').addEventListener('click', () => bridge.window_minimize());
  $('winMax').addEventListener('click', () => bridge.window_toggle_maximize());
  $('winClose').addEventListener('click', () => bridge.window_close());
  document.querySelectorAll('[data-resize]').forEach(handle => {
    handle.addEventListener('pointerdown', event => {
      event.preventDefault();
      bridge.window_resize(handle.dataset.resize);
    });
  });
}

window.addEventListener('pywebviewready', initDesktopFrame);
if (window.pywebview && window.pywebview.api) initDesktopFrame();

/* ==========================================================================
   19. 事件绑定
   ========================================================================== */
function handleSongClick(event) {
  const importButton = event.target.closest('[data-action="import"]');
  if (importButton) { $('audioFiles').click(); return; }
  const actionElement = event.target.closest('[data-action]');
  const host = event.target.closest('[data-id]');
  if (!host) return;
  const id = host.dataset.id;
  if (actionElement) {
    const action = actionElement.dataset.action;
    const menu = actionElement.closest('details.menu');
    if (menu) menu.open = false;
    if (action === 'play') { playQueued(id); return; }
    if (action === 'enqueue') { addToQueue(songs.get(id)); return; }
    if (action === 'stage') { if (selectSong(id)) go('stage'); return; }
    if (action === 'separate') { openSeparate(id); return; }
    if (action === 'edit') { openDetails(id); return; }
    if (action === 'folder') { guard(openFolder({ song: id })); return; }
    if (action === 'delete') { guard(deleteSong(id)); return; }
    return;
  }
  if (event.target.closest('button, summary, a, details, input, select, label')) return;
  if (selectSong(id)) go('stage');
}
function handleTakeClick(event) {
  const actionElement = event.target.closest('[data-action]');
  const card = event.target.closest('[data-take]');
  if (!card) return;
  const id = card.dataset.take;
  if (actionElement) {
    const action = actionElement.dataset.action;
    const menu = actionElement.closest('details.menu');
    if (menu) menu.open = false;
    if (action === 'mix') { openMix(id); return; }
    if (action === 'raw') { download(takePath(id) + '/vocal/download'); return; }
    if (action === 'folder') { guard(openFolder({ take: id })); return; }
    if (action === 'delete') { guard(deleteTake(id)); return; }
    return;
  }
  if (event.target.closest('button, summary, a, details')) return;
  openMix(id);
}
function handleKeyboardActivate(event, selector, handler) {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  if (event.target.closest('button, summary, a, input, select, textarea')) return;
  const target = event.target.closest(selector);
  if (!target) return;
  event.preventDefault();
  event.stopPropagation();
  handler(target);
}
/* 原生 select 太丑：包一层统一的下拉，外观跟界面一致 */
let measureCtx = null;
function enhanceSelect(select) {
  if (!select || select.dataset.enhanced) return;
  select.dataset.enhanced = '1';
  const parent = select.parentElement;
  const legacy = parent && parent.classList.contains('select-wrap');
  let wrap;
  if (legacy) {
    wrap = parent;
    wrap.classList.add('ds-select', 'is-enhanced');
    parent.querySelectorAll('.select-caret, .select-chevron').forEach(node => { node.hidden = true; });
  } else {
    wrap = document.createElement('div');
    wrap.className = 'ds-select';
    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);
  }
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ds-select-btn';
  button.innerHTML = '<span class="ds-select-label"></span><span class="ds-select-caret">' + icon('chevronDown') + '</span>';
  const pop = document.createElement('div');
  pop.className = 'ds-select-pop';
  pop.hidden = true;
  pop.setAttribute('role', 'listbox');
  wrap.append(button);
  // 挂到 body 上：底栏、抽屉里有 transform/overflow，留在原地会让 fixed 定位失准或被裁掉。
  document.body.appendChild(pop);
  const label = button.querySelector('.ds-select-label');
  const paintLabel = () => {
    const option = select.options[select.selectedIndex];
    label.textContent = option ? option.textContent.trim() : '';
    button.title = label.textContent;
    button.disabled = select.disabled;
    wrap.hidden = select.hidden;
    wrap.classList.toggle('is-disabled', select.disabled);
    if (select.hidden && !pop.hidden) close();
  };
  const paintList = () => {
    pop.innerHTML = [...select.options].map((option, index) =>
      `<button class="ds-select-item${index === select.selectedIndex ? ' active' : ''}" type="button" role="option" data-index="${index}" aria-selected="${index === select.selectedIndex}">${esc(option.textContent.trim())}</button>`
    ).join('');
  };
  const close = () => {
    pop.hidden = true;
    wrap.classList.remove('is-open');
  };
  // 下拉用 fixed 定位并自动上下翻转：底栏、抽屉这类 overflow 容器里也不会被裁掉。
  const placePop = () => {
    const gap = 6;
    const margin = 10;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    pop.hidden = false;
    pop.style.width = 'auto';
    pop.style.maxHeight = '264px';
    pop.style.left = '0px';
    pop.style.top = '0px';
    // 用 canvas 量文字宽度决定下拉宽度：DOM 里 item 是 width:100%，直接量会被按钮宽度带偏。
    let longest = 0;
    const items = [...pop.querySelectorAll('.ds-select-item')];
    if (items.length) {
      measureCtx = measureCtx || document.createElement('canvas').getContext('2d');
      const cs = getComputedStyle(items[0]);
      measureCtx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      items.forEach(item => {
        longest = Math.max(longest, measureCtx.measureText(item.textContent).width);
      });
    }
    const btn = button.getBoundingClientRect();
    const width = Math.min(
      Math.max(longest + 36, btn.width),
      Math.min(440, vw - margin * 2)
    );
    pop.style.width = `${Math.round(width)}px`;
    const height = Math.min(pop.scrollHeight, 264);
    const spaceBelow = vh - btn.bottom - gap - margin;
    const spaceAbove = btn.top - gap - margin;
    const flipUp = spaceBelow < Math.min(height, 160) && spaceAbove > spaceBelow;
    const room = Math.max(96, flipUp ? spaceAbove : spaceBelow);
    const maxHeight = Math.min(264, room);
    pop.style.maxHeight = `${Math.round(maxHeight)}px`;
    const shown = Math.min(height, maxHeight);
    const left = Math.max(margin, Math.min(btn.left, vw - margin - width));
    const top = flipUp ? btn.top - gap - shown : btn.bottom + gap;
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(Math.max(margin, top))}px`;
    pop.dataset.side = flipUp ? 'up' : 'down';
  };
  const openPop = () => {
    paintList();
    placePop();
    wrap.classList.add('is-open');
    pop.querySelector('.ds-select-item.active')?.focus();
  };
  button.addEventListener('click', () => {
    if (select.disabled) return;
    if (pop.hidden) openPop();
    else close();
  });
  const reposition = () => {
    if (!pop.hidden) placePop();
  };
  window.addEventListener('resize', reposition);
  window.addEventListener('scroll', reposition, true);
  pop.addEventListener('click', event => {
    const item = event.target.closest('.ds-select-item');
    if (!item) return;
    select.selectedIndex = Number(item.dataset.index);
    select.dispatchEvent(new Event('change', { bubbles: true }));
    paintLabel();
    close();
    button.focus();
  });
  button.addEventListener('pointerenter', paintLabel);
  pop.addEventListener('keydown', event => {
    if (event.key === 'Escape') { close(); button.focus(); return; }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = [...pop.querySelectorAll('.ds-select-item')];
    const at = items.indexOf(document.activeElement);
    const next = event.key === 'ArrowDown' ? Math.min(items.length - 1, at + 1) : Math.max(0, at - 1);
    items[next]?.focus();
  });
  document.addEventListener('pointerdown', event => {
    if (!wrap.contains(event.target) && !pop.contains(event.target)) close();
  });
  new MutationObserver(() => { paintLabel(); if (!pop.hidden) paintList(); })
    .observe(select, { childList: true, subtree: true, attributes: true });
  paintLabel();
}
function enhanceAllSelects() {
  $$('select').forEach(enhanceSelect);
}
function bindStaticEvents() {
  bindLibraryScroll();
  $('themeToggle').onclick = cycleTheme;
  $('stageTheme').onclick = cycleTheme;
  $('stageEmptyTheme').onclick = cycleTheme;
  $('themeOptions').onclick = event => {
    const option = event.target.closest('[data-theme-option]');
    if (option) applyTheme(option.dataset.themeOption, true);
  };
  $$('[data-settings-tab]').forEach(button => {
    button.addEventListener('click', () => applySettingsTab(button.dataset.settingsTab));
  });
  $$('[data-settings-tab]').forEach(button => {
    button.addEventListener('keydown', event => {
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      const tabs = $$('[data-settings-tab]');
      const index = tabs.indexOf(button);
      const next = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? (index + 1) % tabs.length : (index - 1 + tabs.length) % tabs.length;
      applySettingsTab(tabs[next].dataset.settingsTab);
      tabs[next].focus();
    });
  });
  $('lyricSizeSeg').onclick = event => {
    const option = event.target.closest('[data-lyric-size-option]');
    if (option) applyLyricSize(option.dataset.lyricSizeOption, true);
  };
  $('lyricSize').onclick = () => {
    const index = LYRIC_SIZES.indexOf(document.documentElement.dataset.lyricSize || 'm');
    applyLyricSize(LYRIC_SIZES[(index + 1) % LYRIC_SIZES.length], true);
  };
  $('modeSeg').onclick = event => {
    const option = event.target.closest('[data-mode]');
    if (option) setMode(option.dataset.mode);
  };
  $('modeToggle').onclick = () => setMode(MODES[(MODES.indexOf(playMode) + 1) % MODES.length]);

  $('search').oninput = event => {
    searchQuery = event.target.value;
    if (page !== 'library') go('library');
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      if (page === 'library') renderLibrary();
    }, 120);
  };
  $('sort').onchange = event => {
    sortMode = event.target.value;
    store.set('vt-sort', sortMode);
    renderLibrary();
  };
  $('libraryFilters').onclick = event => {
    const chip = event.target.closest('[data-filter]');
    if (!chip) return;
    libraryFilter = chip.dataset.filter;
    renderLibrary();
  };
  $('selectAllSongs').onchange = event => {
    const entries = filteredSongs();
    if (event.target.checked) entries.forEach(song => selectedSongs.add(song.id));
    else entries.forEach(song => selectedSongs.delete(song.id));
    renderLibrary();
  };
  $('songList').addEventListener('change', event => {
    const checkbox = event.target.closest('[data-select-song]');
    if (!checkbox) return;
    const id = checkbox.dataset.selectSong;
    if (checkbox.checked) selectedSongs.add(id);
    else selectedSongs.delete(id);
    checkbox.closest('.table-row')?.classList.toggle('is-selected', checkbox.checked);
    updateBatchBar();
  });
  $('batchClear').onclick = () => {
    selectedSongs.clear();
    renderLibrary();
  };
  $('batchQueue').onclick = queueSelectedSongs;
  $('batchSeparate').onclick = () => guard(separateSelected());
  $('batchDelete').onclick = () => guard(deleteSelectedSongs());
  $('viewGrid').onclick = () => {
    viewMode = 'grid';
    store.set('vt-view', viewMode);
    renderLibrary();
  };
  $('viewList').onclick = () => {
    viewMode = 'list';
    store.set('vt-view', viewMode);
    renderLibrary();
  };
  $('takeFilters').onclick = event => {
    const chip = event.target.closest('[data-take-filter]');
    if (!chip) return;
    takeFilter = chip.dataset.takeFilter;
    renderTakes();
  };

  $('import').onclick = () => $('audioFiles').click();
  $('syncMusic').onclick = () => guard(startMusicSync());
  $('libraryEmptyAction').onclick = () => {
    if (songs.size) {
      libraryFilter = 'all';
      searchQuery = '';
      $('search').value = '';
      renderLibrary();
    } else {
      $('audioFiles').click();
    }
  };
  $('audioFiles').onchange = event => guard(importFiles([...event.target.files]));
  $('heroAction').onclick = () => { if (current) go('stage'); else $('audioFiles').click(); };
  $('heroSecondary').onclick = () => go('library');
  $('homeSongList').onclick = handleSongClick;
  $('homeTakeList').onclick = handleTakeClick;
  $('songGrid').onclick = handleSongClick;
  $('songList').onclick = handleSongClick;
  $('takeGrid').onclick = handleTakeClick;
  $('homeSongList').addEventListener('keydown', event => handleKeyboardActivate(event, '[data-id]', card => {
    const id = card.dataset.id;
    if (selectSong(id)) go('stage');
  }));
  $('songGrid').addEventListener('keydown', event => handleKeyboardActivate(event, '[data-id]', card => {
    const id = card.dataset.id;
    if (selectSong(id)) go('stage');
  }));
  $('songList').addEventListener('keydown', event => handleKeyboardActivate(event, '[data-id]', card => {
    const id = card.dataset.id;
    if (selectSong(id)) go('stage');
  }));
  $('homeTakeList').addEventListener('keydown', event => handleKeyboardActivate(event, '[data-take]', card => openMix(card.dataset.take)));
  $('takeGrid').addEventListener('keydown', event => handleKeyboardActivate(event, '[data-take]', card => openMix(card.dataset.take)));

  $('play').onclick = togglePlay;
  $('previous').onclick = () => {
    if (audio.currentTime <= 3) {
      while (history.length) {
        if (selectSong(history.pop(), !audio.paused, false)) return;
      }
    }
    seek(0);
  };
  $('next').onclick = () => { if (prefs.queue.length) playQueued(prefs.queue[0]); };
  $('seek').oninput = event => seek(Number(event.target.value));
  $('volume').oninput = event => setVolume(Number(event.target.value));
  $('volume').onchange = event => persist({ volume: Number(event.target.value) });
  $('mute').onclick = toggleMute;
  $('barLyric').onclick = () => go('stage');
  $('playerStem').onchange = event => requestSource(event.target.value, pitch);
  $('plKeyDown').onclick = () => { const now = activeSource(); requestSource(now.track, now.key - 1); };
  $('plKeyUp').onclick = () => { const now = activeSource(); requestSource(now.track, now.key + 1); };
  $('barRecord').onclick = () => { if (recording.active()) recording.stop(); else guard(recording.start()); };
  $('barMic').onclick = () => guard(recording.toggleMic());

  $('queueToggle').onclick = () => showQueue(!$('queueDrawer').classList.contains('open'));
  $('closeQueue').onclick = () => showQueue(false);
  $('jobQueueBtn').onclick = () => showJobs(!$('jobsDrawer').classList.contains('open'));
  $('closeJobs').onclick = () => showJobs(false);
  $('cancelAllJobs').onclick = () => guard(cancelAllJobs());
  $('batchProgress').onclick = () => showJobs(true);
  $('jobsList').onclick = event => {
    const button = event.target.closest('[data-cancel-job]');
    if (button) { event.stopPropagation(); void cancelJob(button.dataset.cancelJob, button.dataset.cancelTitle || ''); }
  };
  $('clearQueue').onclick = () => { persist({ queue: [] }); renderQueue(); renderPlayer(); toast('点歌队列已清空'); };
  $('queueList').onclick = event => {
    const action = event.target.closest('[data-action]');
    const item = event.target.closest('[data-id]');
    if (!item) return;
    const id = item.dataset.id;
    if (action) {
      const kind = action.dataset.action;
      const queue = [...prefs.queue];
      const index = queue.indexOf(id);
      if (index < 0) return;
      if (kind === 'up' && index > 0) [queue[index - 1], queue[index]] = [queue[index], queue[index - 1]];
      if (kind === 'remove') queue.splice(index, 1);
      persist({ queue });
      renderQueue();
      renderPlayer();
      return;
    }
    playQueued(id);
  };
  $('scrim').onclick = () => { showQueue(false); closeMixDrawer(); closeJobsDrawer(); closeConsole(); };

  $('stemSeg').onclick = event => {
    const option = event.target.closest('[data-stem]');
    if (option && !option.disabled) requestSource(option.dataset.stem, pitch);
  };
  $('keyDown').onclick = () => { const now = activeSource(); requestSource(now.track, now.key - 1); };
  $('keyUp').onclick = () => { const now = activeSource(); requestSource(now.track, now.key + 1); };
  $('lyricEarlier').onclick = () => adjustLyrics(-100);
  $('lyricLater').onclick = () => adjustLyrics(100);
  $('lyricSyncEarlier').onclick = event => adjustLyrics(event.shiftKey ? -1000 : -100);
  $('lyricSyncLater').onclick = event => adjustLyrics(event.shiftKey ? 1000 : 100);
  $('lyricSyncReset').onclick = () => {
    if (current?.lyrics_offset) adjustLyrics(-current.lyrics_offset);
  };
  $('lyricsEdit').onclick = () => guard(openLyrics());
  $('lyricsAdd').onclick = () => guard(openLyrics());
  $('stageLyricsMode').onchange = event => {
    lyricsMode = event.target.value;
    store.set('vt-lyrics-mode', lyricsMode);
    renderLyrics();
    syncLyrics(true);
  };
  $('lyricLines').onclick = event => {
    const line = event.target.closest('[data-index]');
    if (!line) return;
    const index = Number(line.dataset.index);
    if (Number.isFinite(index) && lyrics[index]) seek(lyrics[index].at + lyricOffset());
  };
  $('setA').onclick = () => {
    ab = { a: seekPending ?? audio.currentTime, b: null, on: false };
    renderAB();
  };  $('setB').onclick = () => {
    const time = seekPending ?? audio.currentTime;
    if (ab.a === null || time <= ab.a) { toast('请先设置 A 点，再选择更靠后的 B 点', 'error'); return; }
    ab.b = time;
    ab.on = true;
    renderAB();
  };
  $('clearAB').onclick = () => { ab = { a: null, b: null, on: false }; renderAB(); };
  $('loop').onchange = event => {
    ab.on = event.target.checked;
    if (ab.on && ab.b !== null && audio.currentTime >= ab.b) seek(ab.a);
    renderAB();
  };
  $('punchRecord').onclick = () => {
    if (!current || recording.active() || changing) return;
    const latest = current.takes?.[0];
    if (!latest) { toast('先完整录一遍，再用片段重录', 'error'); return; }
    if (ab.a === null || ab.b === null || ab.b <= ab.a) { toast('先设置 A、B 点', 'error'); return; }
    if (ab.a < Number(latest.offset || 0) - .02 || ab.b > Number(latest.offset || 0) + Number(latest.duration || 0) + .02) {
      toast('A/B 超出最近一条作品的范围', 'error');
      return;
    }
    punchContext = { takeId: latest.id, start: ab.a, end: ab.b };
    ab.on = false;
    seek(ab.a);
    renderAB();
    recording.startSegment(ab.b);
  };
  $('record').addEventListener('click', () => { if (!recording.active()) punchContext = null; }, { capture: true });
  $('separate').onclick = () => openSeparate();
  $('separateInline').onclick = () => openSeparate();
  $('separationStart').onclick = () => guard(separate());
  $('uploadVideo').onclick = () => $('videoFile').click();
  $('videoFile').onchange = event => {
    const [file] = event.target.files;
    event.target.value = '';
    if (file) guard(uploadVideo(file));
  };
  $('stageView').onclick = () => {
    if (!current?.has_video) return;
    stageMode = stageMode === 'mv' ? 'lyrics' : 'mv';
    setupVideo();
    renderControls();
  };
  $('openSongFolder').onclick = () => { if (current) guard(openFolder({ song: current.id })); };
  $('consoleToggle').onclick = () => $('stageConsole').classList.toggle('open');
  $('consoleClose').onclick = closeConsole;

  $('closeMix').onclick = closeMixDrawer;
  $('mixPlay').onclick = () => guard(playMixPreview(true));
  $('mixToggle').onclick = () => {
    if (!take) return;
    if (mixInstAudio.paused) void playMixPreview(false);
    else pauseMixPreview();
  };
  $('mixSeek').oninput = event => {
    const value = Number(event.target.value);
    if (!Number.isFinite(value)) return;
    try { mixInstAudio.currentTime = value; } catch (error) { /* 元数据还没准备好 */ }
    syncMixTake(value);
    updateMixPreviewTime(value);
  };
  $('inst').oninput = event => {
    $('instValue').textContent = event.target.value + '%';
    applyMixPreviewGains();
  };
  $('voc').oninput = event => {
    $('vocValue').textContent = event.target.value + '%';
    applyMixPreviewGains();
  };
  // 起点由录音时锁定，只有微调可以改；两个面板共用同一份 take.nudge
  ['nudgeInput', 'compareNudgeInput'].forEach(id => {
    const input = $(id);
    if (!input) return;
    input.onchange = () => applyNudge(Number(input.value));
    input.onkeydown = event => { if (event.key === 'Enter') input.blur(); };
  });
  [['nudgeBack', 10], ['nudgeFwd', -10], ['compareNudgeBack', 10], ['compareNudgeFwd', -10]].forEach(([id, step]) => {
    const button = $(id);
    if (!button) return;
    button.onclick = () => shiftNudge(step);
    button.ondblclick = () => shiftNudge(step * 5);
  });
  $('mixMaster').oninput = event => setVolume(Number(event.target.value));
  $('mixMaster').onchange = event => persist({ volume: Number(event.target.value) });
  $('mixWav').onclick = () => guard(Promise.resolve().then(() => download(mixUrl('wav', true))));
  $('mixMp3').onclick = () => guard(Promise.resolve().then(() => download(mixUrl('mp3', true))));
  $('rawWav').onclick = () => { if (take) download(takePath(take.id) + '/vocal/download'); };
  $('takeDelete').onclick = () => { if (take) guard(deleteTake(take.id)); };

  $$('[data-mix-tab]').forEach(button => {
    button.onclick = () => switchMixTab(button.dataset.mixTab);
  });
  $('compareToMix').onclick = () => switchMixTab('mix');
  $('comparePlay').onclick = () => guard(playCompare());
  $('compareRefMute').onclick = () => toggleCompareMute('ref');
  $('compareTakeMute').onclick = () => toggleCompareMute('take');
  $('compareRefSolo').onclick = () => toggleCompareSolo('ref');
  $('compareTakeSolo').onclick = () => toggleCompareSolo('take');
  $$('[data-compare-rate]').forEach(button => {
    button.onclick = () => {
      compareRate = Number(button.dataset.compareRate) || 1;
      compareTakeAudio.playbackRate = compareRate;
      compareRefAudio.playbackRate = compareRate;
      updateCompareUI();
    };
  });
  $('compareLanes').onclick = event => {
    if (event.target.closest('button')) return;
    const rect = $('compareLanes').getBoundingClientRect();
    if (!rect.width) return;
    seekCompare((event.clientX - rect.left) / rect.width * compareDuration);
  };

  $('instMix').oninput = event => {
    instLevel = clamp(Number(event.target.value), 0, 100);
    store.set('vt-inst-level', String(instLevel));
    $('instMixValue').textContent = instLevel + '%';
    paintRange(event.target);
    applyMixVolumes();
  };
  $('vocalMix').oninput = event => {
    vocalLevel = clamp(Number(event.target.value), 0, 100);
    store.set('vt-vocal-level', String(vocalLevel));
    $('vocalMixValue').textContent = vocalLevel + '%';
    paintRange(event.target);
    syncGuideSource();
    applyMixVolumes();
  };
  $('settingsVolume').oninput = event => setVolume(Number(event.target.value));
  $('settingsVolume').onchange = event => persist({ volume: Number(event.target.value) });
  $('autoNext').onchange = event => persist({ auto_next: event.target.checked });
  $('latency').oninput = event => {
    const value = Number(event.target.value);
    $('latencyValue').textContent = `${value} ms`;
    paintRange(event.target);
    persist({ latency_ms: value });
  };
  $('openLibrary').onclick = () => guard(openFolder({ location: 'library' }));
  $('openRecordings').onclick = () => guard(openFolder({ location: 'recordings' }));
  $('audioDirPick').onclick = () => guard(pickFolder('audioDir', 'audio_dir'));
  $('lyricsDirPick').onclick = () => guard(pickFolder('lyricsDir', 'lyrics_dir'));
  $('audioDirReset').onclick = () => guard(resetFolder('audioDir', 'audio_dir'));
  $('lyricsDirReset').onclick = () => guard(resetFolder('lyricsDir', 'lyrics_dir'));
  $('syncLibraryNow').onclick = () => guard(startMusicSync());
  $('cleanCache').onclick = () => guard((async () => {
    const result = await api('/api/cache/clean', { method: 'POST' });
    toast(result?.removed ? `已清理 ${result.removed} 个缓存文件` : '缓存已经很干净了');
    void renderCacheStatus();
  })());
  $('provInstall').onclick = () => guard((async () => {
    if (provBusy) { toast('正在安装，请稍候'); return; }
    const state = await refreshProvision();
    if (state?.running) { void watchProvision(); return; }
    toast('开始下载分离环境，约 120 MB');
    await startProvision();
  })());
  $('retry').onclick = () => { $('connectionError').hidden = true; document.body.classList.remove('offline'); guard(boot()); };

  $('lyricsSearch').onclick = () => guard(searchLyrics());
  $('lyricsModeToggle').onclick = () => {
    if (!$('lyricsPreview').hidden) {
      setLyricsMode('edit');
    } else {
      renderLyricsPreview($('lyricsText').value);
      setLyricsMode('preview');
    }
  };
  $('lyricsText').addEventListener('input', () => {
    $('lyricsHint').textContent = `${$('lyricsText').value.length} 字符`;
    if ($('lyricsText').value !== lyricsLoadedText) setLyricsSource(null);
  });
  $('lyricsQuery').onkeydown = event => {
    if (event.key === 'Enter') { event.preventDefault(); guard(searchLyrics()); }
  };
  $('lyricsFileButton').onclick = () => $('lyricsFile').click();
  $('lyricsFile').onchange = event => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    file.text().then(text => {
      $('lyricsText').value = text;
      $('lyricsHint').textContent = `${text.length} 字符`;
    }).catch(error => toast('读取歌词失败：' + error.message, 'error'));
  };
  $('lyricsText').oninput = event => { $('lyricsHint').textContent = `${event.target.value.length} 字符`; };
  $('lyricsSave').onclick = () => guard(saveLyrics($('lyricsText').value, $('lyricsDialog').dataset.song));
  $('detailsForm').addEventListener('submit', event => {
    event.preventDefault();
    guard(saveDetails());
  });

  $$('[data-close]').forEach(button => {
    button.addEventListener('click', () => {
      const dialog = $(button.dataset.close);
      if (dialog?.open) dialog.close();
    });
  });

  document.addEventListener('click', event => {
    const closeButton = event.target.closest('[data-close]');
    if (closeButton) {
      const dialog = $(closeButton.dataset.close);
      if (dialog?.open) dialog.close();
      return;
    }
    const goElement = event.target.closest('[data-go]');
    if (goElement) {
      event.preventDefault();
      go(goElement.dataset.go);
      return;
    }
    for (const menu of $$('details.menu[open]')) {
      if (!menu.contains(event.target)) menu.open = false;
    }
  });

  document.addEventListener('input', event => {
    if (event.target instanceof HTMLInputElement && event.target.type === 'range') paintRange(event.target);
  });

  window.addEventListener('hashchange', () => {
    const next = routeFromHash();
    if (next === page) return;
    page = next;
    applyPage();
  });
  window.addEventListener('keydown', event => {
    if (document.querySelector('dialog[open]')) return;
    const target = event.target;
    const inField = target.closest('input, textarea, select, [contenteditable]');
    if ((event.ctrlKey || event.metaKey) && ['k', 'o', 'l'].includes(event.key.toLowerCase())) {
      event.preventDefault();
      if (event.key.toLowerCase() === 'k') {
        go('library');
        setTimeout(() => $('search').focus(), 30);
      } else if (event.key.toLowerCase() === 'o') {
        $('audioFiles').click();
      } else {
        go('stage');
      }
      return;
    }
    if (event.key === 'Escape') {
      closeMenus();
      closeConsole();
      if ($('queueDrawer').classList.contains('open') || $('mixDrawer').classList.contains('open')
        || $('jobsDrawer').classList.contains('open')) {
        showQueue(false);
        closeMixDrawer();
        closeJobsDrawer();
      }
      return;
    }
    if (inField) return;
    const goTarget = target.closest('[data-go][role="button"]');
    if ((event.key === 'Enter' || event.key === ' ') && goTarget) {
      event.preventDefault();
      go(goTarget.dataset.go);
      return;
    }
    if (event.code === 'Space') {
      if (target.closest('button, summary, a, audio, video')) return;
      event.preventDefault();
      togglePlay();
      return;
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const position = seekPending ?? audio.currentTime;
      seek(position + (event.key === 'ArrowRight' ? 5 : -5));
      return;
    }
    if (event.key.toLowerCase() === 'm') {
      event.preventDefault();
      toggleMute();
    }
  });

  window.addEventListener('dragenter', event => {
    if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return;
    event.preventDefault();
    dragDepth += 1;
    $('dropOverlay').hidden = false;
  });
  window.addEventListener('dragover', event => {
    if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', event => {
    if (event.relatedTarget === null) {
      dragDepth = 0;
      $('dropOverlay').hidden = true;
      return;
    }
    if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) $('dropOverlay').hidden = true;
  });
  window.addEventListener('dragend', () => {
    dragDepth = 0;
    $('dropOverlay').hidden = true;
  });
  window.addEventListener('drop', event => {
    event.preventDefault();
    dragDepth = 0;
    $('dropOverlay').hidden = true;
    const files = [...(event.dataTransfer?.files || [])];
    if (!files.length) return;
    const mediaFiles = files.filter(file => /\.(mp3|m4a|wav|aiff?|flac|ogg|opus|wma|aac|mp4|mov|m4v|webm|mkv)$/i.test(file.name));
    const videoFiles = files.filter(file => /\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name));
    if (mediaFiles.length) {
      if (page === 'stage' && current && videoFiles.length === mediaFiles.length) {
        guard(uploadVideo(videoFiles[0]));
        return;
      }
      guard(importFiles(mediaFiles));
      return;
    }
    if (!current) { toast('请先选择曲目，再拖入歌词或 MV', 'error'); return; }
    const lyric = files.find(file => /\.(lrc|txt)$/i.test(file.name));
    const targetId = current.id;
    if (lyric) guard(lyric.text().then(text => saveLyricsDirect(text, targetId)));
    else toast('不支持的文件类型，请拖入音频、视频或 LRC', 'error');
  });

  audio.addEventListener('loadedmetadata', () => {
    if (seekPending !== null) {
      audio.currentTime = Math.min(audio.duration || seekPending, seekPending);
      seekPending = null;
    }
    updatePosition();
    syncGuideTime();
    syncVideo(true);
  });
  audio.addEventListener('timeupdate', () => {
    if (ab.on && ab.b !== null && ab.a !== null && audio.currentTime >= ab.b && !recording.active()) audio.currentTime = ab.a;
    if (vocalMixActive() && guideSource && !guideAudio.paused && Math.abs(guideAudio.currentTime - audio.currentTime) > .12) syncGuideTime();
    updatePosition();
    syncVideo();
  });
  for (const eventName of ['play', 'pause']) {
    audio.addEventListener(eventName, () => {
      if (audio.paused) {
        guideAudio.pause();
      } else {
        syncGuideSource();
        guideAudio.play().catch(() => {});
      }
      renderPlayer();
      renderQueue();
      syncVideo(true);
      if (!audio.paused && !frame) frame = requestAnimationFrame(tick);
    });
  }
  audio.addEventListener('ended', () => {
    guideAudio.pause();
    if (recording.recording()) { recording.stop(); return; }
    if (recording.active()) return;
    if (ab.on && ab.a !== null) { seek(ab.a); playAudio(); return; }
    advance();
  });
  audio.addEventListener('error', () => {
    if (!audio.hasAttribute('src') || !current) return;
    if (audioErrorFor === current.id) return;
    audioErrorFor = current.id;
    toast('音轨无法播放，请检查文件或切换音轨', 'error');
  });
  guideAudio.addEventListener('loadedmetadata', () => {
    syncGuideTime();
    if (!audio.paused && vocalMixActive()) guideAudio.play().catch(() => {});
  });
  guideAudio.addEventListener('error', () => {
    if (!guideSource) return;
    vocalLevel = 0;
    store.set('vt-vocal-level', '0');
    clearGuide();
    applyMixVolumes();
    renderControls();
    toast('伴唱人声加载失败，已关闭人声轨', 'error');
  });
  video.addEventListener('error', () => {
    if (!video.hasAttribute('src') || !current) return;
    if (videoErrorFor === current.id) return;
    videoErrorFor = current.id;
    if (stageMode !== 'mv') return;
    video.hidden = true;
    $('stageVideoFallback').src = `${songPath(current.id)}/poster?v=${current.video_revision || 0}`;
    $('stageVideoFallback').hidden = false;
    $('stageVideoNote').hidden = false;
  });
  video.addEventListener('click', () => {
    if (page === 'stage' && !recording.active()) togglePlay();
  });
  $('stageBackdropImg').addEventListener('error', () => { $('stageBackdropImg').hidden = true; });
  $('stageVideoFallback').addEventListener('error', () => { $('stageVideoFallback').hidden = true; });
  $('stageVideoFallback').addEventListener('click', () => {
    if (page === 'stage' && !recording.active()) togglePlay();
  });

  mixAudio.addEventListener('play', () => {
    $('mixToggle').innerHTML = icon('pause');
    $('mixToggle').setAttribute('aria-label', '暂停混音');
  });
  mixAudio.addEventListener('pause', () => {
    $('mixToggle').innerHTML = icon('play');
    $('mixToggle').setAttribute('aria-label', '播放混音');
  });
  mixAudio.addEventListener('playing', () => { $('mixStatus').textContent = ''; });
  mixAudio.addEventListener('loadedmetadata', () => {
    const duration = Number.isFinite(mixAudio.duration) ? mixAudio.duration : 0;
    $('mixSeek').max = duration;
    $('mixDuration').textContent = fmt(duration);
  });
  mixAudio.addEventListener('timeupdate', () => {
    $('mixSeek').value = mixAudio.currentTime;
    $('mixElapsed').textContent = fmt(mixAudio.currentTime);
    paintRange($('mixSeek'));
  });
  mixAudio.addEventListener('ended', () => {
    $('mixToggle').innerHTML = icon('play');
    $('mixElapsed').textContent = '0:00';
    $('mixSeek').value = 0;
    paintRange($('mixSeek'));
  });
  mixAudio.addEventListener('error', () => {
    if (mixSource) $('mixStatus').textContent = '混音生成失败，请检查参数后重试。';
  });

  mixInstAudio.addEventListener('play', () => {
    mixLivePlaying = true;
    $('mixToggle').innerHTML = icon('pause');
    $('mixToggle').setAttribute('aria-label', '暂停实时混音');
    $('mixStatus').textContent = '实时试听中 · 推子即时生效';
    applyMixPreviewGains();
  });
  mixInstAudio.addEventListener('pause', () => {
    mixLivePlaying = false;
    mixTakeAudio.pause();
    $('mixToggle').innerHTML = icon('play');
    $('mixToggle').setAttribute('aria-label', '播放实时混音');
  });
  mixInstAudio.addEventListener('timeupdate', () => {
    if (!take) return;
    mixLiveTime = mixInstAudio.currentTime;
    updateMixPreviewTime(mixLiveTime);
    if (mixLivePlaying) syncMixTake(mixLiveTime);
  });
  mixInstAudio.addEventListener('loadedmetadata', () => {
    if (Number.isFinite(mixInstAudio.duration) && mixInstAudio.duration > 0) {
      mixLiveDuration = mixInstAudio.duration;
      $('mixSeek').max = mixLiveDuration;
      $('mixDuration').textContent = fmt(mixLiveDuration);
      updateMixPreviewTime(Math.min(mixLiveTime, mixLiveDuration));
    }
    try { mixInstAudio.currentTime = mixLiveTime; } catch (error) { /* 等待 */ }
  });
  mixInstAudio.addEventListener('ended', () => {
    mixLivePlaying = false;
    mixTakeAudio.pause();
    $('mixToggle').innerHTML = icon('play');
    $('mixToggle').setAttribute('aria-label', '播放实时混音');
    $('mixStatus').textContent = '试听结束';
  });
  mixInstAudio.addEventListener('error', () => {
    if (mixInstUrl) $('mixStatus').textContent = '伴奏加载失败，请检查音轨文件';
  });
  mixTakeAudio.addEventListener('loadedmetadata', () => {
    if (!take) return;
    syncMixTake(mixInstAudio.currentTime || mixLiveTime);
  });
  mixTakeAudio.addEventListener('error', () => {
    if (take) $('mixStatus').textContent = '人声干声加载失败，伴奏仍可试听';
  });

  compareTakeAudio.addEventListener('play', () => updateCompareUI());
  compareTakeAudio.addEventListener('pause', () => updateCompareUI());
  compareTakeAudio.addEventListener('timeupdate', () => {
    if (!take) return;
    const position = Math.max(0, compareTakeAudio.currentTime - compareLead);
    updateCompareTime(position);
    if (!compareRefAudio.paused && Math.abs(compareRefAudio.currentTime - (compareOffset + position)) > .07) {
      try { compareRefAudio.currentTime = compareOffset + position; } catch (error) { /* 等待元数据 */ }
    }
  });
  compareTakeAudio.addEventListener('loadedmetadata', () => {
    if (!take) return;
    if (Number.isFinite(compareTakeAudio.duration) && compareTakeAudio.duration > 0) {
      compareDuration = Math.max(.5, compareTakeAudio.duration - compareLead);
      $('compareTotal').textContent = fmtTenths(compareDuration);
      updateCompareTime(Math.min(compareTime, compareDuration));
      drawCompare();
    }
  });
  compareTakeAudio.addEventListener('ended', () => {
    compareRefAudio.pause();
    compareTime = compareDuration;
    updateCompareTime(compareDuration);
    updateCompareUI();
  });
  compareTakeAudio.addEventListener('error', () => {
    if (!take) return;
    $('compareHint').textContent = '录音干声加载失败，请重新打开这条作品。';
    pauseCompare();
  });
  compareRefAudio.addEventListener('loadedmetadata', () => {
    if (!take) return;
    try { compareRefAudio.currentTime = compareOffset + Math.max(0, compareTakeAudio.currentTime - compareLead); } catch (error) { /* 等待 */ }
  });
  compareRefAudio.addEventListener('error', () => {
    if (!take) return;
    compareMutes.ref = true;
    applyCompareGains();
    $('compareHint').textContent = '原唱参考轨无法加载，已静音参考轨；可单听我的干声。';
  });

  new ResizeObserver(() => {
    if (take && mixTab === 'compare') drawCompare();
  }).observe($('compareLanes'));
  new ResizeObserver(() => {
    if (take && mixTab === 'mix') drawMixTakeWave();
  }).observe($('mixTakeCanvas'));
  new ResizeObserver(drawWaveform).observe($('waveform'));
  new ResizeObserver(() => layoutLyrics()).observe($('lyricLines'));
  new ResizeObserver(() => { drawLyricLane(); positionRecordBar(); }).observe($('lyricLaneWrap'));
  window.addEventListener('resize', positionRecordBar);
}

/* ==========================================================================
   20. 启动
   ========================================================================== */
async function boot() {
  ready = false;
  enhanceAllSelects();
  current = null;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  mixAudio.pause();
  $('connectionError').hidden = true;
  document.body.classList.remove('offline');
  applyTheme(document.documentElement.dataset.theme || store.get('votake-theme') || 'night', false, { persist: false });
  const queryTheme = new URLSearchParams(location.search).get('theme');
  if (THEMES.includes(queryTheme)) applyTheme(queryTheme, false, { persist: false });
  applyLyricSize(document.documentElement.dataset.lyricSize || store.get('votake-lyric-size') || 'm');
  renderMode();
  setVolume(prefs.volume);
  page = routeFromHash();
  const hasPageQuery = PAGES[new URLSearchParams(location.search).get('page')];
  if (!location.hash && !hasPageQuery) window.history.replaceState(null, '', '#/home');
  applyPage();
  try {
    const state = await loadState();
    if (!state) throw new Error('曲库读取失败');
    serverInfo = state;
    connected = true;
    prefs = { ...prefs, ...state.preferences };
    if (Array.isArray(state.jobs) && state.jobs.length) {
      applyServerJobs(state.jobs);
      kickJobs();
    }
    if (!state.gpu_ready) watchGpuReady();
    songs.clear();
    for (const song of state.songs || []) songs.set(song.id, song);
    prefs.queue = [...new Set((prefs.queue || []).filter(id => songs.has(id)))];
    ready = true;
    setVolume(prefs.volume);
    current = null;
    const initialId = songs.has(prefs.current) ? prefs.current : [...songs.keys()][0];
    if (initialId) selectSong(initialId, false, false, { persistCurrent: false });
    else { renderAll(); renderLyrics(); }
    renderServerStatus();
    renderSettings();
    applyPage();
    applyHashPanel();
  } catch (error) {
    connected = false;
    renderServerStatus();
    document.body.classList.add('offline');
    $('connectionError').hidden = false;
    $('connectionError').querySelector('p').textContent = '无法读取曲库：' + error.message;
    toast('本地服务未连接', 'error');
  }
}

/* 兜底日志：个别异步分支没被 guard 包住时，至少能在控制台/日志里看到原因。 */
window.addEventListener('unhandledrejection', event => {
  const reason = event.reason;
  if (reason && (reason.name === 'AbortError' || reason.name === 'NotAllowedError')) return;
  console.error('[Vocal Take] 未处理的异步错误', reason);
});
window.addEventListener('error', event => {
  if (event.target && event.target !== window) return; // 资源加载失败由各元素自己处理
  console.error('[Vocal Take] 页面脚本错误', event.message, event.filename, event.lineno);
});

$$('[data-icon]').forEach(element => {
  if (!element.firstElementChild) element.innerHTML = icon(element.dataset.icon);
});
bindStaticEvents();
applyTheme(document.documentElement.dataset.theme || 'night', false, { persist: false });
applyLyricSize(document.documentElement.dataset.lyricSize || 'm');
setVolume(prefs.volume);
void boot();

