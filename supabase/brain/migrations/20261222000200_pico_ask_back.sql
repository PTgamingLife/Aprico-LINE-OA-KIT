-- 皮可反問「要改哪些行程」後，下一句短回答（「所有的」）要接上前一句：記下前一句，10 分鐘內有效。
alter table pico.pico_users
  add column if not exists pico_ask text check (pico_ask is null or char_length(pico_ask) <= 200),
  add column if not exists pico_ask_until timestamptz;
comment on column pico.pico_users.pico_ask is '皮可反問前使用者說的那句話（下一句短回答接上用）';
comment on column pico.pico_users.pico_ask_until is 'pico_ask 的有效期限（10 分鐘）';
