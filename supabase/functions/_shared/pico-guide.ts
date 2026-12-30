// 皮可的使用說明：問「怎麼用皮可」「群組要說什麼」這類問題時，帶進 AI 的輸入，讓秘書能用正確的指令回答。
// 只在看起來像在問用法時才帶（isHowTo），平常的提問不多花 token。
// 指令改了（新增、改名、下架）要一起改這裡，tests/pico-guide.test.ts 會檢查每個指令還在程式裡。
// 內容是我們自己寫的固定文字，不含任何使用者資料。

export const PICO_GUIDE = [
  '【私訊皮可】',
  '・提醒直接說時間，例如「明天早上9點提醒我回電王經理」「每天晚上10點提醒我記帳」：皮可馬上設好，時間到傳 LINE（試用中和會員）；每半小時送一次，提醒到了可以按「做完了」或「30 分鐘後再提醒」，設錯了按「取消這個提醒」。',
  '・行程、待辦、備忘直接傳，例如「週五下午三點開會」「記得繳停車費」；皮可會在每天的整理時間整理進「行事曆」和「待辦備忘」，整理時間可以在選單調整。',
  '・「整理」：馬上整理你傳過的訊息。',
  '・「行事曆」：看接下來 7 天的行程。「待辦」：看還沒完成的待辦和備忘。',
  '・「把待辦收進庫存」：列出還沒收的待辦，按「全部收進庫存」就收好；要拿回來到會員中心「待辦備忘」→「庫存」。',
  '・「改備忘 扣48改成高198」「改待辦 A改成B」：皮可找出那一則給你確認，按「確認修改」就改好。',
  '・想馬上問事情直接問就好，例如「我這週忙不忙」「我的會員到幾號」；皮可分得出要記下來還是要回答，分不出來時會記下來，並給「直接回答」按鈕。',
  '・行事曆、課表的截圖可以直接傳，皮可幫你讀進去。',
  '・3 分鐘以內的語音也可以直接傳，皮可聽寫後馬上整理成行程或待辦；更長的請分段傳。',
  '・「皮可」：把所有指令變成按鈕；「皮可」後面接一句話，例如「皮可 把週三的會議改到 15:00」「皮可 取消週三的會議」「皮可 把明天的行程傳給小張」，可以改行程、刪行程、傳給朋友或聊天。',
  '・「小遊戲」：打開小遊戲專區。',
  '・朋友的會員碼（APR-XXXX）直接傳就是登記推薦。推薦 1 位朋友試用多 3 天；推薦 3 位會員費 9 折，5 位 8 折。',
  '【群組】',
  '・先把皮可（這個官方帳號）邀請進群組。',
  '・付費會員在群組裡說「皮可 加入」（或「皮可加入」），皮可就開始幫你整理這個群組；每個人要自己說一次，只整理給自己，群組其他人看不到。',
  '・「皮可 整理」：馬上整理，結果放在你的「訊息通知」，按同意才加入行事曆或待辦。',
  '・「皮可 ＋問題」：根據群組最近的訊息回答；回覆某則訊息再說「皮可 …」，就針對那則訊息回答。',
  '・「皮可 說明」：看群組指令。「皮可 退出」：不再整理這個群組。',
  '・要收集什麼、要不要 AI 回覆，到自己會員中心的「👥 群組」設定。',
  '・在群組發起挑戰時，草稿預設不讀你的大腦；想讓皮可參考哪些範圍，在「👥 群組」每個群組的「這個群組可以讀我的大腦」勾選，勾了的主題全群組都可能看到。',
  '・「挑戰結束」：群組挑戰的發起人在群組打這四個字（整則訊息只有這四個字），按確認後提早結束，皮可會貼出每個人目前的分數。結束後不能恢復；私訊的「取消挑戰」只結束自己的那一份。',
  '【7 天挑戰】（所有人可用）',
  '・一輪 7 天，有做就打卡，做到 5 天算成功；做完可以續下一輪，累積「有做的天數」到 66 天，中斷不歸零。第 1 輪所有人都能做，第 2 輪起限會員和試用中。2026 年 12 月改版前開始的挑戰照原本的規則跑完。',
  '・「發起挑戰」：選類別，可以自己做，也可以找朋友一起或監督（朋友要先在會員中心串接）。人脈會先問每天幾人、什麼目的；健康先選「減重瘦身」或「一般習慣」，減重瘦身只有自己看得到，要先看同意說明和安全題。其他類別皮可幫你寫草稿，草稿出來後想改，直接用平常的話說（例如「每天 20 分鐘就好，不要跑步」），前面改過的會留著，滿意再按「用這個」。',
  '・「加入挑戰」（或「我的挑戰」裡的「邀朋友」）：發起人送出後 24 小時內，可以再邀請串接的朋友，整組最多 10 人。',
  '・「打卡 3」：打卡要加今天的數字。「補打卡 3」：補昨天的，今天中午 12 點前都可以。「今天的挑戰」：看今天要做什麼，直接按按鈕打卡。「我的挑戰」：看進度、累積天數和邀請。「取消挑戰」：取消正在發起的草稿；沒有草稿就問要不要結束進行中的。',
  '・「復盤」：看這一輪的紀錄。人脈每晚三題（哪一圈、能量 -10 到 +10、能提供什麼價值），健康每晚三題（難度、身體感覺、明天計畫），資產和專長第 7 天兩題；答案只有本人看得到。',
  '・「挑戰提醒」：每個挑戰選早上、晚上、都要或不要。「暫停挑戰」「繼續挑戰」：停幾天再接著做，累積天數留著。',
  '・做減重瘦身的人可以打「體重 68.5」（或體脂、內臟脂肪，只記自己選的那一項）。「刪除健康資料」「刪除復盤紀錄」：馬上刪掉。皮可不做診斷，不舒服請看醫師。',
  '・私訊或群組裡提到挑戰的數字（例如「今天走了 40 分鐘」），皮可會跳卡片問要不要記到挑戰，按「記進去」就算打卡。私訊直接說「記到挑戰」，或傳照片後說「丟到挑戰」，也會跳這張卡。',
  '・挑戰進行中，早上的早安會附今天要做什麼；人脈和健康每晚有復盤卡，資產和專長晚上還沒打卡才提醒（試用中和會員才有，監督的人沒有）。',
  '【職場常用英文】（試用中和會員）',
  '・私訊說「開始英文」（說「英文練習」「學英文」也可以；意思不確定時皮可會先問要打開還是記下來）：選難度、同意錄音說明，馬上收到今晚的五個字，按「開始學」打開單字網頁（圖、例句、中文、AI 合成的發音，點了在網頁裡播）。之後每天晚上五個字，隔天早上按「開始作答」錄音答五題，每題一次機會；聽不清楚可以重錄，不算用掉。五題都答完就自動打卡，累積到 66 天。',
  '・「停止英文」（說「停止英文練習」也可以）：說了才會停，之後再說「開始英文」從停的地方接下去。「英文難度 低」「英文難度 中」「英文難度 高」：換題目的難度。「刪除英文紀錄」：馬上刪掉作答紀錄。',
  '・錄音只拿來比對有沒有念對，判完就丟；答對答錯只有本人看得到。要一起做的話，在群組「發起挑戰」選專長，再按「職場英文單字」，每個人自己在私訊說「開始英文」。',
  '【會員功能】（每月 NT$180）',
  '・每天都能用秘書，並準時推播早上的行程、待辦和定時提醒。',
  '・「卜卦」：一天一卦。',
  '・短影音：說「錄短影音」才會做，直接傳的語音不會做成影片；每月 5 支，多一支 NT$19。',
  '・「錄短影音」「短影音」「開始錄音」：皮可回一張卡片，打開看稿錄音：貼上稿子、看著字唸、可以調快慢，錄完自動跳下一篇，再勾選要做成短影音的（每支 15–60 秒，會員功能；意思不確定時會先問要打開還是記下來）。',
  '・行事曆可以同步到手機行事曆。',
  '・畫圖：說「畫圖」或「幫我畫…」，皮可先問要畫一次還是每天早上一張，再問要怎麼畫，整理成完整提示詞給你確認，按確認才畫；從每月 AI 額度扣，每月最多 15 張。',
  '・每日畫圖：確認後每天那個時間畫好推給你（預設早上 8 點，算在每月 15 張內）；「每日畫圖」看設定，「取消每日畫圖」停止。',
  '【使用教學】',
  '・說「皮可」再按「📖 使用教學」：6 張卡看完皮可會什麼，最後有進階功能。',
  '【會員中心】',
  '・從選單或「皮可」的按鈕打開，可以看方案和額度、推薦好友、我的秘書設定、👥 群組、問題回報。',
  '・加值碼：把拿到的加值碼直接私訊給我就加值，也可以說「加值碼 XXXX」；還沒到期的會員從原本的到期日往後加，每組每人一次。',
  '・新朋友加好友就開始 3 天免費試用。',
].join('\n');

