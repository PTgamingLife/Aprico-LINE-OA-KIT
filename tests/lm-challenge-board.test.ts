import test from 'node:test';
import assert from 'node:assert/strict';
const { lmbModel, lmbAchieve, lmbNiceMax, lmbChanged } = await import('../src/challenge-board-model.js');

const lmbData = (members: any[], ch: any = {}) => ({
  lmb_challenge: { goal: '每天關心五個朋友', metric_name: '人數', metric_unit: '人', daily_target: 3, direction: 'up', days: 7, day_no: 3, status: 'active', ...ch },
  lmb_members: members,
});

test('達成度：往上看數字/目標，往下不超過目標就是 1', () => {
  assert.equal(lmbAchieve(3, 3, 'up'), 1);
  assert.equal(lmbAchieve(6, 3, 'up'), 1);
  assert.equal(lmbAchieve(1.5, 3, 'up'), 0.5);
  assert.equal(lmbAchieve(2, 3, 'down'), 1);
  assert.equal(lmbAchieve(6, 3, 'down'), 0.5);
  assert.equal(lmbAchieve(5, 0, 'up'), 0);
});

test('Y 軸上限取好讀的數字', () => {
  assert.equal(lmbNiceMax(3.75), 5);
  assert.equal(lmbNiceMax(12), 20);
  assert.equal(lmbNiceMax(0), 1);
});

test('每人每天、全組平均、排行；監督者不畫進圖', () => {
  const m = lmbModel(lmbData([
    { label: '我', role: 'owner', me: true, days: [{ day: 1, value: 3, confirmed: true }, { day: 3, value: 2, confirmed: false }] },
    { label: 'LuYing', role: 'partner', me: false, days: [{ day: 1, value: 5, confirmed: true }, { day: 2, value: 4, confirmed: true }] },
    { label: '阿明', role: 'supervisor', me: false, days: [] },
  ]));
  assert.equal(m.rows.length, 2);
  assert.deepEqual(m.avg.slice(0, 3), [4, 4, 2]);
  assert.equal(m.me.cells[1].state, 'missed');
  assert.equal(m.me.cells[2].state, 'pending');
  assert.equal(m.rows[1].cells[2].state, 'today');
  assert.equal(m.rows[1].cells[4].state, 'future');
  assert.deepEqual(m.ranking.map((r: any) => [r.label, r.confirmedDays]), [['LuYing', 2], ['我', 1]]);
  assert.equal(m.yMax, 5);
});

test('監督者看的時候沒有「我」這條線', () => {
  const m = lmbModel(lmbData([
    { label: '我', role: 'supervisor', me: true, days: [] },
    { label: 'LuYing', role: 'partner', me: false, days: [{ day: 1, value: 5, confirmed: false }] },
  ]));
  assert.equal(m.me, null);
  assert.equal(m.viewerRole, 'supervisor');
});

test('兩次資料之間變動的格子', () => {
  const a = lmbModel(lmbData([{ label: '我', role: 'owner', me: true, days: [{ day: 1, value: 3, confirmed: false }] }]));
  const b = lmbModel(lmbData([{ label: '我', role: 'owner', me: true, days: [{ day: 1, value: 3, confirmed: true }, { day: 2, value: 1, confirmed: false }] }]));
  assert.deepEqual([...lmbChanged(a, b)].sort(), ['我:1', '我:2']);
  assert.equal(lmbChanged(null, b).size, 0);
});

test('lm-challenge：接受／確認成功後轉到圖表頁，token 放在 # 後面', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../supabase/functions/lm-challenge/index.ts', import.meta.url), 'utf8');
  assert.match(src, /LMB_PAGE = `\$\{LMB_ORIGIN\}\/Aprico-LINE-OA-KIT\/challenge\.html`/);
  assert.match(src, /Location: `\$\{LMB_PAGE\}#\$\{lmbHash\}`/);
  assert.match(src, /"Access-Control-Allow-Origin": LMB_ORIGIN/);
  assert.match(src, /db\.rpc\("lm_ch_board", \{ p_view: lmbV \}\)/);
});

test('圖表頁不會把空的橫幅印成「null」（從「看圖表」打開時沒有橫幅）', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/challenge-board.js', import.meta.url), 'utf8');
  const call = src.slice(src.indexOf('lmbRoot.replaceChildren('), src.indexOf('function lmbMessage'));
  assert.doesNotMatch(call, /:\s*null\s*,/);
  assert.match(call, /\.\.\.\(banner \?/);
});

test('新規則：有做就算，不等確認；舊資料照原本的樣子', () => {
  const m = lmbModel(lmbData([{ label: '我', role: 'owner', me: true, days: [{ day: 1, value: 1, confirmed: true, done: true }, { day: 2, value: 0, confirmed: false, done: false }] }], { lm_rules: 2, lm_round: 3 }));
  assert.deepEqual([m.solo, m.round, m.me.confirmedDays], [true, 3, 1]);
  assert.equal(lmbModel(lmbData([])).solo, false);
});
