import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STUDY_PART_MAX, studyInput, studyOutput } from '../supabase/functions/_shared/oaw-study.ts';
import { orbOutput } from '../supabase/functions/_shared/oaw-orb.ts';

const material = '光合作用是植物利用光能，把二氧化碳和水轉換成葡萄糖和氧氣的過程，主要發生在葉綠體。'.repeat(3);
const q = (over: object = {}) => ({ q: '光合作用主要發生在哪裡？', options: ['葉綠體', '粒線體', '細胞核', '液泡'], answer: 0, explain: '葉綠體含有葉綠素。', ...over });

test('study input: one part of the material, a day within the course, a sane question count', () => {
  assert.deepEqual(studyInput({ material, day: 2, days: 3, count: 5 }), { material, day: 2, days: 3, count: 5 });
  assert.equal(studyInput({ material: '太短', day: 1, days: 1, count: 5 }), null);
  assert.equal(studyInput({ material: 'x'.repeat(STUDY_PART_MAX + 1), day: 1, days: 1, count: 5 }), null);
  assert.equal(studyInput({ material, day: 4, days: 3, count: 5 }), null);
  assert.equal(studyInput({ material, day: 1, days: 6, count: 5 }), null);
  assert.equal(studyInput({ material, day: 1, days: 1, count: 9 }), null);
});

test('study output: a question needs four different options and a real answer; a bad second question falls back', () => {
  const out = studyOutput(
    {
      title: '光合作用',
      focus: '光合作用的地點與產物',
      questions: [
        { ...q(), point: '光合作用在葉綠體進行', again: q({ q: '葉綠體負責什麼？', options: ['光合作用', '呼吸', '分裂', '儲水'] }) },
        { ...q({ options: ['葉綠體', '葉綠體', '細胞核', '液泡'] }), point: 'x', again: q() }, // duplicate options
        { ...q({ answer: 4 }), point: 'x', again: q() }, // answer points nowhere
        { ...q({ options: ['A', 'B', 'C'] }), point: 'x', again: q() }, // three options
        { ...q({ q: '產物是什麼？' }), point: '', again: { q: '壞的', options: [], answer: 0, explain: '' } },
      ],
    },
    5,
  )!;
  assert.equal(out.questions.length, 2);
  assert.equal(out.questions[0].again.q, '葉綠體負責什麼？');
  // No usable second question: the review asks the first one again; no point: the explanation stands in.
  assert.equal(out.questions[1].again.q, '產物是什麼？');
  assert.equal(out.questions[1].point, '葉綠體含有葉綠素。');
  assert.equal(studyOutput({ questions: [q({ answer: -1 })] }, 5), null);
  assert.equal(studyOutput({ title: 't', focus: 'f', questions: Array.from({ length: 9 }, (_, i) => ({ ...q({ q: '題' + i }), point: 'p', again: q() })) }, 5)!.questions.length, 5);
});

test('the orb AI may propose a study piece', () => {
  const input: any = { pieces: [], templates: [], template: '', face: 'notes' };
  const out = orbOutput({ pieces: [], note: '', template: '', face: '', drop: [], suggest: [{ type: 'study', text: '每晚九點考我上傳的資料，隔天早上複習。' }, { type: 'hack', text: 'x' }, { type: 'divine', text: '我說卜卦就給我今天的一卦。' }] }, input)!;
  assert.deepEqual(out.suggest.map((x: any) => x.type), ['study', 'divine']);
});
