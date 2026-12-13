-- 中文說明：pico 每張表與每個欄位（給維運、外部 agent 與自帶 Supabase 的使用者看）。
comment on table pico.pico_users is '皮可即用版使用者（一人一列）';
comment on column pico.pico_users.line_user_id is 'LINE 使用者 ID（U 開頭 33 碼）';
comment on column pico.pico_users.free_used is '免費版已用次數';
comment on column pico.pico_users.ref_code is '推薦碼（4 碼）';
comment on column pico.pico_users.referred_by is '推薦我的人的 LINE ID';
comment on column pico.pico_users.refs is '我推薦成功的人數';
comment on column pico.pico_users.gift_opened_at is '禮物光球打開時間';
comment on column pico.pico_users.trial_until is '試用到期時間';
comment on column pico.pico_users.day is '每日用量計算的日期';
comment on column pico.pico_users.day_used is '當日已用次數';
comment on column pico.pico_users.created_at is '建立時間';
comment on column pico.pico_users.tour_test is '新手導覽進度（0–15）';
comment on column pico.pico_users.settings is '個人設定（整理時間、提醒等）';
comment on column pico.pico_users.ics_token is '行事曆訂閱網址的密鑰';
comment on column pico.pico_users.pico_until is '皮可方案到期時間';
comment on column pico.pico_users.pico_units is '皮可方案剩餘單位';

comment on table pico.pico_events is '行程、記帳、待辦、提醒、備忘（kind 區分）';
comment on column pico.pico_events.id is '流水號';
comment on column pico.pico_events.line_user_id is '擁有者 LINE ID';
comment on column pico.pico_events.day is '日期';
comment on column pico.pico_events."time" is '開始時間 HH:MM（空白＝全天）';
comment on column pico.pico_events.title is '標題';
comment on column pico.pico_events.created_at is '建立時間';
comment on column pico.pico_events.kind is '類型：event 行程／expense 記帳／todo 待辦／remind 提醒／memo 備忘';
comment on column pico.pico_events.amount is '記帳金額（元）';
comment on column pico.pico_events.archived is '已收起';
comment on column pico.pico_events.end_time is '結束時間';
comment on column pico.pico_events.location is '地點';
comment on column pico.pico_events.note is '備註';
comment on column pico.pico_events.source_kind is '來源：self 自己／group 群組／friend 好友／google 日曆';
comment on column pico.pico_events.source_name is '來源名稱';
comment on column pico.pico_events.ext_uid is '外部行事曆項目 ID';
comment on column pico.pico_events.embedding is '語意向量（gte-small 384 維）';

comment on table pico.pico_messages is '使用者傳給皮可、待整理的文字與問題回報';
comment on column pico.pico_messages.id is '流水號';
comment on column pico.pico_messages.line_user_id is '擁有者 LINE ID';
comment on column pico.pico_messages.kind is '類型：chat 待整理訊息／report 問題回報';
comment on column pico.pico_messages.text is '內容（最多 500 字）';
comment on column pico.pico_messages.created_at is '建立時間';
comment on column pico.pico_messages.digested_at is '已整理時間（空白＝尚未整理）';
comment on column pico.pico_messages.embedding is '語意向量（gte-small 384 維）';

comment on table pico.pico_memories is '皮可記得的事（使用者按「記住」才寫入）';
comment on column pico.pico_memories.id is '流水號';
comment on column pico.pico_memories.line_user_id is '擁有者 LINE ID';
comment on column pico.pico_memories.category is '類別（工作、學習、家庭…）';
comment on column pico.pico_memories.topic is '主題';
comment on column pico.pico_memories.fact is '重點（最多 40 字）';
comment on column pico.pico_memories.weight is '重要度（被提到次數）';
comment on column pico.pico_memories.layer is '分層：L0 公開／L1 工作／L2 生活（L3 機密不進記憶）';
comment on column pico.pico_memories.source is '來源：self 本人／secretary 秘書推斷／app 外部 app／external 外部內容';
comment on column pico.pico_memories.embedding is '語意向量（gte-small 384 維）';
comment on column pico.pico_memories.created_at is '建立時間';
comment on column pico.pico_memories.updated_at is '更新時間';

