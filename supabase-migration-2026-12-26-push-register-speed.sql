-- Habitly 2026-12-26：登記推播變快（還沒套用，不急）
-- 改了什麼：每次打開 App 都會登記推播，原本每次 0.3～1 秒都花在查時區名單上。
--           台灣時區和已經登記過的時區改成直接收，結果和以前一樣。
--
-- 要先執行 supabase-migration-2026-12-23-daily-reminder.sql。之後如果重新執行那一份或 rate-limits，
-- 會變回比較慢的版本（功能一樣），再執行一次這份就好。
-- 可以重複執行，執行時不會刪除或修改任何一筆資料。函式裡的 delete 是原本就有的：登記時只留同一個人最近用過的 10 台裝置。
-- 怎麼退回：重新執行 supabase-migration-2026-12-23-daily-reminder.sql。
begin;

-- 等別人的鎖最多 5 秒，等不到就整份取消，不會卡住網站
set local lock_timeout = '5s';

create or replace function public.save_habitly_push_subscription(sub_endpoint text, sub_p256dh text, sub_auth text, sub_time_zone text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  zone text := 'Asia/Taipei';
begin
  if me is null then
    raise exception '請先登入' using errcode = '42501';
  end if;
  -- 主機整個比對，後面一定要接 /，所以帳號、連接埠、相似網址（例如 fcm.googleapis.com.壞人.com）都不收。
  --   Chrome（還有多數用 Chromium 的瀏覽器）：fcm.googleapis.com；Chrome 的 Beta、Dev、Canary：jmt17.google.com
  --   Firefox：updates.push.services.mozilla.com
  --   Safari、iPhone 主畫面 App：*.push.apple.com（目前是 web，Apple 要求整個 *.push.apple.com 都要接受）
  --   Windows 版 Edge：*.notify.windows.com（子網域依地區不同、會變，微軟要求只檢查網域）
  -- 雲端函式 habitly-reminders/reminders.js 的 PUSH_ENDPOINT 也有同一份，改的話兩邊一起改
  if sub_endpoint is null or length(sub_endpoint) > 1000
     or sub_endpoint !~ '^https://(fcm\.googleapis\.com|jmt17\.google\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/[^[:space:]]+$'
     or sub_p256dh is null or sub_p256dh !~ '^[A-Za-z0-9_-]{80,100}=*$'
     or sub_auth is null or sub_auth !~ '^[A-Za-z0-9_-]{16,40}=*$' then
    raise exception '推播訂閱資料不正確' using errcode = '22023';
  end if;
  -- pg_timezone_names 每查一次要翻幾百個檔案，在小主機上要 0.3～1 秒。
  -- 台灣時區和已經登記過的時區（都檢查過了）直接收，沒看過的才去查；結果和以前一樣
  if sub_time_zone = 'Asia/Taipei'
     or exists (select 1 from public.habitly_push_subscriptions known where known.time_zone = sub_time_zone)
     or exists (select 1 from pg_catalog.pg_timezone_names where name = sub_time_zone) then
    zone := sub_time_zone;
  end if;
  insert into public.habitly_push_subscriptions (endpoint, user_id, p256dh, auth, time_zone, updated_at)
  values (sub_endpoint, me, sub_p256dh, sub_auth, zone, now())
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        time_zone = excluded.time_zone,
        updated_at = now();
  -- App 每次打開都會更新時間，所以拿掉的是最久沒用的裝置；它下次打開 App 會自動登記回來
  delete from public.habitly_push_subscriptions s
  where s.user_id = me and s.endpoint <> sub_endpoint and s.endpoint not in (
    select k.endpoint from public.habitly_push_subscriptions k
    where k.user_id = me and k.endpoint <> sub_endpoint
    order by k.updated_at desc, k.endpoint
    limit 9
  );
end;
$$;

revoke execute on function public.save_habitly_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_habitly_push_subscription(text, text, text, text) to authenticated;

commit;
