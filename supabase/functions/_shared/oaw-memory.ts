// 記憶 in the nightly organising: besides events, expenses, todos and life notes, the AI picks
// lasting facts for the owner's four memory topics (主人 plus three they named). The app decides
// what happens to each fact: the owner's own, non-sensitive ones are kept; anything someone else
// said, or anything sensitive, is shown to the owner first. Passwords and numbers that identify an
// account are never returned at all.
const clip = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const NEVER = /密碼|password|身分證|身份證|[A-Z][12]\d{8}|卡號|\b\d{12,19}\b|帳號\s*[:：]?\s*\d{6,}/i;

export const DIGEST_MEMORY =
  'facts: only when the chat starts with a line 「記憶主題：…」, otherwise []. They are lasting things worth ' +
  'remembering for a long time, one for each fact, about the listed topics. The first topic, 主人, covers the ' +
  'owner, their family and close people (names, relations, schools, workplaces), places they go regularly, ' +
  'habits and preferences. The other topics are interests the owner chose: keep what the owner would want to ' +
  'recall later about them (a shop they liked, a game they play, a park they visited and what it has). ' +
  'slot = the topic exactly as it is written in that line; text = one short sentence of at most 60 characters ' +
  'in Traditional Chinese that can be understood on its own (大寶的學校是通泉草幼稚園, not 學校叫通泉草); by = ' +
  'owner when a 我 line said it, other when a 朋友 line said it; sensitive = true for health, home address, ' +
  'phone numbers, money and debts, religion, politics and anything intimate, false otherwise. A one-off plan ' +
  'is an event, not a fact. Skip anything already listed after 「已經記得：」. Facts are kept whatever the ' +
  '「只需要記下」 line says. Never put a password, an ID number, an account number or a card number in a fact. ' +
  'When 「已經記得：」 is present, use it to fill in events: if an event names a place only by a general word ' +
  '(學校, 公司, 家, 老地方) and a remembered fact says which one it is, write that name as the place. ';

/** The lines the transcript starts with: the topics, and what is already remembered (data, not rules). */
export function memoryLines(memory: any) {
  const topics = (Array.isArray(memory?.topics) ? memory.topics : []).map((t: unknown) => clip(t, 12)).filter(Boolean).slice(0, 3);
  if (!memory || typeof memory !== 'object') return '';
  const known = (Array.isArray(memory.known) ? memory.known : []).map((k: unknown) => clip(k, 80)).filter(Boolean).slice(0, 120);
  return `（記憶主題：主人${topics.map((t: string) => `、${t}`).join('')}）\n${known.length ? `（已經記得：${known.join('；')}）\n` : ''}`;
}

/** Facts as the model returned them, checked again. */
export function cleanFacts(v: unknown) {
  return (Array.isArray(v) ? v : [])
    .map((f: any) => ({ slot: clip(f?.slot, 12), text: clip(f?.text, 60), by: f?.by === 'other' ? 'other' : 'owner', sensitive: f?.sensitive === true }))
    .filter((f) => f.slot && f.text && !NEVER.test(f.text))
    .slice(0, 12);
}
