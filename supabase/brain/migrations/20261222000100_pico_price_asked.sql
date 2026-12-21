-- 費用分兩次回答：第一次問費用只說可以先免費試用，第二次才講價格；記下第一次問的時間。
alter table pico.pico_users add column if not exists price_asked_at timestamptz;
comment on column pico.pico_users.price_asked_at is '第一次問皮可費用的時間（之後再問才回答價格）';
