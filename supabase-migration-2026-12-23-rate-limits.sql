-- Habitly 2026-12-23：次數上限與防騷擾
-- 在 Supabase SQL Editor 整份執行。可以重複執行。
-- 只新增一張計次表、幾個函式和觸發器，並收回 App 用不到的權限，不動任何既有資料。
--
-- 次數上限（每個人各自計算；「一天」從台灣時間 0 點算起）：
--                10 分鐘    一天
--   • 發文          40      100
--   • 留言          30      300
--   • 按讚         100      500
--   • 追蹤          50      200
--   • 加入通知      20       50（只限制通知，加入習慣本身不受影響）
--   發文、留言、按讚的數字在第 2 段的觸發器，追蹤和加入通知在第 4 段的函式，改完重新執行整份就好。
--   邀請和檢舉沿用原本的上限（一天 50 次、20 次）。
--
-- 重複同一個動作，不再一直通知對方：
--   • 收回讚再按一次：對方看過的不再通知；還沒看的，同一則貼文一天最多推播 3 次
--   • 取消追蹤要求再送一次：對同一個人一天最多推播 3 次
--
-- 順便補起來的漏洞（要繞過 App、直接呼叫 API 才做得到）：
--   • 發文、留言的時間改由伺服器決定，不能寫成未來的時間、永遠排在動態最上面
--   • 貼文附的習慣只留需要的欄位，也只能連到自己有參加的共同習慣
--   • 不能再用「更新」把讚移到看不到的貼文（會繞過封鎖和私人帳號）
--   • 不能再用舊的好友邀請，假造「接受好友邀請」通知給任何人
--   • 一個人最多留 10 台推播裝置；推播的三張資料表不再對網站的角色開放
begin;

-- ─────────────────────────────────────────────
-- 1. 計次
-- ─────────────────────────────────────────────
-- 每個人、每種動作、每段時間一列。刪掉留言或收回讚，次數不會變少
create table if not exists public.habitly_rate_limits (
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null,
  window_minutes integer not null,
  window_start timestamptz not null,
  used integer not null default 1,
  primary key (user_id, action, window_minutes, window_start)
);
alter table public.habitly_rate_limits enable row level security;
-- 沒有任何規則：只有下面的函式會讀寫
revoke all on table public.habitly_rate_limits from public, anon, authenticated;

