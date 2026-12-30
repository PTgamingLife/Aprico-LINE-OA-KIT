// 看稿錄音 (sv_rec_)：貼稿的切法和字數、稿子對上聽寫、錄完的提醒，還有整條流程（存稿 → 上傳 → 勾選 → 聽寫 → 確認 → 排隊）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { svFit, svHalve, svScripts, svWarn, SV_REC_BATCH, SV_REC_CHARS, SV_REC_MAX, SV_REC_MIN } from '../src/sv-rec-model.js';
import * as M from '../supabase/functions/_shared/aprico-sv-rec-model.ts';
import { SV_PICK_MAX } from '../supabase/functions/_shared/aprico-sv-model.ts';
import { SV_ACTIONS, svAction, svCounts } from '../supabase/functions/_shared/aprico-sv.ts';

const SCRIPT = '很多人問我，每天要拍短影音，會不會很花時間？其實我一次就錄完半個月的量。第一步，先把稿子寫好，一次準備十篇，不要邊想邊錄。第二步，打開提詞機，字會自己往上捲。今天就先錄三篇試試看。';
const bare = (s: string) => s.replace(/[\s\p{P}]/gu, '');
/** 每個字 gap 秒的假聽寫。 */
const speak = (text: string, gap = 0.25) => ({ duration: bare(text).length * gap, words: [...bare(text)].map((c, i) => ({ word: c, start: i * gap, end: (i + 0.9) * gap })), segments: [{ start: 0, end: bare(text).length * gap, text }] });

test('貼稿：--- 分篇、字數和秒數、太長的切兩篇，前後端用同樣的範圍', () => {
  assert.deepEqual(svScripts('一\n---\n二\n\n二之二\n ——— \n\n---\n三'), ['一', '二\n\n二之二', '三']);
  assert.deepEqual(svScripts(' \n--- \n'), []);
  assert.deepEqual(['字'.repeat(39), '字'.repeat(50), '字'.repeat(100), '字'.repeat(300), '字'.repeat(401)].map((s) => svFit(s).state), ['few', 'short', 'ok', 'long', 'many']);
  const [a, b] = svHalve(SCRIPT);
  assert.equal(a + b, SCRIPT);
  assert.match(a, /[。？]$/);
  assert.deepEqual(svHalve('沒有標點的一句'), ['沒有標點的一句']);
  assert.deepEqual([SV_REC_CHARS, SV_REC_BATCH, SV_REC_MIN, SV_REC_MAX], [M.SV_REC_CHARS, M.SV_REC_BATCH, M.SV_REC_PICK_MIN, SV_PICK_MAX]);
  assert.match(M.svRecScript('太短').error ?? '', /至少/);
  assert.match(M.svRecScript('字'.repeat(401)).error ?? '', /最多/);
  assert.equal(M.svRecScript('  ' + SCRIPT + '\r\n').text, SCRIPT);
  assert.equal(M.svRecTitle(SCRIPT), '很多人問我');
});
test('字幕句：照句尾切，一個字都不少，不會太長或太碎', () => {
  const long = '這一句完全沒有句號只有逗號，所以要在逗號切開，不然字幕會太長看不完，觀眾也會跳過，最後再補一小段。好。';
  for (const s of [SCRIPT, long]) {
    const out = M.svRecSentences(s);
    assert.equal(bare(out.join('')), bare(s));
    assert.ok(out.every((x) => bare(x).length >= 4 && bare(x).length <= 34), out.join('|'));
  }
});
test('照稿唸：每句對到時間，全部勾好，沒有「不一樣」', () => {
  const { segs, free } = M.svAlign(SCRIPT, speak(SCRIPT));
  assert.equal(free, false);
  assert.equal(segs.map((s) => s.text).join(''), SCRIPT);
  assert.equal(segs[0].start, 0);
  segs.forEach((s, i) => assert.ok(s.pick && !s.heard && s.end > s.start && (!i || s.start >= segs[i - 1].end - 0.01), JSON.stringify(s)));
});
test('唸錯、跳過、加話：只標那一句，後面的句子不會跟著跑掉', () => {
  const { segs } = M.svAlign(SCRIPT, speak(SCRIPT.replace('其實我一次就錄完半個月的量。', '其實我都在週末把整個月要用的都弄好。')));
  assert.deepEqual(segs.filter((s) => s.heard).map((s) => s.i), [1]);
  const skipped = M.svAlign(SCRIPT, speak(SCRIPT.replace('其實我一次就錄完半個月的量。', '')));
  assert.equal(M.svRecPicks(skipped.segs)[1].pick, false);
  assert.ok(M.svRecPicks(skipped.segs).filter((s) => s.pick).length === 4);
  assert.equal(M.svAlign(SCRIPT, speak('今天天氣真好我們來聊聊股票跟基金的差別到底在哪裡好了')).free, true);
  assert.equal(M.svAlign(SCRIPT, {}).free, true);
  // 沒有逐字時間也能用一段一段的時間
  assert.equal(M.svAlign(SCRIPT, { segments: speak(SCRIPT).segments }).free, false);
});
test('超過 60 秒：從後面拿掉', () => {
  const segs = Array.from({ length: 10 }, (_, i) => ({ i, start: i * 9, end: i * 9 + 9, text: 'x' }));
  assert.deepEqual(M.svRecPicks(segs).map((s) => s.pick), [true, true, true, true, true, true, false, false, false, false]);
});
test('錄完的提醒：中斷、沒聲音、少一段、沒唸完、太長、太小聲；正常不提醒', () => {
  const ok = { sec: 20, wall: 20.3, peak: 0.4, size: 9000, cut: false, script: SCRIPT };
  assert.equal(svWarn(ok), '');
  for (const [change, want] of [[{ size: 0 }, /沒有錄到/], [{ cut: true, sec: 8, wall: 9 }, /中斷了，前面 8 秒/], [{ peak: 0 }, /沒有聲音/], [{ sec: 12 }, /中間可能斷過/], [{ sec: 25 }, /中間可能斷過/], [{ sec: 6, wall: 6 }, /只錄了 6 秒/], [{ sec: 80, wall: 80 }, /最長 60 秒/], [{ peak: 0.02 }, /有點小/], [{ sec: 0 }, /讀不出長度/]] as const)
    assert.match(svWarn({ ...ok, ...change }), want);
});

