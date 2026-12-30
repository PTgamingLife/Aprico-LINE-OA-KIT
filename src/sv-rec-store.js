// 看稿錄音 (sv_rec_)：還沒傳上去的錄音先存在手機（IndexedDB），頁面被關掉、斷線或中斷都還找得回來。
// 一篇稿子一筆：{ id, type, parts:[Blob], sec, done, at }。done=false 是錄到一半留下的。
// 手機不給存（無痕模式）就只放在記憶體，錄音照常。
const DB = 'sv-rec', STORE = 'sv_rec_takes';
const memory = new Map();
let opening = null;
function open() {
  opening ??= new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  return opening;
}
async function run(mode, fn) {
  const db = await open();
  return await new Promise((ok, no) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => ok(req.result);
    tx.onerror = tx.onabort = () => no(tx.error);
  });
}
/** 存一筆；回 false 表示只放在記憶體，關掉頁面就沒了。 */
export async function svKeep(take) {
  memory.set(take.id, take);
  return run('readwrite', (s) => s.put(take)).then(() => true, () => false);
}
export async function svDrop(id) {
  memory.delete(id);
  await run('readwrite', (s) => s.delete(id)).catch(() => {});
}
/** 全部還沒傳上去的；放超過 7 天的順便清掉。 */
export async function svKept(now = Date.now()) {
  const saved = await run('readonly', (s) => s.getAll()).catch(() => []);
  const all = new Map([...saved.map((t) => [t.id, t]), ...memory]);
  for (const t of all.values()) if (now - t.at > 7 * 86400000) (all.delete(t.id), await svDrop(t.id));
  return all;
}
