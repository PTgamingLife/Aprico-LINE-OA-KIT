-- 7 天挑戰的 AI 草稿費用也記進 pico.pico_ai_usage（purpose challenge），會員／試用者扣每月 AI 額度。
-- pico_take 只排除 backfill、embed，所以 challenge 自動算進當日與當月花費。
alter table pico.pico_ai_usage drop constraint if exists pico_ai_usage_purpose_check;
alter table pico.pico_ai_usage add constraint pico_ai_usage_purpose_check
  check (purpose in ('chat','question','record','organize','image','backfill','embed','group','group_digest','challenge'));
