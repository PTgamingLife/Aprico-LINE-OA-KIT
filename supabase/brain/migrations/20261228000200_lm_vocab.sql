-- 皮可職場英文（程式代號 lm_vocab_，2026-12-28）：每晚五張單字卡，隔天早上五題錄音作答。
-- 規則：
--   * 只看指令：說「開始英文」才開始、「停止英文」才停；沒作答、滿 7 天、學完都不會自動停。
--   * 每晚五個字（最多一個是三天前答錯的）；上一組還沒答完就再給同一組，不往前趕。
--   * 每題一次機會；聽不清楚不算用掉，同一題第 3 次還是聽不清楚就跳過，不算錯。
--   * 五題都答完就自動打卡：挑戰是 lm_mode = 'english'、lm_setup 有 lm_vocab 的那一條，7 天一輪，自己接下一輪。
--   * 不存錄音檔，只留聽寫文字、對錯和日期；停止滿 30 天自動刪，也可以馬上刪。不進皮可大腦、不給外部 AI。
-- 單字內容在程式裡（lm-vocab-words.ts），這裡只存單字本身。只給 service_role；RLS 開著、沒有 policy。

create table if not exists public.lm_vocab_users (
  lm_user_id text primary key check (lm_user_id ~ '^U[0-9a-f]{32}$'),
  lm_on boolean not null default false,
  lm_level text not null default 'low' check (lm_level in ('low', 'mid', 'high')),
  lm_level_at timestamptz not null default now(),
  lm_consent_ver int,
  lm_consent_at timestamptz,
  lm_pos int not null default 0 check (lm_pos >= 0),
  lm_chain uuid,
  lm_ask_set bigint,
  lm_ask_slot int,
  lm_ask_at timestamptz,
  lm_ask_tries int not null default 0,
  lm_busy_at timestamptz,
  lm_started_at timestamptz not null default now(),
  lm_stopped_at timestamptz,
  updated_at timestamptz not null default now()
);
comment on table public.lm_vocab_users is '皮可職場英文：誰在學、難度、錄音同意、學到第幾個字、正在問哪一題';

