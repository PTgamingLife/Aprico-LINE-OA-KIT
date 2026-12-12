# 場景 (scene)

場景是比圖像大、會動的畫面。一個場景 = 一個 `.js` 檔,只描述「畫哪些線、填哪些面、各自什麼時候出現、怎麼動」;
用哪支筆、什麼顏色由圖卡的風格決定,所以同一個場景可以直接換風格。

- clip 專屬的場景: 放在 clip 資料夾的 `scene.js`,`card.json` 寫 `"scene": true`
- 場景庫 (這個資料夾): `card.json` 寫 `"scene": "檔名不含 .js"`

## 合約

```js
import { L, circ, cv, rr, move } from '/lib/icons.js';   // 場景庫裡的檔案用 '../icons.js'

export const size = [100, 70];   // 格子的寬、高 (座標就在這個範圍內)。直的場景可用 [100, 120]
export const dur = 1.8;          // 整個場景花幾秒畫完

export function draw(s) {
  // s.p  0→1 場景畫到哪      s.t  目前秒數 (用來做持續的動作: 捲動、擺動、呼吸)
  s.fill([[x, y], ...], { at: [0.3, 0.6], color: 'accent', alpha: 0.8 });   // 色塊: 在 p 0.3→0.6 之間淡入
  s.stroke([[x, y], ...], { at: [0, 0.4], accent: true, w: 1 });           // 線: 在 p 0→0.4 之間用風格的筆畫出來
}
```

- 顏色只用角色名: `fg` 主色 · `accent` 強調 · `second` 第二色 · `dim` 淡 · `bg` 背景。不要寫死色碼,否則換風格會壞。
- 筆畫工具: `L(點, 點, ...)` 折線 · `circ(cx, cy, r)` 圓 · `cv([點...])` 平滑曲線 · `rr(x, y, w, h, r)` 圓角矩形 · `move(pts, dx, dy)` 平移。
- 先 `fill` 再 `stroke`,線才會壓在色塊上。強調色只給畫面的主角 (一到兩筆)。
- 必須是純函數: 動作只能由 `s.t` 算出來,不用 `Date.now()`、`Math.random()`。
- 一個場景 6–14 筆為宜。筆畫太多在粉筆、蠟筆、水墨這類風格會糊成一團。
- 畫完一定用 `--still` 在「畫到一半」和「畫完」各看一張,再換一個筆觸很粗的風格 (crayon 或 ink) 看一次。

範例: `phone-scroll.js` (手機裡的影片往上捲,手指在旁邊撥)。
