// 語音轉短影音: sentences from Whisper, 30–60 s of picks, the member's edit, the cards (numbers only
// when said), and the worker's timeline (cards stay on the voice, subtitles fit the sentence).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fitPicks, svApplyEdit, svCleanPlan, svCleanReview, svMonth, svSegments, type SvSeg } from '../supabase/functions/_shared/aprico-sv-model.ts';
import { subsOf, timeline } from '../video/sv-plan.mjs';

const seg = (i: number, start: number, end: number, text = `第${i}句`, pick = false): SvSeg => ({ i, start, end, text, pick });

test('Whisper segments become sentences; very short ones join the one before', () => {
  const s = svSegments({ segments: [{ start: 0, end: 4, text: ' 大家好 ' }, { start: 4, end: 4.6, text: '嗯' }, { start: 5, end: 9, text: '今天講三件事' }, { start: 9, end: 8, text: 'bad' }] });
  assert.deepEqual(s.map((x) => [x.i, x.start, x.end, x.text]), [[0, 0, 4.6, '大家好 嗯'], [1, 5, 9, '今天講三件事']]);
  assert.deepEqual(svSegments(null), []);
});

test('picks are kept between 30 and 60 seconds', () => {
  const segs = Array.from({ length: 12 }, (_, i) => seg(i, i * 10, i * 10 + 10));
  // AI picked 8 × 10 s: cut to 60
  const many = fitPicks(segs.map((s) => ({ ...s, pick: s.i < 8 })));
  assert.equal(many.filter((s) => s.pick).length, 6);
  // AI picked 1: grown to 30 from there
  const few = fitPicks(segs.map((s) => ({ ...s, pick: s.i === 5 })));
  assert.deepEqual(few.filter((s) => s.pick).map((s) => s.i), [5, 6, 7]);
  const r = svCleanReview({ title: '  三個習慣的分享內容超過二十個字會被截掉喔喔喔 ', items: [{ i: 0, text: '大家好。', star: true }, { i: 99, text: 'x', star: true }] }, segs);
  assert.equal(r.title.length, 20);
  assert.equal(r.segs[0].text, '大家好。');
  assert.equal(r.segs[1].text, '第1句');
  assert.ok(r.segs.filter((s) => s.pick).length >= 3);
});

test("the member's edit: words kept, unknown sentences off, length checked", () => {
  const segs = Array.from({ length: 8 }, (_, i) => seg(i, i * 10, i * 10 + 10));
  const ok = svApplyEdit(segs, [0, 1, 2, 3].map((i) => ({ i, text: i === 1 ? '改過' : '', pick: true })));
  assert.equal(ok.error, undefined);
  assert.equal(ok.segs[1].text, '改過');
  assert.equal(ok.segs[0].text, '第0句');
  assert.equal(ok.segs[5].pick, false);
  assert.match(svApplyEdit(segs, [{ i: 0, pick: true }]).error ?? '', /至少/);
  assert.match(svApplyEdit(segs, segs.map((s) => ({ i: s.i, pick: true }))).error ?? '', /最多/);
  assert.equal(svApplyEdit(segs, 'x').error, '格式錯誤');
});

test('cards: a number only when it was said, at most half special, the rest captions', () => {
  const chosen = [seg(0, 0, 5, '效率變成以前的3倍'), seg(1, 5, 10, '我賺了五十萬'), seg(2, 10, 15, '這是第三句'), seg(3, 15, 20, '最後一句')];
  const plan = svCleanPlan(
    {
      kicker: '分享', hi: '不存在', sub: '副標',
      cards: [
        { i: 0, type: 'number', number: 3, unit: '倍', line: '效率' },
        { i: 1, type: 'number', number: 80, unit: '萬', line: '編的' },
        { i: 2, type: 'list', title: '清單', items: ['一', '二', '三'] },
        { i: 3, type: 'keyword', big: '最後', lines: ['一句'] },
      ],
    },
    '三個習慣',
    chosen,
  );
  assert.equal(plan.cover.title, '三個習慣');
  assert.equal(plan.cover.hi, undefined);
  assert.deepEqual(plan.cards.map((c) => c.card.type), ['number', 'say', 'list', 'say']);
  assert.equal(plan.cards[1].card.caption, '我賺了五十萬');
});

test('the worker timeline: cover, then one card per sentence, frames add up, subtitles fit', () => {
  const job = { style: 'paper', plan: { cover: { type: 'cover', title: 't' }, cards: [{ i: 0, card: { type: 'say', caption: 'a' } }] }, segs: [{ i: 0, start: 1, end: 5, text: '第一句，很長很長很長很長很長很長很長很長的一句話。' }, { i: 3, start: 9, end: 12, text: '第二句' }] };
  const { clips, total } = timeline(job);
  assert.equal(clips.length, 3);
  assert.equal(clips[2].card.type, 'say');
  assert.equal(clips.reduce((a: number, c: any) => a + c.frames, 0), Math.round(total * 30));
  const subs = subsOf('第一句，很長很長很長很長很長很長很長很長的一句話。', 4);
  assert.ok(subs.every((s: any) => s.text.length <= 16));
  assert.ok(subs[subs.length - 1].b <= 4);
  assert.equal(svMonth(Date.parse('2026-12-31T17:00:00Z')), '2027-01');
});

test('每月 5 支，用完後用加購的（不會過期）；失敗的不算', async () => {
  const { svCounts } = await import('../supabase/functions/_shared/aprico-sv.ts');
  // counts by which query: this month's own videos, voices tried, bought, bought ones used
  const fake = (own: number, bought: number, used: number) => ({
    from: (table: string) => {
      const f: any = {};
      const q: any = {
        select: () => q,
        eq: (k: string, v: any) => ((f[k] = v), q),
        in: () => q,
        or: (v: string) => ((f.or = v), q),
        gte: () => ((f.since = true), q),
        then: (r: any) =>
          r({ count: table === 'line_oa_kit_sv_extras' ? bought : f.since ? 2 : f.extra === true ? used : own }),
      };
      return q;
    },
  });
  const now = Date.parse('2026-12-16T04:00:00Z');
  assert.deepEqual(await svCounts(fake(3, 0, 0), 'U', now), { month: 2, extra: 0, left: 2, tried: 2, voices: 3 });
  assert.deepEqual(await svCounts(fake(5, 0, 0), 'U', now), { month: 0, extra: 0, left: 0, tried: 2, voices: 3 });
  assert.deepEqual(await svCounts(fake(5, 3, 1), 'U', now), { month: 0, extra: 2, left: 2, tried: 2, voices: 5 });
});
