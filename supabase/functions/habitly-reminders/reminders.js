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

function clockMinutes(text) {
  const match = /^(\d{1,2}):(\d{2})/.exec(text || "");
  return match ? Number(match[1]) * 60 + Number(match[2]) : -1;
}

// 不限時間的回傳 -1
function startMinutes(source) {
  return clockMinutes(source?.startTime || (source?.timeType === "all-day" ? "" : source?.time));
}

// 過了什麼時候還沒做才算「沒完成」：結束時間；沒有結束時間的，開始 1 小時後。不限時間的回傳 -1（一直都算）
function overdueMinutes(source) {
  const start = startMinutes(source);
  if (start < 0) return -1;
  const end = clockMinutes(source.endTime);
  return end > start ? end : start + 60;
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

const DAY_MINUTES = 24 * 60;

function clockText(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function nextDay(key) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

// 這個使用者接下來 LEAD_MINUTES 分鐘內要開始、還沒完成的習慣，快開始的在前面。任何時間都提醒；
// 剛過午夜就開始的習慣，前一天深夜就要提醒，而且要不要做看的是習慣那天。
// key 是習慣那天的日期，start 是那天的開始時間（HH:MM），index.ts 用這兩個記「提醒過了」
export function upcomingReminders(data, { key, minutes }) {
  const today = remindersOn(data, key, minutes);
  if (minutes < DAY_MINUTES - LEAD_MINUTES) return today;
  return [...today, ...remindersOn(data, nextDay(key), minutes - DAY_MINUTES)];
}

// 某一天的習慣裡快開始的。minutes 從那天 0 點算起，前一天深夜是負的
function remindersOn(data, key, minutes) {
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
    // 沒用過的範例習慣不提醒；自己改過時間的照送
    if (isUntouchedSample(habit) && start === clockMinutes(SAMPLE_HABITS.get(habit.id).time)) return [];
    const name = String(habit.name || "").slice(0, 60);
    const range = source.startTime && source.endTime ? `${source.startTime}–${source.endTime}` : "";
    const body = english
      ? `"${name}" starts in ${minutesLeft} min${range ? ` (${range})` : ""}`
      : `「${name}」再 ${minutesLeft} 分鐘開始${range ? `（${range}）` : ""}`;
    return [{
      key,
      habitId: String(habit.id),
      start: clockText(start),
      minutesLeft,
      // App 的 checkHabitReminders 用一樣的 tag：兩邊都送時，後到的只會蓋掉前一則，不會響兩次
      payload: { title: english ? "Habitly reminder" : "Habitly 習慣提醒", body, tag: `reminder-${habit.id}-${key}` }
    }];
  }).sort((a, b) => a.minutesLeft - b.minutesLeft);
}

// ── 每日提醒：到了時間，今天還有習慣沒做完才送。時間有兩種：使用者選的固定時間，或每天不一樣的不定時 ──
// habitly_push_sent 用這個代號記「今天送過了」；習慣的 id 都是 habit- 開頭，不會撞到
export const DAILY_ID = "@daily-reminder";
// 排程偶爾會漏掉一分鐘：過了選的時間，這幾分鐘內都還會補送，再晚就不送了
export const DAILY_GRACE_MINUTES = 10;
// 新帳號帶入的範例習慣（App 的 initialAppData），那邊改了這裡也要跟著改。
// 英文介面存進資料的也是中文名稱；i18n.js 只有喝水那個有英文，照著打也算沒改名
const SAMPLE_HABITS = new Map([
  ["habit-yoga", { names: ["晨間瑜伽"], time: "07:00" }],
  ["habit-reading", { names: ["閱讀 30 分鐘"], time: "12:30" }],
  ["habit-water", { names: ["喝水 2000 ml", "Drink 2000 ml of water"], time: "全天" }],
  ["habit-stretch", { names: ["晚間伸展"], time: "21:30" }]
]);

// 只接受 06:00–21:30、每 30 分鐘一格；沒開、關掉或看不懂的值都回傳 -1（不送）
export function dailyReminderMinutes(settings) {
  const value = settings?.dailyReminder;
  const match = typeof value === "string" ? /^(\d{2}):(00|30)$/.exec(value) : null;
  const minutes = match ? Number(match[1]) * 60 + Number(match[2]) : -1;
  return minutes >= 6 * 60 && minutes <= 21 * 60 + 30 ? minutes : -1;
}

// 不定時提醒：一天幾次就是哪幾段（當地時間，含頭尾），每段隨機挑一個時間。
// 段和段之間至少隔 2 小時；最後一段固定在晚上，晚上的習慣才提醒得到
const EVENING = [18 * 60, 21 * 60 + 30];
const RANDOM_WINDOWS = {
  1: [EVENING],
  2: [[12 * 60, 16 * 60], EVENING],
  3: [[10 * 60, 12 * 60], [14 * 60, 16 * 60], EVENING]
};
// 只為了排程漏跑一兩分鐘。時間早就過了（例如當天才開啟）的那一次直接跳過
export const RANDOM_GRACE_MINUTES = 3;
// 超過這麼多天沒打開 App，提醒就暫停；不定時的白天那幾次，3 天沒打開就先停
const INACTIVE_DAYS = 14;
const DAYTIME_INACTIVE_DAYS = 3;

// 只接受數字 1、2、3；沒開、關掉（0）或看不懂的值都回傳 0
export function randomReminderCount(settings) {
  const value = settings?.randomReminder;
  return value === 1 || value === 2 || value === 3 ? value : 0;
}

// 同樣的文字永遠得到同一個 0 到 1 之間的數字（FNV-1a，再打散一次）。不是機密，只求分布平均
function fraction(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return ((hash ^ (hash >>> 16)) >>> 0) / 2 ** 32;
}

