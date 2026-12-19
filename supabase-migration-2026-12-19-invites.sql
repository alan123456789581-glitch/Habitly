-- Habitly 2026-12-19：邀請連結、使用者個人頁
-- 在 Supabase SQL Editor 整份執行。可以重複執行。只新增函式和調整這幾個新函式的權限，不刪任何東西。
begin;

-- ─────────────────────────────────────────────
-- 1. 邀請連結預覽：還沒登入也能看到「誰邀請你一起做什麼」
--    共同習慣的編號本來就是加入用的憑證（貼文上也帶著），拿到連結的人本來就能加入，
--    所以這裡只多回傳習慣設定、人數，以及邀請人（必須是這個共同習慣的成員）
-- ─────────────────────────────────────────────
create or replace function public.get_habitly_invite(target_group uuid, inviter_handle text default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when g.id is null then null else jsonb_build_object(
    'id', g.id,
    'habit', g.habit,
    'member_count', (select count(*) from public.habitly_habit_members m where m.group_id = g.id),
    'is_member', auth.uid() is not null and exists (
      select 1 from public.habitly_habit_members m where m.group_id = g.id and m.user_id = auth.uid()
    ),
    'inviter', (
      select jsonb_build_object(
        'handle', p.data->'user'->>'handle',
        'name', p.data->'user'->>'name',
        'color', p.data->'user'->>'color'
      )
      from public.habitly_habit_members m
      join public.habitly_profiles p on p.user_id = m.user_id
      where m.group_id = g.id
        and coalesce(inviter_handle, '') <> ''
        and lower(p.data->'user'->>'handle') = lower(trim(both '@' from inviter_handle))
      limit 1
    )
  ) end
  from (select target_group as wanted) w
  left join public.habitly_habit_groups g on g.id = w.wanted
$$;

-- 從邀請連結加入後通知邀請人（沒有邀請人或邀請人已離開時通知建立者）；同一人同一個習慣只通知一次
create or replace function public.notify_habitly_invite_join(target_group uuid, inviter_handle text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare target_user uuid;
declare habit_name text;
begin
  if auth.uid() is null or not public.habitly_is_group_member(target_group) then return; end if;
  select habit->>'name' into habit_name from public.habitly_habit_groups where id = target_group;
  if coalesce(inviter_handle, '') <> '' then
    select m.user_id into target_user
    from public.habitly_habit_members m
    join public.habitly_profiles p on p.user_id = m.user_id
    where m.group_id = target_group
      and lower(p.data->'user'->>'handle') = lower(trim(both '@' from inviter_handle))
    limit 1;
  end if;
  if target_user is null then
    select g.owner_id into target_user
    from public.habitly_habit_groups g
    join public.habitly_habit_members m on m.group_id = g.id and m.user_id = g.owner_id
    where g.id = target_group;
  end if;
  if target_user is null or target_user = auth.uid() then return; end if;
  if exists (
    select 1 from public.habitly_notifications
    where type = 'join' and actor_id = auth.uid() and user_id = target_user
      and post_id is null and detail = left(coalesce(habit_name, ''), 80)
  ) then return; end if;
  insert into public.habitly_notifications (user_id, actor_id, type, detail)
    values (target_user, auth.uid(), 'join', left(coalesce(habit_name, ''), 80));
end
$$;

-- ─────────────────────────────────────────────
-- 2. 使用者個人頁：名字、和我的關係、正在一起養成的習慣、最近的貼文
--    私人帳號只有自己和好友看得到習慣與貼文（和動態的規則一樣）
-- ─────────────────────────────────────────────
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
declare relation text := 'none';
declare incoming_id uuid;
declare is_private boolean;
declare can_view boolean;
begin
  if me is null then return null; end if;
  select p.user_id, p.data into target_id, target_data
  from public.habitly_profiles p
  where lower(p.data->'user'->>'handle') = lower(trim(both '@' from coalesce(target_handle, '')))
  limit 1;
  if target_id is null then return null; end if;

  if target_id = me then
    relation := 'me';
  elsif exists (
    select 1 from public.habitly_friend_requests r
    where r.status = 'accepted'
      and ((r.sender_id = me and r.recipient_id = target_id) or (r.sender_id = target_id and r.recipient_id = me))
  ) then
    relation := 'friend';
  else
    select r.id into incoming_id from public.habitly_friend_requests r
    where r.sender_id = target_id and r.recipient_id = me and r.status = 'pending'
    limit 1;
    if incoming_id is not null then
      relation := 'incoming';
    elsif exists (
      select 1 from public.habitly_friend_requests r
      where r.sender_id = me and r.recipient_id = target_id and r.status = 'pending'
    ) then
      relation := 'outgoing';
    end if;
  end if;

  is_private := coalesce(target_data->'settings'->>'private', 'false') = 'true';
  can_view := relation in ('me', 'friend') or not is_private;

  return jsonb_build_object(
    'handle', target_data->'user'->>'handle',
    'name', target_data->'user'->>'name',
    'color', target_data->'user'->>'color',
    'relation', relation,
    'request_id', incoming_id,
    'is_private', is_private,
    'can_view', can_view,
    'friend_count', (
      select count(*) from public.habitly_friend_requests r
      where r.status = 'accepted' and (r.sender_id = target_id or r.recipient_id = target_id)
    ),
    'group_count', case when can_view then (
      select count(*) from public.habitly_habit_members m where m.user_id = target_id
    ) else 0 end,
    -- 正在一起養成的習慣：對方在每個共同習慣裡最近的完成日期（成員本來就看得到這些）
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
        where pp.user_id = target_id and public.habitly_can_view_post(pp.id)
        order by pp.created_at desc
        limit 10
      ) po
    ), '[]'::jsonb) else '[]'::jsonb end
  );
end
$$;

-- 好友列表多回傳頭像顏色（個人頁和好友列表的頭像一致）
create or replace function public.get_habitly_social_state()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'incoming', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'handle', p.data->'user'->>'handle',
        'name', p.data->'user'->>'name', 'color', p.data->'user'->>'color', 'created_at', r.created_at
      ) order by r.created_at desc)
      from public.habitly_friend_requests r
      join public.habitly_profiles p on p.user_id = r.sender_id
      where r.recipient_id = auth.uid() and r.status = 'pending'
    ), '[]'::jsonb),
    'friends', coalesce((
      select jsonb_agg(jsonb_build_object(
        'handle', p.data->'user'->>'handle',
        'name', p.data->'user'->>'name',
        'color', p.data->'user'->>'color'
      ))
      from public.habitly_friend_requests r
      join public.habitly_profiles p on p.user_id = case when r.sender_id = auth.uid() then r.recipient_id else r.sender_id end
      where (r.sender_id = auth.uid() or r.recipient_id = auth.uid()) and r.status = 'accepted'
    ), '[]'::jsonb)
  )
$$;

-- 權限：Supabase 預設讓所有人（public）都能呼叫新函式，先收回，再只給需要的人。
-- 邀請預覽要在登入畫面用，所以刻意開放給沒登入的訪客（anon）；其他只給登入的人。
revoke execute on function public.notify_habitly_invite_join(uuid, text) from public, anon;
revoke execute on function public.get_habitly_user_profile(text, date) from public, anon;
grant execute on function public.get_habitly_invite(uuid, text) to anon, authenticated;
grant execute on function public.notify_habitly_invite_join(uuid, text) to authenticated;
grant execute on function public.get_habitly_user_profile(text, date) to authenticated;
grant execute on function public.get_habitly_social_state() to authenticated;

commit;
