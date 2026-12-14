-- Habitly 2026-12-14f：舊帳號的系統 Email 搬到自己的網域
-- 在 Supabase SQL Editor 整份執行。可以重複執行（已經搬過的帳號不會再動）。
--
-- 舊的雲端帳號用「使用者 ID@habitly.app」當登入 Email。habitly.app 不是我們的網域：
-- 萬一有人買下它並開始收信，就能用「忘記密碼」重設這些帳號的密碼。
-- 這裡把它們改成「使用者 ID@users.habitlyclub.com」：我們自己網域底下、不收信的地址。
-- 使用者照樣輸入使用者 ID 登入，密碼不變；App 在改名前後都能登入（找不到新地址時會用舊地址再試一次）。
--
-- 注意：users.habitlyclub.com 不要設定 MX 紀錄或收信轉寄，讓這些地址一直收不到信。

begin;

-- 1. 新地址如果已經被別的帳號用掉，整份取消，什麼都不改
do $$
begin
  if exists (
    select 1
      from auth.users legacy
      join auth.users other
        on lower(other.email) = lower(split_part(legacy.email, '@', 1)) || '@users.habitlyclub.com'
     where lower(legacy.email) like '%@habitly.app'
  ) then
    raise exception '有新的系統 Email 已經被其他帳號使用，請先處理再執行';
  end if;
end;
$$;

-- 2. Email 登入方式裡記的地址（auth.identities.email 欄位會跟著自動更新）
update auth.identities i
   set identity_data = jsonb_set(i.identity_data, '{email}', to_jsonb(lower(split_part(i.identity_data->>'email', '@', 1)) || '@users.habitlyclub.com')),
       updated_at = now()
 where i.provider = 'email'
   and lower(i.identity_data->>'email') like '%@habitly.app';

-- 3. 帳號資料裡記的地址
update auth.users
   set raw_user_meta_data = jsonb_set(raw_user_meta_data, '{email}', to_jsonb(lower(split_part(email, '@', 1)) || '@users.habitlyclub.com'))
 where lower(email) like '%@habitly.app'
   and lower(raw_user_meta_data->>'email') like '%@habitly.app';

-- 4. 登入用的 Email
update auth.users
   set email = lower(split_part(email, '@', 1)) || '@users.habitlyclub.com',
       updated_at = now()
 where lower(email) like '%@habitly.app';

commit;
