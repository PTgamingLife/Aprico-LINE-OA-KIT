-- 清單挑幾筆：收進庫存卡、改刪行程卡送出時記下那一張的順序，回「只收 1、3」「保留 2、5」用，30 分鐘內有效。
alter table pico.pico_users
  add column if not exists pico_pick jsonb check (pico_pick is null or jsonb_typeof(pico_pick) = 'object'),
  add column if not exists pico_pick_until timestamptz;
comment on column pico.pico_users.pico_pick is '最後一張收進庫存／改刪行程卡的項目順序（挑編號用）';
comment on column pico.pico_users.pico_pick_until is 'pico_pick 的有效期限（30 分鐘）';
