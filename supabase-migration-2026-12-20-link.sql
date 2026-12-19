-- Habitly 2026-12-20 舊帳號連結 Google / Facebook：請在 Supabase SQL Editor 執行這個檔案一次（可以重複執行）。
-- 舊帳號的人第一次按「使用 Google 繼續」時，Supabase 會另外建立一個空的新帳號，Google 就被綁在那個空帳號上，
-- 之後從舊帳號的設定也連結不了。這個函式讓那個空帳號自己刪掉，App 再幫舊帳號連結 Google。
-- 只有完全沒有資料的帳號能刪：沒有個人檔案、沒有用 Email 密碼註冊、沒有兩步驟驗證、沒有貼文和打卡紀錄。
create or replace function public.delete_habitly_empty_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception '請先登入。' using errcode = '42501';
  end if;
  if exists (select 1 from public.habitly_profiles where user_id = uid)
     or exists (select 1 from public.habitly_posts where user_id = uid)
     or exists (select 1 from public.habitly_checkins where user_id = uid)
     or exists (select 1 from public.habitly_habit_groups where owner_id = uid) then
    raise exception '這個帳號已經有資料，不能刪除。' using errcode = '42501';
  end if;
  if exists (select 1 from auth.identities where user_id = uid and provider = 'email')
     or exists (select 1 from auth.mfa_factors where user_id = uid) then
    raise exception '這個帳號不能用這個方式刪除。' using errcode = '42501';
  end if;
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.delete_habitly_empty_account() from public, anon;
grant execute on function public.delete_habitly_empty_account() to authenticated, service_role;
