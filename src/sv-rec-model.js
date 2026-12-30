// 錄短影音 (sv_)：看稿錄音的純函式（不碰瀏覽器），測試頁 sv-mic.html 和之後的錄音頁共用。
export const SV_CPM = 260; // 每分鐘唸幾個字（預設）
export const SV_CPM_MIN = 120;
export const SV_CPM_MAX = 400;

/** 手機支援的錄音格式：iPhone 是 mp4（AAC），Android 多半是 webm（Opus）。都不支援回空字串，交給瀏覽器決定。 */
export const SV_MIMES = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
export const svPickMime = (can) => SV_MIMES.find((m) => can(m)) ?? '';

/** 稿子拆成提詞的短行：先照標點，再把太長的切開；標點留在行尾。 */
export function svLines(script, max = 14) {
  const out = [];
  for (const piece of String(script ?? '').split(/(?<=[，。！？；：、,.!?;:\n])/)) {
    let p = piece.replace(/\s+/g, ' ').trim();
    while ([...p].length > max + 2) {
      const c = [...p];
      out.push(c.slice(0, max).join(''));
      p = c.slice(max).join('');
    }
    if (p) out.push(p);
  }
  return out;
}
/** 唸到的字數（標點和空白不算）。 */
export const svCount = (text) => [...String(text ?? '').replace(/[\s\p{P}\p{S}]/gu, '')].length;
export const svSeconds = (text, cpm = SV_CPM) => Math.round((svCount(text) / cpm) * 60);
/** 唸了 chars 個字時，正在第幾行。 */
export function svLineAt(lines, chars) {
  let sum = 0;
  for (let i = 0; i < lines.length; i++) {
    sum += svCount(lines[i]);
    if (chars < sum) return i;
  }
  return Math.max(0, lines.length - 1);
}

/** 手機和 LINE 的版本，從瀏覽器的 user agent 讀。 */
export function svDevice(ua) {
  const s = String(ua ?? '');
  const ios = s.match(/(?:iPhone|iPad|CPU) OS (\d+(?:_\d+)*)/)?.[1]?.replace(/_/g, '.');
  const android = s.match(/Android (\d+(?:\.\d+)*)/)?.[1];
  const line = s.match(/\bLine\/(\d+(?:\.\d+)*)/i)?.[1];
  return {
    os: ios ? `iOS ${ios}` : android ? `Android ${android}` : '電腦或其他裝置',
    line: line ? `LINE ${line}` : '',
    where: / LIFF\b/.test(s) ? 'LINE 頁面' : line ? 'LINE 內建瀏覽器' : '手機瀏覽器',
  };
}

/** 一段錄音好不好：長度差 1.5 秒內、有聲音。sec = 解出來的長度，wall = 實際錄了幾秒，peak = 0–1。 */
export function svJudge({ sec, wall, peak, size }) {
  if (!size) return { ok: false, why: '沒有錄到資料' };
  if (!(sec > 0)) return { ok: false, why: '錄到了，但讀不出長度' };
  if (peak < 0.01) return { ok: false, why: '有檔案，但沒有聲音' };
  if (Math.abs(sec - wall) > 1.5) return { ok: false, why: `少了 ${Math.max(0, wall - sec).toFixed(1)} 秒` };
  return { ok: true, why: '長度和聲音都正常' };
}

/** 麥克風打不開的原因，換成會員看得懂的話。 */
export function svMicError(e) {
  const name = e?.name ?? '';
  if (name === 'NoMedia') return '這個頁面不能用麥克風';
  if (name === 'NotAllowedError' || name === 'SecurityError') return '沒有拿到麥克風的允許';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return '找不到麥克風';
  if (name === 'NotReadableError' || name === 'AbortError') return '麥克風正被別的 app 使用';
  return '麥克風打不開';
}

/** 測試結果整理成一段可以貼回來的文字。 */
export function svReport(device, rows) {
  const head = [device.os, device.line, device.where].filter(Boolean).join('、');
  return ['錄音測試結果', head, ...rows.map((r) => `${r.ok === true ? '✅' : r.ok === false ? '❌' : '⬜'} ${r.name}：${r.text || '還沒測'}`)].join('\n');
}

// ---------- 貼稿 ----------
export const SV_REC_BATCH = 10; // 一次最多貼幾篇
export const SV_REC_MIN = 15; // 每支短影音的秒數
export const SV_REC_MAX = 60;
export const SV_REC_HARD = 90; // 錄到這麼久就自動停
/** 一次貼很多篇：用一行 --- 隔開。 */
export const svScripts = (text) => String(text ?? '').split(/^[ \t]*[-－—]{3,}[ \t]*$/m).map((s) => s.trim()).filter(Boolean);
export const SV_REC_CHARS = [40, 400]; // 每篇幾個字（標點不算），後端也用同樣的範圍
/** 這篇多長、能不能錄：few／many 不能存；short／long 可以存但提醒。 */
export function svFit(script) {
  const n = svCount(script), sec = svSeconds(script);
  const state = n < SV_REC_CHARS[0] ? 'few' : n > SV_REC_CHARS[1] || String(script).length > 600 ? 'many' : sec < SV_REC_MIN ? 'short' : sec > SV_REC_MAX ? 'long' : 'ok';
  return { n, sec, state };
}
/** 太長的從最靠近中間的句尾切成兩篇；沒有句尾就從逗號切；都沒有就不切。 */
export function svHalve(script) {
  const s = String(script).trim();
  for (const marks of [/[。！？!?\n]/g, /[，；;,]/g]) {
    const cuts = [...s.matchAll(marks)].map((m) => m.index + 1).filter((i) => i > 1 && i < s.length - 1);
    if (cuts.length) {
      const at = cuts.reduce((a, b) => (Math.abs(b - s.length / 2) < Math.abs(a - s.length / 2) ? b : a));
      return [s.slice(0, at).trim(), s.slice(at).trim()];
    }
  }
  return [s];
}
/** 錄完這一篇要不要提醒重錄。cut = 錄到一半被中斷。空的就是可以直接下一篇。 */
export function svWarn({ sec, wall, peak, size, cut, script }) {
  const long = sec > 0 ? sec : wall;
  if (!size || long < 1) return '沒有錄到聲音，請重錄這一篇。';
  if (cut) return `錄到一半中斷了，前面 ${Math.round(long)} 秒已經幫你留著。建議重錄這一篇。`;
  if (!(sec > 0)) return '錄到了，但這支手機讀不出長度。請先播放聽聽看，不對就重錄。';
  if (peak < 0.01) return '這一篇沒有聲音，請確認麥克風沒被擋住，再重錄一次。';
  if (Math.abs(wall - sec) > 1.5) return `錄了 ${Math.round(wall)} 秒，檔案只有 ${Math.round(sec)} 秒，中間可能斷過。建議重錄。`;
  const want = svSeconds(script);
  if (long < Math.max(SV_REC_MIN, want * 0.5) - 0.5) return `只錄了 ${Math.round(long)} 秒，這篇大約要 ${want} 秒。沒唸完的話請重錄。`;
  if (long > SV_REC_MAX + 15) return `錄了 ${Math.round(long)} 秒，短影音最長 ${SV_REC_MAX} 秒，之後要刪掉幾句。`;
  if (peak < 0.04) return '聲音有點小，手機可以靠近一點再錄一次。';
  return '';
}
