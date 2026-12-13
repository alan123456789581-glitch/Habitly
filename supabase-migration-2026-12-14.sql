-- Habitly 2026-12-14：貼文照片、留言、通知、共同習慣
-- 在 Supabase SQL Editor 整份執行。可以重複執行。
-- 需要先執行過 supabase-migration-2026-12.sql。
begin;

-- ─────────────────────────────────────────────
-- 共用：目前使用者能不能看到這則貼文（私人帳號只給自己和好友看）
-- ─────────────────────────────────────────────
alter table public.habitly_posts add column if not exists habit jsonb;

create or replace function public.habitly_can_view_post(target_post uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.habitly_posts po
    left join public.habitly_profiles author on author.user_id = po.user_id
    where po.id = target_post
      and auth.uid() is not null
      and (
        po.user_id = auth.uid()
        or coalesce(author.data->'settings'->>'private', 'false') <> 'true'
        or exists (
          select 1 from public.habitly_friend_requests r
          where r.status = 'accepted'
            and ((r.sender_id = auth.uid() and r.recipient_id = po.user_id)
              or (r.recipient_id = auth.uid() and r.sender_id = po.user_id))
        )
      )
  )
$$;

-- ─────────────────────────────────────────────
-- 1. 貼文照片
-- ─────────────────────────────────────────────
alter table public.habitly_posts add column if not exists image_path text;

-- 有照片時文字可以留白；照片只能放在自己的資料夾
alter table public.habitly_posts drop constraint if exists habitly_posts_body_check;
alter table public.habitly_posts drop constraint if exists habitly_posts_content_check;
alter table public.habitly_posts add constraint habitly_posts_content_check check (
  char_length(body) <= 500
  and (char_length(body) >= 1 or image_path is not null)
);
alter table public.habitly_posts drop constraint if exists habitly_posts_image_owner_check;
alter table public.habitly_posts add constraint habitly_posts_image_owner_check check (
  image_path is null or split_part(image_path, '/', 1) = user_id::text
);

-- 照片儲存空間：公開讀取（網址是隨機產生的），每張最大 5 MB
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('habitly-post-images', 'habitly-post-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Habitly users upload own post images" on storage.objects;
create policy "Habitly users upload own post images"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'habitly-post-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Habitly users delete own post images" on storage.objects;
create policy "Habitly users delete own post images"
  on storage.objects for delete to authenticated
  using (bucket_id = 'habitly-post-images' and (storage.foldername(name))[1] = auth.uid()::text);

-- ─────────────────────────────────────────────
-- 2. 留言
-- ─────────────────────────────────────────────
create table if not exists public.habitly_post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.habitly_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 300),
  created_at timestamptz not null default now()
);
create index if not exists habitly_post_comments_post_idx on public.habitly_post_comments (post_id, created_at);
alter table public.habitly_post_comments enable row level security;

-- 讀留言一律透過 get_habitly_comments（會檢查私人帳號）
drop policy if exists "Users can read their own comments" on public.habitly_post_comments;
create policy "Users can read their own comments"
  on public.habitly_post_comments for select using (auth.uid() = user_id);
drop policy if exists "Users can comment on visible posts" on public.habitly_post_comments;
create policy "Users can comment on visible posts"
  on public.habitly_post_comments for insert
  with check (auth.uid() = user_id and public.habitly_can_view_post(post_id));
-- 留言者本人，或貼文作者，可以刪除留言
drop policy if exists "Authors and post owners can delete comments" on public.habitly_post_comments;
create policy "Authors and post owners can delete comments"
  on public.habitly_post_comments for delete
  using (
    auth.uid() = user_id
    or exists (select 1 from public.habitly_posts po where po.id = post_id and po.user_id = auth.uid())
  );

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
    from (select * from public.habitly_post_comments where post_id = target_post order by created_at limit 200) c
    join public.habitly_posts po on po.id = c.post_id
    left join public.habitly_profiles pr on pr.user_id = c.user_id
  ), '[]'::jsonb) end
$$;

