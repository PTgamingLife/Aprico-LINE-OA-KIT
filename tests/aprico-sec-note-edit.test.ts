import { test } from 'node:test';
import assert from 'node:assert/strict';
import { secretaryGateway } from '../supabase/functions/_shared/aprico-secretary.ts';
import { applyNoteEdit, NOTE_EDIT_PREFIX, noteEditAsk, noteEditCard } from '../supabase/functions/_shared/aprico-sec-note-edit.ts';
import { grounded } from '../supabase/functions/_shared/aprico-sec-model.ts';

const U = 'U' + 'e'.repeat(32);
const OTHER = 'U' + 'f'.repeat(32);
const NOW = Date.parse('2026-12-21T06:11:00Z');

function fakeDb(rows: any[]) {
  const db = {
    rpc: async () => ({ data: null }),
    from: (_table: string) => {
      const f: any = { eq: {}, in: {} };
      const match = () => rows.filter((r) => Object.entries(f.eq).every(([k, v]) => r[k] === v) && Object.entries(f.in).every(([k, v]) => (v as any[]).includes(r[k])));
      const q: any = {
        select: () => q,
        update: (patch: any) => ((f.patch = patch), q),
        eq: (k: string, v: any) => ((f.eq[k] = v), q),
        in: (k: string, v: any) => ((f.in[k] = v), q),
        order: () => q,
        is: () => q,
        limit: (n: number) => (n === 1 ? q : Promise.resolve({ data: [...match()].sort((a, b) => b.id - a.id) })),
        maybeSingle: async () => ({ data: match()[0] ?? null }),
        then: (ok: any, no: any) => {
          if (f.patch) for (const r of match()) Object.assign(r, f.patch);
          return Promise.resolve({ error: null }).then(ok, no);
        },
      };
      return q;
    },
  };
  return db;
}
const fridge = () => [
  { id: 446, line_user_id: U, kind: 'memo', title: '冰箱尺寸：深58、寬78、扣48', archived: false },
  { id: 500, line_user_id: OTHER, kind: 'memo', title: '別人的 扣48', archived: false },
];
const confirmData = (card: any) => card.contents.footer.contents[0].action.data;

test('which words ask to change a 備忘 or 待辦', () => {
  assert.deepEqual(noteEditAsk('改備忘 扣48改成高198'), { kind: 'memo', from: '扣48', to: '高198' });
  assert.deepEqual(noteEditAsk('皮可 把待辦的 591 改成 樂屋網'), { kind: 'todo', from: '591', to: '樂屋網' });
  assert.deepEqual(noteEditAsk('修改備忘：「深58」改為「深60」。'), { kind: 'memo', from: '深58', to: '深60' });
  for (const t of ['把週三的會議改到 18:00', '備忘 扣48改成高198', '記得改備忘', '改備忘', '冰箱扣48改成高198']) assert.equal(noteEditAsk(t), null, t);
});

test('the card shows old → new for the friend’s own memo; nothing changes until 確認修改', async () => {
  const rows = fridge();
  const card: any = await noteEditCard(fakeDb(rows), U, noteEditAsk('改備忘 扣48改成高198')!, NOW);
  assert.match(card.altText, /冰箱尺寸：深58、寬78、高198/);
  assert.equal(rows[0].title, '冰箱尺寸：深58、寬78、扣48');
  assert.ok(confirmData(card).length <= 300);
});

test('確認修改 changes only that memo; 取消, an old card or someone else’s press change nothing', async () => {
  const rows = fridge();
  const db = fakeDb(rows);
  const data = confirmData(await noteEditCard(db, U, noteEditAsk('改備忘 扣48改成高198')!, NOW));
  assert.equal(await applyNoteEdit(db, U, NOTE_EDIT_PREFIX + 'cancel', NOW), '好，沒有修改。');
  assert.match(await applyNoteEdit(db, U, data, NOW + 31 * 60000), /過期/);
  assert.match(await applyNoteEdit(db, OTHER, data, NOW), /沒有再改/);
  assert.equal(rows[0].title, '冰箱尺寸：深58、寬78、扣48');
  assert.match(await applyNoteEdit(db, U, data, NOW), /改好了：冰箱尺寸：深58、寬78、高198/);
  assert.equal(rows[0].title, '冰箱尺寸：深58、寬78、高198');
  assert.equal(rows[1].title, '別人的 扣48');
  // 同一張卡按第二次：字已經不在了，不會再改
  assert.match(await applyNoteEdit(db, U, data, NOW), /沒有再改/);
});

test('nothing matches: says so', async () => {
  const card: any = await noteEditCard(fakeDb(fridge()), U, { kind: 'todo', from: '扣48', to: '高198' }, NOW);
  assert.match(card.text, /找不到內容有「扣48」的待辦/);
});

test('in the 1:1 chat 「改備忘」 gets the card at once, free, and is not kept for 整理', async () => {
  const rows = fridge();
  const db = fakeDb(rows);
  const sent: any[] = [];
  let kept = false;
  (db as any).rpc = async (name: string) => (name === 'pico_take' && (kept = true), { data: null });
  const ok = await secretaryGateway(
    { type: 'message', replyToken: 'r', source: { type: 'user', userId: U }, message: { type: 'text', text: '改備忘 扣48改成高198' } },
    { authenticated: true, db, aiKey: 'k', now: () => NOW, fetcher: (async () => { throw new Error('no AI'); }) as any, reply: async (_t: string, m: any[]) => void sent.push(...m) },
  );
  assert.equal(ok, true);
  assert.match(sent[0].altText, /高198/);
  assert.equal(kept, false);
});

test('整理 keeps only what the messages talk about', () => {
  const said = ['改備忘 扣48改成高198'];
  assert.equal(grounded('挑戰', said), false);
  assert.equal(grounded('備忘修改：扣48改成高198', said), true);
  assert.equal(grounded('冰箱尺寸：深58、寬78、扣48', ['記錄一下 冰箱深58 寬 78 扣48']), true);
  assert.equal(grounded('看牙醫', ['明天早上九點看牙醫']), true);
  assert.equal(grounded('591 上架', ['記得上架591']), true);
  assert.equal(grounded('Dentist', ['dentist tomorrow 9am']), true);
});
