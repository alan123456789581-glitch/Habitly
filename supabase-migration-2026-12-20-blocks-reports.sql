-- Habitly 2026-12-20：封鎖與檢舉
-- 在 Supabase SQL Editor 整份執行。可以重複執行。不刪任何既有資料。
--
-- 封鎖（雙向生效）：
--   • 封鎖後，兩個人互相看不到對方的貼文、留言、個人頁和共同習慣裡的貼文，也不能按讚、留言、追蹤
--   • 封鎖時會一併取消兩人之間的追蹤和追蹤要求，並清掉對方給你的通知
--   • 搜尋、推薦名單、粉絲／追蹤中名單都不會出現對方；被封鎖的人看你的個人頁會是「找不到」
--   • 共同習慣的成員名單和打卡紀錄不受影響（大家一起養成的進度照常顯示）
-- 檢舉：
--   • 可以檢舉貼文、留言和使用者；同一則內容每人只算一次，每人 24 小時內最多 20 次
--   • 檢舉後，那則貼文或留言立刻對檢舉的人隱藏
--   • 同一則貼文或留言被 3 個人以上檢舉（不算已駁回的），除了作者以外的人都看不到，等管理者處理
--   • 檢舉紀錄只有管理者能看：Supabase → Table Editor → habitly_reports
--     處理完把 status 改成 resolved（確認違規，內容維持隱藏）或 dismissed（沒問題，內容恢復顯示）
begin;

-- ─────────────────────────────────────────────
-- 1. 資料表
-- ─────────────────────────────────────────────
create table if not exists public.habitly_blocks (
  blocker_id uuid not null references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint habitly_blocks_not_self check (blocker_id <> blocked_id)
);
create index if not exists habitly_blocks_blocked_idx on public.habitly_blocks (blocked_id);
alter table public.habitly_blocks enable row level security;
drop policy if exists "Users can read their own blocks" on public.habitly_blocks;
create policy "Users can read their own blocks"
  on public.habitly_blocks for select to authenticated
  using (blocker_id = (select auth.uid()));
revoke all on table public.habitly_blocks from public, anon;
revoke insert, update, delete, truncate, references, trigger on table public.habitly_blocks from authenticated;
grant select on table public.habitly_blocks to authenticated;

