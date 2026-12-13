-- 切換當下才建的排程（舊專案同名排程已停）。建置中心的 menu-setup、link-queue-purge 不再需要。
select cron.schedule('aprico-intro-delivery', '* * * * *', $$select line_oa_kit_internal.invoke_intro('run');$$);
select cron.schedule('aprico-billing-reminders', '7 2 * * *', $$select line_oa_kit_internal.invoke_billing_reminders();$$);
select cron.schedule('aprico-report-digest', '0 13 * * *', $$select line_oa_kit_internal.invoke_report_digest();$$);
select cron.schedule('aprico-sec-tick', '0,30 * * * *', $$select line_oa_kit_internal.invoke_sec_tick();$$);
