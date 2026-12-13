// 部署前檢查：在 Agents Brain design 跑皮可隔離測試（supabase/brain/tests/pico_isolation.sql）。
// 測試永遠以 RAISE 結束（全部回滾）；訊息含 PICO_ISOLATION_OK 才算通過，其他一律失敗。
import { readFileSync } from 'node:fs';

const ref = process.env.BRAIN_PROJECT_REF || 'pcqdwmxlsvfsaofmzcrx';
const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!token) { console.error('Missing SUPABASE_ACCESS_TOKEN'); process.exit(1); }
const query = readFileSync(new URL('../supabase/brain/tests/pico_isolation.sql', import.meta.url), 'utf8');
const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ query }),
});
const text = await res.text();
const ok = text.match(/PICO_ISOLATION_OK \d+ checks/);
console.log(ok ? ok[0] : `Isolation test FAILED (HTTP ${res.status}): ${text.slice(0, 600)}`);
process.exit(ok ? 0 : 1);
