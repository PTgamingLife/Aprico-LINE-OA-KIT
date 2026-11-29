// Wording of the build steps for the two accounts a member can have: their own AI secretary,
// and (領航者版) the outward official account that serves their customers.
export const WORDS = {
  secretary: {
    nameTitle: '幫你的秘書設定一個名字',
    nameLabel: '秘書的名字',
    namePlaceholder: '例如：小美的 AI 秘書',
    homeTitle: '準備秘書的家（GitHub）',
    homeNote: '',
    lineTitle: '建立你的 LINE 官方帳號',
    lineNote: '',
    memoryTitle: '建立秘書的記憶（Supabase 資料庫）',
    installTo: '秘書會裝到：',
    doneTitle: '完成了！啟動你的專屬秘書',
    connectWord: '連接我的OA',
    afterConnect:
      '到你自己的官方帳號，點選單的「打開秘書」：三顆光球就在那裡，第一顆已經幫你開好行事曆秘書。',
  },
  outward: {
    nameTitle: '幫你的事業官方帳號取名字',
    nameLabel: '官方帳號的名字',
    namePlaceholder: '例如：小美甜點工作室',
    homeTitle: '準備領航者的家（GitHub）',
    homeNote:
      '為什麼要再開一個新的 repo？你的 AI 秘書和事業官方帳號是兩個不同的 LINE 官方帳號，各有自己的程式、選單和更新。分開放，事業帳號改版或出問題時不會影響到你的秘書，之後也能各自更新。請從範本再建立一個新的 repo，不要用秘書那一個。',
    lineTitle: '建立一個新的 LINE 官方帳號',
    lineNote: '這是給顧客加入的帳號，請建立一個新的官方帳號，不要用你的秘書那一個。',
    memoryTitle: '連接資料庫（Supabase）',
    installTo: '事業帳號會裝到：',
    doneTitle: '完成了！啟動你的事業官方帳號',
    connectWord: '連接我的事業OA',
    afterConnect:
      '連接後，事業官方帳號會自動和你的 AI 秘書連結，不用輸入配對碼。顧客的互動之後會整理到你的秘書那邊。',
  },
};