// ── 整條流程，用記憶體裡的資料表 ──
const U = 'U' + 'a'.repeat(32), V = 'U' + 'b'.repeat(32);
const NOW = Date.parse('2026-12-30T10:00:00Z');
function world({ paid = true, said = SCRIPT, whisperOk = true }: any = {}) {
  const rows: any[] = [], files = new Map<string, Blob>(), asked: any[] = [];
  let n = 0;
  const table = (name: string) => {
    const tests: ((r: any) => boolean)[] = [];
    let op = 'select', patch: any = null, head = false, max = Infinity, one = false;
    const src = () => (name === 'line_oa_kit_sv_jobs' ? rows : []);
    const q: any = {
      select: (_: string, o: any) => ((head = !!o?.head), q),
      eq: (k: string, v: any) => (tests.push((r) => r[k] === v), q),
      in: (k: string, v: any[]) => (tests.push((r) => v.includes(r[k])), q),
      not: (k: string, _o: string, v: string) => (tests.push((r) => !v.slice(1, -1).split(',').includes(r[k])), q),
      gte: (k: string, v: any) => (tests.push((r) => r[k] >= v), q),
      lt: (k: string, v: any) => (tests.push((r) => r[k] < v), q),
      or: () => (tests.push((r) => r.status !== 'failed' || r.segs.length > 0), q),
      order: () => q,
      limit: (m: number) => ((max = m), q),
      maybeSingle: () => ((one = true), q),
      single: () => ((one = true), q),
      update: (p: any) => ((op = 'update'), (patch = p), q),
      delete: () => ((op = 'delete'), q),
      insert: (list: any[]) => ((op = 'insert'), (patch = list), q),
      then: (ok: any, no: any) => {
        try {
          let hit = src().filter((r) => tests.every((t) => t(r)));
          if (op === 'insert') {
            hit = patch.map((p: any) => ({ id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, audio_type: 'audio/m4a', segs: [], seconds: 0, title: '', error: '', extra: false, month: null, created_at: new Date(NOW + n).toISOString(), updated_at: new Date(NOW).toISOString(), ...p }));
            rows.push(...hit);
          } else if (op === 'update') hit.forEach((r) => Object.assign(r, patch));
          else if (op === 'delete') hit.forEach((r) => rows.splice(rows.indexOf(r), 1));
          const data = hit.slice(0, max).map((r) => ({ ...r }));
          return Promise.resolve({ data: head ? null : one ? data[0] ?? null : data, count: hit.length, error: null }).then(ok, no);
        } catch (e) {
          return Promise.reject(e).then(ok, no);
        }
      },
    };
    if (name !== 'line_oa_kit_sv_jobs' && name !== 'line_oa_kit_sv_extras') q.then = (ok: any) => Promise.resolve({ data: one ? (paid ? MEMBER : null) : paid ? [MEMBER] : [], count: 0, error: null }).then(ok);
    return q;
  };
  const MEMBER = { status: 'active', paid_until: '2099-01-01T00:00:00Z', current_period_end: '2099-01-01T00:00:00Z', expires_at: '2099-01-01T00:00:00Z' };
  const store = {
    createSignedUploadUrl: async (p: string) => ({ data: { signedUrl: 'up:' + p } }),
    createSignedUrl: async (p: string) => ({ data: { signedUrl: 'get:' + p } }),
    list: async (dir: string) => ({ data: [...files.keys()].filter((k) => k.startsWith(dir + '/')).map((k) => ({ name: k.slice(dir.length + 1), metadata: { size: files.get(k)!.size } })) }),
    download: async (p: string) => ({ data: files.get(p) ?? null }),
    remove: async (ps: string[]) => ps.forEach((p) => files.delete(p)),
  };
  const db = { from: table, rpc: async () => ({ data: paid }), storage: { from: () => store } };
  const env: any = {
    aiKey: '', whisperKey: 'w', memberUrl: 'https://m', now: () => NOW,
    fetcher: async (_: string, init: any) => (asked.push(init.body), whisperOk ? new Response(JSON.stringify(speak(said, 0.28))) : new Response('', { status: 500 })),
  };
  const call = async (action: string, extra: any = {}, user = U) => {
    let status = 200;
    const body: any = await svAction({ action, ...extra }, db, user, ((d: any, s = 200) => ((status = s), d)) as any, env);
    return { status, ...body };
  };
  const record = async (id: string, type = 'audio/mp4') => {
    const { url } = await call('sv_rec_upload', { id, type });
    files.set(url.slice(3), new Blob(['abc']));
    return call('sv_rec_done', { id, type, seconds: 21.4 });
  };
  return { rows, files, asked, call, record, db };
}
const three = [SCRIPT, SCRIPT.replace('很多人', '好多人'), SCRIPT.replace('很多人', '常有人')];

