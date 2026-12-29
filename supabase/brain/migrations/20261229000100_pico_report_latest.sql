-- 每日報告的重點只留最新一天（目前只有主題「自媒體表現」，清單在 pico-mcp-write-model.ts 的 LATEST_ONLY_TOPICS）。
-- 這支只加欄位和標記，不刪任何資料；舊重點是在下一份同主題報告存好之後，由程式拿掉。
-- 順序：先跑這支，再部署 line-assistant、pico-mcp、line-oa-kit-runtime-ai。

-- 記憶是哪一份報告的重點（空＝不是報告重點，永遠不會被自動拿掉）。
alter table pico.pico_memories add column if not exists report_id bigint references pico.pico_reports (id) on delete set null;
create index if not exists pico_memories_report on pico.pico_memories (report_id) where report_id is not null;
comment on column pico.pico_memories.report_id is '這筆是哪一份報告的重點（pico_reports.id）；空＝不是報告重點';

-- 限時寫入期間被換掉的舊重點也要能「全部復原」。
alter table pico.pico_write_log drop constraint if exists pico_write_log_op_check;
alter table pico.pico_write_log add constraint pico_write_log_op_check check (op in ('insert','update','delete'));
comment on column pico.pico_write_log.op is 'insert 新增／update 修改／delete 被新報告換掉的舊重點';
comment on column pico.pico_write_log.before is '修改前或被換掉前的內容（新增時為空）';

-- 標記現有的自媒體重點：重點是在報告存好後幾秒內一起寫的，用同一位使用者、同一個連線、同主題、30 秒內對回那份報告。
-- 可重跑（只補還沒標記的）。
update pico.pico_memories m
  set report_id = (select r.id from pico.pico_reports r
    where r.line_user_id = m.line_user_id and r.connection_id = m.connection_id and r.topic = m.topic
      and r.created_at <= m.created_at and r.created_at > m.created_at - interval '30 seconds'
    order by r.created_at desc limit 1)
  where m.report_id is null and m.source = 'app' and m.topic = '自媒體表現';
