// Wording of the build steps for the two accounts a member can have: their own AI secretary,
// and (領航者版) the outward official account that serves their customers.
export const WORDS = {
  secretary: {
    nameTitle: '幫你的秘書設定一個名字',
    nameLabel: '秘書的名字',
    namePlaceholder: '例如：小美的 AI 秘書',
    homeTitle: '準備秘書的家（GitHub）',
    lineTitle: '建立你的 LINE 官方帳號',
    lineNote: '',
    memoryTitle: '建立秘書的記憶（Supabase 資料庫）',
    sbSummary: '已經有 2 個 Supabase 免費專案？',
    installTo: '秘書會裝到：',
    doneTitle: '完成了！啟動你的專屬秘書',
    connectWord: '連接我的OA',
    afterConnect:
      '到你自己的官方帳號，點選單的「打開秘書」：三顆光球就在那裡，第一顆已經幫你開好行事曆秘書。',
  },
  outward: {
    nameTitle: '幫你的對外官方帳號取名字',
    nameLabel: '官方帳號的名字',
    namePlaceholder: '例如：小美甜點工作室',
    homeTitle: '準備對外帳號的家（GitHub）',
    lineTitle: '建立一個新的 LINE 官方帳號',
    lineNote: '這是給顧客加入的帳號，請建立一個新的官方帳號，不要用你的秘書那一個。',
    memoryTitle: '連接資料庫（Supabase）',
    sbSummary: '和你的秘書用同一個資料庫（建議）',
    installTo: '對外帳號會裝到：',
    doneTitle: '完成了！啟動你的對外官方帳號',
    connectWord: '連接我的對外OA',
    afterConnect:
      '連接後，對外官方帳號會自動和你的 AI 秘書連結，不用輸入配對碼。顧客的互動之後會整理到你的秘書那邊。',
  },
};
