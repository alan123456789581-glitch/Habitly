-- Habitly 2026-12-19：好友改成「追蹤」制
-- 在 Supabase SQL Editor 整份執行。可以重複執行。不刪任何資料：舊的好友邀請資料表保留不動。
--
-- 規則：
--   • 追蹤是單向的，不用對方回追。每個人有「粉絲」和「追蹤中」兩個數字
--   • 公開帳號：按「追蹤」就直接追蹤；登入的人都看得到他的貼文、共同習慣和追蹤名單
--   • 私人帳號：追蹤要對方核准；核准前只看得到名字和數字，看不到貼文、習慣和名單
--   • 原本是好友的兩個人，轉成互相追蹤；還沒回覆的好友邀請轉成追蹤要求
--   • 舊版 App 的「加好友／接受邀請」函式繼續能用，改成去做追蹤
--   • 追蹤通知沿用原本的 friend_accept 通知種類，用 detail 區分（follow / follow_accept），不用改通知資料表的限制
begin;

-- ─────────────────────────────────────────────
-- 1. 追蹤資料表：只能透過下面的函式寫入
-- ─────────────────────────────────────────────
create table if not exists public.habitly_follows (
  id uuid primary key default gen_random_uuid(),
  follower_id uuid not null references auth.users(id) on delete cascade,
  followee_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'accepted' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  unique (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index if not exists habitly_follows_followee_idx on public.habitly_follows (followee_id, status);
alter table public.habitly_follows enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'habitly_follows' and policyname = 'Users can view their own follows') then
    create policy "Users can view their own follows" on public.habitly_follows
      for select to authenticated using (auth.uid() = follower_id or auth.uid() = followee_id);
  end if;
end $$;
revoke all on table public.habitly_follows from public, anon;
revoke insert, update, delete, truncate, references, trigger on table public.habitly_follows from authenticated;
grant select on table public.habitly_follows to authenticated;

-- 原本的好友轉成互相追蹤、待回覆的好友邀請轉成追蹤要求（只在第一次執行時搬）
do $$
begin
  if not exists (select 1 from public.habitly_follows) then
    insert into public.habitly_follows (follower_id, followee_id, status, created_at)
    select sender_id, recipient_id, status, created_at
    from public.habitly_friend_requests where status in ('accepted', 'pending')
    union all
    select recipient_id, sender_id, 'accepted', created_at
    from public.habitly_friend_requests where status = 'accepted'
    on conflict (follower_id, followee_id) do nothing;
  end if;
end $$;

-- ─────────────────────────────────────────────
-- 2. 共用的判斷
-- ─────────────────────────────────────────────
create or replace function public.habitly_is_private(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select p.data->'settings'->>'private' from public.habitly_profiles p where p.user_id = target), 'false') = 'true'
$$;

