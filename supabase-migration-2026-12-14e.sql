-- 習慣提醒推播：關掉網頁也收得到
-- 1. 瀏覽器訂閱推播 → save_habitly_push_subscription 存起來
-- 2. 排程（pg_cron）每分鐘呼叫雲端函式 habitly-reminders，它讀 habitly_profiles 判斷哪些習慣快開始了再推播
-- 推播金鑰、排程暗號、提醒紀錄都只有伺服器讀得到（開了 RLS 但沒有任何規則）
begin;

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- VAPID 金鑰（雲端函式第一次執行時產生）和排程呼叫雲端函式用的暗號
create table if not exists public.habitly_push_keys (
  id smallint primary key default 1 check (id = 1),
  public_key text,
  private_jwk jsonb,
  cron_token text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now()
);
alter table public.habitly_push_keys enable row level security;
insert into public.habitly_push_keys (id) values (1) on conflict (id) do nothing;

-- 每台裝置的推播訂閱（endpoint 是推播服務給的網址，本身就是祕密）
create table if not exists public.habitly_push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  time_zone text not null default 'Asia/Taipei',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists habitly_push_subscriptions_user_id_idx on public.habitly_push_subscriptions (user_id);
alter table public.habitly_push_subscriptions enable row level security;

-- 今天哪些習慣已經提醒過（避免重複推播），雲端函式會清掉三天前的
create table if not exists public.habitly_push_sent (
  user_id uuid not null references auth.users (id) on delete cascade,
  habit_id text not null,
  local_date date not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, habit_id, local_date)
);
alter table public.habitly_push_sent enable row level security;

-- 給瀏覽器訂閱用的公鑰
create or replace function public.get_habitly_push_public_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select public_key from public.habitly_push_keys where id = 1 and auth.uid() is not null;
$$;

-- 存（或更新）這台裝置的推播訂閱；同一個瀏覽器換人登入時改成新的人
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
  if sub_endpoint is null or sub_endpoint !~ '^https://' or length(sub_endpoint) > 1000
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
end;
$$;

commit;

notify pgrst, 'reload schema';

-- 雲端函式 habitly-reminders 部署好之後再設排程：每分鐘呼叫一次（同名的排程會直接更新）
select cron.schedule(
  'habitly-reminders',
  '* * * * *',
  $job$
  select net.http_post(
    url := 'https://vnhqzzwxgndxdchychrf.supabase.co/functions/v1/habitly-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-habitly-cron', (select cron_token from public.habitly_push_keys where id = 1)),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
  $job$
);
