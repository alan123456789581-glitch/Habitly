const pad = (value) => String(value).padStart(2, "0");
const initialDate = new Date();
const initialDateKey = (offset) => {
  const date = new Date(initialDate);
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
const initialAppData = {
  schemaVersion: 3,
  user: {
    id: "usr_alan123",
    name: "林小安",
    handle: "anlin",
    bio: "每天進步一點點，讓好習慣成為生活的一部分。",
    color: "avatar-indigo",
    bestStreak: 0,
    currentStreak: 0
  },
  habits: [
    { id: "habit-yoga", name: "晨間瑜伽", time: "07:00", frequency: "每日", icon: "mint", done: false },
    { id: "habit-reading", name: "閱讀 30 分鐘", time: "12:30", frequency: "每日", icon: "blue", done: false },
    { id: "habit-water", name: "喝水 2000 ml", time: "全天", frequency: "8 杯", icon: "orange", done: false },
    { id: "habit-stretch", name: "晚間伸展", time: "21:30", frequency: "每日", icon: "purple", done: false }
  ],
  schedule: {},
  community: {
    posts: [],
    challenges: []
  },
  friends: [],
  settings: { notifications: true, sounds: true, theme: "light", weekStart: "星期一", language: "zh", private: false }
};
// 照片和影片會存進 localStorage，容量滿了 setItem 會丟錯誤；統一在這裡攔下並提醒一次
let storageWarningShown = false;
function safeSetItem(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (error) {
    console.error("無法寫入瀏覽器儲存空間：", error);
    if (!storageWarningShown) {
      storageWarningShown = true;
      window.alert("瀏覽器儲存空間已滿，最新的變更可能沒有存到這台裝置。請刪除一些照片或影片後再試。");
    }
    return false;
  }
}
const supabaseConfig = window.HABITLY_SUPABASE_CONFIG || {};
const supabaseEnabled = Boolean(window.supabase && supabaseConfig.url && supabaseConfig.anonKey);
const supabaseClient = supabaseEnabled ? window.supabase.createClient(supabaseConfig.url, supabaseConfig.anonKey) : null;
function readObject(key, fallback) {
  const clone = () => JSON.parse(JSON.stringify(fallback));
  const stored = localStorage.getItem(key);
  if (!stored) {
    safeSetItem(key, JSON.stringify(fallback));
    return clone();
  }
  try {
    return { ...fallback, ...JSON.parse(stored) };
  } catch {
    safeSetItem(key, JSON.stringify(fallback));
    return clone();
  }
}
const appData = readObject("habitly-app-data", initialAppData);
if (appData.schemaVersion !== initialAppData.schemaVersion) {
  const resetData = JSON.parse(JSON.stringify(initialAppData));
  Object.keys(appData).forEach((key) => delete appData[key]);
  Object.assign(appData, resetData);
  localStorage.removeItem("habitly-profile");
  localStorage.removeItem("habitly-schedule");
  localStorage.removeItem("habitly-schedule-times");
  localStorage.removeItem("habitly-settings");
}
appData.user = readObject("habitly-profile", { ...initialAppData.user, ...appData.user });
appData.settings = readObject("habitly-settings", initialAppData.settings);
if (!localStorage.getItem("habitly-schedule")) safeSetItem("habitly-schedule", "{}");
if (!localStorage.getItem("habitly-schedule-times")) safeSetItem("habitly-schedule-times", "{}");
safeSetItem("habitly-app-data", JSON.stringify(appData));

const authScreen = document.getElementById("auth-screen");
let authAccounts = {};
try {
  authAccounts = JSON.parse(localStorage.getItem("habitly-accounts") || "{}") || {};
} catch {
  localStorage.removeItem("habitly-accounts");
}
let sessionHandle = supabaseEnabled ? null : localStorage.getItem("habitly-session");
if (!supabaseEnabled && sessionHandle && authAccounts[sessionHandle]?.data) {
  if (appData.user?.handle === sessionHandle) {
    authAccounts[sessionHandle].data = JSON.parse(JSON.stringify(appData));
    safeSetItem("habitly-accounts", JSON.stringify(authAccounts));
  }
  Object.keys(appData).forEach((key) => delete appData[key]);
  Object.assign(appData, JSON.parse(JSON.stringify(authAccounts[sessionHandle].data)));
  if (appData.schemaVersion !== initialAppData.schemaVersion) {
    appData.schemaVersion = initialAppData.schemaVersion;
    appData.schedule = {};
    authAccounts[sessionHandle].data = appData;
    safeSetItem("habitly-accounts", JSON.stringify(authAccounts));
  }
  safeSetItem("habitly-profile", JSON.stringify(appData.user));
  safeSetItem("habitly-schedule", JSON.stringify(Object.fromEntries(Object.entries(appData.schedule).map(([key, items]) => [key, (Array.isArray(items) ? items : [items]).map((item) => item.title)]))));
  safeSetItem("habitly-schedule-times", JSON.stringify(Object.fromEntries(Object.entries(appData.schedule).map(([key, items]) => [key, (Array.isArray(items) ? items : [items]).map((item) => item.time)]))));
  safeSetItem("habitly-app-data", JSON.stringify(appData));
}
document.body.classList.toggle("authenticated", Boolean(sessionHandle && authAccounts[sessionHandle]));
function setAuthError(id, message) {
  document.getElementById(id).textContent = message;
}
document.getElementById("toggle-auth").addEventListener("click", () => {
  const login = document.getElementById("login-form");
  const register = document.getElementById("register-form");
  const registering = register.classList.contains("hidden");
  register.classList.toggle("hidden");
  login.classList.toggle("hidden", registering);
  document.getElementById("auth-title").textContent = registering ? "建立 Habitly 帳號" : "登入 Habitly";
  document.getElementById("auth-subtitle").textContent = registering ? "建立帳號後開始養成你的第一個習慣。" : "登入後繼續管理你的習慣與日程。";
  document.getElementById("toggle-auth").textContent = registering ? "已經有帳號？登入" : "還沒有帳號？註冊";
});
document.getElementById("register-handle").addEventListener("input", (event) => {
  event.target.value = event.target.value.replace(/^@+/, "").toLowerCase().replace(/[^a-z0-9._-]/g, "");
});
document.getElementById("register-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const handle = document.getElementById("register-handle").value.trim();
  const password = document.getElementById("register-password").value;
  if (supabaseEnabled) {
    registerWithSupabase(handle, password, document.getElementById("register-name").value.trim());
    return;
  }
  if (authAccounts[handle]) {
    setAuthError("register-error", "這個使用者 ID 已經被使用。");
    return;
  }
  authAccounts[handle] = {
    handle,
    password,
    handleChanges: [],
    data: { ...JSON.parse(JSON.stringify(initialAppData)), user: { ...initialAppData.user, name: document.getElementById("register-name").value.trim(), handle } }
  };
  safeSetItem("habitly-accounts", JSON.stringify(authAccounts));
  safeSetItem("habitly-session", handle);
  window.location.reload();
});
document.getElementById("login-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const handle = document.getElementById("login-handle").value.replace(/^@+/, "").trim().toLowerCase();
  if (supabaseEnabled) {
    signInWithSupabase(handle, document.getElementById("login-password").value);
    return;
  }
  const account = authAccounts[handle];
  if (!account || account.password !== document.getElementById("login-password").value) {
    setAuthError("login-error", "使用者 ID 或密碼錯誤。");
    return;
  }
  safeSetItem("habitly-session", handle);
  window.location.reload();
});

function persistCurrentData() {
  safeSetItem("habitly-profile", JSON.stringify(appData.user));
  safeSetItem("habitly-settings", JSON.stringify(appData.settings));
  safeSetItem("habitly-schedule", JSON.stringify(Object.fromEntries(Object.entries(appData.schedule).map(([key, items]) => [key, (Array.isArray(items) ? items : [items]).map((item) => item.title)]))));
  safeSetItem("habitly-schedule-times", JSON.stringify(Object.fromEntries(Object.entries(appData.schedule).map(([key, items]) => [key, (Array.isArray(items) ? items : [items]).map((item) => item.time)]))));
  safeSetItem("habitly-app-data", JSON.stringify(appData));
  if (sessionHandle && authAccounts[sessionHandle]) {
    authAccounts[sessionHandle].data = JSON.parse(JSON.stringify(appData));
    safeSetItem("habitly-accounts", JSON.stringify(authAccounts));
  }
  saveRemoteData();
}

function remoteEmail(handle) {
  return `${handle.replace(/[^a-z0-9._-]/g, "")}@habitly.app`;
}

async function saveRemoteData() {
  if (!supabaseEnabled || !supabaseUser) return;
  const { error } = await supabaseClient.from("habitly_profiles").upsert({
    user_id: supabaseUser.id,
    data: JSON.parse(JSON.stringify(appData)),
    updated_at: new Date().toISOString()
  });
  if (error) console.error("無法同步 Habitly 資料：", error.message);
}

async function loadRemoteData(user) {
  const { data, error } = await supabaseClient.from("habitly_profiles").select("data").eq("user_id", user.id).maybeSingle();
  if (error) throw new Error(`無法讀取帳號資料：${error.message}`);
  if (data?.data) {
    Object.keys(appData).forEach((key) => delete appData[key]);
    Object.assign(appData, data.data);
  } else {
    await saveRemoteData();
  }
  appData.user = { ...initialAppData.user, ...appData.user };
  appData.settings = { ...initialAppData.settings, ...appData.settings };
  safeSetItem("habitly-app-data", JSON.stringify(appData));
  safeSetItem("habitly-profile", JSON.stringify(appData.user));
}

function finishRemoteLogin(user) {
  supabaseUser = user;
  sessionHandle = appData.user.handle;
  Object.assign(profile, appData.user);
  Object.keys(events).forEach((key) => delete events[key]);
  Object.keys(scheduleTimes).forEach((key) => delete scheduleTimes[key]);
  Object.entries(appData.schedule || {}).forEach(([key, schedules]) => {
    const items = Array.isArray(schedules) ? schedules : [schedules];
    events[key] = items.map((schedule) => schedule.title);
    scheduleTimes[key] = items.map((schedule) => schedule.time);
  });
  document.body.classList.add("authenticated");
  Object.assign(settings, appData.settings || {});
  safeSetItem("habitly-settings", JSON.stringify(settings));
  applyTheme();
  applyLanguage();
  markMissedSchedules();
  renderHabitViews();
  renderCalendar();
  applyProfile();
  formatToday();
  loadSocialState();
  loadFeed();
}

async function registerWithSupabase(handle, password, displayName) {
  if (!handle || !displayName || password.length < 6) {
    setAuthError("register-error", "請填寫暱稱、使用者 ID，並使用至少 6 個字元的密碼。");
    return;
  }
  const { data, error } = await supabaseClient.auth.signUp({ email: remoteEmail(handle), password });
  if (error) {
    setAuthError("register-error", error.message);
    return;
  }
  if (!data.user) {
    setAuthError("register-error", "註冊失敗，請稍後再試。");
    return;
  }
  // 換新帳號時從乾淨的資料開始，避免把這台裝置上前一位使用者的習慣一起上傳
  Object.keys(appData).forEach((key) => delete appData[key]);
  Object.assign(appData, JSON.parse(JSON.stringify(initialAppData)));
  appData.user = { ...initialAppData.user, name: displayName, handle, id: data.user.id };
  supabaseUser = data.user;
  await saveRemoteData();
  if (data.session) {
    finishRemoteLogin(data.user);
  } else {
    setAuthError("register-error", "註冊成功，請依郵件完成驗證後登入。");
  }
}

