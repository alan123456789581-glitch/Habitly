// 伺服器判斷「哪些習慣快開始了」：規則和 App 裡的 isHabitDueOn、habitStartMinutes 一樣
// App 那邊改了習慣什麼時候要做的規則，這裡也要跟著改

export const LEAD_MINUTES = 10;

function frequencyType(habit) {
  if (["daily", "weekly", "custom"].includes(habit.frequencyType)) return habit.frequencyType;
  return habit.frequency === "每日" || habit.frequency === "每天" ? "daily" : "custom";
}

// 頻率改過的話，過去的日子照當時的規則算
function ruleOn(habit, key) {
  const past = (Array.isArray(habit.ruleHistory) ? habit.ruleHistory : [])
    .filter((rule) => rule && typeof rule.until === "string" && key <= rule.until)
    .sort((a, b) => a.until.localeCompare(b.until))[0];
  return past || habit;
}

function weekdayOf(key) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function extraEntry(schedule, habit, key) {
  const list = schedule?.[key];
  return Array.isArray(list) ? list.find((entry) => entry?.habitId === habit.id) || null : null;
}

export function isDueOn(habit, key, schedule) {
  if (!habit?.id || (Array.isArray(habit.skips) && habit.skips.includes(key))) return false;
  if (extraEntry(schedule, habit, key)) return true;
  if (key < (habit.createdAt || "0000-00-00")) return false;
  const rule = ruleOn(habit, key);
  const type = frequencyType(rule);
  if (type === "daily") return true;
  if (type === "weekly") return (Array.isArray(rule.weekdays) ? rule.weekdays : []).map(Number).includes(weekdayOf(key));
  return false;
}

function isCompletedOn(habit, key) {
  return (Array.isArray(habit.logs) ? habit.logs : []).some((log) => log?.date === key && (log.status || "completed") === "completed");
}

function startMinutes(source) {
  const match = /^(\d{1,2}):(\d{2})/.exec(source?.startTime || (source?.timeType === "all-day" ? "" : source?.time) || "");
  return match ? Number(match[1]) * 60 + Number(match[2]) : -1;
}

// 某個時區現在是幾月幾號、幾點幾分
export function localNow(timeZone, now = new Date()) {
  let parts;
  try {
    parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  } catch {
    parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  }
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { key: `${value.year}-${value.month}-${value.day}`, minutes: (Number(value.hour) % 24) * 60 + Number(value.minute) };
}

// 這個使用者接下來 LEAD_MINUTES 分鐘內要開始、還沒完成的習慣
export function upcomingReminders(data, { key, minutes }) {
  if (!data || data.settings?.notifications === false) return [];
  const schedule = data.schedule && typeof data.schedule === "object" ? data.schedule : {};
  const english = data.settings?.language === "en";
  return (Array.isArray(data.habits) ? data.habits : []).flatMap((habit) => {
    if (!isDueOn(habit, key, schedule) || isCompletedOn(habit, key)) return [];
    const entry = extraEntry(schedule, habit, key);
    const source = entry?.startTime ? entry : habit;
    const start = startMinutes(source);
    const minutesLeft = start - minutes;
    if (start < 0 || minutesLeft <= 0 || minutesLeft > LEAD_MINUTES) return [];
    const name = String(habit.name || "").slice(0, 60);
    const range = source.startTime && source.endTime ? `${source.startTime}–${source.endTime}` : "";
    const body = english
      ? `"${name}" starts in ${minutesLeft} min${range ? ` (${range})` : ""}`
      : `「${name}」再 ${minutesLeft} 分鐘開始${range ? `（${range}）` : ""}`;
    return [{
      habitId: String(habit.id),
      payload: { title: english ? "Habitly reminder" : "Habitly 習慣提醒", body, tag: `reminder-${habit.id}-${key}` }
    }];
  });
}