-- 看得到這個人的貼文、習慣和名單嗎：自己、公開帳號、或已核准的粉絲
create or replace function public.habitly_can_view_user(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and (
    target = auth.uid()
    or not public.habitly_is_private(target)
    or exists (
      select 1 from public.habitly_follows f
      where f.follower_id = auth.uid() and f.followee_id = target and f.status = 'accepted'
    )
  )
$$;

create or replace function public.habitly_user_card(target uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'handle', p.data->'user'->>'handle',
    'name', p.data->'user'->>'name',
    'color', p.data->'user'->>'color',
    'is_me', p.user_id = auth.uid(),
    'is_private', coalesce(p.data->'settings'->>'private', 'false') = 'true',
    'following', coalesce((select f.status from public.habitly_follows f where f.follower_id = auth.uid() and f.followee_id = p.user_id), 'none'),
    'follows_me', coalesce((select f.status from public.habitly_follows f where f.follower_id = p.user_id and f.followee_id = auth.uid()), 'none')
  )
  from public.habitly_profiles p
  where p.user_id = target
$$;

-- 追蹤通知：同一個人對同一個人同一種通知只發一次（避免追蹤、取消、再追蹤洗通知）
create or replace function public.habitly_notify_follow(target uuid, kind text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or target is null or target = auth.uid() then return; end if;
  if exists (
    select 1 from public.habitly_notifications
    where type = 'friend_accept' and actor_id = auth.uid() and user_id = target and detail = kind
  ) then return; end if;
  insert into public.habitly_notifications (user_id, actor_id, type, detail)
    values (target, auth.uid(), 'friend_accept', kind);
end
$$;

-- ─────────────────────────────────────────────
-- 3. 追蹤、取消追蹤、回覆追蹤要求、移除粉絲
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
begin
  if auth.uid() is null then raise exception '請先登入'; end if;
  target_id := public.find_habitly_user(target_handle);
  if target_id is null then raise exception '找不到這個使用者 ID'; end if;
  if target_id = auth.uid() then raise exception '不能追蹤自己'; end if;
  select status into current_status from public.habitly_follows where follower_id = auth.uid() and followee_id = target_id;
  if current_status = 'accepted' then return jsonb_build_object('status', 'accepted'); end if;
  new_status := case when public.habitly_is_private(target_id) then 'pending' else 'accepted' end;
  insert into public.habitly_follows (follower_id, followee_id, status)
    values (auth.uid(), target_id, new_status)
    on conflict (follower_id, followee_id) do update set status = excluded.status;
  if new_status = 'accepted' then perform public.habitly_notify_follow(target_id, 'follow'); end if;
  return jsonb_build_object('status', new_status);
end
$$;

-- 取消追蹤，或收回還沒被核准的追蹤要求
create or replace function public.unfollow_habitly_user(target_handle text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare target_id uuid;
begin
  target_id := public.find_habitly_user(target_handle);
  if auth.uid() is null or target_id is null then return false; end if;
  delete from public.habitly_follows where follower_id = auth.uid() and followee_id = target_id;
  return found;
end
$$;

create or replace function public.respond_habitly_follow_request(request_id uuid, decision text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare follower uuid;
begin
  if decision not in ('accepted', 'declined') then raise exception '無效的追蹤要求決定'; end if;
  if decision = 'accepted' then
    update public.habitly_follows set status = 'accepted'
    where id = request_id and followee_id = auth.uid() and status = 'pending'
    returning follower_id into follower;
    if follower is null then return false; end if;
    perform public.habitly_notify_follow(follower, 'follow_accept');
    return true;
  end if;
  delete from public.habitly_follows where id = request_id and followee_id = auth.uid() and status = 'pending';
  return found;
end
$$;

-- 把某個粉絲移除（對方不會收到通知；私人帳號可以用來擋人）
create or replace function public.remove_habitly_follower(follower_handle text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare follower uuid;
begin
  follower := public.find_habitly_user(follower_handle);
  if auth.uid() is null or follower is null then return false; end if;
  delete from public.habitly_follows where follower_id = follower and followee_id = auth.uid();
  return found;
end
$$;

-- ─────────────────────────────────────────────
-- 4. 名單、找人、推薦
-- ─────────────────────────────────────────────
-- 某個人的粉絲（kind = 'followers'）或追蹤中（kind = 'following'）；看不到這個人時回傳 null
create or replace function public.get_habitly_follow_list(target_handle text, kind text default 'followers')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare target_id uuid;
begin
  target_id := public.find_habitly_user(target_handle);
  if target_id is null or not public.habitly_can_view_user(target_id) then return null; end if;
  return coalesce((
    select jsonb_agg(public.habitly_user_card(x.user_id) order by x.created_at desc)
    from (
      select case when kind = 'following' then f.followee_id else f.follower_id end as user_id, f.created_at
      from public.habitly_follows f
      where f.status = 'accepted'
        and ((kind = 'following' and f.follower_id = target_id) or (kind <> 'following' and f.followee_id = target_id))
      order by f.created_at desc
      limit 500
    ) x
  ), '[]'::jsonb);
end
$$;

-- 用 ID 或暱稱找人（只回傳名字、ID、頭像和追蹤狀態）
create or replace function public.search_habitly_users(search_text text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare q text := lower(trim(both '@' from trim(coalesce(search_text, ''))));
declare pattern text;
begin
  if auth.uid() is null or q = '' then return '[]'::jsonb; end if;
  pattern := replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_');
  return coalesce((
    select jsonb_agg(public.habitly_user_card(x.user_id) order by x.rank, x.handle)
    from (
      select p.user_id, p.data->'user'->>'handle' as handle,
        case when lower(p.data->'user'->>'handle') = q then 0
             when lower(p.data->'user'->>'handle') like pattern || '%' then 1
             else 2 end as rank
      from public.habitly_profiles p
      where coalesce(p.data->'user'->>'handle', '') <> ''
        and (lower(p.data->'user'->>'handle') like pattern || '%' or lower(coalesce(p.data->'user'->>'name', '')) like '%' || pattern || '%')
      order by rank, handle
      limit 20
    ) x
  ), '[]'::jsonb);
end
$$;

-- 推薦追蹤：一起養成共同習慣的夥伴、追蹤你但你還沒追蹤回去的人
create or replace function public.get_habitly_follow_suggestions()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with mine as (
    select group_id from public.habitly_habit_members where user_id = auth.uid()
  ),
  partners as (
    select m.user_id, count(*) as shared, min(g.habit->>'name') as habit_name
    from public.habitly_habit_members m
    join mine on mine.group_id = m.group_id
    join public.habitly_habit_groups g on g.id = m.group_id
    where m.user_id <> auth.uid()
    group by m.user_id
  ),
  fans as (
    select f.follower_id as user_id from public.habitly_follows f
    where f.followee_id = auth.uid() and f.status = 'accepted'
  ),
  candidates as (
    select coalesce(p.user_id, fa.user_id) as user_id,
      coalesce(p.shared, 0) as shared, p.habit_name, fa.user_id is not null as follows_me
    from partners p
    full join fans fa on fa.user_id = p.user_id
  )
  select coalesce(jsonb_agg(public.habitly_user_card(c.user_id) || jsonb_build_object(
      'reason', case when c.shared > 0 then 'group' else 'follows_you' end,
      'habit_name', c.habit_name,
      'shared', c.shared
    ) order by c.shared desc, c.follows_me desc), '[]'::jsonb)
  from (
    select * from candidates c
    where auth.uid() is not null
      and not exists (select 1 from public.habitly_follows f where f.follower_id = auth.uid() and f.followee_id = c.user_id)
      and exists (select 1 from public.habitly_profiles pr where pr.user_id = c.user_id and coalesce(pr.data->'user'->>'handle', '') <> '')
    order by c.shared desc, c.follows_me desc
    limit 10
  ) c
$$;

-- ─────────────────────────────────────────────
-- 5. 原本用「好友」判斷的地方改成用追蹤
-- ─────────────────────────────────────────────
-- 貼文：自己的、公開帳號的、或私人帳號但你是已核准的粉絲
create or replace function public.habitly_can_view_post(target_post uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.habitly_posts po
    where po.id = target_post and public.habitly_can_view_user(po.user_id)
  )
$$;

-- 動態牆：「追蹤中」只看你追蹤的人（和自己）；私人帳號的貼文只給已核准的粉絲
create or replace function public.get_habitly_feed(scope text default 'all', max_count integer default 50)
returns jsonb
language sql
security definer
set search_path = public
as $$
  with followee_ids as (
    select f.followee_id as user_id from public.habitly_follows f
    where f.follower_id = auth.uid() and f.status = 'accepted'
  ),
  visible as (
    select po.*
    from public.habitly_posts po
    left join public.habitly_profiles author on author.user_id = po.user_id
    where auth.uid() is not null
      and (scope <> 'following' or po.user_id = auth.uid() or po.user_id in (select user_id from followee_ids))
      and (
        coalesce(author.data->'settings'->>'private', 'false') <> 'true'
        or po.user_id = auth.uid()
        or po.user_id in (select user_id from followee_ids)
      )
    order by po.created_at desc
    limit least(greatest(coalesce(max_count, 50), 1), 100)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', v.id,
    'body', v.body,
    'created_at', v.created_at,
    'is_mine', v.user_id = auth.uid(),
    'handle', pr.data->'user'->>'handle',
    'name', pr.data->'user'->>'name',
    'color', pr.data->'user'->>'color',
    'like_count', (select count(*) from public.habitly_post_likes l where l.post_id = v.id),
    'liked', exists (select 1 from public.habitly_post_likes l where l.post_id = v.id and l.user_id = auth.uid()),
    'comment_count', (select count(*) from public.habitly_post_comments c where c.post_id = v.id),
    'habit', v.habit,
    'image_path', v.image_path,
    'group_member_count', case
      when v.habit->>'group_id' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then (select count(*) from public.habitly_habit_members m where m.group_id = (v.habit->>'group_id')::uuid)
    end,
    'group_joined', case
      when v.habit->>'group_id' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then exists (
        select 1 from public.habitly_habit_members m
        where m.group_id = (v.habit->>'group_id')::uuid and m.user_id = auth.uid()
      )
      else false
    end
  ) order by v.created_at desc), '[]'::jsonb)
  from visible v
  left join public.habitly_profiles pr on pr.user_id = v.user_id
$$;

-- 社群狀態：待核准的追蹤要求、你追蹤的人、兩個數字（friends 留給舊版 App：顯示你追蹤的人）
create or replace function public.get_habitly_social_state()
returns jsonb
language sql
security definer
set search_path = public
as $$
  with following as (
    select f.followee_id as user_id, f.status, f.created_at from public.habitly_follows f
    where f.follower_id = auth.uid()
  )
  select jsonb_build_object(
    'incoming', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'handle', p.data->'user'->>'handle',
        'name', p.data->'user'->>'name', 'color', p.data->'user'->>'color', 'created_at', f.created_at
      ) order by f.created_at desc)
      from public.habitly_follows f
      join public.habitly_profiles p on p.user_id = f.follower_id
      where f.followee_id = auth.uid() and f.status = 'pending'
    ), '[]'::jsonb),
    'following', coalesce((
      select jsonb_agg(jsonb_build_object(
        'handle', p.data->'user'->>'handle', 'name', p.data->'user'->>'name',
        'color', p.data->'user'->>'color', 'status', fo.status
      ) order by fo.created_at desc)
      from following fo
      join public.habitly_profiles p on p.user_id = fo.user_id
    ), '[]'::jsonb),
    'friends', coalesce((
      select jsonb_agg(jsonb_build_object(
        'handle', p.data->'user'->>'handle', 'name', p.data->'user'->>'name', 'color', p.data->'user'->>'color'
      ) order by fo.created_at desc)
      from following fo
      join public.habitly_profiles p on p.user_id = fo.user_id
      where fo.status = 'accepted'
    ), '[]'::jsonb),
    'following_count', (select count(*) from following where status = 'accepted'),
    'follower_count', (select count(*) from public.habitly_follows f where f.followee_id = auth.uid() and f.status = 'accepted')
  )
