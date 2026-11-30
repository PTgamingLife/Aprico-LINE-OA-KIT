// 「通知更新」: the operator's command on the Aprico official account. It sends every member who
// built an AI secretary one card saying a new version is out, with a button to the update
// page. Apps from before 2026.12.27 cannot remind their own owners, so this covers them.
// Each member gets the card at most once per version; the operator sees who was reached.
import RELEASE from './oaw-release.json' with { type: 'json' };

export const NOTICE_WORD = '通知更新';
const UPDATE_URL = 'https://ptgaminglife.github.io/Aprico-LINE-OA-KIT/build.html?update=1';
const BRAND = { accent: '#E4E8FF', ink: '#2B2A4A', button: '#5866D6' };

export function updateCard(version = RELEASE.version, notes: string[] = RELEASE.notes) {
  // What is new comes from the release itself, so the card never describes an older version.
  const lines = notes.filter((n) => typeof n === 'string' && n.trim()).slice(0, 4).map((n) => `・${n.trim().slice(0, 90)}`);
  const body = `${lines.length ? `這次更新：\n${lines.join('\n')}\n\n` : ''}更新不會刪掉你的光球和拼圖設定，大約 3 分鐘。`;
  return {
    type: 'flex',
    altText: '你的 AI 秘書有新版本了 ✨',
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: BRAND.accent,
        paddingAll: '12px',
        contents: [{ type: 'text', text: '你的 AI 秘書有新版本了 ✨', weight: 'bold', color: BRAND.ink, wrap: true }],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        contents: [
          { type: 'text', text: body, wrap: true, size: 'sm', color: BRAND.ink },
          { type: 'text', text: `版本 ${version}`, size: 'xs', color: '#6B6A8C', margin: 'md' },
        ],
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        contents: [{ type: 'button', style: 'primary', color: BRAND.button, height: 'sm', action: { type: 'uri', label: '前往更新', uri: UPDATE_URL } }],
      },
    },
  };
}

type Deps = {
  authenticated: boolean;
  db: any;
  operator: string;
  reply: (replyToken: string, messages: any[]) => Promise<unknown>;
  push: (to: string, messages: any[]) => Promise<unknown>;
  version?: string;
};

/** True when the event was this command (answered here). Only the operator can use it. */
export async function updateNoticeGateway(event: any, deps: Deps) {
  if (!deps.authenticated || event?.type !== 'message' || event.message?.type !== 'text') return false;
  if (event.source?.type !== 'user' || !event.replyToken) return false;
  if (String(event.message.text ?? '').trim() !== NOTICE_WORD) return false;
  // Anyone else typing the word is not told that it exists.
  if (!deps.operator || event.source.userId !== deps.operator || !deps.db) return false;
  const version = deps.version ?? RELEASE.version;
  const { data, error } = await deps.db.from('line_oa_kit_github_connections').select('line_subject');
  if (error) {
    await deps.reply(event.replyToken, [{ type: 'text', text: '讀不到會員名單，沒有發送。' }]);
    return true;
  }
  const members = [...new Set<string>((data ?? []).map((r: any) => r.line_subject))].filter((s) => /^U[0-9a-f]{32}$/.test(s));
  // One row per member and version, written after the card is delivered: a second 「通知更新」
  // for the same version skips those who got it and tries the others again.
  const id = (to: string) => `update-notice-${version}-${to}`;
  const done = await deps.db.from('line_oa_kit_trial_events').select('event_id').in('event_id', members.map(id));
  const told = new Set<string>((done.data ?? []).map((r: any) => r.event_id));
  let sent = 0,
    already = 0,
    failed = 0;
  for (const to of members) {
    if (told.has(id(to))) {
      already++;
      continue;
    }
    try {
      await deps.push(to, [updateCard(version)]);
      sent++;
      await deps.db.from('line_oa_kit_trial_events').insert({ event_id: id(to), line_subject: to });
    } catch {
      failed++;
    }
  }
  await deps.reply(event.replyToken, [
    {
      type: 'text',
      text: `版本 ${version} 的更新通知\n已發送：${sent} 人\n這個版本已通知過：${already} 人\n沒有送達：${failed} 人${failed ? '（可能已封鎖或刪除好友）' : ''}`,
    },
  ]);
  return true;
}
