-- 短語音聽寫：Whisper 的費用記成 purpose voice，會員／試用者扣每月額度（pico_take 只排除 backfill、embed）。
alter table pico.pico_ai_usage drop constraint if exists pico_ai_usage_purpose_check;
alter table pico.pico_ai_usage add constraint pico_ai_usage_purpose_check
  check (purpose in ('chat','question','record','organize','image','backfill','embed','group','group_digest','challenge','challenge_auto','voice'));