$$;

-- 個人頁：多了追蹤狀態和兩個數字；relation、friend_count 留給舊版 App
create or replace function public.get_habitly_user_profile(target_handle text, local_today date default current_date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare me uuid := auth.uid();
declare target_id uuid;
declare target_data jsonb;
declare following text;
declare follows_me text;
declare incoming_id uuid;
declare can_view boolean;
begin
  if me is null then return null; end if;
  target_id := public.find_habitly_user(target_handle);
  if target_id is null then return null; end if;
  select p.data into target_data from public.habitly_profiles p where p.user_id = target_id;

  following := coalesce((select f.status from public.habitly_follows f where f.follower_id = me and f.followee_id = target_id), 'none');
  select f.status, case when f.status = 'pending' then f.id end into follows_me, incoming_id
    from public.habitly_follows f where f.follower_id = target_id and f.followee_id = me;
  follows_me := coalesce(follows_me, 'none');
  can_view := public.habitly_can_view_user(target_id);

  return jsonb_build_object(
    'handle', target_data->'user'->>'handle',
    'name', target_data->'user'->>'name',
    'color', target_data->'user'->>'color',
    'is_me', target_id = me,
    'following', case when target_id = me then 'none' else following end,
    'follows_me', case when target_id = me then 'none' else follows_me end,
    'request_id', incoming_id,
    'relation', case
      when target_id = me then 'me'
      when following = 'accepted' then 'friend'
      when following = 'pending' then 'outgoing'
      when follows_me = 'pending' then 'incoming'
      else 'none' end,
    'is_private', public.habitly_is_private(target_id),
    'can_view', can_view,
    'follower_count', (select count(*) from public.habitly_follows f where f.followee_id = target_id and f.status = 'accepted'),
    'following_count', (select count(*) from public.habitly_follows f where f.follower_id = target_id and f.status = 'accepted'),
    'friend_count', (select count(*) from public.habitly_follows f where f.followee_id = target_id and f.status = 'accepted'),
    'post_count', case when can_view then (select count(*) from public.habitly_posts po where po.user_id = target_id) else 0 end,
    'group_count', case when can_view then (
      select count(*) from public.habitly_habit_members m where m.user_id = target_id
    ) else 0 end,
    'groups', case when can_view then coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id,
        'habit', g.habit,
        'member_count', (select count(*) from public.habitly_habit_members mm where mm.group_id = g.id),
        'joined', exists (select 1 from public.habitly_habit_members mm where mm.group_id = g.id and mm.user_id = me),
        'total', (select count(*) from public.habitly_checkins c where c.group_id = g.id and c.user_id = target_id),
        'days', coalesce((
          select jsonb_agg(c.done_on order by c.done_on desc)
          from public.habitly_checkins c
          where c.group_id = g.id and c.user_id = target_id and c.done_on >= local_today - 120
        ), '[]'::jsonb)
      ) order by m.joined_at desc)
      from (
        select * from public.habitly_habit_members tm
        where tm.user_id = target_id
        order by tm.joined_at desc
        limit 20
      ) m
      join public.habitly_habit_groups g on g.id = m.group_id
    ), '[]'::jsonb) else '[]'::jsonb end,
    'posts', case when can_view then coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', po.id,
        'body', po.body,
        'image_path', po.image_path,
        'habit', po.habit,
        'created_at', po.created_at,
        'like_count', (select count(*) from public.habitly_post_likes l where l.post_id = po.id),
        'comment_count', (select count(*) from public.habitly_post_comments c where c.post_id = po.id)
      ) order by po.created_at desc)
      from (
        select * from public.habitly_posts pp
        where pp.user_id = target_id
        order by pp.created_at desc
        limit 30
      ) po
    ), '[]'::jsonb) else '[]'::jsonb end
  );
