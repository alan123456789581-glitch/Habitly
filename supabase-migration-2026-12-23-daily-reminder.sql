-- Habitly 2026-12-23：每日提醒與測試通知
-- 在 Supabase SQL Editor 整份執行。可以重複執行。
-- 新增兩個欄位、一個索引和一個函式，並更新 save_habitly_push_subscription，不動任何既有資料。
--
-- 每日提醒不用改資料表：
--   • 時間存在 habitly_profiles.data.settings.dailyReminder（例如 "20:00"），由 App 寫入
--   • 「今天送過了」沿用 habitly_push_sent，habit_id 固定寫 '@daily-reminder'
--
-- 測試通知：App 呼叫 request_habitly_push_test 登記，每分鐘執行的雲端函式 habitly-reminders 送出。
--   • 只能測自己帳號的裝置；同一台一分鐘一次，一個帳號 10 分鐘 10 次、一天 30 次
--   • 超過 5 分鐘還沒送的作廢（雲端函式那邊判斷，改的話兩邊一起改）
--
-- 推播裝置只收已知推播服務的網址：不然註冊的人可以登記自己的網址，讓伺服器每分鐘去連，或故意不回應拖慢大家。
--
-- 需要先執行過 supabase-migration-2026-12-23-rate-limits.sql。
-- 之後如果重新執行那一份，save_habitly_push_subscription 會變回舊版，要再執行一次這份。
-- 先執行這份 SQL，再部署雲端函式。
begin;

-- test_requested_at：這台裝置最近一次要求測試的時間
-- test_requested_by：還沒送出的測試是誰要求的，送出或作廢後清空。
--   裝置換人登入後就和 user_id 對不起來，前一個人要求的測試不會送給下一個人
alter table public.habitly_push_subscriptions add column if not exists test_requested_at timestamptz;
alter table public.habitly_push_subscriptions add column if not exists test_requested_by uuid;

create index if not exists habitly_push_subscriptions_test_idx
  on public.habitly_push_subscriptions (test_requested_at) where test_requested_by is not null;

-- 請伺服器送一則測試通知到這台裝置。sub_endpoint 是這個瀏覽器的推播訂閱網址
-- 回傳：
--   { ok: true, expires_at }                       登記好了，最慢約一分鐘送到
--   { ok: false, reason: 'not_registered' }        這台裝置沒有登記在這個帳號底下（別人的裝置也是回這個）
--   { ok: false, reason: 'too_soon', retry_after } 一分鐘內按過了，retry_after 是還要等幾秒
-- 一個帳號的總次數超過上限時，丟出和其他動作一樣的錯誤訊息
create or replace function public.request_habitly_push_test(sub_endpoint text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  last_request timestamptz;
begin
  if me is null then
    raise exception '請先登入' using errcode = '42501';
  end if;

  -- 鎖住這一列再判斷：連按兩下或兩個分頁同時按，只會登記一次
  select s.test_requested_at into last_request
    from public.habitly_push_subscriptions s
   where s.endpoint = sub_endpoint and s.user_id = me
     for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_registered');
  end if;
  if last_request > clock_timestamp() - interval '1 minute' then
    return jsonb_build_object(
      'ok', false,
      'reason', 'too_soon',
      'retry_after', greatest(1, ceil(extract(epoch from last_request + interval '1 minute' - clock_timestamp())))::integer
    );
  end if;

  perform public.habitly_limit_action('push_test', 10, 30);
  update public.habitly_push_subscriptions
     set test_requested_at = clock_timestamp(), test_requested_by = me
   where endpoint = sub_endpoint and user_id = me
  returning test_requested_at into last_request;
  return jsonb_build_object('ok', true, 'expires_at', last_request + interval '5 minutes');
end;
$$;

revoke execute on function public.request_habitly_push_test(text) from public, anon;
grant execute on function public.request_habitly_push_test(text) to authenticated;

-- 存（或更新）這台裝置的推播訂閱。只多了主機檢查，其他和 rate-limits 那一份一樣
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
  if exists (select 1 from pg_catalog.pg_timezone_names where name = sub_time_zone) then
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

-- 裝置資料表本來就只給伺服器用；再收一次，確定新欄位也讀不到、改不到
alter table public.habitly_push_subscriptions enable row level security;
revoke all on table public.habitly_push_subscriptions from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
