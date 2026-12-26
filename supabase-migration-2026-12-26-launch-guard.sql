-- Habitly 2026-12-26：照片影片的空間保護（2026-12-26 已套用）
-- 改了什麼：免費方案整個網站只有 1 GB，一直超過的話 Supabase 會限制整個網站
--    （可能變成只能讀，或連不上）。原本沒有任何總量限制，一個人就能把空間用完。現在上傳前先檢查：
--      • 每個人的照片、影片、大頭貼合計最多 300 MB、3000 個檔案
--      • 全站用到 800 MB：先不收影片，照片照常
--      • 全站用到 950 MB：照片影片都先不收。打卡、貼文文字、登入都不受影響
--    只檢查新的上傳，已經存著的檔案都不動、照常看得到。
--
-- 數字要改：改 habitly_check_upload 裡的四個數字，整份重新執行。升級付費方案後要記得調高。
-- 可以重複執行。不會刪除或修改任何一筆資料。舊版網頁不用改就能用。
-- 怎麼退回：執行最下面註解裡的那一段。
begin;

-- 等別人的鎖最多 5 秒，等不到就整份取消，不會卡住網站
set local lock_timeout = '5s';

-- 不能上傳時丟出中文說明：錯誤碼要用 42501，Storage 才會把這句話原樣傳回給 App。
-- 只看自己資料夾的用量和全站總量，不收別人的 id，所以查不到別人的用量。
-- 同時上傳好幾個檔案時可能超過一點點，因為每個都是在別的還沒存好時檢查的
create or replace function public.habitly_check_upload(target_bucket text, target_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me text := (select auth.uid())::text;
  buckets constant text[] := array['habitly-post-images', 'habitly-checkin-media'];
  max_mine constant bigint := 300 * 1024 * 1024;
  max_files constant integer := 3000;
  stop_videos constant bigint := 800 * 1024 * 1024;
  stop_all constant bigint := 950 * 1024 * 1024;
  my_bytes bigint;
  my_files bigint;
  all_bytes bigint;
begin
  if me is null then
    return false;
  end if;
  if target_bucket is null or target_bucket <> all (buckets) then
    return true;
  end if;

  -- 「/」的下一個字元是「0」，所以這個範圍剛好是自己的資料夾，用得到現成的索引
  select count(*), coalesce(sum((o.metadata->>'size')::bigint), 0) into my_files, my_bytes
  from storage.objects o
  where o.bucket_id = any (buckets)
    and o.name collate "C" >= me || '/' and o.name collate "C" < me || '0';
  if my_bytes >= max_mine or my_files >= max_files then
    raise exception '你的照片和影片空間已經用完了，請先刪掉一些舊的再上傳。' using errcode = '42501';
  end if;

  select coalesce(sum((o.metadata->>'size')::bigint), 0) into all_bytes from storage.objects o;
  if all_bytes >= stop_all then
    raise exception '網站的照片空間快滿了，暫時不能上傳。文字紀錄和打卡照常可以用。' using errcode = '42501';
  end if;
  if all_bytes >= stop_videos and target_bucket = 'habitly-checkin-media' and target_name !~* '\.jpe?g$' then
    raise exception '網站的空間快滿了，暫時不能上傳影片，照片還可以。' using errcode = '42501';
  end if;
  return true;
end;
$$;

revoke execute on function public.habitly_check_upload(text, text) from public, anon;
grant execute on function public.habitly_check_upload(text, text) to authenticated;

-- as restrictive：原本「只能傳到自己資料夾」等規則都還在，這條是另外再加的條件
drop policy if exists "Habitly uploads stay within space" on storage.objects;
create policy "Habitly uploads stay within space"
  on storage.objects as restrictive for insert to authenticated
  with check (
    bucket_id not in ('habitly-post-images', 'habitly-checkin-media')
    or public.habitly_check_upload(bucket_id, name)
  );

commit;

-- 退回：
-- begin;
-- drop policy if exists "Habitly uploads stay within space" on storage.objects;
-- drop function if exists public.habitly_check_upload(text, text);
-- commit;
