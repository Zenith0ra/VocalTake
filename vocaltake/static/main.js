(function () {
  'use strict';
  const VT = window.VT;

  const ICO = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.5 5h4v14h-4zm7 0h4v14h-4z"/></svg>',
    mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3m-3 0h6"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 5v14M5 12h14"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20h4l10.5-10.5a2.1 2.1 0 00-3-3L5 17v3z"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13a1 1 0 001 1h8a1 1 0 001-1l1-13M9 7V4h6v3"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 13l4 4L19 7"/></svg>',
    warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 3L2 20h20L12 3zm0 6v5m0 3.5v.5"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8v.5"/></svg>',
    vol: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M4 10v4h4l5 4V6l-5 4H4z"/><path d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12"/></svg>',
    mute: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M4 10v4h4l5 4V6l-5 4H4zM16 9l5 6m0-6l-5 6"/></svg>',
    seq: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M4 7h14l-3-3m3 3l-3 3M20 17H6l3 3m-3-3l3-3"/></svg>',
    one: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M4 7h14l-3-3m3 3l-3 3M20 17H6l3 3m-3-3l3-3"/><text x="12" y="14.5" text-anchor="middle" font-size="8" font-weight="900" fill="currentColor" stroke="none">1</text></svg>',
    shuf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M3 7h4l10 10h4m-3-3l3 3-3 3M3 17h4l3-3m4-4l3-3h4m-3-3l3 3-3 3"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><path d="M6 15l6-6 6 6"/></svg>',
    top: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><path d="M5 6h14M12 20V9m-5 5l5-5 5 5"/></svg>',
    sep: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M4 12h4l2-6 4 12 2-6h4"/></svg>',
    stage: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.1 6.2L20 10l-5.9 2.1L12 18.5l-2.1-6.4L4 10l5.9-1.8L12 2z"/></svg>',
    penArt: '<svg class="pl-art" viewBox="0 0 120 120" fill="none"><g transform="rotate(-18 60 60)"><rect x="48" y="14" width="24" height="64" rx="12" fill="var(--pl)" opacity=".85"/><rect x="52" y="18" width="6" height="54" rx="3" fill="#fff" opacity=".55"/><rect x="46" y="74" width="28" height="32" rx="4" fill="var(--panel3)" stroke="var(--line2)" stroke-width="2"/><circle cx="60" cy="88" r="4" fill="var(--pl)"/></g><path d="M24 34l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="var(--pl2)"/><path d="M96 26l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="var(--warn)"/></svg>',
  };

  const SWATCHES = [
    { name: '樱粉', hex: '#ff5fa2' },
    { name: '星蓝', hex: '#3fd7ff' },
    { name: '柠檬', hex: '#ffd23f' },
    { name: '薄荷', hex: '#4cf2b0' },
    { name: '紫罗兰', hex: '#b58cff' },
    { name: '珊瑚', hex: '#ff7a59' },
    { name: '绯红', hex: '#ff4d6d' },
    { name: '冰白', hex: '#d8e4ff' },
  ];

  const LS = {
    get(k, d) { try { const v = localStorage.getItem('vt_c_' + k); return v == null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem('vt_c_' + k, String(v)); } catch {} },
  };

  function buildHTML() {
    return `
<div id="winResizes" hidden>
  <div class="win-resize n" data-edge="n"></div>
  <div class="win-resize s" data-edge="s"></div>
  <div class="win-resize e" data-edge="e"></div>
  <div class="win-resize w" data-edge="w"></div>
  <div class="win-resize ne" data-edge="ne"></div>
  <div class="win-resize nw" data-edge="nw"></div>
  <div class="win-resize se" data-edge="se"></div>
  <div class="win-resize sw" data-edge="sw"></div>
</div>

<div id="shell" hidden>
  <div class="st" id="shDrag"><b>VOCALTAKE</b></div>
  <button id="shMin" title="最小化"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 6h8"/></svg></button>
  <button id="shMax" title="最大化"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="2" y="2" width="8" height="8"/></svg></button>
  <button id="shCls" class="cls" title="关闭"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7"/></svg></button>
</div>

<div id="offline" hidden>
  <i></i>
  <span>与本地服务的连接断了，正在重连…（<b id="retrySec">1</b> 秒）</span>
  <button class="btn xs" id="btnReconn">立即重连</button>
</div>

<header id="top">
  <div class="brand">
    <div class="logo" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.1 6.2L20 10l-5.9 2.1L12 18.5l-2.1-6.4L4 10l5.9-1.8L12 2z"/><rect x="10.6" y="18.2" width="2.8" height="4.2" rx="1"/></svg>
    </div>
    <div><b>VOCALTAKE</b><small>PENLIGHT STAGE</small></div>
  </div>
  <nav id="nav" aria-label="主导航">
    <button class="nv on" data-pg="select"><b>SELECT</b><small>选歌</small></button>
    <button class="nv" data-pg="queue"><b>QUEUE</b><small>点歌台</small><span class="num" id="navQ"></span></button>
    <button class="nv" data-pg="live"><b>LIVE</b><small>演唱</small><i class="dot" id="navRec" hidden></i></button>
    <button class="nv" data-pg="replay"><b>REPLAY</b><small>作品</small><span class="num" id="navTk"></span></button>
    <button class="nv" data-pg="config"><b>CONFIG</b><small>设置</small></button>
  </nav>
  <div id="topR">
    <button class="btn sm pri" id="btnImport" title="导入音频或视频 (Ctrl+O)">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 16V4m0 0l-4 4m4-4l4 4M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3"/></svg>
      <span>导入</span>
    </button>
    <button class="btn sm" id="btnSync" title="同步本地音乐目录">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 12a9 9 0 01-15.4 6.4M3 12a9 9 0 0115.4-6.4M21 5v5h-5M3 19v-5h5"/></svg>
      <span>同步</span>
    </button>
    <button class="btn sm jobbtn" id="btnJobs" title="伴奏分离队列">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 3v3m0 12v3M4.9 4.9l2.1 2.1m10 10l2.1 2.1M3 12h3m12 0h3M4.9 19.1l2.1-2.1m10-10l2.1-2.1"/></svg>
      <span>分离</span>
      <span class="cnt" id="jobCnt" hidden></span>
      <i class="jb-p" id="jobBar" style="--p:0%"></i>
    </button>
  </div>
</header>

<main id="main">
  <section id="pg-select" class="page on">
    <div class="bigword" aria-hidden="true">SELECT</div>
    <div class="sel-head">
      <div class="pt">
        <span class="en">SELECT</span>
        <span class="jp">选歌</span>
      </div>
      <div class="seg" id="selModeSeg">
        <button class="on" data-sm="stage"><b>STAGE</b>舞台轮播</button>
        <button data-sm="lib"><b>LIBRARY</b>全部曲库</button>
      </div>
      <div class="now-card" id="nowCard" title="进入演唱舞台">
        <div class="eq" id="nowEq"><i></i><i></i><i></i></div>
        <div class="m">
          <small>NOW ON STAGE · 点击上台</small>
          <b id="nowTitle">—</b>
          <span class="ln1" id="nowLine">点击播放开始听歌</span>
        </div>
      </div>
    </div>

    <div id="selStage">
      <div class="carousel" id="carousel">
        <button class="car-arr l" id="carPrev" title="上一张封面">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M15 6l-6 6 6 6"/></svg>
        </button>
        <div class="car-track" id="carTrack"></div>
        <button class="car-arr r" id="carNext" title="下一张封面">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M9 6l6 6-6 6"/></svg>
        </button>
      </div>
      <div class="sel-info" id="selInfo"></div>
    </div>

    <div id="selLib" hidden>
      <div id="libSync"></div>
      <div class="lib-tools">
        <div class="srch">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input class="inp" id="libSearch" type="search" placeholder="搜索歌名或歌手… (Ctrl+K)" autocomplete="off">
        </div>
        <div class="seg" id="libFilter">
          <button class="on" data-f="all">全部</button>
          <button data-f="stems">已有伴奏</button>
          <button data-f="lyrics">已有歌词</button>
          <button data-f="mv">有 MV</button>
        </div>
        <select class="inp sm" id="libSort" aria-label="排序方式">
          <option value="added">排序：最新添加</option>
          <option value="title">排序：标题 A-Z</option>
          <option value="artist">排序：歌手 A-Z</option>
        </select>
        <div class="seg" id="libView">
          <button class="on" data-v="grid">卡片</button>
          <button data-v="list">列表</button>
        </div>
      </div>
      <div id="libBatch"></div>
      <div id="libBody"></div>
    </div>
  </section>

  <section id="pg-queue" class="page">
    <div class="bigword" aria-hidden="true">QUEUE</div>
    <div class="pt">
      <span class="en">QUEUE</span>
      <span class="jp">点歌台</span>
      <div class="sp"></div>
      <button class="btn sm" id="qGoSel">去曲库点歌</button>
      <button class="btn sm dgr" id="qClear">清空点歌台</button>
    </div>
    <div id="qNow"></div>
    <div id="qList"></div>
  </section>

  <section id="pg-live" class="page">
    <div class="live-grid">
      <div class="live-main">
        <div class="live-bar" id="liveBar"></div>
        <div class="stage" id="stage">
          <div class="stage-bg" id="stageBg"></div>
          <canvas id="crowd"></canvas>
          <div class="spark" style="left:9%;top:18%;animation-delay:-.8s"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z"/></svg></div>
          <div class="spark" style="right:12%;top:26%;animation-delay:-2.3s"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z"/></svg></div>
          <div class="spark" style="left:22%;bottom:26%;animation-delay:-1.5s;width:10px;height:10px"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z"/></svg></div>
          <div class="stage-tag">
            <b>ON STAGE</b>
            <small id="stageModeLbl">LYRICS</small>
            <span class="rec-pill" id="stageRecPill" hidden>REC 0:00</span>
          </div>
          <div class="stage-song" id="stageSong"></div>
          <div class="lyr-scroll" id="lyrScroll"><div class="lyr-track" id="lyrTrack"></div></div>
          <div class="telop" id="telop" hidden>
            <div class="tp-row r1" id="tp1"></div>
            <div class="tp-row r2" id="tp2"></div>
          </div>
          <div class="stage-ovl" id="stageOvl"></div>
        </div>
        <div class="tl" id="liveTlBox" title="歌词密度 + 波形时间轴（点击跳转）">
          <canvas id="liveTl"></canvas>
          <div class="cur" id="liveTlCur"></div>
          <div class="lbl"><span>LYRICS &amp; WAVE TIMELINE · 点击跳转</span><span id="liveTlTime">0:00 / 0:00</span></div>
        </div>
      </div>
      <aside class="console" id="liveConsole"></aside>
    </div>
  </section>

  <section id="pg-replay" class="page">
    <div class="bigword" aria-hidden="true">REPLAY</div>
    <div id="replayWrap"></div>
  </section>

  <section id="pg-config" class="page">
    <div class="bigword" aria-hidden="true">CONFIG</div>
    <div class="pt">
      <span class="en">CONFIG</span>
      <span class="jp">设置</span>
    </div>
    <div class="cfg" id="cfgGrid"></div>
  </section>
</main>

<footer id="player">
  <div class="pb-song" id="pbSong" title="点击进入演唱页">
    <img id="pbCov" alt="" hidden>
    <div class="m">
      <div class="t" id="pbTitle">未选择曲目</div>
      <div class="a" id="pbArtist">从曲库选一首歌开始</div>
    </div>
  </div>
  <div class="pb-ctrl">
    <button class="pbtn" id="pPrev" title="上一首（播放超 3 秒回到开头）">
      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2.5v12H6zm3.8 6l8.7 6V6z"/></svg>
    </button>
    <button class="pbtn big" id="pPlay" title="播放 / 暂停 (Space)">
      <svg id="pPlayIco" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
    </button>
    <button class="pbtn" id="pNext" title="下一首（从点歌台取出）">
      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M15.5 6H18v12h-2.5zM5.5 18l8.7-6-8.7-6z"/></svg>
    </button>
  </div>
  <div class="pb-wave">
    <span class="tm" id="pCur">0:00</span>
    <div class="wavebox" id="pWaveBox" title="点击波形跳转">
      <canvas id="pWave"></canvas>
      <div class="cur" id="pCurLine"></div>
    </div>
    <span class="tm" id="pDur">0:00</span>
  </div>
  <div class="pb-right">
    <button class="pbtn sm" id="pMode" title="播放模式"></button>
    <button class="tg" id="pAuto" title="播完自动接点歌台下一首"><i></i><span>自动接歌</span></button>
    <button class="pbtn sm" id="pMute" title="静音 (M)"></button>
    <input class="rng vol" id="pVol" type="range" min="0" max="100" value="80" aria-label="音量">
    <button class="btn sm pri golive" id="pGoLive">LIVE 演唱</button>
  </div>
</footer>

<div id="wipe" aria-hidden="true">
  <div class="wp"><div class="s1"></div><div class="s2"></div><div class="s3"></div><div class="s4"><b id="wipeTxt">LIVE</b></div><div class="s5"></div></div>
</div>

<aside id="jobs" aria-label="伴奏分离队列"></aside>
<div id="modals"></div>
<div id="toasts" aria-live="polite"></div>

<div id="drop">
  <div class="dz">
    <div>
      <span class="en">DROP TO STAGE</span>
      <p>松开即可导入音频或 MV 到曲库，并自动开始伴奏分离</p>
    </div>
  </div>
</div>

<input type="file" id="fileIn" multiple accept="audio/*,video/*,.mp3,.m4a,.wav,.flac,.ogg,.opus,.aac,.mp4,.mov,.mkv,.webm" hidden>
`;
  }

  function mount(root) {
      const P = VT.player;
      const R = VT.rec;
      const ST = VT.studio;
      const $ = (s, r = root) => r.querySelector(s);
      const $$ = (s, r = root) => [...r.querySelectorAll(s)];

      root.innerHTML = buildHTML();

      const ui = {
        page: 'select',
        selMode: 'stage', // stage | lib
        carIdx: 0,
        search: '',
        filter: 'all',
        sort: 'added',
        view: 'grid',
        selected: new Set(),
        syncDismissed: false,
        lyrMode: 'orig',   // orig | trans | kana
        lyrStyle: 'scroll', // scroll | telop
        jobsOpen: false,
        theme: LS.get('theme', 'dark'),
        pl: LS.get('pl', '#ff5fa2'),
        lyrSize: LS.get('lyrSize', '1'),
        density: LS.get('density', 'comfy'),
        // 作品台状态（播放时间与播放态由 VT.studio 驱动）
        takeId: null,
        wbView: 'mix', // mix | lanes
        wbInstGain: 100,
        wbVocGain: 110,
        laneMute: { ref: false, me: false },
        laneSolo: { ref: false, me: false },
      };

      let themeColors = { pl: '#ff5fa2', dim: 'rgba(255,255,255,.22)' };
      function refreshThemeColors() {
        const cs = getComputedStyle(document.body);
        themeColors = {
          pl: cs.getPropertyValue('--pl').trim() || ui.pl || '#ff5fa2',
          dim: cs.getPropertyValue('--wave-dim').trim() || 'rgba(255,255,255,.22)',
        };
      }

      function applyPrefs() {
        document.body.dataset.theme = ui.theme;
        document.documentElement.style.setProperty('--pl', ui.pl);
        document.documentElement.style.setProperty('--lyr', ui.lyrSize);
        document.body.classList.toggle('compact', ui.density === 'compact');
        LS.set('theme', ui.theme);
        LS.set('pl', ui.pl);
        LS.set('lyrSize', ui.lyrSize);
        LS.set('density', ui.density);
        refreshThemeColors();
      }
      applyPrefs();

      const getCover = (s) => (s ? VT.cover(s) : '');
      const fmtKey = (k) => (!k ? '原调' : (k > 0 ? '+' + k : '' + k) + ' 半音');
      const fmtDate = (ts) => {
        if (!ts) return '—';
        const d = new Date(ts * 1000);
        return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      };
      const setRangeBg = (el) => {
        if (!el) return;
        const min = +el.min || 0, max = +el.max || 100, val = +el.value || 0;
        const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
        el.style.setProperty('--v', pct.toFixed(1) + '%');
      };
      const clearCanvas = (cv) => {
        if (!cv) return;
        const g = cv.getContext('2d');
        if (g) g.clearRect(0, 0, cv.width, cv.height);
      };

      /* ================= 歌词缓存 ================= */
      let lyrCache = { sid: null, ver: -1, lines: [], raw: null, hasTrans: false, hasKana: false };
      function currentLyrics() {
        const s = P.song;
        if (!s) return { lines: [], raw: null, hasTrans: false, hasKana: false };
        if (lyrCache.sid === s.id && lyrCache.ver === VT.lyricsVersion) return lyrCache;
        const raw = VT.getLyrics(s.id);
        const lines = raw.lrc ? VT.parseLRC(raw.lrc, raw.translation, raw.kana) : [];
        const hasTrans = lines.some((l) => l.trans);
        const hasKana = lines.some((l) => l.kana);
        lyrCache = { sid: s.id, ver: VT.lyricsVersion, lines, raw, hasTrans, hasKana };
        if (ui.lyrMode === 'trans' && !hasTrans) ui.lyrMode = 'orig';
        if (ui.lyrMode === 'kana' && !hasKana) ui.lyrMode = 'orig';
        return lyrCache;
      }

      /* ================= 切页与转场 ================= */
      let wipeTimer = null;
      function goPage(pg, withWipe = true) {
        if (pg === ui.page) return;
        const names = { select: 'SELECT', queue: 'QUEUE', live: 'LIVE', replay: 'REPLAY', config: 'CONFIG' };
        if (withWipe) {
          const w = $('#wipe');
          $('#wipeTxt').textContent = names[pg] || pg.toUpperCase();
          w.classList.remove('run');
          void w.offsetWidth;
          w.classList.add('run');
          clearTimeout(wipeTimer);
          wipeTimer = setTimeout(() => w.classList.remove('run'), 780);
        }
        if (ui.page === 'live' && pg !== 'live') {
          P.bindVideo(null);
        }
        if (ui.page === 'replay' && pg !== 'replay') {
          ST.close();
          ui.takeId = null;
        }
        ui.page = pg;
        $$('.page').forEach((p) => p.classList.toggle('on', p.id === 'pg-' + pg));
        $$('#nav .nv').forEach((b) => b.classList.toggle('on', b.dataset.pg === pg));
        $('#main').scrollTop = 0;
        renderAll();
        if (pg === 'config') {
          VT.refreshState(true);
          VT.api('/api/separation/status').then((st) => { Object.assign(VT.sep, st); renderConfig(); }).catch(() => {});
        }
      }

      $$('#nav .nv').forEach((b) => b.addEventListener('click', () => goPage(b.dataset.pg)));
      $('#pGoLive').addEventListener('click', () => goPage('live'));
      $('#pbSong').addEventListener('click', () => goPage('live'));
      $('#nowCard').addEventListener('click', () => goPage('live'));

      /* ================= 窗口外壳 / 无边框缩放 / 断线 ================= */
      $('#shell').addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target.closest('button') || !VT.shell.available) return;
        VT.shell.call('window_drag');
      });
      $('#shell').addEventListener('dblclick', (e) => {
        if (e.target.closest('button') || !VT.shell.available) return;
        VT.shell.call('window_toggle_maximize');
      });
      $$('#winResizes .win-resize').forEach((el) => {
        el.addEventListener('pointerdown', (e) => {
          if (e.button !== 0 || !VT.shell.available) return;
          e.preventDefault();
          VT.shell.call('window_resize', el.dataset.edge);
        });
      });
      $('#shMin').addEventListener('click', (e) => { e.stopPropagation(); VT.shell.call('window_minimize'); });
      $('#shMax').addEventListener('click', (e) => { e.stopPropagation(); VT.shell.call('window_toggle_maximize'); });
      $('#shCls').addEventListener('click', (e) => { e.stopPropagation(); VT.shell.call('window_close'); });
      $('#btnReconn').onclick = () => { VT.refreshState(true); };
      VT.on('offline', (v) => { $('#offline').hidden = !v; });
      VT.on('shell', () => renderShell());

      /* ================= 顶栏操作 ================= */
      $('#btnImport').onclick = () => $('#fileIn').click();
      $('#fileIn').onchange = (e) => {
        if (e.target.files?.length) VT.lib.import(e.target.files);
        e.target.value = '';
      };
      $('#btnSync').onclick = () => {
        ui.syncDismissed = false;
        if (ui.page !== 'select') goPage('select', false);
        ui.selMode = 'lib';
        VT.startSync();
      };
      $('#btnJobs').onclick = () => {
        ui.jobsOpen = !ui.jobsOpen;
        $('#jobs').classList.toggle('open', ui.jobsOpen);
        renderJobs();
      };

      /* ================= SELECT 页面交互 ================= */
      $$('#selModeSeg button').forEach((b) => b.addEventListener('click', () => {
        ui.selMode = b.dataset.sm;
        renderSelect();
      }));
      $('#carPrev').onclick = () => stepCarousel(-1);
      $('#carNext').onclick = () => stepCarousel(1);
      function stepCarousel(d) {
        const n = VT.songs.length;
        if (!n) return;
        ui.carIdx = (ui.carIdx + d + n) % n;
        renderCarousel();
      }
      $('#libSearch').addEventListener('input', (e) => { ui.search = e.target.value.trim(); renderLibrary(); });
      $$('#libFilter button').forEach((b) => b.addEventListener('click', () => {
        ui.filter = b.dataset.f;
        $$('#libFilter button').forEach((x) => x.classList.toggle('on', x === b));
        renderLibrary();
      }));
      $('#libSort').addEventListener('change', (e) => { ui.sort = e.target.value; renderLibrary(); });
      $$('#libView button').forEach((b) => b.addEventListener('click', () => {
        ui.view = b.dataset.v;
        $$('#libView button').forEach((x) => x.classList.toggle('on', x === b));
        renderLibrary();
      }));

      function filteredSongs() {
        const q = ui.search.toLowerCase();
        const list = VT.songs.filter((s) => {
          const title = (s.title || '').toLowerCase();
          const artist = (s.artist || '').toLowerCase();
          if (q && !title.includes(q) && !artist.includes(q)) return false;
          if (ui.filter === 'stems' && !s.has_stems) return false;
          if (ui.filter === 'lyrics' && !s.has_lyrics) return false;
          if (ui.filter === 'mv' && !s.has_video) return false;
          return true;
        });
        if (ui.sort === 'title') list.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'zh-CN'));
        else if (ui.sort === 'artist') list.sort((a, b) => (a.artist || '').localeCompare(b.artist || '', 'zh-CN'));
        else list.sort((a, b) => (b.added || 0) - (a.added || 0));
        return list;
      }

      function songBadges(s, compact) {
        const j = VT.jobs.of(s.id);
        const takesLen = (s.takes || []).length;
        let h = '<div class="badges">';
        if (j) h += `<span class="bd bd-job" style="--p:${Math.round(j.pct || 0)}%">SEP <small>${Math.round(j.pct || 0)}%</small></span>`;
        else h += s.has_stems ? '<span class="bd bd-inst">INST <small>伴奏</small></span>' : '<span class="bd off">NO INST</span>';
        if (s.has_lyrics) h += '<span class="bd bd-lrc">LRC <small>歌词</small></span>';
        else if (!compact) h += '<span class="bd off">NO LRC</span>';
        if (s.has_video) h += '<span class="bd bd-mv">MV</span>';
        if (takesLen) h += `<span class="bd bd-take">TAKE <small>${takesLen}</small></span>`;
        return h + '</div>';
      }

      function renderSelect() {
        $$('#selModeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.sm === ui.selMode));
        $('#selStage').hidden = ui.selMode !== 'stage';
        $('#selLib').hidden = ui.selMode !== 'lib';
        $('#nowEq').classList.toggle('on', P.playing);
        $('#nowTitle').textContent = P.song ? `${P.song.title}${P.song.artist ? ' · ' + P.song.artist : ''}` : '暂无播放曲目';
        if (!P.song) $('#nowLine').textContent = VT.songs.length ? '点击下方曲目开始听歌' : '曲库为空 · 点击右上角导入歌曲';
        if (ui.selMode === 'stage') renderCarousel();
        else renderLibrary();
      }

      function renderCarousel() {
        const songs = VT.songs;
        const track = $('#carTrack'), info = $('#selInfo');
        const prevBtn = $('#carPrev'), nextBtn = $('#carNext');
        if (!songs.length) {
          prevBtn.hidden = true;
          nextBtn.hidden = true;
          track.innerHTML = '';
          info.innerHTML = `<div class="empty">${ICO.penArt}<div class="en">EMPTY STAGE</div><p>曲库里还没有歌，拖入音频/MV 文件或点击下方按钮导入歌曲吧</p><div class="sel-acts"><button class="btn lg pri" id="carEmptyImport">导入歌曲</button><button class="btn lg" id="carEmptySync">同步本地目录</button></div></div>`;
          $('#carEmptyImport').onclick = () => $('#fileIn').click();
          $('#carEmptySync').onclick = () => { ui.syncDismissed = false; ui.selMode = 'lib'; VT.startSync(); };
          return;
        }
        prevBtn.hidden = songs.length <= 1;
        nextBtn.hidden = songs.length <= 1;
        if (ui.carIdx >= songs.length) ui.carIdx = 0;
        const n = songs.length, cur = songs[ui.carIdx];
        const carSig = `${ui.carIdx}|${n}|${cur.id}|${cur.title}|${cur.artist}|${cur.has_stems}|${cur.has_lyrics}|${cur.has_video}|${(cur.takes || []).length}|${P.song?.id || ''}|${P.playing}|${P.locked}|${VT.jobs.of(cur.id)?.pct || 0}`;
        if (track.dataset.sig === carSig) return;
        track.dataset.sig = carSig;
        const items = [];
        for (let i = 0; i < n; i++) {
          let off = i - ui.carIdx;
          if (off > n / 2) off -= n;
          if (off < -n / 2) off += n;
          if (Math.abs(off) > 3) continue;
          const s = songs[i];
          const isOn = off === 0;
          const isPlaying = P.song?.id === s.id && P.playing;
          const tx = off * 215 + (off > 0 ? 40 : off < 0 ? -40 : 0);
          const tz = -Math.abs(off) * 145;
          const ry = -off * 24;
          const sc = isOn ? 1 : Math.max(0.68, 0.9 - Math.abs(off) * 0.08);
          const op = isOn ? 1 : Math.max(0.28, 0.92 - Math.abs(off) * 0.22);
          const zi = 20 - Math.abs(off);
          items.push(`<div class="jk3${isOn ? ' on' : ''}${isPlaying ? ' playing' : ''}" data-i="${i}" style="z-index:${zi};opacity:${op};transform:translate(-50%,-50%) translateX(${tx}px) translateZ(${tz}px) rotateY(${ry}deg) scale(${sc})">
            <div class="disc"><i></i></div>
            <div class="jk-face"><img src="${getCover(s)}" loading="lazy" decoding="async" alt=""><div class="gl"></div></div>
            <div class="rib">NOW PLAYING</div>
            <div class="hov"><span>${isPlaying ? ICO.pause : ICO.play}</span></div>
          </div>`);
        }
        track.innerHTML = items.join('');
        $$('.jk3', track).forEach((el) => el.addEventListener('click', () => {
          const idx = +el.dataset.i;
          if (idx !== ui.carIdx) { ui.carIdx = idx; renderCarousel(); return; }
          const s = songs[idx];
          if (!s) return;
          if (P.song?.id === s.id) P.toggle();
          else P.load(s.id, true);
        }));

        const isCur = P.song?.id === cur.id;
        const job = VT.jobs.of(cur.id);
        const locked = P.locked;
        info.innerHTML = `
          <div class="sel-no">STAGE ${String(ui.carIdx + 1).padStart(2, '0')} / ${String(n).padStart(2, '0')}</div>
          <div class="sel-title">${VT.esc(cur.title)}</div>
          <div class="sel-art">${VT.esc(cur.artist || '未知歌手')} <span class="tm">${VT.fmt(cur.duration)}</span></div>
          ${songBadges(cur, false)}
          <div class="sel-acts">
            <button class="btn lg pri" id="carSing" ${locked && !isCur ? 'disabled' : ''}>${ICO.stage}<span>${isCur ? '回到演唱舞台' : '上台演唱'}</span></button>
            <button class="btn lg" id="carPlay" ${locked ? 'disabled' : ''}>${isCur && P.playing ? ICO.pause : ICO.play}<span>${isCur && P.playing ? '暂停' : '播放听歌'}</span></button>
            <button class="btn" id="carQueue">${ICO.plus}<span>加入点歌台</span></button>
            ${!cur.has_stems && !job ? `<button class="btn" id="carSep" ${locked ? 'disabled' : ''}>${ICO.sep}<span>分离伴奏</span></button>` : ''}
            <button class="btn ic" id="carEdit" title="编辑曲目信息">${ICO.edit}</button>
          </div>`;
        $('#carSing').onclick = () => { if (!isCur) P.load(cur.id, true); goPage('live'); };
        $('#carPlay').onclick = () => { if (isCur) P.toggle(); else P.load(cur.id, true); };
        $('#carQueue').onclick = () => VT.queue.add(cur.id);
        if ($('#carSep')) $('#carSep').onclick = () => VT.jobs.separate(cur.id);
        $('#carEdit').onclick = () => openEditSongModal(cur);
      }

      function renderLibrary() {
        const S = VT.sync;
        const syncBox = $('#libSync');
        if (S.status === 'running' || (S.done > 0 && !ui.syncDismissed)) {
          const pct = S.total ? Math.round((S.done / S.total) * 100) : 0;
          syncBox.innerHTML = `<div class="pnl sync-box">
            <div class="ph"><span class="en">SYNC</span><span class="zh">${VT.esc(S.message || '同步中…')} (${S.done}/${S.total})</span><div class="sp"></div>${S.status !== 'running' ? '<button class="btn xs" id="closeSync">收起</button>' : '<span class="spin"></span>'}</div>
            <div class="bar"><i style="--p:${pct}%"></i></div>
            <div class="note">新增 <b>${S.added}</b> · 更新 <b>${S.updated}</b> · 跳过 <b>${S.skipped}</b>${S.failed ? ` · <strong style="color:var(--danger)">失败 ${S.failed}</strong>` : ''}</div>
            ${S.errors?.length ? `<ul>${S.errors.map((e) => `<li>${VT.esc(e)}</li>`).join('')}</ul>` : ''}
          </div>`;
          if ($('#closeSync')) $('#closeSync').onclick = () => { ui.syncDismissed = true; renderLibrary(); };
        } else syncBox.innerHTML = '';

        const list = filteredSongs();
        const validIds = new Set(VT.songs.map((s) => s.id));
        for (const id of [...ui.selected]) if (!validIds.has(id)) ui.selected.delete(id);

        const batch = $('#libBatch');
        if (ui.view === 'list' && ui.selected.size > 0) {
          batch.innerHTML = `<div class="batch">
            <b>SELECTED ${ui.selected.size}</b>
            <button class="btn sm pri" id="bQueue">加入点歌台</button>
            <button class="btn sm" id="bSep" ${P.locked ? 'disabled' : ''}>批量分离伴奏</button>
            <button class="btn sm dgr" id="bDel">批量删除</button>
            <div class="sp"></div>
            <button class="btn xs" id="bClr">取消选择</button>
          </div>`;
          $('#bQueue').onclick = () => { [...ui.selected].forEach((id) => VT.queue.add(id)); ui.selected.clear(); renderLibrary(); };
          $('#bSep').onclick = () => { VT.jobs.batch([...ui.selected]); ui.selected.clear(); renderLibrary(); };
          $('#bDel').onclick = () => VT.lib.remove([...ui.selected]).then(() => { ui.selected.clear(); renderLibrary(); });
          $('#bClr').onclick = () => { ui.selected.clear(); renderLibrary(); };
        } else batch.innerHTML = '';

        const body = $('#libBody');
        if (!list.length) {
          const filtering = ui.search || ui.filter !== 'all';
          body.innerHTML = `<div class="empty">${ICO.penArt}<div class="en">${filtering ? 'NO MATCHING TRACKS' : 'EMPTY LIBRARY'}</div><p>${filtering ? '没有找到符合条件的曲目，换个关键词或筛选试试' : '曲库还是空的，拖入音频文件或点击下方导入歌曲吧'}</p><button class="btn pri" id="libReset">${filtering ? '重置筛选' : '导入歌曲'}</button></div>`;
          $('#libReset').onclick = () => {
            if (filtering) {
              ui.search = ''; ui.filter = 'all'; $('#libSearch').value = '';
              $$('#libFilter button').forEach((x) => x.classList.toggle('on', x.dataset.f === 'all'));
              renderLibrary();
            } else $('#fileIn').click();
          };
          return;
        }

        if (ui.view === 'grid') {
          body.innerHTML = `<div class="grid">${list.map((s) => {
            const isCur = P.song?.id === s.id;
            const job = VT.jobs.of(s.id);
            return `<article class="card" data-id="${s.id}">
              <div class="jk">
                <img src="${getCover(s)}" loading="lazy" decoding="async" alt="">
                ${isCur ? `<span class="nowtag">${P.playing ? 'PLAYING' : 'PAUSED'}</span>` : ''}
                ${job ? `<div class="jobtag">${VT.esc(job.msg || '分离中')} · ${Math.round(job.pct || 0)}%<div class="pbar"><i style="--p:${Math.round(job.pct || 0)}%"></i></div></div>` : ''}
                <div class="jk-acts">
                  <button class="btn sm pri" data-act="play" ${P.locked ? 'disabled' : ''}>${isCur && P.playing ? ICO.pause : ICO.play}</button>
                  <button class="btn sm" data-act="live" ${P.locked && !isCur ? 'disabled' : ''}>演唱</button>
                  <button class="btn sm ic" data-act="q" title="加入点歌台">${ICO.plus}</button>
                </div>
              </div>
              <div class="c-t" title="${VT.esc(s.title)}">${VT.esc(s.title)}</div>
              <div class="c-a">${VT.esc(s.artist || '未知歌手')} · ${VT.fmt(s.duration)}</div>
              ${songBadges(s, true)}
              <div class="c-ops">
                ${!s.has_stems && !job ? `<button class="btn xs" data-act="sep" ${P.locked ? 'disabled' : ''}>分离</button>` : ''}
                <button class="btn xs ic" data-act="edit" title="编辑">${ICO.edit}</button>
                <button class="btn xs ic dgr" data-act="del" title="删除">${ICO.trash}</button>
              </div>
            </article>`;
          }).join('')}</div>`;
          bindLibActions(body);
        } else {
          const allSel = list.length > 0 && list.every((s) => ui.selected.has(s.id));
          const someSel = list.some((s) => ui.selected.has(s.id)) && !allSel;
          body.innerHTML = `<table class="lst">
            <colgroup><col style="width:42px"><col><col style="width:230px"><col class="c-takes" style="width:74px"><col class="c-dur" style="width:64px"><col style="width:190px"></colgroup>
            <thead><tr><th><input type="checkbox" id="chkAll" aria-label="全选"></th><th>曲目 / 歌手</th><th>音轨状态</th><th class="c-takes">作品</th><th class="c-dur">时长</th><th style="text-align:right">操作</th></tr></thead>
            <tbody>${list.map((s) => {
              const isCur = P.song?.id === s.id;
              const job = VT.jobs.of(s.id);
              const sel = ui.selected.has(s.id);
              const tLen = (s.takes || []).length;
              return `<tr class="${sel ? 'sel' : ''} ${isCur ? 'cur' : ''}" data-id="${s.id}">
                <td><input type="checkbox" class="chkRow" ${sel ? 'checked' : ''} aria-label="选择 ${VT.esc(s.title)}"></td>
                <td><div class="ti"><img src="${getCover(s)}" loading="lazy" decoding="async" alt=""><div><b>${VT.esc(s.title)}</b><small>${VT.esc(s.artist || '未知歌手')}</small></div></div></td>
                <td>${songBadges(s, true)}</td>
                <td class="c-takes muted">${tLen ? tLen + ' 条' : '—'}</td>
                <td class="c-dur tm">${VT.fmt(s.duration)}</td>
                <td><div class="ops">
                  <button class="btn xs pri ic" data-act="play" title="播放/暂停" ${P.locked ? 'disabled' : ''}>${isCur && P.playing ? ICO.pause : ICO.play}</button>
                  <button class="btn xs" data-act="live" ${P.locked && !isCur ? 'disabled' : ''}>演唱</button>
                  <button class="btn xs ic" data-act="q" title="加入点歌台">${ICO.plus}</button>
                  ${!s.has_stems && !job ? `<button class="btn xs ic" data-act="sep" title="分离伴奏" ${P.locked ? 'disabled' : ''}>${ICO.sep}</button>` : ''}
                  <button class="btn xs ic" data-act="edit" title="编辑">${ICO.edit}</button>
                  <button class="btn xs ic dgr" data-act="del" title="删除">${ICO.trash}</button>
                </div></td>
              </tr>`;
            }).join('')}</tbody>
          </table>`;
          const chkAll = $('#chkAll', body);
          chkAll.checked = allSel;
          chkAll.indeterminate = someSel;
          chkAll.onchange = () => {
            if (chkAll.checked) list.forEach((s) => ui.selected.add(s.id));
            else list.forEach((s) => ui.selected.delete(s.id));
            renderLibrary();
          };
          $$('.chkRow', body).forEach((c) => {
            c.onchange = () => {
              const id = c.closest('tr').dataset.id;
              if (c.checked) ui.selected.add(id); else ui.selected.delete(id);
              renderLibrary();
            };
          });
          bindLibActions(body);
        }
      }

      function bindLibActions(container) {
        $$('[data-act]', container).forEach((btn) => btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const id = btn.closest('[data-id]').dataset.id;
          const s = VT.song(id); if (!s) return;
          const act = btn.dataset.act;
          if (act === 'play') { if (P.song?.id === id) P.toggle(); else P.load(id, true); }
          else if (act === 'live') { if (P.song?.id !== id) P.load(id, true); goPage('live'); }
          else if (act === 'q') VT.queue.add(id);
          else if (act === 'sep') VT.jobs.separate(id);
          else if (act === 'edit') openEditSongModal(s);
          else if (act === 'del') VT.lib.remove(id);
        }));
      }

      /* ================= QUEUE 点歌台 ================= */
      $('#qGoSel').onclick = () => { ui.selMode = 'lib'; goPage('select'); };
      $('#qClear').onclick = () => VT.queue.clear();

      function renderQueue() {
        const qNow = $('#qNow'), qList = $('#qList');
        $('#qClear').disabled = VT.queue.list.length === 0;
        if (P.song) {
          qNow.innerHTML = `<div class="pnl q-now">
            <img src="${getCover(P.song)}" alt="">
            <div class="m">
              <div class="k">ON STAGE · ${P.playing ? '正在播放' : '已暂停'}</div>
              <h3>${VT.esc(P.song.title)}</h3>
              <div class="muted">${VT.esc(P.song.artist || '未知歌手')} · ${VT.fmt(P.song.duration)}</div>
            </div>
            <div class="sp"></div>
            <button class="btn pri" id="qnLive">${ICO.stage}<span>进入演唱舞台</span></button>
            <div class="stripes" aria-hidden="true"></div>
          </div>`;
          $('#qnLive').onclick = () => goPage('live');
        } else qNow.innerHTML = '';

        const list = VT.queue.list;
        if (!list.length) {
          qList.innerHTML = `<div class="empty">${ICO.penArt}<div class="en">SETLIST EMPTY</div><p>点歌台空空如也，去曲库挑几首今晚想唱的歌吧</p><button class="btn pri" id="qEmpGo">去曲库点歌</button></div>`;
          $('#qEmpGo').onclick = () => { ui.selMode = 'lib'; goPage('select'); };
          return;
        }
        qList.innerHTML = `<div class="q-list">${list.map((s, i) => {
          const isCur = P.song?.id === s.id;
          return `<div class="q-row${isCur ? ' cur' : ''}${P.locked ? ' locked' : ''}" data-id="${s.id}">
            <div class="no">${String(i + 1).padStart(2, '0')}</div>
            <img src="${getCover(s)}" loading="lazy" decoding="async" alt="">
            <div class="m"><b>${VT.esc(s.title)}</b><small>${VT.esc(s.artist || '未知歌手')}</small></div>
            <div class="tags">
              ${isCur ? `<span class="tag pl">${P.playing ? '正在播放' : '当前曲目'}</span>` : ''}
              ${s.has_stems ? '<span class="tag">已有伴奏</span>' : '<span class="tag">未分离</span>'}
            </div>
            <div class="tm">${VT.fmt(s.duration)}</div>
            <div class="ops">
              <button class="btn xs ic" data-qa="up" title="上移一位" ${i === 0 ? 'disabled' : ''}>${ICO.up}</button>
              <button class="btn xs ic" data-qa="top" title="置顶" ${i === 0 ? 'disabled' : ''}>${ICO.top}</button>
              <button class="btn xs ic dgr" data-qa="rm" title="移出点歌台">${ICO.x}</button>
            </div>
          </div>`;
        }).join('')}</div>`;
        $$('.q-row', qList).forEach((row) => {
          row.addEventListener('click', () => {
            if (P.locked) return VT.toast('录音中不能切歌', 'err');
            P.load(row.dataset.id, true);
          });
          $$('[data-qa]', row).forEach((b) => b.addEventListener('click', (e) => {
            e.stopPropagation();
            const id = row.dataset.id, a = b.dataset.qa;
            if (a === 'up') VT.queue.up(id);
            else if (a === 'top') VT.queue.top(id);
            else if (a === 'rm') VT.queue.remove(id);
          }));
        });
      }

      /* ================= LIVE 演唱舞台 ================= */
      let lastBuiltLyrKey = '';
      let lastCurLineIdx = -999;

      function renderLive() {
        const s = P.song;
        const lyr = currentLyrics();
        const offMs = s ? (s.lyrics_offset || 0) : 0;
        const offSec = offMs / 1000;
        const offTxt = (offSec >= 0 ? '+' : '') + offSec.toFixed(1) + 's';

        const bar = $('#liveBar');
        const srcInfo = lyr.raw?.source;
        const lyrBadge = !s ? '' : (
          srcInfo?.kind === 'local'
            ? `<span class="lyr-st local" title="本地同步：${VT.esc(srcInfo.name || '')}"><i></i>本地同步 · ${VT.esc(srcInfo.name || '')}${srcInfo.word ? ' · 逐字' : ''}</span>`
            : (lyr.lines.length
              ? `<span class="lyr-st saved" title="已保存歌词"><i></i>已匹配歌词${srcInfo?.word ? ' · 逐字' : ''}</span>`
              : `<span class="lyr-st" title="尚未匹配或同步歌词"><i></i>未同步歌词</span>`)
        );
        const barSig = `${s?.id || ''}|${s?.title || ''}|${s?.artist || ''}|${lyr.lines.length}|${lyr.hasTrans}|${lyr.hasKana}|${ui.lyrMode}|${ui.lyrStyle}|${!!s?.has_video}|${P.view}|${offMs}|${srcInfo?.kind || ''}|${srcInfo?.name || ''}`;
        if (bar.dataset.sig !== barSig) {
          bar.dataset.sig = barSig;
          bar.innerHTML = `
          <div class="lb-t"><span class="en">LIVE</span><div><b>${VT.esc(s ? s.title : '未选择曲目')}</b><small>${VT.esc(s ? (s.artist || '未知歌手') : '请先从曲库选歌')}</small></div></div>
          ${s && lyr.lines.length ? `
            <div class="seg" id="lyrModeSeg">
              <button class="${ui.lyrMode === 'orig' ? 'on' : ''}" data-lm="orig">原文</button>
              ${lyr.hasTrans ? `<button class="${ui.lyrMode === 'trans' ? 'on' : ''}" data-lm="trans">原文+译文</button>` : ''}
              ${lyr.hasKana ? `<button class="${ui.lyrMode === 'kana' ? 'on' : ''}" data-lm="kana">原文+假名</button>` : ''}
            </div>
            <div class="seg" id="lyrStyleSeg">
              <button class="${ui.lyrStyle === 'scroll' ? 'on' : ''}" data-ls="scroll">滚动</button>
              <button class="${ui.lyrStyle === 'telop' ? 'on' : ''}" data-ls="telop">双行テロップ</button>
            </div>` : ''}
          ${s && s.has_video ? `
            <div class="seg" id="mvSeg">
              <button class="${P.view === 'lyrics' ? 'on' : ''}" data-vw="lyrics">舞台</button>
              <button class="${P.view === 'mv' ? 'on' : ''}" data-vw="mv">MV</button>
            </div>` : ''}
          <div class="sp"></div>
          ${lyrBadge}
          ${s ? `<span class="offpill${offMs ? ' nz' : ''}" id="barOff">偏移 ${offTxt}</span>` : ''}
          ${s ? `<button class="btn sm" id="btnLyrSearch">歌词库</button><button class="btn sm" id="btnLyrEdit">编辑 LRC</button>` : ''}`;

          $$('#lyrModeSeg button', bar).forEach((b) => { b.onclick = () => { ui.lyrMode = b.dataset.lm; lastBuiltLyrKey = ''; renderLive(); }; });
          $$('#lyrStyleSeg button', bar).forEach((b) => { b.onclick = () => { ui.lyrStyle = b.dataset.ls; renderLive(); }; });
          $$('#mvSeg button', bar).forEach((b) => {
            b.onclick = () => {
              P.view = b.dataset.vw;
              if (P.view !== 'mv') P.bindVideo(null);
              VT.changed();
            };
          });
          if ($('#btnLyrSearch')) $('#btnLyrSearch').onclick = () => openLyricsSearchModal(s);
          if ($('#btnLyrEdit')) $('#btnLyrEdit').onclick = () => openLyricsEditModal(s);
        }

        const isMv = !!(P.view === 'mv' && s && s.has_video);
        const stage = $('#stage');
        stage.classList.toggle('recording', R.state === 'recording');
        stage.classList.toggle('arming', ['mic', 'track', 'countdown'].includes(R.state));
        stage.classList.toggle('telop-on', ui.lyrStyle === 'telop');
        stage.classList.toggle('mv-on', isMv);
        $('#stageModeLbl').textContent = isMv ? 'MV STAGE' : (ui.lyrStyle === 'telop' ? 'KTV TELOP' : 'SCROLL LYRICS');
        $('#stageRecPill').hidden = R.state !== 'recording';
        $('#stageSong').innerHTML = s ? `<b>${VT.esc(s.title)}</b><small>${VT.esc(s.artist || '未知歌手')}</small>` : '';

        // 舞台背景（聚光灯 vs 真实 MV <video>）
        const bg = $('#stageBg');
        const bgKey = isMv ? `mv:${s.id}:${s.video_revision || 0}` : 'stage';
        if (bg.dataset.k !== bgKey) {
          bg.dataset.k = bgKey;
          if (isMv) {
            bg.innerHTML = '<video class="mv-video" playsinline muted></video><div class="scan"></div><div class="mvb">MV</div>';
          } else {
            P.bindVideo(null);
            bg.innerHTML = '<div class="beam b1"></div><div class="beam b2"></div><div class="beam b3"></div><div class="floor"></div>';
          }
        }
        if (isMv) {
          const vid = $('video.mv-video', bg);
          if (vid) P.bindVideo(vid);
        } else {
          P.bindVideo(null);
        }

        // 歌词 DOM 构建（播放 MV 时隐藏歌词，专注画面）
        const showScroll = !!(s && !isMv && lyr.lines.length && ui.lyrStyle === 'scroll');
        const showTelop = !!(s && !isMv && lyr.lines.length && ui.lyrStyle === 'telop');
        $('#lyrScroll').hidden = !showScroll;
        $('#telop').hidden = !showTelop;
        const lyrKey = `${s?.id || ''}|${VT.lyricsVersion}|${ui.lyrMode}`;
        if (showScroll && lastBuiltLyrKey !== lyrKey) {
          lastBuiltLyrKey = lyrKey;
          lastCurLineIdx = -999;
          $('#lyrTrack').innerHTML = lyr.lines.map((l, i) => `
            <div class="ln" data-i="${i}">
              ${ui.lyrMode === 'kana' && l.kana ? `<div class="kana">${VT.esc(l.kana)}</div>` : ''}
              <div class="o">${VT.esc(l.text)}</div>
              ${ui.lyrMode === 'trans' && l.trans ? `<div class="tr">${VT.esc(l.trans)}</div>` : ''}
            </div>`).join('');
          $$('#lyrTrack .ln').forEach((el) => {
            el.onclick = () => {
              if (P.locked) return VT.toast('录音中不能跳转', 'err');
              const line = lyr.lines[+el.dataset.i];
              if (line) P.seek(Math.max(0, line.t - ((s.lyrics_offset || 0) / 1000)));
            };
          });
        } else if (!showScroll && !s) {
          lastBuiltLyrKey = '';
          $('#lyrTrack').innerHTML = '';
        }

        // 舞台浮层
        const ovl = $('#stageOvl');
        let pills = '';
        if (P.loading) pills += '<div class="pill"><span class="spin"></span>正在切换音轨 / 变调…</div>';
        if (R.punch && R.busy) pills += `<div class="pill pl">片段重录区段 ${VT.fmt(R.punch.start)} — ${VT.fmt(R.punch.end)}</div>`;
        if (R.state === 'recording') pills += '<div class="pill">录音中</div>';
        let card = '';
        if (!s) {
          card = `<div class="ovl-card"><span class="en">READY FOR STAGE</span><p>${VT.songs.length ? '还没有选择曲目，去选歌台挑一首吧' : '曲库里还没有歌曲，先导入几首喜欢的歌吧'}</p><div style="display:flex;gap:8px;margin-top:4px">${VT.songs.length ? '<button class="btn pri" id="ovlGoSel">去选歌</button>' : ''}<button class="btn ${VT.songs.length ? '' : 'pri'}" id="ovlImport">导入歌曲</button></div></div>`;
        } else if (!lyr.lines.length && !isMv) {
          card = `<div class="ovl-card"><span class="en">NO LYRICS</span><p>《${VT.esc(s.title)}》暂无歌词，可以在线搜索匹配或手动粘贴 LRC</p><div style="display:flex;gap:8px;margin-top:4px"><button class="btn pri" id="ovlSearch">在线搜词</button><button class="btn" id="ovlEdit">手动编辑 LRC</button></div></div>`;
        }
        let cd = '';
        if (R.state === 'countdown') {
          cd = `<div class="cdown"><b>${R.count}</b><span>READY TO SING</span><button class="btn sm" id="cdCancel">取消录音 (Esc)</button></div>`;
        }
        ovl.innerHTML = `${pills ? `<div class="pills">${pills}</div>` : ''}${card}${cd}`;
        if ($('#ovlGoSel')) $('#ovlGoSel').onclick = () => goPage('select');
        if ($('#ovlImport')) $('#ovlImport').onclick = () => $('#fileIn').click();
        if ($('#ovlSearch')) $('#ovlSearch').onclick = () => openLyricsSearchModal(s);
        if ($('#ovlEdit')) $('#ovlEdit').onclick = () => openLyricsEditModal(s);
        if ($('#cdCancel')) $('#cdCancel').onclick = () => R.cancel();

        $('#liveTlBox').classList.toggle('locked', P.locked);
        renderLiveConsole();
        updateLiveTick();
      }

      function renderLiveConsole() {
        const s = P.song;
        const con = $('#liveConsole');
        const sig = `${s?.id || ''}|${s?.has_stems}|${s?.lyrics_offset || 0}|${R.state}|${R.count}|${R.mic || ''}|${R.devices.length}|${R.monitor}|${P.loading}|${P.stem}|${P.key}|${P.ab.a}|${P.ab.b}|${P.ab.loop}|${VT.jobs.of(s?.id)?.id || ''}`;
        if (con.dataset.sig === sig) return;
        con.dataset.sig = sig;
        const locked = P.locked;
        const swapDis = locked || P.loading || !s;
        const hasStems = !!s?.has_stems;
        const offMs = s ? (s.lyrics_offset || 0) : 0;
        const offSec = offMs / 1000;
        const offTxt = (offSec >= 0 ? '+' : '') + offSec.toFixed(1) + 's';

        let recMain = '';
        if (R.state === 'idle') {
          recMain = `<button class="recbtn" id="btnRec" ${!s ? 'disabled' : ''}>${ICO.mic}<span>START REC</span></button>`;
        } else if (R.state === 'recording') {
          recMain = `<button class="recbtn stop" id="btnStop"><i></i><span>STOP REC</span><small id="recElap">${VT.fmt(R.elapsed)}</small></button>`;
        } else if (R.state === 'countdown') {
          recMain = `<div class="recstate"><span class="cd">${R.count}</span><span>倒数中…</span><button class="btn xs" id="recCancelBtn">取消</button></div>`;
        } else {
          const stMap = { mic: '正在准备麦克风…', track: '正在准备音轨…', saving: '正在保存作品…' };
          recMain = `<div class="recstate"><span class="spin"></span><span>${stMap[R.state] || '准备中…'}</span></div>`;
        }

        const pens = Array.from({ length: 16 }, (_, i) => {
          const deg = ((i - 7.5) * 1.4).toFixed(1);
          return `<div class="pen${i >= 13 ? ' hot' : ''}" style="--r:${deg}deg"></div>`;
        }).join('');

        let abText = '未设 A/B 点';
        if (P.ab.a != null && P.ab.b == null) abText = `已设 <b>A ${VT.fmt(P.ab.a)}</b>，等待设 B 点`;
        else if (P.ab.a != null && P.ab.b != null) abText = `区段 <b>${VT.fmt(P.ab.a)} — ${VT.fmt(P.ab.b)}</b>${P.ab.loop ? ' · 循环中' : ''}`;

        con.innerHTML = `
          <div class="pnl">
            <div class="ph"><span class="en">RECORDER</span><span class="zh">录音</span></div>
            ${recMain}
            <div class="row2">
              <button class="btn sm" id="btnRecStart" ${!s || locked ? 'disabled' : ''}>从头录制</button>
              <button class="btn sm" id="btnRecPunch" ${!s || locked ? 'disabled' : ''}>片段重录</button>
            </div>
            <div class="pens" id="penMeter" title="麦克风实时电平">${pens}</div>
            <div class="kv">
              <label>麦克风</label>
              <select class="inp sm" id="micSel" style="flex:1" ${locked ? 'disabled' : ''}>
                ${!R.mic ? '<option value="">未连接麦克风</option>' : ''}
                ${R.devices.map((d) => `<option value="${VT.esc(d)}" ${R.mic === d ? 'selected' : ''}>${VT.esc(d)}</option>`).join('')}
              </select>
            </div>
            <div class="kv">
              <button class="tg${R.monitor ? ' on' : ''}" id="btnMon"><i></i><span>实时返听</span></button>
              <div class="sp"></div>
              ${!R.mic ? `<button class="btn xs" id="btnConnMic" ${locked ? 'disabled' : ''}>连接麦克风</button>` : '<span class="note">已就绪</span>'}
            </div>
          </div>

          <div class="pnl">
            <div class="ph"><span class="en">MIXER &amp; KEY</span><span class="zh">音轨与变调</span></div>
            <div class="seg" style="width:100%;justify-content:space-between" id="stemSeg">
              <button class="${P.stem === 'original' ? 'on' : ''}" data-st="original" ${swapDis ? 'disabled' : ''}>原唱</button>
              <button class="${P.stem === 'accompaniment' ? 'on' : ''}" data-st="accompaniment" ${swapDis || !hasStems ? 'disabled' : ''}>伴奏</button>
              <button class="${P.stem === 'vocals' ? 'on' : ''}" data-st="vocals" ${swapDis || !hasStems ? 'disabled' : ''}>纯人声</button>
            </div>
            ${s && !hasStems ? `<div class="hint warn" style="margin-top:8px">${ICO.warn}<div>当前曲目尚未分离伴奏，人声推子暂不可用。<button class="btn xs pri" id="liveSepBtn" style="margin-top:5px" ${locked || VT.jobs.of(s.id) ? 'disabled' : ''}>${VT.jobs.of(s.id) ? '分离进行中…' : '立即分离伴奏'}</button></div></div>` : ''}
            <div class="fd" style="margin-top:10px">
              <label>伴奏<small>INST</small></label>
              <input class="rng" id="fdInst" type="range" min="0" max="100" value="${Math.round(P.inst * 100)}" ${!s ? 'disabled' : ''}>
              <span class="v" id="fdInstV">${Math.round(P.inst * 100)}%</span>
            </div>
            <div class="fd${!hasStems ? ' dis' : ''}">
              <label>原唱<small>VOCAL</small></label>
              <input class="rng" id="fdVoc" type="range" min="0" max="100" value="${Math.round(P.voc * 100)}" ${!s || !hasStems ? 'disabled' : ''}>
              <span class="v" id="fdVocV">${Math.round(P.voc * 100)}%</span>
            </div>
            <div class="kv">
              <label>升降调</label>
              <div class="keyc">
                <button class="btn xs" id="kDown" ${swapDis || P.key <= -6 ? 'disabled' : ''}>−</button>
                <span class="kval">${fmtKey(P.key)}</span>
                <button class="btn xs" id="kUp" ${swapDis || P.key >= 6 ? 'disabled' : ''}>+</button>
                ${P.key !== 0 ? `<button class="btn xs" id="kZero" ${swapDis ? 'disabled' : ''}>归零</button>` : ''}
              </div>
            </div>
          </div>

          <div class="pnl">
            <div class="ph"><span class="en">A-B LOOP</span><span class="zh">A-B 循环</span></div>
            <div class="ab-st">${abText}</div>
            <div class="row2">
              <button class="btn sm" id="abA" ${!s || locked ? 'disabled' : ''}>设 A 点</button>
              <button class="btn sm" id="abB" ${!s || locked ? 'disabled' : ''}>设 B 点</button>
              <button class="btn sm" id="abClr" ${P.ab.a == null || locked ? 'disabled' : ''}>清除</button>
            </div>
            <div class="kv">
              <button class="tg${P.ab.loop ? ' on' : ''}" id="abLoop" ${P.ab.b == null || locked ? 'disabled' : ''}><i></i><span>A-B 循环播放</span></button>
            </div>
          </div>

          <div class="pnl">
            <div class="ph"><span class="en">LYRICS OFFSET</span><span class="zh">歌词偏移</span><div class="sp"></div>${s && offMs ? '<button class="btn xs" id="offZero">归零</button>' : ''}</div>
            <div class="offc">
              <div style="display:flex;gap:4px">
                <button class="btn xs" data-off="-1000" ${!s ? 'disabled' : ''}>-1s</button>
                <button class="btn xs" data-off="-100" ${!s ? 'disabled' : ''}>-0.1s</button>
              </div>
              <div class="ov">${offTxt}</div>
              <div style="display:flex;gap:4px">
                <button class="btn xs" data-off="100" ${!s ? 'disabled' : ''}>+0.1s</button>
                <button class="btn xs" data-off="1000" ${!s ? 'disabled' : ''}>+1s</button>
              </div>
            </div>
          </div>`;

        if ($('#btnRec')) $('#btnRec').onclick = () => R.start();
        if ($('#btnStop')) $('#btnStop').onclick = () => R.stop();
        if ($('#recCancelBtn')) $('#recCancelBtn').onclick = () => R.cancel();
        $('#btnRecStart').onclick = () => R.start({ fromStart: true });
        $('#btnRecPunch').onclick = () => R.start({ punch: true });
        $('#micSel').onchange = (e) => { if (e.target.value) R.setDevice(e.target.value); };
        $('#btnMon').onclick = () => R.toggleMonitor();
        if ($('#btnConnMic')) $('#btnConnMic').onclick = () => R.connect().catch(() => {});

        $$('#stemSeg button', con).forEach((b) => { b.onclick = () => P.setStem(b.dataset.st); });
        if ($('#liveSepBtn')) $('#liveSepBtn').onclick = () => VT.jobs.separate(s.id);
        const fdInst = $('#fdInst'), fdVoc = $('#fdVoc');
        setRangeBg(fdInst); setRangeBg(fdVoc);
        fdInst.oninput = () => { setRangeBg(fdInst); $('#fdInstV').textContent = fdInst.value + '%'; P.setMix(+fdInst.value / 100, null); };
        fdVoc.oninput = () => { setRangeBg(fdVoc); $('#fdVocV').textContent = fdVoc.value + '%'; P.setMix(null, +fdVoc.value / 100); };
        $('#kDown').onclick = () => P.setKey(P.key - 1);
        $('#kUp').onclick = () => P.setKey(P.key + 1);
        if ($('#kZero')) $('#kZero').onclick = () => P.setKey(0);

        $('#abA').onclick = () => P.setA();
        $('#abB').onclick = () => P.setB();
        $('#abClr').onclick = () => P.clearAB();
        $('#abLoop').onclick = () => P.toggleLoop();

        $$('[data-off]', con).forEach((b) => { b.onclick = () => P.setLyricsOffset((s?.lyrics_offset || 0) + +b.dataset.off); });
        if ($('#offZero')) $('#offZero').onclick = () => P.setLyricsOffset(0);
      }

      $('#liveTlBox').addEventListener('click', (e) => {
        if (P.locked || !P.song || !P.duration) return;
        const rect = $('#liveTl').getBoundingClientRect();
        const ratio = VT.clamp((e.clientX - rect.left) / rect.width, 0, 1);
        P.seek(ratio * P.duration);
      });

      // 舞台底部人群应援棒 Canvas（由 VT.on('tick') 驱动，卸载自动停止）
      const crowdSticks = Array.from({ length: 30 }, (_, i) => ({
        x: (i + 0.5) / 30 + (Math.random() - 0.5) * 0.015,
        h: 0.45 + Math.random() * 0.4,
        phase: Math.random() * Math.PI * 2,
        spd: 2.2 + Math.random() * 1.4,
      }));
      function drawCrowd(nowSec) {
        const cv = $('#crowd');
        if (!cv || ui.page !== 'live') return;
        const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
        if (!w || !h) return;
        if (cv.width !== w * dpr || cv.height !== h * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
        const g = cv.getContext('2d');
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, w, h);
        const amp = R.state === 'recording' ? 0.36 : P.playing ? 0.24 : 0.05;
        const col = getComputedStyle(document.documentElement).getPropertyValue('--pl').trim() || '#ff5fa2';
        crowdSticks.forEach((st) => {
          const ang = Math.sin(nowSec * st.spd + st.phase) * amp;
          const bx = st.x * w, by = h + 6, len = h * st.h;
          g.save();
          g.translate(bx, by);
          g.rotate(ang);
          g.shadowColor = col;
          g.shadowBlur = R.state === 'recording' ? 16 : 10;
          g.fillStyle = col;
          g.globalAlpha = 0.72;
          g.fillRect(-2.5, -len, 5, len * 0.78);
          g.fillStyle = '#ffffff';
          g.globalAlpha = 0.65;
          g.fillRect(-1, -len + 2, 2, len * 0.65);
          g.restore();
        });
      }

      function updateTelop(lyr, tLyr, idx) {
        const tp1 = $('#tp1'), tp2 = $('#tp2');
        let i1, i2;
        if (idx < 0) { i1 = 0; i2 = 1; }
        else if (idx % 2 === 0) { i1 = idx; i2 = idx + 1; }
        else { i1 = idx + 1; i2 = idx; }
        const fillRow = (el, li) => {
          const line = lyr.lines[li];
          if (!line) { el.innerHTML = ''; el.classList.remove('on'); el.dataset.k = ''; return; }
          const isActive = li === idx;
          const pct = isActive ? (VT.lineProgress(line, tLyr) * 100).toFixed(1) : (li < idx ? '100' : '0');
          el.classList.toggle('on', isActive);
          const key = `${li}|${ui.lyrMode}|${VT.lyricsVersion}`;
          if (el.dataset.k !== key) {
            el.dataset.k = key;
            const txt = VT.esc(line.text);
            el.innerHTML = `
              ${ui.lyrMode === 'kana' && line.kana ? `<div class="tp-k">${VT.esc(line.kana)}</div>` : ''}
              <div class="tp-line">
                <span class="tp-base">${txt}</span>
                <span class="tp-fill" style="--p:${pct}%"><span class="tp-st">${txt}</span><span class="tp-gr">${txt}</span></span>
              </div>
              ${ui.lyrMode === 'trans' && line.trans ? `<div class="tp-tr">${VT.esc(line.trans)}</div>` : ''}`;
          } else {
            const f = $('.tp-fill', el);
            if (f) f.style.setProperty('--p', pct + '%');
          }
        };
        fillRow(tp1, i1);
        fillRow(tp2, i2);
      }

      function updateLiveTick() {
        const s = P.song;
        const lyr = currentLyrics();
        const tLyr = s ? P.t + (s.lyrics_offset || 0) / 1000 : 0;
        const idx = lyr.lines.length ? VT.lineAt(lyr.lines, tLyr) : -1;

        if (ui.page === 'select') {
          const line = idx >= 0 ? lyr.lines[idx] : lyr.lines[0];
          $('#nowLine').textContent = line ? line.text : (s ? '暂无歌词' : (VT.songs.length ? '点击下方曲目开始听歌' : '曲库为空 · 点击右上角导入歌曲'));
        }
        if (ui.page !== 'live') return;

        const isMv = !!(P.view === 'mv' && s && s.has_video);
        if (!isMv && ui.lyrStyle === 'scroll' && lyr.lines.length) {
          const track = $('#lyrTrack');
          const rows = $$('.ln', track);
          if (idx !== lastCurLineIdx) {
            lastCurLineIdx = idx;
            rows.forEach((r, i) => {
              r.classList.toggle('cur', i === idx);
              r.classList.toggle('next', i === idx + 1);
              r.classList.toggle('near', Math.abs(i - idx) === 1 || Math.abs(i - idx) === 2);
              if (i !== idx) r.style.removeProperty('--p');
            });
            const boxH = $('#lyrScroll').clientHeight || 360;
            const target = rows[Math.max(0, idx)];
            if (target) {
              const y = boxH * 0.45 - (target.offsetTop + target.offsetHeight / 2);
              track.style.transform = `translateY(${Math.round(y)}px)`;
            }
          }
          if (idx >= 0 && rows[idx]) {
            rows[idx].style.setProperty('--p', (VT.lineProgress(lyr.lines[idx], tLyr) * 100).toFixed(1) + '%');
          }
        } else if (!isMv && ui.lyrStyle === 'telop' && lyr.lines.length) {
          updateTelop(lyr, tLyr, idx);
        }

        if (R.state === 'recording') {
          const el = VT.fmt(R.elapsed);
          $('#stageRecPill').textContent = 'REC ' + el;
          const re = $('#recElap'); if (re) re.textContent = el;
        }
        const meter = $('#penMeter');
        if (meter) {
          const lit = Math.round(R.level * 16);
          $$('.pen', meter).forEach((p, i) => p.classList.toggle('on', i < lit));
        }

        let lastCrowdDraw = 0;
        const tl = $('#liveTl');
        if (tl && s && P.duration > 0) {
          const peaks = VT.peaks(s.id, 360, P.stem);
          const prog = P.duration ? P.t / P.duration : 0;
          const pl = themeColors.pl;
          const dim = themeColors.dim;
          const tlOverlayKey = `${P.ab.a}|${P.ab.b}|${lyr.lines.length}`;
          const forceTl = tl.dataset.ovk !== tlOverlayKey;
          const drew = VT.drawWave(tl, peaks, { progress: prog, played: pl, color: dim, bar: 2.5, gap: 1.5, scale: 0.72, align: 'bottom', force: forceTl });
          if (drew) {
            tl.dataset.ovk = tlOverlayKey;
            const dpr = window.devicePixelRatio || 1, w = tl.clientWidth, h = tl.clientHeight;
            if (w && h) {
              const g = tl.getContext('2d');
              g.setTransform(dpr, 0, 0, dpr, 0, 0);
              g.fillStyle = pl;
              g.globalAlpha = 0.65;
              lyr.lines.forEach((l) => {
                const x1 = (l.t / P.duration) * w;
                const x2 = (Math.min(P.duration, l.end) / P.duration) * w;
                g.fillRect(x1, 1, Math.max(2, x2 - x1 - 1), 4);
              });
              g.globalAlpha = 1;
              if (P.ab.a != null) {
                const xa = (P.ab.a / P.duration) * w;
                if (P.ab.b != null) {
                  const xb = (P.ab.b / P.duration) * w;
                  g.fillStyle = 'rgba(255,210,63,.22)';
                  g.fillRect(xa, 0, xb - xa, h);
                  g.fillStyle = '#ffd23f';
                  g.fillRect(xb - 1, 0, 2, h);
                }
                g.fillStyle = '#ffd23f';
                g.fillRect(xa - 1, 0, 2, h);
              }
            }
          }
          const boxW = $('#liveTlBox').clientWidth;
          $('#liveTlCur').style.left = (12 + prog * Math.max(0, boxW - 24)) + 'px';
          $('#liveTlTime').textContent = `${VT.fmt(P.t)} / ${VT.fmt(P.duration)}`;
        } else if (tl) {
          clearCanvas(tl);
          $('#liveTlCur').style.left = '12px';
          $('#liveTlTime').textContent = '0:00 / 0:00';
        }
        if (P.playing || R.state === 'recording' || !$('#crowd').dataset.init) {
          $('#crowd').dataset.init = '1';
          drawCrowd(performance.now() / 1000);
        }
      }

      /* ================= REPLAY 作品与作品台 (真实 VT.studio) ================= */
      let wbMountedKey = '';
      let wbLastPlayIcon = null;

      function openWorkbench(takeId) {
        const take = VT.takes.find(takeId);
        if (!take) return;
        ui.takeId = takeId;
        ui.laneMute = { ref: false, me: false };
        ui.laneSolo = { ref: false, me: false };
        wbMountedKey = '';
        wbLastPlayIcon = null;
        ST.open(take, ui.wbView === 'lanes' ? 'cmp' : 'mix');
        ST.setGains(ui.wbInstGain / 100, ui.wbVocGain / 100);
        ST.setMuteSolo(false, false, false, false);
        renderReplay();
      }

      function wbTotalDuration(take, song) {
        const delay = VT.takeDelay(take);
        return Math.max(song?.duration || 180, delay + (take.duration || 0), 10);
      }

      function renderReplay() {
        const wrap = $('#replayWrap');
        if (ui.takeId) {
          const take = VT.takes.find(ui.takeId);
          if (!take) {
            ST.close();
            ui.takeId = null;
          } else {
            return renderWorkbench(wrap, take);
          }
        }
        wbMountedKey = '';
        const takes = VT.allTakes();
        let html = `<div class="pt"><span class="en">REPLAY</span><span class="jp">作品</span></div>`;
        if (!takes.length) {
          html += `<div class="empty">${ICO.penArt}<div class="en">NO RECORDINGS YET</div><p>还没有录音作品，去演唱页录一首留下今晚的声音吧</p><button class="btn pri" id="rpGoLive">前往演唱舞台</button></div>`;
          wrap.innerHTML = html;
          $('#rpGoLive').onclick = () => goPage('live');
          return;
        }
        html += `<div class="tk-list">${takes.map((t) => {
          const s = VT.song(t.song_id);
          return `<div class="pnl tk-row" data-tid="${t.id}">
            <img src="${getCover(s)}" loading="lazy" decoding="async" alt="">
            <div class="m"><b>${VT.esc(t.title)}</b><small>《${VT.esc(t.song_title || s?.title || '')}》${s?.artist ? ' · ' + VT.esc(s.artist) : ''}</small></div>
            <div class="tk-meta">
              <span><em>DATE</em>${fmtDate(t.created)}</span>
              <span><em>DURATION</em>${VT.fmt(t.duration)}</span>
              <span><em>KEY</em>${fmtKey(t.key)}</span>
              <span><em>START</em>${(t.offset || 0).toFixed(2)}s</span>
            </div>
            <div class="tk-ops">
              <button class="btn sm pri" data-ta="open">打开作品台</button>
              <button class="btn sm ic" data-ta="ren" title="改名">${ICO.edit}</button>
              <button class="btn sm ic dgr" data-ta="del" title="删除">${ICO.trash}</button>
            </div>
          </div>`;
        }).join('')}</div>`;
        wrap.innerHTML = html;
        $$('[data-ta]', wrap).forEach((b) => {
          b.onclick = () => {
            const tid = b.closest('[data-tid]').dataset.tid;
            const t = VT.takes.find(tid); if (!t) return;
            if (b.dataset.ta === 'open') openWorkbench(tid);
            else if (b.dataset.ta === 'ren') openRenameTakeModal(t);
            else if (b.dataset.ta === 'del') VT.takes.remove(tid);
          };
        });
      }

      function renderWorkbench(wrap, take) {
        const song = VT.song(take.song_id);
        const key = `${take.id}|${ui.wbView}|${take.title}|${song?.has_stems}`;
        if (ST.take?.id !== take.id) {
          ST.open(take, ui.wbView === 'lanes' ? 'cmp' : 'mix');
          ST.setGains(ui.wbInstGain / 100, ui.wbVocGain / 100);
          ST.setMuteSolo(ui.laneMute.ref, ui.laneSolo.ref, ui.laneMute.me, ui.laneSolo.me);
        } else {
          ST.take = take;
        }
        if (wbMountedKey !== key) {
          wbMountedKey = key;
          wbLastPlayIcon = null;
          wrap.innerHTML = `<div class="wb">
            <div class="pnl wb-head">
              <button class="btn sm" id="wbBack">← 返回列表</button>
              <img src="${getCover(song)}" alt="">
              <div class="m">
                <span class="en">REPLAY STUDIO</span>
                <b>${VT.esc(take.title)}</b>
                <small>《${VT.esc(take.song_title || song?.title || '')}》 · ${fmtDate(take.created)} · ${fmtKey(take.key)} · 干声 ${VT.fmt(take.duration)}</small>
              </div>
              <div class="wb-exp">
                <span class="lb">下载导出</span>
                <button class="btn sm pri" data-dl="wav">下载混音 WAV</button>
                <button class="btn sm" data-dl="mp3">下载混音 MP3</button>
                <button class="btn sm" data-dl="vocal">下载纯干声 WAV</button>
              </div>
            </div>

            <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
              <div class="seg" id="wbViewSeg">
                <button class="${ui.wbView === 'mix' ? 'on' : ''}" data-wv="mix"><b>MIX</b>实时混音</button>
                <button class="${ui.wbView === 'lanes' ? 'on' : ''}" data-wv="lanes"><b>COMPARE</b>双轨对比</button>
              </div>
            </div>

            <div class="pnl wb-trans">
              <button class="pbtn big" id="wbPlay">${ST.playing ? ICO.pause : ICO.play}</button>
              <span class="tm" id="wbCur">${VT.fmt(ST.t)}</span>
              <div class="wb-prog" id="wbProg"><i id="wbProgFill" style="--p:0%"></i></div>
              <span class="tm" id="wbDur">${VT.fmt(ST.duration)}</span>
            </div>

            ${ui.wbView === 'mix' ? `
              <div class="wb-mix">
                <div class="pnl wave">
                  <div class="ph"><span class="en">DRY VOCAL WAVE</span><span class="zh">干声波形</span></div>
                  <div class="wv-box" id="wbWaveBox"><canvas id="wbWave"></canvas><div class="cur" id="wbWaveCur"></div></div>
                </div>
                <div class="pnl">
                  <div class="ph"><span class="en">REALTIME GAIN</span><span class="zh">混音增益</span></div>
                  <div class="wb-fd">
                    <label>伴奏增益<small>INST GAIN</small></label>
                    <input class="rng" id="wbInst" type="range" min="0" max="150" value="${ui.wbInstGain}">
                    <span class="v" id="wbInstV">${ui.wbInstGain}%</span>
                  </div>
                  <div class="wb-fd">
                    <label>人声增益<small>VOCAL GAIN</small></label>
                    <input class="rng" id="wbVoc" type="range" min="0" max="150" value="${ui.wbVocGain}">
                    <span class="v" id="wbVocV">${ui.wbVocGain}%</span>
                  </div>
                </div>
                <div class="pnl">
                  <div class="ph"><span class="en">VOCAL START</span><span class="zh">人声起点</span></div>
                  <div class="numrow">
                    <input class="inp sm" id="wbOffset" type="number" step="0.001" value="${(take.offset || 0).toFixed(3)}">
                    <span>秒</span>
                    <button class="btn xs" id="wbOffReset">重置为 0</button>
                  </div>
                </div>
              </div>
            ` : `
              <div class="lanes">
                <div class="lane" id="laneRefRow">
                  <div class="lane-h">
                    <b>REF TRACK</b>
                    <small>${song?.has_stems ? '原唱人声（已分离）' : '原曲（未分离 · 含伴奏）'}</small>
                    <div class="msb">
                      <button class="ms m" id="mRef" title="静音参考轨">M</button>
                      <button class="ms s" id="sRef" title="独奏参考轨">S</button>
                    </div>
                  </div>
                  <div class="lane-cv" id="laneRefBox"><canvas id="laneRef"></canvas><div class="judge" id="judge1"></div></div>
                </div>
                <div class="lane me" id="laneMeRow">
                  <div class="lane-h">
                    <b>MY VOCAL</b>
                    <small>我的干声（按延迟错位对齐）</small>
                    <div class="msb">
                      <button class="ms m" id="mMe" title="静音我的干声">M</button>
                      <button class="ms s" id="sMe" title="独奏我的干声">S</button>
                    </div>
                  </div>
                  <div class="lane-cv" id="laneMeBox"><div class="lead" id="laneLead"><span></span></div><canvas id="laneMe"></canvas><div class="judge" id="judge2"></div></div>
                </div>
                <div class="ruler" id="laneRuler"></div>
              </div>
              <div class="wb-lanes-g">
                <div class="pnl">
                  <div class="ph"><span class="en">ALIGNMENT NUDGE</span><span class="zh">对齐微调</span><div class="sp"></div><button class="btn xs" id="nudgeZero">归零</button></div>
                  <div class="nudge">
                    <button class="btn xs" data-nd="-50">-50ms</button>
                    <button class="btn xs" data-nd="-10">-10ms</button>
                    <input class="rng" id="nudgeRng" type="range" min="-2000" max="2000" step="5" value="${take.nudge || 0}">
                    <span class="nv2" id="nudgeVal">${(take.nudge || 0) >= 0 ? '+' : ''}${take.nudge || 0}ms</span>
                    <button class="btn xs" data-nd="10">+10ms</button>
                    <button class="btn xs" data-nd="50">+50ms</button>
                  </div>
                  <div class="formula" id="wbFormula"></div>
                </div>
                <div class="pnl">
                  <div class="ph"><span class="en">TRACK STATUS</span><span class="zh">轨道状态</span></div>
                  <div class="hints" id="wbHints"></div>
                </div>
              </div>
            `}
          </div>`;

          $('#wbBack').onclick = () => { ST.close(); ui.takeId = null; renderReplay(); };
          $$('[data-dl]', wrap).forEach((b) => {
            b.onclick = () => {
              const d = b.dataset.dl;
              VT.takes.download(take, d, { inst: ui.wbInstGain / 100, voc: ui.wbVocGain / 100 });
            };
          });
          $$('#wbViewSeg button', wrap).forEach((b) => {
            b.onclick = () => {
              ui.wbView = b.dataset.wv;
              ST.setMode(ui.wbView === 'lanes' ? 'cmp' : 'mix');
              ST.setGains(ui.wbInstGain / 100, ui.wbVocGain / 100);
              ST.setMuteSolo(ui.laneMute.ref, ui.laneSolo.ref, ui.laneMute.me, ui.laneSolo.me);
              renderReplay();
            };
          });
          $('#wbPlay').onclick = () => {
            ST.toggle();
            $('#wbPlay').innerHTML = ST.playing ? ICO.pause : ICO.play;
            wbLastPlayIcon = ST.playing;
          };
          $('#wbProg').onclick = (e) => {
            const r = $('#wbProg').getBoundingClientRect();
            const ratio = VT.clamp((e.clientX - r.left) / r.width, 0, 1);
            ST.seek(ratio * ST.duration);
            updateWorkbenchTick();
          };

          if (ui.wbView === 'mix') {
            $('#wbWaveBox').onclick = (e) => {
              const r = $('#wbWaveBox').getBoundingClientRect();
              const ratio = VT.clamp((e.clientX - r.left) / r.width, 0, 1);
              ST.seek(ratio * ST.duration);
              updateWorkbenchTick();
            };
            const iR = $('#wbInst'), vR = $('#wbVoc');
            setRangeBg(iR); setRangeBg(vR);
            iR.oninput = () => {
              ui.wbInstGain = +iR.value;
              setRangeBg(iR);
              $('#wbInstV').textContent = ui.wbInstGain + '%';
              ST.setGains(ui.wbInstGain / 100, null);
            };
            vR.oninput = () => {
              ui.wbVocGain = +vR.value;
              setRangeBg(vR);
              $('#wbVocV').textContent = ui.wbVocGain + '%';
              ST.setGains(null, ui.wbVocGain / 100);
            };
            $('#wbOffset').onchange = (e) => {
              const v = parseFloat(e.target.value);
              if (isFinite(v) && v >= 0) {
                const rounded = Math.round(v * 1000) / 1000;
                take.offset = rounded;
                ST.syncRef(true);
                VT.takes.update(take.id, { offset: rounded });
              }
            };
            $('#wbOffReset').onclick = () => {
              take.offset = 0;
              ST.syncRef(true);
              VT.takes.update(take.id, { offset: 0 });
            };
          } else {
            const seekLane = (e, el) => {
              const r = el.getBoundingClientRect();
              const tot = wbTotalDuration(take, song);
              const delay = VT.takeDelay(take);
              const sharedT = VT.clamp((e.clientX - r.left) / r.width, 0, 1) * tot;
              ST.seek(sharedT - delay);
              updateWorkbenchTick();
            };
            $('#laneRefBox').onclick = (e) => seekLane(e, $('#laneRefBox'));
            $('#laneMeBox').onclick = (e) => seekLane(e, $('#laneMeBox'));
            const toggleMS = (kind, track) => {
              if (kind === 'm') ui.laneMute[track] = !ui.laneMute[track];
              else ui.laneSolo[track] = !ui.laneSolo[track];
              ST.setMuteSolo(ui.laneMute.ref, ui.laneSolo.ref, ui.laneMute.me, ui.laneSolo.me);
              updateWorkbenchDynamic(take, song);
            };
            $('#mRef').onclick = () => toggleMS('m', 'ref');
            $('#sRef').onclick = () => toggleMS('s', 'ref');
            $('#mMe').onclick = () => toggleMS('m', 'me');
            $('#sMe').onclick = () => toggleMS('s', 'me');
            const nr = $('#nudgeRng');
            setRangeBg(nr);
            nr.oninput = () => {
              const v = VT.clamp(+nr.value, -2000, 2000);
              setRangeBg(nr);
              take.nudge = v;
              ST.syncRef(true);
              updateWorkbenchDynamic(take, song);
              updateWorkbenchTick();
            };
            nr.onchange = () => VT.takes.update(take.id, { nudge: take.nudge || 0 });
            $$('[data-nd]', wrap).forEach((b) => {
              b.onclick = () => {
                const v = VT.clamp((take.nudge || 0) + +b.dataset.nd, -2000, 2000);
                take.nudge = v;
                ST.syncRef(true);
                VT.takes.update(take.id, { nudge: v });
              };
            });
            $('#nudgeZero').onclick = () => {
              take.nudge = 0;
              ST.syncRef(true);
              VT.takes.update(take.id, { nudge: 0 });
            };
          }
        }
        updateWorkbenchDynamic(take, song);
        updateWorkbenchTick();
      }

      function updateWorkbenchDynamic(take, song) {
        const offEl = $('#wbOffset');
        if (offEl && document.activeElement !== offEl) offEl.value = (take.offset || 0).toFixed(3);
        if (ui.wbView !== 'lanes') return;

        const nudge = take.nudge || 0;
        const nr = $('#nudgeRng');
        if (nr) { nr.value = nudge; setRangeBg(nr); }
        const nv = $('#nudgeVal');
        if (nv) nv.textContent = (nudge >= 0 ? '+' : '') + nudge + 'ms';

        const effLat = VT.takeLatency(take);
        const delay = VT.takeDelay(take);
        const fml = $('#wbFormula');
        if (fml) {
          fml.innerHTML = `take_delay = offset − (latency + nudge)<br>= ${(take.offset || 0).toFixed(3)}s − (${(take.latency || 0).toFixed(3)}s + ${(nudge / 1000).toFixed(3)}s) = <b>${delay.toFixed(3)}s</b> (有效延迟 ${Math.round(effLat * 1000)}ms)`;
        }

        const anySolo = ui.laneSolo.ref || ui.laneSolo.me;
        const dimRef = ui.laneMute.ref || (anySolo && !ui.laneSolo.ref);
        const dimMe = ui.laneMute.me || (anySolo && !ui.laneSolo.me);
        $('#mRef').classList.toggle('on', ui.laneMute.ref);
        $('#sRef').classList.toggle('on', ui.laneSolo.ref);
        $('#mMe').classList.toggle('on', ui.laneMute.me);
        $('#sMe').classList.toggle('on', ui.laneSolo.me);
        $('#laneRefRow').classList.toggle('dim', dimRef);
        $('#laneMeRow').classList.toggle('dim', dimMe);

        const hints = [];
        if (song && delay >= (song.duration || 0)) {
          hints.push(`<div class="hint err">${ICO.warn}<div><b>人声起点超出歌曲结尾</b>：当前偏移 <b>${delay.toFixed(2)}s</b> ≥ 曲目时长 ${VT.fmt(song.duration)}，请调小人声起点或微调对齐。</div></div>`);
        } else {
          hints.push(`<div class="hint ok">${ICO.ok}<div><b>双轨已按共享时间线错位对齐</b>：点击轨道任意位置可跳转试听，用 M / S 快速对比原唱与干声咬字。</div></div>`);
        }
        if (song && !song.has_stems) {
          hints.push(`<div class="hint warn">${ICO.warn}<div><b>参考轨为原曲（含伴奏）</b>：该曲目尚未分离，分离伴奏后参考轨将自动切换为纯原唱人声波形。</div></div>`);
        }
        $('#wbHints').innerHTML = hints.join('');

        const tot = wbTotalDuration(take, song);
        const step = tot > 240 ? 60 : 30;
        let rHtml = '';
        for (let s = 0; s <= tot; s += step) {
          rHtml += `<span style="left:${((s / tot) * 100).toFixed(1)}%">${VT.fmt(s)}</span>`;
        }
        $('#laneRuler').innerHTML = rHtml;
      }

      function updateWorkbenchTick() {
        if (ui.page !== 'replay' || !ui.takeId) return;
        const take = VT.takes.find(ui.takeId); if (!take) return;
        const song = VT.song(take.song_id);
        const stDur = ST.duration || Math.max(0.1, take.duration || 0);
        const stT = ST.t || 0;
        const stProg = stDur ? VT.clamp(stT / stDur, 0, 1) : 0;

        if (wbLastPlayIcon !== ST.playing) {
          wbLastPlayIcon = ST.playing;
          const pb = $('#wbPlay');
          if (pb) pb.innerHTML = ST.playing ? ICO.pause : ICO.play;
        }
        const curEl = $('#wbCur'), durEl = $('#wbDur'), fillEl = $('#wbProgFill');
        if (curEl) curEl.textContent = VT.fmt(stT);
        if (durEl) durEl.textContent = VT.fmt(stDur);
        if (fillEl) fillEl.style.setProperty('--p', (stProg * 100).toFixed(2) + '%');

        const pl = themeColors.pl;
        const dim = themeColors.dim;
        const delay = VT.takeDelay(take);

        if (ui.wbView === 'mix') {
          const cv = $('#wbWave');
          if (cv) {
            VT.drawWave(cv, VT.peaks(take.id, 420, 'take'), { progress: stProg, played: pl, color: dim, bar: 3, gap: 1.5 });
            $('#wbWaveCur').style.left = (stProg * 100).toFixed(2) + '%';
          }
        } else {
          const tot = wbTotalDuration(take, song);
          const sharedT = VT.clamp(delay + stT, 0, tot);
          const sharedProg = tot ? sharedT / tot : 0;
          const refCv = $('#laneRef'), meCv = $('#laneMe');
          if (refCv && song) {
            const refKind = song.has_stems ? 'vocals' : 'original';
            VT.drawWave(refCv, VT.peaks(song.id, 420, refKind), { progress: sharedProg, played: '#c9b8ff', color: 'rgba(201,184,255,.28)', bar: 2.5, gap: 1.5, to: tot / Math.max(1, song.duration || 1) });
          }
          if (meCv) {
            const startRatio = VT.clamp(delay / tot, 0, 1);
            const lead = $('#laneLead');
            if (lead) {
              lead.style.width = (startRatio * 100).toFixed(2) + '%';
              lead.hidden = delay <= 0.05;
              $('span', lead).textContent = delay > 0 ? `+${delay.toFixed(2)}s` : '';
            }
            const durSafe = Math.max(0.1, take.duration || stDur);
            const from = -delay / durSafe;
            const to = (tot - delay) / durSafe;
            const rel = stT / durSafe;
            VT.drawWave(meCv, VT.peaks(take.id, 420, 'take'), { progress: rel, played: pl, color: 'rgba(255,255,255,.25)', bar: 2.5, gap: 1.5, from, to });
          }
          const jPct = (sharedProg * 100).toFixed(2) + '%';
          if ($('#judge1')) $('#judge1').style.left = jPct;
          if ($('#judge2')) $('#judge2').style.left = jPct;
        }
      }

      /* ================= CONFIG 设置 ================= */
      function renderConfig() {
        if (ui.page !== 'config') return;
        const grid = $('#cfgGrid');
        const active = document.activeElement;
        if (active && grid.contains(active) && active.tagName === 'INPUT') return;
        const st = VT.state;
        const modeNames = { seq: '顺序播放', one: '单曲循环', shuffle: '随机播放' };
        grid.innerHTML = `
          <div class="pnl">
            <div class="ph"><span class="en">STAGE THEME</span><span class="zh">外观</span></div>
            <div class="row">
              <label>舞台主题<small>自动保存</small></label>
              <div class="ctl themes">
                <button class="thm dark${ui.theme === 'dark' ? ' on' : ''}" data-th="dark">
                  <div class="pv"><em>LIVE</em><i></i></div>
                  <span>暗夜舞台<small>Night</small></span>
                </button>
                <button class="thm light${ui.theme === 'light' ? ' on' : ''}" data-th="light">
                  <div class="pv"><em>LIVE</em><i></i></div>
                  <span>白昼排练室<small>Light</small></span>
                </button>
              </div>
            </div>
            <div class="row">
              <label>应援色<small>Penlight</small></label>
              <div class="ctl sw">
                ${SWATCHES.map((c) => `<button class="swc${ui.pl.toLowerCase() === c.hex ? ' on' : ''}" data-pl="${c.hex}" style="--c:${c.hex}"><i></i><small>${c.name}</small></button>`).join('')}
              </div>
            </div>
            <div class="row">
              <label>歌词字号</label>
              <div class="ctl"><div class="seg" id="cfgLyrSz">
                <button class="${ui.lyrSize === '0.85' ? 'on' : ''}" data-sz="0.85">小</button>
                <button class="${ui.lyrSize === '1' ? 'on' : ''}" data-sz="1">标准</button>
                <button class="${ui.lyrSize === '1.22' ? 'on' : ''}" data-sz="1.22">大</button>
              </div></div>
            </div>
            <div class="row">
              <label>界面密度</label>
              <div class="ctl"><div class="seg" id="cfgDens">
                <button class="${ui.density === 'comfy' ? 'on' : ''}" data-dn="comfy">舒适</button>
                <button class="${ui.density === 'compact' ? 'on' : ''}" data-dn="compact">紧凑</button>
              </div></div>
            </div>
          </div>

          <div class="pnl">
            <div class="ph"><span class="en">AUDIO &amp; REC</span><span class="zh">播放与录音</span></div>
            <div class="row">
              <label>默认音量</label>
              <div class="ctl">
                <input class="rng" id="cfgVol" type="range" min="0" max="100" value="${VT.prefs.volume}" style="flex:1">
                <span class="tm" id="cfgVolV">${VT.prefs.volume}%</span>
              </div>
            </div>
            <div class="row">
              <label>自动接歌</label>
              <div class="ctl"><button class="tg${VT.prefs.auto_next ? ' on' : ''}" id="cfgAuto"><i></i><span>播完自动播放点歌台下一首</span></button></div>
            </div>
            <div class="row">
              <label>播放模式</label>
              <div class="ctl"><div class="seg" id="cfgMode">
                ${['seq', 'one', 'shuffle'].map((m) => `<button class="${P.mode === m ? 'on' : ''}" data-m="${m}">${modeNames[m]}</button>`).join('')}
              </div></div>
            </div>
            <div class="row">
              <label>录音倒数</label>
              <div class="ctl"><button class="tg${VT.prefs.countdown ? ' on' : ''}" id="cfgCd"><i></i><span>开录前 3-2-1 倒数</span></button></div>
            </div>
            <div class="row">
              <label>延迟补偿<small>0–500 ms</small></label>
              <div class="ctl">
                <input class="rng" id="cfgLat" type="range" min="0" max="500" step="5" value="${VT.prefs.latency_ms}" style="flex:1">
                <span class="tm" id="cfgLatV">${VT.prefs.latency_ms} ms</span>
              </div>
              <div class="full note">你听到伴奏到麦克风录下来会晚上一点，这里填这个延迟，混音时会自动把干声提前。</div>
            </div>
          </div>

          <div class="pnl">
            <div class="ph"><span class="en">FOLDERS &amp; CACHE</span><span class="zh">目录与缓存</span></div>
            <div class="row">
              <label>音频目录</label>
              <div class="ctl nowrap">
                <div class="path" title="${VT.esc(VT.prefs.audio_dir || st.defaults.audio_dir)}">${VT.esc(VT.prefs.audio_dir || st.defaults.audio_dir || '未设置')}${!VT.prefs.audio_dir ? ' <small>(默认)</small>' : ''}</div>
                <button class="btn xs" id="pickAudio">选择</button>
                <button class="btn xs" id="rstAudio">重置</button>
              </div>
              ${st.folder_state?.audio === false ? `<div class="full hint err">${ICO.warn}<span>目录不存在，请重新选择</span></div>` : ''}
            </div>
            <div class="row">
              <label>歌词目录</label>
              <div class="ctl nowrap">
                <div class="path" title="${VT.esc(VT.prefs.lyrics_dir || st.defaults.lyrics_dir)}">${VT.esc(VT.prefs.lyrics_dir || st.defaults.lyrics_dir || '未设置')}${!VT.prefs.lyrics_dir ? ' <small>(默认)</small>' : ''}</div>
                <button class="btn xs" id="pickLyr">选择</button>
                <button class="btn xs" id="rstLyr">重置</button>
              </div>
              ${st.folder_state?.lyrics === false ? `<div class="full hint err">${ICO.warn}<span>目录不存在，请重新选择</span></div>` : ''}
            </div>
            <div class="row">
              <label>曲库目录</label>
              <div class="ctl nowrap">
                <div class="path" title="${VT.esc(st.root)}">${VT.esc(st.root || '本地数据目录')}</div>
                <button class="btn xs pri" id="btnOpenLibDir">打开目录</button>
              </div>
            </div>
            <div class="row">
              <label>本地缓存</label>
              <div class="ctl cache-row">
                <span class="cache-info" title="${VT.esc(VT.cache.size)} · ${VT.cache.files} 个文件（上限 ${VT.esc(VT.cache.limit)}）"><b>${VT.esc(VT.cache.size)}</b><span class="muted"> · ${VT.cache.files} 个文件（上限 ${VT.esc(VT.cache.limit)}）</span></span>
                <button class="btn xs" id="btnClean">清理缓存</button>
              </div>
              <div class="full note">只删除可重新生成的波形、变调与临时转码文件，不会删除曲库音频和你的录音作品。</div>
            </div>
          </div>

          <div class="pnl">
            <div class="ph"><span class="en">SYSTEM STATUS</span><span class="zh">引擎状态</span></div>
            <dl class="stt">
              <dt>GPU 加速</dt><dd><i class="okdot${st.gpu ? '' : ' no'}"></i>${!st.gpu_ready ? '正在检测 GPU…' : (st.gpu ? `${VT.esc(st.gpu_name || 'NVIDIA GPU')} · CUDA` : (st.gpu_name ? `CPU 模式（检测到 ${VT.esc(st.gpu_name)}）` : 'CPU 模式'))}</dd>
              <dt>FFmpeg</dt><dd><i class="okdot${st.ffmpeg ? '' : ' no'}"></i>${st.ffmpeg ? '已就绪' : '未检测到'}</dd>
              <dt>分离环境</dt><dd><i class="okdot${st.demucs || VT.sep.ready ? '' : ' no'}"></i>${(st.demucs || VT.sep.ready) ? (st.model_ready ? '已就绪（环境与模型均已安装）' : '运行环境已就绪（首次分离自动下载模型）') : '未安装（首次分离时下载）'}</dd>
              <dt>数据目录</dt><dd title="${VT.esc(st.root)}">${VT.esc(st.root || '—')}</dd>
            </dl>
            <div class="ph" style="margin-top:16px"><span class="en">SHORTCUTS</span><span class="zh">快捷键</span></div>
            <div class="kbd">
              <kbd>Space</kbd><span>播放 / 暂停</span>
              <kbd>← / →</kbd><span>快退 / 快进 5 秒</span>
              <kbd>M</kbd><span>静音切换</span>
              <kbd>Ctrl + K</kbd><span>搜索曲库</span>
              <kbd>Ctrl + O</kbd><span>导入音频或视频</span>
              <kbd>Ctrl + L</kbd><span>进入演唱舞台</span>
              <kbd>Esc</kbd><span>关闭弹窗 / 取消倒数</span>
            </div>
          </div>`;

        $$('[data-th]', grid).forEach((b) => { b.onclick = () => { ui.theme = b.dataset.th; applyPrefs(); renderConfig(); }; });
        $$('[data-pl]', grid).forEach((b) => { b.onclick = () => { ui.pl = b.dataset.pl; applyPrefs(); renderConfig(); }; });
        $$('#cfgLyrSz button', grid).forEach((b) => { b.onclick = () => { ui.lyrSize = b.dataset.sz; applyPrefs(); renderConfig(); }; });
        $$('#cfgDens button', grid).forEach((b) => { b.onclick = () => { ui.density = b.dataset.dn; applyPrefs(); renderConfig(); }; });

        const cv = $('#cfgVol'), cl = $('#cfgLat');
        setRangeBg(cv); setRangeBg(cl);
        cv.oninput = () => { setRangeBg(cv); $('#cfgVolV').textContent = cv.value + '%'; P.setVolume(+cv.value / 100); };
        $('#cfgAuto').onclick = () => { VT.prefs.auto_next = !VT.prefs.auto_next; VT.savePrefs(); VT.changed(); };
        $$('#cfgMode button', grid).forEach((b) => { b.onclick = () => { P.mode = b.dataset.m; VT.changed(); }; });
        $('#cfgCd').onclick = () => { VT.prefs.countdown = !VT.prefs.countdown; VT.savePrefs(); VT.changed(); };
        cl.oninput = () => { setRangeBg(cl); VT.prefs.latency_ms = +cl.value; $('#cfgLatV').textContent = cl.value + ' ms'; VT.savePrefs(); };

        $('#pickAudio').onclick = () => VT.pickFolder('audio_dir');
        $('#rstAudio').onclick = () => {
          VT.prefs.audio_dir = '';
          VT.savePrefs(true);
          VT.toast('音频目录已重置为默认', 'ok');
          VT.refreshState(true);
        };
        $('#pickLyr').onclick = () => VT.pickFolder('lyrics_dir');
        $('#rstLyr').onclick = () => {
          VT.prefs.lyrics_dir = '';
          VT.savePrefs(true);
          VT.toast('歌词目录已重置为默认', 'ok');
          VT.refreshState(true);
        };
        $('#btnOpenLibDir').onclick = () => VT.openFolder({ location: 'library' });
        $('#btnClean').onclick = () => VT.cleanCache();
      }

      /* ================= 全局播放器 ================= */
      $('#pPrev').onclick = () => P.prev();
      $('#pPlay').onclick = () => P.toggle();
      $('#pNext').onclick = () => P.next();
      $('#pMode').onclick = () => P.cycleMode();
      $('#pAuto').onclick = () => { VT.prefs.auto_next = !VT.prefs.auto_next; VT.savePrefs(); VT.changed(); };
      $('#pMute').onclick = () => { P.muted = !P.muted; P.setVolume(P.volume); };
      $('#pVol').oninput = (e) => { P.muted = false; P.setVolume(+e.target.value / 100); };
      $('#pWaveBox').onclick = (e) => {
        if (P.locked || !P.song || !P.duration) return;
        const r = $('#pWaveBox').getBoundingClientRect();
        P.seek(VT.clamp((e.clientX - r.left) / r.width, 0, 1) * P.duration);
      };

      function renderPlayer() {
        const s = P.song;
        const pl = $('#player');
        pl.classList.toggle('rec', R.state === 'recording');
        pl.classList.toggle('loading', P.loading);
        const cov = $('#pbCov');
        if (s) {
          const src = getCover(s);
          if (cov.getAttribute('src') !== src) cov.src = src;
          cov.hidden = false;
        } else {
          cov.hidden = true;
        }
        $('#pbTitle').textContent = s ? s.title : '未选择曲目';
        $('#pbArtist').textContent = s ? (s.artist || '未知歌手') : (VT.songs.length ? '从曲库选一首歌开始' : '导入歌曲后即可开始');
        const playBtn = $('#pPlay');
        if (playBtn.dataset.playing !== String(P.playing)) {
          playBtn.dataset.playing = String(P.playing);
          playBtn.innerHTML = P.playing
            ? '<svg id="pPlayIco" viewBox="0 0 24 24" fill="currentColor"><path d="M6.5 5h4v14h-4zm7 0h4v14h-4z"/></svg>'
            : '<svg id="pPlayIco" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
        }
        $('#pPrev').disabled = P.locked || !s;
        $('#pPlay').disabled = P.locked || (!s && !VT.songs.length);
        $('#pNext').disabled = P.locked || VT.queue.list.length === 0;
        $('#pWaveBox').classList.toggle('locked', P.locked || !s);
        $('#pDur').textContent = VT.fmt(P.duration);

        const mBtn = $('#pMode');
        const mInfo = { seq: [ICO.seq, '顺序播放'], one: [ICO.one, '单曲循环'], shuffle: [ICO.shuf, '随机播放'] }[P.mode] || [ICO.seq, '顺序播放'];
        mBtn.innerHTML = mInfo[0];
        mBtn.title = '播放模式：' + mInfo[1];
        mBtn.classList.toggle('on', P.mode !== 'seq');

        $('#pAuto').classList.toggle('on', VT.prefs.auto_next);
        const muteBtn = $('#pMute');
        muteBtn.innerHTML = P.muted || P.volume === 0 ? ICO.mute : ICO.vol;
        muteBtn.classList.toggle('on', P.muted);
        const vol = $('#pVol');
        vol.value = P.muted ? 0 : Math.round(P.volume * 100);
        setRangeBg(vol);
      }

      function updatePlayerTick(force = false) {
        $('#pCur').textContent = VT.fmt(P.song ? P.t : 0);
        const prog = P.song && P.duration ? VT.clamp(P.t / P.duration, 0, 1) : 0;
        $('#pCurLine').style.left = (prog * 100).toFixed(2) + '%';
        const cv = $('#pWave');
        if (cv && P.song) {
          VT.drawWave(cv, VT.peaks(P.song.id, 300, P.stem), {
            progress: prog,
            played: themeColors.pl,
            color: themeColors.dim,
            bar: 2.5, gap: 1.5,
            force,
          });
        } else if (cv) {
          clearCanvas(cv);
        }
      }

      /* ================= 伴奏分离任务抽屉 ================= */
      function renderJobs() {
        const act = VT.jobs.active;
        const run = act.find((j) => j.status === 'running');
        $('#btnJobs').classList.toggle('busy', !!run);
        $('#jobCnt').hidden = act.length === 0;
        $('#jobCnt').textContent = act.length;
        $('#jobBar').style.setProperty('--p', run ? Math.round(run.pct || 0) + '%' : '0%');
        if (!ui.jobsOpen) return;

        const queued = act.filter((j) => j.status === 'queued').length;
        const list = [...VT.jobs.list].reverse();
        $('#jobs').innerHTML = `
          <div class="ph">
            <span class="en">SEPARATION</span>
            <span class="zh">伴奏分离队列</span>
            <div class="sp"></div>
            <button class="btn xs ic" id="jobsCls">${ICO.x}</button>
          </div>
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;font-size:12px">
            <span class="muted">共 ${list.length} 项 · 排队 ${queued} 首</span>
            <div class="sp"></div>
            ${act.length ? '<button class="btn xs dgr" id="jobsClrAll">全部取消</button>' : ''}
          </div>
          ${list.length ? list.map((j) => {
            const isAct = ['running', 'queued'].includes(j.status);
            const stCls = j.status === 'running' ? 'st-run' : j.status === 'done' ? 'st-done' : '';
            const stLbl = { running: '分离中', queued: '排队中', done: '已完成', cancelled: '已取消', error: '失败' }[j.status] || j.status;
            return `<div class="job${j.status === 'done' ? ' done' : ''}">
              <div class="jt">
                <b>${VT.esc(j.title || '')}</b>
                <span class="tag ${stCls}">${stLbl}</span>
                ${isAct ? `<button class="btn xs" data-jc="${j.id}">取消</button>` : ''}
              </div>
              <div class="jm">${VT.esc(j.msg || '')}${j.status === 'running' ? ` · ${Math.round(j.pct || 0)}%` : ''}</div>
              ${j.status === 'running' || j.status === 'done' ? `<div class="pbar"><i style="--p:${Math.round(j.pct || 0)}%"></i></div>` : ''}
            </div>`;
          }).join('') : '<div class="note" style="padding:20px 0;text-align:center">当前没有分离任务</div>'}`;
        $('#jobsCls').onclick = () => { ui.jobsOpen = false; $('#jobs').classList.remove('open'); };
        if ($('#jobsClrAll')) $('#jobsClrAll').onclick = () => VT.jobs.cancelAll();
        $$('[data-jc]', $('#jobs')).forEach((b) => { b.onclick = () => VT.jobs.cancel(b.dataset.jc); });
      }

      /* ================= 弹窗系统 ================= */
      let modalStack = [];
      function showModal({ en, title, body, foot = '', danger = false, wide = false, fixedH = false, onClose }) {
        const wrap = document.createElement('div');
        wrap.className = 'mdl-wrap';
        wrap.innerHTML = `<div class="mdl${danger ? ' danger' : ''}${wide ? ' wide' : ''}${fixedH ? ' fixed-h' : ''}" role="dialog" aria-modal="true">
          <div class="mdl-h"><div class="t"><span class="en">${VT.esc(en)}</span><h3>${VT.esc(title)}</h3></div><button class="x" aria-label="关闭">${ICO.x}</button></div>
          <div class="mdl-b">${body}</div>
          ${foot ? `<div class="mdl-f">${foot}</div>` : ''}
        </div>`;
        const close = (val) => {
          if (!wrap.isConnected) return;
          wrap.remove();
          modalStack = modalStack.filter((m) => m.wrap !== wrap);
          onClose?.(val);
        };
        $('.x', wrap).onclick = () => close(false);
        wrap.addEventListener('click', (e) => { if (e.target === wrap) close(false); });
        $('#modals').appendChild(wrap);
        modalStack.push({ wrap, close });
        return { wrap, close };
      }

      VT.on('confirm', ({ title, msg, danger, ok, resolve }) => {
        let settled = false;
        const done = (v) => { if (!settled) { settled = true; resolve(v); } };
        const m = showModal({
          en: danger ? 'WARNING' : 'CONFIRM', title, danger,
          body: `<p>${VT.esc(msg)}</p>`,
          foot: `<button class="btn" id="mNo">取消</button><button class="btn ${danger ? 'dgr solid' : 'pri'}" id="mOk">${VT.esc(ok || '确定')}</button>`,
          onClose: () => done(false),
        });
        $('#mNo', m.wrap).onclick = () => { done(false); m.close(); };
        $('#mOk', m.wrap).onclick = () => { done(true); m.close(); };
      });

      VT.on('conflict', ({ file, kind, existing, resolve }) => {
        let settled = false;
        const done = (mode) => { if (!settled) { settled = true; resolve(mode); } };
        const m = showModal({
          en: 'DUPLICATE TRACK', title: `曲库里已有《${existing.title}》`,
          body: `<p>你导入的文件 <b>${VT.esc(file)}</b> 与已有曲目重名，请选择处理方式：</p>
            <div class="opts">
              <button class="opt" data-cm="replace"><b>替换已有${kind === 'audio' ? '音频' : ' MV'} <em>REPLACE</em></b><span>${kind === 'audio' ? '<strong>会清空已分离的伴奏结果并重新分离</strong>，但保留原有录音作品与歌词。' : '替换当前曲目的 MV 文件，音频和分离结果不受影响。'}</span></button>
              <button class="opt" data-cm="keep"><b>作为新歌保留 <em>KEEP BOTH</em></b><span>保留原有曲目，将这份文件作为一首独立新歌导入曲库。</span></button>
              <button class="opt" data-cm="attach"><b>挂到已有曲目 <em>ATTACH</em></b><span>作为附属资源挂到《${VT.esc(existing.title)}》下，不替换原音频。</span></button>
            </div>`,
          foot: '<button class="btn" id="cfCancel">取消导入</button>',
          onClose: () => done(null),
        });
        $$('[data-cm]', m.wrap).forEach((b) => { b.onclick = () => { done(b.dataset.cm); m.close(); }; });
        $('#cfCancel', m.wrap).onclick = () => { done(null); m.close(); };
      });

      const fmtBytes = (b) => {
        const n = Number(b) || 0;
        if (n < 1024) return n + ' B';
        if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
        if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
        return (n / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
      };

      let activeInstallModal = null;
      VT.on('install', ({ resolve }) => {
        let settled = false;
        const done = (v) => { if (!settled) { settled = true; activeInstallModal = null; resolve(v); } };
        const hasGpu = Boolean(VT.state.gpu_name);
        const estText = hasGpu ? '约 2.6 GB（CUDA 加速版）' : '约 600 MB';
        const gpuNote = hasGpu ? `检测到 <b>${VT.esc(VT.state.gpu_name)}</b>，将自动安装 CUDA 加速版 PyTorch + Demucs，` : '伴奏分离使用本地神经网络模型（PyTorch + Demucs），';
        const m = showModal({
          en: 'SEPARATION ENGINE', title: '首次分离需要安装伴奏分离环境',
          body: `<p>${gpuNote}下载体积<b>${estText}</b>，<strong>装一次即可永久离线使用</strong>。</p>
            <div id="instProg" hidden style="margin-top:12px">
              <div style="display:flex;justify-content:space-between;font-size:12.5px;font-weight:800"><span id="instSt">准备下载…</span><span id="instDl">0%</span></div>
              <div class="pbar" style="height:8px"><i id="instBar" style="--p:0%"></i></div>
            </div>`,
          foot: `<button class="btn" id="instLater">稍后再说</button><button class="btn pri" id="instNow">${hasGpu ? '现在安装（CUDA 版）' : '现在安装（约 600 MB）'}</button>`,
          onClose: () => { if (VT.sep.running) VT.cancelInstall(); done(false); },
        });
        activeInstallModal = m;
        $('#instLater', m.wrap).onclick = () => { if (VT.sep.running) VT.cancelInstall(); done(false); m.close(); };
        $('#instNow', m.wrap).onclick = async () => {
          $('#instProg', m.wrap).hidden = false;
          $('#instNow', m.wrap).disabled = true;
          $('#instLater', m.wrap).textContent = '取消安装';
          const ok = await VT.installSep();
          done(ok);
          m.close();
        };
      });

      function updateInstallModal() {
        if (!activeInstallModal || !activeInstallModal.wrap.isConnected) return;
        const w = activeInstallModal.wrap;
        const pct = Math.round(VT.sep.pct || 0);
        const dl = Number(VT.sep.downloaded) || 0;
        const tot = Number(VT.sep.total) || 0;
        const shownDl = tot > 0 ? Math.min(dl, tot) : dl;
        $('#instSt', w).textContent = VT.sep.stage || '准备中…';
        $('#instDl', w).textContent = shownDl > 0
          ? (tot > 0 ? `${fmtBytes(shownDl)} / ${fmtBytes(tot)} · ${pct}%` : `${fmtBytes(shownDl)} · ${pct}%`)
          : `${pct}%`;
        $('#instBar', w).style.setProperty('--p', pct + '%');
      }

      function openEditSongModal(song) {
        const m = showModal({
          en: 'EDIT TRACK', title: '编辑曲目信息',
          body: `<label class="fl">歌曲标题<input class="inp" id="edT" value="${VT.esc(song.title)}"></label>
            <label class="fl">歌手<input class="inp" id="edA" value="${VT.esc(song.artist || '')}"></label>`,
          foot: '<button class="btn" id="edNo">取消</button><button class="btn pri" id="edOk">保存</button>',
        });
        $('#edNo', m.wrap).onclick = () => m.close();
        $('#edOk', m.wrap).onclick = () => {
          const title = $('#edT', m.wrap).value.trim(), artist = $('#edA', m.wrap).value.trim();
          if (!title) return VT.toast('标题不能为空', 'err');
          VT.lib.edit(song.id, { title, artist });
          m.close();
        };
        setTimeout(() => $('#edT', m.wrap)?.focus(), 30);
      }

      function openRenameTakeModal(take) {
        const m = showModal({
          en: 'RENAME TAKE', title: '重命名录音作品',
          body: `<label class="fl">作品名称<input class="inp" id="rnT" value="${VT.esc(take.title)}"></label>`,
          foot: '<button class="btn" id="rnNo">取消</button><button class="btn pri" id="rnOk">保存</button>',
        });
        $('#rnNo', m.wrap).onclick = () => m.close();
        $('#rnOk', m.wrap).onclick = () => {
          const v = $('#rnT', m.wrap).value.trim();
          if (!v) return VT.toast('名称不能为空', 'err');
          VT.takes.update(take.id, { title: v });
          VT.toast('已重命名', 'ok');
          m.close();
        };
        setTimeout(() => $('#rnT', m.wrap)?.focus(), 30);
      }

      function openLyricsSearchModal(song) {
        let tab = 'local';
        const m = showModal({
          en: 'LYRICS LIBRARY', title: `歌词库 · 《${song.title}》`, wide: true, fixedH: true,
          body: `<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;flex-wrap:wrap">
              <div class="seg" id="lsTab">
                <button class="on" data-t="local">本地歌词库</button>
                <button data-t="online">在线搜词</button>
              </div>
              <div class="sp"></div>
              <input type="file" id="lsFileIn" accept=".lrc,.txt" hidden>
              <button class="btn xs" id="lsImportFile">导入 .lrc 文件</button>
            </div>
            <div style="display:flex;gap:8px"><input class="inp" id="lsQ" style="flex:1" value="${VT.esc(song.title)}" placeholder="输入歌名或歌手筛选"><button class="btn pri" id="lsGo">搜索</button></div>
            <div class="ls-res" id="lsRes"><div class="note">正在加载…</div></div>`,
          foot: '<button class="btn" id="lsCls">关闭</button>',
        });
        $('#lsCls', m.wrap).onclick = () => m.close();
        $('#lsImportFile', m.wrap).onclick = () => $('#lsFileIn', m.wrap).click();
        $('#lsFileIn', m.wrap).onchange = async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const text = await f.text();
          await VT.saveLyrics(song.id, text);
          m.close();
        };
        const run = async () => {
          const box = $('#lsRes', m.wrap);
          const q = $('#lsQ', m.wrap).value.trim();
          box.innerHTML = '<div class="note"><span class="spin"></span> 正在搜索…</div>';
          try {
            if (tab === 'local') {
              const data = await VT.searchLocalLyrics(q);
              const res = data.results || [];
              if (!res.length) {
                box.innerHTML = `<div class="note">本地歌词目录里没有匹配「${VT.esc(q)}」的 .lrc 文件，可清空关键词浏览全部，或切换到「在线搜词」。</div>`;
                return;
              }
              box.innerHTML = res.map((r, i) => `<div class="ls-item">
                <div><b>${VT.esc(r.name)}</b> ${r.word ? '<span class="tag pl">逐字</span>' : '<span class="tag">本地 LRC</span>'}<br><small>${VT.esc(r.preview || r.path)}</small></div>
                <button class="btn sm pri" data-loc="${i}">选用</button>
              </div>`).join('');
              $$('[data-loc]', box).forEach((b) => {
                b.onclick = async () => {
                  const item = res[+b.dataset.loc];
                  await VT.applyLocalLyrics(song.id, item.path);
                  m.close();
                };
              });
            } else {
              const res = await VT.searchLyrics(q);
              if (!res.length) {
                box.innerHTML = '<div class="note">没有找到匹配的歌词，试试修改搜索关键词。</div>';
                return;
              }
              box.innerHTML = res.map((r, i) => `<div class="ls-item">
                <div><b>${VT.esc(r.track || r.title || '')}</b> <span class="tag ${r.synced ? 'pl' : ''}">${r.synced ? '逐行同步' : '纯文本'}</span><br><small>${VT.esc(r.artist || '')}${r.album ? ' · ' + VT.esc(r.album) : ''} · ${VT.fmt(r.duration)}</small></div>
                <button class="btn sm pri" data-li="${i}">选用</button>
                ${!r.synced ? '<div class="warnline">⚠ 纯文本不含时间戳，选用后将按平均间隔估算时间，可能无法精准对拍。</div>' : ''}
                <pre>${VT.esc((r.syncedLyrics || r.plainLyrics || '').slice(0, 140))}</pre>
              </div>`).join('');
              $$('[data-li]', box).forEach((b) => {
                b.onclick = () => {
                  const item = res[+b.dataset.li];
                  VT.saveLyrics(song.id, item.synced ? item.syncedLyrics : item.plainLyrics);
                  m.close();
                };
              });
            }
          } catch (err) {
            box.innerHTML = `<div class="hint err">${ICO.warn}<span>${VT.esc(err.message)}</span></div>`;
          }
        };
        $$('#lsTab button', m.wrap).forEach((b) => {
          b.onclick = () => {
            tab = b.dataset.t;
            $$('#lsTab button', m.wrap).forEach((x) => x.classList.toggle('on', x === b));
            run();
          };
        });
        $('#lsGo', m.wrap).onclick = run;
        $('#lsQ', m.wrap).onkeydown = (e) => { if (e.key === 'Enter') run(); };
        run();
      }

      async function openLyricsEditModal(song) {
        const raw = await VT.fetchLyrics(song.id);
        const m = showModal({
          en: 'LRC EDITOR', title: `手动编辑歌词 · 《${song.title}》`, wide: true,
          body: `<div class="note" style="margin-bottom:8px">支持 LRC 时间戳，留空保存将清空歌词。</div>
            <textarea class="inp" id="lrcTa" rows="12" style="width:100%">${VT.esc(raw.lrc || '')}</textarea>`,
          foot: '<button class="btn" id="leNo">取消</button><button class="btn pri" id="leOk">保存歌词</button>',
        });
        $('#leNo', m.wrap).onclick = () => m.close();
        $('#leOk', m.wrap).onclick = () => { VT.saveLyrics(song.id, $('#lrcTa', m.wrap).value); m.close(); };
      }

      /* ================= Toast ================= */
      VT.on('toast', ({ msg, type = 'info' }) => {
        const container = $('#toasts');
        if (!container) return;
        const el = document.createElement('div');
        el.className = `toast t-${type}`;
        const ico = type === 'ok' ? ICO.ok : type === 'err' ? ICO.warn : ICO.info;
        el.innerHTML = `<div class="ti">${ico}</div><span>${VT.esc(msg)}</span><button aria-label="关闭">${ICO.x}</button>`;
        const rm = () => {
          if (!el.isConnected) return;
          el.classList.add('out');
          setTimeout(() => el.remove(), 280);
        };
        $('button', el).onclick = rm;
        container.appendChild(el);
        if (type !== 'err') setTimeout(rm, 3600);
      });

      /* ================= 拖拽导入 ================= */
      const showDrop = () => $('#drop')?.classList.add('show');
      const hideDrop = () => $('#drop')?.classList.remove('show');
      VT.dropzone(showDrop, hideDrop);
      $('#drop').onclick = hideDrop;

      /* ================= 快捷键 ================= */
      VT.bindKeys({
        esc() {
          if (modalStack.length) return modalStack[modalStack.length - 1].close(false);
          if (R.state === 'countdown') return R.cancel();
          if (ui.jobsOpen) { ui.jobsOpen = false; $('#jobs').classList.remove('open'); }
          if ($('#drop').classList.contains('show')) hideDrop();
        },
        search() {
          ui.selMode = 'lib';
          if (ui.page !== 'select') goPage('select', false);
          else renderSelect();
          setTimeout(() => $('#libSearch')?.focus(), 20);
        },
        open() { $('#fileIn')?.click(); },
        sing() { goPage('live'); },
      });

      const onStageEnter = (e) => {
        const tag = (e.target.tagName || '').toLowerCase();
        if (['input', 'textarea', 'select'].includes(tag) || modalStack.length) return;
        if (ui.page === 'select' && ui.selMode === 'stage' && e.key === 'Enter') {
          const cur = VT.songs[ui.carIdx];
          if (cur && !P.locked) { if (P.song?.id !== cur.id) P.load(cur.id, true); goPage('live'); }
        }
      };
      window.addEventListener('keydown', onStageEnter);

      /* ================= 主渲染 & Tick 循环 ================= */
      function renderShell() {
        const hasShell = VT.shell.available;
        $('#shell').hidden = !hasShell;
        $('#winResizes').hidden = !hasShell;
        $('#offline').hidden = !VT.offline;
        if (VT.offline) $('#retrySec').textContent = VT.retryIn || 1;
      }

      function renderNav() {
        const qLen = VT.queue.list.length;
        $('#navQ').textContent = qLen ? qLen : '';
        const tkLen = VT.allTakes().length;
        $('#navTk').textContent = tkLen ? tkLen : '';
        $('#navRec').hidden = !R.busy;
      }

      function renderAll() {
        renderShell();
        renderNav();
        renderPlayer();
        renderJobs();
        updateInstallModal();
        if (ui.page === 'select') renderSelect();
        else if (ui.page === 'queue') renderQueue();
        else if (ui.page === 'live') renderLive();
        else if (ui.page === 'replay') renderReplay();
        else if (ui.page === 'config') renderConfig();
      }

      VT.on('volume', () => {
        renderPlayer();
        const slider = $('#cfgVol');
        if (slider) {
          slider.value = Math.round(P.volume * 100);
          $('#cfgVolV').textContent = slider.value + '%';
          setRangeBg(slider);
        }
      });
      VT.on('player', () => {
        renderPlayer();
        if (ui.page === 'live') renderLiveConsole();
      });
      VT.on('peaks', () => {
        updatePlayerTick(true);
        if (ui.page === 'live') { const tl = $('#liveTl'); if (tl) tl.dataset.ovk = ''; updateLiveTick(); }
        if (ui.page === 'replay') updateWorkbenchTick();
      });
      VT.on('change', renderAll);
      VT.on('tick', () => {
        updatePlayerTick(false);
        updateLiveTick();
        updateWorkbenchTick();
      });

      renderAll();

  }

  mount(document.getElementById('skin-root'));
  VT.refreshState(true);
})();
