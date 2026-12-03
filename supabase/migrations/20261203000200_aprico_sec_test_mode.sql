-- 測試導覽 now covers the whole free path: 5 tour messages + 10 free ones.
alter table public.line_oa_kit_sec_users drop constraint if exists line_oa_kit_sec_users_tour_test_check;
alter table public.line_oa_kit_sec_users
  add constraint line_oa_kit_sec_users_tour_test_check check (tour_test between 0 and 15);