test('存稿 → 錄音 → 只有勾選的才聽寫 → 確認 → 排隊', async () => {
  const w = world();
  assert.equal((await w.call('sv_rec_save', { scripts: three })).ok, true);
  let list = await w.call('sv_rec_list');
  assert.deepEqual(list.rows.map((r: any) => [r.status, r.audioUrl]), [['script', ''], ['script', ''], ['script', '']]);
  const [a, b, c] = list.rows.map((r: any) => r.id);
  assert.equal((await w.call('sv_rec_done', { id: a, type: 'audio/mp4', seconds: 20 })).status, 409); // 檔案還沒到
  for (const id of [a, b]) assert.equal((await w.record(id)).ok, true);
  assert.equal(w.asked.length, 0);
  assert.equal((await w.call('sv_list')).jobs.length, 0); // 還沒送去做的不出現在「我的短影音」
  assert.deepEqual((await w.call('sv_rec_pick', { ids: [a, c] })).ids, [a]); // 沒錄的不會送
  assert.equal(w.asked.length, 1);
  assert.deepEqual(w.asked[0].getAll('timestamp_granularities[]'), ['word', 'segment']);
  const got = await w.call('sv_get', { id: a });
  assert.deepEqual([got.job.status, got.job.source, got.job.title], ['review', 'record', '很多人問我']);
  assert.ok(got.job.segs.every((s: any) => s.pick));
  assert.equal(got.job.segs.map((s: any) => s.text).join(''), SCRIPT);
  list = await w.call('sv_rec_list');
  assert.deepEqual([list.rows.length, list.left, list.waiting, list.slots], [2, 5, 1, 4]);
  // 15 秒以上就能做（語音檔仍然要 30 秒）
  const short = got.job.segs.map((s: any, i: number) => ({ i: s.i, text: s.text, pick: i < 4 }));
  const made = await w.call('sv_render', { id: a, style: 'paper', title: '', segs: short });
  assert.equal(made.job.status, 'queued');
  assert.equal(made.left, 4);
  assert.match((await world().call('sv_render', { id: a })).error, /找不到/);
});
test('看稿錄音不佔「整理語音」的段數；每月支數照算', async () => {
  const w = world();
  await w.call('sv_rec_save', { scripts: three });
  const { rows } = await w.call('sv_rec_list');
  for (const r of rows) await w.record(r.id);
  await w.call('sv_rec_pick', { ids: rows.map((r: any) => r.id) });
  assert.deepEqual(await svCounts(w.db, U, NOW), { month: 5, extra: 0, left: 5, tried: 0, voices: 5 });
  await w.call('sv_rec_save', { scripts: three });
  const more = (await w.call('sv_rec_list')).rows;
  for (const r of more) await w.record(r.id);
  const no = await w.call('sv_rec_pick', { ids: more.map((r: any) => r.id) });
  assert.equal(no.status, 429);
  assert.match(no.error, /還可以選 2 支/);
});
test('聽寫失敗退回「錄好了」，錄音還在，可以再選一次', async () => {
  const w = world({ whisperOk: false });
  await w.call('sv_rec_save', { scripts: [SCRIPT] });
  const id = (await w.call('sv_rec_list')).rows[0].id;
  await w.record(id);
  await w.call('sv_rec_pick', { ids: [id] });
  const row = (await w.call('sv_rec_list')).rows[0];
  assert.deepEqual([row.status, row.error], ['recorded', '語音辨識暫時失敗']);
  assert.match(row.audioUrl, /voice\.m4a$/);
  // 聽寫卡住超過 10 分鐘也會退回來
  Object.assign(w.rows[0], { status: 'transcribing', updated_at: new Date(NOW - 11 * 60000).toISOString() });
  assert.equal((await w.call('sv_rec_list')).rows[0].status, 'recorded');
});
test('唸的和稿子完全不同：用聽到的字', async () => {
  const said = '今天天氣真好，我們來聊聊股票跟基金的差別到底在哪裡，先說股票好了，股票就是買一家公司的一小部分。';
  const w = world({ said });
  await w.call('sv_rec_save', { scripts: [SCRIPT] });
  const id = (await w.call('sv_rec_list')).rows[0].id;
  await w.record(id);
  await w.call('sv_rec_pick', { ids: [id] });
  const { job } = await w.call('sv_get', { id });
  assert.equal(job.status, 'review');
  assert.equal(job.segs[0].text, said);
});
test('重錄換格式會刪舊檔；改稿、刪除；別人的看不到也動不了', async () => {
  const w = world();
  await w.call('sv_rec_save', { scripts: [SCRIPT] });
  const id = (await w.call('sv_rec_list')).rows[0].id;
  await w.record(id);
  await w.record(id, 'audio/webm');
  assert.deepEqual([...w.files.keys()].map((k) => k.split('/').pop()), ['voice.webm']);
  assert.equal((await w.call('sv_rec_upload', { id, type: 'text/html' })).status, 400);
  assert.equal((await w.call('sv_rec_edit', { id, script: three[1] })).ok, true);
  assert.equal(w.rows[0].sv_script, three[1]);
  assert.equal((await w.call('sv_rec_list', {}, V)).rows.length, 0);
  for (const action of ['sv_rec_upload', 'sv_rec_done', 'sv_rec_edit', 'sv_delete', 'sv_get']) assert.equal((await w.call(action, { id, type: 'audio/mp4', script: SCRIPT }, V)).status, 404, action);
  assert.deepEqual((await w.call('sv_rec_pick', { ids: [id] }, V)).ids, []);
  assert.equal(w.rows[0].status, 'recorded');
  await w.call('sv_delete', { id });
  assert.deepEqual([w.rows.length, w.files.size], [0, 0]);
});
test('非會員不能存；篇數、字數、總數有上限', async () => {
  assert.equal((await world({ paid: false }).call('sv_rec_save', { scripts: [SCRIPT] })).code, 'NOT_MEMBER');
  const w = world();
  assert.equal((await w.call('sv_rec_save', { scripts: [] })).status, 400);
  assert.match((await w.call('sv_rec_save', { scripts: [SCRIPT, '太短'] })).error, /第 2 篇/);
  assert.equal((await w.call('sv_rec_save', { scripts: Array(11).fill(SCRIPT) })).status, 400);
  for (let i = 0; i < 3; i++) await w.call('sv_rec_save', { scripts: Array(10).fill(SCRIPT) });
  assert.equal((await w.call('sv_rec_save', { scripts: [SCRIPT] })).status, 429);
  assert.equal(w.rows.length, 30);
});
test('頁面有列進建置，後端動作都放行，資料庫的狀態和程式一致', async () => {
  assert.match(await readFile('vite.config.js', 'utf8'), /'sv-rec'/);
  for (const a of M.SV_REC_ACTIONS) assert.ok(SV_ACTIONS.includes(a));
  const sql = await readFile('supabase/brain/migrations/20261230100000_aprico_sv_rec.sql', 'utf8');
  for (const s of ['script', 'recorded', 'uploading', 'transcribing', 'review', 'queued', 'rendering', 'done', 'failed', 'record']) assert.ok(sql.includes(`'${s}'`), s);
  const page = await readFile('src/sv-rec-page.js', 'utf8');
  for (const [, a] of page.matchAll(/api\('(sv_\w+)'/g)) assert.ok(SV_ACTIONS.includes(a), a);
});
