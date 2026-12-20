-- 行程防重複（evd）：聊天或拍照時因為「已經有了」而沒存的行程，24 小時內說「還是要新增」就另外存一筆。
alter table pico.pico_users
  add column if not exists evd_skip jsonb check (evd_skip is null or (jsonb_typeof(evd_skip) = 'array' and jsonb_array_length(evd_skip) <= 20)),
  add column if not exists evd_skip_until timestamptz;
comment on column pico.pico_users.evd_skip is '最近一次因重複而沒存的行程（最多 20 筆），給「還是要新增」用';
comment on column pico.pico_users.evd_skip_until is 'evd_skip 的有效期限（24 小時）';