// 這個帳號這一天的提醒時間（當地時間，從 0 點算起的分鐘）。用帳號、日期和時段算，不用存，同一天每次都一樣；
// 當天改次數時，晚上那次的時間也不會變
export function randomReminderTimes(userId, key, count) {
  return RANDOM_WINDOWS[count].map(([from, to]) => from + Math.floor(fraction(`${userId}|${key}|${from}`) * (to - from + 1)));
}

// 今天要在哪些時間看一次。兩種都有值（多台裝置同時改）時以不定時為準。
// until：晚上那次到了時間還沒有可以提醒的，就等到這個時間為止；activeDays：最近幾天要打開過 App 才送
function reminderSlots(settings, key, userId) {
  const count = randomReminderCount(settings);
  if (count) {
    return randomReminderTimes(userId, key, count).map((at, index) => {
      const evening = index + 1 === count;
      return {
        id: `@random-reminder-${index + 1}`, at, until: evening ? EVENING[1] : at, grace: RANDOM_GRACE_MINUTES,
        tag: `random-${key}`, random: true, activeDays: evening ? INACTIVE_DAYS : DAYTIME_INACTIVE_DAYS
      };
    });
  }
  const at = dailyReminderMinutes(settings);
  return at < 0 ? [] : [{ id: DAILY_ID, at, until: at, grace: DAILY_GRACE_MINUTES, tag: `daily-${key}`, random: false, activeDays: INACTIVE_DAYS }];
}

// 打過卡沒有：index.ts 只讀最近幾天的紀錄，所以由資料庫先算好放在 everCompleted
function everCompleted(habit) {
  if (typeof habit.everCompleted === "boolean") return habit.everCompleted;
  return (Array.isArray(habit.logs) ? habit.logs : []).some((log) => log?.date && (log.status || "completed") === "completed");
}

// 還沒用過的範例習慣：名稱沒改、沒打過卡、也沒拿去邀請朋友（groupId）。其他的都是自己的習慣，照一般的算
function isUntouchedSample(habit) {
  return !habit.groupId && Boolean(SAMPLE_HABITS.get(habit.id)?.names.includes(String(habit.name || "").trim())) && !everCompleted(habit);
}

// 今天已經記成「沒做到」：使用者處理過了，不用再提醒
function isMissedOn(habit, key) {
  return (Array.isArray(habit.logs) ? habit.logs : []).some((log) => log?.date === key && log.status === "missed");
}

// 今天該做還沒做的習慣，各從幾點開始算「沒完成」（不限時間的是 -1）。
// 固定時間的提醒從習慣開始就算（countFrom = startMinutes）；不定時的還在進行就不算（overdueMinutes）
function unfinishedFrom(data, key, countFrom) {
  const schedule = data?.schedule && typeof data.schedule === "object" ? data.schedule : {};
  return (Array.isArray(data?.habits) ? data.habits : []).flatMap((habit) => {
    if (!isDueOn(habit, key, schedule) || isCompletedOn(habit, key)) return [];
    if (isMissedOn(habit, key) || isUntouchedSample(habit)) return [];
    const entry = extraEntry(schedule, habit, key);
    return [countFrom(entry?.startTime ? entry : habit)];
  });
}

// 今天到某個時間為止，該做還沒做的習慣有幾個
export function unfinishedCount(data, key, atMinutes, countFrom = startMinutes) {
  return unfinishedFrom(data, key, countFrom).filter((from) => from <= atMinutes).length;
}

// 現在該不該送每日提醒（固定時間或不定時）；不用送就回傳 null。
// id 用來記「這一次送過了」；最近 activeDays 天沒打開過 App 的人不送，由 index.ts 檢查。
// 只寫數量，不寫習慣名稱（鎖定畫面旁人看得到）
export function dailyReminder(data, { key, minutes }, userId) {
  const slot = reminderSlots(data?.settings, key, userId).find(({ at, until, grace }) => minutes >= at && minutes < until + grace);
  if (!slot) return null;
  const from = unfinishedFrom(data, key, slot.random ? overdueMinutes : startMinutes);
  // 可以送的時間：挑中的時間；晚上那次還有之後每個習慣剛結束的那一刻，送過一次就不再送（index.ts 登記同一個 id）。
  // 只看剛到的，所以中途才開啟的人不會因為早就結束的習慣立刻收到
  const at = Math.max(...[slot.at, ...from.filter((time) => time > slot.at && time <= slot.until)]
    .filter((time) => minutes >= time && minutes < time + slot.grace));
  // 和提醒的時間比，不和現在比：晚幾分鐘補送時，剛開始的習慣也不會突然算進來
  const count = from.filter((time) => time <= at).length;
  if (!count) return null;
  const english = data.settings.language === "en";
  const habits = `${count} habit${count === 1 ? "" : "s"}`;
  // 不定時的不寫「今天還有」：時間還沒過的習慣不算在內。
  // 同一天用同一個 tag，新的蓋掉舊的；renotify 讓 sw.js 蓋掉時再響一次
  const payload = slot.random
    ? {
      title: english ? "Habitly reminder" : "Habitly 提醒",
      body: english ? `${habits} still to do` : `有 ${count} 個習慣還沒完成`,
      renotify: true
    }
    : {
      title: english ? "Habitly daily reminder" : "Habitly 每日提醒",
      body: english ? `${habits} left today` : `今天還有 ${count} 個習慣沒完成`
    };
  return { id: slot.id, activeDays: slot.activeDays, count, payload: { ...payload, tag: slot.tag, url: "./" } };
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
