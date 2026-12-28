-- Habitly 2026-12-28：檢舉通知和停用帳號的修復檔。平常不用執行
-- 什麼時候用：執行 supabase-migration-2026-12-28-report-alerts.sql 之後，動態、個人頁、通知或發文壞掉，而且確定是那份 SQL 造成的。
-- 做什麼：五個函式換回那份 SQL 之前的內容，拿掉停用的檢查。
-- 注意：執行後，停用的帳號又能發文、別人又看得到，我們隱藏的內容也會再出現（三個人檢舉自動隱藏的不受影響）。
-- 紀錄都還在，修好後重新執行 migration 就會恢復生效。
-- 「只有核准的粉絲看得到」不受影響。不刪任何資料，檢舉信照常寄，雲端函式不用動。可以重複執行。
begin;

set local lock_timeout = '5s';

drop trigger if exists habitly_refuse_suspended on public.habitly_posts;
drop trigger if exists habitly_refuse_suspended on public.habitly_post_comments;
drop trigger if exists habitly_refuse_suspended on public.habitly_post_likes;
drop trigger if exists habitly_refuse_suspended on public.habitly_follows;
drop trigger if exists habitly_refuse_suspended on public.habitly_habit_groups;
drop trigger if exists habitly_refuse_suspended on public.habitly_habit_members;
drop trigger if exists habitly_refuse_suspended on public.habitly_notifications;

CREATE OR REPLACE FUNCTION public.habitly_blocked_between(a uuid, b uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select a is not null and b is not null and exists (
    select 1 from public.habitly_blocks bl
    where (bl.blocker_id = a and bl.blocked_id = b) or (bl.blocker_id = b and bl.blocked_id = a)
  )
$function$;

CREATE OR REPLACE FUNCTION public.habitly_invite_blocked(target_group uuid, inviter_handle text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select auth.uid() is not null
    and not public.habitly_is_group_member(target_group)
    and (
      -- 建立者
      exists (
        select 1 from public.habitly_habit_groups g
        where g.id = target_group and public.habitly_blocked_between(auth.uid(), g.owner_id)
      )
      -- 邀請連結上的邀請人（要真的是成員才算）
      or exists (
        select 1 from public.habitly_profiles p
        join public.habitly_habit_members m on m.user_id = p.user_id and m.group_id = target_group
        where coalesce(inviter_handle, '') <> ''
          and lower(p.data->'user'->>'handle') = lower(trim(both '@' from inviter_handle))
          and public.habitly_blocked_between(auth.uid(), p.user_id)
      )
    )
$function$;

CREATE OR REPLACE FUNCTION public.get_habitly_social_state()
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with following as (
    select f.followee_id as user_id, f.status, f.created_at from public.habitly_follows f
    where f.follower_id = auth.uid()
  )
  select jsonb_build_object(
    'incoming', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'handle', p.data->'user'->>'handle',
        'name', p.data->'user'->>'name', 'color', p.data->'user'->>'color', 'avatar', public.habitly_avatar_path(p.data), 'created_at', f.created_at
      ) order by f.created_at desc)
      from public.habitly_follows f
      join public.habitly_profiles p on p.user_id = f.follower_id
      where f.followee_id = auth.uid() and f.status = 'pending'
    ), '[]'::jsonb),
    'following', coalesce((
      select jsonb_agg(jsonb_build_object(
        'handle', p.data->'user'->>'handle', 'name', p.data->'user'->>'name',
        'color', p.data->'user'->>'color', 'avatar', public.habitly_avatar_path(p.data), 'status', fo.status
      ) order by fo.created_at desc)
      from following fo
      join public.habitly_profiles p on p.user_id = fo.user_id
    ), '[]'::jsonb),
    'friends', coalesce((
      select jsonb_agg(jsonb_build_object(
        'handle', p.data->'user'->>'handle', 'name', p.data->'user'->>'name', 'color', p.data->'user'->>'color', 'avatar', public.habitly_avatar_path(p.data)
      ) order by fo.created_at desc)
      from following fo
      join public.habitly_profiles p on p.user_id = fo.user_id
      where fo.status = 'accepted'
    ), '[]'::jsonb),
    'following_count', (select count(*) from following where status = 'accepted'),
    'follower_count', (select count(*) from public.habitly_follows f where f.followee_id = auth.uid() and f.status = 'accepted')
  )
$function$;

CREATE OR REPLACE FUNCTION public.habitly_report_hidden(kind text, target uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select (
    select count(*) from public.habitly_reports r
    where r.target_kind = kind and r.target_id = target and r.status <> 'dismissed'
  ) >= 3
$function$;

CREATE OR REPLACE FUNCTION public.get_habitly_notifications(max_count integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

commit;