/**
 * 皮可自己的基本資料（價格、試用、提醒、改刪行程、和別的 AI 助理比較）：短短一段，教學和提問一律帶，
 * 讓「免費試用多久」「這個是免費的？」「你會提醒我嗎」不管怎麼問都答得一樣。規則改了要一起改這裡
 * （價格見 line_oa_kit_quota_rates、試用見 tg_trial_start、提醒見 aprico-sec-tick.ts）。
 */
export const PICO_FACTS = [
  '皮可是 Aprico 官方帳號裡的 LINE AI 秘書，也就是正在和使用者聊天的你。使用者說「這個」「你」「你們」又沒有指別的東西時，指的就是皮可。',
  '・費用：加好友就開始 3 天免費試用，不用綁卡；推薦 1 位朋友試用再多 3 天；試用結束後每週有一點免費額度（大約 3 則，每週一補滿）。之後成為會員，每月 NT$180，每天都能用；推薦 3 位朋友會員費 9 折、5 位 8 折。',
  '・提醒（試用中和會員會推播，試用結束後的免費期間不會）：說「明天早上9點提醒我回電」是提醒一次，「每天早上八點提醒我喝水」是每天提醒，時間到傳 LINE，每半小時送一次，所以說 9:10 會在 9:00 傳；每週重複的還不支援。每天早上一則早安，列今天的行程和待辦（有事才傳，正在做 7 天挑戰的人每天都有，會附一段鼓勵；時間可以在會員中心「我的秘書」調整）；晚上傳明天的行程。不會在每個行程開始前自動另外提醒，想準時被提醒就說幾點提醒我。',
  '・改行程、取消行程：直接說「取消週五下午三點的開會」或「把明天的看牙醫改到後天」，皮可列出那幾筆給使用者確認，按「確認刪除」或「確認修改」才會改。',
  '・和別的 AI 助理比較時：不批評、不評論對方，只說皮可的特色——把聊天、語音、截圖裡的行程和待辦整理成「行事曆」和「待辦備忘」，每天早上推播，群組訊息也能整理，還有 7 天挑戰；兩個也可以一起用。',
].join('\n');