comment on table pico.pico_iching is '今日一卦紀錄';
comment on column pico.pico_iching.line_user_id is '擁有者 LINE ID';
comment on column pico.pico_iching.day is '日期';
comment on column pico.pico_iching.record is '卦象與解讀';
comment on column pico.pico_iching.updated_at is '更新時間';

comment on table pico.pico_gcal is 'Google 日曆訂閱同步設定';
comment on column pico.pico_gcal.line_user_id is '擁有者 LINE ID';
comment on column pico.pico_gcal.url is 'Google 日曆 iCal 網址';
comment on column pico.pico_gcal.synced_at is '上次同步時間';
comment on column pico.pico_gcal.error is '上次同步錯誤';
comment on column pico.pico_gcal.count is '上次同步筆數';
comment on column pico.pico_gcal.created_at is '建立時間';

comment on table pico.pico_vault is '保險箱項目（手機端加密，資料庫只存密文）';
comment on column pico.pico_vault.id is '流水號';
comment on column pico.pico_vault.line_user_id is '擁有者 LINE ID';
comment on column pico.pico_vault.enc is '密文';
comment on column pico.pico_vault.iv is '加密初始向量';
comment on column pico.pico_vault.created_at is '建立時間';
comment on column pico.pico_vault.updated_at is '更新時間';

comment on table pico.pico_vault_keys is '保險箱金鑰包（密碼與救援碼各包一份主金鑰）';
comment on column pico.pico_vault_keys.line_user_id is '擁有者 LINE ID';
comment on column pico.pico_vault_keys.kdf is '金鑰衍生法（pbkdf2-sha256）';
comment on column pico.pico_vault_keys.iterations is '衍生次數';
comment on column pico.pico_vault_keys.salt_pw is '密碼鹽';
comment on column pico.pico_vault_keys.wrap_pw is '用密碼包裝的主金鑰';
comment on column pico.pico_vault_keys.salt_rc is '救援碼鹽';
comment on column pico.pico_vault_keys.wrap_rc is '用救援碼包裝的主金鑰';
comment on column pico.pico_vault_keys.created_at is '建立時間';
comment on column pico.pico_vault_keys.updated_at is '更新時間';

comment on table pico.pico_vault_log is '保險箱操作紀錄（不含內容）';
comment on column pico.pico_vault_log.id is '流水號';
comment on column pico.pico_vault_log.line_user_id is '擁有者 LINE ID';
comment on column pico.pico_vault_log.action is '動作：setup／repass／create／update／delete／unlock_fail';
comment on column pico.pico_vault_log.item_id is '相關項目 ID';
comment on column pico.pico_vault_log.at is '時間';

comment on table pico.pico_inbox is '好友或群組傳來的提議（等收件人接受／婉拒）';
comment on column pico.pico_inbox.id is '流水號';
comment on column pico.pico_inbox.from_user is '寄件人或群組 ID';
comment on column pico.pico_inbox.to_user is '收件人 LINE ID';
comment on column pico.pico_inbox.line_user_id is '收件人（由 to_user 自動產生）';
comment on column pico.pico_inbox.kind is '類型：event／todo／memo';
comment on column pico.pico_inbox.day is '日期';
comment on column pico.pico_inbox."time" is '時間';
comment on column pico.pico_inbox.title is '標題';
comment on column pico.pico_inbox.status is '狀態：pending 待回覆／accepted 接受／declined 婉拒';
comment on column pico.pico_inbox.created_at is '建立時間';
comment on column pico.pico_inbox.decided_at is '回覆時間';
comment on column pico.pico_inbox.told_at is '已通知寄件人時間';
comment on column pico.pico_inbox.end_time is '結束時間';
comment on column pico.pico_inbox.location is '地點';

