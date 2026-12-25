-- 連接其他 AI 的「生活、私人」開關（2026-12-25）。
-- 皮可存記憶時沒有標層級，全部是 L1，所以沒勾「生活、私人」的 app 也讀得到家庭、心情這些。
-- 改成讀取時用類別判斷（pico.pico_memory_layer），不改已存的記憶。只影響有帶 p_layers 的呼叫（外部 AI）；
-- 皮可自己讀大腦不帶範圍，不受影響。
-- 直接改現在的 pico_recall 定義，其他內容一個字都不動；已經改過就跳過。
do $$
declare d text; n text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'pico' and p.proname = 'pico_recall';
  if d is null or position('pico_memory_layer' in d) > 0 then return; end if;
  n := replace(d, 'm.layer = any (p_layers)', 'pico.pico_memory_layer(m.category, m.layer) = any (p_layers)');
  if (length(n) - length(replace(n, 'pico_memory_layer', ''))) / length('pico_memory_layer') <> 1 then
    raise exception 'pico_recall 的內容和預期不同，沒有改';
  end if;
  execute n;
end $$;
