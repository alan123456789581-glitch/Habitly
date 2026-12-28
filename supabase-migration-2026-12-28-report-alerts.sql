-- Habitly 2026-12-28：檢舉通知、隱藏內容、停用帳號（還沒套用）
-- 改了什麼：
--   • 有人檢舉時，每分鐘執行的雲端函式 habitly-reminders 會寄信到我們的信箱（檢舉表多六個寄信用的欄位）
--   • 我們可以隱藏一則貼文或留言，不用等三個人檢舉
--   • 我們可以停用帳號：不能發文、留言、按讚、追蹤、邀請、加入共同習慣；別人看不到他和他的內容。
--     他仍然能登入、記錄習慣、看和刪除自己的資料，也看得到原本看得到的人
--   • 都可以恢復。停用、隱藏只能在 Supabase 後台用 habitly_admin 裡的函式，網頁碰不到
-- 不動「只有核准的粉絲看得到」的規則：habitly_can_view_user、habitly_can_view_post 都沒有改。
-- 只新增欄位、兩張表、函式和觸發器，換掉五個函式的內容；不刪也不改任何既有資料，可以重複執行。舊版網頁照常使用。
-- 先執行這份 SQL，再部署雲端函式。處理檢舉的步驟在 AUTH_SETUP.md 第 26 節。
-- 函式壞掉時的修復：supabase-rollback-2026-12-28-report-alerts.sql
begin;

-- 等別人的鎖最多 5 秒，等不到就整份取消，不會卡住網站
set local lock_timeout = '5s';

-- ───────── 1. 檢舉信 ─────────
-- mail_next_at：什麼時候可以寄（失敗後會往後延）；mail_error：只有狀態碼和錯誤代號。
-- mail_text：第一次寄之前先存下信的內容，重寄時用同一份；寄出後清空
alter table public.habitly_reports
  add column if not exists mailed_at timestamptz,
  add column if not exists mail_attempts integer not null default 0,
  add column if not exists mail_tried_at timestamptz,
  add column if not exists mail_next_at timestamptz not null default now(),
  add column if not exists mail_error text,
  add column if not exists mail_text text;
create index if not exists habitly_reports_waiting_idx on public.habitly_reports (mail_next_at) where mailed_at is null and status = 'open';

-- ───────── 2. 停用和隱藏的紀錄 ─────────
-- 一次停用一列，恢復時填 lifted_at，不刪除，之後查得到以前停用過幾次。reason 只有我們看得到
create table if not exists public.habitly_suspensions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  reason text not null,
  created_at timestamptz not null default now(),
  lifted_at timestamptz
);
-- 同一個人同時只會有一個生效中的停用
create unique index if not exists habitly_suspensions_active on public.habitly_suspensions (user_id) where lifted_at is null;
create index if not exists habitly_suspensions_user_idx on public.habitly_suspensions (user_id);

-- 另外存一張表，不靠檢舉紀錄：檢舉的人刪除帳號時檢舉會跟著刪，被隱藏的內容才不會又跑出來
create table if not exists public.habitly_hidden_content (
  target_kind text not null check (target_kind in ('post', 'comment')),
  target_id uuid not null,
  reason text not null,
  created_at timestamptz not null default now(),
  lifted_at timestamptz,
  primary key (target_kind, target_id)
);

-- 沒有任何規則：使用者不能直接讀寫
alter table public.habitly_suspensions enable row level security;
alter table public.habitly_hidden_content enable row level security;
revoke all on table public.habitly_suspensions, public.habitly_hidden_content from public, anon, authenticated;

-- ───────── 3. 停用的人不能打擾別人 ─────────
create or replace function public.habitly_is_suspended(target uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.habitly_suspensions s where s.user_id = target and s.lifted_at is null)
$$;
revoke execute on function public.habitly_is_suspended(uuid) from public, anon, authenticated;

-- 沒有登入的人＝後台還原或匯入資料，不檢查。hint 讓網頁認得出是停用，不是登入過期
create or replace function public.habitly_refuse_suspended()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and public.habitly_is_suspended(auth.uid()) then
    raise exception '你的帳號已停用，不能使用社群功能；記錄習慣不受影響。有疑問請寫信到 support@habitlyclub.com'
      using hint = 'account_suspended';
  end if;
  return new;
end
$$;
revoke execute on function public.habitly_refuse_suspended() from public, anon, authenticated;

-- 發文、留言（包括編輯）、按讚、追蹤、核准追蹤、建立和加入共同習慣，以及會通知別人的動作（邀請）。
-- 核准追蹤要在追蹤這張表檢查，不能只靠通知：同一天核准同一個人第四次起不會再新增通知。
-- 打卡、存檔、取消追蹤、收回讚、刪除、封鎖、檢舉、意見回饋都不擋
create or replace trigger habitly_refuse_suspended before insert or update of body on public.habitly_posts
  for each row execute function public.habitly_refuse_suspended();
