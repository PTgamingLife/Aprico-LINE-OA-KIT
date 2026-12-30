// 錄短影音 (sv_)：麥克風錄音。open() 要一次允許，start()/stop() 可以重複用同一個麥克風錄好幾篇。
// 錄音只留在手機，這裡不上傳任何東西。
import { svPickMime } from './sv-rec-model.js';

/** onChunk(chunks, type)：每秒有新的一小段；onCut(why)：錄到一半被中斷（離開頁面、麥克風被收走、錄音器自己停）。 */
export function svRecorder({ onChunk, onCut } = {}) {
  let stream = null, rec = null, ctx = null, meter = null, buf = null;
  let chunks = [], t0 = 0, away = 0, awayAt = 0, events = [], peak = 0;
  let stopping = false, muted = 0, mutedAt = 0;
  const live = () => rec?.state === 'recording' && !stopping;
  const cut = (why) => live() && onCut?.(why);
  const onTrack = (e) => {
    events.push(e);
    if (e === 'mute') mutedAt = performance.now();
    else if (mutedAt) ((muted += performance.now() - mutedAt), (mutedAt = 0));
    if (e === 'ended') cut('ended');
  };
  const onVis = () => {
    if (document.hidden) ((awayAt = performance.now()), cut('hidden'));
    else if (awayAt) ((away += performance.now() - awayAt), (awayAt = 0));
  };
  return {
    get isOpen() {
      return !!stream?.getAudioTracks().some((t) => t.readyState === 'live');
    },
    async open() {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw Object.assign(new Error('no media'), { name: 'NoMedia' });
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      for (const t of stream.getAudioTracks()) for (const e of ['mute', 'unmute', 'ended']) t.addEventListener(e, () => onTrack(e));
      try {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        await ctx.resume?.();
        meter = ctx.createAnalyser();
        meter.fftSize = 1024;
        buf = new Float32Array(meter.fftSize);
        ctx.createMediaStreamSource(stream).connect(meter);
      } catch {
        meter = null; // 沒有音量條也能錄
      }
    },
    /** 現在的音量 0–1。 */
    level() {
      if (!meter) return 0;
      meter.getFloatTimeDomainData(buf);
      let m = 0;
      for (const v of buf) m = Math.max(m, Math.abs(v));
      peak = Math.max(peak, m);
      return m;
    },
    start() {
      const mime = svPickMime((m) => MediaRecorder.isTypeSupported?.(m));
      rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 96000 });
      chunks = [];
      events = [];
      away = awayAt = peak = muted = mutedAt = 0;
      stopping = false;
      rec.ondataavailable = (e) => {
        if (!e.data?.size) return;
        chunks.push(e.data);
        onChunk?.(chunks, (rec.mimeType || e.data.type || '').split(';')[0]);
      };
      rec.onerror = () => cut('error');
      rec.onstop = () => !stopping && onCut?.('stopped');
      document.addEventListener('visibilitychange', onVis);
      rec.start(1000);
      t0 = performance.now();
    },
    async stop() {
      stopping = true;
      const wall = (performance.now() - t0) / 1000;
      if (rec.state !== 'inactive')
        await new Promise((ok) => {
          rec.onstop = ok;
          rec.stop();
          setTimeout(ok, 4000);
        });
      document.removeEventListener('visibilitychange', onVis);
      onVis();
      if (mutedAt) ((muted += performance.now() - mutedAt), (mutedAt = 0));
      const type = (rec.mimeType || chunks[0]?.type || '').split(';')[0];
      return { blob: new Blob(chunks, { type }), type, wall, away: away / 1000, events: [...events], muted: muted / 1000, peak };
    },
    close() {
      stream?.getTracks().forEach((t) => t.stop());
      ctx?.close?.().catch?.(() => {});
      stream = ctx = meter = null;
    },
  };
}

/** 把錄好的檔解開：真正的長度和最大音量（webm 的檔頭沒有長度，要解開才知道）。 */
export async function svDecode(blob) {
  const C = window.AudioContext || window.webkitAudioContext;
  const c = new C();
  try {
    const a = await c.decodeAudioData(await blob.arrayBuffer());
    let peak = 0;
    const d = a.getChannelData(0);
    for (let i = 0; i < d.length; i += 7) peak = Math.max(peak, Math.abs(d[i]));
    return { sec: a.duration, peak };
  } catch {
    return { sec: 0, peak: 0 };
  } finally {
    c.close?.().catch?.(() => {});
  }
}
