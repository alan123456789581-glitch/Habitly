-- 習慣圖示多 7 個：🤸 伸展、📚 念書、📋 計畫、🍳 煮飯、🎧 聆聽、📷 拍照、💬 聯絡
--
-- 只更新 habitly_clean_symbol 的清單：原本的 24 個都保留，不動任何資料。可以重複執行。
-- 分享到貼文和共同習慣的圖示都會經過這個函式，不在清單裡的會存成 ✦。
-- 所以要先執行這份，再讓前端上線；順序反了，那段時間分享出去的新圖示會變成 ✦，之後不會自己變回來。
--
-- 清單要和前端的 HABIT_SYMBOLS 逐字相同：☀️ 和 ✍️ 後面帶著看不見的變體符號（U+FE0F），其他的都沒有。
-- 之後如果重新執行 supabase-migration-2026-12-14b.sql，清單會變回 24 個，要再執行一次這份。
--
-- 退回：把下面清單最後一行的 7 個（和前一行最後的逗號）刪掉，再執行一次。
-- 已經存進貼文和共同習慣的新圖示會留著，舊版前端遇到不認得的會顯示 ✦，不會出錯。

begin;

create or replace function public.habitly_clean_symbol(symbol_input text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when symbol_input in (
    '✦', '🏃', '🚶', '🚴', '🏊', '🧘', '💪', '📖', '✍️', '🧠', '💧', '🥗', '🍎', '😴', '🌙', '☀️', '🧹', '💊', '🎸', '🎨', '💻', '💰', '🌱', '🙏',
    '🤸', '📚', '📋', '🍳', '🎧', '📷', '💬'
  ) then symbol_input else '✦' end
$$;

-- 權限和現在一樣（supabase-migration-2026-12-19.sql）
revoke execute on function public.habitly_clean_symbol(text) from public, anon;
grant execute on function public.habitly_clean_symbol(text) to authenticated;

commit;
