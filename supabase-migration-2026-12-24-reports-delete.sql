-- Habitly 2026-12-24：刪除帳號時，他送出的檢舉也一起刪除
-- 改了什麼：正式資料庫原本只清空「檢舉人」，檢舉內容會留下來，和隱私權政策寫的不一樣；改成跟著帳號刪除。
--           檢舉人和檢舉對象也改成一定要有值（和 supabase-migration-2026-12-20-blocks-reports.sql 一致）。
-- 怎麼退回：執行最下面註解裡的那一段。退回之前已經跟著帳號刪掉的檢舉不會回來。
--
-- 在 Supabase SQL Editor 整份執行。可以重複執行：已經改好就什麼都不做。
-- 還沒改好、但表裡已經有檢舉時會停下來，什麼都不改。不會刪除或修改任何一筆資料。
begin;

-- 等別人的鎖最多 5 秒，等不到就整份取消，不會卡住網站
set local lock_timeout = '5s';

do $$
declare
  rule "char";
  blank_allowed boolean;
  total bigint;
  blanks bigint;
begin
  -- 先鎖住，檢查完到改好之間不會有新的檢舉進來
  lock table public.habitly_reports in access exclusive mode;

  select c.confdeltype into rule from pg_catalog.pg_constraint c
    where c.conrelid = 'public.habitly_reports'::regclass and c.conname = 'habitly_reports_reporter_id_fkey';
  if rule is null then
    raise exception '找不到 habitly_reports_reporter_id_fkey，資料表和預期的不同，沒有做任何修改';
  end if;
  select bool_or(not a.attnotnull) into blank_allowed from pg_catalog.pg_attribute a
    where a.attrelid = 'public.habitly_reports'::regclass and a.attname in ('reporter_id', 'target_id');

  if rule = 'c' and not blank_allowed then
    raise notice '已經改好了，不用再改';
    return;
  end if;

  select count(*), count(*) filter (where r.reporter_id is null or r.target_id is null)
    into total, blanks from public.habitly_reports r;
  if total > 0 then
    raise exception '檢舉資料表已經有 % 筆（其中 % 筆沒有檢舉人或檢舉對象），沒有做任何修改，請先看過再決定', total, blanks;
  end if;

  alter table public.habitly_reports
    drop constraint habitly_reports_reporter_id_fkey,
    add constraint habitly_reports_reporter_id_fkey
      foreign key (reporter_id) references auth.users (id) on delete cascade,
    alter column reporter_id set not null,
    alter column target_id set not null;
end
$$;

commit;

-- 退回（要用時整段複製出來執行）：
-- begin;
-- set local lock_timeout = '5s';
-- alter table public.habitly_reports
--   alter column reporter_id drop not null,
--   alter column target_id drop not null,
--   drop constraint habitly_reports_reporter_id_fkey,
--   add constraint habitly_reports_reporter_id_fkey
--     foreign key (reporter_id) references auth.users (id) on delete set null;
-- commit;