-- ─────────────────────────────────────────────
-- 3. 通知：按讚、留言、一起養成、好友接受邀請
-- ─────────────────────────────────────────────
create table if not exists public.habitly_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete cascade,
  type text not null check (type in ('like', 'comment', 'join', 'friend_accept')),
  post_id uuid references public.habitly_posts(id) on delete cascade,
  comment_id uuid references public.habitly_post_comments(id) on delete cascade,
  detail text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists habitly_notifications_user_idx on public.habitly_notifications (user_id, created_at desc);
alter table public.habitly_notifications enable row level security;
drop policy if exists "Users can read their notifications" on public.habitly_notifications;
create policy "Users can read their notifications"
  on public.habitly_notifications for select using (auth.uid() = user_id);
drop policy if exists "Users can delete their notifications" on public.habitly_notifications;
create policy "Users can delete their notifications"
  on public.habitly_notifications for delete using (auth.uid() = user_id);

-- 按讚：通知貼文作者；收回讚時把還沒讀的通知一起收回
create or replace function public.habitly_notify_like()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare owner_id uuid;
begin
  if tg_op = 'INSERT' then
    select user_id into owner_id from public.habitly_posts where id = new.post_id;
    if owner_id is not null and owner_id <> new.user_id then
      delete from public.habitly_notifications
        where type = 'like' and actor_id = new.user_id and post_id = new.post_id;
      insert into public.habitly_notifications (user_id, actor_id, type, post_id)
        values (owner_id, new.user_id, 'like', new.post_id);
    end if;
    return new;
  end if;
  delete from public.habitly_notifications
    where type = 'like' and actor_id = old.user_id and post_id = old.post_id and read_at is null;
  return old;
end
$$;
drop trigger if exists habitly_notify_like on public.habitly_post_likes;
create trigger habitly_notify_like
  after insert or delete on public.habitly_post_likes
  for each row execute function public.habitly_notify_like();

-- 留言：通知貼文作者（留言被刪除時通知也會跟著刪除）
create or replace function public.habitly_notify_comment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare owner_id uuid;
begin
  select user_id into owner_id from public.habitly_posts where id = new.post_id;
  if owner_id is not null and owner_id <> new.user_id then
    insert into public.habitly_notifications (user_id, actor_id, type, post_id, comment_id, detail)
      values (owner_id, new.user_id, 'comment', new.post_id, new.id, left(new.body, 80));
  end if;
  return new;
end
$$;
drop trigger if exists habitly_notify_comment on public.habitly_post_comments;
create trigger habitly_notify_comment
  after insert on public.habitly_post_comments
  for each row execute function public.habitly_notify_comment();

-- 好友邀請被接受：通知當初送出邀請的人
create or replace function public.habitly_notify_friend_accept()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' then
    insert into public.habitly_notifications (user_id, actor_id, type)
      values (new.sender_id, new.recipient_id, 'friend_accept');
  end if;
  return new;
end
$$;
drop trigger if exists habitly_notify_friend_accept on public.habitly_friend_requests;
create trigger habitly_notify_friend_accept
  after update on public.habitly_friend_requests
  for each row execute function public.habitly_notify_friend_accept();

-- 一起養成：App 在加入習慣後呼叫；同一人同一則貼文只通知一次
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
  insert into public.habitly_notifications (user_id, actor_id, type, post_id, detail)
    values (owner_id, auth.uid(), 'join', target_post, left(coalesce(habit_name, ''), 80));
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
    'unread', (select count(*) from public.habitly_notifications n where n.user_id = auth.uid() and n.read_at is null),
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
        order by n.created_at desc
        limit least(greatest(coalesce(max_count, 50), 1), 100)
      ) x
    ), '[]'::jsonb)
  )
$$;

create or replace function public.mark_habitly_notifications_read()
returns void
language sql
security definer
set search_path = public
as $$
  update public.habitly_notifications set read_at = now()
  where user_id = auth.uid() and read_at is null
$$;

