-- 皮可大腦：每張表、每個欄位的中文說明（pico_guide() 會讀這些說明）。
comment on table pico.pico_rules is '皮可大腦整理規則全文與版本（全體共用，唯讀；最新版本＝最大 version）';
comment on column pico.pico_rules.version is '規則版本號（寫入時要帶，版本不符要重讀）';
comment on column pico.pico_rules.body is '規則全文';
comment on column pico.pico_rules.created_at is '發布時間';

comment on table pico.pico_entities is '實體：使用者生活中出現的人物、地點、專案、主題、情緒、時間（含別名）；由皮可 AI 回覆時順便抽出';
comment on column pico.pico_entities.id is '流水號';
comment on column pico.pico_entities.line_user_id is '擁有者 LINE ID';
comment on column pico.pico_entities.kind is '類型：person 人物／place 地點／project 專案／topic 主題／emotion 情緒／time 時間';
comment on column pico.pico_entities.name is '正式名稱（同一使用者同類型不重複，不分大小寫）';
comment on column pico.pico_entities.aliases is '同義詞／別名（例：小張、張經理），比對時與名稱同等';
comment on column pico.pico_entities.mentions is '被提到的次數';
comment on column pico.pico_entities.first_seen is '第一次出現時間';
comment on column pico.pico_entities.last_seen is '最近一次出現時間';

comment on table pico.pico_relations is '關聯網：實體↔實體、實體↔行程／記憶／訊息；次數越多、越近越重要';
comment on column pico.pico_relations.id is '流水號';
comment on column pico.pico_relations.line_user_id is '擁有者 LINE ID';
comment on column pico.pico_relations.src_entity is '起點實體（pico_entities.id）';
comment on column pico.pico_relations.dst_kind is '終點類型：entity 實體／event 行程(pico_events)／memory 記憶(pico_memories)／message 訊息(pico_messages)';
comment on column pico.pico_relations.dst_id is '終點 id（對應 dst_kind 的表）';
comment on column pico.pico_relations.label is '關係描述（例：同事、在、參與；空白＝一起出現）';
comment on column pico.pico_relations.count is '一起出現的次數';
comment on column pico.pico_relations.first_seen is '第一次出現時間';
comment on column pico.pico_relations.last_seen is '最近一次出現時間';
comment on column pico.pico_relations.weight is '權重（每次出現 +1；超過 30 天沒出現每天乘 0.97）';

comment on table pico.pico_profile is '使用者畫像（每晚由排程整理，唯讀）';
comment on column pico.pico_profile.line_user_id is '擁有者 LINE ID';
comment on column pico.pico_profile.people is '常見人物（近 90 天，最多 8 位）：[{name, n}]';
comment on column pico.pico_profile.hours is '行程習慣時段：{"早上":n,"下午":n,"晚上":n,"整天":n}';
comment on column pico.pico_profile.topics is '反覆主題／專案（近 90 天，最多 8 個）：[{name, n}]';
comment on column pico.pico_profile.recent is '近期關注（近 14 天最常出現的實體，最多 8 個）：[{name, kind, n}]';
comment on column pico.pico_profile.updated_at is '最近整理時間';

comment on table pico.pico_ai_usage is '皮可每次 AI 呼叫的 token 用量與費用（系統表，用來評估「每則都查大腦」的成本）';
comment on column pico.pico_ai_usage.id is '流水號';
comment on column pico.pico_ai_usage.line_user_id is '哪位使用者（系統批次為空）';
comment on column pico.pico_ai_usage.at is '呼叫時間';
comment on column pico.pico_ai_usage.purpose is '用途：chat 皮可聊天／question 提問／record 導覽中記錄／organize 整理／image 圖片／backfill 補抽';
comment on column pico.pico_ai_usage.model is '模型名稱';
comment on column pico.pico_ai_usage.input_tokens is '輸入 token';
comment on column pico.pico_ai_usage.output_tokens is '輸出 token';
comment on column pico.pico_ai_usage.usd is '估計費用（美元）';
comment on column pico.pico_ai_usage.recalled is '這次帶給 AI 的大腦候選筆數';
comment on column pico.pico_ai_usage.sources is 'AI 回覆實際引用的來源（例：e12 行程、m3 記憶、s5 訊息）';

comment on column pico.pico_events.brain_at is '已抽出實體與關係的時間（空＝待補抽）';
comment on column pico.pico_events.embedding is 'gte-small 384 維向量（標題＋地點＋備註）';
comment on column pico.pico_messages.brain_at is '已抽出實體與關係的時間（空＝待補抽）';
comment on column pico.pico_messages.embedding is 'gte-small 384 維向量';
comment on column pico.pico_memories.brain_at is '已抽出實體與關係的時間（空＝待補抽）';
comment on column pico.pico_memories.embedding is 'gte-small 384 維向量（主題＋重點）';