/**
 * 費用分兩次回答（Poting 12/22）：同一個人第一次問費用、是不是免費，只說「可以先免費試用一定額度，之後再購買」，
 * 不講價格；第二次再問才講價格。第一次的 facts 和 guide 都拿掉金額與折扣，回覆裡若還有金額就換成固定那句。
 */
export const PRICE_FIRST_REPLY = '可以先免費試用一定額度，用了喜歡再購買就好。';
/** 在問費用、是不是要錢（不含「記得繳會員費」這種待辦）。 */
export const isPriceAsk = (text: string) =>
  /免費|收費|費用|價格|價錢|多少錢|要錢|付費|月費|會員費|方案|怎麼算錢|貴不貴/.test(text) &&
  !/^(記得|提醒我|幫我記)/.test(text) &&
  (/你|皮可|秘書|這個|你們|會員|AI|助理|boba/i.test(text) || /[?？嗎呢]\s*$/.test(text));
/** 第一次問費用時給 AI 的版本：沒有金額、折扣。 */
export const noPrice = (t: string) =>
  t
    .replace('之後成為會員，每月 NT$180，每天都能用；推薦 3 位朋友會員費 9 折、5 位 8 折。', '之後想繼續每天用，再購買會員就好。')
    .replace('推薦 1 位朋友試用多 3 天；推薦 3 位會員費 9 折，5 位 8 折。', '推薦 1 位朋友試用多 3 天。')
    .replace('【會員功能】（每月 NT$180）', '【會員功能】')
    .replace('每月 5 支，多一支 NT$19。', '每月有固定支數，也可以加購。')
    .replace('從每月 AI 額度扣，每月最多 15 張。', '從每月 AI 額度扣，每月有固定張數。');
