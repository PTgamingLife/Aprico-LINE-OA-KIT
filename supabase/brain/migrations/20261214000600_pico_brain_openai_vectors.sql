-- 向量改用 OpenAI text-embedding-3-small（1536 維），取代 gte-small（384 維）：
-- 2026-12-13 實測 gte-small 在 Edge Function 內推論超過 CPU 上限，且官方標示內建推論可能停用。
-- 向量由 Aprico 伺服器計算，會員自帶 Supabase 時也一樣（會員端不需要 OpenAI key）。
-- 切換時三張表的 embedding 都還是空的；之後若再換模型，所有向量都要重算。
drop index if exists pico.pico_memories_vec;
drop index if exists pico.pico_events_vec;
drop index if exists pico.pico_messages_vec;
alter table pico.pico_events alter column embedding type extensions.vector(1536) using null;
alter table pico.pico_messages alter column embedding type extensions.vector(1536) using null;
alter table pico.pico_memories alter column embedding type extensions.vector(1536) using null;
create index if not exists pico_memories_vec on pico.pico_memories using hnsw (embedding extensions.vector_cosine_ops);
create index if not exists pico_events_vec on pico.pico_events using hnsw (embedding extensions.vector_cosine_ops);
create index if not exists pico_messages_vec on pico.pico_messages using hnsw (embedding extensions.vector_cosine_ops);
comment on column pico.pico_events.embedding is 'OpenAI text-embedding-3-small 1536 維向量（標題＋地點＋備註）';
comment on column pico.pico_messages.embedding is 'OpenAI text-embedding-3-small 1536 維向量';
comment on column pico.pico_memories.embedding is 'OpenAI text-embedding-3-small 1536 維向量（主題＋重點）';

-- 向量呼叫也記用量（purpose = embed）。
alter table pico.pico_ai_usage drop constraint if exists pico_ai_usage_purpose_check;
alter table pico.pico_ai_usage add constraint pico_ai_usage_purpose_check
  check (purpose in ('chat','question','record','organize','image','backfill','embed'));
comment on column pico.pico_ai_usage.purpose is '用途：chat 皮可聊天／question 提問／record 導覽中記錄／organize 整理／image 圖片／backfill 補抽／embed 向量';

-- pico_recall 的 p_embedding 參數型別（PostgreSQL 函式參數不檢查維度）改寫說明即可。
comment on function pico.pico_recall(text, text, text[], extensions.vector, integer, real) is
  '皮可大腦讀取：關聯網＋pgroonga 全文＋OpenAI 1536 維向量，RRF 合併；p_embedding 可為 null（只走前兩路）';
