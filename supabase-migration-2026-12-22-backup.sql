-- Habitly 2026-12-22：每天自動備份（資料庫內的快照）
-- 在 Supabase SQL Editor 整份執行。可以重複執行。只新增 habitly_backup 這個 schema 和一個排程，不改任何既有資料。
--
-- 每天台灣時間 04:15 把帳號和所有 habitly_ 資料表存成一份快照，保留 14 天。
-- 防的是：誤刪資料、SQL 寫錯、程式出錯。
-- 防不了：整個 Supabase 專案不見（快照和資料在同一個資料庫）；照片和影片的檔案也不在裡面。
--
-- 看有哪些備份：  select * from habitly_backup.list();
-- 試算缺了什麼：  select * from habitly_backup.restore('2026-12-22 20:15:00+00');            -- 只算筆數，不會改資料
-- 真的補回來：    select * from habitly_backup.restore('2026-12-22 20:15:00+00', p_apply => true);
--   只補一張表：  p_table => 'habitly_posts'
--   只補一個人：  p_user  => '使用者的 uuid'
-- 還原只會補回「現在不見了」的資料，不會覆蓋還在的資料。

begin;

create schema if not exists habitly_backup;
revoke all on schema habitly_backup from public, anon, authenticated, service_role;

create table if not exists habitly_backup.snapshots (
  taken_at timestamptz not null,
  table_name text not null,
  row_count integer not null,
  rows jsonb not null,
  primary key (taken_at, table_name)
);
alter table habitly_backup.snapshots enable row level security;
revoke all on table habitly_backup.snapshots from public, anon, authenticated, service_role;

-- 要備份的資料表，照外鍵的順序（還原時先補被參照的）。之後新增的 habitly_ 資料表會自動排在最後面。
create or replace function habitly_backup.table_list()
returns table (ord bigint, table_name text)
language sql stable
set search_path = ''
as $$
  with known as (
    select k.name, k.ord from unnest(array[
      'auth.users', 'auth.identities', 'auth.mfa_factors',
      'public.habitly_profiles', 'public.habitly_habit_groups', 'public.habitly_habit_members',
      'public.habitly_posts', 'public.habitly_post_comments'
    ]) with ordinality as k(name, ord)
  ), found as (
    select n.nspname || '.' || c.relname as name
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r' and (
      (n.nspname = 'public' and c.relname like 'habitly\_%' and c.relname <> 'habitly_push_sent')
      or (n.nspname = 'auth' and c.relname in ('users', 'identities', 'mfa_factors'))
    )
  )
  select row_number() over (order by known.ord nulls last, found.name), found.name
  from found left join known on known.name = found.name
$$;

-- 存一份快照，再清掉 14 天前的。清理和備份在同一個交易裡：備份失敗就不會清舊的。
create or replace function habitly_backup.take()
returns timestamptz
language plpgsql
set search_path = ''
as $$
declare
  t record;
  -- 一次性的驗證碼不需要備份；欄位要留空字串，Supabase Auth 讀到 null 會出錯
  blank_tokens constant jsonb := '{"confirmation_token":"","recovery_token":"","email_change_token_new":"","email_change_token_current":"","phone_change_token":"","reauthentication_token":""}';
begin
  for t in select l.table_name from habitly_backup.table_list() l order by l.ord loop
    execute format(
      'insert into habitly_backup.snapshots (taken_at, table_name, row_count, rows)
       select now(), %L, count(*), coalesce(jsonb_agg(to_jsonb(x) || %L::jsonb), ''[]''::jsonb) from %s x',
      t.table_name, case when t.table_name = 'auth.users' then blank_tokens else '{}'::jsonb end, t.table_name::regclass);
  end loop;
  delete from habitly_backup.snapshots s where s.taken_at < now() - interval '14 days';
  return now();
end
$$;

create or replace function habitly_backup.list()
returns table (taken_at timestamptz, tables bigint, total_rows bigint, users integer, posts integer)
language sql stable
set search_path = ''
as $$
  select s.taken_at, count(*), sum(s.row_count),
    max(s.row_count) filter (where s.table_name = 'auth.users'),
    max(s.row_count) filter (where s.table_name = 'public.habitly_posts')
  from habitly_backup.snapshots s group by s.taken_at order by s.taken_at desc
