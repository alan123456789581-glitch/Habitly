-- Habitly 2026-12-20：刪除帳號
-- 在 Supabase SQL Editor 整份執行。可以重複執行。需要先執行 supabase-migration-2026-12-20-blocks-reports.sql。
--
-- 刪除帳號：
--   • 要輸入自己的使用者 ID（沒有 ID 的帳號輸入 delete）才會刪除；開了兩步驟驗證的帳號要先通過驗證
--   • 自己建立的共同習慣交給最早加入的其他成員；沒有其他成員的就一起刪除
--   • 其他資料（個人檔案、貼文、留言、按讚、追蹤、通知、打卡、推播、封鎖）都會跟著帳號刪除
--   • 照片和影片檔由前端先用 Storage API 刪除（資料庫不能直接刪檔案）
--
-- 另外修正：habitly_reports 補上 report_habitly_content 需要的唯一限制，狀態也接受 resolved
-- （正式資料庫先建立了另一版資料表，少了這個限制，所有檢舉都會失敗）

begin;

-- ─────────────────────────────────────────────
-- 檢舉資料表補齊
-- ─────────────────────────────────────────────
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'habitly_reports_once' and conrelid = 'public.habitly_reports'::regclass) then
    alter table public.habitly_reports add constraint habitly_reports_once unique (reporter_id, target_kind, target_id);
  end if;
end $$;
alter table public.habitly_reports drop constraint if exists habitly_reports_status_check;
alter table public.habitly_reports add constraint habitly_reports_status_check check (status in ('open', 'reviewed', 'resolved', 'dismissed'));

-- ─────────────────────────────────────────────
-- 刪除帳號
-- ─────────────────────────────────────────────
create or replace function public.delete_habitly_account(confirm_text text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := auth.uid();
declare my_handle text;
begin
  if uid is null then raise exception '請先登入。' using errcode = '42501'; end if;
  if not public.habitly_mfa_satisfied() then
    raise exception '請先完成兩步驟驗證，再刪除帳號。' using errcode = '42501';
  end if;
  select lower(p.data->'user'->>'handle') into my_handle from public.habitly_profiles p where p.user_id = uid;
  if lower(trim(coalesce(confirm_text, ''))) <> coalesce(nullif(my_handle, ''), 'delete') then
    raise exception '確認文字不符，帳號沒有刪除。' using errcode = '22023';
  end if;
  -- 自己建立的共同習慣：交給最早加入的成員；沒有其他成員就刪掉
  update public.habitly_habit_groups g
    set owner_id = (
      select m.user_id from public.habitly_habit_members m
      where m.group_id = g.id and m.user_id <> uid
      order by m.joined_at, m.user_id
      limit 1
    )
    where g.owner_id = uid
      and exists (select 1 from public.habitly_habit_members m where m.group_id = g.id and m.user_id <> uid);
  delete from public.habitly_habit_groups where owner_id = uid;
  -- 其他資料（個人檔案、貼文、留言、按讚、追蹤、通知、打卡、推播、封鎖）都會跟著刪除
  delete from auth.users where id = uid;
  return true;
end
$$;

-- ─────────────────────────────────────────────

revoke execute on function public.delete_habitly_account(text) from public, anon;
grant execute on function public.delete_habitly_account(text) to authenticated;

commit;