async function signInWithSupabase(handle, password) {
  const { data, error } = await supabaseClient.auth.signInWithPassword({ email: remoteEmail(handle), password });
  if (error || !data.user) {
    const legacyAccount = authAccounts[handle];
    if (legacyAccount?.password === password && legacyAccount.data) {
      const migration = await supabaseClient.auth.signUp({ email: remoteEmail(handle), password });
      if (!migration.error && migration.data.user) {
        Object.keys(appData).forEach((key) => delete appData[key]);
        Object.assign(appData, JSON.parse(JSON.stringify(legacyAccount.data)));
        appData.user = { ...appData.user, handle, id: migration.data.user.id };
        supabaseUser = migration.data.user;
        await saveRemoteData();
        finishRemoteLogin(migration.data.user);
        return;
      }
    }
    setAuthError("login-error", error?.message || "使用者 ID 或密碼錯誤。");
    return;
  }
  try {
    await loadRemoteData(data.user);
    finishRemoteLogin(data.user);
  } catch (loadError) {
    setAuthError("login-error", loadError.message);
  }
}

let supabaseUser = null;
if (supabaseEnabled) {
  supabaseClient.auth.getSession().then(async ({ data, error }) => {
    if (error) {
      setAuthError("login-error", `無法取得登入狀態：${error.message}`);
      return;
    }
    if (!data.session) return;
    try {
      await loadRemoteData(data.session.user);
      finishRemoteLogin(data.session.user);
    } catch (loadError) {
      setAuthError("login-error", loadError.message);
    }
  });
}

const views = document.querySelectorAll(".view");
const navItems = document.querySelectorAll(".nav-item[data-view], .mobile-nav-item[data-view]");

function showView(viewId) {
  views.forEach((view) => view.classList.toggle("active", view.id === viewId));
  navItems.forEach((item) => {
    const active = item.dataset.view === viewId;
    item.classList.toggle("active", active);
    if (item.classList.contains("mobile-nav-item")) item.setAttribute("aria-current", active ? "page" : "false");
  });
  window.scrollTo({ top: 0 });
}

navItems.forEach((item) => item.addEventListener("click", () => showView(item.dataset.view)));
document.querySelectorAll(".nav-item[data-view='community'], .mobile-nav-item[data-view='community']").forEach((item) => item.addEventListener("click", () => loadFeed()));
document.querySelectorAll("[data-view-link]").forEach((item) => item.addEventListener("click", () => showView(item.dataset.viewLink)));

const modal = document.getElementById("modal");
const openModalButtons = [document.getElementById("open-add")];
openModalButtons.forEach((button) => button?.addEventListener("click", () => modal.classList.add("open")));
document.getElementById("close-modal").addEventListener("click", () => modal.classList.remove("open"));

const reflectionModal = document.getElementById("reflection-modal");
let reflectionHabit = null;
let reflectionMedia = [];
function openReflection(habit, item, check) {
  reflectionHabit = { habit, item, check, date: dateKey(new Date()) };
  openRecordEditor(reflectionHabit);
}
function openRecordEditor(record) {
  reflectionHabit = record;
  const log = (record.habit.logs || []).find((item) => item.date === record.date);
  document.getElementById("reflection-title").textContent = `${record.habit.name} · ${record.date}`;
  document.getElementById("reflection-status").value = log?.status || (record.date === dateKey(new Date()) ? "in-progress" : "missed");
  document.getElementById("reflection-note").value = log?.note || "";
  document.getElementById("reflection-media").value = "";
  reflectionMedia = [...(log?.media || (log?.photo ? [{ type: "image", data: log.photo }] : []))];
  // 已經完成過的紀錄不再重複分享；登入雲端帳號時預設勾選分享
  const shareToggle = document.getElementById("reflection-share");
  shareToggle.checked = Boolean(supabaseEnabled && supabaseUser) && log?.status !== "completed";
  shareToggle.closest(".share-toggle").classList.toggle("hidden", !(supabaseEnabled && supabaseUser) || log?.status === "completed");
  renderReflectionMedia();
  reflectionModal.classList.add("open");
}
function renderReflectionMedia() {
  const list = document.getElementById("reflection-media-list");
  list.innerHTML = "";
  reflectionMedia.forEach((item, index) => {
    const wrapper = document.createElement("div");
    wrapper.className = "reflection-media-wrapper";
    const preview = document.createElement(item.type === "video" ? "video" : "img");
    preview.src = item.data;
    preview.controls = item.type === "video";
    preview.className = "reflection-media-item";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-media";
    remove.textContent = "刪除";
    remove.addEventListener("click", () => {
      reflectionMedia.splice(index, 1);
      renderReflectionMedia();
    });
    wrapper.append(preview, remove);
    list.appendChild(wrapper);
  });
}
function isHabitCompletedOn(habit, key) {
  return Boolean(habit && (habit.logs || []).some((log) => log.date === key && (log.status || "completed") === "completed"));
}
function getHabitStatus(habit, key = dateKey(new Date())) {
  const log = (habit.logs || []).find((item) => item.date === key);
  if (log?.status) return log.status;
  if (isHabitCompletedOn(habit, key)) return "completed";
  return "in-progress";
}
function bindHabitCheck(check, habit) {
  const status = getHabitStatus(habit);
  check.textContent = status === "completed" ? "已完成" : status === "missed" ? "未完成" : "進行中";
  check.classList.toggle("completed-action", status === "completed");
  check.classList.toggle("in-progress-action", status === "in-progress");
  check.addEventListener("click", () => {
    if (status !== "completed") openReflection(habit, check.closest(".habit-item"), check);
  });
}
document.getElementById("close-reflection-modal").addEventListener("click", () => { reflectionHabit = null; reflectionModal.classList.remove("open"); });
document.getElementById("reflection-media").addEventListener("change", (event) => {
  // 照片影片會存在瀏覽器裡（容量約 5MB），太大的檔案先擋下來
  const MAX_MEDIA_BYTES = 2 * 1024 * 1024;
  const tooLarge = [...event.target.files].filter((file) => file.size > MAX_MEDIA_BYTES);
  if (tooLarge.length) window.alert(`以下檔案超過 2MB，已略過：\n${tooLarge.map((file) => file.name).join("\n")}`);
  const files = [...event.target.files].filter((file) => file.size <= MAX_MEDIA_BYTES);
  Promise.all(files.map((file) => new Promise((resolve) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve({ type: file.type.startsWith("video/") ? "video" : "image", data: reader.result, name: file.name }));
    reader.readAsDataURL(file);
  }))).then((media) => {
    reflectionMedia.push(...media);
    renderReflectionMedia();
    event.target.value = "";
  });
});
document.getElementById("save-reflection").addEventListener("click", () => {
  if (!reflectionHabit) return;
  const { habit, item, check, date } = reflectionHabit;
  const note = document.getElementById("reflection-note").value.trim();
  const status = document.getElementById("reflection-status").value;
  const existingLog = (habit.logs || []).find((log) => log.date === date);
  const finishReflection = () => {
    const alreadyCompleted = existingLog?.status === "completed" || (!existingLog?.status && isHabitCompletedOn(habit, date));
    const shareToFeed = document.getElementById("reflection-share").checked;
    habit.logs = habit.logs || [];
    const log = { date, status, note, media: reflectionMedia };
    const logIndex = habit.logs.findIndex((entry) => entry.date === date);
    if (logIndex >= 0) habit.logs[logIndex] = { ...habit.logs[logIndex], ...log };
    else habit.logs.push(log);
    if (status === "completed" && !alreadyCompleted && shareToFeed) shareHabitToFeed(habit, note);
    if (item && check) {
      item.classList.remove("done", "in-progress", "missed", "completed");
      item.classList.add(status);
      check.textContent = status === "completed" ? "已完成" : status === "missed" ? "未完成" : "進行中";
      check.classList.toggle("completed-action", status === "completed");
    }
    Object.assign(profile, appData.user);
    safeSetItem("habitly-profile", JSON.stringify(appData.user));
    safeSetItem("habitly-app-data", JSON.stringify(appData));
    persistCurrentData();
    applyProfile();
    updateWeeklyCompletionRate();
    renderHabitViews();
    renderHabitDetails();
    reflectionHabit = null;
    reflectionModal.classList.remove("open");
  };
  finishReflection();
});
document.getElementById("complete-reflection").addEventListener("click", () => {
  document.getElementById("reflection-status").value = "completed";
  document.getElementById("save-reflection").click();
});



const habitFrequencyType = document.getElementById("habit-frequency-type");
const habitWeekdayOptions = document.getElementById("habit-weekday-options");
const habitCustomFrequencyField = document.getElementById("habit-custom-frequency-field");
const habitTimeType = document.getElementById("habit-time-type");
const habitTimeRange = document.getElementById("habit-time-range");
const habitStartTime = document.getElementById("habit-start-time");
const habitEndTime = document.getElementById("habit-end-time");
const habitTimePreview = document.getElementById("habit-time-preview");
// 回傳時段長度（分鐘）；結束早於開始時回傳 0
function getDurationMinutes(startTime, endTime) {
  if (!startTime || !endTime) return 0;
  const [startHour, startMinute] = startTime.split(":").map(Number);
  const [endHour, endMinute] = endTime.split(":").map(Number);
  return Math.max(0, endHour * 60 + endMinute - (startHour * 60 + startMinute));
}
function formatDuration(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? `${hours} 小時` : "", rest ? `${rest} 分鐘` : ""].filter(Boolean).join(" ");
}
function updateHabitTimeFields() {
  const allDay = habitTimeType.value === "all-day";
  habitTimeRange.classList.toggle("hidden", allDay);
  const minutes = getDurationMinutes(habitStartTime.value, habitEndTime.value);
  habitTimePreview.textContent = allDay ? "全天都可以完成" : minutes > 0 ? `時長：${formatDuration(minutes)}` : "結束時間必須晚於開始時間";
}
habitFrequencyType.addEventListener("change", () => {
  const weekly = habitFrequencyType.value === "weekly";
  const custom = habitFrequencyType.value === "custom";
  habitWeekdayOptions.classList.toggle("hidden", !weekly);
  habitCustomFrequencyField.classList.toggle("hidden", !custom);
});
habitTimeType.addEventListener("change", updateHabitTimeFields);
habitStartTime.addEventListener("input", updateHabitTimeFields);
habitEndTime.addEventListener("input", updateHabitTimeFields);
updateHabitTimeFields();

