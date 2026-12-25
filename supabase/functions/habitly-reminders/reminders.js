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

// 過了什麼時候還沒做才算「沒完成」：結束時間；沒有結束時間的，開始 1 小時後。不限時間的回傳 -1（一直都算）。
// 從習慣那天 0 點算起，過了午夜才結束的會超過 1440
function overdueMinutes(source) {
  const start = startMinutes(source);
  if (start < 0) return -1;
  const end = clockMinutes(source.endTime);
  if (end < 0 || end === start) return start + 60;
  return end > start ? end : end + DAY_MINUTES;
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

function addDays(key, days) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

// 這個使用者接下來 LEAD_MINUTES 分鐘內要開始、還沒完成的習慣，快開始的在前面。任何時間都提醒；
// 剛過午夜就開始的習慣，前一天深夜就要提醒，而且要不要做看的是習慣那天。
// key 是習慣那天的日期，start 是那天的開始時間（HH:MM），index.ts 用這兩個記「提醒過了」
export function upcomingReminders(data, { key, minutes }) {
  const today = remindersOn(data, key, minutes);
  if (minutes < DAY_MINUTES - LEAD_MINUTES) return today;
  return [...today, ...remindersOn(data, addDays(key, 1), minutes - DAY_MINUTES)];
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
// 排程偶爾會漏跑，或上一次送到時間上限還沒送完：過了該送的時間，這幾分鐘內都還會補送。
// 再晚就不送，中途才開啟的人才不會因為早就結束的習慣立刻收到
export const GRACE_MINUTES = 10;
// 超過這麼多天沒打開 App，每日提醒（固定時間和不定時）就暫停，由 index.ts 檢查
export const INACTIVE_DAYS = 14;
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

// 不定時提醒：還沒完成的習慣，時間過了提醒一次；下午和晚上（當地時間，含頭尾）再各挑一個時間看一次
const RANDOM_WINDOWS = [[12 * 60, 16 * 60], [18 * 60, 21 * 60 + 30]];
// 每個習慣每天最多提醒幾次；同一個習慣的兩次至少隔這麼久，太接近就把第二次延後
const MAX_PER_HABIT = 2;
const HABIT_GAP_MINUTES = 30;

// 以前是每天最多幾次，舊版 App 還會寫 1、2、3，現在都當作「開」；關掉（0）或看不懂的值都是關
export function randomReminderOn(settings) {
  return [1, 2, 3].includes(settings?.randomReminder);
}

// 同樣的文字永遠得到同一個 0 到 1 之間的數字（FNV-1a，再打散一次）。不是機密，只求分布平均
function fraction(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return ((hash ^ (hash >>> 16)) >>> 0) / 2 ** 32;
}

// 這個帳號這一天的提醒時間（當地時間，從 0 點算起的分鐘）。用帳號、日期和時段算，不用存，同一天每次都一樣
export function randomReminderTimes(userId, key) {
  return RANDOM_WINDOWS.map(([from, to]) => from + Math.floor(fraction(`${userId}|${key}|${from}`) * (to - from + 1)));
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

// 某一天該做還沒做的習慣，各從幾點開始算「沒完成」（不限時間的是 -1）。
// 固定時間的提醒從習慣開始就算（countFrom = startMinutes）；不定時的還在進行就不算（overdueMinutes）
function unfinishedOn(data, key, countFrom) {
  const schedule = data?.schedule && typeof data.schedule === "object" ? data.schedule : {};
  return (Array.isArray(data?.habits) ? data.habits : []).flatMap((habit) => {
    if (!isDueOn(habit, key, schedule) || isCompletedOn(habit, key)) return [];
    if (isMissedOn(habit, key) || isUntouchedSample(habit)) return [];
    const entry = extraEntry(schedule, habit, key);
    return [{ habitId: String(habit.id), from: countFrom(entry?.startTime ? entry : habit) }];
  });
}

// 今天到某個時間為止，該做還沒做的習慣有幾個
export function unfinishedCount(data, key, atMinutes, countFrom = startMinutes) {
  return unfinishedOn(data, key, countFrom).filter(({ from }) => from <= atMinutes).length;
}

// 剛到、還在補送時間內
function justReached(at, minutes) {
  return minutes >= at && minutes < at + GRACE_MINUTES;
}

// 固定時間的每日提醒現在該不該送；不用送就回傳 null。選了不定時的人不送這個。
// 只寫數量，不寫習慣名稱（鎖定畫面旁人看得到）
export function dailyReminder(data, { key, minutes }) {
  const at = dailyReminderMinutes(data?.settings);
  if (at < 0 || randomReminderOn(data.settings) || !justReached(at, minutes)) return null;
  // 和選的時間比，不和現在比：晚幾分鐘補送時，剛開始的習慣也不會突然算進來
  const count = unfinishedCount(data, key, at);
  if (!count) return null;
  const english = data.settings.language === "en";
  return {
    id: DAILY_ID,
    key,
    count,
    payload: {
      title: english ? "Habitly daily reminder" : "Habitly 每日提醒",
      body: english ? `${count} habit${count === 1 ? "" : "s"} left today` : `今天還有 ${count} 個習慣沒完成`,
      tag: `daily-${key}`,
      url: "./"
    }
  };
}

// 不定時提醒要看的兩天：今天，和昨天（過了午夜才結束的習慣，看的是昨天有沒有完成）。
// minutes 都從那天 0 點算起，昨天的會超過 1440
function randomDays({ key, minutes }, userId) {
  return [[key, minutes], [addDays(key, -1), minutes + DAY_MINUTES]].map(([day, now]) => ({
    key: day,
    minutes: now,
    slots: randomReminderTimes(userId, day).map((at, index) => ({ at, id: `@random-${RANDOM_WINDOWS[index][0] / 60}` }))
  }));
}

// 一個還沒完成的習慣，那天要在哪些時間提醒：剛過時間的那一刻，和之後的每個時段。不限時間的只有時段
function remindTimes(from, slots) {
  return [...(from < 0 ? [] : [{ at: from }]), ...slots.filter(({ at }) => at >= from)];
}

// 現在有沒有可能要送。先用這個過濾，有可能的才去讀送出紀錄，不用每分鐘都讀每個人的。
// 前一次最多晚 GRACE_MINUTES，再隔 HABIT_GAP_MINUTES，這次又可能晚 GRACE_MINUTES
export function mayRemindUnfinished(data, local, userId) {
  if (!randomReminderOn(data?.settings)) return false;
  return randomDays(local, userId).some(({ key, minutes, slots }) => unfinishedOn(data, key, overdueMinutes)
    .some(({ from }) => remindTimes(from, slots).some(({ at }) => minutes >= at && minutes < at + HABIT_GAP_MINUTES + 2 * GRACE_MINUTES)));
}

// 不定時提醒現在要送什麼；不用送就回傳 null。同時要提醒的習慣合併成一則，數量就是這一則提醒了幾個。
// sent 是這個人今天、昨天的送出紀錄 { id, key, minutesAgo }；records 是送之前要登記的 { id, key }：
//   • @unfinished-1-習慣 id、@unfinished-2-習慣 id：那個習慣那天的第幾次，登記不進第 3 次
//   • @random-12、@random-18：那個時段看過了，之後才新增或取消打卡的習慣不會馬上收到
export function unfinishedReminder(data, local, userId, sent) {
  if (!randomReminderOn(data?.settings)) return null;
  const records = new Map();
  let count = 0;
  for (const { key, minutes, slots } of randomDays(local, userId)) {
    const onDay = sent.filter((row) => row.key === key).map((row) => ({ id: row.id, at: minutes - row.minutesAgo }));
    const used = new Set(onDay.map((row) => row.id));
    const add = (id) => records.set(`${id} ${key}`, { id, key });
    for (const { habitId, from } of unfinishedOn(data, key, overdueMinutes)) {
      const ids = Array.from({ length: MAX_PER_HABIT }, (_, index) => `@unfinished-${index + 1}-${habitId}`);
      // 第 7 版以前只記「第幾則」（@random-reminder-1 到 -3），那時已經過了時間的習慣都算在內。換版當天才用得到
      const past = onDay.filter((row) => ids.includes(row.id) || (row.id.startsWith("@random-reminder-") && row.at >= from)).map((row) => row.at);
      if (past.length >= MAX_PER_HABIT) continue;
      const last = Math.max(-Infinity, ...past);
      // 上一次是剛過時間的那次。補送得晚、時段已經過了時，時段的那次仍然要有，延後送
      const lastWasOverdue = from >= 0 && last >= from && last < from + GRACE_MINUTES;
      const due = remindTimes(from, slots).filter(({ at, id }) => {
        if (last >= at && !(lastWasOverdue && at > from)) return false;
        const delayed = last + HABIT_GAP_MINUTES > at;
        return justReached(delayed ? last + HABIT_GAP_MINUTES : at, minutes) && (delayed || !used.has(id));
      });
      const next = ids.find((id) => !used.has(id));
      if (!due.length || records.has(`${next} ${key}`)) continue;
      add(next);
      due.forEach(({ id }) => id && !used.has(id) && add(id));
      count += 1;
    }
  }
  if (!count) return null;
  const english = data.settings.language === "en";
  return {
    records: [...records.values()],
    count,
    payload: {
      title: english ? "Habitly reminder" : "Habitly 提醒",
      // 不寫「今天還有」：時間還沒過、已經提醒過兩次的習慣不算在內
      body: english ? `${count} habit${count === 1 ? "" : "s"} still to do` : `有 ${count} 個習慣還沒完成`,
      // 每一則的 tag 都不同（加上送出的時間）：iPhone 上同一個 tag 的第二則可能只換掉內容、不會響。
      // 同一則重複送到時 tag 一樣，只會蓋掉，不會響兩次
      tag: `random-${local.key}-${clockText(local.minutes).replace(":", "")}`,
      url: "./"
    }
  };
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