create table if not exists public.habitly_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users (id) on delete cascade,
  target_kind text not null check (target_kind in ('post', 'comment', 'user')),
  target_id uuid not null,
  target_user_id uuid references auth.users (id) on delete set null,
  reason text not null check (reason in ('spam', 'harassment', 'inappropriate', 'other')),
  detail text check (char_length(detail) <= 500),
  snapshot jsonb,
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at timestamptz not null default now(),
  constraint habitly_reports_once unique (reporter_id, target_kind, target_id)
);
create index if not exists habitly_reports_target_idx on public.habitly_reports (target_kind, target_id);
create index if not exists habitly_reports_status_idx on public.habitly_reports (status, created_at desc);
create index if not exists habitly_reports_target_user_idx on public.habitly_reports (target_user_id);
alter table public.habitly_reports enable row level security;
-- 沒有任何規則：只能透過下面的函式新增，只有管理者（Supabase 後台）看得到
revoke all on table public.habitly_reports from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 2. 內部判斷函式
-- ─────────────────────────────────────────────
-- 兩個人之間有沒有任一方封鎖對方
create or replace function public.habitly_blocked_between(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select a is not null and b is not null and exists (
    select 1 from public.habitly_blocks bl
    where (bl.blocker_id = a and bl.blocked_id = b) or (bl.blocker_id = b and bl.blocked_id = a)
  )
$$;

-- 內容被檢舉到要先藏起來：3 個人以上檢舉、還沒被駁回
create or replace function public.habitly_report_hidden(kind text, target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select (
    select count(*) from public.habitly_reports r
    where r.target_kind = kind and r.target_id = target and r.status <> 'dismissed'
  ) >= 3
$$;

-- 我自己檢舉過的內容
create or replace function public.habitly_reported_by_me(kind text, target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.habitly_reports r
    where r.reporter_id = auth.uid() and r.target_kind = kind and r.target_id = target
  )
$$;

-- 看得到某個人：加上「雙方沒有封鎖」
create or replace function public.habitly_can_view_user(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and (
    target = auth.uid()
    or (
      not public.habitly_blocked_between(auth.uid(), target)
      and (
        not public.habitly_is_private(target)
        or exists (
          select 1 from public.habitly_follows f
          where f.follower_id = auth.uid() and f.followee_id = target and f.status = 'accepted'
        )
      )
    )
  )
$$;

-- 看得到某則貼文：作者看得到；別人要看得到作者，而且不是自己檢舉過、也沒被多人檢舉藏起來
-- （按讚、留言、讀貼文資料表的權限規則都是用這個判斷，所以封鎖和檢舉在資料庫層就生效）
create or replace function public.habitly_can_view_post(target_post uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.habitly_posts po
    where po.id = target_post
      and (
        po.user_id = auth.uid()
        or (
          public.habitly_can_view_user(po.user_id)
          and not public.habitly_reported_by_me('post', po.id)
          and not public.habitly_report_hidden('post', po.id)
        )
      )
  )
$$;

-- ─────────────────────────────────────────────
-- 3. 封鎖、檢舉的函式
-- ─────────────────────────────────────────────
create or replace function public.block_habitly_user(target_handle text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare target_id uuid;
begin
  if auth.uid() is null then raise exception '請先登入'; end if;
  target_id := public.find_habitly_user(target_handle);
  if target_id is null then raise exception '找不到這個使用者 ID'; end if;
  if target_id = auth.uid() then raise exception '不能封鎖自己'; end if;
  insert into public.habitly_blocks (blocker_id, blocked_id) values (auth.uid(), target_id)
    on conflict do nothing;
  delete from public.habitly_follows
    where (follower_id = auth.uid() and followee_id = target_id)
       or (follower_id = target_id and followee_id = auth.uid());
  delete from public.habitly_notifications where user_id = auth.uid() and actor_id = target_id;
  return true;
end
$$;

create or replace function public.unblock_habitly_user(target_handle text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare target_id uuid;
begin
  if auth.uid() is null then raise exception '請先登入'; end if;
  target_id := public.find_habitly_user(target_handle);
  if target_id is null then return false; end if;
  delete from public.habitly_blocks where blocker_id = auth.uid() and blocked_id = target_id;
  return found;
end
$$;

create or replace function public.get_habitly_blocks()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'handle', p.data->'user'->>'handle',
    'name', p.data->'user'->>'name',
    'color', p.data->'user'->>'color',
    'created_at', b.created_at
  ) order by b.created_at desc), '[]'::jsonb)
  from public.habitly_blocks b
  join public.habitly_profiles p on p.user_id = b.blocked_id
  where b.blocker_id = auth.uid()
$$;

-- target_ref：貼文和留言給 id，使用者給使用者 ID（handle）
create or replace function public.report_habitly_content(target_kind text, target_ref text, reason text, detail text default null)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare me uuid := auth.uid();
declare ref_id uuid;
declare owner uuid;
declare snap jsonb;
declare clean_detail text := nullif(left(trim(coalesce(detail, '')), 500), '');
begin
  if me is null then raise exception '請先登入'; end if;
  if target_kind not in ('post', 'comment', 'user') then raise exception '無效的檢舉對象'; end if;
  if reason not in ('spam', 'harassment', 'inappropriate', 'other') then raise exception '請選擇檢舉原因'; end if;
  if (select count(*) from public.habitly_reports r where r.reporter_id = me and r.created_at > now() - interval '24 hours') >= 20 then
    raise exception '今天檢舉的次數太多了，請明天再試';
  end if;

  if target_kind = 'user' then
    ref_id := public.find_habitly_user(target_ref);
    if ref_id is null or public.habitly_blocked_between(me, ref_id) and not exists (
      select 1 from public.habitly_blocks b where b.blocker_id = me and b.blocked_id = ref_id
    ) then raise exception '找不到這個使用者 ID'; end if;
    owner := ref_id;
    select jsonb_build_object('handle', p.data->'user'->>'handle', 'name', p.data->'user'->>'name', 'bio', p.data->'user'->>'bio')
      into snap from public.habitly_profiles p where p.user_id = ref_id;
  else
    if coalesce(target_ref, '') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception '找不到這則內容';
    end if;
    ref_id := target_ref::uuid;
    if target_kind = 'post' then
      select po.user_id, jsonb_build_object('body', po.body, 'image_path', po.image_path, 'habit', po.habit->>'name', 'created_at', po.created_at)
        into owner, snap from public.habitly_posts po where po.id = ref_id;
      -- 已經檢舉過的貼文對自己是隱藏的，重複送出也當作成功
      if owner is null or (not public.habitly_can_view_post(ref_id) and not public.habitly_reported_by_me('post', ref_id)) then
        raise exception '找不到這則貼文';
      end if;
    else
      select c.user_id, jsonb_build_object('body', c.body, 'post_id', c.post_id, 'created_at', c.created_at)
        into owner, snap from public.habitly_post_comments c where c.id = ref_id;
      if owner is null or not exists (
        select 1 from public.habitly_post_comments c
        where c.id = ref_id and (public.habitly_can_view_post(c.post_id) or public.habitly_reported_by_me('post', c.post_id))
      ) then
        raise exception '找不到這則留言';
      end if;
    end if;
  end if;

  if owner = me then raise exception '不能檢舉自己的內容'; end if;
  snap := coalesce(snap, '{}'::jsonb) || jsonb_build_object(
    'author_handle', (select p.data->'user'->>'handle' from public.habitly_profiles p where p.user_id = owner)
  );
  insert into public.habitly_reports (reporter_id, target_kind, target_id, target_user_id, reason, detail, snapshot)
    values (me, target_kind, ref_id, owner, reason, clean_detail, snap)
    on conflict on constraint habitly_reports_once do nothing;
  return true;
end
$$;

-- ─────────────────────────────────────────────
-- 4. 既有函式加上封鎖、檢舉的判斷（內容和原本一樣，只多了條件）
-- ─────────────────────────────────────────────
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
      and public.habitly_can_view_post(po.id)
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

-- 留言：不顯示雙方有封鎖的人的留言、自己檢舉過的留言、被多人檢舉藏起來的留言（自己的留言一律顯示）
create or replace function public.get_habitly_comments(target_post uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when not public.habitly_can_view_post(target_post) then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id,
      'body', c.body,
      'created_at', c.created_at,
      'is_mine', c.user_id = auth.uid(),
      'can_delete', c.user_id = auth.uid() or po.user_id = auth.uid(),
      'handle', pr.data->'user'->>'handle',
      'name', pr.data->'user'->>'name',
      'color', pr.data->'user'->>'color'
    ) order by c.created_at)
    from (
      select * from public.habitly_post_comments cc
      where cc.post_id = target_post
        and (
          cc.user_id = auth.uid()
          or (
            not public.habitly_blocked_between(auth.uid(), cc.user_id)
            and not public.habitly_reported_by_me('comment', cc.id)
            and not public.habitly_report_hidden('comment', cc.id)
          )
        )
      order by cc.created_at
      limit 200
    ) c
    join public.habitly_posts po on po.id = c.post_id
    left join public.habitly_profiles pr on pr.user_id = c.user_id
  ), '[]'::jsonb) end