-- ─────────────────────────────────────────────
-- 4. 共同習慣：一起養成的人連在一起，看得到彼此今天有沒有完成
--    成員只會看到「哪天有完成」，看不到筆記和照片
-- ─────────────────────────────────────────────
create table if not exists public.habitly_habit_groups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) on delete set null,
  habit jsonb not null,
  created_at timestamptz not null default now()
);
create table if not exists public.habitly_habit_members (
  group_id uuid not null references public.habitly_habit_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index if not exists habitly_habit_members_user_idx on public.habitly_habit_members (user_id);
create table if not exists public.habitly_checkins (
  group_id uuid not null references public.habitly_habit_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  done_on date not null,
  created_at timestamptz not null default now(),
  primary key (group_id, user_id, done_on)
);
create index if not exists habitly_checkins_day_idx on public.habitly_checkins (group_id, done_on desc);
create index if not exists habitly_posts_group_idx on public.habitly_posts ((habit->>'group_id'));

alter table public.habitly_habit_groups enable row level security;
alter table public.habitly_habit_members enable row level security;
alter table public.habitly_checkins enable row level security;

create or replace function public.habitly_is_group_member(target_group uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.habitly_habit_members
    where group_id = target_group and user_id = auth.uid()
  )
$$;

-- 直接讀表只能看到自己的資料；看別人的進度一律透過下面的函式（只給成員）
drop policy if exists "Members can read their habit groups" on public.habitly_habit_groups;
create policy "Members can read their habit groups"
  on public.habitly_habit_groups for select using (public.habitly_is_group_member(id));
drop policy if exists "Users can read their memberships" on public.habitly_habit_members;
create policy "Users can read their memberships"
  on public.habitly_habit_members for select using (auth.uid() = user_id);
drop policy if exists "Users can read their checkins" on public.habitly_checkins;
create policy "Users can read their checkins"
  on public.habitly_checkins for select using (auth.uid() = user_id);

-- 只保留需要的欄位，避免存進奇怪或過大的資料
create or replace function public.habitly_clean_habit(habit_input jsonb)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object(
    'name', left(btrim(coalesce(habit_input->>'name', '')), 60),
    'icon', case when habit_input->>'icon' in ('purple', 'mint', 'blue', 'orange') then habit_input->>'icon' else 'purple' end,
    'frequency', left(coalesce(habit_input->>'frequency', ''), 40),
    'frequencyType', case when habit_input->>'frequencyType' in ('daily', 'weekly', 'custom') then habit_input->>'frequencyType' else 'custom' end,
    'weekdays', coalesce((
      select jsonb_agg(d::int order by d::int)
      from jsonb_array_elements_text(case when jsonb_typeof(habit_input->'weekdays') = 'array' then habit_input->'weekdays' else '[]'::jsonb end) as d
      where d ~ '^[0-6]$'
    ), '[]'::jsonb),
    'customFrequency', left(coalesce(habit_input->>'customFrequency', ''), 40),
    'timeType', case when habit_input->>'timeType' = 'range' then 'range' else 'all-day' end,
    'startTime', case when habit_input->>'startTime' ~ '^[0-9]{2}:[0-9]{2}$' then habit_input->>'startTime' end,
    'endTime', case when habit_input->>'endTime' ~ '^[0-9]{2}:[0-9]{2}$' then habit_input->>'endTime' end,
    'time', left(coalesce(habit_input->>'time', ''), 40)
  )
$$;

-- 分享習慣時建立共同習慣，建立的人自動成為第一位成員
create or replace function public.create_habitly_group(habit_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare cleaned jsonb := public.habitly_clean_habit(habit_data);
declare new_id uuid;
begin
  if auth.uid() is null then raise exception '請先登入'; end if;
  if char_length(cleaned->>'name') < 1 then raise exception '習慣名稱不能空白'; end if;
  if (select count(*) from public.habitly_habit_groups where owner_id = auth.uid()) >= 200 then
    raise exception '建立的共同習慣太多了';
  end if;
  insert into public.habitly_habit_groups (owner_id, habit) values (auth.uid(), cleaned) returning id into new_id;
  insert into public.habitly_habit_members (group_id, user_id) values (new_id, auth.uid());
  return new_id;
end
$$;

-- 加入共同習慣，回傳習慣設定讓 App 建立自己的那一份
create or replace function public.join_habitly_group(target_group uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare group_habit jsonb;
begin
  if auth.uid() is null then raise exception '請先登入'; end if;
  select habit into group_habit from public.habitly_habit_groups where id = target_group;
  if group_habit is null then raise exception '找不到這個共同習慣'; end if;
  if not public.habitly_is_group_member(target_group)
    and (select count(*) from public.habitly_habit_members where group_id = target_group) >= 500 then
    raise exception '這個共同習慣的人數已滿';
  end if;
  insert into public.habitly_habit_members (group_id, user_id) values (target_group, auth.uid())
    on conflict do nothing;
  return group_habit;
end
$$;

-- 離開共同習慣：自己的打卡紀錄一起移除，其他成員不受影響
create or replace function public.leave_habitly_group(target_group uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.habitly_checkins where group_id = target_group and user_id = auth.uid();
  delete from public.habitly_habit_members where group_id = target_group and user_id = auth.uid();
$$;

-- 同步打卡：把 window_start 之後「有完成的日期」整批對齊（可重複呼叫，離線改過也能補上）
create or replace function public.sync_habitly_checkins(target_group uuid, done_days date[], window_start date)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.habitly_is_group_member(target_group) then raise exception '你不在這個共同習慣裡'; end if;
  if coalesce(array_length(done_days, 1), 0) > 400 then raise exception '打卡資料太多'; end if;
  delete from public.habitly_checkins
    where group_id = target_group and user_id = auth.uid() and done_on >= window_start
      and not (done_on = any(coalesce(done_days, '{}'::date[])));
  insert into public.habitly_checkins (group_id, user_id, done_on)
    select target_group, auth.uid(), d
    from unnest(coalesce(done_days, '{}'::date[])) as d
    where d between current_date - 400 and current_date + 2
  on conflict do nothing;
end
$$;

-- 我的共同習慣列表（側欄、習慣清單用）
create or replace function public.get_habitly_groups(local_today date)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', g.id,
    'habit', g.habit,
    'is_owner', g.owner_id = auth.uid(),
    'member_count', (select count(*) from public.habitly_habit_members m where m.group_id = g.id),
    'done_today', (select count(*) from public.habitly_checkins c where c.group_id = g.id and c.done_on = local_today),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'handle', p.data->'user'->>'handle',
        'name', p.data->'user'->>'name',
        'color', p.data->'user'->>'color',
        'is_me', m.user_id = auth.uid(),
        'done_today', exists (
          select 1 from public.habitly_checkins c
          where c.group_id = g.id and c.user_id = m.user_id and c.done_on = local_today
        )
      ) order by (m.user_id = auth.uid()), m.joined_at)
      from (
        select * from public.habitly_habit_members mm
        where mm.group_id = g.id
        order by (mm.user_id = auth.uid()), mm.joined_at
        limit 6
      ) m
      left join public.habitly_profiles p on p.user_id = m.user_id
    ), '[]'::jsonb)
  ) order by mine.joined_at), '[]'::jsonb)
  from public.habitly_habit_members mine
  join public.habitly_habit_groups g on g.id = mine.group_id
  where mine.user_id = auth.uid()