create table if not exists public.lm_vocab_sets (
  id bigint generated always as identity primary key,
  lm_user_id text not null references public.lm_vocab_users (lm_user_id) on delete cascade,
  lm_words text[] not null check (cardinality(lm_words) between 1 and 5),
  lm_review text,
  lm_quiz boolean not null,
  lm_given_on date not null,
  lm_done_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists lm_vocab_sets_user_idx on public.lm_vocab_sets (lm_user_id, id desc);
comment on table public.lm_vocab_sets is '皮可職場英文：每晚給的五個字；lm_quiz 是有沒有同意錄音、隔天要不要考';

create table if not exists public.lm_vocab_answers (
  id bigint generated always as identity primary key,
  lm_set_id bigint not null references public.lm_vocab_sets (id) on delete cascade,
  lm_user_id text not null references public.lm_vocab_users (lm_user_id) on delete cascade,
  lm_slot int not null check (lm_slot between 1 and 5),
  lm_word text not null,
  lm_level text not null check (lm_level in ('low', 'mid', 'high')),
  lm_result text not null check (lm_result in ('right', 'wrong', 'skip', 'void')),
  lm_heard text not null default '' check (char_length(lm_heard) <= 200),
  lm_day date not null,
  lm_due date,
  lm_back_set bigint,
  created_at timestamptz not null default now(),
  unique (lm_set_id, lm_slot)
);
create index if not exists lm_vocab_answers_user_idx on public.lm_vocab_answers (lm_user_id, lm_day desc);
comment on table public.lm_vocab_answers is '皮可職場英文：每題的聽寫文字和對錯（不存錄音）；只有本人看得到，不給隊友、群組、皮可大腦或外部 AI';

alter table public.lm_vocab_users enable row level security;
alter table public.lm_vocab_sets enable row level security;
alter table public.lm_vocab_answers enable row level security;
revoke all on public.lm_vocab_users, public.lm_vocab_sets, public.lm_vocab_answers from public, anon, authenticated;
grant all on public.lm_vocab_users, public.lm_vocab_sets, public.lm_vocab_answers to service_role;

-- 錄音判讀的費用另外記一種用途（照樣算進每月用量）。
alter table pico.pico_ai_usage drop constraint if exists pico_ai_usage_purpose_check;
alter table pico.pico_ai_usage add constraint pico_ai_usage_purpose_check
  check (purpose in ('chat','question','record','organize','image','backfill','embed','group','group_digest','challenge','challenge_auto','voice','route','draw','draw_prompt','vocab'));

-- ---------- 讀 ----------
-- 這些人現在的狀態；沒開始過的人也會回一筆（on = false），member 是會員或試用中。
create or replace function public.lm_vocab_state(p_users text[], p_now timestamptz default now())
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'user', w.id, 'member', public.lm_hb_member(w.id, p_now), 'on', coalesce(u.lm_on, false), 'level', coalesce(u.lm_level, 'low'),
    'consent', u.lm_consent_at is not null, 'pos', coalesce(u.lm_pos, 0), 'today', public.lm_tw_date(p_now),
    'set', (select jsonb_build_object('id', s.id, 'words', s.lm_words, 'review', s.lm_review, 'quiz', s.lm_quiz, 'given', s.lm_given_on, 'done', s.lm_done_at is not null,
                     'answered', (select count(*) from public.lm_vocab_answers a where a.lm_set_id = s.id))
              from public.lm_vocab_sets s where s.lm_user_id = w.id order by s.id desc limit 1),
    -- 該複習的字：答錯滿三天、還沒再給過；同一個字只留最早的那次。
    'due', (select coalesce(jsonb_agg(d.lm_word order by d.due, d.lm_word), '[]') from (
              select a.lm_word, min(a.lm_due) due from public.lm_vocab_answers a
               where a.lm_user_id = w.id and a.lm_due <= public.lm_tw_date(p_now) and a.lm_back_set is null group by a.lm_word) d),
    -- 上次換難度（或回答過）之後，最近兩組的答對題數。
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('right', x.r, 'n', x.n) order by x.id desc), '[]') from (
                 select s.id, count(*) filter (where a.lm_result = 'right') r, count(*) n
                   from public.lm_vocab_sets s join public.lm_vocab_answers a on a.lm_set_id = s.id
                  where s.lm_user_id = w.id and s.lm_done_at > u.lm_level_at group by s.id order by s.id desc limit 2) x),
    'ch', (select jsonb_build_object('id', c.id, 'status', c.status, 'start', c.start_date, 'end', c.end_date, 'round', c.lm_round,
                    'total', public.lm_hb_total(c.lm_chain, w.id))
             from public.lm_challenges c where c.lm_chain = u.lm_chain order by c.lm_round desc limit 1)
  )), '[]'::jsonb)
  from unnest(p_users) w(id) left join public.lm_vocab_users u on u.lm_user_id = w.id
$function$;

-- 這幾天答得怎麼樣（第 7 天的復盤）：不計分和跳過的不算題數。
create or replace function public.lm_vocab_stats(p_user text, p_from date, p_to date)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  select jsonb_build_object(
    'n', count(*) filter (where lm_result in ('right', 'wrong')), 'right', count(*) filter (where lm_result = 'right'),
    'missed', (select coalesce(jsonb_agg(jsonb_build_object('w', m.lm_word, 'c', m.c) order by m.c desc, m.lm_word), '[]') from (
                 select b.lm_word, count(*) c from public.lm_vocab_answers b
                  where b.lm_user_id = p_user and b.lm_day between p_from and p_to and b.lm_result = 'wrong'
                  group by b.lm_word order by count(*) desc, b.lm_word limit 3) m))
  from public.lm_vocab_answers where lm_user_id = p_user and lm_day between p_from and p_to
$function$;

