-- Habitly 2026-12-23：個人檔案檢查，補齊封鎖
-- 在 Supabase SQL Editor 整份執行。可以重複執行。
-- 要先執行 supabase-migration-2026-12-23-rate-limits.sql（加入通知的次數上限用到裡面的函式）。
-- 只新增函式和觸發器、改寫既有函式，不動任何既有資料。
--
-- 個人檔案（habitly_profiles.data 是 App 整份寫入的，以前伺服器完全沒檢查）：
--   • 已經有使用者 ID 的人不能清空，也不能換成別的 ID（App 沒有開放），不然別人找不到、封鎖不了他
--   • 暱稱最多 20 字、自我介紹最多 100 字，頭像顏色和照片只接受 App 會用的值，照片只能是自己資料夾裡的
--   • 能修正的一律直接修正、照常存檔，同步才不會卡住。只有三種情況會拒絕：
--       資料不是一份物件、整份超過 6 MB 而且比原本更大、新帳號沒有合格的使用者 ID
--
-- 沒有個人檔案（沒有使用者 ID）的帳號：
--   • 不能發文、留言、按讚、追蹤、建立或加入共同習慣，也不能邀請或通知別人，不然別人沒辦法用 ID 封鎖他
--   • App 一定先存好個人檔案才會進到這些畫面，只有直接呼叫 API 才會碰到
--
-- 封鎖（不管誰封鎖誰，效果都一樣）：
--   • 和共同習慣的建立者之間有封鎖：看不到邀請內容，也不能加入，回應和邀請失效一樣
--   • 和邀請人之間有封鎖：看不到他給的邀請；別的成員給的邀請還是能用
--   • 和其他成員之間有封鎖：可以加入，但名單、人數、打卡紀錄裡互相看不到，也不會通知對方
--   • 封鎖時已經在同一個共同習慣裡：兩個人都留著、打卡照常，只是互相看不到
begin;

do $$
begin
  if to_regprocedure('public.habitly_limit_action(text,integer,integer)') is null then
    raise exception '請先執行 supabase-migration-2026-12-23-rate-limits.sql';
  end if;
end
$$;

-- ─────────────────────────────────────────────
-- 1. 個人檔案：存檔前先整理
-- ─────────────────────────────────────────────
-- 規則要和 App 一致：HANDLE_PATTERN、avatarColors、AVATAR_PATH_PATTERN、暱稱和自我介紹的 maxlength。
-- App 存檔後以自己送出的內容當作「和雲端一致」，所以這裡修正了什麼，不會讓它重存；
-- 下次從雲端讀取（重新登入，或別台裝置存過）時就會換成修正後的內容。
create or replace function public.habitly_clean_profile()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  size_limit constant integer := 6 * 1024 * 1024;
  old_user jsonb := '{}'::jsonb;
  usr jsonb;
  old_handle text;
  handle text;
  display_name text;
