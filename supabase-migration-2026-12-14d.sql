-- Habitly 2026-12-14d：多裝置同步不再互相覆蓋
-- 在 Supabase SQL Editor 整份執行。可以重複執行。
-- 帳號資料每存一次版本號 +1。App 存檔時帶上「這台裝置讀到的版本號」：
-- 如果別台裝置已經先存過，這次不寫入，而是把雲端最新的資料傳回 App，
-- 由 App 把兩邊的變更合併後再存一次。舊版 App 直接覆寫時版本號也會 +1，新版 App 才看得出來。
begin;

alter table public.habitly_profiles add column if not exists revision bigint not null default 0;

create or replace function public.habitly_bump_profile_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.revision := old.revision + 1;
  else
    new.revision := 1;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace trigger habitly_profiles_revision
  before insert or update on public.habitly_profiles
  for each row execute function public.habitly_bump_profile_revision();

-- 沒登入會直接被擋下；用的是呼叫者自己的權限，只碰得到自己的資料
-- 回傳 { ok: true, revision } 表示存好了；
-- { ok: false, revision, data } 表示別台裝置先存過，data 是雲端目前的資料
create or replace function public.save_habitly_profile(new_data jsonb, base_revision bigint)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  saved_revision bigint;
  latest_data jsonb;
  latest_revision bigint;
begin
  if me is null then
    raise exception '請先登入' using errcode = '42501';
  end if;
  if jsonb_typeof(new_data) is distinct from 'object' then
    raise exception '資料格式不正確' using errcode = '22023';
  end if;

  update public.habitly_profiles
     set data = new_data
   where user_id = me and revision = base_revision
  returning revision into saved_revision;
  if saved_revision is not null then
    return jsonb_build_object('ok', true, 'revision', saved_revision);
  end if;

  select p.data, p.revision into latest_data, latest_revision
    from public.habitly_profiles p
   where p.user_id = me;
  if latest_revision is null then
    -- 還沒有資料（剛註冊）：直接建立
    insert into public.habitly_profiles (user_id, data)
    values (me, new_data)
    on conflict (user_id) do nothing
    returning revision into saved_revision;
    if saved_revision is not null then
      return jsonb_build_object('ok', true, 'revision', saved_revision);
    end if;
    select p.data, p.revision into latest_data, latest_revision
      from public.habitly_profiles p
     where p.user_id = me;
  end if;

  return jsonb_build_object('ok', false, 'revision', latest_revision, 'data', latest_data);
end;
$$;

notify pgrst, 'reload schema';

commit;
