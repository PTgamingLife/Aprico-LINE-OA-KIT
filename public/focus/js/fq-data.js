// LadyS 專注試煉 — 常數與對照表

// 五位主角(沿用十神美術);fq_unlock = 全隊等級加總達到多少才加入,開局只有第一位
export const FQ_HEROES = [
  { fq_key: "shi_shen", fq_name: "匠心", fq_color: "#D2553F", fq_unlock: 0 },
  { fq_key: "zheng_cai", fq_name: "積累", fq_color: "#C9A21E", fq_unlock: 5 },
  { fq_key: "zheng_guan", fq_name: "自律", fq_color: "#8E918B", fq_unlock: 15 },
  { fq_key: "zheng_yin", fq_name: "學識", fq_color: "#2F4A6B", fq_unlock: 35 },
  { fq_key: "bi_jian", fq_name: "同好", fq_color: "#4E7A68", fq_unlock: 60 },
];
export const FQ_HERO_BY_KEY = Object.fromEntries(FQ_HEROES.map((h) => [h.fq_key, h]));

// 心魔:十種分心型態;每天的主題心魔依「第幾個專注日」輪替
export const FQ_DEMONS = [
  { fq_trait: "對立", fq_distract: "內在拉扯、猶豫不決", fq_boss: "撒密爾" },
  { fq_trait: "愚鈍", fq_distract: "昏沉、疲勞", fq_boss: "加基爾" },
  { fq_trait: "拒絕", fq_distract: "逃避、拖延", fq_boss: "撒他利爾" },
  { fq_trait: "無感", fq_distract: "提不起勁、無意義感", fq_boss: "加姆奇可斯" },
  { fq_trait: "殘酷", fq_distract: "逼太緊、過勞", fq_boss: "高拉布" },
  { fq_trait: "醜陋", fq_distract: "自我批評、怕做不好", fq_boss: "塔吉利昂" },
  { fq_trait: "色慾", fq_distract: "即時快感、短影音", fq_boss: "阿拉布扎拉克" },
  { fq_trait: "貪婪", fq_distract: "想同時做太多", fq_boss: "薩麥爾" },
  { fq_trait: "不安", fq_distract: "焦慮、反覆檢查", fq_boss: "迦瑪列" },
  { fq_trait: "物慾", fq_distract: "購物、滑手機", fq_boss: "莉莉絲" },
];

// 試煉:每場 20 分鐘、每天最多 3 場;中斷 +5 分鐘,同一天最多 +15
export const FQ_RUN_MIN = 20;
export const FQ_RUNS_PER_DAY = 3;
export const FQ_PENALTY_MIN = 5;
export const FQ_PENALTY_CAP_MIN = 15;

// 經驗:每擊倒一隻心魔、每位已加入的主角各得 FQ_KILL_XP;頭目 FQ_BOSS_XP(一場約 20 經驗)
export const FQ_KILL_XP = 0.03;
export const FQ_BOSS_XP = 6;

// 主角形象:每 10 級換一階;升級所需經驗
export const FQ_TIERS = ["初心", "執器", "披光", "化形", "法相"];
export const fqTierOf = (lvl) => Math.min(FQ_TIERS.length - 1, Math.floor((lvl - 1) / 10));
export const fqXpNeed = (lvl) => Math.ceil(10 * Math.pow(1.12, lvl - 1));
export const fqHeroPower = (lvl) => 10 + 6 * (lvl - 1);
