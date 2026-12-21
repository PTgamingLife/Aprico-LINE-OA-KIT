-- 皮可自由回答＋畫圖（程式代號 route、draw）。
-- 1) pico_ai_usage 加三種用途：route（便宜模型分類每則私訊）、draw（畫一張圖）、draw_prompt（把要畫的內容整理成提示詞）。都照實際費用扣會員／試用的額度
--    （pico_take 只排除 backfill、embed）。
-- 2) 每天定時畫圖的設定（一人一筆），和畫圖對話的暫存（一人一筆，30 分鐘後失效）。擁有者欄位沿用 pico 慣例叫 line_user_id，其餘加 draw_ 前綴。
-- 3) 畫好的圖放私有 bucket line-oa-kit-draw（LINE 用 30 天簽名網址顯示）。
-- 4) 排程 pico-draw-tick：每小時 :02、:32 呼叫 runtime-ai /pico-draw（一次性 tick，同 pico-brain）。

alter table pico.pico_ai_usage drop constraint if exists pico_ai_usage_purpose_check;
alter table pico.pico_ai_usage add constraint pico_ai_usage_purpose_check
  check (purpose in ('chat','question','record','organize','image','backfill','embed','group','group_digest','challenge','challenge_auto','voice','route','draw','draw_prompt'));

create table if not exists pico.pico_draw_plans (
  line_user_id text primary key check (line_user_id ~ '^U[0-9a-f]{32}$'),
  draw_time text not null check (draw_time ~ '^([01][0-9]|2[0-3]):(00|30)$'),
  draw_wish text not null check (char_length(draw_wish) between 1 and 600),
  draw_active boolean not null default true,
  draw_last_day date,
  draw_updated_at timestamptz not null default now()
);
create index if not exists pico_draw_plans_due on pico.pico_draw_plans (draw_time) where draw_active;

comment on table pico.pico_draw_plans is '每日畫圖：每位會員一筆，每天 draw_time 畫一張推給本人';
comment on column pico.pico_draw_plans.line_user_id is '擁有者 LINE 使用者 ID';
comment on column pico.pico_draw_plans.draw_time is '台北時間 HH:00 或 HH:30';
comment on column pico.pico_draw_plans.draw_wish is '本人確認過的提示詞（只當題材）';
comment on column pico.pico_draw_plans.draw_last_day is '最後一次排程處理的日期（台北），一天只畫一次';

alter table pico.pico_draw_plans enable row level security;
alter table pico.pico_draw_plans force row level security;
revoke all on table pico.pico_draw_plans from public, anon, authenticated, pico_app;
grant all on table pico.pico_draw_plans to service_role;
grant select, insert, update, delete on table pico.pico_draw_plans to pico_app;
drop policy if exists pico_draw_plans_own on pico.pico_draw_plans;
create policy pico_draw_plans_own on pico.pico_draw_plans for all to pico_app
  using (line_user_id = pico.pico_me()) with check (line_user_id = pico.pico_me());

create table if not exists pico.pico_draw_drafts (
  line_user_id text primary key check (line_user_id ~ '^U[0-9a-f]{32}$'),
  draw_step text not null check (draw_step in ('mode', 'wish', 'confirm')),
  draw_mode text check (draw_mode in ('once', 'daily')),
  draw_time text not null default '08:00' check (draw_time ~ '^([01][0-9]|2[0-3]):(00|30)$'),
  draw_wish text not null default '' check (char_length(draw_wish) <= 300),
  draw_prompt text not null default '' check (char_length(draw_prompt) <= 600),
  draw_expires_at timestamptz not null
);
comment on table pico.pico_draw_drafts is '畫圖對話暫存：問方式→問內容→整理提示詞→確認；30 分鐘後失效';
comment on column pico.pico_draw_drafts.draw_step is 'mode 等選方式、wish 等內容、confirm 等確認提示詞';

alter table pico.pico_draw_drafts enable row level security;
alter table pico.pico_draw_drafts force row level security;
revoke all on table pico.pico_draw_drafts from public, anon, authenticated, pico_app;
grant all on table pico.pico_draw_drafts to service_role;
grant select, insert, update, delete on table pico.pico_draw_drafts to pico_app;
drop policy if exists pico_draw_drafts_own on pico.pico_draw_drafts;
create policy pico_draw_drafts_own on pico.pico_draw_drafts for all to pico_app
  using (line_user_id = pico.pico_me()) with check (line_user_id = pico.pico_me());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('line-oa-kit-draw', 'line-oa-kit-draw', false, 5242880, array['image/jpeg','image/png'])
  on conflict (id) do nothing;

create or replace function line_oa_kit_internal.invoke_pico_draw()
returns bigint language plpgsql set search_path = '' as $$
declare k text; request bigint;
begin
  k := encode(extensions.gen_random_bytes(32), 'hex');
  insert into pico.pico_ticks (token_hash, expires_at)
    values (encode(extensions.digest(k, 'sha256'), 'hex'), now() + interval '90 seconds');
  select net.http_post(
    url := 'https://pcqdwmxlsvfsaofmzcrx.supabase.co/functions/v1/line-oa-kit-runtime-ai/pico-draw',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sec-tick', k),
    body := '{}'::jsonb, timeout_milliseconds := 150000) into request;
  return request;
end $$;
revoke all on function line_oa_kit_internal.invoke_pico_draw() from public, anon, authenticated, pico_app;
comment on function line_oa_kit_internal.invoke_pico_draw() is '每日畫圖排程：呼叫 runtime-ai /pico-draw（一次性 tick）';
select cron.schedule('pico-draw-tick', '2,32 * * * *', $$select line_oa_kit_internal.invoke_pico_draw();$$);