document.getElementById("create-habit").addEventListener("click", () => {
  const name = document.getElementById("habit-name").value.trim();
  if (!name) {
    document.getElementById("habit-name").focus();
    return;
  }
  const frequencyType = habitFrequencyType.value;
  const weekdays = [...habitWeekdayOptions.querySelectorAll("input:checked")].map((input) => Number(input.value));
  if (frequencyType === "weekly" && weekdays.length === 0) {
    window.alert("請至少選擇一個星期。");
    return;
  }
  const customFrequency = document.getElementById("habit-custom-frequency").value.trim();
  if (frequencyType === "custom" && !customFrequency) {
    document.getElementById("habit-custom-frequency").focus();
    return;
  }
  const timeType = habitTimeType.value;
  const startTime = habitStartTime.value;
  const endTime = habitEndTime.value;
  if (timeType === "range" && getDurationMinutes(startTime, endTime) <= 0) {
    window.alert("結束時間必須晚於開始時間。");
    habitEndTime.focus();
    return;
  }
  const habit = {
    id: `habit-${Date.now()}`,
    name,
    time: timeType === "all-day" ? "整天" : `${startTime}-${endTime}`,
    timeType,
    startTime: timeType === "all-day" ? null : startTime,
    endTime: timeType === "all-day" ? null : endTime,
    frequency: frequencyType === "daily" ? "每日" : frequencyType === "weekly" ? `每週${weekdays.map((day) => ["日", "一", "二", "三", "四", "五", "六"][day]).join("、")}` : customFrequency,
    frequencyType,
    weekdays,
    customFrequency,
    icon: "purple",
    done: false
  };
  appData.habits.push(habit);
  if (frequencyType !== "custom") createAutomaticSchedules(habit);
  safeSetItem("habitly-app-data", JSON.stringify(appData));
  persistCurrentData();
  renderHabitViews();
  renderCalendar();
  modal.classList.remove("open");
  document.getElementById("habit-name").value = "";
  document.getElementById("habit-custom-frequency").value = "";
  document.getElementById("habit-frequency-type").value = "daily";
  habitFrequencyType.dispatchEvent(new Event("change"));
  habitTimeType.value = "range";
  habitStartTime.value = "08:00";
  habitEndTime.value = "09:00";
  updateHabitTimeFields();
  habitWeekdayOptions.querySelectorAll("input").forEach((input) => { input.checked = false; });
});

const calendarGrid = document.getElementById("calendar-grid");
const storedEvents = JSON.parse(localStorage.getItem("habitly-schedule") || "{}");
const scheduleTimes = JSON.parse(localStorage.getItem("habitly-schedule-times") || "{}");
const events = Object.keys(storedEvents).some((key) => key.length === 2)
  ? Object.fromEntries(Object.entries(storedEvents).map(([day, title]) => [`2024-10-${day.padStart(2, "0")}`, title]))
  : storedEvents;
Object.keys(appData.schedule).forEach((key) => {
  appData.schedule[key] = (Array.isArray(appData.schedule[key]) ? appData.schedule[key] : [appData.schedule[key]]).map((schedule, index) => ({
    ...schedule,
    id: schedule.id || `schedule-${key}-${index}`
  }));
});
Object.keys(events).forEach((key) => {
  events[key] = Array.isArray(events[key]) ? events[key] : [events[key]];
});
Object.keys(scheduleTimes).forEach((key) => {
  scheduleTimes[key] = Array.isArray(scheduleTimes[key]) ? scheduleTimes[key] : [scheduleTimes[key]];
});
Object.entries(appData.schedule).forEach(([key, schedules]) => {
  events[key] = schedules.map((schedule) => schedule.title);
  scheduleTimes[key] = schedules.map((schedule) => schedule.time);
});
let calendarDate = new Date();
calendarDate.setDate(1);
let selectedScheduleDate = null;
let editingScheduleDate = null;
let editingScheduleId = null;
const dateKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
function createAutomaticSchedules(habit) {
  const start = new Date();
  const isDaily = habit.frequencyType === "daily" || habit.frequency === "每日" || habit.frequency === "每天";
  const isWeekly = habit.frequencyType === "weekly";
  for (let offset = 0; offset < 90; offset += 1) {
    const date = new Date(start);
    date.setHours(0, 0, 0, 0);
    date.setDate(start.getDate() + offset);
    const matches = isDaily || (isWeekly && (habit.weekdays || []).includes(date.getDay()));
    if (!matches) continue;
    const key = dateKey(date);
    if (!Array.isArray(appData.schedule[key])) appData.schedule[key] = [];
    if (appData.schedule[key].some((schedule) => schedule.habitId === habit.id)) continue;
    events[key] = events[key] || [];
    scheduleTimes[key] = scheduleTimes[key] || [];
    events[key].push(habit.name);
    scheduleTimes[key].push(habit.time);
    appData.schedule[key].push({
      id: `schedule-${habit.id}-${key}`,
      habitId: habit.id,
      title: habit.name,
      time: habit.time,
      timeType: habit.timeType,
      startTime: habit.startTime,
      endTime: habit.endTime,
      note: ""
    });
  }
}
appData.habits.filter((habit) => habit.frequencyType === "daily" || habit.frequencyType === "weekly" || habit.frequency === "每日" || habit.frequency === "每天")
  .forEach((habit) => createAutomaticSchedules(habit));
persistCurrentData();
function markMissedSchedules() {
  const today = dateKey(new Date());
  let changed = false;
  Object.entries(appData.schedule).forEach(([key, schedules]) => {
    schedules.forEach((schedule) => {
      if (key >= today || schedule.status === "completed" || isHabitCompletedOn(appData.habits.find((habit) => habit.id === schedule.habitId), key)) return;
      if (schedule.status !== "missed") {
        schedule.status = "missed";
        changed = true;
      }
    });
  });
  if (changed) persistCurrentData();
}
function renderCalendar() {
  calendarGrid.innerHTML = "";
  const year = calendarDate.getFullYear();
  const month = calendarDate.getMonth();
  document.getElementById("calendar-title").textContent = `${year} 年 ${month + 1} 月`;
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPreviousMonth = new Date(year, month, 0).getDate();
  const todayKey = dateKey(new Date());
  for (let index = 0; index < 42; index += 1) {
    const cell = document.createElement("div");
    const dayNumber = index - firstDay + 1;
    let cellDate;
    if (dayNumber < 1) {
      cellDate = new Date(year, month - 1, daysInPreviousMonth + dayNumber);
      cell.className = "calendar-cell muted";
    } else if (dayNumber > daysInMonth) {
      cellDate = new Date(year, month + 1, dayNumber - daysInMonth);
      cell.className = "calendar-cell muted";
    } else {
      cellDate = new Date(year, month, dayNumber);
      cell.className = "calendar-cell";
    }
    const key = dateKey(cellDate);
    cell.dataset.date = key;
    cell.textContent = cellDate.getDate();
    if (key === todayKey) cell.classList.add("today");
    if (!cell.classList.contains("muted")) {
      if (events[key]?.length) {
        const event = document.createElement("div");
        event.className = "calendar-event";
        event.textContent = `${events[key].length} 個習慣`;
        cell.appendChild(event);
      }
      cell.addEventListener("click", () => openDayScheduleModal(key));
    }
    calendarGrid.appendChild(cell);
  }
}
const dayScheduleModal = document.getElementById("day-schedule-modal");
let selectedDayScheduleDate = null;
function updateScheduleTimeOptions(habit, selectedTime = "") {
  const startInput = document.getElementById("schedule-start");
  const endInput = document.getElementById("schedule-end");
  if (!habit) {
    startInput.value = "";
    endInput.value = "";
    return;
  }
  const [selectedStart, selectedEnd] = selectedTime.includes("-") ? selectedTime.split("-") : [];
  startInput.value = selectedStart || habit.startTime || "";
  endInput.value = selectedEnd || habit.endTime || "";
  updateScheduleTimePreview(habit);
}
function updateScheduleTimePreview() {
  const minutes = getDurationMinutes(document.getElementById("schedule-start").value, document.getElementById("schedule-end").value);
  document.getElementById("schedule-time-preview").textContent = minutes > 0 ? `時長：${formatDuration(minutes)}` : "請設定有效的開始與結束時間";
}
function removeScheduleItem(key, scheduleId) {
  const schedules = (appData.schedule[key] || []).filter((schedule) => schedule.id !== scheduleId);
  if (schedules.length) {
    appData.schedule[key] = schedules;
    events[key] = schedules.map((schedule) => schedule.title);
    scheduleTimes[key] = schedules.map((schedule) => schedule.time);
  } else {
    delete appData.schedule[key];
    delete events[key];
    delete scheduleTimes[key];
  }
  persistCurrentData();
  renderCalendar();
  renderHabitViews();
}
function openDayScheduleModal(key) {
  selectedDayScheduleDate = key;
  const date = new Date(`${key}T00:00:00`);
  document.getElementById("day-schedule-title").textContent = `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`;
  const list = document.getElementById("day-schedule-list");
  list.innerHTML = "";
  const schedules = appData.schedule[key] || [];
  if (!schedules.length) {
    list.innerHTML = "<p class=\"modal-help\">這天目前沒有安排。</p>";
  } else {
    schedules.forEach((schedule) => {
      const item = document.createElement("div");
      item.className = "day-schedule-item";
      const status = isHabitCompletedOn(appData.habits.find((habit) => habit.id === schedule.habitId), key)
        ? "completed"
        : schedule.status || "in-progress";
      item.innerHTML = `<div><strong></strong><span></span><em></em></div><div class="day-schedule-actions"><button class="text-btn edit-schedule-item" type="button">編輯</button><button class="text-btn delete-schedule-item" type="button">刪除</button></div>`;
      item.querySelector("strong").textContent = schedule.title;
      const scheduleTime = schedule.startTime && schedule.endTime ? `${schedule.startTime} - ${schedule.endTime}` : schedule.time || "整天";
      item.querySelector("span").textContent = scheduleTime;
      item.querySelector("em").textContent = status === "completed" ? "已完成" : status === "missed" ? "未完成" : "進行中";
      item.querySelector(".edit-schedule-item").addEventListener("click", () => {
        dayScheduleModal.classList.remove("open");
        openScheduleModal(key, schedule.id);
      });
      item.querySelector(".delete-schedule-item").addEventListener("click", () => {
        removeScheduleItem(key, schedule.id);
        openDayScheduleModal(key);
      });
      list.appendChild(item);
    });
  }
  dayScheduleModal.classList.add("open");
}
function openScheduleModal(key, scheduleId = null) {
  selectedScheduleDate = key;
  editingScheduleDate = key;
  editingScheduleId = scheduleId;
  const dateInput = document.getElementById("schedule-date");
  const habitSelect = document.getElementById("schedule-habit");
  habitSelect.innerHTML = '<option value="">請選擇習慣</option>';
  appData.habits.forEach((habit) => {
    const option = document.createElement("option");
    option.value = habit.id;
    option.textContent = habit.name;
    habitSelect.appendChild(option);
  });
  const date = key ? new Date(`${key}T00:00:00`) : null;
  document.getElementById("schedule-date-title").textContent = date ? `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日` : "新增日程";
  dateInput.value = key || "";
  const existing = (appData.schedule[key] || []).find((schedule) => schedule.id === scheduleId);
  habitSelect.value = existing?.habitId || "";
  updateScheduleTimeOptions(appData.habits.find((habit) => habit.id === habitSelect.value), existing?.time || "");
  document.getElementById("schedule-note").value = existing?.note || "";
  document.getElementById("delete-schedule").classList.toggle("hidden", !existing);
  scheduleModal.classList.add("open");
}
document.getElementById("calendar-prev").addEventListener("click", () => { calendarDate.setMonth(calendarDate.getMonth() - 1); renderCalendar(); });
document.getElementById("calendar-next").addEventListener("click", () => { calendarDate.setMonth(calendarDate.getMonth() + 1); renderCalendar(); });
document.getElementById("calendar-today").addEventListener("click", () => { calendarDate = new Date(); calendarDate.setDate(1); renderCalendar(); });
document.getElementById("open-add-calendar").addEventListener("click", () => openScheduleModal(null));
const scheduleModal = document.getElementById("schedule-modal");
document.getElementById("close-day-schedule-modal").addEventListener("click", () => dayScheduleModal.classList.remove("open"));
document.getElementById("close-day-schedule").addEventListener("click", () => dayScheduleModal.classList.remove("open"));
document.getElementById("add-day-schedule").addEventListener("click", () => {
  dayScheduleModal.classList.remove("open");
  openScheduleModal(selectedDayScheduleDate);
});
document.getElementById("close-schedule-modal").addEventListener("click", () => scheduleModal.classList.remove("open"));
document.getElementById("schedule-habit").addEventListener("change", (event) => {
  updateScheduleTimeOptions(appData.habits.find((habit) => habit.id === event.target.value));
});
document.getElementById("schedule-start").addEventListener("input", () => updateScheduleTimePreview());
document.getElementById("schedule-end").addEventListener("input", () => updateScheduleTimePreview());
document.getElementById("save-schedule").addEventListener("click", () => {
  const dateValue = document.getElementById("schedule-date").value;
  const habitId = document.getElementById("schedule-habit").value;
  const habit = appData.habits.find((item) => item.id === habitId);
  if (!dateValue || !habit) {
    window.alert(!dateValue ? "請選擇日期。" : "請選擇要安排的習慣。");
    return;
  }
  selectedScheduleDate = dateValue;
  const title = habit.name;
  const startTime = document.getElementById("schedule-start").value;
  const endTime = document.getElementById("schedule-end").value;
  if (getDurationMinutes(startTime, endTime) <= 0) {
    window.alert("結束時間必須晚於開始時間。");
    return;
  }
  const existingSchedule = editingScheduleId
    ? (appData.schedule[editingScheduleDate] || []).find((item) => item.id === editingScheduleId)
    : null;
  // 先檢查目標日期有沒有重複，再搬移；否則重複時原本那天的日程已經被刪掉了
  if ((appData.schedule[dateValue] || []).some((schedule) => schedule.habitId === habitId && schedule.id !== editingScheduleId)) {
    window.alert("這個習慣已經安排在當天。");
    return;
  }
  if (editingScheduleId && editingScheduleDate !== dateValue) {
    const previousSchedules = (appData.schedule[editingScheduleDate] || []).filter((item) => item.id !== editingScheduleId);
    if (previousSchedules.length) {
      appData.schedule[editingScheduleDate] = previousSchedules;
      events[editingScheduleDate] = previousSchedules.map((item) => item.title);
      scheduleTimes[editingScheduleDate] = previousSchedules.map((item) => item.time);
    } else {
      delete appData.schedule[editingScheduleDate];
      delete events[editingScheduleDate];
      delete scheduleTimes[editingScheduleDate];
    }
  }
  const schedules = appData.schedule[selectedScheduleDate] || [];
  const schedule = {
    ...existingSchedule,
    id: editingScheduleId || `schedule-${Date.now()}`,
    habitId,
    title,
    time: `${startTime}-${endTime}`,
    timeType: "range",
    startTime,
    endTime,
    note: document.getElementById("schedule-note").value.trim()
  };
  if (editingScheduleId) {
    const index = schedules.findIndex((item) => item.id === editingScheduleId);
    if (index >= 0) schedules[index] = schedule;
    else schedules.push(schedule);
  } else {
    schedules.push(schedule);
  }
  appData.schedule[selectedScheduleDate] = schedules;
  events[selectedScheduleDate] = schedules.map((item) => item.title);
  scheduleTimes[selectedScheduleDate] = schedules.map((item) => item.time);
  safeSetItem("habitly-schedule", JSON.stringify(events));
  safeSetItem("habitly-schedule-times", JSON.stringify(scheduleTimes));
  safeSetItem("habitly-app-data", JSON.stringify(appData));
  persistCurrentData();
  renderCalendar();
  renderHabitViews();
  scheduleModal.classList.remove("open");
});
document.getElementById("delete-schedule").addEventListener("click", () => {
  // 只刪除正在編輯的這一筆，不要把當天其他日程一起刪掉
  if (!editingScheduleId || !editingScheduleDate) return;
  if (!window.confirm("確定要刪除這筆日程嗎？")) return;
  removeScheduleItem(editingScheduleDate, editingScheduleId);
  scheduleModal.classList.remove("open");
});
renderCalendar();