begin
  -- 沒有登入的人＝後台修改或還原資料，照原樣寫入
  if auth.uid() is null then return new; end if;

  if jsonb_typeof(new.data) is distinct from 'object' then
    raise exception '資料格式不正確' using errcode = '22023';
  end if;
  -- 帶著別的帳號的資料：同一個瀏覽器換人登入後，舊分頁可能還拿著前一個人的習慣來存。
  -- 不能悄悄改成現在這個人的再存，會把他原本的資料蓋掉
  if (new.data->'user'->>'id') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    and lower(new.data->'user'->>'id') <> new.user_id::text then
    raise exception '登入的帳號已經換了，請重新登入後再試。' using errcode = '42501';
  end if;
  -- 從本機搬上來的舊帳號，照片可能直接存在資料裡，所以上限抓得寬；已經超過的人只要沒有變大就能繼續存
  if octet_length(new.data::text) > size_limit
    and (tg_op = 'INSERT' or octet_length(new.data::text) > octet_length(old.data::text)) then
    raise exception '帳號資料太大，沒辦法存到雲端。請刪除一些照片、影片或舊習慣後再試。' using errcode = '22023';
  end if;

  if tg_op = 'UPDATE' and jsonb_typeof(old.data->'user') = 'object' then old_user := old.data->'user'; end if;
  usr := case when jsonb_typeof(new.data->'user') = 'object' then new.data->'user' else old_user end;

  -- 使用者 ID：沒有改就不動；清空、格式不對或想換掉，都保留原本的。有沒有重複由 habitly_profiles_handle_key 索引擋
  old_handle := coalesce(old_user->>'handle', '');
  handle := case when jsonb_typeof(usr->'handle') = 'string' then usr->>'handle' else '' end;
  if tg_op = 'INSERT' or handle <> old_handle then
    handle := lower(btrim(handle, ' @'));
    if handle !~ '^[a-z0-9._-]{1,30}$' then
      if tg_op = 'INSERT' then
        raise exception '使用者 ID 只能用英文小寫、數字、句點、底線或連字號。' using errcode = '22023';
      end if;
      handle := old_handle;
    elsif old_handle <> '' and old.revision > 1 then
      -- App 沒有開放改 ID。版本 1 例外：剛註冊時沒收到存檔成功的回覆，使用者可能會換一個 ID 再送一次
      handle := old_handle;
    end if;
  end if;

  -- 暱稱：太長就截短；空白就用原本的，連原本的都沒有就用使用者 ID
  display_name := case when jsonb_typeof(usr->'name') = 'string' then usr->>'name' end;
  display_name := btrim(left(btrim(display_name, E' \t\r\n\u3000'), 20), E' \t\r\n\u3000');
  usr := usr || jsonb_build_object(
    'handle', handle,
    'name', coalesce(nullif(display_name, ''), nullif(left(old_user->>'name', 20), ''), handle),
    'color', case
      when usr->>'color' in ('avatar-indigo', 'avatar-coral', 'avatar-green', 'avatar-purple', 'avatar-blue', 'avatar-yellow') then usr->>'color'
      else 'avatar-indigo' end
  );
  if usr ? 'bio' then
    usr := usr || jsonb_build_object('bio', case when jsonb_typeof(usr->'bio') = 'string' then left(usr->>'bio', 100) else '' end);
  end if;
  -- 沒有照片是空字串；不是自己資料夾裡的照片就拿掉
  if usr ? 'avatar' and coalesce(usr->>'avatar', '') !~ ('^' || new.user_id || '/avatar-[0-9]{10,16}\.jpg$') then
    usr := usr || jsonb_build_object('avatar', '');
  end if;

  new.data := new.data || jsonb_build_object('user', usr);
  return new;
end
$$;

create or replace trigger habitly_clean_profile
  before insert or update on public.habitly_profiles
  for each row execute function public.habitly_clean_profile();

-- ─────────────────────────────────────────────
-- 2. 要有使用者 ID，才能做別人看得到的事
-- ─────────────────────────────────────────────
-- 掛在資料表上：App 直接寫入、或透過函式寫入都擋得到。之後新增這類資料表，也掛上同一個觸發器。
-- 個人檔案沒有開放刪除（沒有 DELETE 政策），所以建立之後不能刪掉再繞過；不要加上那個政策
create or replace function public.habitly_require_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- 沒有登入的人＝後台還原或匯入資料，不檢查
  if auth.uid() is not null and not exists (
    select 1 from public.habitly_profiles p
    where p.user_id = auth.uid() and coalesce(p.data->'user'->>'handle', '') <> ''
  ) then
    raise exception '請先建立個人檔案、設定使用者 ID，再繼續使用' using errcode = '42501';
  end if;
  return new;
end
$$;

create or replace trigger habitly_require_profile before insert on public.habitly_posts
  for each row execute function public.habitly_require_profile();
create or replace trigger habitly_require_profile before insert on public.habitly_post_comments
  for each row execute function public.habitly_require_profile();
create or replace trigger habitly_require_profile before insert on public.habitly_post_likes
  for each row execute function public.habitly_require_profile();
create or replace trigger habitly_require_profile before insert on public.habitly_follows
  for each row execute function public.habitly_require_profile();
create or replace trigger habitly_require_profile before insert on public.habitly_habit_groups
  for each row execute function public.habitly_require_profile();
