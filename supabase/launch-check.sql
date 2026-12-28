-- 發文當晚看這個：一次看完會先出事的地方。只讀不寫，只有數字，沒有任何人的資料。
-- 在 Supabase SQL Editor 執行。「狀態」不是「正常」的那一行就要處理，做法在 AUTH_SETUP.md 第 21 節。
--
-- 需要先執行過 supabase-migration-2026-12-27-feedback.sql 和 supabase-migration-2026-12-28-report-alerts.sql。
-- 寄信數是從帳號資料推算的：同一個人重寄好幾次只算一次，刪掉的帳號也不算，所以實際只會更多。
-- 準確的數字看 Resend 後台。Resend 的「一天」從 UTC 0 點算起，也就是台灣早上 8 點。
with sent as (
  select confirmation_sent_at as at from auth.users where confirmation_sent_at is not null
  union all select recovery_sent_at from auth.users where recovery_sent_at is not null
  union all select email_change_sent_at from auth.users where email_change_sent_at is not null
),
numbers as (
  select
    (select count(*) from sent where at > now() - interval '1 hour') as mail_hour,
    (select count(*) from sent where at >= date_trunc('day', now(), 'UTC')) as mail_account,
    (select count(*) from public.habitly_feedback where mailed_at >= date_trunc('day', now(), 'UTC')) as mail_feedback,
    (select count(*) from public.habitly_feedback where mailed_at is null and created_at < now() - interval '1 hour') as feedback_late,
    (select count(*) from public.habitly_feedback where mailed_at is null and created_at < now() - interval '1 day') as feedback_stuck,
    (select count(*) from public.habitly_reports where mailed_at >= date_trunc('day', now(), 'UTC')) as mail_reports,
    (select count(*) from public.habitly_reports where status = 'open') as reports_open,
    (select count(*) from public.habitly_reports where status = 'open' and created_at < now() - interval '1 day') as reports_old,
    (select count(*) from public.habitly_reports where status = 'open' and mailed_at is null and created_at < now() - interval '1 hour') as reports_unsent,
    (select count(*) from auth.users where created_at > now() - interval '1 day') as new_users,
    (select count(*) from auth.users where created_at > now() - interval '1 day'
       and created_at < now() - interval '15 minutes' and email_confirmed_at is null) as waiting,
    (select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects) as files,
    pg_database_size(current_database()) as db,
    (select count(*) from pg_stat_activity) as connections,
    current_setting('max_connections')::int as max_connections
)
select item as "項目", value as "現在", ceiling as "上限", status as "狀態"
from numbers, lateral (values
  (1, '最近 1 小時寄信', mail_hour::text, '100（後台 Rate Limits）', case when mail_hour >= 80 then '快滿了：調高每小時寄信數' else '正常' end),
  (2, '今天寄信，含意見信和檢舉信（台灣早上 8 點歸零）', (mail_account + mail_feedback + mail_reports)::text, '100（Resend 免費方案）', case when mail_account + mail_feedback + mail_reports >= 70 then '快滿了：升級 Resend' else '正常' end),
  (3, '最近 24 小時新帳號', new_users::text, '—', '正常'),
  (4, '其中超過 15 分鐘還沒點確認信', waiting::text, '—', case when waiting >= 5 and waiting * 2 > new_users then '偏多：檢查信有沒有寄到、是不是進垃圾信' else '正常' end),
  (5, '照片影片空間', pg_size_pretty(files), '1 GB（800 MB 停收影片、950 MB 全部停收）', case when files >= 700 * 1024 * 1024 then '快滿了：考慮升級 Supabase' else '正常' end),
  (6, '資料庫大小', pg_size_pretty(db), '500 MB', case when db >= 400 * 1024 * 1024 then '快滿了：考慮升級 Supabase' else '正常' end),
  (7, '資料庫連線', connections::text, max_connections::text, case when connections >= max_connections * 0.8 then '快滿了：等幾分鐘再看' else '正常' end),
  (8, '今天寄出的意見信', mail_feedback::text, '20', case when mail_feedback >= 20 then '寄滿了：其他的早上 8 點後會自動寄' else '正常' end),
  (9, '超過 1 小時還沒寄出的意見', feedback_late::text, '0', case
     when feedback_stuck > 0 then '有超過 24 小時的：當成 bug 處理，看第 24 節'
     when feedback_late > 0 and (mail_feedback >= 20 or mail_account + mail_feedback + mail_reports >= 70) then '今天的額度用完了：早上 8 點後會自動寄'
     when feedback_late > 0 then '寄不出去：看第 24 節' else '正常' end),
  (10, '還沒處理的檢舉', reports_open::text, '0', case
     when reports_old > 0 then '有超過 24 小時的：馬上處理，看第 26 節'
     when reports_unsent > 0 then '有通知信沒寄出去：直接到後台處理，看第 26 節'
     when reports_open > 0 then '要處理：看第 26 節' else '正常' end)
) as t(n, item, value, ceiling, status)
order by n;