const profileModal = document.getElementById("profile-modal");
const profileDefaults = { ...initialAppData.user, ...appData.user };
const savedProfile = localStorage.getItem("habitly-profile");
const profile = savedProfile ? { ...profileDefaults, ...JSON.parse(savedProfile) } : { ...profileDefaults };
profile.handle = profile.handle.replace(/^@+/, "");
const profileNameInput = document.getElementById("profile-name-input");
const profileHandleInput = document.getElementById("profile-handle-input");
const profileBioInput = document.getElementById("profile-bio-input");
const currentPasswordInput = document.getElementById("current-password-input");
const newPasswordInput = document.getElementById("new-password-input");
const confirmPasswordInput = document.getElementById("confirm-password-input");
profileHandleInput.addEventListener("input", () => {
  profileHandleInput.value = profileHandleInput.value.replace(/^@+/, "").toLowerCase().replace(/[^a-z0-9._-]/g, "");
});

function recentHandleChanges(account) {
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  account.handleChanges = (account.handleChanges || []).filter((timestamp) => Number(timestamp) > cutoff);
  return account.handleChanges;
}

function updateHandleChangeHint() {
  const account = authAccounts[sessionHandle];
  if (!account) return;
  const changes = recentHandleChanges(account);
  const remaining = Math.max(2 - changes.length, 0);
  document.getElementById("handle-change-hint").textContent = `30 天內最多可更改 2 次，目前剩餘 ${remaining} 次`;
}

function applyProfile() {
  document.querySelectorAll(".profile-name").forEach((element) => { element.textContent = profile.name; });
  document.querySelectorAll(".profile-handle").forEach((element) => { element.textContent = `@${profile.handle}`; });
  document.querySelectorAll(".profile-avatar").forEach((element) => {
    element.textContent = profile.name.slice(0, 1);
    element.classList.remove("avatar-indigo", "avatar-coral", "avatar-green", "avatar-purple");
    element.classList.add(profile.color);
  });
  updateStreaks();
  updateCheckinCount();
}
function updateCheckinCount() {
  const total = appData.habits.reduce((sum, habit) => sum + (habit.logs || []).filter((log) => (log.status || "completed") === "completed").length, 0);
  document.getElementById("total-checkins").firstChild.textContent = total.toLocaleString();
  document.getElementById("total-checkins-foot").textContent = total ? `共 ${appData.habits.length} 個習慣在進行中` : "每一次完成都會留在你的紀錄裡";
}

