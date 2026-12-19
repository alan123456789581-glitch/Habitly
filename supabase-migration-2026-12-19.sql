-- Habitly 2026-12-19 資安更新：請在 Supabase SQL Editor 執行這個檔案一次（可以重複執行）。
-- 內容：
--   1. 私人帳號的貼文和按讚紀錄：直接查資料表也只有自己和好友看得到（之前只有動態牆有擋）
--   2. 不能對看不到的貼文按讚
--   3. 使用者 ID 在資料庫裡也不能重複，避免有人改資料冒用別人的 ID
--   4. 沒登入的訪客不能呼叫 Habitly 的資料庫函式；觸發器函式不能被直接呼叫
--   5. 固定兩個函式的 search_path
--   6. 開了兩步驟驗證的帳號，要完成驗證（aal2）才能讀寫資料和照片，不再只靠 App 畫面擋
-- 要取消第 6 項時，執行：
--   alter role authenticator reset pgrst.db_pre_request;
--   notify pgrst, 'reload config';

-- 1. 私人帳號的貼文、按讚紀錄
-- 原本的「登入的人都能讀」是寬鬆規則（permissive），這裡加上限制規則（restrictive），兩個都要通過才讀得到。
drop policy if exists "Only visible posts can be read" on public.habitly_posts;
create policy "Only visible posts can be read"
  on public.habitly_posts as restrictive for select to authenticated
  using (user_id = (select auth.uid()) or public.habitly_can_view_post(id));

drop policy if exists "Only likes on visible posts can be read" on public.habitly_post_likes;
create policy "Only likes on visible posts can be read"
  on public.habitly_post_likes as restrictive for select to authenticated
  using (user_id = (select auth.uid()) or public.habitly_can_view_post(post_id));

-- 2. 只能對看得到的貼文按讚
drop policy if exists "Users can only like visible posts" on public.habitly_post_likes;
create policy "Users can only like visible posts"
  on public.habitly_post_likes as restrictive for insert to authenticated
  with check (public.habitly_can_view_post(post_id));

-- 3. 使用者 ID 不能重複（不分大小寫）
create unique index if not exists habitly_profiles_handle_key
  on public.habitly_profiles (lower(data->'user'->>'handle'))
  where coalesce(data->'user'->>'handle', '') <> '';

-- 5. 固定 search_path（避免被同名的物件換掉）
alter function public.habitly_clean_symbol(text) set search_path = '';
alter function public.habitly_clean_habit(jsonb) set search_path = '';

-- 6. 兩步驟驗證：開了驗證器的帳號，這次登入有沒有完成驗證
create or replace function public.habitly_mfa_satisfied()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is null
      or coalesce((select auth.jwt()->>'aal'), 'aal1') = 'aal2'
      or not exists (
        select 1 from auth.mfa_factors f
        where f.user_id = (select auth.uid()) and f.status = 'verified'
      );
$$;

-- 每個資料 API（PostgREST）請求開始前都會先跑這個函式；沒完成驗證就回 403。
-- 訊息裡的 aal2 讓 App 認得這個錯誤，顯示「請完成兩步驟驗證」。
create or replace function public.habitly_check_request()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce((select auth.jwt()->>'role'), '') = 'authenticated'
     and not public.habitly_mfa_satisfied() then
    raise exception using
      errcode = 'PT403',
      message = '這個帳號開啟了兩步驟驗證，請重新登入並完成驗證（aal2）。',
      hint = 'insufficient_aal';
  end if;
end;
$$;

-- 照片影片（Storage）不經過上面的函式，要另外加限制規則
drop policy if exists "Habitly media requires MFA when enabled" on storage.objects;
create policy "Habitly media requires MFA when enabled"
  on storage.objects as restrictive to authenticated
  using (bucket_id not in ('habitly-post-images', 'habitly-checkin-media') or public.habitly_mfa_satisfied())
  with check (bucket_id not in ('habitly-post-images', 'habitly-checkin-media') or public.habitly_mfa_satisfied());

-- 4. 函式權限：Supabase 預設讓沒登入的訪客（anon）也能呼叫，這裡收回。
--    觸發器函式只給資料庫自己用；其他函式只給登入的人（authenticated）。
--    每個請求都要跑的 habitly_check_request 例外，訪客和伺服器也要能執行。
--    之後新增的函式不會被這裡改到：新函式要自己決定給誰用（只給登入的人時，記得 revoke ... from public, anon）。
revoke execute on function
  public.habitly_bump_profile_revision(),
  public.habitly_notify_comment(),
  public.habitly_notify_friend_accept(),
  public.habitly_notify_like()
from public, anon, authenticated;

revoke execute on function
  public.create_habitly_group(jsonb),
  public.find_habitly_user(text),
  public.get_habitly_comments(uuid),
  public.get_habitly_feed(text, integer),
  public.get_habitly_group(uuid, date),
  public.get_habitly_groups(date),
  public.get_habitly_notifications(integer),
  public.get_habitly_push_public_key(),
  public.get_habitly_social_state(),
  public.join_habitly_group(uuid),
  public.leave_habitly_group(uuid),
  public.mark_habitly_notifications_read(),
  public.notify_habitly_join(uuid),
  public.respond_habitly_friend_request(uuid, text),
  public.save_habitly_profile(jsonb, bigint),
  public.save_habitly_push_subscription(text, text, text, text),
  public.send_habitly_friend_request(text),
  public.sync_habitly_checkins(uuid, date[], date),
  public.habitly_can_view_post(uuid),
  public.habitly_is_group_member(uuid),
  public.habitly_clean_habit(jsonb),
  public.habitly_clean_symbol(text),
  public.habitly_mfa_satisfied()
from public, anon;

grant execute on function
  public.create_habitly_group(jsonb),
  public.find_habitly_user(text),
  public.get_habitly_comments(uuid),
  public.get_habitly_feed(text, integer),
  public.get_habitly_group(uuid, date),
  public.get_habitly_groups(date),
  public.get_habitly_notifications(integer),
  public.get_habitly_push_public_key(),
  public.get_habitly_social_state(),
  public.join_habitly_group(uuid),
  public.leave_habitly_group(uuid),
  public.mark_habitly_notifications_read(),
  public.notify_habitly_join(uuid),
  public.respond_habitly_friend_request(uuid, text),
  public.save_habitly_profile(jsonb, bigint),
  public.save_habitly_push_subscription(text, text, text, text),
  public.send_habitly_friend_request(text),
  public.sync_habitly_checkins(uuid, date[], date),
  public.habitly_can_view_post(uuid),
  public.habitly_is_group_member(uuid),
  public.habitly_clean_habit(jsonb),
  public.habitly_clean_symbol(text),
  public.habitly_mfa_satisfied()
to authenticated;
grant execute on function public.habitly_check_request() to anon, authenticated, service_role;

-- 6（續）. 啟用：讓資料 API 每個請求都先跑檢查
alter role authenticator set pgrst.db_pre_request = 'public.habitly_check_request';
notify pgrst, 'reload config';
