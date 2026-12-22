-- Habitly：社群推播（2026-12-22）
--
-- 按讚、留言、追蹤、加入習慣時，App 關著也收得到通知。
-- 由每分鐘執行的雲端函式 habitly-reminders 一起處理，不用另外設排程：
--   • habitly_notifications.pushed_at：處理過的時間，每則只處理一次
--   • habitly_follows.request_pushed_at：私人帳號收到的追蹤要求，同樣只處理一次
--   • 只看最近 15 分鐘、還沒讀過的，所以舊通知不會突然跳出來
-- 使用者不能自己改這兩個欄位（兩張表都沒有開放 update）。
--
-- 先執行這份 SQL，再部署雲端函式。

begin;

alter table public.habitly_notifications add column if not exists pushed_at timestamptz;
alter table public.habitly_follows add column if not exists request_pushed_at timestamptz;

create index if not exists habitly_notifications_unpushed_idx
  on public.habitly_notifications (created_at) where pushed_at is null;
create index if not exists habitly_follows_unpushed_idx
  on public.habitly_follows (created_at) where status = 'pending' and request_pushed_at is null;

commit;