create or replace trigger habitly_refuse_suspended before insert or update of body on public.habitly_post_comments
  for each row execute function public.habitly_refuse_suspended();
create or replace trigger habitly_refuse_suspended before insert on public.habitly_post_likes
  for each row execute function public.habitly_refuse_suspended();
create or replace trigger habitly_refuse_suspended before insert or update of status on public.habitly_follows
  for each row execute function public.habitly_refuse_suspended();
create or replace trigger habitly_refuse_suspended before insert on public.habitly_habit_groups
  for each row execute function public.habitly_refuse_suspended();
create or replace trigger habitly_refuse_suspended before insert on public.habitly_habit_members
  for each row execute function public.habitly_refuse_suspended();
create or replace trigger habitly_refuse_suspended before insert on public.habitly_notifications
  for each row execute function public.habitly_refuse_suspended();

-- ───────── 4. 別人看不到停用的人 ─────────
-- 動態、個人頁、留言、搜尋、名單、共同習慣、通知和推播原本就用這個函式排除封鎖的人，加在這裡就全部生效。
-- 順序有差：a 是正在看的人，b 是被看的人。b 停用時當成看不到；a 自己停用時照常看得到別人。
-- a 是空的＝沒登入的人打開邀請連結
create or replace function public.habitly_blocked_between(a uuid, b uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select b is not null and (
    (a is not null and exists (
      select 1 from public.habitly_blocks bl
      where (bl.blocker_id = a and bl.blocked_id = b) or (bl.blocker_id = b and bl.blocked_id = a)
    ))
    or (a is distinct from b and exists (
      select 1 from public.habitly_suspensions s where s.user_id = b and s.lifted_at is null
    ))
  )
$$;

-- 邀請連結：沒登入的人也要檢查，停用的人發出的、或他建立的共同習慣，連結都打不開
create or replace function public.habitly_invite_blocked(target_group uuid, inviter_handle text default null)
returns boolean
language sql stable security definer set search_path = public
as $$
  select not public.habitly_is_group_member(target_group)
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
$$;

-- 追蹤要求、追蹤中的名單和人數：封鎖時會刪掉追蹤，停用不刪（恢復後要還在），所以要在這裡排除
create or replace function public.get_habitly_social_state()
returns jsonb
language sql security definer set search_path = public
as $$
  with following as (
    select f.followee_id as user_id, f.status, f.created_at from public.habitly_follows f
    where f.follower_id = auth.uid() and not public.habitly_blocked_between(auth.uid(), f.followee_id)
  ), followers as (
    select f.id, f.follower_id as user_id, f.status, f.created_at from public.habitly_follows f
    where f.followee_id = auth.uid() and not public.habitly_blocked_between(auth.uid(), f.follower_id)
  )
  select jsonb_build_object(
    'incoming', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'handle', p.data->'user'->>'handle',
        'name', p.data->'user'->>'name', 'color', p.data->'user'->>'color', 'avatar', public.habitly_avatar_path(p.data), 'created_at', f.created_at
      ) order by f.created_at desc)
      from followers f
      join public.habitly_profiles p on p.user_id = f.user_id
      where f.status = 'pending'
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
    'follower_count', (select count(*) from followers where status = 'accepted')
  )
$$;

-- ───────── 5. 隱藏的內容 ─────────
-- 三個人檢舉會自動隱藏（不變），再加上我們自己隱藏的
create or replace function public.habitly_report_hidden(kind text, target uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select (
    select count(*) from public.habitly_reports r
    where r.target_kind = kind and r.target_id = target and r.status <> 'dismissed'
  ) >= 3 or exists (
    select 1 from public.habitly_hidden_content h
    where h.target_kind = kind and h.target_id = target and h.lifted_at is null
  )
$$;

-- 通知裡會帶留言的前 80 個字：留言被隱藏時，通知也一起不顯示
create or replace function public.get_habitly_notifications(max_count integer default 50)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'unread', (
      select count(*) from public.habitly_notifications n
      where n.user_id = auth.uid() and n.read_at is null
        and not public.habitly_blocked_between(auth.uid(), n.actor_id)
        and (n.comment_id is null or not public.habitly_report_hidden('comment', n.comment_id))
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
          and (n.comment_id is null or not public.habitly_report_hidden('comment', n.comment_id))
        order by n.created_at desc
        limit least(greatest(coalesce(max_count, 50), 1), 100)
      ) x
    ), '[]'::jsonb)
  )
