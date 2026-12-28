import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { svCount, svDevice, svJudge, svLineAt, svLines, svMicError, svPickMime, svReport, svSeconds } from '../src/sv-rec-model.js';

test('提詞的行：照標點斷、太長的切開、一個字都不少', () => {
  const s = '很多人問我，每天要拍短影音，會不會很花時間？其實我一次就可以把整整半個月要發的影片全部都錄完。';
  const lines = svLines(s);
  assert.equal(lines.join(''), s);
  assert.ok(lines.every((l) => [...l].length <= 16));
  assert.equal(lines[0], '很多人問我，');
  assert.deepEqual(svLines(''), []);
});
test('字數不算標點，秒數照每分鐘 260 字', () => {
  assert.equal(svCount('你好，皮可！ 3 秒'), 6);
  assert.equal(svSeconds('字'.repeat(260)), 60);
});
test('唸到第幾行', () => {
  const lines = ['一二三，', '四五。', '六七八'];
  assert.deepEqual([0, 2.9, 3, 5, 99].map((c) => svLineAt(lines, c)), [0, 0, 1, 2, 2]);
});
test('錄音格式：iPhone 用 mp4，Android 用 webm，都沒有就交給瀏覽器', () => {
  assert.equal(svPickMime((m: string) => m.startsWith('audio/mp4')), 'audio/mp4;codecs=mp4a.40.2');
  assert.equal(svPickMime((m: string) => m.startsWith('audio/webm')), 'audio/webm;codecs=opus');
  assert.equal(svPickMime(() => false), '');
});
test('手機、LINE 版本和開啟的地方', () => {
  const ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_5_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/26.20.0 LIFF';
  assert.deepEqual(svDevice(ios), { os: 'iOS 26.5.2', line: 'LINE 26.20.0', where: 'LINE 頁面' });
  const android = 'Mozilla/5.0 (Linux; Android 16; X; wv) AppleWebKit/537.36 Version/4.0 Chrome/159.0.0.0 Mobile Safari/537.36 Line/26.20.0 LIFF';
  assert.deepEqual(svDevice(android), { os: 'Android 16', line: 'LINE 26.20.0', where: 'LINE 頁面' });
  assert.equal(svDevice('Mozilla/5.0 (Linux; Android 16) Chrome/159.0.0.0').where, '手機瀏覽器');
});
test('錄音好不好：沒資料、沒聲音、少了一段都要說', () => {
  assert.equal(svJudge({ sec: 60, wall: 60.4, peak: 0.3, size: 9 }).ok, true);
  assert.match(svJudge({ sec: 0, wall: 60, peak: 0, size: 0 }).why, /沒有錄到/);
  assert.match(svJudge({ sec: 60, wall: 60, peak: 0, size: 9 }).why, /沒有聲音/);
  assert.match(svJudge({ sec: 50, wall: 60, peak: 0.3, size: 9 }).why, /少了 10\.0 秒/);
});
test('錯誤訊息和結果文字', () => {
  assert.equal(svMicError({ name: 'NotAllowedError' }), '沒有拿到麥克風的允許');
  assert.equal(svReport({ os: 'iOS 26', line: '', where: 'LINE 頁面' }, [{ name: '甲', ok: true, text: '好' }, { name: '乙' }]), '錄音測試結果\niOS 26、LINE 頁面\n✅ 甲：好\n⬜ 乙：還沒測');
});
test('測試頁不上傳、不登入會員，而且有列進建置', async () => {
  const src = (await Promise.all(['sv-mic.js', 'sv-rec.js', 'sv-prompt.js'].map((f) => readFile(new URL(`../src/${f}`, import.meta.url), 'utf8')))).join('\n');
  assert.doesNotMatch(src, /fetch\(|getIDToken|supabase|XMLHttpRequest|sendBeacon/i);
  assert.match(await readFile(new URL('../vite.config.js', import.meta.url), 'utf8'), /'sv-mic'/);
});