// 連續紀錄：某天只要完成至少一個習慣就算一天；今天還沒完成時，從昨天往回算
function getCompletedDateKeys() {
  const keys = new Set();
  appData.habits.forEach((habit) => (habit.logs || []).forEach((log) => {
    if ((log.status || "completed") === "completed") keys.add(log.date);
  }));
  return keys;
}
function updateStreaks() {
  const completedKeys = getCompletedDateKeys();
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  if (!completedKeys.has(dateKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let current = 0;
  while (completedKeys.has(dateKey(cursor))) {
    current += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  let best = 0;
  let run = 0;
  let previous = null;
  [...completedKeys].sort().forEach((key) => {
    const date = new Date(`${key}T00:00:00`);
    const isNextDay = previous && Math.round((date - previous) / 86400000) === 1;
    run = isNextDay ? run + 1 : 1;
    best = Math.max(best, run);
    previous = date;
  });
  appData.user.currentStreak = current;
  appData.user.bestStreak = best;
  profile.currentStreak = current;
  profile.bestStreak = best;
  document.getElementById("user-best-streak").firstChild.textContent = best;
  const bestFoot = document.querySelector("#user-best-streak + .stat-foot");
  if (bestFoot) bestFoot.lastChild.textContent = best ? ` 目前連續 ${current} 天` : " 開始你的第一個紀錄";
  const streakCard = document.querySelector(".streak-card");
  if (streakCard) {
    streakCard.querySelector("strong").textContent = `連續 ${current} 天`;
    streakCard.querySelector("span").textContent = current ? "保持下去，明天也要加油！" : "開始你的第一天吧！";
  }
}


function openProfileModal() {
  profileNameInput.value = profile.name;
  profileHandleInput.value = profile.handle;
  profileBioInput.value = profile.bio;
  currentPasswordInput.value = "";
  newPasswordInput.value = "";
  confirmPasswordInput.value = "";
  updateHandleChangeHint();
  document.querySelectorAll(".color-choice").forEach((choice) => choice.classList.toggle("selected", choice.dataset.color === profile.color));
  document.querySelectorAll(".color-choice").forEach((choice) => { choice.textContent = (profile.name || "我").slice(0, 1); });
  profileModal.classList.add("open");
}

document.getElementById("edit-profile").addEventListener("click", openProfileModal);
document.getElementById("top-profile").addEventListener("click", openProfileModal);
document.getElementById("close-profile-modal").addEventListener("click", () => profileModal.classList.remove("open"));
document.querySelectorAll(".color-choice").forEach((choice) => {
  choice.addEventListener("click", () => {
    profile.color = choice.dataset.color;
    document.querySelectorAll(".color-choice").forEach((item) => item.classList.toggle("selected", item === choice));
  });
});
document.getElementById("save-profile").addEventListener("click", () => {
  const name = profileNameInput.value.trim();
  if (!name) {
    profileNameInput.focus();
    return;
  }
  const nextHandle = profileHandleInput.value.replace(/^@+/, "").trim().toLowerCase();
  const account = authAccounts[sessionHandle];
  if (!account && !supabaseEnabled) return;
  const handleChanged = nextHandle !== profile.handle;
  if (!/^[a-z0-9._-]{1,30}$/.test(nextHandle)) {
    window.alert("使用者 ID 只能使用英文字母、數字、句點、底線或連字號。");
    profileHandleInput.focus();
    return;
  }
  if (handleChanged && supabaseEnabled) {
    // 雲端帳號用使用者 ID 組成登入帳號，改了之後會無法用新 ID 登入，所以先不開放
    window.alert("雲端帳號目前無法更改使用者 ID，因為登入時會用到它。");
    profileHandleInput.value = profile.handle;
    profileHandleInput.focus();
    return;
  }
  if (handleChanged) {
    if (account) {
      const changes = recentHandleChanges(account);
      if (changes.length >= 2) {
        window.alert("使用者 ID 在 30 天內最多只能更改 2 次。");
        profileHandleInput.focus();
        return;
      }
      if (authAccounts[nextHandle] && nextHandle !== sessionHandle) {
        window.alert("這個使用者 ID 已經被使用。");
        profileHandleInput.focus();
        return;
      }
    }
  }
  const wantsPasswordChange = currentPasswordInput.value || newPasswordInput.value || confirmPasswordInput.value;
  if (wantsPasswordChange) {
    if (supabaseEnabled) {
      if (!newPasswordInput.value || newPasswordInput.value.length < 6 || newPasswordInput.value !== confirmPasswordInput.value) {
        window.alert("新密碼至少需要 6 個字元，且兩次輸入必須相同。");
        newPasswordInput.focus();
        return;
      }
      supabaseClient.auth.updateUser({ password: newPasswordInput.value }).then(({ error }) => {
        if (error) window.alert(`密碼更新失敗：${error.message}`);
      });
    } else if (currentPasswordInput.value !== account.password) {
      window.alert("目前密碼不正確。");
      currentPasswordInput.focus();
      return;
    } else if (newPasswordInput.value.length < 6 || newPasswordInput.value !== confirmPasswordInput.value) {
      window.alert("新密碼至少需要 6 個字元，且兩次輸入必須相同。");
      newPasswordInput.focus();
      return;
    } else {
      account.password = newPasswordInput.value;
    }
  }
  profile.name = name;
  profile.handle = nextHandle || profileDefaults.handle;
  profile.bio = profileBioInput.value.trim();
  appData.user = { ...appData.user, ...profile };
  if (handleChanged && account) {
    const changes = recentHandleChanges(account);
    changes.push(Date.now());
    delete authAccounts[sessionHandle];
    authAccounts[nextHandle] = account;
    account.handle = nextHandle;
    sessionHandle = nextHandle;
    safeSetItem("habitly-session", sessionHandle);
  }
  safeSetItem("habitly-profile", JSON.stringify(profile));
  safeSetItem("habitly-app-data", JSON.stringify(appData));
  persistCurrentData();
  applyProfile();
  profileModal.classList.remove("open");
});
applyProfile();

function formatToday() {
  const date = new Date();
  const weekday = date.toLocaleDateString("zh-TW", { weekday: "long" });
  document.getElementById("today-label").textContent = `${weekday}，${date.getMonth() + 1} 月 ${date.getDate()} 日`;
  document.getElementById("welcome-name").textContent = appData.user.name;
}
function createHabitItem(habit, index, schedule = null) {
  const item = document.createElement("article");
  const status = getHabitStatus(habit);
  item.className = `habit-item ${status}`;
  item.innerHTML = `<button class="check" aria-label="習慣狀態"></button><div class="habit-icon ${habit.icon || "purple"}">✦</div><div class="habit-main"><strong></strong><span></span></div>`;
  item.querySelector("strong").textContent = habit.name;
  const scheduleTime = schedule?.startTime && schedule?.endTime ? `${schedule.startTime} - ${schedule.endTime}` : schedule?.time || habit.time;
  item.querySelector("span").textContent = `${scheduleTime} · ${habit.frequency}`;
  bindHabitCheck(item.querySelector(".check"), habit);
  item.dataset.habitIndex = index;
  return item;
}
const habitDetailsModal = document.getElementById("habit-details-modal");
const habitDetailsMonth = document.getElementById("habit-details-month");
let selectedDetailsHabit = null;
function monthValue(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}
function renderHabitDetails() {
  if (!selectedDetailsHabit) return;
  const [year, month] = habitDetailsMonth.value.split("-").map(Number);
  const list = document.getElementById("habit-details-list");
  list.innerHTML = "";
  const daysInMonth = new Date(year, month, 0).getDate();
  document.getElementById("habit-details-title").textContent = `${selectedDetailsHabit.name} · 詳細紀錄`;
  for (let day = 1; day <= daysInMonth; day += 1) {
    const key = `${year}-${pad(month)}-${pad(day)}`;
    const schedule = (appData.schedule[key] || []).find((item) => item.habitId === selectedDetailsHabit.id);
    const log = (selectedDetailsHabit.logs || []).find((item) => item.date === key);
    const row = document.createElement("article");
    row.className = `habit-detail-day ${log?.status === "completed" || (log && !log.status) ? "completed" : log ? "in-progress" : schedule ? "not-completed" : "not-scheduled"}`;
    const status = log?.status === "completed" ? "已完成" : log?.status === "missed" ? "未完成" : log?.status === "in-progress" ? "進行中" : schedule ? "未完成" : "未安排";
    row.innerHTML = `<div class="habit-detail-date"><strong></strong><span></span></div><div class="habit-detail-content"><p></p><div class="habit-detail-photo"></div><div class="habit-detail-actions"><button class="text-btn edit-record" type="button">編輯紀錄</button><button class="text-btn share-record" type="button">分享給好友</button></div></div>`;
    row.querySelector(".habit-detail-date strong").textContent = `${month}/${day}`;
    row.querySelector(".habit-detail-date span").textContent = status;
    row.querySelector(".habit-detail-content p").textContent = log?.note ? `筆記：${log.note}` : "沒有筆記";
    const media = log?.media || (log?.photo ? [{ type: "image", data: log.photo }] : []);
    if (media.length) {
      media.forEach((mediaItem) => {
        const element = document.createElement(mediaItem.type === "video" ? "video" : "img");
        element.src = mediaItem.data;
        element.controls = mediaItem.type === "video";
        element.alt = `${key} 的習慣媒體`;
        row.querySelector(".habit-detail-photo").appendChild(element);
      });
    } else {
      row.querySelector(".habit-detail-photo").textContent = "沒有照片或影片";
    }
    row.querySelector(".edit-record").addEventListener("click", () => {
      openRecordEditor({ habit: selectedDetailsHabit, date: key });
    });
    row.querySelector(".share-record").addEventListener("click", () => {
      shareHabitRecord(selectedDetailsHabit, key, log, status);
    });
    list.appendChild(row);
  }
}
async function shareHabitRecord(habit, date, log, status) {
  const text = `${habit.name} · ${date}\n狀態：${status}${log?.note ? `\n筆記：${log.note}` : ""}`;
  try {
    const media = log?.media || (log?.photo ? [{ type: "image", data: log.photo }] : []);
    const files = [];
    for (const item of media) {
      if (!item.data || !item.data.startsWith("data:")) continue;
      const response = await fetch(item.data);
      const blob = await response.blob();
      files.push(new File([blob], item.name || `${habit.name}-${date}.${item.type === "video" ? "mp4" : "jpg"}`, { type: blob.type }));
    }
    if (navigator.share) {
      const shareData = files.length ? { title: habit.name, text, files } : { title: habit.name, text };
      if (!navigator.canShare || navigator.canShare(shareData)) {
        await navigator.share(shareData);
        return;
      }
    }
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      window.alert("分享內容已複製，可貼給好友。");
    } else {
      window.alert(text);
    }
  } catch (error) {
    if (error?.name !== "AbortError") window.alert("分享失敗，請稍後再試。");
  }
}
function openHabitDetails(habit) {
  selectedDetailsHabit = habit;
  habitDetailsMonth.value = monthValue(new Date());
  renderHabitDetails();
  habitDetailsModal.classList.add("open");
}
const habitSettingsModal = document.getElementById("habit-settings-modal");
const settingsHabitTimeType = document.getElementById("settings-habit-time-type");
const settingsHabitTimeRange = document.getElementById("settings-habit-time-range");
const settingsHabitFrequencyType = document.getElementById("settings-habit-frequency-type");
const settingsHabitWeekdayOptions = document.getElementById("settings-habit-weekday-options");
const settingsHabitCustomField = document.getElementById("settings-habit-custom-frequency-field");
const settingsHabitCustomInput = document.getElementById("settings-habit-custom-frequency");
const weekdayNames = ["日", "一", "二", "三", "四", "五", "六"];
// 舊資料沒有 frequencyType，從文字推回來
function getFrequencyType(habit) {
  if (["daily", "weekly", "custom"].includes(habit.frequencyType)) return habit.frequencyType;
  return habit.frequency === "每日" || habit.frequency === "每天" ? "daily" : "custom";
}
function updateSettingsFrequencyFields() {
  settingsHabitWeekdayOptions.classList.toggle("hidden", settingsHabitFrequencyType.value !== "weekly");
  settingsHabitCustomField.classList.toggle("hidden", settingsHabitFrequencyType.value !== "custom");
}
settingsHabitFrequencyType.addEventListener("change", updateSettingsFrequencyFields);
// 頻率改了：今天以後、還沒完成的自動日程先移除，再依新頻率重新排；手動加的日程和過去紀錄都保留
function rescheduleHabit(habit) {
  const todayKey = dateKey(new Date());
  Object.keys(appData.schedule).forEach((key) => {
    if (key < todayKey) return;
    const remaining = appData.schedule[key].filter((schedule) => !(
      schedule.habitId === habit.id
      && schedule.id === `schedule-${habit.id}-${key}`
      && !isHabitCompletedOn(habit, key)
    ));
    if (remaining.length) appData.schedule[key] = remaining;
    else delete appData.schedule[key];
  });
  if (habit.frequencyType !== "custom") createAutomaticSchedules(habit);
  Object.keys(events).forEach((key) => delete events[key]);
  Object.keys(scheduleTimes).forEach((key) => delete scheduleTimes[key]);
  Object.entries(appData.schedule).forEach(([key, schedules]) => {
    events[key] = schedules.map((schedule) => schedule.title);
    scheduleTimes[key] = schedules.map((schedule) => schedule.time);
  });
}
function openHabitSettings() {
  if (!selectedDetailsHabit) return;
  document.getElementById("settings-habit-name").value = selectedDetailsHabit.name;
  settingsHabitTimeType.value = selectedDetailsHabit.timeType || "range";
  document.getElementById("settings-habit-start").value = selectedDetailsHabit.startTime || "08:00";
  document.getElementById("settings-habit-end").value = selectedDetailsHabit.endTime || "09:00";
  document.getElementById("settings-habit-icon").value = selectedDetailsHabit.icon || "purple";
  settingsHabitTimeRange.classList.toggle("hidden", settingsHabitTimeType.value === "all-day");
  const frequencyType = getFrequencyType(selectedDetailsHabit);
  settingsHabitFrequencyType.value = frequencyType;
  settingsHabitWeekdayOptions.querySelectorAll("input").forEach((input) => {
    input.checked = (selectedDetailsHabit.weekdays || []).includes(Number(input.value));
  });
  settingsHabitCustomInput.value = frequencyType === "custom" ? (selectedDetailsHabit.customFrequency || selectedDetailsHabit.frequency || "") : "";
  updateSettingsFrequencyFields();
  document.getElementById("settings-habit-hint").textContent = "修改後，今天以後的日程會一起更新。";
  habitSettingsModal.classList.add("open");
}
document.getElementById("open-habit-settings").addEventListener("click", openHabitSettings);
document.getElementById("close-habit-settings").addEventListener("click", () => habitSettingsModal.classList.remove("open"));
settingsHabitTimeType.addEventListener("change", () => {
  settingsHabitTimeRange.classList.toggle("hidden", settingsHabitTimeType.value === "all-day");
});
document.getElementById("save-habit-settings").addEventListener("click", () => {
  if (!selectedDetailsHabit) return;
  const name = document.getElementById("settings-habit-name").value.trim();
  const timeType = settingsHabitTimeType.value;
  const startTime = document.getElementById("settings-habit-start").value;
  const endTime = document.getElementById("settings-habit-end").value;
  if (!name) return window.alert("請輸入習慣名稱。");
  if (timeType === "range" && getDurationMinutes(startTime, endTime) <= 0) return window.alert("結束時間必須晚於開始時間。");
  const frequencyType = settingsHabitFrequencyType.value;
  const weekdays = [...settingsHabitWeekdayOptions.querySelectorAll("input:checked")].map((input) => Number(input.value));
  const customFrequency = settingsHabitCustomInput.value.trim();
  if (frequencyType === "weekly" && weekdays.length === 0) return window.alert("請至少選擇一個星期。");
  if (frequencyType === "custom" && !customFrequency) {
    settingsHabitCustomInput.focus();
    return;
  }
  const frequencyChanged = frequencyType !== getFrequencyType(selectedDetailsHabit)
    || (frequencyType === "weekly" && [...weekdays].sort().join() !== [...(selectedDetailsHabit.weekdays || [])].sort().join());
  selectedDetailsHabit.name = name;
  selectedDetailsHabit.timeType = timeType;
  selectedDetailsHabit.startTime = timeType === "all-day" ? null : startTime;
  selectedDetailsHabit.endTime = timeType === "all-day" ? null : endTime;
  selectedDetailsHabit.time = timeType === "all-day" ? "整天" : `${startTime}-${endTime}`;
  selectedDetailsHabit.icon = document.getElementById("settings-habit-icon").value;
  selectedDetailsHabit.frequencyType = frequencyType;
  selectedDetailsHabit.weekdays = frequencyType === "weekly" ? weekdays : [];
  selectedDetailsHabit.customFrequency = frequencyType === "custom" ? customFrequency : "";
  selectedDetailsHabit.frequency = frequencyType === "daily" ? "每日" : frequencyType === "weekly"
    ? `每週${[...weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((day) => weekdayNames[day]).join("、")}`
    : customFrequency;
  if (frequencyChanged) rescheduleHabit(selectedDetailsHabit);
  Object.values(appData.schedule).forEach((schedules) => schedules.forEach((schedule) => {
    if (schedule.habitId === selectedDetailsHabit.id) schedule.title = name;
  }));
  // 今天以後的自動日程跟著新的時間更新；過去的紀錄保留當時的設定
  const todayKey = dateKey(new Date());
  Object.entries(appData.schedule).forEach(([key, schedules]) => {
    if (key < todayKey) return;
    schedules.forEach((schedule) => {
      if (schedule.habitId !== selectedDetailsHabit.id || schedule.id !== `schedule-${selectedDetailsHabit.id}-${key}`) return;
      Object.assign(schedule, {
        time: selectedDetailsHabit.time,
        timeType,
        startTime: selectedDetailsHabit.startTime,
        endTime: selectedDetailsHabit.endTime
      });
    });
  });
  Object.entries(appData.schedule).forEach(([key, schedules]) => {
    events[key] = schedules.map((schedule) => schedule.title);
    scheduleTimes[key] = schedules.map((schedule) => schedule.time);
  });
  safeSetItem("habitly-app-data", JSON.stringify(appData));
  safeSetItem("habitly-schedule", JSON.stringify(events));
  safeSetItem("habitly-schedule-times", JSON.stringify(scheduleTimes));
  persistCurrentData();
  renderHabitViews();
  renderCalendar();
  renderHabitDetails();
  habitSettingsModal.classList.remove("open");
});
document.getElementById("close-habit-details-modal").addEventListener("click", () => {
  selectedDetailsHabit = null;
  habitDetailsModal.classList.remove("open");
});
habitDetailsMonth.addEventListener("change", renderHabitDetails);
function getWeekStart(date) {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start;
}
function renderWeeklyProgress() {
  const bars = document.getElementById("weekly-progress-bars");
  if (!bars) return;
  const weekStart = getWeekStart(new Date());
  const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
  bars.innerHTML = "";
  for (let offset = 0; offset < 7; offset += 1) {
    const date = new Date(weekStart);
    date.setDate(weekStart.getDate() + offset);
    const key = dateKey(date);
    const schedules = appData.schedule[key] || [];
    const completed = schedules.filter((schedule) => {
      const habit = appData.habits.find((item) => item.id === schedule.habitId || item.name === schedule.title);
      return habit && isHabitCompletedOn(habit, key);
    }).length;
    const percentage = schedules.length ? Math.round((completed / schedules.length) * 100) : 0;
    const day = document.createElement("div");
    const bar = document.createElement("b");
    const label = document.createElement("span");
    bar.style.height = `${percentage}%`;
    bar.classList.toggle("today", key === dateKey(new Date()));
    bar.title = `${completed} / ${schedules.length} 個習慣已完成`;
    label.textContent = weekdays[date.getDay()];
    day.append(bar, label);
    bars.appendChild(day);
  }
}
function updateWeeklyCompletionRate() {
  const start = getWeekStart(new Date());
  const end = new Date(start);
  end.setDate(start.getDate() + 7);
  let total = 0;
  let completed = 0;
  Object.entries(appData.schedule).forEach(([key, schedules]) => {
    const date = new Date(`${key}T00:00:00`);
    if (date < start || date >= end) return;
    schedules.forEach((schedule) => {
      total += 1;
      const habit = appData.habits.find((item) => item.id === schedule.habitId || item.name === schedule.title);
      if (habit && isHabitCompletedOn(habit, key)) completed += 1;
    });
  });
  const rate = total ? Math.round((completed / total) * 100) : 0;
  document.getElementById("weekly-completion-rate").firstChild.textContent = rate;
  const progress = document.getElementById("weekly-completion-progress");
  progress.style.width = `${rate}%`;
  progress.setAttribute("aria-valuenow", String(rate));
  document.getElementById("weekly-completion-foot").textContent = total ? `${completed} / ${total} 個習慣已完成` : "本週還沒有安排習慣";
  renderWeeklyProgress();
}
function renderHabitViews() {
  const todayList = document.querySelector(".habit-list");
  const library = document.getElementById("habit-library");
  todayList.innerHTML = "";
  library.innerHTML = "";
  const todayKey = dateKey(new Date());
  const todaySchedules = appData.schedule[todayKey] || [];
  const todayHabitIds = new Set(todaySchedules
    .map((schedule) => schedule.habitId)
    .filter(Boolean));
  appData.habits.forEach((habit, index) => {
    const isToday = todayHabitIds.has(habit.id)
      || (events[todayKey] || []).includes(habit.name);
    if (isToday) todayList.appendChild(createHabitItem(habit, index, todaySchedules.find((schedule) => schedule.habitId === habit.id)));
    const row = createHabitItem(habit, index);
    row.classList.add("habit-details-trigger");
    row.addEventListener("click", (event) => {
      if (event.target.closest("button")) return;
      openHabitDetails(habit);
    });
    const deleteButton = document.createElement("button");
    deleteButton.className = "text-btn";
    deleteButton.textContent = "刪除";
    row.appendChild(deleteButton);
    deleteButton.addEventListener("click", () => {
      if (!window.confirm(`確定要刪除「${habit.name}」嗎？`)) return;
      appData.habits = appData.habits.filter((item) => item.id !== habit.id);
      Object.entries(appData.schedule).forEach(([key, schedules]) => {
        const remaining = schedules.filter((schedule) => schedule.habitId !== habit.id);
        if (remaining.length === schedules.length) return;
        if (remaining.length) {
          appData.schedule[key] = remaining;
          events[key] = remaining.map((schedule) => schedule.title);
          scheduleTimes[key] = remaining.map((schedule) => schedule.time);
        } else {
          delete appData.schedule[key];
          delete events[key];
          delete scheduleTimes[key];
        }
      });
      safeSetItem("habitly-app-data", JSON.stringify(appData));
      persistCurrentData();
      renderHabitViews();
      renderCalendar();
      applyProfile();
    });
    library.appendChild(row);
  });
  document.getElementById("today-habit-count").textContent = todayList.children.length;
  updateWeeklyCompletionRate();
}
markMissedSchedules();
formatToday();
renderHabitViews();

function renderSoloState() {
  if (appData.community.challenges.length === 0) {
    document.getElementById("challenge-side").innerHTML = '<h2>熱門挑戰</h2><p>目前還沒有可加入的挑戰。</p><div class="empty-state compact"><span>你可以建立自己的挑戰，邀請好友一起參加。</span></div>';
  }
  applyProfile();
}
renderSoloState();

const settingsModal = document.getElementById("settings-modal");
const settingsDefaults = { ...initialAppData.settings, ...appData.settings };
const settings = { ...settingsDefaults, ...(JSON.parse(localStorage.getItem("habitly-settings") || "{}")) };
if (settings.language === "繁體中文") settings.language = "zh";
if (settings.language === "English") settings.language = "en";
function applyTheme() {
  document.body.classList.toggle("dark-theme", settings.theme === "dark");
}
function applyLanguage() {
  const english = settings.language === "en";
  document.documentElement.lang = english ? "en" : "zh-Hant";
  const labels = {
    ".nav-item[data-view='overview']": ["總覽", "Overview"],
    ".nav-item[data-view='habits']": ["我的習慣", "My habits"],
    ".nav-item[data-view='calendar']": ["日程表", "Calendar"],
    ".nav-item[data-view='community']": ["社群", "Community"],
    "#open-settings": ["設定", "Settings"],
    "#open-add": ["＋ 新增習慣", "＋ Add habit"],
    "#open-add-calendar": ["＋ 新增日程", "＋ Add schedule"],
    "#share-post": ["✦ 分享進度", "✦ Share progress"],
    "#open-friend": ["＋ 加入好友", "＋ Add friend"],
    "#logout": ["登出", "Log out"],
    ".today-btn": ["回到今天", "Today"],
    "#save-profile": ["儲存變更", "Save changes"],
    "#save-schedule": ["儲存行程", "Save schedule"],
    "#delete-schedule": ["刪除行程", "Delete schedule"],
    "#save-settings": ["儲存設定", "Save settings"],
    "#send-friend-request": ["送出好友邀請", "Send request"]
  };
  // 側邊欄按鈕裡有圖示 <span>，只換最後的文字，避免把圖示一起清掉
  const keepsIcon = (selector) => selector.startsWith(".nav-item") || selector === "#open-settings";
  Object.entries(labels).forEach(([selector, values]) => {
    const element = document.querySelector(selector);
    if (!element) return;
    const text = english ? values[1] : values[0];
    if (keepsIcon(selector)) element.lastChild.textContent = text;
    else element.textContent = text;
  });
  // 手機底部導覽列空間小，英文用短標籤
  const mobileLabels = {
    overview: ["總覽", "Home"],
    habits: ["我的習慣", "Habits"],
    calendar: ["日程表", "Calendar"],
    community: ["社群", "Social"]
  };
  document.querySelectorAll(".mobile-nav-item[data-view]").forEach((item) => {
    const value = mobileLabels[item.dataset.view];
    if (value) item.querySelector(".mobile-nav-label").textContent = english ? value[1] : value[0];
  });
  document.getElementById("mobile-settings")?.setAttribute("aria-label", english ? "Settings" : "設定");
}
function openSettings() {
  document.getElementById("setting-notifications").checked = settings.notifications;
  document.getElementById("setting-sounds").checked = settings.sounds;
  document.getElementById("setting-theme").value = settings.theme;
  document.getElementById("setting-week-start").value = settings.weekStart;
  document.getElementById("setting-language").value = settings.language;
  document.getElementById("setting-private").checked = settings.private;
  settingsModal.classList.add("open");
}
document.getElementById("open-settings").addEventListener("click", openSettings);
document.getElementById("mobile-settings").addEventListener("click", openSettings);
document.getElementById("close-settings-modal").addEventListener("click", () => settingsModal.classList.remove("open"));
document.getElementById("save-settings").addEventListener("click", () => {
  settings.notifications = document.getElementById("setting-notifications").checked;
  settings.sounds = document.getElementById("setting-sounds").checked;
  settings.theme = document.getElementById("setting-theme").value;
  settings.weekStart = document.getElementById("setting-week-start").value;
  settings.language = document.getElementById("setting-language").value;
  settings.private = document.getElementById("setting-private").checked;
  appData.settings = { ...appData.settings, ...settings };
  safeSetItem("habitly-settings", JSON.stringify(settings));
  safeSetItem("habitly-app-data", JSON.stringify(appData));
  persistCurrentData();
  applyTheme();
  applyLanguage();
  settingsModal.classList.remove("open");
});
document.getElementById("reset-account").addEventListener("click", () => {
  if (!window.confirm("確定要清除所有習慣、日程與打卡紀錄嗎？好友不會被刪除。")) return;
  appData.habits = [];
  appData.schedule = {};
  appData.user.bestStreak = 0;
  appData.user.currentStreak = 0;
  Object.keys(events).forEach((key) => delete events[key]);
  Object.keys(scheduleTimes).forEach((key) => delete scheduleTimes[key]);
  safeSetItem("habitly-schedule", "{}");
  safeSetItem("habitly-schedule-times", "{}");
  safeSetItem("habitly-profile", JSON.stringify(appData.user));
  safeSetItem("habitly-app-data", JSON.stringify(appData));
  persistCurrentData();
  Object.assign(profile, appData.user);
  renderHabitViews();
  renderCalendar();
  applyProfile();
  settingsModal.classList.remove("open");
});

const friendModal = document.getElementById("friend-modal");
const friendIdInput = document.getElementById("friend-id-input");
const notificationsModal = document.getElementById("notifications-modal");
const notificationsList = document.getElementById("notifications-list");
const notificationCount = document.getElementById("notification-count");
const friendsList = document.getElementById("friends-list");
const socialState = { incoming: [], friends: [] };
const escapeHtml = (value) => String(value || "").replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
}[character]));
const renderSocialState = () => {
  notificationCount.textContent = String(socialState.incoming.length);
  notificationCount.classList.toggle("hidden", socialState.incoming.length === 0);
  notificationsList.innerHTML = socialState.incoming.length
    ? socialState.incoming.map((request) => `<div class="notification-item"><div><strong>${escapeHtml(request.name || request.handle || "使用者")}</strong><span>@${escapeHtml(request.handle || "")} 邀請你成為好友</span></div><div class="notification-actions"><button class="primary-btn accept-request" data-request-id="${request.id}">接受</button><button class="secondary-btn decline-request" data-request-id="${request.id}">拒絕</button></div></div>`).join("")
    : '<p class="modal-help">目前沒有新的好友邀請。</p>';
  friendsList.innerHTML = socialState.friends.length
    ? socialState.friends.map((friend) => `<div class="friend-item"><span class="avatar avatar-indigo">${escapeHtml((friend.name || friend.handle || "?").slice(0, 1))}</span><div><strong>${escapeHtml(friend.name || friend.handle)}</strong><small>@${escapeHtml(friend.handle || "")}</small></div></div>`).join("")
    : '<p class="modal-help">尚未有好友。</p>';
};
const loadSocialState = async () => {
  if (!supabaseEnabled || !supabaseUser) return;
  const { data, error } = await supabaseClient.rpc("get_habitly_social_state");
  if (error) {
    console.warn("無法載入社群通知：", error.message);
    notificationsList.innerHTML = `<p class="modal-help">通知暫時無法載入：${escapeHtml(error.message)}</p>`;
    return;
  }
  socialState.incoming = Array.isArray(data?.incoming) ? data.incoming : [];
  socialState.friends = Array.isArray(data?.friends) ? data.friends : [];
  renderSocialState();
};
friendIdInput.addEventListener("input", () => {
  friendIdInput.value = friendIdInput.value.replace(/^@+/, "");
});
document.getElementById("open-friend").addEventListener("click", () => friendModal.classList.add("open"));
document.getElementById("close-friend-modal").addEventListener("click", () => friendModal.classList.remove("open"));
document.getElementById("open-notifications").addEventListener("click", async () => {
  notificationsModal.classList.add("open");
  await loadSocialState();
});
document.getElementById("close-notifications").addEventListener("click", () => notificationsModal.classList.remove("open"));
notificationsList.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-request-id]");
  if (!button || !supabaseEnabled || !supabaseUser) return;
  const decision = button.classList.contains("accept-request") ? "accepted" : "declined";
  const { data, error } = await supabaseClient.rpc("respond_habitly_friend_request", {
    request_id: button.dataset.requestId,
    decision
  });
  if (error || !data) {
    window.alert(`好友邀請處理失敗：${error?.message || "邀請已失效"}`);
    return;
  }
  await loadSocialState();
});
document.getElementById("send-friend-request").addEventListener("click", async () => {
  const friendId = friendIdInput.value.trim();
  if (!friendId) {
    friendIdInput.focus();
    return;
  }
  if (supabaseEnabled && supabaseUser) {
    const { error } = await supabaseClient.rpc("send_habitly_friend_request", { target_handle: friendId });
    if (error) {
      window.alert(`好友邀請失敗：${error.message}`);
      return;
    }
    window.alert("好友邀請已送出，對方登入後即可看到。");
  } else {
    if (!appData.friends.some((friend) => friend.handle === friendId)) {
      appData.friends.push({ id: `request-${Date.now()}`, name: friendId, handle: friendId, status: "pending" });
      safeSetItem("habitly-app-data", JSON.stringify(appData));
      persistCurrentData();
    }
    window.alert("目前為離線模式，好友邀請只會保存在本機。");
  }
  friendIdInput.value = "";
  friendModal.classList.remove("open");
});

