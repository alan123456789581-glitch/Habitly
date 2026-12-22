-- Habitly：自訂大頭貼（2026-12-22）
-- 大頭貼照片放在公開的 habitly-post-images 儲存空間，路徑是「使用者 id/avatar-時間.jpg」，
-- 存在個人資料 data.user.avatar；空字串代表用預設的顏色加名字第一個字。
-- 伺服器只回傳格式正確的路徑，App 再用它組出圖片網址。

create or replace function public.habitly_avatar_path(profile_data jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when profile_data->'user'->>'avatar' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/avatar-[0-9]{10,16}\.jpg$'
    then profile_data->'user'->>'avatar'
  end
$$;

revoke execute on function public.habitly_avatar_path(jsonb) from public, anon, authenticated;

-- 所有回傳 'color' 的函式，在旁邊加上 'avatar'。
-- 用目前線上的函式內容改寫，其他內容（權限、search_path、security definer）都不變；
-- 已經改過的函式會跳過，所以重跑也安全。
do $migrate$
declare
  f record;
  def text;
  fixed text;
  changed int := 0;
begin
  for f in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'get_habitly_blocks', 'get_habitly_comments', 'get_habitly_feed_page', 'get_habitly_group',
        'get_habitly_groups', 'get_habitly_invite', 'get_habitly_notifications', 'get_habitly_social_state',
        'get_habitly_user_profile', 'habitly_user_card'
      )
      and p.prosrc like '%''color''%'
      and p.prosrc not like '%habitly_avatar_path%'
  loop
    def := pg_get_functiondef(f.oid);
    fixed := regexp_replace(
      def,
      '''color'', ([a-z_]+(\.data)?)->''user''->>''color''',
      '''color'', \1->''user''->>''color'', ''avatar'', public.habitly_avatar_path(\1)',
      'g'
    );
    if fixed = def then
      raise exception '% 找不到要改的 color 欄位', f.oid::regprocedure;
    end if;
    execute fixed;
    changed := changed + 1;
  end loop;
  raise notice '已加上大頭貼的函式：% 個', changed;
end
$migrate$;
