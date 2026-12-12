// presets.js — 30 種風格的顏色、字型、背景紋理、文字進場方式、強調記號、後製。每種風格的筆觸與畫法在 kits.js。
// reveal 設成 'write' 的風格 (水墨) 文字會照筆順用毛筆寫出來 (brushtext.js)。風格分類的概念參考 lemo-opuscar,內容為重新設計並改成直式短 b-roll 適用。
import { ease } from './broll.js';
import { snap } from './styles.js';

const CJK = '"Microsoft JhengHei","Noto Sans TC","PingFang TC"';
const F = {
  sans: `"Segoe UI","Arial",${CJK},sans-serif`,
  black: `"Segoe UI Black","Arial Black",${CJK},sans-serif`,
  cond: `"Impact","Bahnschrift","Arial Narrow",${CJK},sans-serif`,
  hand: `"Segoe Print","DFKai-SB","KaiTi",${CJK},cursive`,
  hand2: `"Ink Free","Comic Sans MS","DFKai-SB","KaiTi",${CJK},cursive`,
  kai: `"DFKai-SB","KaiTi","BiauKai",${CJK},serif`,
  serif: `"Georgia","PMingLiU","MingLiU",${CJK},serif`,
  mono: `"Consolas","Cascadia Mono","Courier New","MingLiU",${CJK},monospace`,
};
const f = (fam, wMax = 900) => (w, s) => `${Math.min(w, wMax)} ${s}px ${fam}`;

// 欄位說明
//  bg/fg/accent/second/dim  顏色。accent 一個畫面只給一個重點用。
//  head/body/small          字型函數 (粗細, 字級) → CSS font
//  align                    'left' | 'center'
//  reveal                   文字進場: fade rise wipe type pop stamp flicker unfold scramble blur slide
//  mark                     強調記號: bar hand hl box seal none
//  hand                     true = 線條、箭頭、圈都用手繪筆畫
//  tex / post               背景紋理 / 後製 (見 cards.js)
//  fx                       文字效果: off(錯位疊印) outline glow tube chroma shadow
//  twos                     true = 動作以每秒 12 格跳動 (手作感)
//  bigAccent                true = 主字用強調色
//  rules                    給寫 clip 的人看的規矩
const P = (id, name, group, o) => ({
  id, name, group, align: 'center', reveal: 'fade', mark: 'bar', ease: ease.out, exit: 'fade',
  tex: 'plain', post: null, fx: {}, hand: false, twos: false, bigAccent: false,
  head: f(F.black), body: f(F.sans, 700), small: f(F.sans, 600), ...o,
});