renderSocialState();
if (supabaseUser) loadSocialState();

// 發文視窗：文字＋可選擇附上自己的一個習慣
const postModal = document.getElementById("post-modal");
const postBody = document.getElementById("post-body");
const postHabitSelect = document.getElementById("post-habit");
const postCount = document.getElementById("post-count");
const submitPost = document.getElementById("submit-post");
function updatePostComposer() {
  const length = postBody.value.trim().length;
  postCount.textContent = `${postBody.value.length} / 500`;
  submitPost.disabled = length === 0 && !postHabitSelect.value;
}
function openPostModal(habitId = "") {
  if (!supabaseEnabled || !supabaseUser) {
    window.alert("請先登入雲端帳號後再分享。");
    return;
  }
  const postAvatar = document.getElementById("post-avatar");
  document.getElementById("post-author").textContent = profile.name || "我";
  postAvatar.textContent = (profile.name || "我").slice(0, 1);
  postAvatar.className = `avatar small ${avatarColors.includes(profile.color) ? profile.color : "avatar-indigo"}`;
  postHabitSelect.innerHTML = '<option value="">不附上</option>' + appData.habits
    .map((habit) => `<option value="${escapeHtml(habit.id)}">${escapeHtml(habit.name)}（${escapeHtml(habit.frequency || "")}）</option>`)
    .join("");
  postHabitSelect.value = habitId;
  postBody.value = "";
  updatePostComposer();
  postModal.classList.add("open");
  setTimeout(() => postBody.focus(), 50);
}
postBody.addEventListener("input", updatePostComposer);
postHabitSelect.addEventListener("change", updatePostComposer);
document.getElementById("share-post").addEventListener("click", () => openPostModal());
document.getElementById("close-post-modal").addEventListener("click", () => postModal.classList.remove("open"));
submitPost.addEventListener("click", async () => {
  const habit = appData.habits.find((item) => item.id === postHabitSelect.value);
  const body = postBody.value.trim() || (habit ? `我正在養成「${habit.name}」，一起來吧！` : "");
  if (!body) return;
  submitPost.disabled = true;
  submitPost.textContent = "發佈中…";
  const error = await insertPost(body.slice(0, 500), habit);
  submitPost.textContent = "發佈";
  if (error) {
    updatePostComposer();
    window.alert(`分享失敗：${error.message}`);
    return;
  }
  postModal.classList.remove("open");
  await loadFeed();
});