$$;

-- 共同習慣頁面：成員與各自的打卡日期、最近打卡、相關貼文（非成員只看得到基本資料）
create or replace function public.get_habitly_group(target_group uuid, since date)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case
    when g.id is null then null
    when not public.habitly_is_group_member(g.id) then jsonb_build_object(
      'id', g.id,
      'habit', g.habit,
      'is_member', false,
      'member_count', (select count(*) from public.habitly_habit_members m where m.group_id = g.id)
    )
    else jsonb_build_object(
      'id', g.id,
      'habit', g.habit,
      'is_member', true,
      'is_owner', g.owner_id = auth.uid(),
      'created_at', g.created_at,
      'member_count', (select count(*) from public.habitly_habit_members m where m.group_id = g.id),
      'members', coalesce((
        select jsonb_agg(jsonb_build_object(
          'handle', p.data->'user'->>'handle',
          'name', p.data->'user'->>'name',
          'color', p.data->'user'->>'color',
          'is_me', m.user_id = auth.uid(),
          'joined_at', m.joined_at,
          'total', (select count(*) from public.habitly_checkins c where c.group_id = g.id and c.user_id = m.user_id),
          'days', coalesce((
            select jsonb_agg(c.done_on order by c.done_on desc)
            from public.habitly_checkins c
            where c.group_id = g.id and c.user_id = m.user_id and c.done_on >= since
          ), '[]'::jsonb)
        ) order by m.joined_at)
        from (
          select * from public.habitly_habit_members mm
          where mm.group_id = g.id
          order by mm.joined_at
          limit 100
        ) m
        left join public.habitly_profiles p on p.user_id = m.user_id
      ), '[]'::jsonb),
      'checkins', coalesce((
        select jsonb_agg(jsonb_build_object(
          'handle', p.data->'user'->>'handle',
          'name', p.data->'user'->>'name',
          'color', p.data->'user'->>'color',
          'is_me', c.user_id = auth.uid(),
          'day', c.done_on,
          'created_at', c.created_at
        ) order by c.done_on desc, c.created_at desc)
        from (
          select * from public.habitly_checkins cc
          where cc.group_id = g.id
          order by cc.done_on desc, cc.created_at desc
          limit 30
        ) c
        left join public.habitly_profiles p on p.user_id = c.user_id
      ), '[]'::jsonb),
      'posts', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', po.id,
          'body', po.body,
          'image_path', po.image_path,
          'created_at', po.created_at,
          'is_mine', po.user_id = auth.uid(),
          'handle', p.data->'user'->>'handle',
          'name', p.data->'user'->>'name',
          'color', p.data->'user'->>'color'
        ) order by po.created_at desc)
        from (
          select * from public.habitly_posts pp
          where pp.habit->>'group_id' = g.id::text
            and public.habitly_can_view_post(pp.id)
          order by pp.created_at desc
          limit 20
        ) po
        left join public.habitly_profiles p on p.user_id = po.user_id
      ), '[]'::jsonb)
    )
  end
  from (select target_group as wanted) w
  left join public.habitly_habit_groups g on g.id = w.wanted
