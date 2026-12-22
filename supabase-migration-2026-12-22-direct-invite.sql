-- Habitly 2026-12-22：在 App 內直接邀請好友加入共同習慣
-- 在 Supabase SQL Editor 整份執行。可以重複執行。只新增欄位、索引和函式，並放寬通知種類，不刪任何資料。
--
--   • 可以邀請的人：自己的粉絲和追蹤中的人（已接受的追蹤），封鎖的人不會出現
--   • 要是那個共同習慣的成員才能邀請別人
--   • 同一個人、同一個習慣，7 天內只能邀請一次；一個人一天最多邀請 50 次，避免洗版
--   • 邀請是一則通知（type = 'invite'），推播和已讀都沿用原本的通知
begin;

alter table public.habitly_notifications add column if not exists group_id uuid
  references public.habitly_habit_groups(id) on delete cascade;
alter table public.habitly_notifications drop constraint if exists habitly_notifications_type_check;
alter table public.habitly_notifications add constraint habitly_notifications_type_check
  check (type in ('like', 'comment', 'join', 'friend_accept', 'invite'));
-- 同一個人對同一個人、同一個習慣只留一則邀請，連按兩下也不會重複
create unique index if not exists habitly_notifications_invite_idx
  on public.habitly_notifications (group_id, user_id, actor_id) where type = 'invite';

-- 可以邀請誰：互相追蹤的排前面。status：member 已加入、invited 7 天內邀請過、none 可以邀請
create or replace function public.get_habitly_invite_candidates(target_group uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare me uuid := auth.uid();
begin
  if me is null or not public.habitly_is_group_member(target_group) then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'handle', p.data->'user'->>'handle',
      'name', p.data->'user'->>'name',
      'color', p.data->'user'->>'color',
      'avatar', public.habitly_avatar_path(p.data),
      'status', case
        when exists (select 1 from public.habitly_habit_members m where m.group_id = target_group and m.user_id = x.user_id) then 'member'
        when exists (
          select 1 from public.habitly_notifications n
          where n.type = 'invite' and n.group_id = target_group and n.user_id = x.user_id and n.actor_id = me
            and n.created_at > now() - interval '7 days'
        ) then 'invited'
        else 'none' end
    ) order by x.links desc, x.latest desc)
    from (
      select f.user_id, count(*) as links, max(f.created_at) as latest
      from (
        select followee_id as user_id, created_at from public.habitly_follows where follower_id = me and status = 'accepted'
        union all
        select follower_id, created_at from public.habitly_follows where followee_id = me and status = 'accepted'
      ) f
      where f.user_id <> me and not public.habitly_blocked_between(me, f.user_id)
      group by f.user_id
      order by links desc, latest desc
      limit 300
    ) x
    join public.habitly_profiles p on p.user_id = x.user_id
    where coalesce(p.data->'user'->>'handle', '') <> ''
  ), '[]'::jsonb);
end
$$;

-- 送出邀請。回傳 sent（已送出）、invited（7 天內邀請過）、member（對方已經加入）
create or replace function public.invite_habitly_user(target_group uuid, target_handle text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare me uuid := auth.uid();
declare target_id uuid;
declare habit_name text;
begin
  if me is null then raise exception '請先登入'; end if;
  if not public.habitly_is_group_member(target_group) then raise exception '你不在這個共同習慣裡'; end if;
  select p.user_id into target_id
  from public.habitly_profiles p
  where lower(p.data->'user'->>'handle') = lower(trim(both '@' from coalesce(target_handle, '')))
  limit 1;
  -- 封鎖、沒有追蹤關係和找不到人都回同一句，不透露是哪一種
  if target_id is null or target_id = me
    or public.habitly_blocked_between(me, target_id)
    or not exists (
      select 1 from public.habitly_follows f
      where f.status = 'accepted'
        and ((f.follower_id = me and f.followee_id = target_id) or (f.follower_id = target_id and f.followee_id = me))
    ) then
    raise exception '只能邀請你的粉絲或追蹤中的人';
  end if;
  if exists (select 1 from public.habitly_habit_members m where m.group_id = target_group and m.user_id = target_id) then
    return 'member';
  end if;
  -- 同一個人的邀請排隊處理，才算得準今天送了幾次
  perform pg_advisory_xact_lock(hashtextextended('habitly-invite:' || me::text, 0));
  if exists (
    select 1 from public.habitly_notifications n
    where n.type = 'invite' and n.group_id = target_group and n.user_id = target_id and n.actor_id = me
      and n.created_at > now() - interval '7 days'
  ) then
    return 'invited';
  end if;
  if (
    select count(*) from public.habitly_notifications n
    where n.type = 'invite' and n.actor_id = me and n.created_at > now() - interval '1 day'
  ) >= 50 then
    raise exception '今天的邀請次數已經用完，明天再繼續';
  end if;
  select g.habit->>'name' into habit_name from public.habitly_habit_groups g where g.id = target_group;
  insert into public.habitly_notifications (user_id, actor_id, type, detail, group_id)
    values (target_id, me, 'invite', left(coalesce(habit_name, ''), 80), target_group)
  on conflict (group_id, user_id, actor_id) where type = 'invite'
    do update set created_at = now(), read_at = null, pushed_at = null, detail = excluded.detail;
  return 'sent';
end
$$;

-- 通知多回傳 group_id，以及是不是已經加入那個共同習慣（邀請用）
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
          'group_id', n.group_id,
          'joined', n.group_id is not null and exists (
            select 1 from public.habitly_habit_members m where m.group_id = n.group_id and m.user_id = auth.uid()
          ),
          'detail', n.detail,
          'read', n.read_at is not null,
          'created_at', n.created_at,
          'handle', actor.data->'user'->>'handle',
          'name', actor.data->'user'->>'name',
          'color', actor.data->'user'->>'color', 'avatar', public.habitly_avatar_path(actor.data)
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

revoke execute on function public.get_habitly_invite_candidates(uuid) from public, anon;
revoke execute on function public.invite_habitly_user(uuid, text) from public, anon;
grant execute on function public.get_habitly_invite_candidates(uuid) to authenticated;
grant execute on function public.invite_habitly_user(uuid, text) to authenticated;

commit;
