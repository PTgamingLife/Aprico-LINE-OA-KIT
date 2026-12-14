-- 皮可聊一般照片：記住剛傳的那張照片的文字描述（不存圖片），10 分鐘內的追問帶給 AI。
alter table pico.pico_users
  add column if not exists pico_photo text check (pico_photo is null or char_length(pico_photo) <= 400),
  add column if not exists pico_photo_until timestamptz;
comment on column pico.pico_users.pico_photo is '剛傳的照片的文字描述（AI 寫的，不存圖片），給追問用';
comment on column pico.pico_users.pico_photo_until is '照片描述的有效期限（傳圖後 10 分鐘）';