-- ---------- 開始、停止 ----------
-- 接上挑戰：沒有進行中的就開新的一輪（明天開始）；最後一天的晚上直接排下一輪；停過的從停的那天接著算。
create or replace function public.lm_vocab_round(p_user text, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare u record; c record; v_next date := public.lm_tw_date(p_now) + 1; v_shift int; v_id uuid := gen_random_uuid(); v_no int := 1;
begin
  select * into u from public.lm_vocab_users where lm_user_id = p_user for update;
  if not found or not u.lm_on or u.lm_consent_at is null then return jsonb_build_object('error', 'off'); end if;
  if not public.lm_hb_member(p_user, p_now) then return jsonb_build_object('error', 'need_member'); end if;
  select * into c from public.lm_challenges where lm_chain = u.lm_chain order by lm_round desc limit 1 for update;
  if found then
    if c.status = 'active' and c.lm_paused_on is not null then
      v_shift := greatest(0, v_next - c.lm_paused_on);
      update public.lm_challenges set start_date = start_date + v_shift, lm_paused_days = lm_paused_days + v_shift, lm_paused_on = null, updated_at = p_now where id = c.id;
      return jsonb_build_object('ok', true, 'id', c.id, 'round', c.lm_round);
    end if;
    if c.status = 'pending' or (c.status = 'active' and v_next <= c.end_date) then return jsonb_build_object('ok', true, 'id', c.id, 'round', c.lm_round); end if;
    -- 還沒開始就停掉的那一輪拿回來用。
    if c.status = 'cancelled' then
      update public.lm_challenges set status = 'pending', start_date = v_next, updated_at = p_now where id = c.id;
      return jsonb_build_object('ok', true, 'id', c.id, 'round', c.lm_round);
    end if;
    v_no := c.lm_round + 1;
  end if;
  insert into public.lm_challenges (id, owner_id, category, goal, process, metric_name, metric_unit, daily_target, direction, start_date, status,
     invite_expires_at, lm_rules, lm_mode, lm_setup, lm_chain, lm_round)
  values (v_id, p_user, 'skills', '每天五個職場英文', E'晚上看五張單字卡\n隔天早上錄音答五題', '答完題數', '題', 5, 'up', v_next, 'pending',
     p_now, 2, 'english', '{"lm_vocab":true}'::jsonb, coalesce(u.lm_chain, v_id), v_no);
  insert into public.lm_challenge_members (challenge_id, member_id, role, status, invited_at, accepted_at)
  values (v_id, p_user, 'owner', 'accepted', p_now, p_now);
  if u.lm_chain is null then update public.lm_vocab_users set lm_chain = v_id where lm_user_id = p_user; end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'round', v_no);
end $function$;