create or replace trigger habitly_require_profile before insert on public.habitly_habit_members
  for each row execute function public.habitly_require_profile();
-- 直接邀請和加入通知都是寫進這張表
create or replace trigger habitly_require_profile before insert on public.habitly_notifications
  for each row execute function public.habitly_require_profile();

-- ─────────────────────────────────────────────
-- 3. 共同習慣：預覽邀請和加入
-- ─────────────────────────────────────────────
-- 目前登入的人能不能接受這個共同習慣的邀請。已經是成員的人不受影響，還沒登入的人看不出是誰，也不擋
create or replace function public.habitly_invite_blocked(target_group uuid, inviter_handle text default null)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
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
$$;

-- 回傳 null＝App 顯示「這個邀請已經失效了」。改動：加上封鎖判斷，成員也不會看到有封鎖的邀請人
create or replace function public.get_habitly_invite(target_group uuid, inviter_handle text default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when g.id is null or public.habitly_invite_blocked(g.id, inviter_handle) then null else jsonb_build_object(
    'id', g.id,
    'habit', g.habit,
    'member_count', (
      select count(*) from public.habitly_habit_members m
      where m.group_id = g.id and not public.habitly_blocked_between(auth.uid(), m.user_id)
    ),
    'is_member', auth.uid() is not null and exists (
      select 1 from public.habitly_habit_members m where m.group_id = g.id and m.user_id = auth.uid()
    ),
    'inviter', (
      select jsonb_build_object(
        'handle', p.data->'user'->>'handle',
        'name', p.data->'user'->>'name',
        'color', p.data->'user'->>'color', 'avatar', public.habitly_avatar_path(p.data)
      )
      from public.habitly_habit_members m
      join public.habitly_profiles p on p.user_id = m.user_id
      where m.group_id = g.id
        and coalesce(inviter_handle, '') <> ''
        and lower(p.data->'user'->>'handle') = lower(trim(both '@' from inviter_handle))
        and not public.habitly_blocked_between(auth.uid(), m.user_id)
      limit 1
    )
  ) end
  from (select target_group as wanted) w
  left join public.habitly_habit_groups g on g.id = w.wanted
$$;

-- 改動：加上封鎖判斷，錯誤訊息和共同習慣不存在時一樣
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
  if group_habit is null or public.habitly_invite_blocked(target_group) then raise exception '找不到這個共同習慣'; end if;
  if not public.habitly_is_group_member(target_group)
    and (select count(*) from public.habitly_habit_members where group_id = target_group) >= 500 then
    raise exception '這個共同習慣的人數已滿';
  end if;
  insert into public.habitly_habit_members (group_id, user_id) values (target_group, auth.uid())
    on conflict do nothing;
  return group_habit;
end
$$;

-- 改動：互相封鎖就不通知；和「加入別人貼文上的習慣」共用次數上限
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
  if target_user is null or target_user = auth.uid() or public.habitly_blocked_between(auth.uid(), target_user) then return; end if;
  if exists (
    select 1 from public.habitly_notifications
    where type = 'join' and actor_id = auth.uid() and user_id = target_user
      and post_id is null and detail = left(coalesce(habit_name, ''), 80)
  ) then return; end if;
  perform public.habitly_limit_action('join', 20, 50);
  insert into public.habitly_notifications (user_id, actor_id, type, detail)
    values (target_user, auth.uid(), 'join', left(coalesce(habit_name, ''), 80));
end
$$;

-- ─────────────────────────────────────────────
-- 4. 共同習慣：成員、人數、打卡紀錄不顯示互相封鎖的人
-- ─────────────────────────────────────────────
-- 人數也要一起扣掉，不然會看到「3 人」卻只有 2 個名字，今天的進度也永遠不會全員完成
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
    'member_count', (
      select count(*) from public.habitly_habit_members m
      where m.group_id = g.id and not public.habitly_blocked_between(auth.uid(), m.user_id)
    ),
    'done_today', (
      select count(*) from public.habitly_checkins c
      where c.group_id = g.id and c.done_on = local_today and not public.habitly_blocked_between(auth.uid(), c.user_id)
    ),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'handle', p.data->'user'->>'handle',
        'name', p.data->'user'->>'name',
        'color', p.data->'user'->>'color', 'avatar', public.habitly_avatar_path(p.data),
        'is_me', m.user_id = auth.uid(),
        'done_today', exists (
          select 1 from public.habitly_checkins c
          where c.group_id = g.id and c.user_id = m.user_id and c.done_on = local_today
        )
      ) order by (m.user_id = auth.uid()), m.joined_at)
      from (
        select * from public.habitly_habit_members mm
        where mm.group_id = g.id and not public.habitly_blocked_between(auth.uid(), mm.user_id)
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

-- 不是成員、又和建立者有封鎖的人，得到的回應和共同習慣不存在一樣
create or replace function public.get_habitly_group(target_group uuid, since date)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case
    when g.id is null or public.habitly_invite_blocked(g.id) then null
    when not public.habitly_is_group_member(g.id) then jsonb_build_object(
      'id', g.id,
      'habit', g.habit,
      'is_member', false,
      'member_count', (
        select count(*) from public.habitly_habit_members m
        where m.group_id = g.id and not public.habitly_blocked_between(auth.uid(), m.user_id)
      )
    )
    else jsonb_build_object(
      'id', g.id,
      'habit', g.habit,
      'is_member', true,
      'is_owner', g.owner_id = auth.uid(),
      'created_at', g.created_at,
      'member_count', (
        select count(*) from public.habitly_habit_members m
        where m.group_id = g.id and not public.habitly_blocked_between(auth.uid(), m.user_id)
      ),
      'members', coalesce((
        select jsonb_agg(jsonb_build_object(
          'handle', p.data->'user'->>'handle',
          'name', p.data->'user'->>'name',
          'color', p.data->'user'->>'color', 'avatar', public.habitly_avatar_path(p.data),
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
          where mm.group_id = g.id and not public.habitly_blocked_between(auth.uid(), mm.user_id)
          order by mm.joined_at
          limit 100
        ) m
        left join public.habitly_profiles p on p.user_id = m.user_id
      ), '[]'::jsonb),
      'checkins', coalesce((
        select jsonb_agg(jsonb_build_object(
          'handle', p.data->'user'->>'handle',
          'name', p.data->'user'->>'name',
          'color', p.data->'user'->>'color', 'avatar', public.habitly_avatar_path(p.data),
          'is_me', c.user_id = auth.uid(),
          'day', c.done_on,
          'created_at', c.created_at
        ) order by c.done_on desc, c.created_at desc)
        from (
          select * from public.habitly_checkins cc
          where cc.group_id = g.id and not public.habitly_blocked_between(auth.uid(), cc.user_id)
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
          'color', p.data->'user'->>'color', 'avatar', public.habitly_avatar_path(p.data)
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
-- 5. 函式權限
-- ─────────────────────────────────────────────
-- 內部函式不能被直接呼叫
revoke execute on function
  public.habitly_clean_profile(),
  public.habitly_require_profile(),
  public.habitly_invite_blocked(uuid, text)
from public, anon, authenticated;
revoke execute on function
  public.join_habitly_group(uuid),
  public.notify_habitly_invite_join(uuid, text),
  public.get_habitly_groups(date),
  public.get_habitly_group(uuid, date)
from public, anon;
grant execute on function
  public.join_habitly_group(uuid),
  public.notify_habitly_invite_join(uuid, text),
  public.get_habitly_groups(date),
  public.get_habitly_group(uuid, date)
to authenticated;
-- 邀請預覽維持給還沒登入的人看
grant execute on function public.get_habitly_invite(uuid, text) to anon, authenticated;

-- 清空資料表、建觸發器這些 App 用不到的權限一起收回（一般 API 呼叫不到，多一道保險）
do $$
declare t text;
begin
  for t in select format('%I.%I', n.nspname, c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'habitly\_%'
  loop
    execute 'revoke truncate, trigger, references on table ' || t || ' from anon, authenticated';
  end loop;
end
$$;

commit;
