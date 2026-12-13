create table if not exists public.habitly_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.habitly_profiles enable row level security;

create policy "Users can read their own Habitly profile"
  on public.habitly_profiles for select
  using (auth.uid() = user_id);

create policy "Users can insert their own Habitly profile"
  on public.habitly_profiles for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own Habitly profile"
  on public.habitly_profiles for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create table if not exists public.habitly_friend_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  unique (sender_id, recipient_id)
);

alter table public.habitly_friend_requests enable row level security;

create policy "Users can view their friend requests"
  on public.habitly_friend_requests for select
  using (auth.uid() = sender_id or auth.uid() = recipient_id);

create policy "Users can update received friend requests"
  on public.habitly_friend_requests for update
  using (auth.uid() = recipient_id)
  with check (auth.uid() = recipient_id);

create table if not exists public.habitly_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);

alter table public.habitly_posts enable row level security;

create policy "Authenticated users can view posts"
  on public.habitly_posts for select
  to authenticated
  using (true);

create policy "Users can create their own posts"
  on public.habitly_posts for insert
  with check (auth.uid() = user_id);

create table if not exists public.habitly_post_likes (
  post_id uuid not null references public.habitly_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

alter table public.habitly_post_likes enable row level security;

create policy "Authenticated users can view post likes"
  on public.habitly_post_likes for select
  to authenticated
  using (true);

create policy "Users can manage their own post likes"
  on public.habitly_post_likes for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create or replace function public.find_habitly_user(target_handle text)
returns uuid
language sql
security definer
set search_path = public
as $$
  select user_id
  from public.habitly_profiles
  where lower(data->'user'->>'handle') = lower(trim(both '@' from target_handle))
  limit 1
$$;

create or replace function public.send_habitly_friend_request(target_handle text)
returns public.habitly_friend_requests
language plpgsql
security definer
set search_path = public
as $$
declare target_id uuid;
declare request_row public.habitly_friend_requests;
begin
  target_id := public.find_habitly_user(target_handle);
  if target_id is null then raise exception '找不到這個使用者 ID'; end if;
  if target_id = auth.uid() then raise exception '不能加自己為好友'; end if;
  insert into public.habitly_friend_requests (sender_id, recipient_id)
  values (auth.uid(), target_id)
  on conflict (sender_id, recipient_id) do update set status = 'pending'
  returning * into request_row;
  return request_row;
end
$$;

grant execute on function public.find_habitly_user(text) to authenticated;
grant execute on function public.send_habitly_friend_request(text) to authenticated;

create or replace function public.get_habitly_social_state()
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object(
    'incoming', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'handle', p.data->'user'->>'handle', 'name', p.data->'user'->>'name', 'created_at', r.created_at) order by r.created_at desc) from public.habitly_friend_requests r join public.habitly_profiles p on p.user_id = r.sender_id where r.recipient_id = auth.uid() and r.status = 'pending'), '[]'::jsonb),
    'friends', coalesce((select jsonb_agg(jsonb_build_object('handle', p.data->'user'->>'handle', 'name', p.data->'user'->>'name')) from public.habitly_friend_requests r join public.habitly_profiles p on p.user_id = case when r.sender_id = auth.uid() then r.recipient_id else r.sender_id end where (r.sender_id = auth.uid() or r.recipient_id = auth.uid()) and r.status = 'accepted'), '[]'::jsonb)
  )
$$;

create or replace function public.respond_habitly_friend_request(request_id uuid, decision text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if decision not in ('accepted', 'declined') then raise exception '無效的好友邀請決定'; end if;
  update public.habitly_friend_requests set status = decision where id = request_id and recipient_id = auth.uid() and status = 'pending';
  return found;
end
$$;

grant execute on function public.get_habitly_social_state() to authenticated;
grant execute on function public.respond_habitly_friend_request(uuid, text) to authenticated;

-- 社群動態：作者可以刪除自己的貼文
drop policy if exists "Users can delete their own posts" on public.habitly_posts;
create policy "Users can delete their own posts"
  on public.habitly_posts for delete
  using (auth.uid() = user_id);

create index if not exists habitly_posts_created_at_idx on public.habitly_posts (created_at desc);

-- 社群動態：讀取貼文（含作者名稱、按讚數）。scope = 'all' 為全部，'following' 為自己與好友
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
    where auth.uid() is not null
      and (scope <> 'following' or po.user_id = auth.uid() or po.user_id in (select user_id from friend_ids))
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
    'liked', exists (select 1 from public.habitly_post_likes l where l.post_id = v.id and l.user_id = auth.uid())
  ) order by v.created_at desc), '[]'::jsonb)
  from visible v
  left join public.habitly_profiles pr on pr.user_id = v.user_id