$$;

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
  if exists (select 1 from public.habitly_blocks b where b.blocker_id = auth.uid() and b.blocked_id = target_id) then
    raise exception '你已經封鎖這個人，要先解除封鎖才能追蹤';
  end if;
  if public.habitly_blocked_between(auth.uid(), target_id) then raise exception '找不到這個使用者 ID'; end if;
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
        and not public.habitly_blocked_between(auth.uid(), p.user_id)
      order by rank, handle
      limit 20
    ) x
  ), '[]'::jsonb);
end
$$;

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
      and not public.habitly_blocked_between(auth.uid(), c.user_id)
    order by c.shared desc, c.follows_me desc
    limit 10
  ) c
$$;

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
        and not public.habitly_blocked_between(auth.uid(), case when kind = 'following' then f.followee_id else f.follower_id end)
      order by f.created_at desc
      limit 500
    ) x
  ), '[]'::jsonb);
end
$$;

create or replace function public.get_habitly_notifications(max_count integer default 50)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'unread', (
      select count(*) from public.habitly_notifications n
      where n.user_id = auth.uid() and n.read_at is null
        and not public.habitly_blocked_between(auth.uid(), n.actor_id)
    ),
    'items', coalesce((
      select jsonb_agg(x.item order by x.created_at desc)
      from (
        select n.created_at, jsonb_build_object(
          'id', n.id,
          'type', n.type,
          'post_id', n.post_id,
          'detail', n.detail,
          'read', n.read_at is not null,
          'created_at', n.created_at,
          'handle', actor.data->'user'->>'handle',
          'name', actor.data->'user'->>'name',
          'color', actor.data->'user'->>'color'
        ) as item
        from public.habitly_notifications n
        left join public.habitly_profiles actor on actor.user_id = n.actor_id
        where n.user_id = auth.uid()
          and not public.habitly_blocked_between(auth.uid(), n.actor_id)
        order by n.created_at desc
        limit least(greatest(coalesce(max_count, 50), 1), 100)
      ) x
    ), '[]'::jsonb)
  )
$$;

-- 個人頁：被對方封鎖時當作找不到；自己封鎖對方時回傳 blocked = true，畫面顯示「解除封鎖」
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
declare blocked_by_me boolean;
begin
  if me is null then return null; end if;
  target_id := public.find_habitly_user(target_handle);
  if target_id is null then return null; end if;
  blocked_by_me := exists (select 1 from public.habitly_blocks b where b.blocker_id = me and b.blocked_id = target_id);
  if not blocked_by_me and public.habitly_blocked_between(me, target_id) then return null; end if;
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
    'blocked', blocked_by_me,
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
          and public.habitly_can_view_post(pp.id)
        order by pp.created_at desc
        limit 30
      ) po
    ), '[]'::jsonb) else '[]'::jsonb end
  );
end
$$;

-- ─────────────────────────────────────────────
-- 5. 權限：新的操作函式只給登入的人；內部判斷函式不給直接呼叫
--    （habitly_blocked_between 能拿任意兩個人查，開放的話等於讓人查誰封鎖了誰）
-- ─────────────────────────────────────────────
revoke execute on function
  public.habitly_blocked_between(uuid, uuid),
  public.habitly_report_hidden(text, uuid),
  public.habitly_reported_by_me(text, uuid),
  public.block_habitly_user(text),
  public.unblock_habitly_user(text),
  public.get_habitly_blocks(),
  public.report_habitly_content(text, text, text, text)
from public, anon;
revoke execute on function
  public.habitly_blocked_between(uuid, uuid),
  public.habitly_report_hidden(text, uuid),
  public.habitly_reported_by_me(text, uuid)
from authenticated;
grant execute on function
  public.block_habitly_user(text),
  public.unblock_habitly_user(text),
  public.get_habitly_blocks(),
  public.report_habitly_content(text, text, text, text)
to authenticated;

commit;