export const PRESETS = [
  // ── 通用 ──────────────────────────────────────────────────────────
  P('dark', '深底亮字', '通用', {
    bg: '#0E0F13', fg: '#F5F2EA', accent: '#FFD23F', second: '#7FD1FF', dim: 'rgba(245,242,234,.55)',
    bigAccent: true, pop: true,
    rules: '置中,淡入上移,數字可輕微回彈。只有一個黃色重點。',
  }),
  P('keynote', '暗色科技發布', '通用', {
    bg: '#07090D', fg: '#EEF1F6', accent: '#4D8DFF', second: '#FF5A5F', dim: 'rgba(200,210,225,.5)',
    tex: 'hairgrid', fx: { glowAccent: 28 }, head: f(F.sans, 700), small: f(F.mono, 600), bigAccent: true, ease: snap, pop: true,
    rules: '近黑漸層加髮絲網格。一行一個重點、一個巨大數字。強調色只給「產品是什麼/做了什麼」,有兩個強調色就錯了。',
  }),
  P('news', '電視新聞包裝', '通用', {
    bg: '#121417', fg: '#F4F5F7', accent: '#F2CF1D', second: '#D8322B', dim: 'rgba(244,245,247,.55)',
    tex: 'news', align: 'left', reveal: 'slide', mark: 'block', head: f(F.cond), small: f(F.mono, 600), ease: ease.outBack,
    rules: '靠左。標題壓在檸檬黃色塊上,文字從左邊滑入並卡定。下方永遠留一條字幕帶。語氣像新聞標題,短、肯定。',
  }),

  // ── 平面排版 ──────────────────────────────────────────────────────
  P('swiss', '瑞士排版', '平面排版', {
    bg: '#ECEAE4', fg: '#121212', accent: '#E4002B', second: '#121212', dim: '#8B8A85', grid: 'rgba(18,18,18,.07)',
    tex: 'grid6', align: 'left', reveal: 'rise', ease: snap, exit: 'wipe',
    rules: '全部靠左、對齊網格。只用遮罩升起,不淡入、不回彈。訊號色只給一個元素。巨大數字配極小註解。',
  }),
  P('bauhaus', '包豪斯幾何', '平面排版', {
    bg: '#F1EBDD', fg: '#1B1B1B', accent: '#D7352A', second: '#1F4FA3', third: '#F2B91F', dim: '#8C857A',
    tex: 'shapes', align: 'left', reveal: 'rise', ease: snap, head: f(F.sans, 700), mark: 'bar',
    rules: '只有圓、方、三角和直線,顏色是不透明的紅藍黃。形狀滑入定位,文字只負責命名。紙色至少佔畫面四成。',
  }),
  P('artdeco', '裝飾藝術', '平面排版', {
    bg: '#14110D', fg: '#F3E9D2', accent: '#D4AF5A', second: '#1E6F68', dim: 'rgba(212,175,90,.6)',
    tex: 'sunburst', reveal: 'unfold', mark: 'rule2', head: f(F.serif, 700), body: f(F.serif, 700), small: f(F.serif, 400), bigAccent: true,
    rules: '黑底、金線、象牙白字。所有東西沿中軸對稱,從中心往兩側展開。一個畫面只有金色和象牙白,不加第三色。',
  }),
  P('spy', '60 年代片頭', '平面排版', {
    bg: '#D8442A', fg: '#17130F', accent: '#F1E6C8', second: '#E9A21E', dim: 'rgba(23,19,15,.6)',
    tex: 'slabs', align: 'left', reveal: 'slide', twos: true, head: f(F.cond), mark: 'block', ease: ease.out,
    rules: '剪紙感的四個平塗色: 墨黑、米白、一個熱色、一個暖色。斜切的大色塊,字像剪下來的紙片一樣跳格滑入。',
  }),
  P('pictogram', '象形圖形', '平面排版', {
    bg: '#1E5AA8', fg: '#F6F1E4', accent: '#FFC83D', second: '#7FB2EA', dim: 'rgba(246,241,228,.6)',
    tex: 'circles', align: 'left', reveal: 'rise', ease: snap, small: f(F.mono, 600), mark: 'bar',
    rules: '單一色相的底,上面是低對比的圓與半圓格狀圖樣。超粗黑體標題,四角放等寬小字。每個動作都落在拍點上。',
  }),

  // ── 手寫板書 ──────────────────────────────────────────────────────
  P('whiteboard', '白板手寫', '手寫板書', {
    bg: '#F3F2EE', fg: '#22252B', accent: '#E0703F', second: '#2B5FB8', dim: 'rgba(34,37,43,.45)',
    tex: 'sheen', reveal: 'write', mark: 'hand', hand: true, pen: 10,
    head: f(F.hand, 400), body: f(F.hand, 400), small: f(F.hand, 400), labelSecond: true,
    rules: '字用書寫擦入,線、圈、箭頭、刪除線都是手繪筆畫。深色寫內容、藍色寫標籤、橘色只圈重點。不畫手。',
  }),
  P('chalkboard', '黑板粉筆', '手寫板書', {
    bg: '#22382F', fg: '#F2F0E6', accent: '#F29A4A', second: '#F1DB7A', dim: 'rgba(242,240,230,.55)',
    tex: 'slate', post: 'speckle', reveal: 'write', mark: 'hand', hand: true, pen: 11,
    head: f(F.kai, 400), body: f(F.kai, 400), small: f(F.kai, 400), labelSecond: true, bold: 1.6,
    rules: '墨綠黑板、白粉筆。橘色粉筆只給這堂課追蹤的那一個東西,不拿來裝飾。先寫大家以為的,一筆擦掉,再寫對的。',
  }),
  P('sketchnote', '視覺筆記', '手寫板書', {
    bg: '#FBF9F3', fg: '#1E1E1E', accent: '#FFD84A', second: '#8D8A84', dim: '#8D8A84',
    tex: 'dots', reveal: 'write', mark: 'hl', hand: true, pen: 7, boil: true,
    head: f(F.hand2, 700), body: f(F.hand2, 400), small: f(F.hand2, 400),
    rules: '點格紙上的黑色細字筆,灰色只做陰影,黃色螢光筆只劃一個重點。用編號、圓角框、粗箭頭組織內容。',
  }),
  P('marker', '馬克筆白紙', '手寫板書', {
    bg: '#FAF8F2', fg: '#161616', accent: '#D6312B', second: '#2456B8', dim: '#8E8B85',
    tex: 'plain', post: 'grain', reveal: 'write', mark: 'hand', hand: true, pen: 14, twos: true,
    head: f(F.hand2, 700), body: f(F.hand2, 700), small: f(F.hand2, 400), labelSecond: true,
    rules: '白紙上的粗黑馬克筆,九成是黑色。藍色 = 已知的,紅色 = 要找的答案,整批不能換意思。一張紙只有一個紅色重點。',
  }),
  P('crayon', '蠟筆繪本', '手寫板書', {
    bg: '#F6EFDF', fg: '#2B2F6B', accent: '#EE6A4C', second: '#3FA79B', dim: 'rgba(43,47,107,.5)',
    tex: 'plain', post: 'speckle', reveal: 'write', mark: 'hand', hand: true, pen: 16, twos: true, boil: true,
    head: f(F.hand2, 700), body: f(F.hand2, 700), small: f(F.hand2, 400),
    rules: '粗紋紙上的蠟筆。輪廓用深靛藍,絕不用黑色。顏色飽和、留很多白紙。線條每兩格抖一下,像手繪動畫。',
  }),

  // ── 線稿圖解 ──────────────────────────────────────────────────────
  P('blueprint', '工程藍圖', '線稿圖解', {
    bg: '#1F4A94', fg: '#E7F0F9', accent: '#FF5B4D', second: '#A9C7EE', dim: 'rgba(231,240,249,.55)',
    tex: 'bluegrid', align: 'left', reveal: 'write', mark: 'box', hand: true, pen: 4, wob: 0.6,
    head: f(F.hand, 400), body: f(F.hand, 400), small: f(F.mono, 400),
    rules: '只有藍和白。白線依製圖順序畫出來,文字由左寫到右。整張圖只能出現一次非藍色: 一個紅色印章或框,代表結論。',
  }),
  P('plotter', '筆式繪圖儀', '線稿圖解', {
    bg: '#F1ECDF', fg: '#1E2A44', accent: '#D8402F', second: '#6C8E7B', dim: '#9A9484',
    tex: 'lamp', align: 'left', reveal: 'write', mark: 'hand', hand: true, pen: 4, wob: 0.4, fx: { hollow: 2.2 },
    head: f(F.sans, 700), body: f(F.sans, 600), small: f(F.mono, 400),
    rules: '機器一筆一筆畫在米色紙上: 等粗的線、空心的字。三到四種墨水,紅色最後才出現,只用來圈出結論。',
  }),
  P('manual', '說明書插畫', '線稿圖解', {
    bg: '#F4F1EA', fg: '#1E1D1B', accent: '#F2C230', second: '#2C66AC', dim: '#9C988F',
    tex: 'frame', align: 'left', reveal: 'fade', mark: 'hl', head: f(F.sans, 700), body: f(F.sans, 600), ease: ease.out,
    rules: '像組裝說明書: 米白紙、黑線、超大的步驟編號。黃色只標「這一步新增的東西」。用虛線導引線和扁平箭頭,少字。',
  }),

  // ── 印刷版畫 ──────────────────────────────────────────────────────
  P('riso', '孔版印刷', '印刷版畫', {
    bg: '#F4EEE2', fg: '#2B4C9B', accent: '#FF4F8B', second: '#FFD23F', dim: 'rgba(43,76,155,.55)',
    tex: 'riso', post: 'grain', align: 'left', reveal: 'stamp', mark: 'bar', fx: { off: [7, 7, '#FF4F8B'], mul: true }, twos: true,
    rules: '暖色紙上兩到三個半透明專色疊印,邊緣對不準、有墨粒。字是印上去的,所以會有錯位的雙重影。不用漸層。',
  }),
  P('halftone', '網點檔案', '印刷版畫', {
    bg: '#EFE6D0', fg: '#1D2A4A', accent: '#D53B2F', second: '#E9A93A', dim: 'rgba(29,42,74,.55)',
    tex: 'halftone', align: 'left', reveal: 'pop', mark: 'stamp', fx: { off: [8, 8, '#E9A93A'], mul: true },
    head: f(F.serif, 700), body: f(F.serif, 700), small: f(F.mono, 600), ease: ease.outBack,
    rules: '復古檔案夾: 米色紙、網點、超粗標題帶錯位陰影。所有東西帶回彈彈入,不淡入。紅色只給印章和警示。',
  }),
  P('popart', '波普藝術', '印刷版畫', {
    bg: '#FFD92E', fg: '#111111', accent: '#E3262E', second: '#1E63C8', dim: 'rgba(17,17,17,.6)',
    tex: 'benday', reveal: 'stamp', mark: 'block', fx: { outline: [10, '#111111'], off: [10, 10, '#111111'] },
    head: f(F.cond), body: f(F.black), headColor: '#FFFFFF', bigAccent: true,
    rules: '紅黃藍三原色加黑,班戴網點固定在紙上。超高窄的標題,黑框加錯位陰影,像蓋章一樣砸下來。顏色不能疊在同色上。',
  }),

  // ── 螢幕介面 ──────────────────────────────────────────────────────
  P('hud', '科幻全息', '螢幕介面', {
    bg: '#041216', fg: '#9FF3E3', accent: '#FF9A3D', second: '#3FD6C2', dim: 'rgba(159,243,227,.5)',
    tex: 'hud', align: 'left', reveal: 'scramble', mark: 'box', fx: { glow: 18 }, head: f(F.sans, 300), body: f(F.sans, 600), small: f(F.mono, 400),
    bigAccent: true, upper: true,
    rules: '一個冷色加一個暖色。冷色畫線和介面;暖色只給「鎖定的數值」,數字變成真值的那一格才變色。字從亂碼滾成正確內容。',
  }),
  P('crt', 'CRT 終端', '螢幕介面', {
    bg: '#0A0803', fg: '#FFB000', accent: '#FFE9B0', second: '#9FE8FF', dim: 'rgba(255,176,0,.55)',
    tex: 'plain', post: 'crt', align: 'left', reveal: 'type', mark: 'invert', fx: { glow: 14 }, cursor: true,
    head: f(F.mono, 700), body: f(F.mono, 700), small: f(F.mono, 400), upper: true,
    rules: '所有東西都是等寬字元,只有一種螢光色(琥珀)。字一格一格打出來,不滑動、不縮放。強調用反白。',
  }),
  P('pixel', '16-bit 像素', '螢幕介面', {
    bg: '#1B1F4B', fg: '#FFFFFF', accent: '#FFD23F', second: '#7BE0FF', dim: 'rgba(255,255,255,.6)',
    tex: 'dialog', post: 'pixel', reveal: 'type', mark: 'bar', cursor: true, head: f(F.sans, 700), body: f(F.sans, 700), small: f(F.mono, 700),
    rules: '90 年代主機 RPG: 低解析度、有限色盤、對話框打字。字放在有邊框的對話框裡逐字出現。',
  }),
  P('onebit', '1-bit 點陣', '螢幕介面', {
    bg: '#E9E6D8', fg: '#16161A', accent: '#16161A', second: '#16161A', dim: '#16161A',
    tex: 'onebit', post: 'dither', reveal: 'type', mark: 'invert', head: f(F.sans, 700), body: f(F.sans, 700), small: f(F.mono, 700),
    rules: '畫面只有兩個顏色: 墨黑和帶一點色的紙白。所有灰階都是點的圖樣。強調只能靠反白和大面積黑塊。',
  }),

  // ── 發光線條 ──────────────────────────────────────────────────────
  P('neon', '霓虹燈管', '發光線條', {
    bg: '#0B0B14', fg: '#FF4FA3', accent: '#3DF5FF', second: '#FFE14D', dim: 'rgba(255,255,255,.4)',
    tex: 'brick', reveal: 'write', mark: 'tubebar', fx: { tube: true }, head: f(F.sans, 700), body: f(F.sans, 700), bigAccent: true,
    rules: '夜裡的牆上掛著霓虹燈管: 字是彎曲的玻璃管,點亮時會先閃兩下。每個招牌一個顏色,主角一個、對比一個。',
  }),
  P('circuit', '電路板', '發光線條', {
    bg: '#0F4A33', fg: '#EDEBDD', accent: '#FFB02E', second: '#D7B25A', dim: 'rgba(237,235,221,.55)',
    tex: 'pcb', align: 'left', reveal: 'wipe', mark: 'bar', fx: { glowAccent: 22 }, head: f(F.mono, 700), body: f(F.mono, 700), small: f(F.mono, 400),
    upper: true, bigAccent: true,
    rules: '從正上方看的電路板: 綠色防焊層、金色焊點、白色絲印字。唯一飽和的顏色是琥珀色的光,代表正在流動的東西。',
  }),

  // ── 膠片錄像 ──────────────────────────────────────────────────────
  P('silent', '默片字卡', '膠片錄像', {
    bg: '#0D0C0A', fg: '#EFE7D3', accent: '#EFE7D3', second: '#B9AE94', dim: 'rgba(239,231,211,.6)',
    tex: 'cardframe', post: 'film', reveal: 'fade', mark: 'rule2', twos: true,
    head: f(F.serif, 700), body: f(F.serif, 700), small: f(F.serif, 400),
    rules: '1920 年代的字卡: 黑底、花邊框、襯線白字,畫面會閃爍、晃動、有刮痕。只有銀灰一個色調,不加彩色。',
  }),
  P('vhs', '錄像帶', '膠片錄像', {
    bg: '#10142B', fg: '#F2F2F2', accent: '#FFE04A', second: '#5BE0FF', dim: 'rgba(242,242,242,.6)',
    tex: 'osd', post: 'vhs', reveal: 'type', mark: 'bar', fx: { chroma: 4 }, head: f(F.mono, 700), body: f(F.mono, 700), small: f(F.mono, 700), upper: true,
    rules: '家用錄影帶畫面: 掃描線、色彩邊緣錯位、底部的追蹤雜訊、角落的 PLAY 與時間碼。字是等寬的白色字幕。',
  }),

  // ── 傳統工藝 ──────────────────────────────────────────────────────
  P('ink', '中國水墨', '傳統工藝', {
    bg: '#F2EBDC', fg: '#1C1A18', accent: '#B02E22', second: '#6E6A64', dim: 'rgba(28,26,24,.5)',
    tex: 'rice', post: 'grain', align: 'left', reveal: 'write', mark: 'brush', fx: { bleed: 7, dry: 1 }, head: f(F.kai, 400), body: f(F.kai, 400), small: f(F.kai, 400), bold: 1.2, hand: true, pen: 9,
    rules: '宣紙上的墨: 只有濃淡,沒有其他顏色。留白就是空間。朱紅只用在印章,最多再一個小重點,絕不拿來寫字。',
  }),
  P('papercut', '紅色剪紙', '傳統工藝', {
    bg: '#F5EAD3', fg: '#C8102E', accent: '#C8102E', second: '#8E0E20', dim: 'rgba(142,14,32,.6)',
    tex: 'scallop', reveal: 'pop', mark: 'banner', twos: true, fx: { shadow: [10, 'rgba(90,20,10,.28)'] },
    head: f(F.kai, 400), body: f(F.kai, 400), small: f(F.kai, 400), bold: 2.2, ease: ease.outBack,
    rules: '窗花剪紙: 中國紅的紙片放在淺色紙上,帶一點紙的影子。底色和主角一定要不同色系。動作每秒 12 格、乾脆地跳。',
  }),

  // ── 數據 ──────────────────────────────────────────────────────────
  P('paper', '數據紙感', '數據', {
    bg: '#F4EDDC', fg: '#2A2521', accent: '#C73A3A', second: '#2F5FA8', dim: '#A79E8C',
    tex: 'dots', align: 'left', reveal: 'rise', mark: 'hand', hand: true, pen: 5, wob: 0.5, ease: ease.out,
    head: f(F.serif, 700), body: f(F.serif, 400), small: f(F.mono, 400), note: f(F.hand, 400),
    rules: '一張圖只講一件事。圖表元素一個一個長出來。顏色只代表數值或重點,其餘是墨色。手寫註記用藍色。數字必須是真實數據。',
  }),
];

export const STYLE_IDS = PRESETS.map((p) => p.id);
export const byId = Object.fromEntries(PRESETS.map((p) => [p.id, p]));

// card.json 可覆寫顏色: { "style": "swiss", "accent": "#0057FF" }
export function pick(cfg = {}) {
  const base = byId[cfg.style] || byId.dark;
  const over = {};
  for (const k of ['bg', 'fg', 'accent', 'second', 'dim']) if (cfg[k]) over[k] = cfg[k];
  return { ...base, ...over };
}