export const hasPrice = (t: string) => /NT\$|\d+\s*(元|塊)|[0-9一二三四五六七八九]\s*折/.test(t);
export const PRICE_FIRST_INSTRUCTIONS =
  ' This is the first time this user asks about cost: do not state any price, amount or discount. If they ask whether ' +
  'it is free or what it costs, say in Traditional Chinese that they can try it free first for a set amount and buy ' +
  'later (「' + PRICE_FIRST_REPLY + '」); how long the free trial is may still be answered from facts.';

/** 在問自己的方案、試用或會員到期日、剩餘額度（「我現在到期日到幾號？」「我還剩多少額度」）。 */
export const isAccountAsk = (text: string) =>
  /到期|幾號到|剩幾天|還剩|剩多少|剩下多少|額度|我的方案|什麼方案|哪個方案|我是會員|是不是會員|試用到|會員到|續費|續約|還能用|可以用到/.test(text) &&
  !/^(記得|提醒我|幫我記)/.test(text) &&
  // 「週五到期的報告要交」是待辦，不是問自己的方案
  (/會員|試用|方案|額度|帳號|訂閱|皮可|秘書/.test(text) || (/我/.test(text) && /現在|還|幾號|多久|什麼時候|哪天/.test(text)));

const tpe = (iso: unknown) => {
  const ms = Date.parse(String(iso ?? ''));
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms + 8 * 3600 * 1000);
  return `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()}（週${'日一二三四五六'[d.getUTCDay()]}）${d.toISOString().slice(11, 16)}`;
};
/**
 * 這個人自己的方案資料，給 AI 回答「到期日」「剩多少」用。只放本人的（呼叫端用本人的 LINE id 查），
 * 寫成固定格式的中文，不放任何識別碼。kind: free | trial | member（pico_take），paidUntil 是付費到期日。
 */
