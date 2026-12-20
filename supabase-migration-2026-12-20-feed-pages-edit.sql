-- Habitly 2026-12-20：動態分頁載入、貼文與留言可以編輯
-- 在 Supabase SQL Editor 整份執行。可以重複執行。需要先執行 supabase-migration-2026-12-20-blocks-reports.sql。
--
-- 動態分頁：
--   • get_habitly_feed_page(scope, max_count, before_at, before_id)：拿比 (before_at, before_id) 更舊的貼文，
--     一次最多 100 則；沒有上限，可以一直往下載到最舊的那則
--   • get_habitly_feed 保留原本的參數，改成直接呼叫上面的函式（舊版 App 照常可用）
--   • 貼文和留言多回傳 edited_at
--
-- 編輯：
--   • habitly_posts、habitly_post_comments 加上 edited_at 欄位
--   • edit_habitly_post(target_post, new_body)：只能改自己的貼文文字（照片、習慣不能改），最多 500 字；
--     沒有照片的貼文文字不能是空的
--   • edit_habitly_comment(target_comment, new_body)：只能改自己的留言，1～300 字
--   • 內容沒變就不更新，也不會標成「已編輯」
--   • 資料表本身仍然不開放 update，只能透過這兩個函式改

begin;

alter table public.habitly_posts add column if not exists edited_at timestamptz;
alter table public.habitly_post_comments add column if not exists edited_at timestamptz;

-- 分頁用：同一時間的貼文再用 id 排序，翻頁不會漏也不會重複
create index if not exists habitly_posts_created_id_idx on public.habitly_posts (created_at desc, id desc);

-- ─────────────────────────────────────────────
-- 動態分頁
-- ─────────────────────────────────────────────
create or replace function public.get_habitly_feed_page(
  scope text default 'all',
  max_count integer default 20,
  before_at timestamptz default null,
  before_id uuid default null
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with followee_ids as (
    select f.followee_id as user_id from public.habitly_follows f
    where f.follower_id = auth.uid() and f.status = 'accepted'
  ),
  visible as (
    select po.*
    from public.habitly_posts po
    left join public.habitly_profiles author on author.user_id = po.user_id
    where auth.uid() is not null
      and (before_at is null or (po.created_at, po.id) < (before_at, coalesce(before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
      and (scope <> 'following' or po.user_id = auth.uid() or po.user_id in (select user_id from followee_ids))
      and (
        coalesce(author.data->'settings'->>'private', 'false') <> 'true'
        or po.user_id = auth.uid()
        or po.user_id in (select user_id from followee_ids)
      )
      and public.habitly_can_view_post(po.id)
    order by po.created_at desc, po.id desc
    limit least(greatest(coalesce(max_count, 20), 1), 100)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', v.id,
    'body', v.body,
    'created_at', v.created_at,
    'edited_at', v.edited_at,
    'is_mine', v.user_id = auth.uid(),
    'handle', pr.data->'user'->>'handle',
    'name', pr.data->'user'->>'name',
    'color', pr.data->'user'->>'color',
    'like_count', (select count(*) from public.habitly_post_likes l where l.post_id = v.id),
    'liked', exists (select 1 from public.habitly_post_likes l where l.post_id = v.id and l.user_id = auth.uid()),
    'comment_count', (select count(*) from public.habitly_post_comments c where c.post_id = v.id),
    'habit', v.habit,
    'image_path', v.image_path,
    'group_member_count', case
      when v.habit->>'group_id' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then (select count(*) from public.habitly_habit_members m where m.group_id = (v.habit->>'group_id')::uuid)
    end,
    'group_joined', case
      when v.habit->>'group_id' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then exists (
        select 1 from public.habitly_habit_members m
        where m.group_id = (v.habit->>'group_id')::uuid and m.user_id = auth.uid()
      )
      else false
    end
  ) order by v.created_at desc, v.id desc), '[]'::jsonb)
  from visible v
  left join public.habitly_profiles pr on pr.user_id = v.user_id
$$;

create or replace function public.get_habitly_feed(scope text default 'all', max_count integer default 50)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select public.get_habitly_feed_page(scope, coalesce(max_count, 50), null, null)
$$;

-- ─────────────────────────────────────────────
-- 留言：多回傳 edited_at
-- ─────────────────────────────────────────────
create or replace function public.get_habitly_comments(target_post uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when not public.habitly_can_view_post(target_post) then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id,
      'body', c.body,
      'created_at', c.created_at,
      'edited_at', c.edited_at,
      'is_mine', c.user_id = auth.uid(),
      'can_delete', c.user_id = auth.uid() or po.user_id = auth.uid(),
      'handle', pr.data->'user'->>'handle',
      'name', pr.data->'user'->>'name',
      'color', pr.data->'user'->>'color'
    ) order by c.created_at)
    from (
      select * from public.habitly_post_comments cc
      where cc.post_id = target_post
        and (
          cc.user_id = auth.uid()
          or (
            not public.habitly_blocked_between(auth.uid(), cc.user_id)
            and not public.habitly_reported_by_me('comment', cc.id)
            and not public.habitly_report_hidden('comment', cc.id)
          )
        )
      order by cc.created_at
      limit 200
    ) c
    join public.habitly_posts po on po.id = c.post_id
    left join public.habitly_profiles pr on pr.user_id = c.user_id
  ), '[]'::jsonb) end