$$;

-- ───────── 6. 給網頁用：我自己有沒有被停用 ─────────
-- 只回自己的狀態，不含停用原因
create or replace function public.get_habitly_account_status()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare since timestamptz;
begin
  if auth.uid() is null then raise exception '請先登入' using errcode = '42501'; end if;
  select s.created_at into since from public.habitly_suspensions s where s.user_id = auth.uid() and s.lifted_at is null;
  return jsonb_build_object('suspended', since is not null, 'since', since);
end
$$;

-- ───────── 7. 我們在後台用的函式 ─────────
-- 放在另一個 schema，網頁的 API 連不到；只有後台的 SQL Editor（postgres）能執行
create schema if not exists habitly_admin;
revoke all on schema habitly_admin from public, anon, authenticated, service_role;

-- 還沒處理的檢舉。檢舉的人不會列出來
create or replace function habitly_admin.reports()
returns table ("編號" uuid, "時間" text, "對象" text, "使用者ID" text, "原因" text, "補充說明" text, "內容" text, "照片" text, "幾人檢舉" bigint, "已隱藏" boolean, "已停用" boolean)
language sql stable set search_path = ''
as $$
  select r.id, to_char(r.created_at at time zone 'Asia/Taipei', 'MM-DD HH24:MI'),
    case r.target_kind when 'post' then '貼文' when 'comment' then '留言' else '帳號' end,
    case when r.target_user_id is null then coalesce(r.snapshot->>'author_handle', '') || '（帳號已刪除）'
      else coalesce(p.data->'user'->>'handle', r.snapshot->>'author_handle') end,
    case r.reason when 'spam' then '垃圾訊息' when 'harassment' then '騷擾' when 'inappropriate' then '不當內容' else '其他' end,
    r.detail,
    case when r.target_kind = 'user' then concat_ws(E'\n', r.snapshot->>'name', r.snapshot->>'bio') else r.snapshot->>'body' end,
    r.snapshot->>'image_path',
    (select count(*) from public.habitly_reports o where o.target_kind = r.target_kind and o.target_id = r.target_id and o.status <> 'dismissed'),
    public.habitly_report_hidden(r.target_kind, r.target_id),
    public.habitly_is_suspended(r.target_user_id)
  from public.habitly_reports r
  left join public.habitly_profiles p on p.user_id = r.target_user_id
  where r.status = 'open'
  order by r.created_at
$$;

-- 隱藏檢舉的那則貼文或留言，除了作者以外的人都看不到；同一則的檢舉一起標成已處理
create or replace function habitly_admin.hide(report uuid, reason text)
returns text
language plpgsql set search_path = ''
as $$
declare r public.habitly_reports%rowtype;
begin
  select * into r from public.habitly_reports where id = report;
  if not found then raise exception '找不到這個檢舉編號'; end if;
  if r.target_kind = 'user' then raise exception '這是檢舉帳號，沒有內容可以隱藏。要停用請用 habitly_admin.suspend'; end if;
  if btrim(coalesce(reason, '')) = '' then raise exception '請寫原因，之後才查得到'; end if;
  insert into public.habitly_hidden_content as h (target_kind, target_id, reason) values (r.target_kind, r.target_id, btrim(reason))
    on conflict (target_kind, target_id) do update set reason = excluded.reason, created_at = now(), lifted_at = null;
  update public.habitly_reports o set status = 'resolved'
    where o.target_kind = r.target_kind and o.target_id = r.target_id and o.status <> 'resolved';
  return '已隱藏，檢舉標成已處理';
end
$$;

-- 沒有問題，或隱藏錯了：恢復顯示，同一則的檢舉一起標成不成立。檢舉的人自己還是看不到那則
create or replace function habitly_admin.dismiss(report uuid)
returns text
language plpgsql set search_path = ''
as $$
declare r public.habitly_reports%rowtype;
begin
  select * into r from public.habitly_reports where id = report;
  if not found then raise exception '找不到這個檢舉編號'; end if;
  update public.habitly_hidden_content h set lifted_at = now()
    where h.target_kind = r.target_kind and h.target_id = r.target_id and h.lifted_at is null;
  update public.habitly_reports o set status = 'dismissed'
    where o.target_kind = r.target_kind and o.target_id = r.target_id and o.status <> 'dismissed';
  return '檢舉不成立，內容恢復顯示';
end
$$;

