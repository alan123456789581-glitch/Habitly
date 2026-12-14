-- Habitly 2026-12-14b：共同習慣保留習慣圖示
-- 在 Supabase SQL Editor 整份執行。可以重複執行。
-- 需要先執行過 supabase-migration-2026-12-14.sql。
begin;

-- 圖示只接受 App 裡能選的那幾個（要和 app.js 的 HABIT_SYMBOLS 一致），其他一律用 ✦
create or replace function public.habitly_clean_symbol(symbol_input text)
returns text
language sql
immutable
as $$
  select case when symbol_input in ('✦', '🏃', '🚶', '🚴', '🏊', '🧘', '💪', '📖', '✍️', '🧠', '💧', '🥗', '🍎', '😴', '🌙', '☀️', '🧹', '💊', '🎸', '🎨', '💻', '💰', '🌱', '🙏') then symbol_input else '✦' end
$$;

-- 只保留需要的欄位，避免存進奇怪或過大的資料（這次多保留圖示）
create or replace function public.habitly_clean_habit(habit_input jsonb)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object(
    'name', left(btrim(coalesce(habit_input->>'name', '')), 60),
    'icon', case when habit_input->>'icon' in ('purple', 'mint', 'blue', 'orange') then habit_input->>'icon' else 'purple' end,
    'symbol', public.habitly_clean_symbol(habit_input->>'symbol'),
    'frequency', left(coalesce(habit_input->>'frequency', ''), 40),
    'frequencyType', case when habit_input->>'frequencyType' in ('daily', 'weekly', 'custom') then habit_input->>'frequencyType' else 'custom' end,
    'weekdays', coalesce((
      select jsonb_agg(d::int order by d::int)
      from jsonb_array_elements_text(case when jsonb_typeof(habit_input->'weekdays') = 'array' then habit_input->'weekdays' else '[]'::jsonb end) as d
      where d ~ '^[0-6]$'
    ), '[]'::jsonb),
    'customFrequency', left(coalesce(habit_input->>'customFrequency', ''), 40),
    'timeType', case when habit_input->>'timeType' = 'range' then 'range' else 'all-day' end,
    'startTime', case when habit_input->>'startTime' ~ '^[0-9]{2}:[0-9]{2}$' then habit_input->>'startTime' end,
    'endTime', case when habit_input->>'endTime' ~ '^[0-9]{2}:[0-9]{2}$' then habit_input->>'endTime' end,
    'time', left(coalesce(habit_input->>'time', ''), 40)
  )
$$;

-- 之前建立的共同習慣：補上建立者自己那份習慣的圖示
update public.habitly_habit_groups g
set habit = g.habit || jsonb_build_object('symbol', public.habitly_clean_symbol(h.value->>'symbol'))
from public.habitly_profiles p
cross join lateral jsonb_array_elements(
  case when jsonb_typeof(p.data->'habits') = 'array' then p.data->'habits' else '[]'::jsonb end
) as h(value)
where p.user_id = g.owner_id
  and h.value->>'groupId' = g.id::text
  and not (g.habit ? 'symbol');

commit;