const feedList = document.getElementById("feed-list");
const feedState = { scope: "all", posts: [], loading: false, error: "" };
const avatarColors = ["avatar-indigo", "avatar-coral", "avatar-green", "avatar-purple", "avatar-blue", "avatar-yellow"];
function formatRelativeTime(value) {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return "剛剛";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分鐘前`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小時前`;
  if (seconds < 86400 * 7) return `${Math.floor(seconds / 86400)} 天前`;
  const date = new Date(value);
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
}
function feedEmptyState(title, detail) {
  return `<div class="empty-state"><strong>${escapeHtml(title)}</strong><span>${escapeHtml(detail)}</span></div>`;
}
function renderFeed() {
  renderOverviewFeed();
  if (!supabaseEnabled || !supabaseUser) {
    feedList.innerHTML = feedEmptyState("登入雲端帳號後即可查看社群動態", "離線模式不會連線到社群。");
    return;
  }
  if (feedState.error) {
    feedList.innerHTML = feedEmptyState("社群動態暫時無法載入", feedState.error);
    return;
  }
  if (feedState.loading && feedState.posts.length === 0) {
    feedList.innerHTML = feedEmptyState("載入中…", "正在取得最新動態。");
    return;
  }
  if (feedState.posts.length === 0) {
    feedList.innerHTML = feedState.scope === "following"
      ? feedEmptyState("你和好友還沒有分享任何動態", "加入好友，或先分享你自己的進度吧。")
      : feedEmptyState("目前還沒有社群動態", "完成第一個習慣後，分享你的進步吧。");
    return;
  }
  feedList.innerHTML = feedState.posts.map(renderPostHtml).join("");
}
function hasHabitNamed(name) {
  return appData.habits.some((habit) => habit.name.trim() === String(name || "").trim());
}
function renderPostHtml(post) {
  const name = post.name || post.handle || "使用者";
  const color = avatarColors.includes(post.color) ? post.color : "avatar-indigo";
  const menu = post.is_mine ? `<button class="delete-post" data-post-id="${escapeHtml(post.id)}" title="刪除貼文">刪除</button>` : "";
  const habit = post.habit && post.habit.name ? post.habit : null;
  let habitCard = "";
  if (habit) {
    const joined = hasHabitNamed(habit.name);
    const joinButton = post.is_mine ? "" : joined
      ? '<button class="join-habit joined" type="button" disabled>✓ 已在你的習慣裡</button>'
      : `<button class="join-habit" data-post-id="${escapeHtml(post.id)}" type="button">＋ 一起養成</button>`;
    habitCard = `<div class="post-habit"><div class="habit-icon ${["mint", "blue", "orange", "purple"].includes(habit.icon) ? habit.icon : "purple"}">✦</div><div class="post-habit-main"><strong>${escapeHtml(habit.name)}</strong><span>${escapeHtml(habit.frequency || "")}${habit.time ? ` · ${escapeHtml(habit.time)}` : ""}</span></div>${joinButton}</div>`;
  }
  return `<article class="post"><div class="post-head"><div class="avatar ${color}">${escapeHtml(name.slice(0, 1))}</div><div><strong>${escapeHtml(name)}${post.is_mine ? "（你）" : ""}</strong><span>${post.handle ? `@${escapeHtml(post.handle)} · ` : ""}${formatRelativeTime(post.created_at)}</span></div>${menu}</div><p>${escapeHtml(post.body)}</p>${habitCard}<div class="post-actions"><button class="like-btn${post.liked ? " liked" : ""}" data-post-id="${escapeHtml(post.id)}" aria-pressed="${post.liked}">${post.liked ? "♥" : "♡"} <span>${Number(post.like_count) || 0}</span></button></div></article>`;
}
// 總覽頁只放最新 3 則，點了直接到社群頁
function renderOverviewFeed() {
  const container = document.getElementById("overview-feed");
  if (!container) return;
  if (!supabaseEnabled || !supabaseUser) {
    container.innerHTML = '<div class="empty-state compact"><span>登入雲端帳號後，就能看到大家的習慣動態。</span></div>';
    return;
  }
  const posts = feedState.posts.slice(0, 3);
  container.innerHTML = posts.length
    ? posts.map((post) => {
      const name = post.name || post.handle || "使用者";
      const color = avatarColors.includes(post.color) ? post.color : "avatar-indigo";
      const summary = post.habit?.name ? `完成了「${post.habit.name}」` : post.body;
      return `<button class="overview-post" type="button" data-view-target="community"><span class="avatar ${color}">${escapeHtml(name.slice(0, 1))}</span><span class="overview-post-text"><strong>${escapeHtml(name)}</strong><span>${escapeHtml(summary)}</span></span><small>${formatRelativeTime(post.created_at)}</small></button>`;
    }).join("")
    : '<div class="empty-state compact"><span>還沒有人分享動態，完成習慣時勾選「分享到社群」吧。</span></div>';
}
// 打卡完成時分享：貼文附上習慣資訊，別人看到可以一鍵加入
function habitPayload(habit) {
  return {
      name: habit.name,
      icon: habit.icon || "purple",
      frequency: habit.frequency || "",
      frequencyType: habit.frequencyType || (habit.frequency === "每日" ? "daily" : "custom"),
      weekdays: habit.weekdays || [],
      customFrequency: habit.customFrequency || "",
      timeType: habit.timeType || (habit.startTime ? "range" : "all-day"),
      startTime: habit.startTime || null,
      endTime: habit.endTime || null,
      time: habit.time || ""
  };
}
async function insertPost(body, habit) {
  const { error } = await supabaseClient.from("habitly_posts").insert({
    user_id: supabaseUser.id,
    body,
    ...(habit ? { habit: habitPayload(habit) } : {})
  });
  return error;
}
async function shareHabitToFeed(habit, note) {
  if (!supabaseEnabled || !supabaseUser) return;
  const error = await insertPost((note || `今天完成了「${habit.name}」！`).slice(0, 500), habit);
  if (error) {
    window.alert(`紀錄已儲存，但分享失敗：${error.message}`);
    return;
  }
  await loadFeed();
}
function joinHabitFromPost(post) {
  const source = post?.habit;
  if (!source?.name) return;
  if (hasHabitNamed(source.name)) {
    window.alert("你已經有這個習慣了。");
    return;
  }
  const frequencyType = ["daily", "weekly", "custom"].includes(source.frequencyType) ? source.frequencyType : "custom";
  const habit = {
    id: `habit-${Date.now()}`,
    name: String(source.name).slice(0, 60),
    time: source.time || (source.timeType === "all-day" ? "整天" : ""),
    timeType: source.timeType === "range" ? "range" : "all-day",
    startTime: source.timeType === "range" ? source.startTime : null,
    endTime: source.timeType === "range" ? source.endTime : null,
    frequency: source.frequency || "每日",
    frequencyType,
    weekdays: Array.isArray(source.weekdays) ? source.weekdays.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6) : [],
    customFrequency: source.customFrequency || "",
    icon: ["mint", "blue", "orange", "purple"].includes(source.icon) ? source.icon : "purple",
    joinedFrom: post.handle || "",
    done: false
  };
  appData.habits.push(habit);
  if (frequencyType !== "custom") createAutomaticSchedules(habit);
  persistCurrentData();
  renderHabitViews();
  renderCalendar();
  applyProfile();
  renderFeed();
  window.alert(`已把「${habit.name}」加入你的習慣，一起加油！`);
}
async function loadFeed() {
  if (!supabaseEnabled || !supabaseUser) {
    renderFeed();
    return;
  }
  const scope = feedState.scope;
  feedState.loading = true;
  feedState.error = "";
  renderFeed();
  const { data, error } = await supabaseClient.rpc("get_habitly_feed", { scope, max_count: 50 });
  if (scope !== feedState.scope) return;
  feedState.loading = false;
  if (error) {
    console.warn("無法載入社群動態：", error.message);
    feedState.error = error.message;
  } else {
    feedState.posts = Array.isArray(data) ? data : [];
  }
  renderFeed();
}
document.querySelectorAll("[data-feed-scope]").forEach((tab) => tab.addEventListener("click", () => {
  document.querySelectorAll("[data-feed-scope]").forEach((item) => item.classList.toggle("selected", item === tab));
  feedState.scope = tab.dataset.feedScope;
  feedState.posts = [];
  loadFeed();
}));
feedList.addEventListener("click", async (event) => {
  if (!supabaseEnabled || !supabaseUser) return;
  const joinButton = event.target.closest(".join-habit[data-post-id]");
  if (joinButton) {
    joinHabitFromPost(feedState.posts.find((item) => item.id === joinButton.dataset.postId));
    return;
  }
  const likeButton = event.target.closest(".like-btn[data-post-id]");
  if (likeButton) {
    const post = feedState.posts.find((item) => item.id === likeButton.dataset.postId);
    if (!post || likeButton.disabled) return;
    likeButton.disabled = true;
    const wasLiked = Boolean(post.liked);
    post.liked = !wasLiked;
    post.like_count = Math.max(0, (Number(post.like_count) || 0) + (wasLiked ? -1 : 1));
    renderFeed();
    const { error } = wasLiked
      ? await supabaseClient.from("habitly_post_likes").delete().eq("post_id", post.id).eq("user_id", supabaseUser.id)
      : await supabaseClient.from("habitly_post_likes").insert({ post_id: post.id, user_id: supabaseUser.id });
    if (error) {
      post.liked = wasLiked;
      post.like_count = Math.max(0, (Number(post.like_count) || 0) + (wasLiked ? 1 : -1));
      renderFeed();
      window.alert(`按讚失敗：${error.message}`);
    }
    return;
  }
  const deleteButton = event.target.closest(".delete-post[data-post-id]");
  if (deleteButton) {
    if (!window.confirm("確定要刪除這則貼文嗎？")) return;
    const { data, error } = await supabaseClient.from("habitly_posts").delete().eq("id", deleteButton.dataset.postId).eq("user_id", supabaseUser.id).select("id");
    if (error || !data?.length) {
      window.alert(`刪除失敗：${error?.message || "沒有刪除權限，請確認已在 Supabase 執行最新的 SQL。"}`);
      return;
    }
    feedState.posts = feedState.posts.filter((item) => item.id !== deleteButton.dataset.postId);
    renderFeed();
  }
});
renderFeed();
document.getElementById("overview-feed").addEventListener("click", (event) => {
  if (!event.target.closest("[data-view-target]")) return;
  showView("community");
  loadFeed();
});