$$;

grant execute on function public.get_habitly_feed(text, integer) to authenticated;

-- 好友邀請修正：已經是好友時不會被改回「待確認」；對方已經邀請你時，直接成為好友，不會多出一筆反向邀請
create or replace function public.send_habitly_friend_request(target_handle text)
returns public.habitly_friend_requests
language plpgsql
security definer
set search_path = public
as $$
declare target_id uuid;
declare request_row public.habitly_friend_requests;
begin
  target_id := public.find_habitly_user(target_handle);
  if target_id is null then raise exception '找不到這個使用者 ID'; end if;
  if target_id = auth.uid() then raise exception '不能加自己為好友'; end if;

  if exists (
    select 1 from public.habitly_friend_requests r
    where r.status = 'accepted'
      and ((r.sender_id = auth.uid() and r.recipient_id = target_id) or (r.sender_id = target_id and r.recipient_id = auth.uid()))
  ) then
    raise exception '你們已經是好友了';
  end if;

  update public.habitly_friend_requests
  set status = 'accepted'
  where sender_id = target_id and recipient_id = auth.uid() and status = 'pending'
  returning * into request_row;
  if found then return request_row; end if;

  insert into public.habitly_friend_requests (sender_id, recipient_id)
  values (auth.uid(), target_id)
  on conflict (sender_id, recipient_id) do update set status = 'pending'
  returning * into request_row;
  return request_row;
end
$$;

grant execute on function public.send_habitly_friend_request(text) to authenticated;

-- 社群動態修正：設定為「私人帳號」的使用者，貼文只有自己和好友看得到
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
    'liked', exists (select 1 from public.habitly_post_likes l where l.post_id = v.id and l.user_id = auth.uid())
  ) order by v.created_at desc), '[]'::jsonb)
  from visible v
  left join public.habitly_profiles pr on pr.user_id = v.user_id
$$;

grant execute on function public.get_habitly_feed(text, integer) to authenticated;

-- 貼文可以附上一個習慣，讓看到的人一鍵加入
alter table public.habitly_posts add column if not exists habit jsonb;

-- 好友邀請修正：已經是好友時不會被改回「待確認」；對方已經邀請你時，直接成為好友，不會多出一筆反向邀請
create or replace function public.send_habitly_friend_request(target_handle text)
returns public.habitly_friend_requests
language plpgsql
security definer
set search_path = public
as $$
declare target_id uuid;
declare request_row public.habitly_friend_requests;
begin
  target_id := public.find_habitly_user(target_handle);
  if target_id is null then raise exception '找不到這個使用者 ID'; end if;
  if target_id = auth.uid() then raise exception '不能加自己為好友'; end if;

  if exists (
    select 1 from public.habitly_friend_requests r
    where r.status = 'accepted'
      and ((r.sender_id = auth.uid() and r.recipient_id = target_id) or (r.sender_id = target_id and r.recipient_id = auth.uid()))
  ) then
    raise exception '你們已經是好友了';
  end if;

  update public.habitly_friend_requests
  set status = 'accepted'
  where sender_id = target_id and recipient_id = auth.uid() and status = 'pending'
  returning * into request_row;
  if found then return request_row; end if;

  insert into public.habitly_friend_requests (sender_id, recipient_id)
  values (auth.uid(), target_id)
  on conflict (sender_id, recipient_id) do update set status = 'pending'
  returning * into request_row;
  return request_row;
end
$$;

grant execute on function public.send_habitly_friend_request(text) to authenticated;

-- 社群動態修正：設定為「私人帳號」的使用者，貼文只有自己和好友看得到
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
    'habit', v.habit
  ) order by v.created_at desc), '[]'::jsonb)
  from visible v
  left join public.habitly_profiles pr on pr.user_id = v.user_id
$$;

grant execute on function public.get_habitly_feed(text, integer) to authenticated;