$$;

-- ─────────────────────────────────────────────
-- 編輯
-- ─────────────────────────────────────────────
create or replace function public.edit_habitly_post(target_post uuid, new_body text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  row_post public.habitly_posts%rowtype;
  cleaned text := btrim(coalesce(new_body, ''));
begin
  if me is null then raise exception '請先登入'; end if;
  select * into row_post from public.habitly_posts where id = target_post for update;
  if not found or row_post.user_id <> me then raise exception '找不到這則貼文，或你不能編輯它'; end if;
  if char_length(cleaned) > 500 then raise exception '貼文最多 500 字'; end if;
  if cleaned = '' and row_post.image_path is null then raise exception '貼文內容不能空白'; end if;
  if cleaned is distinct from row_post.body then
    update public.habitly_posts set body = cleaned, edited_at = now() where id = target_post
    returning * into row_post;
  end if;
  return jsonb_build_object('id', row_post.id, 'body', row_post.body, 'edited_at', row_post.edited_at);
end
$$;

create or replace function public.edit_habitly_comment(target_comment uuid, new_body text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  row_comment public.habitly_post_comments%rowtype;
  cleaned text := btrim(coalesce(new_body, ''));
begin
  if me is null then raise exception '請先登入'; end if;
  select * into row_comment from public.habitly_post_comments where id = target_comment for update;
  if not found or row_comment.user_id <> me then raise exception '找不到這則留言，或你不能編輯它'; end if;
  if cleaned = '' then raise exception '留言內容不能空白'; end if;
  if char_length(cleaned) > 300 then raise exception '留言最多 300 字'; end if;
  if cleaned is distinct from row_comment.body then
    update public.habitly_post_comments set body = cleaned, edited_at = now() where id = target_comment
    returning * into row_comment;
  end if;
  return jsonb_build_object('id', row_comment.id, 'body', row_comment.body, 'edited_at', row_comment.edited_at);
end
$$;

revoke all on function public.get_habitly_feed_page(text, integer, timestamptz, uuid) from public, anon;
revoke all on function public.get_habitly_feed(text, integer) from public, anon;
revoke all on function public.get_habitly_comments(uuid) from public, anon;
revoke all on function public.edit_habitly_post(uuid, text) from public, anon;
revoke all on function public.edit_habitly_comment(uuid, text) from public, anon;
grant execute on function public.get_habitly_feed_page(text, integer, timestamptz, uuid) to authenticated;
grant execute on function public.get_habitly_feed(text, integer) to authenticated;
grant execute on function public.get_habitly_comments(uuid) to authenticated;
grant execute on function public.edit_habitly_post(uuid, text) to authenticated;
grant execute on function public.edit_habitly_comment(uuid, text) to authenticated;

commit;