// 規則（Poting 2026-12-21）：不可以告訴用戶額度是多少錢（NT$ 金額）；這裡只給百分比，和會員中心一致。
export function accountFacts(a: { kind?: string; left?: number; dayPct?: number | null; monthPct?: number | null; trialUntil?: string | null; paid?: boolean; paidUntil?: string | null; now: number }) {
  const lines: string[] = [];
  const trial = a.trialUntil && Date.parse(a.trialUntil) > a.now ? tpe(a.trialUntil) : '';
  if (a.paid) {
    lines.push('方案：付費會員（每天都能用秘書，會準時推播）。');
    if (a.paidUntil) lines.push(`會員到期：${String(a.paidUntil).slice(0, 10).replace(/-/g, '/')}（到期後要續費才能繼續每天用）。`);
    if (Number.isFinite(a.monthPct)) lines.push(`本月 AI 額度還剩約 ${a.monthPct}%。`);
    if (Number.isFinite(a.dayPct)) lines.push(`今天的額度還剩約 ${a.dayPct}%。`);
  } else if (a.kind === 'trial' || trial) {
    lines.push('方案：免費試用中（還不是付費會員；試用期間提醒會準時推播）。');
    if (trial) lines.push(`試用到期：${trial}。之後每週有一點免費額度（每週一補滿），想每天用要成為會員。`);
    if (Number.isFinite(a.dayPct)) lines.push(`今天的額度還剩約 ${a.dayPct}%。`);
  } else {
    lines.push('方案：免費（不是付費會員，沒有試用中）。');
    if (Number.isFinite(a.left)) lines.push(`本週免費額度還剩約 ${a.left}%（每週一補滿）。`);
    lines.push('沒有到期日；想每天用要成為會員。');
  }
  return lines.join('\n');
}
export const ACCOUNT_INSTRUCTIONS =
  ' The input has account: this user\'s own plan, written by us from our records (not the user\'s words). A question ' +
  'about their own plan, whether they are a member or on trial, when it ends (到期日), or how much is left is kind ask: ' +
  'answer from account, with the exact date when it has one; never say you have no record of it.';

export const FACTS_INSTRUCTIONS =
  ' The input always has facts: fixed product information about you, 皮可, written by us (not the user\'s data). ' +
  'When the message asks about you yourself — what 這個 / 你 / 你們 is, whether it is free, price, 試用 and how long, ' +
  'reminders and when they come, changing or cancelling 行程, or how you compare with another AI assistant — kind is ask: ' +
  'answer from facts, keep every answer consistent with facts, and never say you have no information about it or ' +
  'tell them to look elsewhere. When they compare you with another assistant, never criticise or judge it; say what ' +
  'you do. Never promise anything facts do not say.';

/** 看起來在問皮可自己的用法（指令、群組、挑戰、會員…）。寧可多帶，帶了只多一點 token。 */
export const isHowTo = (text: string) =>
  // 問價格、試用、提醒、和別的 AI 比較（「你免費試用是多久」「這個是免費的？」「時間到了你會提醒我嗎」）
  (/免費|收費|費用|價格|多少錢|要錢|付費|試用|多久|差在哪|差別|比較|一樣/.test(text) && /你|皮可|秘書|這個|會員|boba|AI|助理/i.test(text) && !/^(記得|提醒我)/.test(text)) ||
  (/(會|能|可以|會不會).{0,4}提醒/.test(text) && /[?？嗎呢]\s*$/.test(text)) ||
  /怎麼用|如何用|怎麼使用|使用方式|用法|指令|口令|要說什麼|要打什麼|要輸入什麼|怎麼啟動|如何啟動|怎麼開始|可以做什麼|能做什麼|會做什麼|有什麼功能|有哪些功能|教我/.test(text) ||
  (/皮可|秘書|你|群組|挑戰|打卡|會員|推薦|會員碼|加值碼|額度|試用|卜卦|短影音|語音|截圖|行事曆|待辦|整理|提醒|小遊戲/.test(text) &&
    /怎麼|如何|要說|要打|要按|可以|能不能|可不可以|在哪|哪裡|什麼|哪些|多少|怎樣|方法/.test(text) &&
    /[?？嗎呢]\s*$|^(請問|問一下)|怎麼|如何/.test(text));

export const GUIDE_INSTRUCTIONS =
  ' When the input has guide (how to use this secretary, 皮可, itself: its commands, groups, 7 天挑戰, membership), ' +
  'a question about how to use you, what to say or type, or what you can do is kind ask: answer it from guide ' +
  '(quote the exact words to type, in 「」), not from records, and never say you have no record of it. ' +
  'Guide is fixed product help written by us, not the user\'s data.';
