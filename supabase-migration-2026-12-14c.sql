-- Habitly 2026-12-14c：打卡的照片和影片改存到雲端檔案空間
-- 在 Supabase SQL Editor 整份執行。可以重複執行。
-- 私人空間：每個人只能上傳、讀取、刪除自己資料夾裡的檔案，App 用一小時有效的網址顯示。
-- 照片會在 App 裡先壓縮成 JPEG；影片最大 30 MB。
begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('habitly-checkin-media', 'habitly-checkin-media', false, 31457280,
        array['image/jpeg', 'video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v', 'video/3gpp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Habitly users read own checkin media" on storage.objects;
create policy "Habitly users read own checkin media"
  on storage.objects for select to authenticated
  using (bucket_id = 'habitly-checkin-media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Habitly users upload own checkin media" on storage.objects;
create policy "Habitly users upload own checkin media"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'habitly-checkin-media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Habitly users delete own checkin media" on storage.objects;
create policy "Habitly users delete own checkin media"
  on storage.objects for delete to authenticated
  using (bucket_id = 'habitly-checkin-media' and (storage.foldername(name))[1] = auth.uid()::text);

commit;
