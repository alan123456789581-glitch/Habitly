-- Habitly 2026-12-23：讓 App 知道目前登入的帳號有沒有密碼
-- 在 Supabase SQL Editor 整份執行。可以重複執行。只新增一個函式，不動任何資料。
--
--   • 改密碼時，有密碼的帳號要先確認目前密碼；只用 Google / Facebook 登入、沒設過密碼的不用
--   • 只看登入方式會猜錯：Google 帳號之後自己設了密碼，登入方式裡不一定看得出來；
--     Google 帳號改過 Email，會多出 Email 登入方式，但其實沒有密碼
--   • 只回答自己的帳號「有」或「沒有」，不會給出密碼或加密後的內容
begin;

create or replace function public.habitly_has_password()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    where u.id = auth.uid() and coalesce(u.encrypted_password, '') <> ''
  )
$$;

revoke execute on function public.habitly_has_password() from public, anon;
grant execute on function public.habitly_has_password() to authenticated;

commit;