create or replace function public.lm_vocab_open(p_user text, p_level text, p_consent int, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare u record;
begin
  if p_user is null or p_user !~ '^U[0-9a-f]{32}$' or coalesce(p_level, '') not in ('low', 'mid', 'high') then return jsonb_build_object('error', 'bad_input'); end if;
  if not public.lm_hb_member(p_user, p_now) then return jsonb_build_object('error', 'need_member'); end if;
  insert into public.lm_vocab_users (lm_user_id, lm_level, lm_level_at, lm_started_at) values (p_user, p_level, p_now, p_now) on conflict (lm_user_id) do nothing;
  update public.lm_vocab_users set lm_on = true, lm_stopped_at = null, updated_at = p_now, lm_level = p_level,
      lm_level_at = case when lm_level <> p_level or not lm_on then p_now else lm_level_at end,
      lm_started_at = case when lm_on then lm_started_at else p_now end,
      lm_consent_ver = coalesce(p_consent, lm_consent_ver), lm_consent_at = case when p_consent is not null then p_now else lm_consent_at end
   where lm_user_id = p_user returning * into u;
  -- 後來才同意錄音：手上這一組從明天早上開始考。
  if p_consent is not null then
    update public.lm_vocab_sets set lm_quiz = true where lm_done_at is null and not lm_quiz
       and id = (select max(s.id) from public.lm_vocab_sets s where s.lm_user_id = p_user);
  end if;
  return jsonb_build_object('ok', true, 'consent', u.lm_consent_at is not null);
end $function$;

create or replace function public.lm_vocab_stop(p_user text, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare u record; c record; v_today date := public.lm_tw_date(p_now); v_from date;
begin
  select * into u from public.lm_vocab_users where lm_user_id = p_user for update;
  if not found or not u.lm_on then return jsonb_build_object('error', 'off'); end if;
  update public.lm_vocab_users set lm_on = false, lm_stopped_at = p_now, lm_ask_set = null, lm_ask_slot = null, lm_ask_at = null, lm_busy_at = null, updated_at = p_now
   where lm_user_id = p_user;
  -- 挑戰停在今天（今天打過卡就停在明天）；已經是最後一天就直接結算，不另外通知。
  for c in select * from public.lm_challenges where lm_chain = u.lm_chain and status in ('pending', 'active') order by lm_round loop
    if c.status = 'pending' then
      update public.lm_challenges set status = 'cancelled', updated_at = p_now where id = c.id;
    elsif c.lm_paused_on is null then
      v_from := v_today + case when exists (select 1 from public.lm_challenge_checkins k where k.challenge_id = c.id and k.day_no = v_today - c.start_date + 1) then 1 else 0 end;
      if v_from > c.end_date then perform public.lm_ch_settle(c.id, p_now);
      else update public.lm_challenges set lm_paused_on = v_from, updated_at = p_now where id = c.id; end if;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'pos', u.lm_pos, 'open', coalesce((select s.lm_quiz and s.lm_done_at is null from public.lm_vocab_sets s where s.lm_user_id = p_user order by s.id desc limit 1), false));
end $function$;

-- p_level 是空的：回答「不用調」，只記下問過了。
create or replace function public.lm_vocab_level(p_user text, p_level text default null, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare u record;
begin
  if p_level is not null and p_level not in ('low', 'mid', 'high') then return jsonb_build_object('error', 'bad_input'); end if;
  update public.lm_vocab_users set lm_level = coalesce(p_level, lm_level), lm_level_at = p_now, updated_at = p_now where lm_user_id = p_user and lm_on returning * into u;
  if not found then return jsonb_build_object('error', 'off'); end if;
  return jsonb_build_object('ok', true, 'level', u.lm_level);
end $function$;

-- ---------- 每晚給字 ----------
-- 上一組要考而且還沒答完：再給同一組。其他情況開新的一組；p_new 是裡面有幾個新字。一天最多給一次。
create or replace function public.lm_vocab_give(p_user text, p_words text[], p_review text, p_new int, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare u record; s record; v_today date := public.lm_tw_date(p_now); v_id bigint;
begin
  select * into u from public.lm_vocab_users where lm_user_id = p_user for update;
  if not found or not u.lm_on then return jsonb_build_object('error', 'off'); end if;
  select * into s from public.lm_vocab_sets where lm_user_id = p_user order by id desc limit 1;
  if found then
    if s.lm_given_on >= v_today then return jsonb_build_object('error', 'today', 'id', s.id, 'words', s.lm_words); end if;
    if s.lm_quiz and s.lm_done_at is null then
      update public.lm_vocab_sets set lm_given_on = v_today where id = s.id;
      update public.lm_vocab_users set lm_ask_set = null, lm_ask_slot = null, lm_ask_at = null, lm_busy_at = null, updated_at = p_now where lm_user_id = p_user;
      return jsonb_build_object('ok', true, 'again', true, 'id', s.id, 'words', s.lm_words, 'review', s.lm_review);
    end if;
  end if;
  if coalesce(cardinality(p_words), 0) not between 1 and 5 or p_new not between 0 and 5 then return jsonb_build_object('error', 'bad_input'); end if;
  insert into public.lm_vocab_sets (lm_user_id, lm_words, lm_review, lm_quiz, lm_given_on, created_at)
  values (p_user, p_words, p_review, u.lm_consent_at is not null, v_today, p_now) returning id into v_id;
  -- 這個字之前每一次答錯都算排過了。
  if p_review is not null then
    update public.lm_vocab_answers set lm_back_set = v_id where lm_user_id = p_user and lm_word = p_review and lm_due is not null and lm_back_set is null;
  end if;
  update public.lm_vocab_users set lm_pos = lm_pos + p_new, updated_at = p_now where lm_user_id = p_user;
  return jsonb_build_object('ok', true, 'again', false, 'id', v_id, 'words', p_words, 'review', p_review);
end $function$;

-- ---------- 早上作答 ----------
-- 出下一題（還沒答的第一題）。給字的隔天才能答，到當晚再給字之前都能補。
create or replace function public.lm_vocab_ask(p_user text, p_set bigint, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare u record; s record; v_slot int;
begin
  select * into u from public.lm_vocab_users where lm_user_id = p_user for update;
  if not found or not u.lm_on then return jsonb_build_object('error', 'off'); end if;
  select * into s from public.lm_vocab_sets where lm_user_id = p_user order by id desc limit 1;
  if not found or s.id <> p_set or not s.lm_quiz then return jsonb_build_object('error', 'closed'); end if;
  if s.lm_done_at is not null then return jsonb_build_object('error', 'done'); end if;
  if s.lm_given_on >= public.lm_tw_date(p_now) then return jsonb_build_object('error', 'early'); end if;
  select min(i) into v_slot from generate_series(1, cardinality(s.lm_words)) i
   where not exists (select 1 from public.lm_vocab_answers a where a.lm_set_id = s.id and a.lm_slot = i);
  update public.lm_vocab_users set lm_ask_tries = case when lm_ask_set = s.id and lm_ask_slot = v_slot then lm_ask_tries else 0 end,
      lm_ask_set = s.id, lm_ask_slot = v_slot, lm_ask_at = p_now, lm_busy_at = null, updated_at = p_now where lm_user_id = p_user;
  return jsonb_build_object('ok', true, 'set', s.id, 'slot', v_slot, 'n', cardinality(s.lm_words), 'word', s.lm_words[v_slot], 'level', u.lm_level);
end $function$;

-- 收到錄音：15 分鐘內問過題目才算作答，回正在問的那題；同時傳兩段只收第一段。不是作答回 null。
create or replace function public.lm_vocab_claim(p_user text, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare u record; s record;
begin
  select * into u from public.lm_vocab_users where lm_user_id = p_user for update;
  if not found or not u.lm_on or u.lm_ask_set is null or u.lm_ask_at < p_now - interval '15 minutes' then return null; end if;
  if u.lm_busy_at > p_now - interval '1 minute' then return jsonb_build_object('busy', true); end if;
  select * into s from public.lm_vocab_sets where id = u.lm_ask_set;
  update public.lm_vocab_users set lm_busy_at = p_now where lm_user_id = p_user;
  return jsonb_build_object('set', s.id, 'slot', u.lm_ask_slot, 'n', cardinality(s.lm_words), 'word', s.lm_words[u.lm_ask_slot], 'level', u.lm_level, 'tries', u.lm_ask_tries);
end $function$;

-- 記下這一題。p_result：right、wrong、unclear（聽不清楚，第 3 次就跳過）、error（系統出錯，什麼都不算）。
create or replace function public.lm_vocab_answer(p_user text, p_set bigint, p_slot int, p_result text, p_heard text, p_level text, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare u record; s record; v_today date := public.lm_tw_date(p_now); v_res text := p_result; v_left int; v_right int; v_n int;
begin
  select * into u from public.lm_vocab_users where lm_user_id = p_user for update;
  if not found or u.lm_ask_set is distinct from p_set or u.lm_ask_slot is distinct from p_slot then return jsonb_build_object('error', 'gone'); end if;
  if p_result = 'error' then
    update public.lm_vocab_users set lm_busy_at = null, lm_ask_at = p_now where lm_user_id = p_user;
    return jsonb_build_object('ok', true, 'result', 'error');
  end if;
  if p_result not in ('right', 'wrong', 'unclear') then return jsonb_build_object('error', 'bad_input'); end if;
  if p_result = 'unclear' then
    if u.lm_ask_tries < 2 then
      update public.lm_vocab_users set lm_busy_at = null, lm_ask_at = p_now, lm_ask_tries = lm_ask_tries + 1 where lm_user_id = p_user;
      return jsonb_build_object('ok', true, 'result', 'unclear', 'more', 2 - u.lm_ask_tries);
    end if;
    v_res := 'skip';
  end if;
  select * into s from public.lm_vocab_sets where id = p_set for update;
  insert into public.lm_vocab_answers (lm_set_id, lm_user_id, lm_slot, lm_word, lm_level, lm_result, lm_heard, lm_day, lm_due, created_at)
  values (p_set, p_user, p_slot, s.lm_words[p_slot], p_level, v_res, left(coalesce(p_heard, ''), 200), v_today, case when v_res = 'wrong' then v_today + 3 end, p_now)
  on conflict (lm_set_id, lm_slot) do nothing;
  update public.lm_vocab_users set lm_ask_set = null, lm_ask_slot = null, lm_ask_at = null, lm_ask_tries = 0, lm_busy_at = null, updated_at = p_now where lm_user_id = p_user;
  select count(*), count(*) filter (where lm_result = 'right') into v_n, v_right from public.lm_vocab_answers where lm_set_id = p_set;
  v_left := cardinality(s.lm_words) - v_n;
  if v_left = 0 and s.lm_done_at is null then update public.lm_vocab_sets set lm_done_at = p_now where id = p_set; end if;
  return jsonb_build_object('ok', true, 'result', v_res, 'left', v_left, 'right', v_right, 'n', v_n);
end $function$;

-- 「我念對了」：答錯改成不計分，字照樣排三天後複習。只有隔天以前、還沒複習到的那題可以。
create or replace function public.lm_vocab_void(p_user text, p_set bigint, p_slot int, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare a record; v_left int;
begin
  update public.lm_vocab_answers set lm_result = 'void' where lm_user_id = p_user and lm_set_id = p_set and lm_slot = p_slot and lm_result = 'wrong'
     and lm_back_set is null and lm_day >= public.lm_tw_date(p_now) - 1 returning * into a;
  if not found then return jsonb_build_object('error', 'closed'); end if;
  select cardinality(s.lm_words) - (select count(*) from public.lm_vocab_answers x where x.lm_set_id = s.id) into v_left from public.lm_vocab_sets s where s.id = p_set;
  return jsonb_build_object('ok', true, 'word', a.lm_word, 'left', v_left);
end $function$;

-- ---------- 刪除 ----------
-- 刪除英文紀錄：進度、同意、每題的聽寫和對錯全刪，進行中的也停掉；挑戰的打卡和累積天數留著。
create or replace function public.lm_vocab_wipe(p_user text, p_now timestamptz default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare u record; c record; v_n int;
begin
  perform public.lm_vocab_stop(p_user, p_now);
  select * into u from public.lm_vocab_users where lm_user_id = p_user for update;
  if not found then return jsonb_build_object('ok', true, 'answers', 0); end if;
  for c in select * from public.lm_challenges where lm_chain = u.lm_chain and status = 'active' loop perform public.lm_ch_settle(c.id, p_now); end loop;
  select count(*) into v_n from public.lm_vocab_answers where lm_user_id = p_user;
  delete from public.lm_vocab_users where lm_user_id = p_user;
  return jsonb_build_object('ok', true, 'answers', v_n);
end $function$;

-- 每天一次：停止滿 30 天的人，作答紀錄自動刪；學到第幾個字和難度留著，回來時接得上。
create or replace function public.lm_vocab_sweep(p_now timestamptz default now())
 returns int
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_n int;
begin
  delete from public.lm_vocab_sets s using public.lm_vocab_users u
   where u.lm_user_id = s.lm_user_id and not u.lm_on and u.lm_stopped_at < p_now - interval '30 days';
  get diagnostics v_n = row_count;
  return v_n;
end $function$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'lm\_vocab\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
