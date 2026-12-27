-- Habitly 2026-12-27：App 內意見回饋（2026-12-27 已套用）
-- 改了什麼：使用者在設定打字送出，先存進 habitly_feedback，再由每分鐘執行的雲端函式 habitly-reminders 寄到我們的信箱。
--   • 任何使用者都讀不到這張表，包括自己送的；只能透過 submit_habitly_feedback 新增
--   • 一則 2～1000 字；每人 10 分鐘 3 則（固定的 10 分鐘一格）、一天 5 則（台灣時間 0 點重算）
--   • 不存 Email。使用者勾「可以回覆我」時，寄信那一刻才去查
--   • 刪除帳號時一起刪，還沒寄的也不會再寄。滿 180 天由雲端函式清掉
-- 需要先執行過 supabase-migration-2026-12-23-rate-limits.sql。
-- 只新增一張表、兩個索引和一個函式，不動任何既有資料，可以重複執行。舊版網頁不受影響。
-- 先執行這份 SQL，再部署雲端函式，最後網頁才上線。
-- 怎麼退回：先收起網頁的入口，再部署回沒有寄信的函式。表和函式留著沒有影響，也不會弄丟已經收到的意見。
begin;

-- 等別人的鎖最多 5 秒，等不到就整份取消，不會卡住網站
set local lock_timeout = '5s';

-- id：我們自己的編號，寫在信裡，也用來防止重複寄。client_id：前端產生的編號，同一則重送時一樣
-- mail_next_at：什麼時候可以寄（失敗後會往後延）；mail_tried_at：最近一次嘗試
-- mail_error：只有狀態碼和錯誤代號，沒有內容也沒有 Email
create table if not exists public.habitly_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id uuid not null,
  body text not null check (char_length(body) between 2 and 1000),
  can_reply boolean not null default false,
  context jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  mailed_at timestamptz,
  mail_attempts integer not null default 0,
  mail_tried_at timestamptz,
  mail_next_at timestamptz not null default now(),
  mail_error text,
  constraint habitly_feedback_once unique (user_id, client_id)
);
-- 每分鐘找還沒寄的；每小時清滿 180 天的
create index if not exists habitly_feedback_waiting_idx on public.habitly_feedback (mail_next_at) where mailed_at is null;
create index if not exists habitly_feedback_created_idx on public.habitly_feedback (created_at);

-- 沒有任何規則：誰都不能直接讀寫，只能透過下面的函式新增
alter table public.habitly_feedback enable row level security;
revoke all on table public.habitly_feedback from public, anon, authenticated;

-- 送出一則意見。回傳代號，畫面上的文字由前端決定：
--   ok           存好了（重送同一則也是 ok，不會多存，也不算次數）
--   too_short    去掉頭尾空白後不到 2 個字
--   too_long     超過 1000 個字
--   too_fast     這 10 分鐘已經送了 3 則
--   daily_limit  今天已經送了 5 則
-- p_context 只收下面列出的欄位和值，其他的丟掉，不會因此送不出去
create or replace function public.submit_habitly_feedback(p_id uuid, p_body text, p_can_reply boolean, p_context jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  info jsonb := case when jsonb_typeof(p_context) = 'object' then p_context else '{}'::jsonb end;
  message text;
begin
  if me is null then
    raise exception '請先登入' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception '資料不完整，請重新整理頁面再試' using errcode = '22023';
  end if;

  -- 同一個人的一次處理一則：連按兩下、逾時後重送、兩個分頁同時送，都不會變成兩則或超過次數
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('habitly_feedback|' || me::text, 0));
  if exists (select 1 from public.habitly_feedback f where f.user_id = me and f.client_id = p_id) then
    return 'ok';
  end if;

  -- 太長的先擋下，不用再整理文字
  if char_length(p_body) > 10000 then
    return 'too_long';
  end if;
  -- 換行統一成一種，拿掉看不到的控制字元，再去掉頭尾空白（包括全形空白和零寬字元）
  message := regexp_replace(coalesce(p_body, ''), E'\r\n?', E'\n', 'g');
  message := regexp_replace(message, E'[\\u0001-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f]', '', 'g');
  message := regexp_replace(message, E'^[\\s\\u00a0\\u200b-\\u200d\\u2060\\u3000\\ufeff]+|[\\s\\u00a0\\u200b-\\u200d\\u2060\\u3000\\ufeff]+$', '', 'g');
  if char_length(message) < 2 then
    return 'too_short';
  elsif char_length(message) > 1000 then
    return 'too_long';
  end if;

  -- 超過次數時，這一段記的次數會自動復原：沒送成功的不算
  begin
    if public.habitly_count_action('feedback', 1440) > 5 then
      raise exception 'daily_limit' using errcode = 'HF001';
    end if;
    if public.habitly_count_action('feedback', 10) > 3 then
      raise exception 'too_fast' using errcode = 'HF002';
    end if;
  exception
    when sqlstate 'HF001' then return 'daily_limit';
    when sqlstate 'HF002' then return 'too_fast';
  end;

  insert into public.habitly_feedback (user_id, client_id, body, can_reply, context)
  values (me, p_id, message, coalesce(p_can_reply, false), jsonb_strip_nulls(jsonb_build_object(
    'app_version', case when info->>'app_version' ~ '^[0-9A-Za-z._-]{1,20}$' then info->>'app_version' end,
    'device', case when info->>'device' in ('iphone', 'ipad', 'android', 'computer') then info->>'device' end,
    'browser', case when info->>'browser' in ('safari', 'chrome', 'firefox', 'edge', 'samsung', 'line', 'instagram', 'threads', 'facebook', 'other') then info->>'browser' end,
    'standalone', case when jsonb_typeof(info->'standalone') = 'boolean' then info->'standalone' end,
    'language', case when info->>'language' in ('zh', 'en') then info->>'language' end
  )));
  return 'ok';
end
$$;

revoke execute on function public.submit_habitly_feedback(uuid, text, boolean, jsonb) from public, anon;
grant execute on function public.submit_habitly_feedback(uuid, text, boolean, jsonb) to authenticated;

commit;
