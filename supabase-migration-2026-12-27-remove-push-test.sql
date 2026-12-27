-- Habitly 2026-12-27：停用「傳送測試通知」
-- 狀態：2026-12-27 已套用到正式資料庫。函式 2026-12-27 23:08 已部署（第 12 版）。
-- 改了什麼：App 已經沒有這個按鈕。request_habitly_push_test 改成只回一句說明，不再登記要送的測試。
--           先留著函式，還沒更新的分頁才會看到清楚的說明，不會被說成網路問題。
-- 順序：新網頁上線、確認沒有人再按 → 執行這份 → 等 2 分鐘 → 部署拿掉 sendTests 的 habitly-reminders。
--       這份和函式不能對調：函式先拿掉的話，舊分頁會一直說「傳送中」，卻永遠收不到。
-- 不動任何資料，可以重複執行。之後如果重新執行 supabase-migration-2026-12-23-daily-reminder.sql，
-- 這個函式會變回舊的，要再執行一次這份。
-- 怎麼退回：先部署回還有 sendTests 的函式（git 0d05e36 的四個檔案），再執行
-- supabase-migration-2026-12-23-daily-reminder.sql 裡建立 request_habitly_push_test 的那一段
-- （從 create or replace 到 grant）。不要整份重跑，不然 save_habitly_push_subscription 也會變回那一版。
begin;

create or replace function public.request_habitly_push_test(sub_endpoint text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception '請先登入' using errcode = '42501';
  end if;
  -- 舊版 App 看到 does not exist 會說「這個功能還在更新」；拿掉這幾個字，會變成「請檢查網路」
  raise exception '測試通知已經拿掉了，請重新整理頁面（does not exist）';
end;
$$;

revoke execute on function public.request_habitly_push_test(text) from public, anon;
grant execute on function public.request_habitly_push_test(text) to authenticated;

commit;
