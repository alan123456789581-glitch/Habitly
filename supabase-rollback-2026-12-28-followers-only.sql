-- 新的函式出問題時用：換回 supabase-migration-2026-12-28-followers-only.sql 之前的四個函式（2026-12-28）。
-- 平常不要執行。
--
-- 換回去以後仍然只有核准的粉絲看得到，追蹤也一樣要先核准，不會變回公開：
-- 舊的函式靠 habitly_is_private 判斷，這裡讓它固定是 true。
-- 不同的只有：動態人多時比較慢、再次核准不會通知。
--
-- 不可以把 habitly_is_private 換回去看設定。設定裡都沒有開私人帳號，換回去的瞬間，
-- 大家以為只有粉絲看得到才發的貼文，會變成所有登入的人都看得到。
-- 不刪任何資料，可以重複執行。之後重新執行原本那個檔案就回到新版。

begin;

create or replace function public.habitly_is_private(target uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select true
$$;

CREATE OR REPLACE FUNCTION public.habitly_can_view_user(target uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.follow_habitly_user(target_handle text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.get_habitly_feed_page(scope text DEFAULT 'all'::text, max_count integer DEFAULT 20, before_at timestamp with time zone DEFAULT NULL::timestamp with time zone, before_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with followee_ids as (
    select f.followee_id as user_id from public.habitly_follows f
    where f.follower_id = auth.uid() and f.status = 'accepted'
  ),
  visible as (
    select po.*
    from public.habitly_posts po
    left join public.habitly_profiles author on author.user_id = po.user_id
    where auth.uid() is not null
      and (before_at is null or (po.created_at, po.id) < (before_at, coalesce(before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
      and (scope <> 'following' or po.user_id = auth.uid() or po.user_id in (select user_id from followee_ids))
      and (
        coalesce(author.data->'settings'->>'private', 'false') <> 'true'
        or po.user_id = auth.uid()
        or po.user_id in (select user_id from followee_ids)
      )
      and public.habitly_can_view_post(po.id)
    order by po.created_at desc, po.id desc
    limit least(greatest(coalesce(max_count, 20), 1), 100)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', v.id,
    'body', v.body,
    'created_at', v.created_at,
    'edited_at', v.edited_at,
    'is_mine', v.user_id = auth.uid(),
    'handle', pr.data->'user'->>'handle',
    'name', pr.data->'user'->>'name',
    'color', pr.data->'user'->>'color', 'avatar', public.habitly_avatar_path(pr.data),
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
  ) order by v.created_at desc, v.id desc), '[]'::jsonb)
  from visible v
  left join public.habitly_profiles pr on pr.user_id = v.user_id
$function$;

CREATE OR REPLACE FUNCTION public.habitly_notify_follow(target uuid, kind text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null or target is null or target = auth.uid() then return; end if;
  if exists (
    select 1 from public.habitly_notifications
    where type = 'friend_accept' and actor_id = auth.uid() and user_id = target and detail = kind
  ) then return; end if;
  insert into public.habitly_notifications (user_id, actor_id, type, detail)
    values (target, auth.uid(), 'friend_accept', kind);
end
$function$;

commit;
