// 伺服器判斷「哪些習慣快開始了」「今天還有幾個沒做」：規則和 App 裡的 isHabitDueOn、habitStartMinutes 一樣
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
      minutesLeft,
      payload: { title: english ? "Habitly reminder" : "Habitly 習慣提醒", body, tag: `reminder-${habit.id}-${key}` }
    }];
  });
}

// ── 每日提醒：到了使用者選的時間，今天還有習慣沒做完才送 ──
// habitly_push_sent 用這個代號記「今天送過了」；習慣的 id 都是 habit- 開頭，不會撞到
export const DAILY_ID = "@daily-reminder";
// 排程偶爾會漏掉一分鐘：過了選的時間，這幾分鐘內都還會補送，再晚就不送了
export const DAILY_GRACE_MINUTES = 10;
// 新帳號帶入的範例習慣（App 的 initialAppData），那邊改了這裡也要跟著改。
// 英文介面存進資料的也是中文名稱；i18n.js 只有喝水那個有英文，照著打也算沒改名
const SAMPLE_HABITS = new Map([
  ["habit-yoga", ["晨間瑜伽"]],
  ["habit-reading", ["閱讀 30 分鐘"]],
  ["habit-water", ["喝水 2000 ml", "Drink 2000 ml of water"]],
  ["habit-stretch", ["晚間伸展"]]
]);

// 只接受 06:00–21:30、每 30 分鐘一格；沒開、關掉或看不懂的值都回傳 -1（不送）
export function dailyReminderMinutes(settings) {
  const value = settings?.dailyReminder;
  const match = typeof value === "string" ? /^(\d{2}):(00|30)$/.exec(value) : null;
  const minutes = match ? Number(match[1]) * 60 + Number(match[2]) : -1;
  return minutes >= 6 * 60 && minutes <= 21 * 60 + 30 ? minutes : -1;
}

// 打過卡沒有：index.ts 只讀最近幾天的紀錄，所以由資料庫先算好放在 everCompleted
function everCompleted(habit) {
  if (typeof habit.everCompleted === "boolean") return habit.everCompleted;
  return (Array.isArray(habit.logs) ? habit.logs : []).some((log) => log?.date && (log.status || "completed") === "completed");
}

// 還沒用過的範例習慣：名稱沒改、沒打過卡、也沒拿去邀請朋友（groupId）。其他的都是自己的習慣，照一般的算
function isUntouchedSample(habit) {
  return !habit.groupId && Boolean(SAMPLE_HABITS.get(habit.id)?.includes(String(habit.name || "").trim())) && !everCompleted(habit);
}

// 今天已經記成「沒做到」：使用者處理過了，不用再提醒
function isMissedOn(habit, key) {
  return (Array.isArray(habit.logs) ? habit.logs : []).some((log) => log?.date === key && log.status === "missed");
}

// 今天到某個時間為止，該做還沒做的習慣有幾個
export function unfinishedCount(data, key, atMinutes) {
  const schedule = data?.schedule && typeof data.schedule === "object" ? data.schedule : {};
  return (Array.isArray(data?.habits) ? data.habits : []).filter((habit) => {
    if (!isDueOn(habit, key, schedule) || isCompletedOn(habit, key)) return false;
    if (isMissedOn(habit, key) || isUntouchedSample(habit)) return false;
    const entry = extraEntry(schedule, habit, key);
    return startMinutes(entry?.startTime ? entry : habit) <= atMinutes;
  }).length;
}

// 現在該不該送每日提醒；不用送就回傳 null。只寫數量，不寫習慣名稱（鎖定畫面旁人看得到）
export function dailyReminder(data, { key, minutes }) {
  const at = dailyReminderMinutes(data?.settings);
  if (at < 0 || minutes < at || minutes >= at + DAILY_GRACE_MINUTES) return null;
  // 開始時間和選的時間比，不和現在比：晚幾分鐘補送時，剛開始的習慣也不會突然算進來
  const count = unfinishedCount(data, key, at);
  if (!count) return null;
  const english = data.settings.language === "en";
  const body = english
    ? `${count} habit${count === 1 ? "" : "s"} left today`
    : `今天還有 ${count} 個習慣沒完成`;
  return { count, payload: { title: english ? "Habitly daily reminder" : "Habitly 每日提醒", body, tag: `daily-${key}`, url: "./" } };
}

// 使用者在設定按「傳送測試通知」。tag 每次不同，不然第二次會悄悄蓋掉第一次、不會響
export function testPayload(language, id) {
  const english = language === "en";
  return {
    title: english ? "Habitly test" : "Habitly 測試通知",
    body: english ? "If you can see this, this device gets notifications." : "看到這則，代表這台裝置收得到通知。",
    tag: `test-${id}`,
    url: "./"
  };
}

// 只送到已知的推播服務，主機整個比對。登記裝置的 save_habitly_push_subscription 也有同一份（那邊有寫各是哪個瀏覽器），改的話兩邊一起改
const PUSH_ENDPOINT = /^https:\/\/(fcm\.googleapis\.com|jmt17\.google\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)\/\S+$/;
export function isPushEndpoint(endpoint) {
  return PUSH_ENDPOINT.test(String(endpoint));
}
