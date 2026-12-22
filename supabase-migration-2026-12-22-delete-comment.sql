-- Habitly：貼文主人可以刪掉自己貼文底下的留言（2026-12-22）
--
-- 原本 App 直接對 habitly_post_comments 下 delete。刪除政策允許貼文主人刪，
-- 但讀取政策只看得到「自己的」留言，所以資料庫找不到別人的留言，結果刪到 0 筆，
-- 畫面顯示「刪除失敗：沒有刪除權限」。
--
-- 改用伺服器函式刪除，不放寬讀取政策（放寬會讓人繞過封鎖、檢舉的隱藏規則直接讀表）。
--   • delete_habitly_comment(target_comment)：留言的人或貼文主人才能刪
--   • 留言的通知會跟著刪掉（外鍵 on delete cascade）
--   • 原本的刪除政策保留，舊版 App 刪自己的留言照常可用

begin;

create or replace function public.delete_habitly_comment(target_comment uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  removed uuid;
begin
  if me is null then raise exception '請先登入'; end if;
  delete from public.habitly_post_comments c
  where c.id = target_comment
    and (
      c.user_id = me
      or exists (select 1 from public.habitly_posts po where po.id = c.post_id and po.user_id = me)
    )
  returning c.id into removed;
  if removed is null then raise exception '找不到這則留言，或你不能刪除它'; end if;
  return removed;
end
$$;

revoke all on function public.delete_habitly_comment(uuid) from public, anon;
grant execute on function public.delete_habitly_comment(uuid) to authenticated;

commit;
