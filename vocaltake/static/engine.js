/* =====================================================================
 * VocalTake · Production Frontend Engine (engine.js)
 * ---------------------------------------------------------------------
 * Real FastAPI backend integration + Dual-Track Web Audio + MediaRecorder
 * + MV Video Sync + Take Studio Dual-Track Player + pywebview Bridge
 * + Live Switchable Skin Host (midnight / diary / penlight).
 * ===================================================================== */
(function () {
  const VT = (window.VT = {});
  const subs = {};


  VT.on = (ev, fn) => {
    (subs[ev] = subs[ev] || []).push(fn);
    return fn;
  };
  VT.emit = (ev, d) => {
    const arr = subs[ev];
    if (arr) arr.slice().forEach((f) => { try { f(d); } catch (e) { console.error('[VT]', ev, e); } });
  };
  let changeQueued = false;
  VT.changed = () => {
    if (changeQueued) return;
    changeQueued = true;
    queueMicrotask(() => { changeQueued = false; VT.emit('change'); });
  };
  VT.toast = (msg, type = 'info') => VT.emit('toast', { msg, type });

  /* ---------------- Utils ---------------- */
  VT.fmt = (s) => {
    if (!isFinite(s) || s < 0) s = 0;
    const m = Math.floor(s / 60), ss = Math.floor(s % 60);
    return m + ':' + String(ss).padStart(2, '0');
  };
  VT.fmtMs = (s) => (s < 0 ? '-' : '') + VT.fmt(Math.abs(s)) + '.' + String(Math.floor((Math.abs(s) % 1) * 1000)).padStart(3, '0');
  VT.clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  VT.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function hash(str) { let h = 2166136261; for (const c of String(str || '')) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }
  VT.hash = hash;

  /* 规格 7.3 关键公式 */
  VT.takeLatency = (t) => VT.clamp((t.latency || 0) + (t.nudge || 0) / 1000, -2, 5);
  VT.takeDelay = (t) => Math.round(((t.offset || 0) - VT.takeLatency(t)) * 1000) / 1000;

  /* ---------------- HTTP Helper ---------------- */
  class ApiError extends Error {
    constructor(status, detail) {
      super(typeof detail === 'string' ? detail : '请求失败');
      this.status = status;
      this.detail = detail;
    }
  }
  VT.ApiError = ApiError;

  let offlineTimer = null;
  let retryDelay = 1;
  VT.offline = false;
  VT.retryIn = 0;

  function markOffline() {
    if (!VT.offline) {
      VT.offline = true;
      retryDelay = 1;
      VT.emit('offline', true);
      VT.changed();
      scheduleReconnect();
    }
  }
  function markOnline() {
    if (VT.offline) {
      VT.offline = false;
      VT.retryIn = 0;
      clearTimeout(offlineTimer);
      offlineTimer = null;
      VT.emit('offline', false);
      VT.changed();
      VT.refreshState(true);
    }
  }
  function scheduleReconnect() {
    clearTimeout(offlineTimer);
    if (!VT.offline) return;
    VT.retryIn = retryDelay;
    VT.changed();
    offlineTimer = setTimeout(async () => {
      if (!VT.offline) return;
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        if (res.ok) { markOnline(); return; }
      } catch (_) {}
      retryDelay = Math.min(15, retryDelay * 2);
      scheduleReconnect();
    }, retryDelay * 1000);
  }
  VT.setOffline = (v) => { if (v) markOffline(); else markOnline(); };

  async function api(path, opts = {}) {
    let res;
    try {
      res = await fetch(path, { cache: 'no-store', ...opts });
    } catch (_) {
      markOffline();
      throw new ApiError(0, '与本地服务的连接断了，正在重连…');
    }
    if (VT.offline) markOnline();
    if (res.status === 304) return { _notModified: true };
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json().catch(() => ({})) : await res.text().catch(() => '');
    if (!res.ok) {
      const detail = (data && typeof data === 'object' && 'detail' in data) ? data.detail : (typeof data === 'string' && data ? data : `请求失败 (${res.status})`);
      throw new ApiError(res.status, detail);
    }
    return data;
  }
  VT.api = api;

  /* ---------------- Cover & Peaks ---------------- */
  VT.cover = (song) => {
    if (!song || !song.id) return '';
    return `/api/songs/${song.id}/cover?v=${song.cover_revision || 0}`;
  };

  const peakCache = new Map();
  const peakPending = new Set();
  const emptyPeaks = (n) => new Array(Math.min(200, n)).fill(0.08);

  VT.peaks = (key, n = 600, kind = 'accompaniment') => {
    if (!key) return emptyPeaks(n);
    const buckets = VT.clamp(Math.round(n), 200, kind === 'take' ? 4000 : 20000);
    const song = kind !== 'take' ? VT.song(key) : null;
    const rev = song ? (kind === 'original' ? 0 : (song.stem_revision || 0)) : 0;
    const ck = `${kind}:${key}:${buckets}:${rev}`;
    if (peakCache.has(ck)) return peakCache.get(ck);
    if (!peakPending.has(ck)) {
      peakPending.add(ck);
      const url = kind === 'take'
        ? `/api/takes/${encodeURIComponent(key)}/peaks?buckets=${buckets}`
        : `/api/songs/${encodeURIComponent(key)}/peaks?stem=${encodeURIComponent(kind)}&buckets=${buckets}&v=${rev}`;
      fetch(url)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          peakPending.delete(ck);
          if (d && Array.isArray(d.peaks) && d.peaks.length) {
            peakCache.set(ck, d.peaks);
            VT.emit('peaks', { key, kind });
          }
        })
        .catch(() => { peakPending.delete(ck); });
    }
    // Return any cached resolution for same kind:key while loading
    for (const [k, v] of peakCache) {
      if (k.startsWith(`${kind}:${key}:`)) return v;
    }
    return emptyPeaks(buckets);
  };

  /* ---------------- Lyrics + Romaji->Kana ---------------- */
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
    let output = '', index = 0;
    while (index < text.length) {
      const char = text[index];
      if (char === "'") {
        if (/[bcdfghjklmnpqrstvwxyz]/.test(text[index + 1] || '')) output += 'っ';
        index += 1; continue;
      }
      const three = text.slice(index, index + 3);
      if (ROMAJI_TABLE[three]) { output += ROMAJI_TABLE[three]; index += 3; continue; }
      const two = text.slice(index, index + 2);
      if (ROMAJI_TABLE[two]) { output += ROMAJI_TABLE[two]; index += 2; continue; }
      if (ROMAJI_TABLE[char]) { output += ROMAJI_TABLE[char]; index += 1; continue; }
      if (/[bcdfghjklmnpqrstvwxyz]/.test(char) && text[index + 1] === char) { output += 'っ'; index += 1; continue; }
      if (char === 'n' && (index + 1 >= text.length || /[bcdfghjklmnpqrstvwxyz]/.test(text[index + 1]))) { output += 'ん'; index += 1; continue; }
      if (ROMAJI_PUNCT[char]) { output += ROMAJI_PUNCT[char]; index += 1; continue; }
      if (char === ' ') { index += 1; continue; }
      output += char; index += 1;
    }
    return output;
  }
  function romajiToKana(text) {
    return String(text || '').split(/\s+/).map(romajiTokenToKana).join('');
  }
  function hanCount(text) { return (String(text).match(/[\u3400-\u9fff]/g) || []).length; }
  function pickTranslationGroup(group) {
    const bodies = group.map((item) => item.text.trim()).filter(Boolean);
    const pureChinese = bodies.filter((body) => HAN_RE.test(body) && !LATIN_RE.test(body));
    const withChinese = bodies.filter((body) => HAN_RE.test(body));
    let translation = '';
    if (pureChinese.length) translation = pureChinese.sort((a, b) => hanCount(b) - hanCount(a))[0];
    else if (withChinese.length) translation = withChinese.sort((a, b) => Number(LATIN_RE.test(a)) - Number(LATIN_RE.test(b)) || hanCount(b) - hanCount(a))[0];
    const romaji = bodies.find((body) =>
      LATIN_RE.test(body) && !HAN_RE.test(body) && !KANA_RE.test(body) && !HANGUL_RE.test(body)
      && /[aeiou]/i.test(body) && /^[\x20-\x7e'’.,!?()\-]+$/.test(body)
    ) || '';
    return { translation, romaji };
  }

  const TAG = /\[(\d{1,2}):(\d{1,2}(?:\.\d{1,3})?)\]/g;
  const WTAG = /<(\d{1,2}):(\d{1,2}(?:\.\d{1,3})?)>/g;
  function parseRaw(src) {
    let base = 0; const rows = [];
    for (const raw of String(src || '').split(/\r?\n/)) {
      const off = raw.match(/^\[offset:\s*([+-]?\d+)\]/i);
      if (off) { base = +off[1] / 1000; continue; }
      if (/^\[(ti|ar|al|by|re|ve|length):/i.test(raw)) continue;
      const stamps = [...raw.matchAll(TAG)].map((m) => +m[1] * 60 + +m[2]);
      const body = raw.replace(TAG, '');
      const words = [];
      if (WTAG.test(body)) {
        WTAG.lastIndex = 0;
        const parts = body.split(WTAG);
        for (let i = 1; i < parts.length; i += 3) words.push({ t: +parts[i] * 60 + +parts[i + 1], text: parts[i + 2] });
      }
      const text = body.replace(WTAG, '').trim();
      if (!stamps.length) { if (text) rows.push({ t: null, text, words }); continue; }
      stamps.forEach((t) => rows.push({ t, text, words }));
    }
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].t !== null) continue;
      let j = i; while (j < rows.length && rows[j].t === null) j++;
      const a = i > 0 ? rows[i - 1].t : 0, b = j < rows.length ? rows[j].t : a + (j - i + 1) * 4;
      for (let k = i; k < j; k++) rows[k].t = a + ((b - a) * (k - i + 1)) / (j - i + 1);
      i = j;
    }
    rows.sort((x, y) => x.t - y.t);
    rows.forEach((r) => { r.t -= base; r.words.forEach((w) => (w.t -= base)); });
    return rows;
  }

  VT.parseLRC = (lrc, translation, kanaExplicit) => {
    const lines = parseRaw(lrc).filter((r) => r.text);
    const japanese = lines.some((l) => KANA_RE.test(l.text));
    if (translation) {
      const entries = parseRaw(translation).filter((r) => r.text);
      const groups = new Map();
      for (const e of entries) {
        const k = Math.round(e.t * 20);
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(e);
      }
      for (const l of lines) {
        let g = groups.get(Math.round(l.t * 20));
        if (!g) {
          let nearest = null;
          for (const [k, arr] of groups) {
            const dist = Math.abs(k / 20 - l.t);
            if (dist <= 0.25 && (!nearest || dist < nearest.dist)) nearest = { dist, arr };
          }
          g = nearest?.arr;
        }
        if (!g) continue;
        const picked = pickTranslationGroup(g);
        if (picked.translation) l.trans = picked.translation;
        if (picked.romaji && japanese) l.kana = romajiToKana(picked.romaji);
      }
    }
    if (kanaExplicit) {
      const krows = parseRaw(kanaExplicit).filter((r) => r.text);
      lines.forEach((l) => {
        let best = null;
        for (const x of krows) { if (x.t <= l.t + 0.05) best = x; else break; }
        if (best && Math.abs(best.t - l.t) < 0.6) l.kana = best.text;
      });
    }
    lines.forEach((l, i) => (l.end = lines[i + 1] ? lines[i + 1].t : l.t + 6));
    return lines;
  };
  VT.lineAt = (lines, t) => { let k = -1; for (let i = 0; i < lines.length; i++) { if (lines[i].t <= t) k = i; else break; } return k; };
  VT.lineProgress = (line, t) => {
    if (!line) return 0;
    if (line.words && line.words.length) {
      const W = line.words, total = W.reduce((a, w) => a + [...w.text].length, 0);
      if (!total) return 0;
      let done = 0;
      for (let i = 0; i < W.length; i++) {
        const w = W[i], n = [...w.text].length, next = W[i + 1] ? W[i + 1].t : Math.min(line.end, w.t + 0.6);
        if (t >= next) { done += n; continue; }
        if (t >= w.t) done += n * VT.clamp((t - w.t) / Math.max(0.05, next - w.t), 0, 1);
        break;
      }
      return VT.clamp(done / total, 0, 1);
    }
    return VT.clamp((t - line.t) / Math.max(0.3, (line.end - line.t) * 0.9), 0, 1);
  };

  const lyricsCache = new Map();
  const lyricsPending = new Set();
  VT.lyricsVersion = 0;

  VT.getLyrics = (sid) => {
    if (!sid) return { lrc: '', translation: '', kana: '', source: null };
    if (lyricsCache.has(sid)) return lyricsCache.get(sid);
    const s = VT.song(sid);
    if (!s || !s.has_lyrics) return { lrc: '', translation: '', kana: '', source: null };
    if (!lyricsPending.has(sid)) {
      lyricsPending.add(sid);
      api(`/api/songs/${encodeURIComponent(sid)}/lyrics`)
        .then((d) => {
          lyricsPending.delete(sid);
          lyricsCache.set(sid, { lrc: d.lrc || '', translation: d.translation || '', kana: '', source: d.source || null });
          VT.lyricsVersion++;
          VT.changed();
        })
        .catch(() => { lyricsPending.delete(sid); });
    }
    return { lrc: '', translation: '', kana: '', source: null };
  };

  VT.fetchLyrics = async (sid) => {
    if (!sid) return { lrc: '', translation: '', kana: '', source: null };
    if (lyricsCache.has(sid)) return lyricsCache.get(sid);
    const s = VT.song(sid);
    if (!s || !s.has_lyrics) return { lrc: '', translation: '', kana: '', source: null };
    try {
      const d = await api(`/api/songs/${encodeURIComponent(sid)}/lyrics`);
      const obj = { lrc: d.lrc || '', translation: d.translation || '', kana: '', source: d.source || null };
      lyricsCache.set(sid, obj);
      VT.lyricsVersion++;
      VT.changed();
      return obj;
    } catch (_) {
      return { lrc: '', translation: '', kana: '', source: null };
    }
  };

  VT.saveLyrics = async (sid, lrc) => {
    try {
      await api(`/api/songs/${encodeURIComponent(sid)}/lyrics`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lrc: String(lrc || '') }),
      });
      lyricsCache.delete(sid);
      await VT.refreshState(true);
      VT.getLyrics(sid);
      VT.lyricsVersion++;
      VT.toast(lrc && lrc.trim() ? '歌词已保存' : '歌词已删除', 'ok');
      VT.changed();
    } catch (e) {
      VT.toast(e.message, 'err');
    }
  };

  VT.searchLyrics = async (q) => {
    const d = await api(`/api/lyrics/search?q=${encodeURIComponent(q || '')}`);
    return d.results || [];
  };

  VT.searchLocalLyrics = async (q) => {
    const d = await api(`/api/lyrics/local?q=${encodeURIComponent(q || '')}`);
    return d;
  };

  VT.applyLocalLyrics = async (sid, path) => {
    try {
      const d = await api(`/api/songs/${encodeURIComponent(sid)}/lyrics/local`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path }),
      });
      lyricsCache.delete(sid);
      await VT.refreshState(true);
      await VT.fetchLyrics(sid);
      VT.toast(`已选用本地歌词：${d.name || ''}`, 'ok');
    } catch (e) {
      VT.toast(e.message, 'err');
    }
  };

  /* ---------------- Core State ---------------- */
  VT.songs = [];
  VT.song = (id) => VT.songs.find((s) => s.id === id);
  VT.allTakes = () => VT.songs.flatMap((s) => s.takes || []).sort((a, b) => (b.created || 0) - (a.created || 0));

  VT.prefs = { volume: 80, auto_next: true, countdown: true, latency_ms: 120, audio_dir: '', lyrics_dir: '', queue: [], current: null };
  VT.state = { gpu: false, gpu_name: '', gpu_ready: false, ffmpeg: false, model_ready: false, demucs: false, root: '', revision: 0, frozen: false, defaults: { audio_dir: '', lyrics_dir: '', source: 'home' }, folder_state: { audio: null, lyrics: null } };

  let prefsTimer = null;
  VT.savePrefs = (immediate = false) => {
    const send = () => {
      api('/api/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(VT.prefs),
      }).catch((e) => { if (e.status) VT.toast(e.message, 'err'); });
    };
    clearTimeout(prefsTimer);
    if (immediate) send();
    else prefsTimer = setTimeout(send, 250);
  };

  /* ---------------- Queue ---------------- */
  VT.queue = {
    get list() { return (VT.prefs.queue || []).map(VT.song).filter(Boolean); },
    add(id) {
      if (VT.prefs.queue.includes(id)) return VT.toast('已经在点歌台里啦');
      VT.prefs.queue.push(id);
      VT.savePrefs();
      const s = VT.song(id);
      VT.toast(`已点《${s ? s.title : ''}》`, 'ok');
      VT.changed();
    },
    up(id) {
      const q = VT.prefs.queue, i = q.indexOf(id);
      if (i > 0) { [q[i - 1], q[i]] = [q[i], q[i - 1]]; VT.savePrefs(); VT.changed(); }
    },
    top(id) {
      const q = VT.prefs.queue, i = q.indexOf(id);
      if (i > 0) { q.splice(i, 1); q.unshift(id); VT.savePrefs(); VT.changed(); }
    },
    remove(id) {
      VT.prefs.queue = VT.prefs.queue.filter((x) => x !== id);
      VT.savePrefs();
      VT.changed();
    },
    clear() {
      VT.confirm({ title: '清空点歌台？', msg: '只会清空排队顺序，曲目本身不受影响。', ok: '清空' }).then((y) => {
        if (y) { VT.prefs.queue = []; VT.savePrefs(true); VT.changed(); }
      });
    },
    shift() {
      const id = VT.prefs.queue.shift();
      VT.savePrefs();
      return id;
    },
  };

  /* ---------------- Real Dual-Track Audio + MV Video Player ---------------- */
  const audioMain = new Audio();
  const audioVoc = new Audio();
  audioMain.preload = 'auto';
  audioVoc.preload = 'auto';
  let pendingMetadata = null;
  let vocErrorNotified = false;
  let boundVideo = null;
  let boundVideoSid = null;
  let offsetTimer = null;

  function audioUrl(song, stem, key) {
    const rev = stem === 'original' ? 0 : (song.stem_revision || 0);
    return `/api/songs/${encodeURIComponent(song.id)}/audio?stem=${encodeURIComponent(stem)}&key=${key}&v=${rev}`;
  }

  function applyVolumes() {
    const master = P.muted ? 0 : P.volume;
    const dual = P.song && P.song.has_stems && P.stem === 'accompaniment';
    audioMain.volume = VT.clamp(dual ? master * P.inst : master, 0, 1);
    audioVoc.volume = VT.clamp(dual ? master * P.voc : 0, 0, 1);
  }

  let lastVocSync = 0;
  let vocPlayPending = false;
  let lastVidSync = 0;
  let loadFailSafeTimer = null;

  function syncVocalTrack(forceSeek = false) {
    const needVoc = !!(P.song && P.song.has_stems && P.stem === 'accompaniment' && P.voc > 0.001);
    if (!needVoc) {
      if (!audioVoc.paused) audioVoc.pause();
      return;
    }
    const wantSrc = audioUrl(P.song, 'vocals', P.key);
    if (audioVoc._vtSrc !== wantSrc) {
      audioVoc._vtSrc = wantSrc;
      vocErrorNotified = false;
      vocPlayPending = false;
      audioVoc.src = wantSrc;
      audioVoc.load();
    }
    const now = performance.now();
    const drift = Math.abs((audioVoc.currentTime || 0) - (audioMain.currentTime || 0));
    if (audioVoc.readyState >= 2 && !audioVoc.seeking && (forceSeek || (drift > 0.08 && now - lastVocSync > 350))) {
      lastVocSync = now;
      try { audioVoc.currentTime = audioMain.currentTime || 0; } catch (_) {}
    }
    if (!audioMain.paused) {
      if (audioVoc.paused && audioVoc.readyState >= 2 && !vocPlayPending) {
        vocPlayPending = true;
        audioVoc.play().catch(() => {}).finally(() => { vocPlayPending = false; });
      }
    } else if (!audioVoc.paused) {
      audioVoc.pause();
    }
  }

  function syncVideoTrack(forceSeek = false) {
    if (!boundVideo || !P.song || !P.song.has_video || P.view !== 'mv') return;
    if (boundVideoSid !== `${P.song.id}:${P.song.video_revision || 0}`) {
      boundVideoSid = `${P.song.id}:${P.song.video_revision || 0}`;
      boundVideo.muted = true;
      boundVideo.playsInline = true;
      boundVideo.poster = `/api/songs/${encodeURIComponent(P.song.id)}/poster?v=${P.song.video_revision || 0}`;
      boundVideo.src = `/api/songs/${encodeURIComponent(P.song.id)}/video?v=${P.song.video_revision || 0}`;
      boundVideo.load();
    }
    const now = performance.now();
    if (boundVideo.readyState >= 2 && !boundVideo.seeking && (forceSeek || (Math.abs((boundVideo.currentTime || 0) - (audioMain.currentTime || 0)) > 0.35 && now - lastVidSync > 500))) {
      lastVidSync = now;
      try { boundVideo.currentTime = audioMain.currentTime || 0; } catch (_) {}
    }
    if (!audioMain.paused && boundVideo.paused && boundVideo.readyState >= 2) boundVideo.play().catch(() => {});
    else if (audioMain.paused && !boundVideo.paused) boundVideo.pause();
  }

  audioMain.addEventListener('loadstart', () => {
    if (!P.loading) { P.loading = true; VT.emit('player'); }
  });
  audioMain.addEventListener('canplay', () => {
    clearTimeout(loadFailSafeTimer);
    if (P.loading) { P.loading = false; VT.emit('player'); }
  });
  audioMain.addEventListener('playing', () => {
    clearTimeout(loadFailSafeTimer);
    P.loading = false;
    P.playing = true;
    syncVocalTrack(true);
    syncVideoTrack(true);
    VT.emit('player');
    VT.changed();
  });
  audioMain.addEventListener('pause', () => {
    if (!P._swapping) {
      P.playing = false;
      audioVoc.pause();
      if (boundVideo) boundVideo.pause();
      VT.emit('player');
      VT.changed();
    }
  });
  audioMain.addEventListener('ended', () => { P.ended(); });
  audioMain.addEventListener('error', () => {
    clearTimeout(loadFailSafeTimer);
    P.loading = false;
    P.playing = false;
    P._swapping = false;
    if (P.song) VT.toast('音频加载失败，请稍后重试', 'err');
    VT.emit('player');
    VT.changed();
  });

  audioVoc.addEventListener('error', () => {
    if (P.voc > 0 && !vocErrorNotified) {
      vocErrorNotified = true;
      P.voc = 0;
      applyVolumes();
      VT.toast('原唱人声轨加载失败，已将人声推子归零', 'err');
      VT.changed();
    }
  });

  const P = (VT.player = {
    song: null, playing: false, t: 0, stem: 'accompaniment', key: 0,
    volume: 0.8, muted: false, inst: 1, voc: 0, mode: 'seq', loading: false,
    ab: { a: null, b: null, loop: false }, view: 'lyrics', _swapping: false,
    _audio: audioMain,
    get duration() { return (isFinite(audioMain.duration) && audioMain.duration > 0) ? audioMain.duration : (P.song ? (P.song.duration || 0) : 0); },
    get locked() { return VT.rec.busy; },

    bindVideo(el) {
      if (boundVideo === el) { syncVideoTrack(); return; }
      if (boundVideo) {
        boundVideo.onerror = null;
        boundVideo.pause();
        boundVideo.removeAttribute('src');
        boundVideo.load();
      }
      boundVideo = el || null;
      boundVideoSid = null;
      if (boundVideo) {
        boundVideo.muted = true;
        boundVideo.onerror = () => {
          if (P.song) boundVideo.poster = `/api/songs/${encodeURIComponent(P.song.id)}/poster?v=${P.song.video_revision || 0}`;
        };
        syncVideoTrack(true);
      }
    },

    load(id, autoplay = true) {
      if (P.locked) return VT.toast('录音中不能切歌', 'err');
      const s = VT.song(id); if (!s) return;
      const sameSong = P.song && P.song.id === s.id;
      P.song = s;
      if (!sameSong) {
        P.t = 0; P.key = 0; P.ab = { a: null, b: null, loop: false };
        P.stem = s.has_stems ? 'accompaniment' : 'original';
        P.voc = 0; P.view = 'lyrics';
      }
      VT.prefs.current = id;
      VT.savePrefs();
      VT.getLyrics(id);
      P._loadSource(autoplay, 0);
      VT.changed();
    },

    _loadSource(autoplay, seekTo) {
      if (!P.song) return;
      VT.studio.pause();
      P._swapping = true;
      P.loading = true;
      clearTimeout(loadFailSafeTimer);
      loadFailSafeTimer = setTimeout(() => {
        if (P.loading || P._swapping) {
          P.loading = false;
          P._swapping = false;
          VT.emit('player');
          VT.changed();
        }
      }, 10000);
      const url = audioUrl(P.song, P.stem, P.key);
      if (pendingMetadata) {
        audioMain.removeEventListener('loadedmetadata', pendingMetadata);
        audioMain.removeEventListener('canplay', pendingMetadata);
      }
      audioMain.pause();
      audioMain.src = url;
      audioMain.load();
      audioVoc._vtSrc = null;
      audioVoc.pause();
      applyVolumes();
      let settled = false;
      const onReady = () => {
        if (settled) return;
        settled = true;
        clearTimeout(loadFailSafeTimer);
        audioMain.removeEventListener('loadedmetadata', onReady);
        audioMain.removeEventListener('canplay', onReady);
        pendingMetadata = null;
        if (seekTo > 0) { try { audioMain.currentTime = seekTo; } catch (_) {} }
        P.t = audioMain.currentTime || 0;
        P._swapping = false;
        P.loading = false;
        if (autoplay) {
          audioMain.play().then(() => { P.playing = true; syncVocalTrack(true); syncVideoTrack(true); VT.emit('player'); VT.changed(); }).catch(() => { P.playing = false; VT.emit('player'); VT.changed(); });
        } else {
          P.playing = false;
          VT.emit('player');
          VT.changed();
        }
      };
      pendingMetadata = onReady;
      audioMain.addEventListener('loadedmetadata', onReady);
      audioMain.addEventListener('canplay', onReady);
      VT.emit('player');
    },

    toggle() {
      if (P.locked) return;
      if (!P.song) {
        const first = VT.prefs.queue[0] || VT.songs[0]?.id;
        if (first) P.load(first, true);
        return;
      }
      if (!audioMain.src || audioMain.error) return P._loadSource(true, P.t);
      if (P.playing) P.pause(); else P.play();
    },

    play() {
      if (!P.song) return;
      VT.studio.pause();
      if (!audioMain.src || audioMain.error) return P._loadSource(true, P.t);
      applyVolumes();
      audioMain.play().catch(e => { if (e.name !== 'AbortError') VT.toast('无法播放：' + e.message, 'err'); });
    },

    pause() {
      if (P.locked) return;
      audioMain.pause();
      audioVoc.pause();
      if (boundVideo) boundVideo.pause();
      P.playing = false;
      VT.changed();
    },

    seek(t) {
      if (P.locked || !P.song) return;
      const target = VT.clamp(t, 0, P.duration || 0);
      P.t = target;
      if (audioMain.readyState >= 1) {
        try { audioMain.currentTime = target; } catch (_) {}
      }
      syncVocalTrack(true);
      syncVideoTrack(true);
      VT.emit('tick');
      VT.changed();
    },

    prev() {
      if (P.locked || !P.song) return;
      if (P.t > 3) return P.seek(0);
      const all = VT.songs, i = all.indexOf(P.song);
      if (all.length) P.load(all[(i - 1 + all.length) % all.length].id, true);
    },

    next() {
      if (P.locked) return;
      const id = VT.queue.shift();
      if (!id) return VT.toast('点歌台空了');
      P.load(id, true);
    },

    ended() {
      if (VT.rec.busy) { VT.rec.stop(); return; }
      if (P.mode === 'one') { P.seek(0); P.play(); return; }
      if (!VT.prefs.auto_next || !VT.prefs.queue.length) {
        P.playing = false;
        audioVoc.pause();
        if (boundVideo) boundVideo.pause();
        VT.changed();
        return;
      }
      let id;
      if (P.mode === 'shuffle') {
        const q = VT.prefs.queue;
        id = q.splice(Math.floor(Math.random() * q.length), 1)[0];
        VT.savePrefs();
      } else id = VT.queue.shift();
      if (id) P.load(id, true);
    },

    setStem(st) {
      if (P.locked) return VT.toast('录音中不能切换音轨', 'err');
      if (!P.song || (!P.song.has_stems && st !== 'original')) return;
      if (P.stem === st) return;
      const wasPlaying = P.playing, curT = P.t;
      P.stem = st;
      P._loadSource(wasPlaying, curT);
      VT.changed();
    },

    setKey(k) {
      if (P.locked) return VT.toast('录音中不能变调', 'err');
      if (!P.song) return;
      k = VT.clamp(Math.round(k), -6, 6);
      if (k === P.key) return;
      const wasPlaying = P.playing, curT = P.t;
      P.key = k;
      P._loadSource(wasPlaying, curT);
      // 规格 4.3.5 预生成相邻两个调性
      const neighbors = [k - 1, k + 1].filter((x) => x >= -6 && x <= 6);
      if (neighbors.length) {
        api(`/api/songs/${encodeURIComponent(P.song.id)}/prewarm`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ keys: neighbors, stem: P.stem }),
        }).catch(() => {});
      }
      VT.changed();
    },

    setVolume(v) {
      P.volume = VT.clamp(v, 0, 1);
      VT.prefs.volume = Math.round(P.volume * 100);
      applyVolumes();
      VT.savePrefs();
      VT.emit('volume');
    },

    setMix(inst, voc) {
      if (inst != null) P.inst = VT.clamp(inst, 0, 1);
      if (voc != null) P.voc = VT.clamp(voc, 0, 1);
      applyVolumes();
      syncVocalTrack();
    },

    cycleMode() { P.mode = { seq: 'one', one: 'shuffle', shuffle: 'seq' }[P.mode]; VT.changed(); },
    setA(t = P.t) { P.ab.a = t; if (P.ab.b != null && P.ab.b <= t) P.ab.b = null; VT.changed(); },
    setB(t = P.t) { if (P.ab.a == null) return VT.toast('先设 A 点'); if (t <= P.ab.a) return VT.toast('B 点要在 A 点之后'); P.ab.b = t; VT.changed(); },
    clearAB() { P.ab = { a: null, b: null, loop: false }; VT.changed(); },
    toggleLoop() { if (P.ab.b == null || P.locked) return; P.ab.loop = !P.ab.loop; VT.changed(); },

    setLyricsOffset(ms) {
      if (!P.song) return;
      const val = VT.clamp(Math.round(ms), -10000, 10000);
      P.song.lyrics_offset = val;
      VT.changed();
      const sid = P.song.id;
      clearTimeout(offsetTimer);
      offsetTimer = setTimeout(() => {
        api(`/api/songs/${encodeURIComponent(sid)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lyrics_offset: val }),
        }).catch((e) => VT.toast(e.message, 'err'));
      }, 300);
    },
  });

  /* ---------------- Real Take Studio Dual-Track Audio Player ---------------- */
  const stRef = new Audio();
  const stVoc = new Audio();
  stRef.preload = 'auto';
  stVoc.preload = 'auto';

  const ST = (VT.studio = {
    take: null, mode: 'mix', playing: false, t: 0,
    instGain: 1.0, vocGain: 1.0,
    refM: false, refS: false, takeM: false, takeS: false,
    get duration() { return ST.take ? Math.max(0.1, ST.take.duration || 0) : 0; },

    open(take, mode = 'mix') {
      ST.close();
      if (!take) return;
      P.pause();
      ST.take = take;
      ST.mode = mode;
      ST.t = 0;
      ST.playing = false;
      ST._loadTracks();
    },

    close() {
      ST.pause();
      ST.take = null;
      ST.t = 0;
      stRef.removeAttribute('src');
      stVoc.removeAttribute('src');
    },

    setMode(mode) {
      if (ST.mode === mode) return;
      const was = ST.playing, cur = ST.t;
      ST.mode = mode;
      ST._loadTracks();
      ST.seek(cur);
      if (was) ST.play();
    },

    _loadTracks() {
      if (!ST.take) return;
      const song = VT.song(ST.take.song_id);
      if (!song) return;
      const refStem = ST.mode === 'cmp'
        ? (song.has_stems ? 'vocals' : 'original')
        : (song.has_stems ? 'accompaniment' : 'original');
      const refUrl = audioUrl(song, refStem, ST.take.key || 0);
      const vocUrl = `/api/takes/${encodeURIComponent(ST.take.id)}/vocal`;
      if (stRef._vtSrc !== refUrl) { stRef._vtSrc = refUrl; stRef.src = refUrl; stRef.load(); }
      if (stVoc._vtSrc !== vocUrl) { stVoc._vtSrc = vocUrl; stVoc.src = vocUrl; stVoc.load(); }
      ST._applyVol();
    },

    _applyVol() {
      if (!ST.take) return;
      if (ST.mode === 'mix') {
        stRef.volume = VT.clamp(ST.instGain / 1.5, 0, 1);
        stVoc.volume = VT.clamp(ST.vocGain / 1.5, 0, 1);
      } else {
        const refOn = ST.takeS ? ST.refS : !ST.refM;
        const vocOn = ST.refS ? ST.takeS : !ST.takeM;
        stRef.volume = refOn ? 0.85 : 0;
        stVoc.volume = vocOn ? 0.95 : 0;
      }
    },

    setGains(inst, voc) {
      if (inst != null) ST.instGain = VT.clamp(inst, 0, 1.5);
      if (voc != null) ST.vocGain = VT.clamp(voc, 0, 1.5);
      ST._applyVol();
    },

    setMuteSolo(refM, refS, takeM, takeS) {
      ST.refM = !!refM; ST.refS = !!refS; ST.takeM = !!takeM; ST.takeS = !!takeS;
      ST._applyVol();
    },

    syncRef(force = false) {
      if (!ST.take) return;
      const delay = VT.takeDelay(ST.take);
      const refTarget = delay + ST.t;
      if (refTarget < 0) {
        if (!stRef.paused) stRef.pause();
        return;
      }
      if (force || Math.abs((stRef.currentTime || 0) - refTarget) > 0.06) {
        try { stRef.currentTime = refTarget; } catch (_) {}
      }
      if (ST.playing && stRef.paused) stRef.play().catch(() => {});
    },

    seek(t) {
      if (!ST.take) return;
      ST.t = VT.clamp(t, 0, ST.duration);
      try { stVoc.currentTime = ST.t; } catch (_) {}
      ST.syncRef(true);
    },

    play() {
      if (!ST.take) return;
      P.pause();
      if (ST.t >= ST.duration - 0.05) ST.t = 0;
      ST._applyVol();
      try { stVoc.currentTime = ST.t; } catch (_) {}
      ST.playing = true;
      stVoc.play().catch(() => { ST.playing = false; });
      ST.syncRef(true);
    },

    pause() {
      ST.playing = false;
      stRef.pause();
      stVoc.pause();
    },

    toggle() { if (ST.playing) ST.pause(); else ST.play(); },
  });

  stVoc.addEventListener('ended', () => { ST.pause(); ST.t = 0; });

  /* ---------------- Main Animation Frame Loop ---------------- */
  let lastFrame = performance.now();
  function frame(now) {
    const active = P.playing || ST.playing || VT.rec.busy || VT.rec.monitor;
    const minInterval = active ? 32 : 200;
    if (now - lastFrame < minInterval) { requestAnimationFrame(frame); return; }
    const dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;
    if (P.song && !P._swapping) {
      if (!audioMain.paused) {
        P.t = audioMain.currentTime || 0;
        if (P.ab.loop && P.ab.b != null && P.t >= P.ab.b) {
          P.seek(P.ab.a);
        }
        if (VT.rec.state === 'recording' && VT.rec.punch && P.t >= VT.rec.punch.end) {
          VT.rec.stop();
        }
        syncVocalTrack(false);
        syncVideoTrack(false);
      }
    }
    if (ST.playing && ST.take) {
      ST.t = stVoc.currentTime || 0;
      ST.syncRef(false);
    }
    VT.rec._frame(dt);
    VT.emit('tick');
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  /* ---------------- Real Recording (getUserMedia + MediaRecorder + AnalyserNode) ---------------- */
  let recCtx = null, recStream = null, recSource = null, recAnalyser = null, recMonitorGain = null, recRecorder = null;
  let recDeviceId = '', recChunks = [], recLevelBuf = null, recLastLevel = 0, recStartPerf = 0;
  let deviceList = [];

  function notifyShellRecording(active) {
    try { window.pywebview?.api?.set_recording?.(Boolean(active)); } catch (_) {}
  }

  const R = (VT.rec = {
    state: 'idle', // idle | mic | track | countdown | recording | saving
    mic: null,
    devices: [],
    monitor: false,
    monitorGain: 0.8,
    level: 0,
    elapsed: 0,
    count: 0,
    punch: null,
    get busy() { return R.state !== 'idle'; },

    async connect(deviceId) {
      if (recStream && (!deviceId || deviceId === recDeviceId)) return;
      if (!navigator.mediaDevices?.getUserMedia) {
        VT.toast('当前环境无法访问麦克风', 'err');
        throw new Error('no getUserMedia');
      }
      R.state = 'mic';
      VT.changed();
      try {
        recCtx ||= new (window.AudioContext || window.webkitAudioContext)();
        await recCtx.resume();
        const audioConstraints = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 };
        if (deviceId) audioConstraints.deviceId = { exact: deviceId };
        const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
        R.disconnect(true);
        recStream = stream;
        const track = stream.getAudioTracks()[0];
        recDeviceId = track.getSettings().deviceId || deviceId || '';
        R.mic = track.label || '麦克风已连接';
        recSource = recCtx.createMediaStreamSource(stream);
        recAnalyser = recCtx.createAnalyser();
        recAnalyser.fftSize = 512;
        recLevelBuf = new Uint8Array(recAnalyser.fftSize);
        recMonitorGain = recCtx.createGain();
        recMonitorGain.gain.value = R.monitor ? R.monitorGain : 0;
        recSource.connect(recAnalyser);
        recSource.connect(recMonitorGain).connect(recCtx.destination);

        track.addEventListener('ended', () => {
          if (recStream !== stream) return;
          if (R.state === 'recording') R.stop();
          R.disconnect(true);
          VT.toast('麦克风已断开，插回去后重新连接一下', 'err');
          VT.changed();
        });

        const devs = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'audioinput');
        deviceList = devs;
        R.devices = devs.map((d, i) => d.label || `麦克风 ${i + 1}`);
        R.state = 'idle';
        VT.toast('麦克风已连接：' + R.mic, 'ok');
        VT.changed();
      } catch (e) {
        R.state = 'idle';
        VT.toast('麦克风连接失败：' + (e.message || '请检查权限'), 'err');
        VT.changed();
        throw e;
      }
    },

    disconnect(silent = false) {
      if (recStream) { recStream.getTracks().forEach((t) => t.stop()); recStream = null; }
      try { recSource?.disconnect(); } catch (_) {}
      try { recMonitorGain?.disconnect(); } catch (_) {}
      recSource = null; recAnalyser = null; recMonitorGain = null;
      R.mic = null; R.monitor = false; R.level = 0;
      if (!silent) VT.changed();
    },

    setDevice(label) {
      const idx = R.devices.indexOf(label);
      const dev = deviceList[idx];
      if (dev) R.connect(dev.deviceId).catch(() => {});
    },

    unplug() { R.disconnect(false); VT.toast('麦克风已断开', 'err'); },

    toggleMonitor() {
      R.monitor = !R.monitor;
      if (recMonitorGain) recMonitorGain.gain.value = R.monitor ? R.monitorGain : 0;
      if (R.monitor) VT.toast('返听已开：请戴上耳机，否则会啸叫哦');
      VT.changed();
    },

    async start(opts = {}) {
      if (R.busy || !P.song) return;
      if (opts.punch) {
        const tk = P.song.takes?.[0];
        if (!tk) return VT.toast('先完整录一遍，再用片段重录', 'err');
        if (P.ab.a == null || P.ab.b == null || P.ab.b <= P.ab.a) return VT.toast('先设 A、B 点', 'err');
        if (P.ab.a < tk.offset - 0.02 || P.ab.b > tk.offset + tk.duration + 0.02) {
          return VT.toast('A/B 超出最近一条作品的范围，请重新选点', 'err');
        }
        R.punch = { start: P.ab.a, end: P.ab.b, target: tk.id };
      } else {
        R.punch = null;
      }
      try {
        if (!recStream) await R.connect(recDeviceId);
      } catch (_) { return; }

      R.state = 'track';
      VT.changed();

      audioMain.pause();
      if (!audioMain.src) P._loadSource(false, 0);
      if (R.punch || opts.fromStart) {
        P.t = R.punch ? R.punch.start : 0;
        audioMain.currentTime = P.t;
      }
      if (R.punch) P.ab.loop = false;

      if (VT.prefs.countdown) {
        R.state = 'countdown';
        for (R.count = 3; R.count > 0; R.count--) {
          VT.changed();
          await new Promise((r) => setTimeout(r, 900));
          if (R.state !== 'countdown') return;
        }
      }

      const sid = P.song.id;
      const key = P.key;
      const offset = P.t;
      recChunks = [];
      const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t));
      try {
        recRecorder = new MediaRecorder(recStream, mimeType ? { mimeType, audioBitsPerSecond: 128000 } : undefined);
      } catch (e) {
        R.state = 'idle';
        VT.toast('无法启动录音：' + e.message, 'err');
        return VT.changed();
      }

      recRecorder.ondataavailable = (ev) => { if (ev.data && ev.data.size) recChunks.push(ev.data); };
      recRecorder.onerror = () => {
        notifyShellRecording(false);
        audioMain.pause();
        R.state = 'idle';
        VT.toast('录音意外中断', 'err');
        VT.changed();
      };
      recRecorder.onstop = () => { void R._save({ sid, key, offset, mimeType: recRecorder.mimeType, punch: R.punch }); };

      try {
        await audioMain.play();
      } catch (e) {
        R.state = 'idle';
        VT.toast('无法播放伴奏：' + e.message, 'err');
        return VT.changed();
      }

      recStartPerf = performance.now();
      R.elapsed = 0;
      R.state = 'recording';
      notifyShellRecording(true);
      recRecorder.start(200);
      VT.changed();
    },

    cancel() {
      if (R.state === 'countdown') { R.state = 'idle'; R.punch = null; VT.changed(); }
    },

    stop() {
      if (R.state === 'countdown') return R.cancel();
      if (R.state !== 'recording') return;
      R.state = 'saving';
      audioMain.pause();
      audioVoc.pause();
      VT.changed();
      if (recRecorder && recRecorder.state === 'recording') {
        recRecorder.stop();
      } else {
        R.state = 'idle';
        VT.changed();
      }
    },

    async _save({ sid, key, offset, mimeType, punch }) {
      const blob = new Blob(recChunks, { type: mimeType || 'audio/webm' });
      if (blob.size < 2048) {
        R.state = 'idle';
        R.punch = null;
        notifyShellRecording(false);
        VT.toast('录音太短，未保存', 'err');
        return VT.changed();
      }
      try {
        const fd = new FormData();
        fd.append('file', blob, 'take.webm');
        fd.append('offset', String(offset));
        fd.append('key', String(key));
        let tk = await api(`/api/songs/${encodeURIComponent(sid)}/takes`, { method: 'POST', body: fd });
        if (punch) {
          const pfd = new FormData();
          pfd.append('source', tk.id);
          pfd.append('start', String(punch.start));
          pfd.append('end', String(punch.end));
          const merged = await api(`/api/takes/${encodeURIComponent(punch.target)}/punch`, { method: 'POST', body: pfd });
          // 规格 4.6.2 合并成功后删掉临时 take
          await api(`/api/takes/${encodeURIComponent(tk.id)}`, { method: 'DELETE' }).catch(() => {});
          tk = merged;
          VT.toast('片段已合并进新作品，原作品还在', 'ok');
        } else {
          VT.toast(`作品已保存（${VT.fmt(tk.duration || R.elapsed)}）`, 'ok');
        }
        R.state = 'idle';
        R.punch = null;
        await VT.refreshState(true);
        VT.emit('take-saved', tk);
      } catch (e) {
        R.state = 'idle';
        R.punch = null;
        VT.toast('保存录音失败：' + e.message, 'err');
        VT.changed();
      } finally { notifyShellRecording(false); }
    },

    _frame() {
      if (R.state === 'recording') {
        R.elapsed = (performance.now() - recStartPerf) / 1000;
      }
      const now = performance.now();
      if (recAnalyser && recLevelBuf && now - recLastLevel >= 75) {
        recLastLevel = now;
        recAnalyser.getByteTimeDomainData(recLevelBuf);
        let peak = 0;
        for (let i = 0; i < recLevelBuf.length; i++) {
          const v = Math.abs(recLevelBuf[i] - 128) / 128;
          if (v > peak) peak = v;
        }
        R.level = peak;
      } else if (!recAnalyser) {
        R.level = 0;
      }
    },
  });

  /* ---------------- Takes ---------------- */
  VT.takes = {
    find(id) { return VT.allTakes().find((t) => t.id === id); },
    async update(id, patch) {
      try {
        const updated = await api(`/api/takes/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const local = VT.takes.find(id);
        if (local) Object.assign(local, updated);
        VT.changed();
        return updated;
      } catch (e) {
        VT.toast(e.message, 'err');
      }
    },
    async remove(id) {
      const t = VT.takes.find(id);
      if (!t) return false;
      const y = await VT.confirm({ title: `删除作品「${t.title}」？`, msg: '会移入系统回收站，需要时可以从回收站恢复。', danger: true, ok: '移入回收站' });
      if (!y) return false;
      try {
        await api(`/api/takes/${encodeURIComponent(id)}`, { method: 'DELETE' });
        VT.toast('已移入回收站', 'ok');
        await VT.refreshState(true);
        return true;
      } catch (e) {
        VT.toast(e.message, 'err');
        return false;
      }
    },
    mixUrl(t, o = {}) {
      const inst = VT.clamp(o.inst ?? 1, 0, 1.5).toFixed(2);
      const voc = VT.clamp(o.voc ?? 1, 0, 1.5).toFixed(2);
      const delay = VT.takeDelay(t);
      const fmt = o.fmt === 'mp3' ? 'mp3' : 'wav';
      return `/api/takes/${encodeURIComponent(t.id)}/mix?inst=${inst}&voc=${voc}&delay=${delay}&key=${t.key || 0}&fmt=${fmt}&hq=1&download=1`;
    },
    download(t, fmt, o = { inst: 1, voc: 1 }) {
      const url = fmt === 'vocal'
        ? `/api/takes/${encodeURIComponent(t.id)}/vocal/download`
        : VT.takes.mixUrl(t, { ...o, fmt });
      const a = document.createElement('a');
      a.href = url;
      a.download = '';
      document.body.appendChild(a);
      a.click();
      a.remove();
      VT.toast(fmt === 'vocal' ? '开始下载纯干声 WAV…' : `开始合成并下载 ${fmt.toUpperCase()}…`, 'ok');
    },
  };

  /* ---------------- Library ---------------- */
  VT.lib = {
    async edit(id, patch) {
      if ('title' in patch && !String(patch.title).trim()) return VT.toast('标题不能为空', 'err');
      try {
        await api(`/api/songs/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        VT.toast('已保存', 'ok');
        await VT.refreshState(true);
      } catch (e) {
        VT.toast(e.message, 'err');
      }
    },

    async remove(ids) {
      ids = [].concat(ids);
      if (!ids.length) return;
      const n = ids.length, s0 = VT.song(ids[0]);
      const y = await VT.confirm({
        title: n > 1 ? `删除 ${n} 首歌？` : `删除《${s0 ? s0.title : ''}》？`,
        msg: '曲目和它的所有录音作品都会移入系统回收站，可以从回收站恢复。',
        danger: true,
        ok: '移入回收站',
      });
      if (!y) return;
      let ok = 0;
      for (const id of ids) {
        try {
          await api(`/api/songs/${encodeURIComponent(id)}`, { method: 'DELETE' });
          if (P.song && P.song.id === id) { P.pause(); P.song = null; }
          ok++;
        } catch (e) {
          VT.toast(e.message, 'err');
        }
      }
      if (ok) VT.toast(`${ok} 首已移入回收站`, 'ok');
      await VT.refreshState(true);
    },

    async uploadVideo(sid, file) {
      const fd = new FormData();
      fd.append('file', file);
      try {
        VT.toast('正在上传并处理 MV…');
        await api(`/api/songs/${encodeURIComponent(sid)}/video`, { method: 'POST', body: fd });
        VT.toast('MV 已上传', 'ok');
        await VT.refreshState(true);
      } catch (e) {
        VT.toast(e.message, 'err');
      }
    },

    async import(files) {
      const list = [...files];
      for (const f of list) {
        await uploadOne(f, 'ask', null);
      }
    },
  };

  async function uploadOne(file, mode, target) {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('mode', mode);
    if (target) fd.append('target', target);
    try {
      const res = await api('/api/songs', { method: 'POST', body: fd });
      const title = res.title || file.name;
      if (res.job) {
        VT.toast(`已导入《${title}》，开始分离伴奏`, 'ok');
        startJobPoll();
      } else {
        VT.toast(`已导入《${title}》`, 'ok');
      }
      await VT.refreshState(true);
    } catch (e) {
      if (e.status === 409 && e.detail && typeof e.detail === 'object' && e.detail.conflict) {
        await new Promise((done) => {
          VT.emit('conflict', {
            file: file.name,
            kind: e.detail.conflict,
            existing: e.detail.existing,
            async resolve(choice) {
              if (choice === 'replace' || choice === 'attach') {
                await uploadOne(file, choice, e.detail.existing.id);
              } else if (choice === 'keep') {
                await uploadOne(file, 'keep', null);
              }
              done();
            },
          });
        });
      } else {
        VT.toast(e.message || '导入失败', 'err');
      }
    }
  }

  /* ---------------- Separation & Jobs ---------------- */
  VT.sep = { ready: true, running: false, pct: 0, stage: '', error: null, downloaded: 0, size: '612 MB' };
  let jobPollTimer = null;
  let sepPollTimer = null;
  let syncPollTimer = null;

  VT.jobs = {
    list: [],
    get active() { return VT.jobs.list.filter((j) => ['running', 'queued'].includes(j.status)); },
    of(sid) { return VT.jobs.list.find((j) => j.sid === sid && ['running', 'queued'].includes(j.status)); },

    async separate(sid, auto = false, model = 'htdemucs_ft') {
      try {
        const st = await api('/api/separation/status');
        Object.assign(VT.sep, st);
        if (!st.ready) {
          const ok = await VT.needInstall();
          if (!ok) return;
        }
        await api(`/api/songs/${encodeURIComponent(sid)}/separate?model=${encodeURIComponent(model)}`, { method: 'POST' });
        const s = VT.song(sid);
        if (!auto && s) VT.toast(`《${s.title}》加入分离队列`);
        startJobPoll();
        await pollJobs();
      } catch (e) {
        VT.toast(e.message, 'err');
      }
    },

    batch(ids) {
      const todo = ids.filter((id) => { const s = VT.song(id); return s && !s.has_stems && !VT.jobs.of(id); });
      if (!todo.length) return VT.toast('选中的曲目都已分离或在队列中');
      todo.forEach((id) => VT.jobs.separate(id, true));
      VT.toast(`已将 ${todo.length} 首加入分离队列`);
    },

    async cancel(id) {
      try {
        await api(`/api/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' });
        await pollJobs();
      } catch (e) { VT.toast(e.message, 'err'); }
    },

    async cancelAll() {
      try {
        await api('/api/jobs', { method: 'DELETE' });
        await pollJobs();
      } catch (e) { VT.toast(e.message, 'err'); }
    },
  };

  let prevActiveIds = new Set();
  async function pollJobs() {
    try {
      const d = await api('/api/jobs');
      const jobs = d.jobs || [];
      VT.jobs.list = jobs;
      const nowActive = new Set(VT.jobs.active.map((j) => j.id));
      let finishedAny = false;
      for (const oldId of prevActiveIds) {
        if (!nowActive.has(oldId)) finishedAny = true;
      }
      prevActiveIds = nowActive;
      if (finishedAny) {
        await VT.refreshState(true);
      } else {
        VT.changed();
      }
      if (!VT.jobs.active.length) {
        clearInterval(jobPollTimer);
        jobPollTimer = null;
      }
    } catch (_) {}
  }
  function startJobPoll() {
    if (jobPollTimer) return;
    jobPollTimer = setInterval(pollJobs, 1000);
  }

  VT.needInstall = () => new Promise((resolve) => VT.emit('install', { resolve }));
  VT.installSep = (mirror) => {
    return new Promise(async (resolve) => {
      try {
        const st = await api('/api/separation/install', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(mirror ? { mirror } : {}),
        });
        Object.assign(VT.sep, st);
        VT.changed();
      } catch (e) {
        if (e.status !== 409) { VT.toast(e.message, 'err'); return resolve(false); }
      }
      clearTimeout(sepPollTimer);
      let settled = false;
      const poll = async () => {
        if (settled) return;
        try {
          const st = await api('/api/separation/status');
          if (settled) return;
          Object.assign(VT.sep, st);
          VT.changed();
          if (!st.running) {
            settled = true;
            sepPollTimer = null;
            if (st.ready) {
              VT.toast('分离环境装好了，以后都能用', 'ok');
              await VT.refreshState(true);
              resolve(true);
            } else {
              if (st.error) VT.toast('安装失败：' + st.error, 'err');
              resolve(false);
            }
            return;
          }
        } catch (_) {}
        if (!settled) sepPollTimer = setTimeout(poll, 1000);
      };
      sepPollTimer = setTimeout(poll, 1000);
    });
  };
  VT.cancelInstall = async () => {
    try {
      const st = await api('/api/separation/cancel', { method: 'POST' });
      Object.assign(VT.sep, st);
      VT.changed();
    } catch (_) {}
  };

  /* ---------------- Library Sync ---------------- */
  VT.sync = { status: 'idle', total: 0, done: 0, added: 0, updated: 0, skipped: 0, failed: 0, message: '', errors: [] };
  VT.startSync = async () => {
    try {
      const st = await api('/api/library/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audio_dir: VT.prefs.audio_dir || '', lyrics_dir: VT.prefs.lyrics_dir || '' }),
      });
      Object.assign(VT.sync, st);
      VT.changed();
      startSyncPoll();
    } catch (e) { VT.toast(e.message, 'err'); }
  };
  function startSyncPoll() {
    clearInterval(syncPollTimer);
    syncPollTimer = setInterval(async () => {
      try {
        const st = await api('/api/library/sync');
        Object.assign(VT.sync, st);
        VT.changed();
        if (st.status !== 'running') {
          clearInterval(syncPollTimer);
          syncPollTimer = null;
          if (st.status === 'error') VT.toast(st.message || '同步失败', 'err');
          else VT.toast(`同步完成：新增 ${st.added} · 更新 ${st.updated} · 跳过 ${st.skipped}`, 'ok');
          await VT.refreshState(true);
        }
      } catch (_) {}
    }, 1000);
  }

  /* ---------------- Cache & Folders ---------------- */
  VT.cache = { bytes: 0, size: '0 B', files: 0, limit: '6.0 GB', keep_days: 7 };
  VT.refreshCache = async () => {
    try {
      const d = await api('/api/cache');
      Object.assign(VT.cache, d);
      VT.changed();
    } catch (_) {}
  };
  VT.cleanCache = async () => {
    try {
      const d = await api('/api/cache/clean', { method: 'POST' });
      Object.assign(VT.cache, d);
      VT.toast(`清理完成，释放了 ${d.freed || '0 B'}`, 'ok');
      VT.changed();
    } catch (e) { VT.toast(e.message, 'err'); }
  };

  VT.pickFolder = async (field) => {
    try {
      const initial = VT.prefs[field] || VT.state.defaults?.[field] || '';
      const d = await api('/api/system/pick-folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ initial }),
      });
      if (d && d.path) {
        VT.prefs[field] = d.path;
        VT.savePrefs(true);
        await VT.refreshState(true);
      }
      return d?.path || '';
    } catch (e) {
      VT.toast(e.message, 'err');
      return '';
    }
  };
  VT.openFolder = async (payload) => {
    try {
      await api('/api/open-folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload || { location: 'library' }),
      });
    } catch (e) { VT.toast(e.message, 'err'); }
  };

  /* ---------------- Confirm ---------------- */
  VT.confirm = (o) => new Promise((resolve) => VT.emit('confirm', { ...o, resolve }));

  /* ---------------- Drag & Drop (Scoped to Skin) ---------------- */
  VT.dropzone = (onShow, onHide) => {
    let depth = 0;
    const onEnter = (e) => { if (![...(e.dataTransfer?.types || [])].includes('Files')) return; e.preventDefault(); if (depth++ === 0) onShow(); };
    const onLeave = () => { if (depth && --depth === 0) onHide(); };
    const onOver = (e) => e.preventDefault();
    const onDrop = (e) => { e.preventDefault(); depth = 0; onHide(); if (e.dataTransfer?.files?.length) VT.lib.import(e.dataTransfer.files); };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('dragover', onOver);
    window.addEventListener('drop', onDrop);
  };

  /* ---------------- pywebview Window Bridge ---------------- */
  VT.shell = {
    get available() {
      const api = window.pywebview && window.pywebview.api;
      return !!(api && typeof api.window_minimize === 'function');
    },
    call(method, ...args) {
      const api = window.pywebview && window.pywebview.api;
      if (!api || typeof api[method] !== 'function') return;
      try {
        const res = api[method](...args);
        if (res && typeof res.catch === 'function') res.catch(() => {});
        return res;
      } catch (_) {}
    },
  };
  let shellDetected = VT.shell.available;
  function checkShellReady() {
    if (!shellDetected && VT.shell.available) {
      shellDetected = true;
      VT.emit('shell');
      VT.changed();
    }
  }
  window.addEventListener('pywebviewready', checkShellReady);
  let shellPollCount = 0;
  const shellPoll = setInterval(() => {
    checkShellReady();
    if (shellDetected || ++shellPollCount >= 25) clearInterval(shellPoll);
  }, 200);

  /* ---------------- Keyboard Shortcuts (Scoped to Skin) ---------------- */
  VT.bindKeys = (h = {}) => {
    const onKey = (e) => {
      const tag = (e.target.tagName || '').toLowerCase(), typing = ['input', 'textarea', 'select'].includes(tag) || e.target.isContentEditable;
      if (e.key === 'Escape') return h.esc?.(e);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); return h.search?.(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') { e.preventDefault(); return h.open?.(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') { e.preventDefault(); return h.sing?.(); }
      if (typing) return;
      if (e.code === 'Space' && tag !== 'button') { e.preventDefault(); P.toggle(); }
      else if (e.key === 'ArrowLeft') P.seek(P.t - 5);
      else if (e.key === 'ArrowRight') P.seek(P.t + 5);
      else if (e.key.toLowerCase() === 'm') { P.muted = !P.muted; applyVolumes(); VT.changed(); }
    };
    window.addEventListener('keydown', onKey);
  };

  /* ---------------- Canvas Waveform Helper (Offscreen Cached) ---------------- */
  VT.drawWave = (cv, peaks, o = {}) => {
    const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return false;
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; cv._vtWave = null; }
    if (!peaks || !peaks.length) {
      cv.getContext('2d').clearRect(0, 0, pw, ph);
      return true;
    }
    const bar = o.bar || 3, gap = o.gap ?? 1.5, prog = VT.clamp(o.progress ?? 0, 0, 1);
    const from = o.from ?? 0, to = o.to ?? 1;
    const played = o.played || '#ff7eb3', color = o.color || 'rgba(255,255,255,.25)';
    const scale = o.scale ?? 0.92, align = o.align || 'center', radius = o.radius ?? bar / 2, min = o.min ?? 2;
    const staticKey = `${pw}|${ph}|${peaks.length}|${peaks[0]}|${peaks[peaks.length >> 1]}|${played}|${color}|${bar}|${gap}|${scale}|${align}|${from}|${to}`;
    const progPx = Math.round(prog * w);

    let cache = cv._vtWave;
    if (!cache || cache.key !== staticKey) {
      const dimCv = document.createElement('canvas'); dimCv.width = pw; dimCv.height = ph;
      const playCv = document.createElement('canvas'); playCv.width = pw; playCv.height = ph;
      const drawLayer = (ctx, fill) => {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = fill;
        const n = Math.floor(w / (bar + gap));
        for (let i = 0; i < n; i++) {
          const pos = from + ((to - from) * i) / n;
          if (pos < 0 || pos > 1) continue;
          const v = peaks[Math.min(peaks.length - 1, Math.floor(pos * peaks.length))] || 0;
          const bh = Math.max(min, v * h * scale);
          const x = i * (bar + gap), y = align === 'bottom' ? h - bh : (h - bh) / 2;
          if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(x, y, bar, bh, radius); ctx.fill(); }
          else ctx.fillRect(x, y, bar, bh);
        }
      };
      drawLayer(dimCv.getContext('2d'), color);
      drawLayer(playCv.getContext('2d'), played);
      cache = cv._vtWave = { key: staticKey, dimCv, playCv, lastPx: -1 };
    } else if (!o.force && cache.lastPx === progPx) {
      return false;
    }

    cache.lastPx = progPx;
    const g = cv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, pw, ph);
    g.drawImage(cache.dimCv, 0, 0);
    if (progPx > 0) {
      const clipW = Math.round(progPx * dpr);
      g.save();
      g.beginPath();
      g.rect(0, 0, clipW, ph);
      g.clip();
      g.drawImage(cache.playCv, 0, 0);
      g.restore();
    }
    return true;
  };

  /* ---------------- State Bootstrap & Polling ---------------- */
  let stateEtag = '';
  let booted = false;

  VT.refreshState = async (force = false) => {
    const headers = (!force && stateEtag) ? { 'If-None-Match': stateEtag } : {};
    let res;
    try {
      res = await fetch('/api/state', { cache: 'no-store', headers });
    } catch (_) {
      markOffline();
      return;
    }
    if (VT.offline) markOnline();
    if (res.status === 304) return;
    if (!res.ok) return;
    const etag = res.headers.get('etag');
    if (etag) stateEtag = etag;
    const data = await res.json();

    VT.songs = data.songs || [];
    Object.assign(VT.prefs, data.preferences || {});
    Object.assign(VT.state, {
      gpu: !!data.gpu,
      gpu_name: data.gpu_name || '',
      gpu_ready: !!data.gpu_ready,
      ffmpeg: !!data.ffmpeg,
      model_ready: !!data.model_ready,
      demucs: !!data.demucs,
      root: data.root || '',
      revision: data.revision || 0,
      frozen: !!data.frozen,
      defaults: data.defaults || VT.state.defaults,
      folder_state: data.folder_state || VT.state.folder_state,
    });
    VT.jobs.list = data.jobs || [];
    if (VT.jobs.active.length) startJobPoll();

    if (!booted) {
      booted = true;
      P.volume = VT.clamp((VT.prefs.volume ?? 80) / 100, 0, 1);
      applyVolumes();
      const cur = (VT.prefs.current && VT.song(VT.prefs.current)) || VT.songs[0] || null;
      if (cur) {
        P.song = cur;
        P.stem = cur.has_stems ? 'accompaniment' : 'original';
        P._loadSource(false, 0);
        VT.getLyrics(cur.id);
      }
      VT.refreshCache();
      api('/api/separation/status').then((st) => { Object.assign(VT.sep, st); VT.changed(); }).catch(() => {});
    } else if (P.song) {
      const updated = VT.song(P.song.id);
      if (updated) {
        const gainedStems = !P.song.has_stems && updated.has_stems;
        P.song = updated;
        if (gainedStems && P.stem === 'original' && !P.playing) P.stem = 'accompaniment';
      } else {
        P.pause();
        P.song = null;
      }
    }
    VT.changed();
    if (!VT.state.gpu_ready && !VT.offline) {
      setTimeout(() => { if (!VT.state.gpu_ready && !VT.offline) VT.refreshState(false); }, 1500);
    }
  };

  setInterval(() => { if (!VT.offline && !document.hidden) VT.refreshState(false); }, 30000);

})();