-- 檢舉已經不在（檢舉的人刪了帳號）時，用這兩個查和恢復我們隱藏的內容
create or replace function habitly_admin.hidden()
returns table ("內容編號" uuid, "對象" text, "使用者ID" text, "內容" text, "原因" text, "隱藏時間" timestamptz)
language sql stable set search_path = ''
as $$
  select h.target_id, case h.target_kind when 'post' then '貼文' else '留言' end,
    p.data->'user'->>'handle', coalesce(po.body, c.body), h.reason, h.created_at
  from public.habitly_hidden_content h
  left join public.habitly_posts po on h.target_kind = 'post' and po.id = h.target_id
  left join public.habitly_post_comments c on h.target_kind = 'comment' and c.id = h.target_id
  left join public.habitly_profiles p on p.user_id = coalesce(po.user_id, c.user_id)
  -- 作者已經刪掉的不列，沒有東西可以恢復
  where h.lifted_at is null and coalesce(po.id, c.id) is not null
  order by h.created_at desc
$$;

create or replace function habitly_admin.unhide(content uuid)
returns text
language plpgsql set search_path = ''
as $$
declare kind text;
begin
  update public.habitly_hidden_content h set lifted_at = now()
    where h.target_id = content and h.lifted_at is null returning h.target_kind into kind;
  if kind is null then return '這則沒有被我們隱藏，沒有改變'; end if;
  update public.habitly_reports o set status = 'dismissed'
    where o.target_kind = kind and o.target_id = content and o.status <> 'dismissed';
  return '已恢復顯示';
end
$$;

-- 停用：真正執行的是這個，用帳號編號，不會因為使用者 ID 換人用而停到別人
create or replace function habitly_admin.suspend_account(target uuid, reason text)
returns text
language plpgsql set search_path = ''
as $$
begin
  if btrim(coalesce(reason, '')) = '' then raise exception '請寫原因，之後才查得到'; end if;
  insert into public.habitly_suspensions (user_id, reason) values (target, btrim(reason))
    on conflict (user_id) where lifted_at is null do nothing;
  if not found then return '這個帳號本來就停用中，沒有改變'; end if;
  -- 檢舉帳號的一起標成已處理；檢舉他貼文和留言的留著，要不要隱藏另外決定
  update public.habitly_reports r set status = 'resolved' where r.target_kind = 'user' and r.target_id = target and r.status = 'open';
  return '已停用';
end
$$;

-- 停用被檢舉的那個帳號。信裡附的是這個：認檢舉當時的帳號，對方改了使用者 ID 也不會停錯人
create or replace function habitly_admin.suspend_reported(report uuid, reason text)
returns text
language plpgsql set search_path = ''
as $$
declare r public.habitly_reports%rowtype;
begin
  select * into r from public.habitly_reports where id = report;
  if not found then raise exception '找不到這個檢舉編號'; end if;
  if r.target_user_id is null then raise exception '被檢舉的帳號已經刪除，不用停用'; end if;
  return habitly_admin.suspend_account(r.target_user_id, reason);
end
$$;

-- 不是從檢舉來的，用使用者 ID 停用
create or replace function habitly_admin.suspend(handle text, reason text)
returns text
language plpgsql set search_path = ''
as $$
declare target uuid := public.find_habitly_user(handle);
begin
  if target is null then raise exception '找不到這個使用者 ID'; end if;
  return habitly_admin.suspend_account(target, reason);
end
$$;

create or replace function habitly_admin.restore(handle text)
returns text
language plpgsql set search_path = ''
as $$
declare target uuid := public.find_habitly_user(handle);
begin
  if target is null then raise exception '找不到這個使用者 ID'; end if;
  update public.habitly_suspensions s set lifted_at = now() where s.user_id = target and s.lifted_at is null;
  if not found then return '這個帳號沒有被停用，沒有改變'; end if;
  return '已恢復';
end
$$;

-- 停用過的帳號，生效中的排前面
create or replace function habitly_admin.suspended()
returns table ("使用者ID" text, "原因" text, "停用時間" timestamptz, "恢復時間" timestamptz)
language sql stable set search_path = ''
as $$
  select p.data->'user'->>'handle', s.reason, s.created_at, s.lifted_at
  from public.habitly_suspensions s
  left join public.habitly_profiles p on p.user_id = s.user_id
  order by s.lifted_at is not null, s.created_at desc
$$;

-- ───────── 8. 權限 ─────────
revoke all on all functions in schema habitly_admin from public, anon, authenticated, service_role;
revoke execute on function public.habitly_blocked_between(uuid, uuid), public.habitly_invite_blocked(uuid, text), public.habitly_report_hidden(text, uuid)
  from public, anon, authenticated;
revoke execute on function public.get_habitly_social_state(), public.get_habitly_notifications(integer), public.get_habitly_account_status()
  from public, anon;
grant execute on function public.get_habitly_social_state(), public.get_habitly_notifications(integer), public.get_habitly_account_status()
  to authenticated;

commit;
