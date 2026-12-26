-- Habitly 2026-12-26：分辨推播是給誰的（2026-12-27 已套用）
-- 為什麼：登出後留在手機上的舊邀請通知，被下一個登入的人點開，會變成他的邀請。
-- 改了什麼：新增 get_habitly_push_code()，讓 App 查「我自己的收件代碼」，和推播裡帶的 to 比對，不一樣就不打開。
--
-- 代碼是用只有伺服器知道的推播私鑰和使用者 id 算出來的 32 個字，看不出是誰，拿別人的 id 也算不出來；
-- 函式只回傳自己的，不收參數。算法和雲端函式 habitly-reminders/social.js 的 recipientCode 一樣，要改就兩邊一起改。
-- 只新增一個函式，不動任何資料，可以重複執行。網頁還沒更新時沒有人會呼叫，先執行沒有影響。
-- 怎麼退回：留著沒有影響；一定要拿掉的話，寫在 AUTH_SETUP.md 第 22 節。
begin;

create or replace function public.get_habitly_push_code()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select left(encode(sha256(convert_to('habitly-push-to|' || (k.private_jwk->>'d') || '|' || (select auth.uid())::text, 'UTF8')), 'hex'), 32)
  from public.habitly_push_keys k
  where k.id = 1 and (select auth.uid()) is not null
$$;

revoke execute on function public.get_habitly_push_code() from public, anon;
grant execute on function public.get_habitly_push_code() to authenticated;

commit;