end
$$;

-- 舊版 App 的「加好友」：改成追蹤（回傳值舊版 App 用不到）
create or replace function public.send_habitly_friend_request(target_handle text)
returns public.habitly_friend_requests
language plpgsql
security definer
set search_path = public
as $$
declare request_row public.habitly_friend_requests;
begin
  perform public.follow_habitly_user(target_handle);
  return request_row;
end
$$;

-- 舊版 App 的「接受／拒絕好友邀請」：編號就是追蹤要求的編號（社群狀態回傳的 incoming.id）
create or replace function public.respond_habitly_friend_request(request_id uuid, decision text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.respond_habitly_follow_request(request_id, decision);
end
$$;

-- ─────────────────────────────────────────────
-- 6. 權限：新函式只給登入的人；內部用的判斷函式（is_private、can_view_user、user_card、notify_follow）不給直接呼叫，
--    由上面的函式以擁有者身分呼叫
-- ─────────────────────────────────────────────
revoke execute on function
  public.habitly_is_private(uuid),
  public.habitly_can_view_user(uuid),
  public.habitly_user_card(uuid),
  public.habitly_notify_follow(uuid, text),
  public.follow_habitly_user(text),
  public.unfollow_habitly_user(text),
  public.respond_habitly_follow_request(uuid, text),
  public.remove_habitly_follower(text),
  public.get_habitly_follow_list(text, text),
  public.search_habitly_users(text),
  public.get_habitly_follow_suggestions()
from public, anon;
grant execute on function
  public.follow_habitly_user(text),
  public.unfollow_habitly_user(text),
  public.respond_habitly_follow_request(uuid, text),
  public.remove_habitly_follower(text),
  public.get_habitly_follow_list(text, text),
  public.search_habitly_users(text),
  public.get_habitly_follow_suggestions()
to authenticated;
-- Supabase 預設會把 public 裡新函式的執行權給 authenticated，內部用的輔助函式要另外收回
-- （不然登入的人能直接呼叫 habitly_notify_follow 假造追蹤通知）
revoke execute on function
  public.habitly_is_private(uuid),
  public.habitly_can_view_user(uuid),
  public.habitly_user_card(uuid),
  public.habitly_notify_follow(uuid, text)
from authenticated;

commit;