$$;

-- 從快照補回不見的資料。p_apply 沒設成 true 時只試算（missing），不會改資料。
create or replace function habitly_backup.restore(
  p_taken_at timestamptz, p_table text default null, p_user uuid default null, p_apply boolean default false
)
returns table (table_name text, in_backup integer, missing integer, restored integer)
language plpgsql
set search_path = ''
as $$
declare
  t record;
  cols text;
  keys text;
  wanted jsonb;
  lost jsonb;
begin
  if not exists (select 1 from habitly_backup.snapshots s where s.taken_at = p_taken_at) then
    raise exception '找不到 % 的備份，請先用 select * from habitly_backup.list() 查時間。', p_taken_at;
  end if;
  if p_table is not null and not exists (
    select 1 from habitly_backup.snapshots s where s.taken_at = p_taken_at and s.table_name in (p_table, 'public.' || p_table)
  ) then
    raise exception '這份備份裡沒有 % 這張資料表。', p_table;
  end if;

  for t in
    select l.table_name as name, s.rows
    from habitly_backup.table_list() l
    join habitly_backup.snapshots s on s.table_name = l.table_name and s.taken_at = p_taken_at
    where p_table is null or l.table_name in (p_table, 'public.' || p_table)
    order by l.ord
  loop
    -- 只補某個人時：任何一個欄位等於他的 id 的資料都算
    select coalesce(jsonb_agg(r), '[]'::jsonb) into wanted
    from jsonb_array_elements(t.rows) r
    where p_user is null or exists (select 1 from jsonb_each_text(r) f where f.value = p_user::text);

    select string_agg(format('c.%1$I = b.%1$I', a.attname), ' and ') into keys
    from pg_catalog.pg_index i join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
    where i.indrelid = t.name::regclass and i.indisprimary;

    execute format(
      'select coalesce(jsonb_agg(r), ''[]''::jsonb) from jsonb_array_elements($1) r
       cross join lateral jsonb_populate_record(null::%1$s, r) b
       where not exists (select 1 from %1$s c where %2$s)', t.name::regclass, keys)
      into lost using wanted;

    table_name := t.name;
    in_backup := jsonb_array_length(wanted);
    missing := jsonb_array_length(lost);
    restored := 0;
    if p_apply and missing > 0 then
      -- 系統自動產生的欄位不能寫入
      select string_agg(format('%I', a.attname), ', ' order by a.attnum) into cols
      from pg_catalog.pg_attribute a
      where a.attrelid = t.name::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '';
      -- 還原時不要再發一次按讚、留言通知，也不要改個人檔案的版本號
      if t.name like 'public.%' then execute format('alter table %s disable trigger user', t.name::regclass); end if;
      execute format(
        'insert into %1$s (%2$s) select %2$s from jsonb_populate_recordset(null::%1$s, $1) on conflict do nothing',
        t.name::regclass, cols) using lost;
      get diagnostics restored = row_count;
      if t.name like 'public.%' then execute format('alter table %s enable trigger user', t.name::regclass); end if;
    end if;
    -- 帳號被刪時共同習慣會留著、建立者變成空的，也一起補回來
    if p_apply and t.name = 'public.habitly_habit_groups' then
      update public.habitly_habit_groups g set owner_id = (r->>'owner_id')::uuid
      from jsonb_array_elements(wanted) r
      where g.id = (r->>'id')::uuid and g.owner_id is null
        and exists (select 1 from auth.users u where u.id = (r->>'owner_id')::uuid);
    end if;
    return next;
  end loop;
end
$$;

revoke all on all functions in schema habitly_backup from public, anon, authenticated, service_role;

-- 每天 20:15 UTC（台灣時間 04:15）。同名的排程會直接更新，不會重複。
select cron.schedule('habitly-daily-backup', '15 20 * * *', 'select habitly_backup.take()');

commit;