$$;

-- ─────────────────────────────────────────────
-- 5. 動態：多回傳照片、留言數、共同習慣人數
-- ─────────────────────────────────────────────
create or replace function public.get_habitly_feed(scope text default 'all', max_count integer default 50)
returns jsonb
language sql
security definer
set search_path = public
as $$
  with friend_ids as (
    select case when r.sender_id = auth.uid() then r.recipient_id else r.sender_id end as user_id
    from public.habitly_friend_requests r
    where (r.sender_id = auth.uid() or r.recipient_id = auth.uid()) and r.status = 'accepted'
  ),
  visible as (
    select po.*
    from public.habitly_posts po
    left join public.habitly_profiles author on author.user_id = po.user_id
    where auth.uid() is not null
      and (scope <> 'following' or po.user_id = auth.uid() or po.user_id in (select user_id from friend_ids))
      and (
        coalesce(author.data->'settings'->>'private', 'false') <> 'true'
        or po.user_id = auth.uid()
        or po.user_id in (select user_id from friend_ids)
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

grant execute on function public.habitly_can_view_post(uuid) to authenticated;
grant execute on function public.get_habitly_comments(uuid) to authenticated;
grant execute on function public.notify_habitly_join(uuid) to authenticated;
grant execute on function public.get_habitly_notifications(integer) to authenticated;
grant execute on function public.mark_habitly_notifications_read() to authenticated;
grant execute on function public.get_habitly_feed(text, integer) to authenticated;
grant execute on function public.habitly_is_group_member(uuid) to authenticated;
grant execute on function public.create_habitly_group(jsonb) to authenticated;
grant execute on function public.join_habitly_group(uuid) to authenticated;
grant execute on function public.leave_habitly_group(uuid) to authenticated;
grant execute on function public.sync_habitly_checkins(uuid, date[], date) to authenticated;
grant execute on function public.get_habitly_groups(date) to authenticated;
grant execute on function public.get_habitly_group(uuid, date) to authenticated;

commit;
