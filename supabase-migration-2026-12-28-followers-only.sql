-- 移除公開帳號（2026-12-28）
-- 每個帳號都照原本「私人帳號」的規則：追蹤一律先送要求，對方核准後才看得到貼文、習慣、完成日期、粉絲和追蹤中名單。
-- 追蹤是單向的：A 追蹤 B，不代表 B 看得到 A。
--
-- 不看個人資料裡的 settings.private：不管存什麼、舊版網頁送什麼，都不會變回公開。
-- 另外改一件事：以前同兩個人的「接受了你的追蹤要求」只會通知一次，取消追蹤後重新要求、再被核准就收不到。
-- 現在每次核准都通知，同兩個人一天最多 3 次（台灣 0 點重新算）。
-- 只換掉六個函式，不改資料表和權限規則（貼文、按讚、留言的規則都靠這些函式判斷），也不改任何人的資料和設定。
-- 已經核准的追蹤全部保留。共同習慣的夥伴互看完成日期、邀請、封鎖、檢舉、搜尋都不變。
-- 回傳的 is_private 固定是 true，還沒更新的舊版網頁才會顯示正確。
-- 可以重複執行。網頁先後更新都能用。
--
-- 退回：執行 supabase-rollback-2026-12-28-followers-only.sql。它換回舊的函式，但仍然只有粉絲看得到。
-- 不可以把 habitly_is_private 換回去看設定：大家以為只有粉絲看得到才發的貼文，會馬上變成所有登入的人都看得到。

begin;

-- 1. 是不是私人帳號：一律是
create or replace function public.habitly_is_private(target uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select true
$$;

-- 2. 看不看得到這個人的內容：本人，或已經核准的粉絲；互相封鎖的看不到
create or replace function public.habitly_can_view_user(target uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null and (
    target = auth.uid()
    or (
      exists (
        select 1 from public.habitly_follows f
        where f.follower_id = auth.uid() and f.followee_id = target and f.status = 'accepted'
      )
      and not public.habitly_blocked_between(auth.uid(), target)
    )
  )
$$;

-- 3. 名片（搜尋、推薦、名單）
create or replace function public.habitly_user_card(target uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'handle', p.data->'user'->>'handle',
    'name', p.data->'user'->>'name',
    'color', p.data->'user'->>'color', 'avatar', public.habitly_avatar_path(p.data),
    'is_me', p.user_id = auth.uid(),
    'is_private', true,
    'following', coalesce((select f.status from public.habitly_follows f where f.follower_id = auth.uid() and f.followee_id = p.user_id), 'none'),
    'follows_me', coalesce((select f.status from public.habitly_follows f where f.follower_id = p.user_id and f.followee_id = auth.uid()), 'none')
  )
  from public.habitly_profiles p
  where p.user_id = target
$$;

-- 4. 追蹤：一律先送要求
create or replace function public.follow_habitly_user(target_handle text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare target_id uuid;
declare current_status text;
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
  if current_status is not null then return jsonb_build_object('status', current_status); end if;

  perform public.habitly_limit_action('follow', 50, 200);
  times := public.habitly_count_action('follow:' || target_id, 1440);
  -- request_pushed_at 先填好＝不推播，追蹤要求照樣會出現在對方的通知裡
  -- 已經有紀錄就不動：另一個分頁剛送出、對方剛好核准時，不能把「已核准」改回「等待中」
  insert into public.habitly_follows (follower_id, followee_id, status, request_pushed_at)
    values (auth.uid(), target_id, 'pending', case when times > 3 then now() end)
    on conflict (follower_id, followee_id) do nothing;
  select status into current_status from public.habitly_follows where follower_id = auth.uid() and followee_id = target_id;
  return jsonb_build_object('status', coalesce(current_status, 'pending'));
end
$$;

-- 5. 動態：只從自己和已核准追蹤的人裡面找，不用把所有人的貼文都檢查一遍。
--    「全部」和「追蹤中」現在內容一樣，參數留著給舊版網頁用
create or replace function public.get_habitly_feed_page(
  scope text default 'all', max_count integer default 20,
  before_at timestamptz default null, before_id uuid default null
)
returns jsonb
language sql stable security definer set search_path = public
as $$
  with visible as (
    select po.*
    from public.habitly_posts po
    where auth.uid() is not null
      and (before_at is null or (po.created_at, po.id) < (before_at, coalesce(before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
      and (
        po.user_id = auth.uid()
        or po.user_id in (
          select f.followee_id from public.habitly_follows f
          where f.follower_id = auth.uid() and f.status = 'accepted'
        )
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
$$;

-- 6. 追蹤要求被核准的通知：每次都通知，同兩個人一天最多 3 次。
--    「開始追蹤你」（follow）不會再產生，留著原本只通知一次的規則
create or replace function public.habitly_notify_follow(target uuid, kind text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or target is null or target = auth.uid() then return; end if;
  if kind = 'follow_accept' then
    if public.habitly_count_action('follow_accept:' || target, 1440) > 3 then return; end if;
  elsif exists (
    select 1 from public.habitly_notifications
    where type = 'friend_accept' and actor_id = auth.uid() and user_id = target and detail = kind
  ) then return;
  end if;
  insert into public.habitly_notifications (user_id, actor_id, type, detail)
    values (target, auth.uid(), 'friend_accept', kind);
end
$$;

-- 7. 權限和原本一樣：前四個只給其他函式用，後兩個只給登入的人
revoke execute on function public.habitly_is_private(uuid), public.habitly_can_view_user(uuid), public.habitly_user_card(uuid),
  public.habitly_notify_follow(uuid, text)
  from public, anon, authenticated;
revoke execute on function public.follow_habitly_user(text), public.get_habitly_feed_page(text, integer, timestamptz, uuid)
  from public, anon;
grant execute on function public.follow_habitly_user(text), public.get_habitly_feed_page(text, integer, timestamptz, uuid)
  to authenticated;

commit;