-- 記一次動作，回傳這段時間內做了幾次（含這次）。沒有登入的人（後台還原、排程）不計算，回傳 0
create or replace function public.habitly_count_action(action_name text, minutes integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare total integer;
begin
  if auth.uid() is null then return 0; end if;
  insert into public.habitly_rate_limits as r (user_id, action, window_minutes, window_start)
    values (auth.uid(), action_name, minutes, date_bin(make_interval(mins => minutes), now(), timestamptz '2026-01-01 00:00+08'))
    on conflict (user_id, action, window_minutes, window_start) do update set used = r.used + 1
    returning r.used into total;
  return total;
end
$$;

-- 超過上限就擋下來。之後新增會通知別人的動作，在函式裡呼叫這個就好
create or replace function public.habitly_limit_action(action_name text, burst_max integer, day_max integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare today integer := public.habitly_count_action(action_name, 1440);
begin
  if today > day_max then raise exception '今天的次數已經用完，明天再繼續'; end if;
  if public.habitly_count_action(action_name, 10) > burst_max then raise exception '動作太快了，請過幾分鐘再試'; end if;
  -- 今天第一次做這個動作時，順手清掉自己兩天前的計次，資料表不會越長越大
  if today = 1 then
    delete from public.habitly_rate_limits where user_id = auth.uid() and window_start < now() - interval '2 days';
  end if;
end
$$;

-- ─────────────────────────────────────────────
-- 2. 發文、留言、按讚：App 直接寫資料表，所以用觸發器把關
-- ─────────────────────────────────────────────
create or replace function public.habitly_guard_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- 沒有登入的人＝後台還原或匯入資料，照原樣寫入
  if auth.uid() is null then return new; end if;
  perform public.habitly_limit_action(tg_argv[0], tg_argv[1]::integer, tg_argv[2]::integer);
  new.created_at := now();
  return new;
end
$$;

-- 參數：動作、10 分鐘上限、一天上限
create or replace trigger habitly_guard_insert
  before insert on public.habitly_posts
  for each row execute function public.habitly_guard_insert('post', '40', '100');
create or replace trigger habitly_guard_insert
  before insert on public.habitly_post_comments
  for each row execute function public.habitly_guard_insert('comment', '30', '300');
create or replace trigger habitly_guard_insert
  before insert on public.habitly_post_likes
  for each row execute function public.habitly_guard_insert('like', '100', '500');

-- 貼文附的習慣：和共同習慣用同一套規則整理；只能連到自己有參加的共同習慣，不然貼文會混進別人的頁面
create or replace function public.habitly_clean_post_habit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare linked text := lower(new.habit->>'group_id');
begin
  if auth.uid() is null or new.habit is null then return new; end if;
  new.habit := public.habitly_clean_habit(new.habit);
  if new.habit->>'name' = '' then
    new.habit := null;
  elsif exists (
    select 1 from public.habitly_habit_members m
    where m.user_id = auth.uid() and m.group_id::text = linked
  ) then
    new.habit := new.habit || jsonb_build_object('group_id', linked);
  end if;
  return new;
end
$$;
create or replace trigger habitly_clean_post_habit
  before insert on public.habitly_posts
  for each row execute function public.habitly_clean_post_habit();

-- ─────────────────────────────────────────────
-- 3. 按讚通知：收回再按，不再一直通知
-- ─────────────────────────────────────────────
create or replace function public.habitly_notify_like()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare owner_id uuid;
declare times integer;
begin
  if tg_op = 'INSERT' then
    select user_id into owner_id from public.habitly_posts where id = new.post_id;
    if owner_id is not null and owner_id <> new.user_id then
      -- 還留著的一定是對方看過的（沒看過的在收回讚時就刪了），不用再通知一次
      if exists (
        select 1 from public.habitly_notifications
        where type = 'like' and actor_id = new.user_id and post_id = new.post_id
      ) then return new; end if;
      times := public.habitly_count_action('like:' || new.post_id, 1440);
      -- pushed_at 先填好＝不推播，通知列表裡還是看得到
      insert into public.habitly_notifications (user_id, actor_id, type, post_id, pushed_at)
        values (owner_id, new.user_id, 'like', new.post_id, case when times > 3 then now() end);
    end if;
    return new;
  end if;
  delete from public.habitly_notifications
    where type = 'like' and actor_id = old.user_id and post_id = old.post_id and read_at is null;
  return old;
end
$$;

-- ─────────────────────────────────────────────
-- 4. 追蹤和加入習慣：加上次數上限，反覆送出要求不再一直推播
-- ─────────────────────────────────────────────
create or replace function public.follow_habitly_user(target_handle text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare target_id uuid;
declare current_status text;
declare new_status text;
declare times integer := 0;
begin
  if auth.uid() is null then raise exception '請先登入'; end if;
  target_id := public.find_habitly_user(target_handle);
  if target_id is null then raise exception '找不到這個使用者 ID'; end if;
  if target_id = auth.uid() then raise exception '不能追蹤自己'; end if;
  if exists (select 1 from public.habitly_blocks b where b.blocker_id = auth.uid() and b.blocked_id = target_id) then
    raise exception '你已經封鎖這個人，要先解除封鎖才能追蹤';
  end if;
  if public.habitly_blocked_between(auth.uid(), target_id) then raise exception '找不到這個使用者 ID'; end if;
  select status into current_status from public.habitly_follows where follower_id = auth.uid() and followee_id = target_id;
  if current_status = 'accepted' then return jsonb_build_object('status', 'accepted'); end if;
  new_status := case when public.habitly_is_private(target_id) then 'pending' else 'accepted' end;
  if current_status is null then
    perform public.habitly_limit_action('follow', 50, 200);
    times := public.habitly_count_action('follow:' || target_id, 1440);
  end if;
  -- request_pushed_at 先填好＝不推播，追蹤要求照樣會出現在對方的通知裡
  insert into public.habitly_follows (follower_id, followee_id, status, request_pushed_at)
    values (auth.uid(), target_id, new_status, case when times > 3 then now() end)
    on conflict (follower_id, followee_id) do update set status = excluded.status;
  if new_status = 'accepted' then perform public.habitly_notify_follow(target_id, 'follow'); end if;
  return jsonb_build_object('status', new_status);
end
$$;

-- 同一則貼文本來就只通知一次，再加上總次數的上限
create or replace function public.notify_habitly_join(target_post uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare owner_id uuid;
declare habit_name text;
begin
  if auth.uid() is null or not public.habitly_can_view_post(target_post) then return; end if;
  select user_id, habit->>'name' into owner_id, habit_name from public.habitly_posts where id = target_post;
  if owner_id is null or owner_id = auth.uid() then return; end if;
  if exists (
    select 1 from public.habitly_notifications
    where type = 'join' and actor_id = auth.uid() and post_id = target_post
  ) then return; end if;
  perform public.habitly_limit_action('join', 20, 50);
  insert into public.habitly_notifications (user_id, actor_id, type, post_id, detail)
    values (owner_id, auth.uid(), 'join', target_post, left(coalesce(habit_name, ''), 80));
end
$$;

-- ─────────────────────────────────────────────
-- 5. 收回 App 用不到的權限
-- ─────────────────────────────────────────────
-- 讚只有「按」和「收回」。能更新的話，可以把自己的讚移到看不到的貼文上，繞過封鎖和私人帳號
drop policy if exists "Users can update their own post likes" on public.habitly_post_likes;
revoke update on table public.habitly_post_likes from anon, authenticated;

-- 好友邀請 2026-12-19 起改成追蹤，舊資料表留著但不再寫入。
-- 能更新的話，收過邀請的人可以把寄件人改成任何人，假造「接受了你的好友邀請」通知
drop policy if exists "Users can update received friend requests" on public.habitly_friend_requests;
revoke insert, update, delete, truncate on table public.habitly_friend_requests from anon, authenticated;

-- 推播金鑰、裝置和提醒紀錄只給伺服器用。原本只靠「沒有任何 RLS 規則」擋，多加一道
revoke all on table public.habitly_push_keys, public.habitly_push_sent, public.habitly_push_subscriptions from anon, authenticated;

-- ─────────────────────────────────────────────
-- 6. 推播裝置：一個人最多 10 台
-- ─────────────────────────────────────────────
-- 每分鐘的推播大家一起排隊送，一個人登記一大堆假裝置，會讓別人的習慣提醒變慢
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

-- ─────────────────────────────────────────────
-- 7. 每天的備份不用存計次表（和 habitly_push_sent 一樣，只是暫時的紀錄）
-- ─────────────────────────────────────────────
create or replace function habitly_backup.table_list()
returns table (ord bigint, table_name text)
language sql stable
set search_path = ''
as $$
  with known as (
    select k.name, k.ord from unnest(array[
      'auth.users', 'auth.identities', 'auth.mfa_factors',
      'public.habitly_profiles', 'public.habitly_habit_groups', 'public.habitly_habit_members',
      'public.habitly_posts', 'public.habitly_post_comments'
    ]) with ordinality as k(name, ord)
  ), found as (
    select n.nspname || '.' || c.relname as name
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r' and (
      (n.nspname = 'public' and c.relname like 'habitly\_%' and c.relname not in ('habitly_push_sent', 'habitly_rate_limits'))
      or (n.nspname = 'auth' and c.relname in ('users', 'identities', 'mfa_factors'))
    )
  )
  select row_number() over (order by known.ord nulls last, found.name), found.name
  from found left join known on known.name = found.name
$$;

-- ─────────────────────────────────────────────
-- 8. 函式權限：內部函式不能被直接呼叫
-- ─────────────────────────────────────────────
revoke execute on function
  public.habitly_count_action(text, integer),
  public.habitly_limit_action(text, integer, integer),
  public.habitly_guard_insert(),
  public.habitly_clean_post_habit(),
  public.habitly_notify_like()
from public, anon, authenticated;
revoke execute on function
  public.follow_habitly_user(text),
  public.notify_habitly_join(uuid),
  public.save_habitly_push_subscription(text, text, text, text)
from public, anon;
grant execute on function
  public.follow_habitly_user(text),
  public.notify_habitly_join(uuid),
  public.save_habitly_push_subscription(text, text, text, text)
to authenticated;
revoke all on function habitly_backup.table_list() from public, anon, authenticated, service_role;

commit;