document.getElementById("logout").addEventListener("click", () => {
  if (supabaseEnabled) {
    supabaseClient.auth.signOut().then(({ error }) => {
      if (error) {
        window.alert(`登出失敗：${error.message}`);
        return;
      }
      // 清掉這台裝置上快取的帳號資料，下一位登入或註冊的人才不會看到前一位的習慣
      ["habitly-session", "habitly-app-data", "habitly-profile", "habitly-schedule", "habitly-schedule-times"].forEach((key) => localStorage.removeItem(key));
      window.location.reload();
    });
    return;
  }
  const currentHandle = localStorage.getItem("habitly-session");
  if (currentHandle && authAccounts[currentHandle]) {
    authAccounts[currentHandle].data = JSON.parse(JSON.stringify(appData));
    safeSetItem("habitly-accounts", JSON.stringify(authAccounts));
  }
  localStorage.removeItem("habitly-session");
  window.location.reload();
});
applyTheme();
applyLanguage();

// 彈出視窗：按 Esc 或點視窗外的背景都能關閉（沿用各視窗自己的關閉按鈕，確保清理邏輯一致）
function closeTopModal() {
  const openModals = [...document.querySelectorAll(".modal-backdrop.open")];
  const top = openModals[openModals.length - 1];
  if (!top) return false;
  const closeButton = top.querySelector(".close-modal");
  if (closeButton) closeButton.click();
  else top.classList.remove("open");
  return true;
}
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && closeTopModal()) event.preventDefault();
});
// 寫心得的視窗不用點背景關閉，避免手滑弄丟還沒儲存的筆記
document.querySelectorAll(".modal-backdrop:not(#reflection-modal)").forEach((backdrop) => {
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) closeTopModal();
  });
});

// 把每個視窗的叉叉、小標與標題包進固定在頂端的標題列
document.querySelectorAll(".modal-backdrop .modal").forEach((modal) => {
  const closeButton = modal.querySelector(":scope > .close-modal");
  if (!closeButton) return;
  const header = document.createElement("div");
  header.className = "modal-header";
  const text = document.createElement("div");
  text.className = "modal-header-text";
  let node = closeButton.nextElementSibling;
  while (node && (node.matches(".eyebrow") || node.matches("h2") || node.matches(".modal-heading-actions"))) {
    const next = node.nextElementSibling;
    text.appendChild(node);
    if (!node.matches(".eyebrow")) break;
    node = next;
  }
  header.append(text, closeButton);
  modal.prepend(header);
  modal.addEventListener("scroll", () => modal.classList.toggle("scrolled", modal.scrollTop > 4), { passive: true });
});
