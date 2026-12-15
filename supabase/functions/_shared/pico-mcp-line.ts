// LINE 上處理外部 app 的卡片按鈕：提議的「記住／不要」、開放寫入結束後的「全部復原」。
// 身分只來自驗過簽章的 LINE 事件（source.userId）；每個動作都限定本人的資料。
import { applyItems, picoCard, undoWindow } from './pico-mcp-write.ts';

type Deps = { authenticated: boolean; db: any; reply: (token: string, messages: any[]) => Promise<unknown>; now?: () => number };

export async function picoAppGateway(event: any, deps: Deps): Promise<boolean> {
  if (!deps.authenticated || !deps.db || event?.type !== 'postback' || event?.source?.type !== 'user') return false;
  const userId: string = event.source.userId ?? '';
  const data = String(event.postback?.data ?? '');
  if (!/^U[0-9a-f]{32}$/.test(userId) || !/^pico_(prop|undo):/.test(data)) return false;
  const now = deps.now?.() ?? Date.now();
  const say = (title: string, body: string) => deps.reply(event.replyToken, [picoCard(title, body)]);

  const prop = /^pico_prop:(\d{1,12}):([yn])$/.exec(data);
  if (prop) {
    // 先搶下這筆（只有還在等待、沒過期的才算），避免按兩次寫兩次。
    const { data: rows } = await deps.db
      .from('pico_proposals')
      .update({ status: prop[2] === 'y' ? 'accepted' : 'declined', decided_at: new Date(now).toISOString() })
      .eq('id', Number(prop[1]))
      .eq('line_user_id', userId)
      .eq('status', 'pending')
      .gt('expires_at', new Date(now).toISOString())
      .select('connection_id,app_name,items');
    const p = rows?.[0];
    if (!p) return (await say('這個提議已經處理過了', '已經按過，或超過 7 天作廢了。'), true);
    if (prop[2] === 'n') return (await say('好，不記', `${p.app_name || '外部 AI app'} 的這個提議不會寫進你的皮可。`), true);
    const results = await applyItems(deps.db, userId, { id: p.connection_id, app_name: p.app_name }, p.items, false, now);
    await say('🧠 記住了', results.join('\n'));
    return true;
  }
  const undo = /^pico_undo:(\d{1,12}):(\d{10,14})$/.exec(data);
  if (undo) {
    const n = await undoWindow(deps.db, userId, Number(undo[1]), Number(undo[2]), now);
    await say(n ? '↩️ 已全部復原' : '沒有可以復原的', n ? `撤銷了 ${n} 筆，修改過的已回到原本的內容。` : '可能已經復原過，或超過 24 小時了。');
    return true;
  }
  return false;
}
