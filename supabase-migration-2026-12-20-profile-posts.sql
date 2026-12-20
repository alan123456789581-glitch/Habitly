-- Habitly 2026-12-20：個人頁貼文分頁
-- 在 Supabase SQL Editor 整份執行。可以重複執行。需要先執行 supabase-migration-2026-12-20-feed-pages-edit.sql。
--
-- get_habitly_user_profile 只附最近 30 則貼文；更舊的用 get_habitly_user_posts 一頁一頁拿：
--   • get_habitly_user_posts(target_handle, max_count, before_at, before_id)：比 (before_at, before_id) 更舊的貼文，一次最多 50 則
--   • 看不到這個人（私人帳號沒追蹤、互相封鎖）就回傳空陣列；每則貼文也照 habitly_can_view_post 過濾（檢舉隱藏的不會出現）
--   • 回傳的欄位和個人頁原本的貼文一樣，另外多 edited_at

begin;

-- 個人頁分頁用：某個人的貼文依時間排序
create index if not exists habitly_posts_user_created_idx on public.habitly_posts (user_id, created_at desc, id desc);

create or replace function public.get_habitly_user_posts(
  target_handle text,
  max_count integer default 30,
  before_at timestamptz default null,
  before_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  target_id uuid;
begin
  if me is null then return '[]'::jsonb; end if;
  target_id := public.find_habitly_user(target_handle);
  if target_id is null or not public.habitly_can_view_user(target_id) then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', po.id,
      'body', po.body,
      'image_path', po.image_path,
      'habit', po.habit,
      'created_at', po.created_at,
      'edited_at', po.edited_at,
      'like_count', (select count(*) from public.habitly_post_likes l where l.post_id = po.id),
      'comment_count', (select count(*) from public.habitly_post_comments c where c.post_id = po.id)
    ) order by po.created_at desc, po.id desc)
    from (
      select * from public.habitly_posts pp
      where pp.user_id = target_id
        and (before_at is null or (pp.created_at, pp.id) < (before_at, coalesce(before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
        and public.habitly_can_view_post(pp.id)
      order by pp.created_at desc, pp.id desc
      limit least(greatest(coalesce(max_count, 30), 1), 50)
    ) po
  ), '[]'::jsonb);
end
$$;

revoke all on function public.get_habitly_user_posts(text, integer, timestamptz, uuid) from public, anon;
grant execute on function public.get_habitly_user_posts(text, integer, timestamptz, uuid) to authenticated;

commit;