comment on table pico.pico_links is '好友連結（雙方各一列）';
comment on column pico.pico_links.id is '流水號';
comment on column pico.pico_links.owner is '這一列的擁有者';
comment on column pico.pico_links.line_user_id is '擁有者（由 owner 自動產生）';
comment on column pico.pico_links.friend is '好友 LINE ID';
comment on column pico.pico_links.status is '狀態：sent 已邀請／received 待接受／active 已連結';
comment on column pico.pico_links.nickname is '我幫好友取的暱稱';
comment on column pico.pico_links.their_name is '好友的 LINE 名稱';
comment on column pico.pico_links.created_at is '建立時間';

comment on table pico.pico_invites is '好友邀請連結';
comment on column pico.pico_invites.token is '邀請碼';
comment on column pico.pico_invites.owner is '邀請人';
comment on column pico.pico_invites.line_user_id is '邀請人（由 owner 自動產生）';
comment on column pico.pico_invites.name is '邀請人名稱';
comment on column pico.pico_invites.expires_at is '到期時間';
comment on column pico.pico_invites.created_at is '建立時間';

comment on table pico.pico_groups is '皮可加入的 LINE 群組';
comment on column pico.pico_groups.group_id is '群組或聊天室 ID';
comment on column pico.pico_groups.name is '群組名稱';
comment on column pico.pico_groups.active is '皮可仍在群組中';
comment on column pico.pico_groups.joined_at is '加入時間';

comment on table pico.pico_group_members is '群組成員與個人設定';
comment on column pico.pico_group_members.id is '流水號';
comment on column pico.pico_group_members.group_id is '群組 ID';
comment on column pico.pico_group_members.line_user_id is '成員 LINE ID';
comment on column pico.pico_group_members.name is '成員名稱';
comment on column pico.pico_group_members.features is '開啟的功能（AI、待辦、行事曆）';
comment on column pico.pico_group_members.tally is '記帳分組';
comment on column pico.pico_group_members.keep7 is '保留 7 天訊息';
comment on column pico.pico_group_members.digested_at is '上次摘要時間';
comment on column pico.pico_group_members.created_at is '加入時間';

comment on table pico.pico_group_msgs is '群組訊息（供摘要用，定期清除）';
comment on column pico.pico_group_msgs.id is '流水號';
comment on column pico.pico_group_msgs.group_id is '群組 ID';
comment on column pico.pico_group_msgs.message_id is 'LINE 訊息 ID';
comment on column pico.pico_group_msgs.line_user_id is '發言者 LINE ID';
comment on column pico.pico_group_msgs.sender is '發言者名稱';
comment on column pico.pico_group_msgs.text is '內容';
comment on column pico.pico_group_msgs.created_at is '時間';

comment on table pico.pico_group_notes is '群組筆記';
comment on column pico.pico_group_notes.id is '流水號';
comment on column pico.pico_group_notes.group_id is '群組 ID';
comment on column pico.pico_group_notes.line_user_id is '建立者 LINE ID';
comment on column pico.pico_group_notes.title is '標題';
comment on column pico.pico_group_notes.body is '內容';
comment on column pico.pico_group_notes.created_at is '建立時間';

comment on table pico.pico_budget is '系統表：每日 AI 呼叫總量上限（使用者不可讀）';
comment on column pico.pico_budget.day is '日期';
comment on column pico.pico_budget.calls is '當日呼叫次數';

comment on table pico.pico_ticks is '系統表：排程用一次性憑證（使用者不可讀）';
comment on column pico.pico_ticks.token_hash is '憑證雜湊';
comment on column pico.pico_ticks.expires_at is '到期時間';
comment on column pico.pico_ticks.created_at is '建立時間';

comment on schema pico is '皮可即用版資料：只有 pico_app（本人）與伺服器可存取，anon/authenticated 不可進入';
