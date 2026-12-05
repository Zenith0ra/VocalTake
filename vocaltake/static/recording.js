export function createRecorder({ $, audio, api, songPath, fmt, toast, current, pitch, ready, beforeStart, onState, onSaved }) {
  let phase = 'idle', stream = null, ctx, source, analyser, monitorGain, recorder, ticker, deviceId, enableRequest, segmentEnd = null;
  const active = () => phase !== 'idle';

  function setMicState(on) {
    const badge = $('micStateBadge');
    if (badge) {
      badge.textContent = on ? '已连接' : '未连接';
      badge.classList.toggle('on', Boolean(on));
    }
    const label = $('micLabel');
    if (label && !on) label.textContent = '麦克风未连接';
  }

  function setPhase(next) {
    phase = next;
    $('recordBar').hidden = !active();
    $('mic').disabled = $('devices').disabled = $('monitor').disabled = active() || Boolean(enableRequest);
    if (!stream) $('monitor').disabled = true;
    $('recordStop').disabled = phase === 'saving' || phase === 'preparing';
    $('recordStop').textContent = phase === 'countdown' ? '取消' : '结束';
    const overlay = $('countdownOverlay');
    if (overlay) overlay.hidden = phase !== 'countdown';
    onState?.();
  }

  function setCountdownNumber(value) {
    const el = $('countdownNumber');
    if (el) el.textContent = String(value);
  }

  async function connect(id) {
    if (enableRequest) return enableRequest;
    enableRequest = (async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('当前环境无法访问麦克风');
      ctx ||= new AudioContext();
      await ctx.resume();
      const options = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 };
      if (id) options.deviceId = { exact: id };
      const replacement = await navigator.mediaDevices.getUserMedia({ audio: options });
      disconnect();
      stream = replacement;
      const track = stream.getAudioTracks()[0];
      deviceId = track.getSettings().deviceId || id;
      $('micLabel').textContent = track.label || '麦克风已连接';
      $('mic').textContent = '关闭麦克风';
      source = ctx.createMediaStreamSource(stream);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      monitorGain = ctx.createGain();
      monitorGain.gain.value = 0;
      source.connect(analyser);
      source.connect(monitorGain).connect(ctx.destination);
      track.addEventListener('ended', () => {
        if (stream !== replacement) return;
        if (active()) stop();
        disconnect();
        setPhase(phase);
        toast('麦克风已断开', 'error');
      });
      const devices = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter(item => item.kind === 'audioinput');
      $('devices').replaceChildren(...devices.map((item, i) => new Option(item.label || '麦克风 ' + (i + 1), item.deviceId)));
      if (deviceId) $('devices').value = deviceId;
      $('devices').hidden = devices.length < 2;
      setMicState(true);
    })();
    setPhase(phase);
    try { await enableRequest; }
    finally { enableRequest = null; setPhase(phase); }
  }

  function disconnect() {
    stream?.getTracks().forEach(track => track.stop());
    source?.disconnect();
    monitorGain?.disconnect();
    stream = null;
    analyser = null;
    monitorGain = null;
    $('micLabel').textContent = '麦克风未连接';
    $('mic').textContent = '启用麦克风';
    $('monitor').checked = false;
    $('devices').hidden = true;
    setMicState(false);
  }

  async function start() {
    if (active() || !current() || !ready()) return;
    setPhase('preparing');
    $('recordStatus').textContent = '正在准备麦克风';
    $('recordTime').textContent = '';
    try {
      if (!stream) await connect(deviceId);
      await begin();
    } catch (error) { fail(error); }
  }

  function startSegment(end) {
    if (!Number.isFinite(end)) return;
    segmentEnd = end;
    void start();
  }

  function fail(error) {
    audio.pause();
    segmentEnd = null;
    if (recorder?.state === 'recording') { recorder.onstop = null; recorder.stop(); }
    recorder = null;
    clearInterval(ticker);
    setPhase('idle');
    toast('录音失败：' + error.message, 'error');
  }

  async function begin() {
    if (!stream || !current()) throw new Error('麦克风或曲目不可用');
    setPhase('preparing');
    $('recordStatus').textContent = '正在准备音轨';
    const id = current().id, key = pitch(), chunks = [];
    beforeStart();
    const offset = audio.currentTime;
    const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find(type => MediaRecorder.isTypeSupported(type));
    const session = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 128000 } : undefined);
    recorder = session;
    session.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    session.onerror = event => fail(event.error || new Error('麦克风录制中断'));
    session.onstop = () => void save({ id, key, offset, chunks, mimeType: session.mimeType });
    await audio.play();
    session.start(200);
    setPhase('recording');
    $('recordStatus').textContent = '正在录音';
    $('recordTime').textContent = '0:00';
    const startTime = performance.now(), buffer = new Uint8Array(analyser.fftSize);
    ticker = setInterval(() => {
      if (segmentEnd !== null && audio.currentTime >= segmentEnd) {
        segmentEnd = null;
        stop();
        return;
      }
      $('recordTime').textContent = fmt((performance.now() - startTime) / 1000);
      analyser.getByteTimeDomainData(buffer);
      let peak = 0;
      for (const sample of buffer) peak = Math.max(peak, Math.abs(sample - 128) / 128);
      $('level').value = peak;
    }, 75);
  }

  function stop() {
    if (phase === 'countdown') {
      clearInterval(ticker);
      setPhase('idle');
      return;
    }
    if (phase !== 'recording') return;
    segmentEnd = null;
    clearInterval(ticker);
    audio.pause();
    $('level').value = 0;
    $('recordStatus').textContent = '正在保存';
    setPhase('saving');
    recorder.stop();
  }

  async function save({ id, key, offset, chunks, mimeType }) {
    if (phase === 'recording') {
      clearInterval(ticker);
      audio.pause();
      $('recordStatus').textContent = '正在保存';
      setPhase('saving');
    }
    const blob = new Blob(chunks, { type: mimeType || 'audio/webm' });
    try {
      if (blob.size < 2000) { toast('录音太短，未保存', 'error'); return; }
      const form = new FormData();
      form.append('file', blob, 'take.webm');
      form.append('offset', offset);
      form.append('key', key);
      form.append('title', new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }));
      const saved = await api(songPath(id) + '/takes', { method: 'POST', body: form });
      toast('录音已保存，可以在混音台里试听');
      await onSaved(saved);
    } catch (error) { toast('录音处理失败：' + error.message, 'error'); }
    finally { recorder = null; segmentEnd = null; $('level').value = 0; setPhase('idle'); }
  }

  async function toggleMic() {
    if (active()) return;
    if (stream) { disconnect(); setPhase('idle'); return; }
    try { await connect(deviceId); }
    catch (error) { toast('无法启用麦克风：' + error.message, 'error'); }
  }

  $('mic').onclick = toggleMic;
  $('devices').onchange = async event => {
    try { await connect(event.target.value); }
    catch (error) { event.target.value = deviceId || ''; toast('无法切换麦克风：' + error.message, 'error'); }
  };
  $('monitor').onchange = event => {
    if (!monitorGain) return;
    monitorGain.gain.value = event.target.checked ? .8 : 0;
    if (event.target.checked) toast('耳机返听已开启，请佩戴耳机');
  };
  $('record').onclick = () => {
    if (active()) stop();
    else { segmentEnd = null; void start(); }
  };
  $('recordStop').onclick = stop;

  return { active, recording: () => phase === 'recording', start, startSegment, stop, micOn: () => Boolean(stream), toggleMic };
}
