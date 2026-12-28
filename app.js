// 不讓別的網站把 Habitly 嵌進框架裡，騙使用者點按鈕（點擊劫持）。
// GitHub Pages 不能設定 HTTP 標頭，CSP 的 frame-ancestors 放在 <meta> 裡也沒效，所以在這裡擋
if (window.top !== window.self) {
  document.documentElement.style.display = "none";
  try {
    window.top.location.replace(window.location.href);
  } catch {
    // 被別的網域嵌入時改不了外層網址，畫面維持隱藏
  }
}
// ───────────── 剛更新時，網頁和程式可能不是同一版 ─────────────
// 瀏覽器會把 index.html 留 10 分鐘，剛上新版時可能是舊網頁配新程式（或反過來）。
// 這個號碼要和 index.html 的三個 ?v= 一樣，改的時候四個一起改
const APP_VERSION = "2026122902";
const pageVersion = /[?&]v=(\w+)/.exec(document.currentScript?.src || "")?.[1] || "";
const openedUrl = window.location.href;
const VERSION_REFRESH_KEY = "habitly-version-refresh";
if (pageVersion && pageVersion !== APP_VERSION) {
  // 新程式要找的元素，舊網頁可能還沒有：先給一個不在畫面上的，少一塊也不會讓整個 App 停住
  const findById = document.getElementById.bind(document);
  const standIns = new Map();
  document.getElementById = (id) => {
    const found = findById(id);
    if (found) return found;
    if (!standIns.has(id)) {
      const standIn = Object.assign(document.createElement("div"), { options: [] });
      standIn.querySelector = (selector) => Element.prototype.querySelector.call(standIn, selector) || document.createElement("div");
      document.createElement("div").append(standIn);
      standIns.set(id, standIn);
    }
    return standIns.get(id);
  };
  refreshMixedVersion();
}
// 抓到同一版的檔案才重新整理，而且只做一次；沒有網路、太慢、已經開始操作就不重整，照常用，下次打開就是新的
async function refreshMixedVersion() {
  // 從信件或 Google 登入回來的網址只能用一次，這次先不重整
  if (/[?#&](access_token|refresh_token|token_hash|code|error|error_code|type|message)=/.test(openedUrl)) return;
  const mark = `${pageVersion}>${APP_VERSION}`;
  let touched = false;
  ["pointerdown", "keydown"].forEach((type) => window.addEventListener(type, () => { touched = true; }, { capture: true, once: true }));
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 8000);
  const fresh = async (url) => {
    const response = await fetch(url, { cache: "reload", signal: abort.signal });
    if (!response.ok) throw new Error(`${url} ${response.status}`);
    return response.text();
  };
  // 記不下來就不重整，才不會一直重整
  const remember = () => {
    localStorage.setItem(VERSION_REFRESH_KEY, JSON.stringify({ mark, at: Date.now() }));
    return JSON.parse(localStorage.getItem(VERSION_REFRESH_KEY)).mark === mark;
  };
  try {
    const last = JSON.parse(localStorage.getItem(VERSION_REFRESH_KEY) || "null");
    if (last && (last.mark === mark || Math.abs(Date.now() - last.at) < 10 * 60 * 1000)) return;
    const latest = /app\.js\?v=(\w+)/.exec(await fresh(window.location.pathname))?.[1];
    if (!latest) return;
    if (latest === pageVersion) {
      // 網頁已經是最新的，舊的是程式：把三個檔案重新抓一次
      if (!remember()) return;
      const [program] = await Promise.all(["app.js", "i18n.js", "styles.css"].map((file) => fresh(`${file}?v=${pageVersion}`)));
      if (!program.includes(`APP_VERSION = "${pageVersion}"`)) return;
    }
    if (touched || document.querySelector(".modal-backdrop.open") || !remember()) return;
    // 邀請、貼文連結開機時會從網址拿掉：放回去，重新整理後才接得上
    history.replaceState(history.state, "", openedUrl);
    window.location.reload();
  } catch (error) {
    console.warn("網頁和程式版本不同，這次先照常使用：", error?.message || error);
  } finally {
    clearTimeout(timer);
  }
}
// 程式都載好了才下載網路字型，載好才換上；抓不到就一直用手機內建的字，App 照常能用
const webFonts = document.getElementById("web-fonts");
if (webFonts?.dataset.href) webFonts.href = webFonts.dataset.href;
if (webFonts?.sheet) webFonts.media = "all";
else webFonts?.addEventListener("load", () => { webFonts.media = "all"; }, { once: true });
const pad = (value) => String(value).padStart(2, "0");

// ───────────── 動畫與提示訊息 ─────────────
// 系統開啟「減少動態效果」時，JS 觸發的動畫一律略過（CSS 的部分在 styles.css 處理）
const reducedMotion = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
// 選英文時把程式裡的中文句子翻成英文（i18n.js）；畫面上的文字會自動翻，這個只用在不會出現在畫面上的文字
const tr = (text) => (window.HabitlyI18n ? window.HabitlyI18n.t(text) : text);
const EASE_OUT = "cubic-bezier(.22, 1, .36, 1)";
function animateOnce(element, keyframes, options = {}) {
  if (!element || typeof element.animate !== "function" || reducedMotion.matches) return null;
  return element.animate(keyframes, { duration: 240, easing: EASE_OUT, ...options });
}
// 選取、按讚、打卡的小彈跳
function popElement(element, scale = 1.16) {
  return animateOnce(element, [{ transform: "scale(1)" }, { transform: `scale(${scale})`, offset: 0.4 }, { transform: "scale(1)" }], { duration: 360 });
}
// 欄位沒填好：左右輕輕晃一下，提示要改哪裡
function shakeElement(element) {
  return animateOnce(element, [{ transform: "translateX(0)" }, { transform: "translateX(-6px)" }, { transform: "translateX(5px)" }, { transform: "translateX(-3px)" }, { transform: "translateX(0)" }], { duration: 320, easing: "ease-out" });
}
// 新出現或換掉的內容：淡入並從 (dx, dy) 滑回原位
function slideIn(element, { dx = 0, dy = 6, duration = 260, delay = 0 } = {}) {
  return animateOnce(element, [{ opacity: 0, transform: `translate(${dx}px, ${dy}px)` }, { opacity: 1, transform: "none" }], { duration, delay, fill: delay ? "backwards" : "auto" });
}
// 依選項出現的欄位（星期、時段…）：顯示時從上方淡入，不是突然冒出來
// 貼文的愛心、留言、共同習慣圖示：和導覽列同一套線條，不用表情符號（各家手機長得不一樣）
const UI_ICONS = {
  chevron: '<path d="m7.5 10 4.5 4.5 4.5-4.5"/>',
  check: '<path class="check-line" d="m5.5 12.5 4.5 4.5 8.5-10"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M9.9 5.7A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-3 3.7M6.3 7.3A15.6 15.6 0 0 0 2.5 12S6 18.5 12 18.5a9.3 9.3 0 0 0 4.5-1.2"/><path d="M10 10a3 3 0 0 0 4.1 4.2M4 4l16 16"/>',
  heart: '<path d="M12 20.3C6.4 16.5 3 13.3 3 9.4A4.9 4.9 0 0 1 12 6.7a4.9 4.9 0 0 1 9 2.7c0 3.9-3.4 7.1-9 10.9z"/>',
  comment: '<path d="M20.5 11.5a8.3 8.3 0 0 1-12 7.5L3.5 20.5l1.5-4.8a8.3 8.3 0 1 1 15.5-4.2z"/>',
  person: '<circle cx="12" cy="9" r="3.2"/><path d="M6.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6"/>',
  people: '<circle cx="9" cy="9" r="3.2"/><path d="M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6"/><circle cx="17" cy="8" r="2.5"/><path d="M15.5 13.2c2.4-.3 4.4 1 5 3.8"/>'
};
function uiIcon(name) {
  return `<svg class="icon-svg" viewBox="0 0 24 24" aria-hidden="true">${UI_ICONS[name]}</svg>`;
}
function revealToggle(element, show) {
  const wasHidden = element.classList.contains("hidden");
  element.classList.toggle("hidden", !show);
  if (show && wasHidden) slideIn(element, { dy: -6, duration: 220 });
}
// 刪除的項目：淡出並把高度收起來，下面的內容順順地補上
function collapseElement(element) {
  const style = getComputedStyle(element);
  return animateOnce(element, [
    { opacity: 1, height: `${element.offsetHeight}px`, paddingTop: style.paddingTop, paddingBottom: style.paddingBottom, marginBottom: style.marginBottom, overflow: "hidden" },
    { opacity: 0, height: "0px", paddingTop: "0px", paddingBottom: "0px", marginBottom: "0px", overflow: "hidden" }
  ], { duration: 260, easing: "cubic-bezier(.4, 0, .2, 1)", fill: "forwards" });
}
// 數字變動時從舊值滾到新值（看不到的時候直接換）
const countFrames = new WeakMap();
function setCount(node, value) {
  if (!node) return;
  const target = Number(value) || 0;
  const from = Number(String(node.textContent).replace(/[^\d.-]/g, "")) || 0;
  cancelAnimationFrame(countFrames.get(node));
  if (from === target || reducedMotion.matches || !node.parentElement?.offsetParent) {
    node.textContent = target.toLocaleString();
    return;
  }
  const start = performance.now();
  const step = (now) => {
    // 第一個畫面的時間可能比 start 還早，進度要夾在 0～1，不然數字會短暫變成負的
    const progress = Math.max(0, Math.min(1, (now - start) / 600));
    node.textContent = Math.round(from + (target - from) * (1 - (1 - progress) ** 3)).toLocaleString();
    if (progress < 1) countFrames.set(node, requestAnimationFrame(step));
  };
  countFrames.set(node, requestAnimationFrame(step));
}
// iOS Safari 要有 touchstart 監聽，按鈕的 :active 按壓效果才會出現
document.addEventListener("touchstart", () => {}, { passive: true });
// 不讓頁面放大縮小：iPhone 的 Safari 會忽略 viewport 的 user-scalable，要擋兩指縮放的手勢事件；
// 電腦觸控板兩指縮放和 Ctrl＋滾輪會變成帶 ctrlKey 的 wheel 事件
["gesturestart", "gesturechange"].forEach((type) => document.addEventListener(type, (event) => event.preventDefault(), { passive: false }));
document.addEventListener("wheel", (event) => {
  if (event.ctrlKey) event.preventDefault();
}, { passive: false });

// 提示訊息：取代大部分的 alert，不會擋住操作；tone 是 success / error / info
const toastRegion = document.createElement("div");
toastRegion.className = "toast-region";
toastRegion.setAttribute("role", "status");
toastRegion.setAttribute("aria-live", "polite");
document.body.appendChild(toastRegion);
// 「還沒同步」的提示放在提示訊息區最上面，和其他提示疊在一起不會互相蓋住
const syncStatusBadge = document.getElementById("sync-status");
if (syncStatusBadge) toastRegion.prepend(syncStatusBadge);
const toastTimers = new WeakMap();
const toastClosers = new WeakMap();
function dismissToast(toast) {
  if (!toast.isConnected || toast.classList.contains("leaving")) return;
  clearTimeout(toastTimers.get(toast));
  toast.classList.add("leaving");
  setTimeout(() => toast.remove(), reducedMotion.matches ? 0 : 200);
  const onClose = toastClosers.get(toast);
  toastClosers.delete(toast);
  onClose?.();
}
// actions：提示裡的按鈕（例如「復原」），按了就執行並收起提示；onClose：提示收起時（不管怎麼收的）呼叫一次
// details：第二行的小字；group：同一組只留最新一則（連續打卡時不會疊好幾層蓋住畫面）
// 連按兩下時，第一下已經換了畫面，第二下會落在剛出現的東西上（視窗的背景或按鈕、後面的日曆…）。
// 換畫面後的短時間內，點在同一個位置的不算；點別的地方、用鍵盤按的照常
// 時間看手指真的按下和放開的時刻：很久以前按的不算，手機卡住時晚一點才處理到的第二下也擋得到
let lastPress = { x: 0, y: 0, at: -Infinity };
document.addEventListener("pointerdown", (event) => { lastPress = { x: event.clientX, y: event.clientY, at: event.timeStamp }; }, true);
document.addEventListener("pointerup", (event) => { lastPress.at = event.timeStamp; }, true);
function ignoreDoubleClick() {
  const { x, y, at } = lastPress;
  const ignore = (event) => {
    if (!event.detail || event.timeStamp - at > 500 || Math.hypot(event.clientX - x, event.clientY - y) > 24) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const types = ["mousedown", "click"];
  types.forEach((type) => document.addEventListener(type, ignore, true));
  setTimeout(() => types.forEach((type) => document.removeEventListener(type, ignore, true)), 1000);
}
function showToast(message, tone = "info", { actions = [], onClose, details = [], group = "" } = {}) {
  if (group) toastRegion.querySelectorAll(`.toast[data-group="${group}"]:not(.leaving)`).forEach(dismissToast);
  const toast = document.createElement("div");
  toast.className = `toast ${tone}`;
  if (group) toast.dataset.group = group;
  if (tone === "success" || tone === "error") {
    const icon = document.createElement("span");
    icon.className = "toast-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = tone === "success" ? "✓" : "!";
    toast.appendChild(icon);
  }
  const text = document.createElement("span");
  text.className = "toast-text";
  text.textContent = message;
  if (details.length) {
    const line = document.createElement("small");
    line.className = "toast-details";
    details.forEach((detail) => {
      const part = document.createElement("span");
      part.textContent = detail;
      line.appendChild(part);
    });
    text.appendChild(line);
  }
  toast.appendChild(text);
  if (actions.length) {
    toast.classList.add("has-actions");
    const bar = document.createElement("span");
    bar.className = "toast-actions";
    actions.forEach(({ label, onClick }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "toast-action";
      button.textContent = label;
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        onClick?.();
        dismissToast(toast);
      });
      bar.appendChild(button);
    });
    toast.appendChild(bar);
  }
  if (onClose) toastClosers.set(toast, onClose);
  toast.addEventListener("click", () => dismissToast(toast));
  toastRegion.appendChild(toast);
  // 同時最多留 3 則，舊的先收起來
  const active = [...toastRegion.querySelectorAll(".toast:not(.leaving)")];
  active.slice(0, Math.max(0, active.length - 3)).forEach(dismissToast);
  // 有按鈕的提示多留一下，讓人來得及按
  const duration = Math.min(7000, (tone === "error" ? 3800 : 2400) + String(message).length * 40 + (actions.length ? 2600 : 0));
  toastTimers.set(toast, setTimeout(() => dismissToast(toast), duration));
  return toast;
}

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
    avatar: "",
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
  settings: { notifications: true, sounds: true, theme: "light", weekStart: "星期一", language: "zh", autoShare: true }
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
// 從信件連結或 Google、Facebook 登入回來時，網址會帶著結果（type=recovery、錯誤代碼…）。
// 要在建立 Supabase client 之前先讀起來：client 一建立就會處理網址，成功時還會把登入資訊清掉。
function readAuthRedirect() {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const query = new URLSearchParams(window.location.search);
  const pick = (key) => hash.get(key) || query.get(key) || "";
  const authKeys = ["access_token", "refresh_token", "expires_in", "expires_at", "token_type", "provider_token", "provider_refresh_token", "token_hash", "type", "code", "error", "error_code", "error_description", "message"];
  return {
    type: pick("type"),
    tokenHash: query.get("token_hash") || "",
    error: pick("error"),
    errorCode: pick("error_code"),
    errorDescription: pick("error_description"),
    message: pick("message"),
    hasParams: [...hash.keys(), ...query.keys()].some((key) => authKeys.includes(key))
  };
}
const authRedirect = readAuthRedirect();
// 邀請連結 ?join=<共同習慣編號>&from=<邀請人 ID>：先記在這台裝置上，
// 註冊、點確認信、第三方登入回來之後都還找得到，登入完成再請對方確認要不要加入
// 從通知來的連結多帶一個 to：這則通知是給哪個帳號的（代碼，看不出是誰）。打開前要先比對（checkRecipient）
function recipientOf(value) {
  return /^[0-9a-f]{32}$/.test(value || "") ? value : "";
}
const PENDING_INVITE_KEY = "habitly-pending-invite";
const INVITE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
// user：這個邀請是哪個帳號的。沒有的是還沒登入就點了連結（或舊版存的），由接著登入的人接手（claimPendingInvite）。
// 別的帳號的不拿出來，也不刪：登入畫面和換成別人登入都看不到，本人回來還打得開
function readPendingInvite() {
  try {
    const invite = JSON.parse(localStorage.getItem(PENDING_INVITE_KEY) || "null");
    if (invite && isGroupId(invite.group) && Date.now() - Number(invite.at) < INVITE_MAX_AGE) return !invite.user || invite.user === supabaseUser?.id ? invite : null;
  } catch (error) {
    // 壞掉的紀錄直接丟掉
  }
  localStorage.removeItem(PENDING_INVITE_KEY);
  return null;
}
// 登入後馬上記下是誰的：還沒打開就換人登入，也不會跑到別人那裡。從通知來的要先比對過（admitPendingInvite），不能直接接手
function claimPendingInvite() {
  const invite = readPendingInvite();
  if (invite && !invite.user && !invite.to) safeSetItem(PENDING_INVITE_KEY, JSON.stringify({ ...invite, user: supabaseUser.id }));
}
function storePendingInvite(query, user = "", to = "") {
  const group = query.get("join");
  if (!isGroupId(group)) return false;
  safeSetItem(PENDING_INVITE_KEY, JSON.stringify({ group, from: cleanHandle(query.get("from")).slice(0, 30), at: Date.now(), ...(to ? { to } : user ? { user } : {}) }));
  return true;
}
// 個人頁連結 ?u=<ID>：一樣先記下來，登入後打開對方的個人頁
const PENDING_PROFILE_KEY = "habitly-pending-profile";
function readPendingProfile() {
  try {
    const target = JSON.parse(localStorage.getItem(PENDING_PROFILE_KEY) || "null");
    if (target && /^[a-z0-9._-]{1,30}$/.test(target.handle || "") && Date.now() - Number(target.at) < INVITE_MAX_AGE) return target;
  } catch (error) {
    // 壞掉的紀錄直接丟掉
  }
  localStorage.removeItem(PENDING_PROFILE_KEY);
  return null;
}
function storePendingProfile(handle, to = "") {
  if (!/^[a-z0-9._-]{1,30}$/.test(handle)) return false;
  safeSetItem(PENDING_PROFILE_KEY, JSON.stringify({ handle, at: Date.now(), ...(to ? { to } : {}) }));
  return true;
}
// 換到別的瀏覽器或裝置時，localStorage 帶不過去：把還沒處理的邀請、個人頁放回網址，讓對方那邊接著打開。
// 只放驗證過的編號和 ID，不會有任何登入資訊。openExternalBrowser=1 是 LINE 的參數，會直接改用手機的瀏覽器開
// googleWanted：在 IG、LINE 這類 App 裡按過 Google。網址多帶 login=google，換到瀏覽器後自動接著登入
let googleWanted = false;
function continueUrl() {
  const query = new URLSearchParams();
  // 網址只能帶一個收件代碼：照打開的順序，只放和第一個同一個收件人的
  const pending = [readPendingInvite(), readPendingProfile(), pendingPushTarget];
  const to = pending.find(Boolean)?.to || "";
  const [invite, target, push] = pending.map((item) => (item && (item.to || "") === to ? item : null));
  if (invite) {
    query.set("join", invite.group);
    if (invite.from) query.set("from", invite.from);
  }
  if (target) query.set("u", target.handle);
  if (push?.postId) {
    query.set("post", push.postId);
    if (push.comments) query.set("comments", "1");
  } else if (push?.list) {
    query.set("notifications", "1");
  }
  if (to) query.set("to", to);
  if (googleWanted) query.set("login", "google");
  query.set("openExternalBrowser", "1");
  return `${appUrl()}?${query}`;
}
// 註冊時也把邀請放進帳號資料：在別的裝置或瀏覽器點確認信，登入後還是接得回來（adoptAccountLink）
const ACCOUNT_LINK_FIELD = "pending_link";
const ACCOUNT_LINK_DONE_KEY = "habitly-account-link-done";
// 從通知來的不算：新帳號不可能是收件人，也還不確定是不是現在這個人的
const withoutRecipient = (item) => (item?.to ? null : item);
function pendingLinkTime() {
  return Math.max(Number(withoutRecipient(readPendingInvite())?.at) || 0, Number(withoutRecipient(readPendingProfile())?.at) || 0);
}
function pendingLinkForAccount() {
  const invite = withoutRecipient(readPendingInvite());
  const target = withoutRecipient(readPendingProfile());
  if (!invite && !target) return null;
  return {
    ...(invite ? { group: invite.group, from: invite.from || "" } : {}),
    ...(target ? { handle: target.handle } : {}),
    at: pendingLinkTime()
  };
}
// 帳號資料使用者自己改得動：格式不對、過期或時間在未來的都不用
function parseAccountLink(raw) {
  if (!isPlainObject(raw) || typeof raw.at !== "number" || !Number.isFinite(raw.at)) return null;
  const age = Date.now() - raw.at;
  if (age >= INVITE_MAX_AGE || age < -24 * 60 * 60 * 1000) return null;
  const handleOf = (value) => (typeof value === "string" && HANDLE_PATTERN.test(cleanHandle(value)) ? cleanHandle(value) : "");
  const group = typeof raw.group === "string" && isGroupId(raw.group) ? raw.group : "";
  const handle = handleOf(raw.handle);
  if (!group && !handle) return null;
  return { group, from: handleOf(raw.from), handle, at: Math.min(raw.at, Date.now()) };
}
// 登入後把帳號資料裡的邀請搬到這台裝置，再從帳號資料刪掉，下次登入才不會又跳出來
async function adoptAccountLink(user) {
  if (user?.user_metadata?.[ACCOUNT_LINK_FIELD] == null) return;
  // 這台裝置記得的帳號資料可能是舊的（別台裝置已經處理過了）：先向伺服器確認
  const { data, error } = await supabaseClient.auth.getUser();
  if (error || !supabaseUser || data?.user?.id !== supabaseUser.id) return;
  const raw = data.user.user_metadata?.[ACCOUNT_LINK_FIELD];
  if (raw == null) return;
  const link = parseAccountLink(raw);
  const mark = `${user.id}:${raw.at}`;
  // 這台裝置上有更新的邀請就用這台的；上次沒刪成功的也不再跳一次
  if (link && link.at > pendingLinkTime() && localStorage.getItem(ACCOUNT_LINK_DONE_KEY) !== mark) {
    if (link.group) safeSetItem(PENDING_INVITE_KEY, JSON.stringify({ group: link.group, from: link.from, at: link.at, user: user.id }));
    if (link.handle) safeSetItem(PENDING_PROFILE_KEY, JSON.stringify({ handle: link.handle, at: link.at }));
  }
  if (link) safeSetItem(ACCOUNT_LINK_DONE_KEY, mark);
  supabaseClient.auth.updateUser({ data: { [ACCOUNT_LINK_FIELD]: null } }).then(({ error: clearError }) => {
    if (clearError) console.warn("無法清掉帳號資料裡的邀請，下次登入再試：", clearError.message);
    else localStorage.removeItem(ACCOUNT_LINK_DONE_KEY);
  }).catch((clearError) => console.warn("無法清掉帳號資料裡的邀請，下次登入再試：", clearError));
}
// 點社群推播打開的連結：?post=<貼文編號>（&comments=1 展開留言）或 ?notifications=1，登入完成再打開
let pendingPushTarget = null;
function capturePushTarget(query, to = "") {
  if (isGroupId(query.get("post"))) pendingPushTarget = { postId: query.get("post"), comments: query.get("comments") === "1", to };
  else if (query.get("notifications") === "1") pendingPushTarget = { list: true, to };
}
(function captureInviteFromUrl() {
  const query = new URLSearchParams(window.location.search);
  if (!["join", "u", "post", "notifications", "openExternalBrowser", "to", "login"].some((key) => query.has(key))) return;
  if (supabaseEnabled) {
    // 一讀到就從網址拿掉（下面）：上一頁、重新整理或取消，都不會又被送去 Google
    googleWanted = query.get("login") === "google";
    const to = recipientOf(query.get("to"));
    capturePushTarget(query, to);
    storePendingInvite(query, "", to);
    storePendingProfile(cleanHandle(query.get("u")), to);
  }
  query.delete("join");
  query.delete("from");
  query.delete("u");
  query.delete("post");
  query.delete("comments");
  query.delete("notifications");
  query.delete("to");
  query.delete("login");
  query.delete("openExternalBrowser");
  const rest = query.toString();
  history.replaceState(history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
})();
// 沒有 Supabase 時是本機帳號模式：第三方登入、找回密碼、兩步驟驗證都用不到，畫面上一起藏起來
document.documentElement.classList.toggle("local-auth", !supabaseEnabled);
const supabaseClient = supabaseEnabled
  ? window.supabase.createClient(supabaseConfig.url, supabaseConfig.anonKey, { auth: { flowType: "implicit", detectSessionInUrl: true, persistSession: true } })
  : null;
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
// ───────────── 還沒同步的紀錄 ─────────────
// 每個分頁把自己還沒傳上雲端的資料存成一筆，key 是「帳號:分頁」。資料、它的比較基準（上次和雲端一致時的樣子）
// 和主人寫在同一筆裡，一次寫入，分頁之間不會互相蓋掉，也不會拿別的分頁的基準來比，把打卡誤認成使用者刪掉的。
// 傳上去就刪掉；最多留 30 天，每次開啟 App 都會清掉過期的（不論是誰的、有沒有登入）。
const UNSYNCED_PREFIX = "habitly-unsynced:";
const UNSYNCED_MAX_AGE = 30 * 24 * 60 * 60 * 1000;
const DISCARDED_KEY = "habitly-discarded";
const TAB_STARTED = Date.now();
const TAB_ID = `${TAB_STARTED.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
function readStoredJson(key, storage = localStorage) {
  try {
    const value = JSON.parse(storage.getItem(key) || "null");
    return isPlainObject(value) ? value : null;
  } catch {
    return null;
  }
}
// 登出時選了「放棄還沒同步的變更」的時間：在那之前開的分頁，手上還沒同步的變更都不算數
function discardedAt(userId) {
  const time = Number(readStoredJson(DISCARDED_KEY)?.[userId]) || 0;
  return time <= Date.now() ? time : 0;
}
function discardUnsynced(userId) {
  storedUnsynced().filter((record) => record.userId === userId).forEach(removeUnsynced);
  const marks = Object.entries(readStoredJson(DISCARDED_KEY) || {}).filter(([, time]) => Date.now() - time < UNSYNCED_MAX_AGE);
  safeSetItem(DISCARDED_KEY, JSON.stringify({ ...Object.fromEntries(marks), [userId]: Date.now() }));
}
// 存一筆。localStorage 滿了就改放這個分頁的 sessionStorage（重新整理還在，關掉分頁就沒了）；回傳存在哪裡，都存不進去回傳空字串
function storeUnsynced(key, record) {
  for (const [name, storage] of [["device", localStorage], ["tab", sessionStorage]]) {
    try {
      storage.setItem(key, record);
      if (name === "device") sessionStorage.removeItem(key);
      return name;
    } catch {
      // 空間不夠：換下一個地方
    }
  }
  return "";
}
function removeUnsynced(record) {
  // 讀完之後那個分頁又存了更新的內容：留著，下次再處理
  if (readStoredJson(record.key, record.storage)?.at === record.at) record.storage.removeItem(record.key);
}
// 這台裝置上留著的紀錄，舊的在前面；過期、放棄掉、讀不懂的直接刪掉
function storedUnsynced() {
  const records = new Map();
  [localStorage, sessionStorage].forEach((storage) => {
    Object.keys(storage).filter((key) => key.startsWith(UNSYNCED_PREFIX)).forEach((key) => {
      const record = readStoredJson(key, storage);
      const usable = isPlainObject(record?.data) && typeof record.userId === "string"
        && Date.now() - Number(record.at) < UNSYNCED_MAX_AGE && !(Number(record.since) <= discardedAt(record.userId));
      const other = records.get(key);
      if (!usable || (other && other.at >= record.at)) {
        storage.removeItem(key);
        return;
      }
      if (other) other.storage.removeItem(key);
      records.set(key, { ...record, key, storage, tab: key.slice(key.lastIndexOf(":") + 1) });
    });
  });
  return [...records.values()].sort((a, b) => a.at - b.at);
}
// 舊版 App 把資料、基準和「待同步」標記分開存，兩個分頁各寫各的時會對不起來。改成上面的格式，
// 基準一律當作不知道：合併時只會補上紀錄，不會把「這裡沒有」當成使用者刪掉的
function upgradeOldSync() {
  const owner = localStorage.getItem("habitly-sync-pending");
  const data = readStoredJson("habitly-app-data");
  const saved = readStoredJson("habitly-sync");
  const kept = readStoredJson("habitly-unsynced");
  ["habitly-sync-pending", "habitly-app-data", "habitly-sync", "habitly-unsynced"].forEach((key) => localStorage.removeItem(key));
  const now = Date.now();
  if (owner && data && data.schemaVersion === initialAppData.schemaVersion) {
    // 認不出是誰的：登入時再比對使用者 ID
    const unsure = saved?.userId !== owner && data.user?.id !== owner;
    storeUnsynced(`${UNSYNCED_PREFIX}${owner}:old-${now}`, JSON.stringify({ userId: owner, since: now, at: now, base: null, data, unsure }));
  }
  Object.entries(kept || {}).forEach(([userId, items]) => (Array.isArray(items) ? items : []).forEach((item, index) => {
    if (isPlainObject(item?.data)) storeUnsynced(`${UNSYNCED_PREFIX}${userId}:old-${now}-${index}`, JSON.stringify({ userId, since: item.at, at: item.at, base: item.base || null, data: item.data }));
  }));
}
if (supabaseEnabled) {
  upgradeOldSync();
  storedUnsynced();
}
// 雲端帳號的資料每次登入都從雲端讀，不留在這裡；只有本機帳號模式才用這個 key
function saveAppDataCopy() {
  if (!supabaseEnabled) safeSetItem("habitly-app-data", JSON.stringify(appData));
}
const appData = supabaseEnabled ? cloneData(initialAppData) : readObject("habitly-app-data", initialAppData);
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
saveAppDataCopy();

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
  saveAppDataCopy();
}
document.body.classList.toggle("authenticated", Boolean(sessionHandle && authAccounts[sessionHandle]));
// ───────────── 登入畫面 ─────────────
// 登入卡片有好幾個面板（登入、註冊、忘記密碼、兩步驟驗證…），一次只顯示一個；標題跟著面板換
const authPanelText = {
  loading: ["請稍候", "Habitly", "正在確認登入狀態…"],
  going: ["請稍候", "Habitly", ""],
  login: ["建立你的日常", "登入 Habitly", "登入後繼續管理你的習慣與日程。"],
  register: ["記錄習慣，和朋友一起養成", "建立 Habitly 帳號", "做完點一下就打卡，不用下載。要不要發到社群，你自己選。"],
  forgot: ["找回密碼", "忘記密碼了嗎？", "輸入註冊時用的 Email，我們會寄一封重設密碼的信給你。"],
  "forgot-sent": ["找回密碼", "請查看你的信箱", ""],
  "signup-sent": ["快完成了", "請到信箱確認", ""],
  mfa: ["兩步驟驗證", "輸入驗證碼", "打開你的驗證器 App，輸入 Habitly 的 6 位數驗證碼。"],
  recovery: ["重設密碼", "設定新密碼", "請輸入新的密碼，之後就用它登入。"],
  onboarding: ["最後一步", "建立你的個人檔案", "取一個暱稱和使用者 ID，朋友可以用 ID 找到你。"],
  "link-existing": ["連結帳號", "連結到原本的帳號", "輸入原本帳號的使用者 ID（或 Email）和密碼。"]
};
const SHARE_CHOICE_TEXT = "要不要發到社群，你自己選。";
const OAUTH_PROVIDERS = { google: "Google", facebook: "Facebook" };
const HANDLE_PATTERN = /^[a-z0-9._-]{1,30}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_OTP_TYPES = ["signup", "invite", "magiclink", "recovery", "email_change", "email"];
// recovery：從重設密碼的信回來，要先設定新密碼才能進 App（重新整理也記得）
const authState = {
  panel: "",
  recovery: authRedirect.type === "recovery" || sessionStorage.getItem("habitly-recovery") === "1",
  user: null,
  mfaFactors: [],
  lastEmail: "",
  // 剛才送出註冊時勾過已滿 18 歲：只有從確認信畫面按「改 Email」回來時才用
  signupAdult: false
};
if (authState.recovery) sessionStorage.setItem("habitly-recovery", "1");
// Supabase 後台開了哪些第三方登入（讀不到時照常顯示按鈕）
let authProviderSettings = null;

// 整個網站的寄信額度用完了，不是這個人按太多次
const MAIL_FULL_TEXT = "現在用的人比較多，信暫時寄不出去，請一個小時後再試。";
const MAIL_FAILED_TEXT = "信暫時寄不出去，請過一會兒再試一次。";
// Supabase 的錯誤訊息是英文，換成看得懂的中文；沒對應到的保留原文方便回報
const AUTH_ERROR_TEXT = {
  invalid_credentials: "帳號或密碼錯誤。",
  email_not_confirmed: "這個 Email 還沒完成驗證，請先到信箱點確認連結。",
  user_already_exists: "這個 Email 已經被其他帳號使用了。",
  email_exists: "這個 Email 已經被其他帳號使用了。",
  weak_password: "這組密碼不夠安全，請用至少 8 個字元，並避開常見的密碼。",
  same_password: "新密碼不能和目前的密碼一樣。",
  current_password_required: "請輸入目前密碼。",
  current_password_invalid: "目前密碼不正確。",
  over_email_send_rate_limit: MAIL_FULL_TEXT,
  over_request_rate_limit: "嘗試次數太多了，請稍後再試。",
  email_address_invalid: "這個 Email 無法使用，請換一個。",
  email_address_not_authorized: "網站的寄信服務還沒設定好，暫時沒辦法寄信到這個 Email。",
  signup_disabled: "目前暫停開放註冊。",
  email_provider_disabled: "目前不開放用 Email 註冊或登入。",
  provider_disabled: "這個登入方式還沒開放。",
  otp_expired: "這個信件連結已經失效或用過了，請重新寄一次。",
  mfa_verification_failed: "驗證碼不正確，請確認後再試一次。",
  mfa_challenge_expired: "驗證碼已過期，請輸入新的驗證碼。",
  mfa_verification_rejected: "這次驗證被拒絕，請稍後再試。",
  mfa_factor_not_found: "找不到這個驗證器，請重新整理後再試。",
  mfa_totp_enroll_not_enabled: "網站還沒開放兩步驟驗證。",
  mfa_totp_verify_not_enabled: "網站還沒開放兩步驟驗證。",
  too_many_enrolled_mfa_factors: "驗證器數量已達上限（10 個）。",
  insufficient_aal: "請先完成兩步驟驗證。",
  identity_already_exists: "這個帳號已經連結到另一個 Habitly 帳號了。",
  identity_not_found: "找不到要處理的連結帳號，請重新整理後再試。",
  single_identity_not_deletable: "這是你目前唯一的登入方式，不能解除連結。",
  email_conflict_identity_not_deletable: "解除後會讓帳號的 Email 和其他帳號衝突，所以不能解除這個連結。",
  manual_linking_disabled: "網站還沒開放連結其他帳號。",
  provider_email_needs_verification: "請先到第三方帳號驗證你的 Email，再回來登入。",
  session_not_found: "登入已過期，請重新登入。",
  session_expired: "登入已過期，請重新登入。",
  refresh_token_not_found: "登入已過期，請重新登入。",
  reauthentication_needed: "為了安全，請重新登入後再修改密碼。",
  user_banned: "這個帳號已被停用。",
  bad_oauth_callback: "第三方登入沒有完成，請再試一次。",
  bad_oauth_state: "第三方登入沒有完成，請再試一次。"
};
// 新密碼的規定：註冊、重設、更改或設定密碼時檢查。登入不檢查，以前設的短密碼照樣能用。
// 後台的最短長度（AUTH_SETUP.md 第 3 節）不能比這裡長，否則會被伺服器退回
const PASSWORD_MIN_LENGTH = 8;
// 公開的常見密碼清單（SecLists）裡 8 個字元以上、最常見的 200 個。整組比對，不分大小寫，所以都用小寫
const COMMON_PASSWORDS = new Set(`
  12345678 123456789 password aa123456 1234567890 pass@123 admin123 12345678910 p@ssw0rd aa@123456 admintelecom admin@123 abcd1234 qwerty123 abcd@1234
  pass@1234 11223344 87654321 987654321 123123123 1q2w3e4r aa112233 12341234 qwertyuiop password@123 aboy1234 demo@123 1q2w3e4r5t admin1234 asdf1234
  guru123456 welcome@123 password1 123456789a kapler123 administrator 1122334455 test@123 qwer1234 asdfghjkl global123@ 10203040 1234qwer india@123
  abcd@123 1qaz2wsx 12345678a aa123123 12344321 123456aa@ 1234abcd admin123456 12121212 abc12345 abc@1234 admin12345 12345678900 aa123456789 12345678901
  q1w2e3r4 password123 heslo1234 22446688 vodafone bismillah a123456789 user1234 1234567891 1234512345 adminisp 1234567899 p@$$w0rd aa12345678 passw0rd
  adminadmin qwerty12345 gvt12345 minecraft pakistan welcome1 theworldinyourhand aabb1122 a1b2c3d4 abc@12345 aa102030 pass@12345 aa@12345 lol123456
  147258369 123456aa aa@1234567 admin@1234 1234554321 12qwaszx a12345678 qwer4321 a1234567 qwerty@123 12345679 ab123456 aa@123456789 abcd1234@ 123qweasd
  pakistan123 a123456a qwerty1234 1234567a abc123456 turktelekom test1234 123456788 contraseña 1qazxsw2 password@1 qwerty123456 11112222 aaaa1111
  q1w2e3r4t5 azerty123 aa1234567 changeme 12345678@ p@55w0rd asd12345 zxcvbnm123 123admin iloveyou target123 qwerty123! qwerty1! q1w2e3r4t5y6 football
  princess sunshine qwerty12 computer baseball superman dearbook 111222tianya 1qaz2wsx3edc qwerty1? 789456123 qwerty123? michelle liverpool starwars
  jennifer trustno1 jonathan basketball cambiami chocolate internet asdfasdf blink182 whatever g_czechout indya123 samantha alexander qazwsxedc jordan23
  qq123456 123456123 babygirl butterfly 123654789 benjamin myspace1 facebook hello123 eliska81 123meklozed aa123456@ ar123455 1029384756 jimjim30
  cindylee1 azertyuiop kumar@123 flores123 123mudar 868689849 motorola undefined 2402301978 adam2312 aa195043 zaq12wsx 123456a@ mm123456 1a2b3c4d
  senha123 12345qwert corvette maverick steelers mercedes bigdaddy
`.trim().split(/\s+/));
function passwordTooShort(password) {
  return [...password].length < PASSWORD_MIN_LENGTH;
}
// 太常見，或整組都是同一個字元（例如 11111111）
function passwordTooCommon(password) {
  const lower = password.toLowerCase();
  return COMMON_PASSWORDS.has(lower) || new Set(lower).size === 1;
}
// 伺服器只收 72 位元組以內的密碼（中文一個字算 3，表情符號算 4），超過會被退回
function passwordTooLong(password) {
  return new TextEncoder().encode(password).length > 72;
}
const LONG_PASSWORD_TEXT = "密碼太長，請縮短一點。";
const COMMON_PASSWORD_TEXT = "這組密碼太常見，很容易被猜到，請換一組。";
// 連不上網路時，瀏覽器丟出來的是英文，而且每一家寫法不同
const OFFLINE_TEXT = "連不上伺服器，請檢查網路後再試。";
function isNetworkError(error) {
  return /failed to fetch|networkerror|load failed|network connection|internet connection/i.test(String(error?.message || error || ""));
}
function authErrorMessage(error, fallback = "發生錯誤，請稍後再試。") {
  if (!error) return fallback;
  const code = error.code || error.error_code;
  const message = String(error.message || error || "");
  // 同一個人連續要信，要等幾秒才能再寄：和額度用完是同一個錯誤代碼，只有文字不同
  if (/only request this (after|once)/i.test(message)) return "寄信次數太多了，請過一段時間再試。";
  if (/error sending\b.*mail/i.test(message)) return MAIL_FAILED_TEXT;
  if (/email rate limit/i.test(message)) return MAIL_FULL_TEXT;
  if (code && AUTH_ERROR_TEXT[code]) return AUTH_ERROR_TEXT[code];
  if (/invalid login credentials/i.test(message)) return AUTH_ERROR_TEXT.invalid_credentials;
  if (/email not confirmed/i.test(message)) return AUTH_ERROR_TEXT.email_not_confirmed;
  if (/already (been )?registered/i.test(message)) return AUTH_ERROR_TEXT.user_already_exists;
  if (/rate limit|too many/i.test(message)) return AUTH_ERROR_TEXT.over_request_rate_limit;
  if (/aal2/i.test(message)) return AUTH_ERROR_TEXT.insufficient_aal;
  if (isNetworkError(message)) return OFFLINE_TEXT;
  return message ? `${fallback}（${message}）` : fallback;
}
// 註冊的確認信寄不出去：第一次來的人要知道不是自己的錯，也知道什麼時候再試
function signupErrorMessage(error, fallback) {
  const message = authErrorMessage(error, fallback);
  if (message === MAIL_FULL_TEXT) return "現在註冊的人比較多，確認信暫時寄不出去，請一個小時後再試。";
  if (message === MAIL_FAILED_TEXT) return "確認信暫時寄不出去，請過一會兒再試一次。";
  return message;
}
function isInsufficientAal(error) {
  return error?.code === "insufficient_aal" || /aal2/i.test(String(error?.message || ""));
}
// 從第三方或信件連結回來時，網址上的錯誤代碼
function describeRedirectError(redirect) {
  if (!redirect.error && !redirect.errorCode) return "";
  if (redirect.errorCode && AUTH_ERROR_TEXT[redirect.errorCode]) return AUTH_ERROR_TEXT[redirect.errorCode];
  const description = redirect.errorDescription || "";
  if (redirect.error === "access_denied" && !redirect.errorCode) return "已取消登入。";
  if (/email/i.test(description) && /provider|external/i.test(description)) return "沒辦法從這個帳號取得 Email，請確認帳號有設定 Email，或改用其他方式登入。";
  return `登入沒有完成，請再試一次。（${description || redirect.errorCode || redirect.error}）`;
}
function clearAuthRedirectFromUrl() {
  if (authRedirect.hasParams || window.location.href.endsWith("#")) history.replaceState(history.state, "", window.location.pathname);
}

// 舊雲端帳號用「使用者 ID@系統網域」當登入 Email，這些地址收不到信。
// 以前用 habitly.app（不是我們的網域），現在改用自己網域底下不收信的 users.habitlyclub.com
const LEGACY_EMAIL_DOMAIN = "users.habitlyclub.com";
const OLD_LEGACY_EMAIL_DOMAIN = "habitly.app";
function isLegacyEmail(email) {
  return /@(users\.habitlyclub\.com|habitly\.app)$/i.test(String(email || "").trim());
}
function isInvalidCredentials(error) {
  return error?.code === "invalid_credentials" || /invalid login credentials/i.test(error?.message || "");
}
function cleanHandle(value) {
  return String(value || "").replace(/^@+/, "").trim().toLowerCase();
}
// 信件和第三方登入要回到的網址：正式網站是 habitlyclub.com 的根目錄，本機測試是 localhost
function appUrl() {
  return `${window.location.origin}${window.location.pathname.replace(/index\.html$/, "")}`;
}
const canAutoFocus = () => Boolean(window.matchMedia?.("(hover: hover) and (pointer: fine)").matches);
const coarsePointer = () => Boolean(window.matchMedia?.("(pointer: coarse)").matches);
const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

function providerEnabled(provider) {
  return !authProviderSettings || authProviderSettings[provider] === true;
}
function oauthAvailable() {
  return supabaseEnabled && Object.keys(OAUTH_PROVIDERS).some(providerEnabled);
}
// 在 LINE、IG 這類 App 裡只留 Google：按了會先換到瀏覽器（openBrowserForGoogle）
function updateOauthBlock() {
  const entry = authState.panel === "login" || authState.panel === "register";
  const inApp = inAppBrowser();
  document.getElementById("oauth-block").classList.toggle("hidden", !entry || !(inApp ? supabaseEnabled && providerEnabled("google") : oauthAvailable()));
  document.querySelectorAll("[data-oauth-provider]").forEach((button) => button.classList.toggle("hidden", !providerEnabled(button.dataset.oauthProvider) || (inApp && button.dataset.oauthProvider !== "google")));
  document.getElementById("oauth-hint").classList.toggle("hidden", !inApp || !browserSteps.classList.contains("hidden"));
}
function applyProviderAvailability() {
  document.querySelectorAll("[data-provider-row]").forEach((row) => row.classList.toggle("hidden", !providerEnabled(row.dataset.providerRow)));
  updateOauthBlock();
}
// ───────────── 在其他 App 裡用 Google 登入 ─────────────
// Google 不允許在 App 的內建瀏覽器裡登入，所以先換到手機的瀏覽器，到了那邊再自動接著登入。
// 換不過去就在按鈕下面顯示步驟
const browserSteps = document.getElementById("browser-steps");
const googleButton = document.querySelector('[data-oauth-provider="google"]');
const HANDOFF_WAIT = 2000;
const HANDOFF_WAIT_ASKING = 8000;
let handingOff = false;
// 從 App 的選單「用瀏覽器開啟」時，用的是目前的網址：把邀請、要不要接著登入放回網址上，換過去才不會弄丟
function keepLinksInUrl() {
  const entry = authState.panel === "login" || authState.panel === "register";
  if (inAppBrowser() && entry && supabaseEnabled) history.replaceState(history.state, "", continueUrl());
}
// 每種 App 換到瀏覽器的網址（2026-12-28 用 iPhone 實際試過 Instagram、Threads、Facebook）。沒有辦法的回傳空字串
function browserHandoffUrl(url) {
  const agent = navigator.userAgent;
  // LINE 的官方參數：openExternalBrowser=1（continueUrl 已經加了）
  if (inAppBrowserKind() === "line") return url;
  if (isAndroidDevice()) {
    const { protocol, host, pathname, search } = new URL(url);
    return `intent://${host}${pathname}${search}#Intent;scheme=${protocol.slice(0, -1)};package=com.android.chrome;end`;
  }
  if (!isIOSDevice()) return "";
  // Threads 的代號是 Barcelona
  if (/Barcelona/i.test(agent)) return `barcelona://extbrowser/?url=${encodeURIComponent(url)}`;
  if (/Instagram/i.test(agent)) return `instagram://extbrowser/?url=${encodeURIComponent(url)}`;
  return `x-safari-${url}`;
}
function setHandingOff(busy) {
  handingOff = busy;
  googleButton.setAttribute("aria-busy", String(busy));
  googleButton.querySelector(".spinner")?.remove();
  if (busy) googleButton.insertAdjacentHTML("afterbegin", '<span class="spinner" aria-hidden="true"></span>');
  googleButton.querySelector("span:not(.spinner)").textContent = busy ? "正在打開瀏覽器…" : "使用 Google 繼續";
}
function showBrowserSteps() {
  const dots = '<svg class="dots" viewBox="0 0 18 18" role="img" aria-label="⋯"><circle cx="3.5" cy="9" r="1.7"/><circle cx="9" cy="9" r="1.7"/><circle cx="14.5" cy="9" r="1.7"/></svg>';
  // 「⋯」用小圖：英文字型會把它畫在字的底部，看起來像「…」
  document.getElementById("browser-step-menu").innerHTML = escapeHtml(tr("點畫面角落的「⋯」")).replace(/「?⋯」?/, (mark) => `<span class="nb">${mark.replace("⋯", dots)}</span>`);
  browserSteps.classList.remove("hidden");
  updateOauthBlock();
  browserSteps.focus({ preventScroll: true });
  browserSteps.scrollIntoView({ block: "nearest" });
}
function openBrowserForGoogle() {
  if (handingOff) return;
  googleWanted = true;
  const url = continueUrl();
  history.replaceState(history.state, "", url);
  const target = browserHandoffUrl(url);
  if (!target) {
    showBrowserSteps();
    return;
  }
  setHandingOff(true);
  const link = document.createElement("a");
  link.href = target;
  link.hidden = true;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // 畫面被蓋掉就是換過去了。只是失去焦點的話，可能正在問要不要打開，多等一下
  let started = Date.now();
  let left = false;
  let asking = false;
  const watch = (event) => {
    if (document.hidden) left = true;
    if (event.type === "blur") asking = true;
    if (event.type === "focus" && asking) {
      // 剛回答完：再等一下，看有沒有真的換過去
      asking = false;
      started = Date.now();
    }
  };
  const events = [[document, "visibilitychange"], [window, "blur"], [window, "focus"]];
  events.forEach(([target, type]) => target.addEventListener(type, watch));
  const timer = setInterval(() => {
    if (document.hidden) left = true;
    if (left ? document.hidden : Date.now() - started < (asking ? HANDOFF_WAIT_ASKING : HANDOFF_WAIT)) return;
    clearInterval(timer);
    events.forEach(([target, type]) => target.removeEventListener(type, watch));
    setHandingOff(false);
    // 換過去又回來的，按鈕恢復原樣就好；等的時候已經改用 Email 登入的也不用再顯示
    if (!left && !document.getElementById("oauth-block").classList.contains("hidden")) showBrowserSteps();
  }, 250);
}
document.getElementById("webview-copy").addEventListener("click", async () => {
  const input = document.getElementById("webview-link");
  const url = continueUrl();
  if (await copyText(url)) {
    showToast(isAndroidDevice() ? "連結已複製，打開 Chrome 貼上就可以了。" : "連結已複製，打開 Safari 貼上就可以了。", "success");
    return;
  }
  input.value = url;
  input.classList.remove("hidden");
  input.select();
  showToast("請長按連結手動複製。");
});
function signInWithProvider(provider) {
  const options = { redirectTo: appUrl() };
  if (provider === "google") options.queryParams = { prompt: "select_account" };
  return supabaseClient.auth.signInWithOAuth({ provider, options });
}
// 從 App 換到瀏覽器後，自動接著到 Google。去過一次就記著：按上一頁回來時停在登入頁，不從介紹重新開始
const GOOGLE_TRIED_KEY = "habitly-google-tried";
async function goToGoogle() {
  googleWanted = false;
  try {
    sessionStorage.setItem(GOOGLE_TRIED_KEY, "1");
  } catch {
    // 記不住也沒關係，只是回來時會先看到介紹
  }
  showAuthPanel("going");
  const { error } = await signInWithProvider("google").catch((failure) => ({ error: failure }));
  if (error) {
    leaveGoing();
    showToast(authErrorMessage(error, "沒辦法用 Google 登入，請稍後再試。"), "error");
    return;
  }
  // 網路太慢、一直沒過去：回到登入頁，還能再按一次或改用 Email
  setTimeout(leaveGoing, 10000);
}
function leaveGoing() {
  if (authState.panel === "going") showEntryPanel();
}

// 公開的 /auth/v1/settings 會列出後台開了哪些登入方式；還沒開的就不顯示按鈕，免得按了跳到錯誤頁
async function loadAuthProviderSettings() {
  try {
    const response = await fetch(`${supabaseConfig.url.replace(/\/+$/, "")}/auth/v1/settings`, { headers: { apikey: supabaseConfig.anonKey } });
    if (!response.ok) return;
    const data = await response.json();
    if (data?.external && typeof data.external === "object") authProviderSettings = data.external;
  } catch (error) {
    console.warn("無法讀取登入方式設定：", error);
    return;
  }
  applyProviderAvailability();
}

function showAuthPanel(name, { subtitle, inviteFirst = false } = {}) {
  const [eyebrow, title, defaultSubtitle] = authPanelText[name] || authPanelText.login;
  const changed = authState.panel !== name;
  authState.panel = name;
  document.getElementById("auth-eyebrow").textContent = eyebrow;
  document.getElementById("auth-title").textContent = title;
  // 介紹已經說過 Habitly 是什麼，註冊標題下面只留最多人擔心的那一句
  const note = subtitle ?? (name === "register" && authScreen.classList.contains("with-intro") ? SHARE_CHOICE_TEXT : "");
  document.getElementById("auth-subtitle").textContent = note || defaultSubtitle;
  let shown = null;
  document.querySelectorAll("[data-auth-panel]").forEach((panel) => {
    const active = panel.dataset.authPanel === name;
    panel.classList.toggle("hidden", !active);
    if (active) shown = panel;
  });
  const entry = name === "login" || name === "register";
  updateOauthBlock();
  keepLinksInUrl();
  document.getElementById("auth-footer").classList.toggle("hidden", !entry);
  const card = document.querySelector(".auth-card");
  if (entry) card.dataset.entry = name;
  else delete card.dataset.entry;
  card.toggleAttribute("data-going", name === "going");
  // 這次要特別說明的事（登入過期、這台裝置有本機資料…），有介紹或邀請時也要看得到
  card.toggleAttribute("data-note", Boolean(note));
  // 等確認信時點了邀請連結：先看到邀請，收信的提醒放在下面
  card.toggleAttribute("data-invite-first", inviteFirst);
  // 手機還停在介紹時跳到別的步驟：介紹要讓開
  if (name !== "register") authScreen.classList.remove("intro-open");
  if (authScreen.classList.contains("with-intro")) queueBackSync();
  const switchTop = document.getElementById("auth-switch-top");
  switchTop.classList.toggle("hidden", !entry);
  switchTop.textContent = name === "register" ? "登入" : "註冊";
  document.getElementById("toggle-auth").textContent = name === "register" ? "已經有帳號？登入" : "還沒有帳號？註冊";
  // 每次打開註冊或建立個人檔案，都要重新確認已滿 18 歲
  if (changed || name === "onboarding") document.querySelectorAll("[data-age-check]").forEach((input) => { input.checked = false; });
  if (!changed) return;
  document.querySelectorAll(".auth-error").forEach((node) => { node.textContent = ""; });
  if (name === "loading" || name === "going") return;
  slideIn(shown, { dy: 8, duration: 240 });
  if (entry && !document.getElementById("oauth-block").classList.contains("hidden")) slideIn(document.getElementById("oauth-block"), { dy: 8, duration: 240 });
  if (canAutoFocus()) shown?.querySelector("input:not([type='hidden']), select")?.focus({ preventScroll: true });
}
const AGE_CHECK_TEXT = "Habitly 只開放給滿 18 歲的人使用，請先勾選確認。";
// 註冊時已經確認過的記號，存在帳號資料（user_metadata）裡
const ADULT_FIELD = "adult_confirmed";
// 這個使用者 ID 是系統取的：點了確認信才發現有人用了，就直接換一個，不用打擾他
const AUTO_HANDLE_FIELD = "handle_auto";
// 表單錯誤顯示在按鈕上方，有指定欄位時輕晃並把游標移過去
function setAuthError(id, message, field) {
  document.getElementById(id).textContent = message;
  if (!message) return;
  if (field) {
    shakeElement(field.closest(".handle-input") || field);
    field.focus({ preventScroll: true });
  } else {
    shakeElement(document.getElementById(id));
  }
}
function setBusy(button, busy) {
  if (!button) return;
  button.disabled = busy;
  button.classList.toggle("is-busy", busy);
  button.setAttribute("aria-busy", busy ? "true" : "false");
}
// 重新寄信要等 60 秒（Supabase 本來就有限制），按鈕上倒數給使用者看
const cooldownTimers = new WeakMap();
function startCooldown(button, seconds = 60) {
  const label = button.dataset.label || button.textContent;
  button.dataset.label = label;
  const until = Date.now() + seconds * 1000;
  clearInterval(cooldownTimers.get(button));
  const tick = () => {
    const left = Math.ceil((until - Date.now()) / 1000);
    if (left <= 0) {
      clearInterval(cooldownTimers.get(button));
      button.disabled = false;
      button.textContent = label;
      return;
    }
    button.disabled = true;
    button.textContent = `${label}（${left} 秒）`;
  };
  tick();
  cooldownTimers.set(button, setInterval(tick, 1000));
}
// 本機舊帳號搬到雲端：登入時密碼對得上，就帶著資料去註冊；只有用同一個 Email 註冊成功才會匯入
function readLocalImport(user) {
  try {
    const pending = JSON.parse(localStorage.getItem("habitly-local-import") || "null");
    const account = pending?.handle ? authAccounts[pending.handle] : null;
    if (!account?.data) return null;
    if (user && String(pending.email || "") !== String(user.email || "").toLowerCase()) return null;
    return { handle: pending.handle, email: pending.email || "", data: account.data };
  } catch {
    localStorage.removeItem("habitly-local-import");
    return null;
  }
}
function offerLocalImport(handle, account) {
  safeSetItem("habitly-local-import", JSON.stringify({ handle }));
  document.getElementById("register-name").value = account.data?.user?.name || "";
  document.getElementById("register-handle").value = handle;
  showHandleHint("register");
  document.getElementById("register-email").value = "";
  document.getElementById("register-password").value = "";
  showAuthPanel("register", { subtitle: "這台裝置上有這個 ID 的本機資料。用 Email 建立雲端帳號後，習慣和紀錄會一起帶過去。" });
  document.getElementById("register-email").focus({ preventScroll: true });
}

if (supabaseEnabled) {
  const loginHandle = document.getElementById("login-handle");
  loginHandle.placeholder = "you@example.com 或 anlin";
  loginHandle.setAttribute("inputmode", "email");
}
document.getElementById("auth-switch-top").addEventListener("click", () => document.getElementById("toggle-auth").click());
document.getElementById("toggle-auth").addEventListener("click", () => {
  ignoreDoubleClick();
  // 自己切換到註冊時，就不是在搬本機資料了
  localStorage.removeItem("habitly-local-import");
  showAuthPanel(authState.panel === "register" ? "login" : "register");
});
document.querySelectorAll("[data-auth-go]").forEach((button) => {
  button.addEventListener("click", () => {
    const target = button.dataset.authGo;
    if (target === "forgot") {
      const typed = document.getElementById("login-handle").value.trim();
      if (EMAIL_PATTERN.test(typed)) document.getElementById("forgot-email").value = typed;
    }
    if (target === "link-existing") {
      const label = OAUTH_PROVIDERS[pendingOAuthProvider(authState.user)] || "第三方帳號";
      document.getElementById("link-existing-note").textContent = `你剛剛用 ${label} 登入，但它還沒連結到任何 Habitly 帳號。確認原本帳號的密碼後，剛剛自動建立的空帳號會刪掉，${label} 改成連結到原本的帳號，之後按「使用 ${label} 繼續」就會直接進到原本的帳號。`;
    }
    // 在收信畫面按「登入」：不再提醒收信，Email 幫他填好
    if (target === "login" && authState.panel === "signup-sent") {
      forgetSignupSent();
      document.getElementById("login-handle").value = authState.lastEmail;
    }
    showAuthPanel(target);
  });
});
document.querySelectorAll("[data-auth-signout]").forEach((button) => button.addEventListener("click", () => {
  if (authState.user) removeFeedbackDraft(authState.user.id);
  signOutToLogin();
}));
// 系統幫新朋友取的使用者 ID：暱稱裡的英文和數字（最多 12 個，小手機的欄位才看得到全部），加 6 位隨機數字。不用 Email，因為 ID 是公開的
function handleDigits() {
  return String(100000 + (window.crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
}
function suggestHandle(name, digits = handleDigits()) {
  const letters = String(name || "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12);
  return `${letters.length >= 3 ? letters : "habit"}${digits}`;
}
// 欄位裡還是系統取的那個，就是還沒自己改過
function isAutoHandle(input) {
  return Boolean(input.value) && input.value === input.dataset.auto;
}
// form 是 register 或 onboarding。空白，或還是系統取的才帶入；自己取的不動
function fillAutoHandle(form) {
  const name = document.getElementById(`${form}-name`).value.trim();
  const input = document.getElementById(`${form}-handle`);
  if (!name || (input.value && !isAutoHandle(input))) return;
  input.dataset.digits ||= handleDigits();
  input.value = suggestHandle(name, input.dataset.digits);
  input.dataset.auto = input.value;
  showHandleHint(form);
}
function showHandleHint(form, wrongText = false) {
  document.getElementById(`${form}-handle-hint`).textContent = wrongText
    ? "只能用英文、數字和 . _ -"
    : `${isAutoHandle(document.getElementById(`${form}-handle`)) ? "已經幫你取好，也可以自己改。" : ""}註冊後不能更改，朋友會用它找到你。`;
}
["register", "onboarding"].forEach((form) => {
  const input = document.getElementById(`${form}-handle`);
  const clean = () => {
    const typed = input.value.normalize("NFKC").replace(/^@+/, "").toLowerCase();
    const allowed = typed.replace(/[^a-z0-9._-]/g, "");
    if (input.value !== allowed) input.value = allowed;
    // 全選著系統取的 ID 時用注音打字，會整個被換掉又清空：放回來，仍然全選
    if (typed && !allowed && input.dataset.auto) {
      input.value = input.dataset.auto;
      input.select();
    }
    showHandleHint(form, typed !== allowed);
  };
  // 注音這類輸入法還在組字時先不要動，組完再清，不然字會打不出來又不知道原因
  input.addEventListener("input", (event) => {
    if (!event.isComposing) clean();
  });
  input.addEventListener("compositionend", clean);
  // 還是系統取的那個：第一次點進來就全選，直接打字就能換成自己的。已經在欄位裡再點一次，才是放游標改一部分
  const selectAuto = () => {
    if (isAutoHandle(input)) input.select();
  };
  let pointed = false;
  let entered = false;
  input.addEventListener("pointerdown", (event) => { pointed = event.pointerType === "mouse"; });
  input.addEventListener("focus", () => {
    entered = true;
    // 用滑鼠的等放開再選，才能拖曳選一部分。手指點、Tab 或手機鍵盤的「下一個」進來就現在選
    if (!pointed) selectAuto();
  });
  input.addEventListener("click", () => {
    // 瀏覽器放游標時會取消全選，再選一次；用拖曳選了一部分的不動
    if (entered && input.selectionStart === input.selectionEnd) selectAuto();
    pointed = false;
    entered = false;
  });
  input.addEventListener("blur", () => {
    pointed = false;
    entered = false;
  });
  document.getElementById(`${form}-name`).addEventListener("change", () => fillAutoHandle(form));
});
// 驗證碼只留數字；登入時輸入滿 6 碼就直接送出
["mfa-code", "mfa-enroll-code"].forEach((id) => {
  document.getElementById(id).addEventListener("input", (event) => {
    event.target.value = event.target.value.replace(/\D/g, "").slice(0, 6);
    if (id === "mfa-code" && event.target.value.length === 6) {
      const form = document.getElementById("mfa-form");
      if (form.requestSubmit) form.requestSubmit();
      else form.dispatchEvent(new Event("submit", { cancelable: true }));
    }
  });
});
document.querySelectorAll("[data-oauth-provider]").forEach((button) => {
  button.addEventListener("click", async () => {
    const provider = button.dataset.oauthProvider;
    // 內建瀏覽器按 Google 只會看到 Google 的錯誤頁：先換到手機的瀏覽器
    if (provider === "google" && inAppBrowser()) {
      openBrowserForGoogle();
      return;
    }
    setBusy(button, true);
    const { error } = await signInWithProvider(provider);
    // 成功時瀏覽器會直接跳到 Google / Facebook
    if (error) {
      setBusy(button, false);
      showToast(authErrorMessage(error, `沒辦法用 ${OAUTH_PROVIDERS[provider]} 登入，請稍後再試。`), "error");
    }
  });
});
// 從第三方登入頁按「上一頁」回來時，瀏覽器可能直接還原舊畫面，按鈕要恢復可以按
window.addEventListener("pageshow", (event) => {
  if (event.persisted) leaveGoing();
  if (event.persisted) document.querySelectorAll(".oauth-btn.is-busy, [data-link-provider].is-busy").forEach((button) => setBusy(button, false));
});

document.getElementById("register-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("[type='submit']");
  const nameInput = document.getElementById("register-name");
  const handleInput = document.getElementById("register-handle");
  const emailInput = document.getElementById("register-email");
  const passwordInput = document.getElementById("register-password");
  const name = nameInput.value.trim();
  fillAutoHandle("register");
  // 只存在這台裝置的帳號：馬上查得到有沒有重複
  while (!supabaseEnabled && isAutoHandle(handleInput) && authAccounts[handleInput.value]) {
    handleInput.dataset.digits = handleDigits();
    fillAutoHandle("register");
  }
  const handle = cleanHandle(handleInput.value);
  const email = emailInput.value.trim().toLowerCase();
  const password = passwordInput.value;
  setAuthError("register-error", "");
  if (!name) return setAuthError("register-error", "請填寫暱稱。", nameInput);
  if (!HANDLE_PATTERN.test(handle)) return setAuthError("register-error", "使用者 ID 只能用英文小寫、數字、句點、底線或連字號。", handleInput);
  if (supabaseEnabled) {
    if (!EMAIL_PATTERN.test(email)) return setAuthError("register-error", "請輸入正確的 Email。", emailInput);
    if (isLegacyEmail(email)) return setAuthError("register-error", "這個 Email 收不到信，請換一個你自己的 Email。", emailInput);
  }
  if (passwordTooShort(password)) return setAuthError("register-error", "密碼至少需要 8 個字元。", passwordInput);
  if (passwordTooLong(password)) return setAuthError("register-error", LONG_PASSWORD_TEXT, passwordInput);
  if (passwordTooCommon(password)) return setAuthError("register-error", COMMON_PASSWORD_TEXT, passwordInput);
  if (supabaseEnabled) {
    const adultInput = document.getElementById("register-adult");
    if (!adultInput.checked) return setAuthError("register-error", AGE_CHECK_TEXT, adultInput);
    await registerWithSupabase({ name, handle, autoHandle: isAutoHandle(handleInput), email, password }, button);
    return;
  }
  if (authAccounts[handle]) return setAuthError("register-error", "這個使用者 ID 已經被使用。", handleInput);
  authAccounts[handle] = {
    handle,
    password,
    handleChanges: [],
    data: { ...JSON.parse(JSON.stringify(initialAppData)), user: { ...initialAppData.user, name, handle } }
  };
  safeSetItem("habitly-accounts", JSON.stringify(authAccounts));
  safeSetItem("habitly-session", handle);
  window.location.reload();
});
document.getElementById("login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("[type='submit']");
  const identifierInput = document.getElementById("login-handle");
  const passwordInput = document.getElementById("login-password");
  const identifier = identifierInput.value.trim();
  const password = passwordInput.value;
  setAuthError("login-error", "");
  if (!identifier) return setAuthError("login-error", supabaseEnabled ? "請輸入 Email 或使用者 ID。" : "請輸入使用者 ID。", identifierInput);
  if (!password) return setAuthError("login-error", "請輸入密碼。", passwordInput);
  if (supabaseEnabled) {
    await signInWithSupabase(identifier, password, button);
    return;
  }
  const handle = cleanHandle(identifier);
  const account = authAccounts[handle];
  if (!account || account.password !== password) return setAuthError("login-error", "使用者 ID 或密碼錯誤。", passwordInput);
  safeSetItem("habitly-session", handle);
  window.location.reload();
});
document.getElementById("forgot-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("[type='submit']");
  const input = document.getElementById("forgot-email");
  const email = input.value.trim().toLowerCase();
  setAuthError("forgot-error", "");
  if (!email.includes("@")) return setAuthError("forgot-error", "請輸入註冊時填的 Email（不是使用者 ID）。", input);
  if (!EMAIL_PATTERN.test(email)) return setAuthError("forgot-error", "請輸入正確的 Email。", input);
  if (isLegacyEmail(email)) return setAuthError("forgot-error", "這是舊帳號的系統 Email，收不到信，沒辦法用信件找回密碼。", input);
  const error = await sendPasswordReset(email, button);
  if (error) return setAuthError("forgot-error", authErrorMessage(error, "寄送失敗，請稍後再試。"), input);
  authState.lastEmail = email;
  showAuthPanel("forgot-sent", { subtitle: `如果 ${email} 有註冊 Habitly，重設密碼的連結已經寄過去了。` });
  startCooldown(document.getElementById("forgot-resend"));
});
document.getElementById("forgot-resend").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  if (!authState.lastEmail) return showAuthPanel("forgot");
  const error = await sendPasswordReset(authState.lastEmail, button);
  if (error) return showToast(authErrorMessage(error, "重新寄送失敗，請稍後再試。"), "error");
  showToast(`已重新寄出重設連結到 ${authState.lastEmail}`, "success");
  startCooldown(button);
});
// 註冊後還沒點確認信：把 Email 記在這台裝置，重新載入或晚一點回來時，還看得到要去收信。
// 登入成功、按「已經確認了？登入」或過了 24 小時就清掉。mailAt：最後一次寄信的時間，0 是這次沒有寄
const SIGNUP_SENT_KEY = "habitly-signup-sent";
const SIGNUP_SENT_MAX_AGE = 24 * 60 * 60 * 1000;
function rememberSignupSent(email, mailAt = Date.now()) {
  safeSetItem(SIGNUP_SENT_KEY, JSON.stringify({ email, at: Date.now(), mailAt }));
}
function forgetSignupSent() {
  localStorage.removeItem(SIGNUP_SENT_KEY);
}
function readSignupSent() {
  const sent = readStoredJson(SIGNUP_SENT_KEY);
  if (sent && EMAIL_PATTERN.test(sent.email || "") && Math.abs(Date.now() - Number(sent.at)) < SIGNUP_SENT_MAX_AGE) return sent;
  forgetSignupSent();
  return null;
}
// 開機時接著顯示：剛寄過信的，重寄按鈕接著倒數。有邀請時先顯示邀請；邀請失效或讀不到，就和平常一樣
function resumeSignupSent({ email, mailAt }, { inviteFirst = false } = {}) {
  authState.lastEmail = email;
  document.getElementById("register-email").value = email;
  document.getElementById("signup-reminder-email").textContent = `確認信已寄到 ${email}。`;
  showAuthPanel("signup-sent", { subtitle: `確認信已寄到 ${email}。`, inviteFirst });
  const left = Math.min(60, Math.ceil(60 - (Date.now() - Number(mailAt)) / 1000));
  if (left > 0) startCooldown(document.getElementById("signup-resend"), left);
}
document.getElementById("signup-resend").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  if (!authState.lastEmail) return showAuthPanel("register");
  setBusy(button, true);
  const { error } = await supabaseClient.auth.resend({ type: "signup", email: authState.lastEmail, options: { emailRedirectTo: appUrl() } });
  setBusy(button, false);
  if (error) return showToast(signupErrorMessage(error, "重新寄送失敗，請稍後再試。"), "error");
  rememberSignupSent(authState.lastEmail);
  showToast(`已重新寄出確認信到 ${authState.lastEmail}`, "success");
  startCooldown(button);
});
// Email 打錯了：回到註冊表單，剛才填的都還在
function returnToSignup() {
  showAuthPanel("register");
  document.getElementById("register-adult").checked = authState.signupAdult;
}
document.getElementById("signup-change-email").addEventListener("click", () => {
  returnToSignup();
  const input = document.getElementById("register-email");
  input.focus({ preventScroll: true });
  input.select();
});
document.getElementById("mfa-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("[type='submit']");
  if (button.disabled) return;
  const codeInput = document.getElementById("mfa-code");
  const code = codeInput.value.replace(/\D/g, "");
  if (code.length !== 6) return setAuthError("mfa-error", "請輸入 6 位數驗證碼。", codeInput);
  const factorId = document.getElementById("mfa-factor").value || authState.mfaFactors[0]?.id;
  setAuthError("mfa-error", "");
  setBusy(button, true);
  const { error } = await supabaseClient.auth.mfa.challengeAndVerify({ factorId, code });
  setBusy(button, false);
  if (error) {
    codeInput.value = "";
    setAuthError("mfa-error", authErrorMessage(error, "驗證失敗，請再試一次。"), codeInput);
    return;
  }
  codeInput.value = "";
  if (authState.recovery) {
    showAuthPanel("recovery");
    return;
  }
  const { data } = await supabaseClient.auth.getSession();
  await enterApp(data.session?.user || authState.user);
});
document.getElementById("recovery-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("[type='submit']");
  const passwordInput = document.getElementById("recovery-password");
  const confirmInput = document.getElementById("recovery-confirm");
  setAuthError("recovery-error", "");
  if (passwordTooShort(passwordInput.value)) return setAuthError("recovery-error", "新密碼至少需要 8 個字元。", passwordInput);
  if (passwordTooLong(passwordInput.value)) return setAuthError("recovery-error", LONG_PASSWORD_TEXT, passwordInput);
  if (passwordTooCommon(passwordInput.value)) return setAuthError("recovery-error", COMMON_PASSWORD_TEXT, passwordInput);
  if (passwordInput.value !== confirmInput.value) return setAuthError("recovery-error", "兩次輸入的密碼不一樣。", confirmInput);
  setBusy(button, true);
  const { data, error } = await updateOwnAccount(authState.user?.id, { password: passwordInput.value });
  setBusy(button, false);
  if (error) {
    // 有開兩步驟驗證的帳號，要先輸入驗證碼才能改密碼
    if (isInsufficientAal(error)) return startMfaChallenge();
    return setAuthError("recovery-error", authErrorMessage(error, "密碼更新失敗，請再試一次。"), passwordInput);
  }
  passwordInput.value = "";
  confirmInput.value = "";
  setRecoveryPending(false);
  showToast("密碼已更新，之後請用新密碼登入。", "success");
  await enterApp(data.user || authState.user);
});
document.getElementById("onboarding-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  // 停在這個畫面的帳號已經不在了（例如正在重新載入）
  if (authState.panel !== "onboarding" || !authState.user) return;
  const button = event.currentTarget.querySelector("[type='submit']");
  const nameInput = document.getElementById("onboarding-name");
  const handleInput = document.getElementById("onboarding-handle");
  const name = nameInput.value.trim();
  fillAutoHandle("onboarding");
  const handle = cleanHandle(handleInput.value);
  setAuthError("onboarding-error", "");
  if (!name) return setAuthError("onboarding-error", "請填寫暱稱。", nameInput);
  if (!HANDLE_PATTERN.test(handle)) return setAuthError("onboarding-error", "使用者 ID 只能用英文小寫、數字、句點、底線或連字號。", handleInput);
  const adultInput = document.getElementById("onboarding-adult");
  if (!adultInput.checked) return setAuthError("onboarding-error", AGE_CHECK_TEXT, adultInput);
  setBusy(button, true);
  try {
    const taken = await createProfileWithHandle(authState.user, { name, handle, auto: isAutoHandle(handleInput) });
    if (taken) setAuthError("onboarding-error", taken, handleInput);
  } catch (error) {
    setAuthError("onboarding-error", error.message || "建立失敗，請再試一次。");
  } finally {
    setBusy(button, false);
  }
});

function writeLocalCopy() {
  safeSetItem("habitly-profile", JSON.stringify(appData.user));
  safeSetItem("habitly-settings", JSON.stringify(appData.settings));
  saveAppDataCopy();
  if (sessionHandle && authAccounts[sessionHandle]) {
    authAccounts[sessionHandle].data = JSON.parse(JSON.stringify(appData));
    safeSetItem("habitly-accounts", JSON.stringify(authAccounts));
  }
}
function persistNow() {
  writeLocalCopy();
  return saveRemoteData();
}
// 存檔延後一下下：先讓畫面更新、視窗收起來再寫入（資料多、或沒登入時照片存在紀錄裡，同步寫會讓點擊卡住）
// 同一次操作裡呼叫好幾次也只會寫一次；離開頁面或切到背景前一定會寫完
let persistTimer = null;
let persistStopped = false;
function persistCurrentData() {
  if (!persistTimer && !persistStopped) persistTimer = setTimeout(flushPersist, 250);
}
function flushPersist() {
  if (!persistTimer) return Promise.resolve();
  clearTimeout(persistTimer);
  persistTimer = null;
  return persistNow();
}
// 登出清掉這台裝置的資料後呼叫：之後不再存檔，離開頁面時也不會把資料寫回去
function stopPersisting() {
  persistStopped = true;
  clearTimeout(persistTimer);
  persistTimer = null;
}
window.addEventListener("pagehide", flushPersist);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) flushPersist();
});

function remoteEmail(handle, domain = LEGACY_EMAIL_DOMAIN) {
  return `${handle.replace(/[^a-z0-9._-]/g, "")}@${domain}`;
}

// ───────────── 多裝置同步 ─────────────
// 雲端的帳號資料每存一次版本號就 +1。存檔時帶上這台裝置讀到的版本號：如果別台裝置已經先存過，
// 雲端不會寫入，而是把最新資料傳回來；這裡把兩邊的變更合併後再存一次，誰的變更都不會被蓋掉。
// syncState.base 是上次和雲端一致時的資料，用來分辨哪些是這台改的、哪些是別台改的。
let syncState = { userId: null, revision: 0, base: null };
let syncPending = false;
let syncRunning = null;
let syncQueued = null;
let syncPulling = null;
let syncAfterLogin = false;
// 這個分頁有變更還沒傳上雲端：連同比較基準存在這台裝置，關掉分頁再打開也還記得要合併、補存
let unsyncedKept = "";
let storageFullShown = false;
let absorbedRecords = [];
function setSyncPending(pending) {
  syncPending = pending;
  if (pending) keepUnsynced();
  else dropUnsynced();
}
function keepUnsynced() {
  const { userId, base } = syncState;
  unsyncedKept = storeUnsynced(`${UNSYNCED_PREFIX}${userId}:${TAB_ID}`, `{"userId":${JSON.stringify(userId)},"since":${TAB_STARTED},"at":${Date.now()},"base":${base || "null"},"data":${JSON.stringify(appData)}}`);
  // 登入時併進來的紀錄，已經包含在這一筆裡了
  if (unsyncedKept === "device") clearAbsorbed();
}
function dropUnsynced() {
  const key = `${UNSYNCED_PREFIX}${syncState.userId}:${TAB_ID}`;
  localStorage.removeItem(key);
  sessionStorage.removeItem(key);
  unsyncedKept = "";
  storageFullShown = false;
  clearAbsorbed();
}
function clearAbsorbed() {
  absorbedRecords.forEach(removeUnsynced);
  absorbedRecords = [];
}
// 每個分頁都拿著一把鎖，看得出哪些分頁還開著：它們會自己同步，不用幫忙（瀏覽器不支援時就全部幫忙）
const TAB_LOCK_PREFIX = "habitly-tab:";
if (supabaseEnabled) navigator.locks?.request(TAB_LOCK_PREFIX + TAB_ID, () => new Promise(() => {})).catch(() => {});
async function openTabs() {
  try {
    const { held } = await navigator.locks.query();
    return new Set(held.filter((lock) => lock.name.startsWith(TAB_LOCK_PREFIX)).map((lock) => lock.name.slice(TAB_LOCK_PREFIX.length)));
  } catch {
    return new Set();
  }
}
// 請還開著的分頁現在就把手上的變更傳上去（它在背景時本來要等下一次輪詢），等一下再把結果拿回來
const SYNC_NUDGE_KEY = "habitly-sync-nudge";
function nudgeOpenTabs() {
  try {
    localStorage.setItem(SYNC_NUDGE_KEY, String(Date.now()));
    localStorage.removeItem(SYNC_NUDGE_KEY);
  } catch {
    // 空間滿了就等它自己輪詢
  }
  setTimeout(pullRemoteData, 3000);
}
window.addEventListener("storage", (event) => {
  if (event.key === SYNC_NUDGE_KEY && event.newValue && syncPending) pullRemoteData();
});
function otherUnsynced(userId) {
  return storedUnsynced().filter((record) => record.userId === userId && record.tab !== TAB_ID);
}
function isOwnRecord(record, cloudData) {
  return !record.unsure || (Boolean(record.data.user?.handle) && record.data.user.handle === cloudData.user?.handle);
}
// 讀寫雲端資料前都要拿：確認現在登入的就是這份資料的主人，並用他的登入送出，中途換了帳號也不會寫進別人的帳號。
// 不能只靠其他分頁的通知，那可能晚到或收不到
async function ownToken(userId) {
  const { data, error } = await supabaseClient.auth.getSession();
  if (error) throw error;
  const current = data.session?.user?.id;
  if (current === userId && discardedAt(userId) < TAB_STARTED) return `Bearer ${data.session.access_token}`;
  if (!expectedSignOuts) handleSessionEnded(Boolean(current));
  throw new Error("登入的帳號已經換了，請重新登入後再試。");
}
// 改密碼和 Email 也一樣：先確認登入的還是畫面上這個人，才不會改到別人的帳號
async function updateOwnAccount(userId, changes, options) {
  try {
    if (!userId) throw new Error("登入的帳號已經換了，請重新登入後再試。");
    await ownToken(userId);
  } catch (error) {
    return { data: null, error };
  }
  return supabaseClient.auth.updateUser(changes, options);
}
// retry 關掉時，連不上就馬上回報，不會重試好幾秒（登出時才不用等）
async function fetchCloudData(userId, { retry = true } = {}) {
  const token = await ownToken(userId);
  const { data, error } = await supabaseClient.from("habitly_profiles").select("data, revision").eq("user_id", userId).setHeader("Authorization", token).retry(retry).maybeSingle();
  if (error) throw error;
  return data;
}
async function saveCloudData(userId, newData, revision, token) {
  const { data, error } = await supabaseClient.rpc("save_habitly_profile", { new_data: newData, base_revision: revision }).setHeader("Authorization", token || await ownToken(userId));
  if (error) throw error;
  return data;
}
// 幫其他分頁把留下的紀錄直接合併到雲端（那個分頁關掉了，或這裡要登出了）
async function syncOtherTabs(userId, { includeOpen = false } = {}) {
  const records = otherUnsynced(userId);
  if (!records.length) return;
  const open = includeOpen ? new Set() : await openTabs();
  for (const record of records) {
    if (open.has(record.tab)) continue;
    try {
      await syncRecord(record);
    } catch (error) {
      // 這一筆先留著，下次再試；不能擋住其他紀錄和這個分頁自己的同步
      console.warn("其他分頁的紀錄還沒同步：", error?.message || error);
    }
  }
}
async function syncRecord(record) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const cloud = await fetchCloudData(record.userId, { retry: false });
    if (!isPlainObject(cloud?.data)) return;
    const merged = isOwnRecord(record, cloud.data) ? mergeSyncData(record.base || undefined, cloneData(record.data), cloneData(cloud.data)) : cloud.data;
    if (sameData(merged, cloud.data) || (await saveCloudData(record.userId, merged, cloud.revision))?.ok) {
      removeUnsynced(record);
      return;
    }
  }
}
function showSyncProblem(show) {
  const badge = document.getElementById("sync-status");
  if (badge) badge.hidden = !show;
  // 傳不上去，這台裝置也沒有空間留：照實說，不要讓人以為關掉分頁也沒關係
  if (show && syncPending && unsyncedKept !== "device" && !storageFullShown) {
    storageFullShown = true;
    showToast("還沒同步到雲端，這台裝置的儲存空間也滿了。連上網路、同步完成前請先不要關掉這個分頁。", "error");
  }
}
// 伺服器回來的清單：只留下看得懂的項目，一筆壞資料不會讓後面的程式出錯
function rows(value) {
  return Array.isArray(value) ? value.filter(isPlainObject) : [];
}
// 把清單一筆一筆畫出來：哪一筆出錯就略過哪一筆，其他照常顯示
function renderEach(items, render, label) {
  return (Array.isArray(items) ? items : []).map((item) => {
    try {
      return render(item);
    } catch (error) {
      console.warn(`有一筆${label}無法顯示，已略過：`, item?.id || item?.handle || "", error);
      return "";
    }
  });
}
function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function cloneData(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}
function sameData(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => sameData(item, b[index]));
  }
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const keys = Object.keys(a).filter((key) => a[key] !== undefined);
  return keys.length === Object.keys(b).filter((key) => b[key] !== undefined).length && keys.every((key) => sameData(a[key], b[key]));
}
// 清單裡用哪個欄位認出「同一筆」：習慣和額外行程用 id、打卡紀錄用 date、照片影片用 path
function syncItemKey(lists) {
  return ["id", "date", "path"].find((field) => lists.every((list) => {
    const seen = new Set();
    return list.every((item) => {
      const value = isPlainObject(item) ? item[field] : undefined;
      if ((typeof value !== "string" && typeof value !== "number") || seen.has(value)) return false;
      seen.add(value);
      return true;
    });
  })) || null;
}
// 略過的日期可以兩邊各加各的；其他沒辦法逐筆合併的清單（例如每週哪幾天）以這台裝置為準
const SYNC_SET_FIELDS = new Set(["skips"]);
// 三方合併：base 是上次同步時的資料，local 是這台裝置現在的，remote 是雲端最新的。
// 只有一邊改過就用那一邊；兩邊都改了就逐欄、逐筆往下合併：同一個欄位兩邊都改時以這台裝置為準，
// 有一邊刪掉的習慣或紀錄就刪掉。會沿用 local 原本的物件，打開中的視窗手上拿的習慣才不會失效。
function mergeSyncData(base, local, remote, field = "") {
  if (sameData(local, remote) || sameData(remote, base)) return local;
  if (sameData(local, base)) return adoptSyncData(local, remote);
  if (isPlainObject(local) && isPlainObject(remote)) return mergeSyncObject(isPlainObject(base) ? base : {}, local, remote, field);
  const lists = [base, local, remote].map((value) => (Array.isArray(value) ? value : value === undefined ? [] : null));
  if (lists.every(Boolean)) return mergeSyncList(lists[0], lists[1], lists[2], field, local);
  return local;
}
// 這台沒改、只有雲端改了：換成雲端的內容，但盡量沿用原本的物件
function adoptSyncData(local, remote) {
  if (isPlainObject(local) && isPlainObject(remote)) return mergeSyncObject(cloneData(local), local, remote);
  if (Array.isArray(local) && Array.isArray(remote) && syncItemKey([local, remote])) return mergeSyncList(cloneData(local), local, remote, "", local);
  return cloneData(remote);
}
// 「打卡自動分享」的開關（autoShare）和「選過了」（autoShareChosen）合起來才是一個選擇，不能一欄一欄分開合併，
// 不然會湊出「選過了，而且是開」這種沒有人選過的組合。只有一邊改過就用那一邊；兩邊都改而且不一樣，以不公開為準。
const SHARE_CHOICE_FIELDS = ["autoShare", "autoShareChosen"];
const SHARE_CHOICE_ORDER = ["off-chosen", "off", "on-chosen", "unset"];
function shareChoiceOf(source) {
  const chosen = source?.autoShareChosen === true;
  if (source?.autoShare === false) return chosen ? "off-chosen" : "off";
  return chosen ? "on-chosen" : "unset";
}
// 回傳要整組採用的那一邊；兩邊一樣時回傳 null，照一般的方式合併就好
function mergeShareChoice(base, local, remote) {
  const [before, mine, theirs] = [base, local, remote].map(shareChoiceOf);
  if (mine === theirs) return null;
  let winner = SHARE_CHOICE_ORDER.indexOf(mine) < SHARE_CHOICE_ORDER.indexOf(theirs) ? local : remote;
  if (theirs === before) winner = local;
  else if (mine === before) winner = remote;
  return SHARE_CHOICE_FIELDS.map((key) => [key, winner[key]]);
}
// 通知設定：「每日提醒」存在兩個欄位（固定時間和不定時次數），要整組採用同一邊的。
// 只有一邊改過就用那一邊；App 自動套用的預設不算使用者改的，雲端有值就用雲端；兩邊都是使用者改的，以關掉的為準
const NOTIFICATION_CHOICES = [
  { keys: ["dailyReminder", "randomReminder"], isOff: (source) => !reminderMode(source) },
  { keys: ["notifications"], isOff: (source) => source.notifications === false },
  { keys: ["socialAlerts"], isOff: (source) => source.socialAlerts !== true }
];
function mergeNotificationChoices(base, local, remote) {
  const defaults = notificationDefaults(base);
  const merged = NOTIFICATION_CHOICES.flatMap(({ keys, isOff }) => {
    const [before, mine, theirs, automatic] = [base, local, remote, defaults].map((source) => JSON.stringify(keys.map((key) => source[key] ?? null)));
    if (mine === theirs) return [];
    let winner = isOff(remote) ? remote : local;
    if (theirs === before) winner = local;
    else if (mine === before) winner = remote;
    else if (mine === automatic) winner = remote;
    else if (theirs === automatic) winner = local;
    return keys.map((key) => [key, winner[key]]);
  });
  // 其中一台已經提示過「通知已經開啟」，就不用再提示
  if (local.notificationsTold === true || remote.notificationsTold === true) merged.push(["notificationsTold", true]);
  return merged;
}
// 習慣平常的時間、某一天的時間都存在好幾個欄位，要整組採用同一邊的，不然會湊出兩邊都沒選過的時段。
// 兩邊都改了平常的時間：以這台裝置為準。兩邊都改了某一天的時間：單獨改過的優先（另一邊只是跟著平常的時間變），都單獨改過就以這台裝置為準
const DAY_TIME_FIELDS = ["time", "timeType", "startTime", "endTime", "customTime"];
// 舊資料可能只有 time，其中一邊有時段的欄位就算
function hasTimeFields(source) {
  return ["timeType", "startTime", "endTime"].some((key) => key in source);
}
function mergeDayTime(base, local, remote) {
  const [before, mine, theirs] = [base, local, remote].map((source) => JSON.stringify(DAY_TIME_FIELDS.map((key) => source[key] ?? null)));
  if (mine === theirs) return [];
  let winner = remote.customTime && !local.customTime ? remote : local;
  if (theirs === before) winner = local;
  else if (mine === before) winner = remote;
  return DAY_TIME_FIELDS.map((key) => [key, winner[key]]);
}
function mergeSyncObject(base, local, remote, field = "") {
  const grouped = field === "settings" ? [...(mergeShareChoice(base, local, remote) || []), ...mergeNotificationChoices(base, local, remote)]
    : hasTimeFields(local) || hasTimeFields(remote) ? mergeDayTime(base, local, remote) : [];
  new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)]).forEach((key) => {
    const merged = mergeSyncData(base[key], local[key], remote[key], key);
    // 清單合併後變成空的、而且有一邊本來就沒有這個欄位（例如某天的額外行程刪光後整天拿掉）
    const dropEmpty = Array.isArray(merged) && !merged.length && (local[key] === undefined || remote[key] === undefined);
    if (merged === undefined || dropEmpty) delete local[key];
    else local[key] = merged;
  });
  grouped.forEach(([key, value]) => {
    if (value === undefined) delete local[key];
    else local[key] = value;
  });
  return local;
}
function mergeSyncList(base, local, remote, field, target) {
  const itemKey = syncItemKey([base, local, remote]);
  let merged;
  if (itemKey) {
    const baseById = new Map(base.map((item) => [item[itemKey], item]));
    const remoteById = new Map(remote.map((item) => [item[itemKey], item]));
    const localIds = new Set(local.map((item) => item[itemKey]));
    merged = [];
    local.forEach((item) => {
      const id = item[itemKey];
      if (remoteById.has(id)) merged.push(mergeSyncData(baseById.get(id), item, remoteById.get(id)));
      else if (!baseById.has(id)) merged.push(item); // 這台新增的；原本就有、雲端卻沒有的是別台刪掉了
    });
    remote.forEach((item) => {
      const id = item[itemKey];
      if (!localIds.has(id) && !baseById.has(id)) merged.push(cloneData(item)); // 別台新增的
    });
  } else if (SYNC_SET_FIELDS.has(field) && [base, local, remote].every((list) => list.every((item) => ["string", "number"].includes(typeof item)))) {
    const baseSet = new Set(base);
    const localSet = new Set(local);
    const remoteSet = new Set(remote);
    merged = local.filter((item) => remoteSet.has(item) || !baseSet.has(item));
    remote.forEach((item) => {
      if (!localSet.has(item) && !baseSet.has(item)) merged.push(item);
    });
    if (merged.every((item) => typeof item === "string")) merged.sort();
  } else {
    return target;
  }
  if (!Array.isArray(target)) return merged;
  target.splice(0, target.length, ...merged);
  return target;
}
// 把雲端的最新資料合併進來，畫面跟著更新
function applyRemoteData(remoteData, revision) {
  if (!isPlainObject(remoteData)) return false;
  const remoteSnapshot = JSON.stringify(remoteData);
  mergeSyncData(syncState.base ? JSON.parse(syncState.base) : undefined, appData, remoteData);
  syncState.revision = revision;
  syncState.base = remoteSnapshot;
  refreshAfterSync();
  if (syncPending) keepUnsynced();
  return true;
}
// 把帳號的設定套用到畫面。settings 一開始讀的是這台裝置上次留下的設定，可能是上一個人的：
// 先整個清掉，這個帳號沒有的欄位就回到預設值或不存在，不會沿用上一個人的（例如社群通知、選過要不要分享）
function adoptAccountSettings() {
  Object.keys(settings).forEach((key) => delete settings[key]);
  Object.assign(settings, initialAppData.settings, appData.settings);
}
function refreshAfterSync() {
  normalizeHabitData();
  Object.assign(profile, appData.user);
  adoptAccountSettings();
  sessionHandle = appData.user?.handle || sessionHandle;
  saveAppDataCopy();
  safeSetItem("habitly-profile", JSON.stringify(appData.user));
  safeSetItem("habitly-settings", JSON.stringify(settings));
  applyTheme();
  applyWeekStart();
  applyLanguage();
  applyProfile();
  updateWeeklyCompletionRate();
  renderHabitViews();
  renderHabitDetails();
  renderCalendar();
  // 別的裝置剛改了分享的選擇或習慣名稱：打開中的開關和詢問視窗跟著更新
  document.getElementById("setting-auto-share").checked = autoShareEnabled();
  refreshShareAsk();
  // 正在加入時不動，按下去之前看到的說明才是準的
  if (!inviteBody.querySelector('[data-invite-action="join"].is-busy')) refreshJoinInvite();
  renderNotificationSettings();
  checkPushDevice();
}
async function pushRemoteData() {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const userId = supabaseUser?.id;
    if (!userId || syncState.userId !== userId) return;
    if (JSON.stringify(appData) === syncState.base) {
      setSyncPending(false);
      showSyncProblem(false);
      return;
    }
    let result;
    let snapshot;
    try {
      const token = await ownToken(userId);
      if (supabaseUser?.id !== userId) return;
      snapshot = JSON.stringify(appData);
      result = await saveCloudData(userId, JSON.parse(snapshot), syncState.revision, token);
    } catch (error) {
      if (sessionEnding) return;
      console.error("無法同步 Habitly 資料：", error?.message || error);
      showSyncProblem(true);
      return;
    }
    if (supabaseUser?.id !== userId) return;
    if (result?.ok) {
      syncState.revision = result.revision;
      syncState.base = snapshot;
      if (JSON.stringify(appData) === snapshot) setSyncPending(false);
      showSyncProblem(false);
      return;
    }
    // 別台裝置先存過了：把雲端的變更併進來，再用新的版本號存一次
    if (!applyRemoteData(result?.data, result?.revision)) break;
  }
  showSyncProblem(true);
}
// 存檔：一次只送一個請求；送出途中又有變更就排在後面，用最新的資料再送一次
function saveRemoteData() {
  if (!supabaseEnabled || !supabaseUser) return Promise.resolve();
  if (syncState.userId !== supabaseUser.id) syncState = { userId: supabaseUser.id, revision: 0, base: null };
  setSyncPending(true);
  if (syncQueued) return syncQueued;
  const run = () => {
    syncQueued = null;
    syncRunning = pushRemoteData().finally(() => {
      syncRunning = null;
    });
    return syncRunning;
  };
  if (!syncRunning) return run();
  syncQueued = syncRunning.then(run, run);
  return syncQueued;
}
// 回到 App、重新連上網路、或每分鐘一次：看看別台裝置有沒有存了新的資料
function pullRemoteData() {
  if (!supabaseEnabled || !supabaseUser || syncState.userId !== supabaseUser.id) return Promise.resolve();
  if (syncPulling) return syncPulling;
  const userId = supabaseUser.id;
  syncPulling = (async () => {
    try {
      const token = await ownToken(userId);
      // 這個帳號已經關掉的分頁留下的紀錄，先幫忙傳上去
      await syncOtherTabs(userId);
      const head = await supabaseClient.from("habitly_profiles").select("revision").eq("user_id", userId).setHeader("Authorization", token).maybeSingle();
      if (head.error) throw head.error;
      if (head.data && head.data.revision !== syncState.revision) {
        if (syncRunning) await syncRunning;
        const known = syncState.revision;
        const latest = await fetchCloudData(userId);
        // 讀取途中這裡剛好存了新的一版：讀到的已經是舊的，套用的話會把剛存的打卡當成別台刪掉的
        if (latest && latest.revision !== known && syncState.revision === known && supabaseUser?.id === userId) applyRemoteData(latest.data, latest.revision);
      }
      if (syncPending && supabaseUser?.id === userId) await saveRemoteData();
      resumePendingShares();
    } catch (error) {
      console.warn("無法取得雲端的最新資料：", error?.message || error);
    }
  })().finally(() => {
    syncPulling = null;
  });
  return syncPulling;
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) pullRemoteData();
});
window.addEventListener("online", () => pullRemoteData());
setInterval(() => {
  if (!document.hidden || syncPending) pullRemoteData();
}, 60000);

// 有個人檔案就載入並回傳 true；新帳號還沒有檔案時回傳 false，交給 prepareNewProfile 建立
// （不會把這台裝置上前一位使用者的資料上傳成新帳號的檔案）
async function loadRemoteData(user) {
  let data;
  try {
    data = await fetchCloudData(user.id);
  } catch (error) {
    throw new Error(`無法讀取帳號資料：${friendlyError(error.message)}`);
  }
  // 還沒有個人檔案（新帳號）：回傳 false，交給 prepareNewProfile 建立
  if (!data?.data) {
    syncState = { userId: user.id, revision: data?.revision ?? 0, base: null };
    syncAfterLogin = false;
    return false;
  }
  syncState = { userId: user.id, revision: data.revision ?? 0, base: JSON.stringify(data.data) };
  Object.keys(appData).forEach((key) => delete appData[key]);
  Object.assign(appData, data.data);
  // 這台裝置上次有變更還沒傳上去（例如離線時打的卡、登入過期）：和雲端的資料合併，登入後再存回去。
  // 其他還開著的分頁會自己同步，不要動它們的
  upgradeOldSync();
  const open = await openTabs();
  const stored = otherUnsynced(user.id);
  const records = stored.filter((record) => !open.has(record.tab));
  if (records.length < stored.length) nudgeOpenTabs();
  records.filter((record) => isOwnRecord(record, data.data)).forEach((record) => {
    const merged = mergeSyncData(record.base || undefined, record.data, cloneData(appData));
    Object.keys(appData).forEach((key) => delete appData[key]);
    Object.assign(appData, merged);
  });
  appData.user = { ...initialAppData.user, ...appData.user };
  appData.settings = { ...initialAppData.settings, ...appData.settings };
  safeSetItem("habitly-profile", JSON.stringify(appData.user));
  syncAfterLogin = records.length > 0;
  if (syncAfterLogin) {
    absorbedRecords = records;
    setSyncPending(true);
  }
  return true;
}

// ───────────── 帳號停用 ─────────────
// 停用的人照常記錄習慣，只是不能用社群功能。真正擋下來的是資料庫；
// 這裡把發文、留言、追蹤、邀請的入口收起來（styles.css 的 .account-suspended），並說明原因
const SUSPENDED_TEXT = "你的帳號已停用，不能使用社群功能；記錄習慣不受影響。有疑問請寫信到 support@habitlyclub.com";
const SUSPENDED_NOTE_KEY = "habitly-suspended-told";
// known：問到答案了（資料庫還沒有這個功能也算）；ready：登入後問的那一次
const accountStatus = { suspended: false, since: "", known: false, ready: null };
function accountSuspended() {
  return accountStatus.suspended;
}
function setAccountSuspended(suspended, since = "") {
  const changed = suspended !== accountStatus.suspended;
  Object.assign(accountStatus, { suspended, since: suspended ? since || accountStatus.since : "", known: true });
  document.body.classList.toggle("account-suspended", suspended);
  updateSuspendedNotes();
  if (!changed) return;
  // 正在問要不要分享：不能分享了，不用再問
  if (suspended) answerShareAsk("");
  invalidateFeedHtml();
  renderSocialState();
  renderFeed();
  renderGroupSide();
  renderHabitViews();
  updateEmailNudge();
}
// 社群頁一直顯示；總覽的可以按掉，同一次停用在這台裝置不再出現
function updateSuspendedNotes() {
  const told = `${supabaseUser?.id}|${accountStatus.since}`;
  document.getElementById("suspended-note").hidden = !accountStatus.suspended;
  document.getElementById("suspended-overview-note").hidden = !accountStatus.suspended || localStorage.getItem(SUSPENDED_NOTE_KEY) === told;
}
document.getElementById("close-suspended-note").addEventListener("click", () => {
  safeSetItem(SUSPENDED_NOTE_KEY, `${supabaseUser?.id}|${accountStatus.since}`);
  // 空間滿了記不住，這次也先收起來
  document.getElementById("suspended-overview-note").hidden = true;
  updateEmailNudge();
  focusHabitList();
});
async function loadAccountStatus() {
  if (!supabaseEnabled || !supabaseUser) return;
  const userId = supabaseUser.id;
  const { data, error } = await supabaseClient.rpc("get_habitly_account_status");
  if (supabaseUser?.id !== userId) return;
  if (error) {
    // 資料庫還沒有這個功能：當成沒停用，也不用再問。其他錯誤下一分鐘再試
    if (missingInDatabase(error)) accountStatus.known = true;
    else console.warn("無法確認帳號狀態：", error.message);
    return;
  }
  setAccountSuspended(data?.suspended === true, data?.since || "");
}
// 要先知道有沒有停用才能決定的事（打開邀請、補發分享）：等登入時問的那一次，最多 3 秒
async function accountStatusReady() {
  if (!accountStatus.known) await Promise.race([accountStatus.ready, wait(3000)]);
}
// 停用時按到還看得到的按鈕：說明原因，不送出去
function stopIfSuspended() {
  if (!accountStatus.suspended) return false;
  showToast(SUSPENDED_TEXT, "error", { group: "suspended" });
  return true;
}
function isSuspendedError(error) {
  return error?.hint === "account_suspended";
}
// 用到一半才被停用：伺服器會拒絕，這時才知道。toast：說明要不要用提示顯示
function refusedAsSuspended(error, { toast = true } = {}) {
  if (!isSuspendedError(error)) return false;
  setAccountSuspended(true);
  loadAccountStatus();
  if (toast) stopIfSuspended();
  return true;
}

function finishRemoteLogin(user) {
  supabaseUser = user;
  sessionHandle = appData.user.handle;
  Object.assign(profile, appData.user);
  normalizeHabitData();
  document.body.classList.add("authenticated");
  // 在登入或註冊的表單往下捲過：總覽要從最上面開始看
  window.scrollTo(0, 0);
  const defaultsApplied = applyNotificationDefaults();
  adoptAccountSettings();
  safeSetItem("habitly-settings", JSON.stringify(settings));
  applyTheme();
  applyWeekStart();
  applyLanguage();
  renderHabitViews();
  renderCalendar();
  applyProfile();
  formatToday();
  accountStatus.ready = loadAccountStatus();
  loadSocialState();
  loadNotifications();
  setupReminderPush();
  updateEmailNudge();
  updateFollowersOnlyNote();
  loadGroups({ resync: true });
  loadFeed();
  migrateInlineMedia();
  // 上次還沒傳上去的變更已經和雲端合併好了：現在存回去
  if (syncAfterLogin || defaultsApplied) {
    syncAfterLogin = false;
    saveRemoteData();
  }
  announceNotificationDefaults();
  resumePendingLinks(user).finally(() => startSetupAsk(user));
  resumePendingShares();
}

// ───────────── 雲端帳號：註冊、登入、開機流程 ─────────────
async function registerWithSupabase({ name, handle, autoHandle, email, password }, button) {
  // 從本機帳號搬過來時記下 Email，只有用這個 Email 註冊成功的帳號才會匯入那份資料
  const pendingImport = readLocalImport(null);
  if (pendingImport) safeSetItem("habitly-local-import", JSON.stringify({ handle: pendingImport.handle, email }));
  const accountLink = pendingLinkForAccount();
  setBusy(button, true);
  const { data, error } = await supabaseClient.auth.signUp({
    email,
    password,
    // 暱稱、ID 和已滿 18 歲的確認先放在帳號資料裡：在別的裝置點確認信，也能接著建立個人檔案
    options: { emailRedirectTo: appUrl(), data: { handle, name, [ADULT_FIELD]: true, ...(autoHandle ? { [AUTO_HANDLE_FIELD]: true } : {}), ...(accountLink ? { [ACCOUNT_LINK_FIELD]: accountLink } : {}) } }
  });
  setBusy(button, false);
  if (error) {
    const exists = ["user_already_exists", "email_exists"].includes(error.code) || /already (been )?registered/i.test(error.message || "");
    if (exists) forgetSignupSent();
    const message = exists ? "這個 Email 已經註冊過了，請直接登入；忘記密碼可以按「忘記密碼？」重設。" : signupErrorMessage(error, "註冊失敗，請稍後再試。");
    // 信寄不出去和填的內容無關，不要指著某一格
    setAuthError("register-error", message, /寄不出去/.test(message) ? null : document.getElementById(exists ? "register-email" : "register-password"));
    return;
  }
  // 開著「確認 Email」時，用已註冊的 Email 再註冊不會回錯誤，而是回一個沒有任何登入方式的帳號
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    forgetSignupSent();
    document.getElementById("login-handle").value = email;
    showAuthPanel("login");
    showToast("這個 Email 已經註冊過了，請直接登入；忘記密碼可以按「忘記密碼？」重設。", "error");
    return;
  }
  if (data.session) {
    await continueWithSession(data.session);
    return;
  }
  authState.lastEmail = email;
  authState.signupAdult = true;
  rememberDevice();
  rememberSignupSent(email);
  showAuthPanel("signup-sent", { subtitle: `確認信已寄到 ${email}。` });
  startCooldown(document.getElementById("signup-resend"));
}

async function signInWithSupabase(identifier, password, button) {
  // 中間有 @ 就是 Email；沒有的話是舊帳號的使用者 ID（可以打成 @anlin，雲端帳號用 ID@users.habitlyclub.com 登入）
  const trimmed = identifier.replace(/^@+/, "");
  const usingEmail = trimmed.includes("@");
  const handle = cleanHandle(trimmed);
  const email = usingEmail ? trimmed.toLowerCase() : remoteEmail(handle);
  setBusy(button, true);
  let { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
  // 資料庫裡的系統 Email 還沒從 habitly.app 搬過來的舊帳號：用以前的地址再試一次
  if (!usingEmail && isInvalidCredentials(error)) {
    ({ data, error } = await supabaseClient.auth.signInWithPassword({ email: remoteEmail(handle, OLD_LEGACY_EMAIL_DOMAIN), password }));
  }
  setBusy(button, false);
  if (error || !data?.session) {
    const legacyAccount = usingEmail ? null : authAccounts[handle];
    if (legacyAccount?.password === password && legacyAccount.data) {
      offerLocalImport(handle, legacyAccount);
      return;
    }
    if (error?.code === "email_not_confirmed" || /email not confirmed/i.test(error?.message || "")) {
      authState.lastEmail = email;
      authState.signupAdult = false;
      rememberDevice();
      rememberSignupSent(email, 0);
      showAuthPanel("signup-sent", { subtitle: `${email} 還沒完成驗證，請到信箱點確認連結。` });
      return;
    }
    const wrongPassword = isInvalidCredentials(error);
    const message = wrongPassword && !usingEmail
      ? "使用者 ID 或密碼錯誤。用 Email 註冊的帳號，請輸入 Email 登入。"
      : authErrorMessage(error, "登入失敗，請稍後再試。");
    setAuthError("login-error", message, document.getElementById("login-password"));
    return;
  }
  document.getElementById("login-password").value = "";
  await continueWithSession(data.session);
}

// 重設密碼的信：Email 沒註冊時 Supabase 也回成功，不會透露哪些 Email 有帳號
async function sendPasswordReset(email, button) {
  setBusy(button, true);
  const { error } = await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo: appUrl() });
  setBusy(button, false);
  return error;
}

function setRecoveryPending(pending) {
  authState.recovery = pending;
  if (pending) sessionStorage.setItem("habitly-recovery", "1");
  else sessionStorage.removeItem("habitly-recovery");
}

// ── 第一次來的人：先看到 Habitly 長什麼樣子 ──
// 示範用的習慣和人名都是虛構的。樣子跟總覽的「今日習慣」一樣，圖示用同一個 habitGlyph
const INTRO_HABITS = [
  { name: "飯後散步", time: "20:00–20:30", symbol: "🚶", icon: "mint", done: true, group: true },
  { name: "閱讀 10 分鐘", time: "整天", symbol: "📖", icon: "orange" },
  { name: "睡前不滑手機", time: "22:00–22:30", symbol: "🌙", icon: "purple" },
  { name: "多喝一杯水", time: "整天", symbol: "💧", icon: "blue" }
];
function introPeekHtml() {
  // 人名跟著介面語言換；真的使用者名字不會翻譯，所以不放進 i18n.js
  const friend = document.documentElement.lang === "en" ? "Mia" : "小米";
  const rows = INTRO_HABITS.map((habit) => `<div class="peek-habit${habit.done ? " done" : ""}"><span class="habit-icon ${habit.icon}">${habitGlyph(habit)}</span><div class="peek-main"><strong>${habit.name}</strong><span class="peek-time"><span>${habit.time}</span> · <span>每日</span></span>${habit.group ? `<span class="peek-group"><span class="avatar-stack"><span class="avatar avatar-coral done">${friend[0]}</span></span><span class="peek-group-text"><span class="peek-who"><span>你和 ${friend}</span> · </span><span class="peek-today">今天 2/2 完成</span></span></span>` : ""}</div><span class="habit-check${habit.done ? " done" : ""}">${habit.done ? uiIcon("check") : ""}</span></div>`).join("");
  return `<div class="peek-head"><strong>今日習慣</strong><span class="count">1/4</span></div>${rows}`;
}
const authIntro = document.getElementById("auth-intro");
// 手機一次只看得到介紹或表單；電腦左右並排
const introStacked = window.matchMedia("(max-width: 899px)");
// 開機決定顯示註冊、而且不是從邀請或個人頁連結來的，才呼叫
function openAuthIntro() {
  document.getElementById("intro-peek").innerHTML = introPeekHtml();
  authIntro.classList.remove("hidden");
  authScreen.classList.add("with-intro", "intro-open");
}
// 手機：從介紹換到表單。電腦兩邊同時看得到，這個 class 沒有作用
function closeAuthIntro(panel) {
  ignoreDoubleClick();
  authScreen.classList.remove("intro-open");
  if (authState.panel !== panel) showAuthPanel(panel);
  queueBackSync();
  window.scrollTo(0, 0);
  const title = document.getElementById("auth-title");
  title.tabIndex = -1;
  if (canAutoFocus()) document.querySelector(`[data-auth-panel="${panel}"] input`)?.focus({ preventScroll: true });
  else title.focus({ preventScroll: true });
}
// 登入完成就不再需要介紹
function endAuthIntro() {
  authIntro.classList.add("hidden");
  authScreen.classList.remove("with-intro", "intro-open");
  queueBackSync();
}
document.getElementById("intro-start").addEventListener("click", () => closeAuthIntro("register"));
document.getElementById("intro-login").addEventListener("click", () => closeAuthIntro("login"));
introStacked.addEventListener?.("change", () => queueBackSync());
// 手機的返回：介紹 → 註冊或登入 → 收信、忘記密碼。已經登入、在輸入驗證碼或建立個人檔案時不算
function authBackDepth() {
  if (!authScreen.classList.contains("with-intro") || authScreen.classList.contains("intro-open") || !introStacked.matches) return 0;
  if (["login", "register"].includes(authState.panel)) return 1;
  return ["signup-sent", "forgot", "forgot-sent"].includes(authState.panel) ? 2 : 0;
}
function goBackInAuth() {
  if (authState.panel === "signup-sent" && authState.signupAdult) {
    returnToSignup();
  } else if (authBackDepth() === 2) {
    showAuthPanel("login");
  } else {
    authScreen.classList.add("intro-open");
    window.scrollTo(0, 0);
    document.getElementById("intro-start").focus({ preventScroll: true });
  }
}

// 這台裝置有沒有人登入或註冊過：第一次來的先顯示註冊，來過的顯示登入。登出不清掉。
// 更新前就登出的人沒有這個記號，所以登出時間、舊的本機帳號也算
const KNOWN_DEVICE_KEY = "habitly-known-device";
function rememberDevice() {
  safeSetItem(KNOWN_DEVICE_KEY, "1");
}
function knownDevice() {
  try {
    return localStorage.getItem(KNOWN_DEVICE_KEY) === "1" || Boolean(localStorage.getItem(SIGNED_OUT_KEY)) || Object.keys(authAccounts).length > 0;
  } catch {
    return false;
  }
}

// 開機：處理信件或第三方登入帶回來的結果，再決定顯示哪個畫面
// 註冊或登入頁，有邀請或個人頁連結時上面說明是誰
function showEntryPanel({ firstVisit = false } = {}) {
  const invite = withoutRecipient(readPendingInvite());
  const profileTarget = invite ? null : withoutRecipient(readPendingProfile());
  showAuthPanel(invite || profileTarget || firstVisit ? "register" : "login");
  showEntryBanner(invite, profileTarget);
}
function showEntryBanner(invite, profileTarget) {
  if (invite) renderInviteBanner(invite);
  else if (profileTarget) renderProfileBanner(profileTarget.handle);
}
async function bootSupabaseAuth() {
  showAuthPanel("loading");
  const providerSettingsReady = loadAuthProviderSettings();
  let linkProblem = "";
  // 自訂信件範本用 token_hash 連結時，要自己拿去換登入
  if (authRedirect.tokenHash && EMAIL_OTP_TYPES.includes(authRedirect.type)) {
    const { error } = await supabaseClient.auth.verifyOtp({ token_hash: authRedirect.tokenHash, type: authRedirect.type });
    if (error) linkProblem = authErrorMessage(error, "這個信件連結沒辦法使用，請重新寄一次。");
  }
  const { data, error } = await supabaseClient.auth.getSession();
  // 開機時發現登入已經失效的事件會晚一步才發出，先等它
  await nextTask();
  const ended = readStoredJson(SESSION_ENDED_KEY, sessionStorage) || (authState.ended ? { reason: authState.ended } : null);
  sessionStorage.removeItem(SESSION_ENDED_KEY);
  authState.ended = "";
  clearAuthRedirectFromUrl();
  const redirectProblem = linkProblem || describeRedirectError(authRedirect);
  if (redirectProblem) showToast(redirectProblem, "error");
  else if (/confirmation link accepted/i.test(authRedirect.message)) showToast("已確認這個信箱，請再到另一個信箱點確認連結，Email 才會更新。");
  if (error || !data.session) {
    // 登入已經過期（或在別的分頁登出）：這台裝置不能再收前一個人的通知。只是連不上時不取消，登入還在
    if (!error) stopReminderPush();
    // 第三方登入按鈕要等知道後台開了哪些，才不會出現又消失
    await Promise.race([providerSettingsReady, new Promise((resolve) => setTimeout(resolve, 1500))]);
    if (authState.recovery) {
      setRecoveryPending(false);
      showAuthPanel("forgot");
      if (!redirectProblem) showToast("重設密碼的連結已經失效，請重新寄一次。", "error");
      return;
    }
    // 從邀請連結進來的多半是新朋友：先顯示註冊，上方說明是誰邀請一起做什麼
    // 從通知來的不顯示是誰邀請的：現在要登入的不一定是收件人
    const invite = withoutRecipient(readPendingInvite());
    const profileTarget = invite ? null : withoutRecipient(readPendingProfile());
    const triedGoogle = Boolean(sessionStorage.getItem(GOOGLE_TRIED_KEY));
    sessionStorage.removeItem(GOOGLE_TRIED_KEY);
    // 從其他 App 按了 Google 換過來的：接著登入。還在內建瀏覽器裡就是沒換成，留在這裡顯示步驟
    if (googleWanted && !inAppBrowser() && !redirectProblem && !error && providerEnabled("google")) {
      goToGoogle();
      return;
    }
    const firstVisit = !(redirectProblem || error || triedGoogle || googleWanted || knownDevice());
    // 還沒點確認信就回來（或信件連結過期了）：接著顯示去收信。取消 Google 登入這類的照常回登入畫面
    const staleLink = Boolean(linkProblem) || authRedirect.errorCode === "otp_expired";
    const signupSent = ended || error || (redirectProblem && !staleLink) ? null : readSignupSent();
    if (!ended && !invite && !profileTarget && firstVisit) openAuthIntro();
    if (ended || signupSent) {
      if (ended) showSessionEnded(ended, { toast: !redirectProblem });
      else resumeSignupSent(signupSent, { inviteFirst: Boolean(invite) });
      showEntryBanner(invite, profileTarget);
    } else showEntryPanel({ firstVisit });
    if (googleWanted && inAppBrowser() && !document.getElementById("oauth-block").classList.contains("hidden")) showBrowserSteps();
    if (error && !ended) showToast(authErrorMessage(error, "無法取得登入狀態，請重新登入。"), "error");
    return;
  }
  await continueWithSession(data.session);
}

// 拿到登入後：需要時先做兩步驟驗證，從重設密碼的信回來就先設新密碼，最後才進 App
async function continueWithSession(session) {
  // 從重設密碼的信回來時，PASSWORD_RECOVERY 事件會晚一步才發出，先等它
  await nextTask();
  localStorage.removeItem(SIGNED_OUT_KEY);
  forgetSignupSent();
  rememberDevice();
  authState.user = session.user;
  const { data: aal, error } = await supabaseClient.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error) {
    await signOutToLogin(authErrorMessage(error, "無法確認登入狀態，請重新登入。"));
    return;
  }
  if (aal.nextLevel === "aal2" && aal.currentLevel !== "aal2") {
    await startMfaChallenge();
    return;
  }
  if (authState.recovery) {
    showAuthPanel("recovery");
    return;
  }
  await enterApp(session.user);
}

async function startMfaChallenge() {
  showAuthPanel("loading");
  const { data, error } = await supabaseClient.auth.mfa.listFactors();
  const factors = data?.totp || [];
  if (error || !factors.length) {
    await signOutToLogin(authErrorMessage(error, "找不到這個帳號的驗證器，請重新登入。"));
    return;
  }
  authState.mfaFactors = factors;
  document.getElementById("mfa-factor").innerHTML = factors.map((factor) => `<option value="${escapeHtml(factor.id)}">${escapeHtml(factor.friendly_name || "驗證器")}</option>`).join("");
  document.getElementById("mfa-factor-field").classList.toggle("hidden", factors.length < 2);
  document.getElementById("mfa-code").value = "";
  showAuthPanel("mfa", {
    subtitle: authState.recovery ? "這個帳號開啟了兩步驟驗證。設定新密碼前，請先輸入驗證器 App 的 6 位數驗證碼。" : undefined
  });
}

async function enterApp(user) {
  authState.user = user;
  showAuthPanel("loading");
  try {
    const hasProfile = await loadRemoteData(user);
    // 讀取途中登入就失效了：已經回到登入畫面，不要再往下走
    if (!authState.user) return;
    if (!hasProfile) {
      await prepareNewProfile(user);
      return;
    }
    localStorage.removeItem("habitly-local-import");
    finishRemoteLogin(user);
    showLoginNotices(user);
  } catch (error) {
    if (!authState.user) return;
    authState.user = null;
    showAuthPanel("login");
    setAuthError("login-error", error.message || "無法讀取帳號資料，請再試一次。");
  }
}

// 新帳號（剛註冊、第一次用 Google / Facebook 登入）：還沒有個人檔案
async function prepareNewProfile(user) {
  authState.user = user;
  const meta = user.user_metadata || {};
  const localImport = readLocalImport(user);
  const name = String(meta.name || meta.full_name || localImport?.data?.user?.name || "").trim().slice(0, 20);
  const chosenHandle = cleanHandle(meta.handle || localImport?.handle || "");
  // 註冊時沒有確認過已滿 18 歲（例如第三方登入、更新前註冊的）：不能自動建立，先請他勾選
  if (meta[ADULT_FIELD] !== true) {
    showOnboarding(user, { name, handle: chosenHandle });
    return;
  }
  // 註冊時已經填好暱稱和 ID：ID 沒被別人搶走就直接建立
  if (name && HANDLE_PATTERN.test(chosenHandle)) {
    let problem = "";
    try {
      problem = await createProfileWithHandle(user, { name, handle: chosenHandle, auto: Boolean(meta.handle) && meta[AUTO_HANDLE_FIELD] === true });
    } catch (error) {
      problem = error.message;
    }
    if (problem && authState.user) showOnboarding(user, { name, handle: chosenHandle, error: problem });
    return;
  }
  showOnboarding(user, { name, handle: chosenHandle });
}
// 建立個人檔案。系統取的 ID 剛好有人用了，就換一個再試；自己取的才請他換（回傳要顯示的說明）
async function createProfileWithHandle(user, { name, handle, auto }) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (attempt) handle = suggestHandle(name);
    if (await handleAvailable(handle, user.id)) {
      // 查的時候已經登出或換人了
      if (authState.user?.id !== user.id) return "";
      try {
        await createRemoteProfile(user, { name, handle });
        return "";
      } catch (error) {
        if (!error.handleTaken) throw error;
      }
    }
    if (!auto) break;
  }
  return `@${handle} 已經有人用了，請換一個使用者 ID。`;
}
function showOnboarding(user, { name = "", handle = "", error = "" } = {}) {
  authState.user = user;
  document.getElementById("onboarding-name").value = name;
  // 之前選好的 ID 照用；沒有的話幫他取一個
  document.getElementById("onboarding-handle").value = handle;
  fillAutoHandle("onboarding");
  showHandleHint("onboarding");
  // 第一次用 Google / Facebook 登入的人，可能其實是還沒連結的舊帳號
  document.getElementById("onboarding-link-existing").classList.toggle("hidden", !pendingOAuthProvider(user));
  showAuthPanel("onboarding");
  if (error) setAuthError("onboarding-error", error, document.getElementById("onboarding-handle"));
}

// ───────────── 舊帳號連結 Google / Facebook ─────────────
// 舊帳號的人第一次按「使用 Google 繼續」時，Supabase 會另外建一個空帳號，Google 就綁在那個空帳號上。
// 這時先確認原本帳號的密碼，刪掉空帳號，換成原本的帳號登入，進 App 後再跳去 Google 連結。
// 只用 Google / Facebook 登入、沒有用 Email 密碼註冊的帳號才算（回傳要連結的登入方式）
function pendingOAuthProvider(user) {
  const identities = user?.identities || [];
  if (identities.some((identity) => identity.provider === "email")) return "";
  const provider = identities.find((identity) => OAUTH_PROVIDERS[identity.provider])?.provider || user?.app_metadata?.provider || "";
  return OAUTH_PROVIDERS[provider] ? provider : "";
}
// 確認密碼用的另一個 client：不存登入狀態，不會換掉目前的登入
function createLinkCheckClient() {
  return window.supabase.createClient(supabaseConfig.url, supabaseConfig.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "habitly-link-check" }
  });
}
document.getElementById("link-existing-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.target.querySelector("button[type='submit']");
  const handleInput = document.getElementById("link-existing-handle");
  const passwordInput = document.getElementById("link-existing-password");
  const identifier = handleInput.value.trim().replace(/^@+/, "");
  const password = passwordInput.value;
  setAuthError("link-existing-error", "");
  if (!identifier) return setAuthError("link-existing-error", "請輸入原本帳號的 Email 或使用者 ID。", handleInput);
  if (!password) return setAuthError("link-existing-error", "請輸入原本帳號的密碼。", passwordInput);
  const current = authState.user;
  const provider = pendingOAuthProvider(current);
  if (!supabaseEnabled || !current || !provider) return setAuthError("link-existing-error", "找不到要連結的登入方式，請登出後重新登入再試。");
  const label = OAUTH_PROVIDERS[provider];
  let switching = false;
  setBusy(button, true);
  try {
    // 1. 確認原本帳號的密碼（舊帳號用 ID@系統網域 登入，和一般登入一樣也試以前的網域）
    const checker = createLinkCheckClient();
    const usingEmail = identifier.includes("@");
    const handle = cleanHandle(identifier);
    const email = usingEmail ? identifier.toLowerCase() : remoteEmail(handle);
    let { data, error } = await checker.auth.signInWithPassword({ email, password });
    if (!usingEmail && isInvalidCredentials(error)) {
      ({ data, error } = await checker.auth.signInWithPassword({ email: remoteEmail(handle, OLD_LEGACY_EMAIL_DOMAIN), password }));
    }
    if (error || !data?.session) {
      const message = isInvalidCredentials(error)
        ? (usingEmail ? "Email 或密碼錯誤。" : "使用者 ID 或密碼錯誤。用 Email 註冊的帳號，請輸入 Email。")
        : authErrorMessage(error, "沒辦法確認原本的帳號，請稍後再試。");
      setAuthError("link-existing-error", message, passwordInput);
      return;
    }
    // 2. 刪掉剛剛自動建立的空帳號，Google / Facebook 才能改連到原本的帳號（資料庫只准刪完全沒資料的帳號）
    // 空帳號刪掉後它的登入就失效了，這是預期中的，不是登入過期
    switching = true;
    expectedSignOuts += 1;
    const { error: deleteError } = await supabaseClient.rpc("delete_habitly_empty_account");
    if (deleteError) {
      await checker.auth.signOut({ scope: "local" });
      setAuthError("link-existing-error", authErrorMessage(deleteError, "沒辦法連結，請稍後再試。"));
      return;
    }
    // 3. 換成原本的帳號；完成兩步驟驗證、進 App 之後才跳去連結（resumeAccountLink）
    sessionStorage.setItem("habitly-link-after-login", provider);
    const { data: switched, error: switchError } = await supabaseClient.auth.setSession({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token
    });
    passwordInput.value = "";
    if (switchError || !switched?.session) {
      sessionStorage.removeItem("habitly-link-after-login");
      await signOutToLogin(`請用原本的帳號登入，再到「設定 → 帳號與安全」連結 ${label}。`);
      return;
    }
    await continueWithSession(switched.session);
  } catch (error) {
    setAuthError("link-existing-error", authErrorMessage(error, "沒辦法連結，請稍後再試。"));
  } finally {
    if (switching) expectedSignOuts -= 1;
    setBusy(button, false);
  }
});
// 進 App 後：接著跳去 Google / Facebook，把它連結到原本的帳號
async function resumeAccountLink() {
  const provider = sessionStorage.getItem("habitly-link-after-login");
  if (!provider) return;
  sessionStorage.removeItem("habitly-link-after-login");
  const label = OAUTH_PROVIDERS[provider];
  if (!label) return;
  try {
    await flushPersist();
  } catch (error) {
    console.error("連結前存檔失敗：", error);
  }
  showToast(`已登入原本的帳號，正在前往 ${label} 完成連結…`, "success");
  sessionStorage.setItem("habitly-pending-link", provider);
  const options = { redirectTo: appUrl() };
  if (provider === "google") options.queryParams = { prompt: "select_account" };
  const { error } = await supabaseClient.auth.linkIdentity({ provider, options });
  if (error) {
    sessionStorage.removeItem("habitly-pending-link");
    showToast(authErrorMessage(error, `沒辦法連結 ${label}，可以到「設定 → 帳號與安全」再試一次。`), "error");
  }
}
// 使用者 ID 不能和別人重複（查不到時先放行，資料庫也有擋重複）
async function handleAvailable(handle, userId) {
  const { data, error } = await supabaseClient.rpc("find_habitly_user", { target_handle: handle });
  if (error) {
    console.warn("無法檢查使用者 ID 是否重複：", error.message);
    return true;
  }
  return !data || data === userId;
}
async function createRemoteProfile(user, { name, handle }) {
  const localImport = readLocalImport(user);
  // 新帳號從空白開始，讓使用者自己選第一個習慣；從本機帳號搬過來的，原本的習慣和紀錄都留著
  const source = localImport?.data || { ...initialAppData, user: { ...initialAppData.user, bio: "" }, habits: [] };
  Object.keys(appData).forEach((key) => delete appData[key]);
  Object.assign(appData, JSON.parse(JSON.stringify(source)));
  appData.user = { ...initialAppData.user, bio: "", ...(source.user || {}), name, handle, id: user.id };
  appData.settings = { ...initialAppData.settings, ...(appData.settings || {}) };
  // 新的雲端帳號一定還沒選過要不要分享，從本機帳號搬過來的資料也一樣
  delete appData.settings.autoShareChosen;
  applyNotificationDefaults();
  const newData = JSON.stringify(appData);
  let result;
  try {
    // 只有剛才確認過沒有個人檔案時才建立（base 是空的）；已經有了就用 0，伺服器會擋下來，不會蓋掉原本的資料
    result = await saveCloudData(user.id, JSON.parse(newData), syncState.userId === user.id && !syncState.base ? syncState.revision : 0);
  } catch (error) {
    // 查的時候還沒有人用，存的時候被搶先了：資料庫會擋下來
    if (/habitly_profiles_handle_key/i.test(error?.message || "")) throw Object.assign(new Error(`@${handle} 已經有人用了，請換一個使用者 ID。`), { handleTaken: true });
    console.error("無法建立帳號資料：", error?.message || error);
    throw new Error(isNetworkError(error) ? "無法建立帳號資料，請檢查網路後再試一次。" : friendlyError(error.message) || "無法建立帳號資料，請檢查網路後再試一次。");
  }
  if (!authState.user) return;
  // 其他分頁或裝置已經先建立好了：直接用那一份
  if (!result?.ok) {
    await enterApp(user);
    return;
  }
  syncState = { userId: user.id, revision: result.revision, base: newData };
  localStorage.removeItem("habitly-local-import");
  saveAppDataCopy();
  safeSetItem("habitly-profile", JSON.stringify(appData.user));
  // 剛建立帳號：進到總覽後教他加到主畫面
  supabaseUser = user;
  saveReminderNudgeMemo({ installOffer: Date.now() });
  finishRemoteLogin(user);
  if (localImport) showToast("已把這台裝置上的習慣和紀錄帶進雲端帳號", "success");
  else showToast(`歡迎加入 Habitly，${name}！`, "success", { group: "welcome" });
  showLoginNotices(user);
}

// 進 App 後的提示：Email 改好了、第三方帳號連結成功…
function showLoginNotices(user) {
  if (authRedirect.type === "email_change" && !describeRedirectError(authRedirect)) showToast(`Email 已更新為 ${user.email}，之後請用它登入。`, "success");
  const pendingLink = sessionStorage.getItem("habitly-pending-link");
  if (pendingLink) {
    sessionStorage.removeItem("habitly-pending-link");
    const linked = (user.identities || []).some((identity) => identity.provider === pendingLink);
    if (linked && !describeRedirectError(authRedirect)) showToast(`已連結 ${OAUTH_PROVIDERS[pendingLink] || pendingLink} 帳號，之後也可以用它登入。`, "success");
  }
  // 從建立個人檔案的畫面改登入原本的帳號：接著去連結 Google / Facebook
  resumeAccountLink();
}

// 還沒進 App 時登出（兩步驟驗證、設定新密碼、建立個人檔案時按取消）：只登出這台裝置
async function signOutToLogin(message) {
  if (supabaseEnabled) await signOutHere();
  setRecoveryPending(false);
  authState.user = null;
  localStorage.removeItem("habitly-local-import");
  sessionStorage.removeItem("habitly-link-after-login");
  showAuthPanel("login");
  if (message) showToast(message, "error");
}

// ───────────── 登出與登入過期 ─────────────
// 自己要登出（或刪帳號、換帳號）時 expectedSignOuts 會大於 0；其他時候收到 SIGNED_OUT，就是登入失效了
const SIGNED_OUT_KEY = "habitly-signed-out-at";
const SESSION_ENDED_KEY = "habitly-session-ended";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let expectedSignOuts = 0;
let sessionEnding = false;
// 只登出這台裝置。伺服器連不上（或太久沒回應）也一定會清掉這台的登入資訊
async function signOutHere() {
  expectedSignOuts += 1;
  // 讓其他分頁知道是自己登出的，不是登入過期
  safeSetItem(SIGNED_OUT_KEY, String(Date.now()));
  try {
    const result = await Promise.race([supabaseClient.auth.signOut({ scope: "local" }), wait(5000)]);
    if (result?.error) console.warn("登出時沒有連上伺服器：", result.error.message);
  } catch (error) {
    console.warn("登出時發生錯誤：", error);
  } finally {
    if (supabaseClient.auth.storageKey) localStorage.removeItem(supabaseClient.auth.storageKey);
    expectedSignOuts -= 1;
  }
}
// 登入失效：可能是過期、在別的裝置改了密碼，或在同一個瀏覽器的其他分頁登出。
// 重新載入回到登入畫面，背景的更新和通知輪詢就全部停掉，畫面上也不會留著前一個帳號的東西。
// 這裡在 onAuthStateChange 裡執行，不能呼叫 Supabase，只把還沒同步的紀錄寫進這台裝置
function handleSessionEnded(switched = false) {
  if (sessionEnding) return;
  const reason = Date.now() - Number(localStorage.getItem(SIGNED_OUT_KEY) || 0) < 15000 ? "tab" : "expired";
  if (!supabaseUser) {
    // 還沒進 App：開機時由 bootSupabaseAuth 說明；停在驗證碼、建立檔案這些畫面時回到登入
    if (!authState.user) {
      if (authState.panel === "loading") authState.ended = reason;
      return;
    }
    const userId = authState.user.id;
    setRecoveryPending(false);
    if (!switched) stopReminderPush();
    authState.user = null;
    // 其他分頁換成別的帳號登入了：重新載入，進到那個帳號
    if (switched) {
      sessionEnding = true;
      window.location.reload();
      return;
    }
    showSessionEnded({ reason, userId });
    return;
  }
  sessionEnding = true;
  discardShareAsk();
  // 取消這台裝置的推播。不等它做完：重新載入後確定沒有登入時會再取消一次
  if (!switched) stopReminderPush();
  // 還沒寫進這台裝置的變更現在寫好。已經寫好、後來不見的，是登出的分頁幫忙傳上去了，不用再留
  const unsaved = Boolean(persistTimer) || (syncPending && unsyncedKept !== "device");
  stopPersisting();
  if (unsaved) keepUnsynced();
  const ended = { reason, userId: supabaseUser.id, lost: unsaved && !unsyncedKept };
  supabaseUser = null;
  authState.user = null;
  try {
    if (!switched || ended.lost) sessionStorage.setItem(SESSION_ENDED_KEY, JSON.stringify(ended));
  } catch {
    // 連這個分頁的空間也滿了：只是少一句說明
  }
  window.location.reload();
}
function showSessionEnded({ reason, userId, lost }, { toast = true } = {}) {
  const expired = reason !== "tab";
  const kept = storedUnsynced().filter((record) => !userId || record.userId === userId);
  const ended = expired ? "登入已過期，請重新登入。" : "你已經在其他分頁登出了。";
  const note = lost ? "這台裝置的儲存空間滿了，還沒同步的紀錄沒辦法留下來。"
    : kept.some((record) => record.storage === sessionStorage) ? "這台裝置的儲存空間滿了，還沒同步的紀錄只暫存在這個分頁，請不要關掉它，登入後會自動補上。"
    : kept.length ? "還沒同步的紀錄留在這台裝置，登入後會自動補上。" : "";
  showAuthPanel("login", { subtitle: ended + note });
  if (expired && toast) showToast("登入已過期，請重新登入。", "error");
}

let supabaseUser = null;
// 共同習慣：groupId → 小組摘要（成員、今天完成人數），登入後從 Supabase 載入
const groupState = { byId: new Map(), loaded: false, error: "" };
const groupSyncTimers = new Map();
if (supabaseEnabled) {
  supabaseClient.auth.onAuthStateChange((event, session) => {
    // 不論信件連結是哪一種格式，從重設密碼的信回來都會收到這個事件（這裡不能再呼叫 Supabase，只記下來）
    if (event === "PASSWORD_RECOVERY") setRecoveryPending(true);
    if (event === "SIGNED_OUT" && !expectedSignOuts) handleSessionEnded();
    // 其他分頁換了另一個帳號登入：這裡還是前一個帳號的畫面（包括停在驗證碼、建立個人檔案），再存檔就會寫進別人的帳號
    const currentId = supabaseUser?.id || authState.user?.id;
    if (session?.user?.id && currentId && session.user.id !== currentId && !expectedSignOuts) handleSessionEnded(true);
  });
  bootSupabaseAuth();
} else {
  showAuthPanel("login");
}

const views = document.querySelectorAll(".view");
const navItems = document.querySelectorAll(".nav-item[data-view], .mobile-nav-item[data-view]");

let currentViewId = document.querySelector(".view.active")?.id || "overview";
function showView(viewId) {
  if (viewId === currentViewId) return;
  currentViewId = viewId;
  views.forEach((view) => view.classList.toggle("active", view.id === viewId));
  navItems.forEach((item) => {
    const active = item.dataset.view === viewId;
    item.classList.toggle("active", active);
    if (item.classList.contains("mobile-nav-item")) item.setAttribute("aria-current", active ? "page" : "false");
  });
  window.scrollTo({ top: 0 });
  queueBackSync();
  queueSetupAsk();
}

// ───────────── 手機的返回鍵和返回手勢 ─────────────
// 按返回先關掉最上面的視窗，再回到總覽，最後才離開 App。
// 作法：每開一層（視窗、或離開總覽）就在瀏覽紀錄多放一筆，自己關掉時再把那一筆收回來。
// 捲動位置由 App 自己決定，不讓瀏覽器在返回時跳回舊位置
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
let backDepth = 0;
let backTravelTimer = null;
let backSyncTimer = null;
let pageLeaving = false;
function wantedBackDepth() {
  return document.querySelectorAll(".modal-backdrop.open").length + (currentViewId === "overview" ? 0 : 1) + authBackDepth();
}
function travelBack(steps) {
  // 等瀏覽器真的退回去再繼續；萬一沒有回應也不會卡住
  backTravelTimer = setTimeout(() => {
    backTravelTimer = null;
    backDepth = Number(history.state?.habitlyDepth) || 0;
  }, 800);
  history.go(-steps);
}
function syncBackDepth() {
  if (backTravelTimer || pageLeaving) return;
  const wanted = wantedBackDepth();
  if (wanted < backDepth) {
    travelBack(backDepth - wanted);
    return;
  }
  while (backDepth < wanted) {
    backDepth += 1;
    history.pushState({ ...history.state, habitlyDepth: backDepth }, "");
  }
}
// 多開一層要馬上記下來，手機比較慢時立刻按返回也不會離開 App；
// 關掉的先等一下，可能馬上又開另一個視窗
function queueBackSync() {
  clearTimeout(backSyncTimer);
  if (wantedBackDepth() > backDepth) syncBackDepth();
  else backSyncTimer = setTimeout(syncBackDepth, 0);
}
function goBackOneLayer() {
  if (authBackDepth()) goBackInAuth();
  else if (postMenuState.button) closePostMenu();
  else if (!closeTopModal() && currentViewId !== "overview") showView("overview");
}
window.addEventListener("popstate", (event) => {
  const steps = backDepth - (Number(event.state?.habitlyDepth) || 0);
  backDepth -= steps;
  if (backTravelTimer) {
    clearTimeout(backTravelTimer);
    backTravelTimer = null;
  } else {
    for (let step = 0; step < steps; step += 1) goBackOneLayer();
  }
  // 沒關成（例如還沒儲存、選擇留下）就把那一筆補回去
  queueBackSync();
});
// 頁面要離開時不再動瀏覽紀錄；有些連結（例如打開驗證 App）只是通知一聲、其實沒離開，過一下就恢復
["beforeunload", "pagehide"].forEach((type) => window.addEventListener(type, () => {
  pageLeaving = true;
  setTimeout(() => {
    pageLeaving = false;
    queueBackSync();
  }, 3000);
}));
window.addEventListener("pageshow", () => {
  pageLeaving = false;
  queueBackSync();
});
// 重新整理後視窗都關了，上次留下的那幾筆先收回來
if (Number(history.state?.habitlyDepth) > 0) {
  backDepth = Number(history.state.habitlyDepth);
  queueBackSync();
}

// 再點一次目前所在的分頁：平滑捲回最上面（和手機 App 的分頁列一樣）
navItems.forEach((item) => item.addEventListener("click", () => {
  if (item.dataset.view === currentViewId) window.scrollTo({ top: 0, behavior: reducedMotion.matches ? "auto" : "smooth" });
  else showView(item.dataset.view);
}));
// 頁面往下捲時，頂列下方出現分隔線
const topbar = document.querySelector(".topbar");
const syncTopbar = () => topbar?.classList.toggle("scrolled", window.scrollY > 4);
window.addEventListener("scroll", syncTopbar, { passive: true });
syncTopbar();
document.querySelectorAll(".nav-item[data-view='community'], .mobile-nav-item[data-view='community']").forEach((item) => item.addEventListener("click", () => loadFeed()));
document.querySelectorAll("[data-view-link]").forEach((item) => item.addEventListener("click", () => showView(item.dataset.viewLink)));

const modal = document.getElementById("modal");
const openModalButtons = [document.getElementById("open-add")];
openModalButtons.forEach((button) => button?.addEventListener("click", () => openCreateHabit()));
document.getElementById("close-modal").addEventListener("click", () => modal.classList.remove("open"));

const reflectionModal = document.getElementById("reflection-modal");
let reflectionHabit = null;
let reflectionMedia = [];
let reflectionUploads = [];
let reflectionSaving = false;
// ───────────── 打卡的照片和影片：存在 Supabase 的私人檔案空間 ─────────────
// 紀錄裡只存檔案路徑 { type, path }，要顯示時才換成一小時有效的網址。
// 舊版把照片直接存成文字（data:…）放在紀錄裡，登入後會自動搬到雲端。
const CHECKIN_MEDIA_BUCKET = "habitly-checkin-media";
const MAX_PHOTO_BYTES = 20 * 1024 * 1024;
const MAX_VIDEO_BYTES = 30 * 1024 * 1024;
const LOCAL_MEDIA_BYTES = 2 * 1024 * 1024;
const MEDIA_HINT = "照片會自動壓縮，影片最大 30 MB，只有你自己看得到。";
const VIDEO_TYPES = { mp4: "video/mp4", m4v: "video/x-m4v", mov: "video/quicktime", webm: "video/webm", "3gp": "video/3gpp" };
const mediaUrlCache = new Map();
function canUseCloudMedia() {
  return Boolean(supabaseEnabled && supabaseUser && supabaseClient);
}
function logMediaItems(log) {
  return log?.media || (log?.photo ? [{ type: "image", data: log.photo }] : []);
}
function mediaPaths(items) {
  return (items || []).map((item) => item?.path).filter(Boolean);
}
function isInlineMedia(item) {
  return String(item?.data || "").startsWith("data:");
}
function videoContentType(file, name = file.name) {
  if (Object.values(VIDEO_TYPES).includes(file.type)) return file.type;
  return VIDEO_TYPES[String(name || "").split(".").pop().toLowerCase()] || "";
}
function videoExtension(contentType) {
  return Object.keys(VIDEO_TYPES).find((key) => VIDEO_TYPES[key] === contentType) || "mp4";
}
function cachedMediaUrl(path) {
  const hit = mediaUrlCache.get(path);
  return hit && hit.expires > Date.now() + 60 * 1000 ? hit.url : "";
}
async function signMediaPaths(paths) {
  const missing = [...new Set(paths.filter(Boolean))].filter((path) => !cachedMediaUrl(path));
  if (!missing.length || !canUseCloudMedia()) return;
  const { data, error } = await supabaseClient.storage.from(CHECKIN_MEDIA_BUCKET).createSignedUrls(missing, 3600);
  if (error) {
    console.warn("無法取得照片網址：", error.message);
    return;
  }
  (data || []).forEach((entry) => {
    if (entry?.path && entry.signedUrl) mediaUrlCache.set(entry.path, { url: entry.signedUrl, expires: Date.now() + 3600 * 1000 });
  });
}
// 先把照片影片的位置放好，拿到雲端網址後再補上
function setMediaSource(element, item) {
  const direct = item.preview || item.data;
  if (direct) {
    element.src = direct;
    return;
  }
  const url = cachedMediaUrl(item.path);
  if (url) element.src = url;
  else if (item.path) element.dataset.mediaPath = item.path;
}
async function hydrateMedia(container) {
  const pending = [...container.querySelectorAll("[data-media-path]")];
  if (!pending.length) return;
  await signMediaPaths(pending.map((element) => element.dataset.mediaPath));
  pending.forEach((element) => {
    const url = cachedMediaUrl(element.dataset.mediaPath);
    if (!url) return;
    element.src = url;
    element.removeAttribute("data-media-path");
  });
}
function newMediaId() {
  return window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
async function uploadCheckinMedia(type, blob, contentType) {
  const extension = type === "video" ? videoExtension(contentType) : "jpg";
  const path = `${supabaseUser.id}/${newMediaId()}.${extension}`;
  // 每個檔案的名稱都是新的，內容不會換，只有本人看得到：瀏覽器可以一直留著。
  // 公開的貼文照片和大頭貼不能這樣設：刪掉以後，拿到網址的人還可能看到快取裡的那張
  const { error } = await supabaseClient.storage.from(CHECKIN_MEDIA_BUCKET).upload(path, blob, { contentType, upsert: false, cacheControl: "31536000" });
  return error ? { error } : { item: { type, path } };
}
// 舊格式（data:）的照片影片：照片重新壓縮後上傳，影片直接上傳
async function uploadInlineMedia(item) {
  const source = await (await fetch(item.data)).blob();
  if (item.type === "video") {
    const contentType = videoContentType(source, item.name || "");
    if (!contentType) throw new Error("影片格式不支援");
    return uploadCheckinMedia("video", source, contentType);
  }
  return uploadCheckinMedia("image", await compressImage(source), "image/jpeg");
}
function removeCheckinMedia(paths) {
  const list = [...new Set((paths || []).filter(Boolean))];
  if (!list.length || !canUseCloudMedia()) return;
  supabaseClient.storage.from(CHECKIN_MEDIA_BUCKET).remove(list).then(({ error }) => {
    if (error) console.warn("無法刪除雲端的照片：", error.message);
  });
}
// 清除資料時：自己資料夾裡的照片影片全部刪掉（包含之前沒清乾淨的）
async function removeAllCheckinMedia() {
  if (!canUseCloudMedia()) return;
  const bucket = supabaseClient.storage.from(CHECKIN_MEDIA_BUCKET);
  for (let round = 0; round < 50; round += 1) {
    const { data, error } = await bucket.list(supabaseUser.id, { limit: 1000 });
    if (error || !data?.length) return;
    const { data: removed, error: removeError } = await bucket.remove(data.map((file) => `${supabaseUser.id}/${file.name}`));
    if (removeError || !removed?.length) return;
  }
}
// 登入後把舊格式的照片一筆一筆搬到雲端；搬不動的先留著，下次登入再試
let mediaMigrationRunning = false;
async function migrateInlineMedia() {
  if (mediaMigrationRunning || !canUseCloudMedia()) return;
  mediaMigrationRunning = true;
  let moved = 0;
  try {
    for (const habit of [...appData.habits]) {
      for (const log of [...(habit.logs || [])]) {
        const items = logMediaItems(log);
        if (!items.some(isInlineMedia)) continue;
        const next = [];
        const uploaded = [];
        for (const item of items) {
          if (!isInlineMedia(item)) {
            next.push(item);
            continue;
          }
          try {
            const result = await uploadInlineMedia(item);
            if (result.error) throw result.error;
            next.push(result.item);
            uploaded.push(result.item.path);
          } catch (error) {
            console.warn("舊照片搬到雲端失敗，下次登入再試：", error?.message || error);
            next.push(item);
          }
        }
        if (!uploaded.length) continue;
        // 搬的途中剛好改了這筆紀錄或刪了習慣：不動它，剛上傳的檔案刪掉
        if (!appData.habits.includes(habit) || !(habit.logs || []).includes(log)) {
          removeCheckinMedia(uploaded);
          continue;
        }
        log.media = next;
        delete log.photo;
        moved += uploaded.length;
        // 每搬完一筆就馬上存好（不等延後存檔），中途關掉也不會重複上傳
        persistCurrentData();
        await flushPersist();
      }
    }
  } finally {
    mediaMigrationRunning = false;
    if (moved) renderHabitDetails();
  }
}
function releaseReflectionMedia() {
  reflectionMedia.forEach((item) => {
    if (item.preview) URL.revokeObjectURL(item.preview);
  });
}
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result));
    reader.addEventListener("error", () => reject(new Error("無法讀取檔案")));
    reader.readAsDataURL(blob);
  });
}
// 存檔時才上傳新加的照片影片，舊格式的也順便搬上雲端；沒登入時照舊存在這台裝置
async function prepareReflectionMedia(hint) {
  const result = [];
  for (const [index, item] of reflectionMedia.entries()) {
    if (item.path) {
      result.push({ type: item.type, path: item.path });
      continue;
    }
    if (!canUseCloudMedia()) {
      if (item.data) {
        result.push({ type: item.type, data: item.data, ...(item.name ? { name: item.name } : {}) });
        continue;
      }
      if (item.blob.size > LOCAL_MEDIA_BYTES) throw new Error(`「${item.name || "檔案"}」超過 2 MB：沒登入時照片影片存在這台裝置，空間有限。`);
      result.push({ type: item.type, data: await blobToDataUrl(item.blob), name: item.name || "" });
      continue;
    }
    hint.textContent = `上傳中…（${index + 1}/${reflectionMedia.length}）`;
    if (!item.blob) {
      // 舊格式搬不上去就先照舊保留，不擋住存檔
      try {
        const upload = await uploadInlineMedia(item);
        if (upload.error) throw upload.error;
        reflectionUploads.push(upload.item.path);
        item.path = upload.item.path;
        delete item.data;
        result.push(upload.item);
      } catch (error) {
        console.warn("舊照片搬到雲端失敗：", error?.message || error);
        result.push({ type: item.type, data: item.data, ...(item.name ? { name: item.name } : {}) });
      }
      continue;
    }
    const upload = await uploadCheckinMedia(item.type, item.blob, item.contentType);
    if (upload.error) throw new Error(`「${item.name || "照片"}」上傳失敗：${friendlyError(upload.error.message)}`);
    reflectionUploads.push(upload.item.path);
    item.path = upload.item.path;
    delete item.blob;
    result.push(upload.item);
  }
  return result;
}
function openRecordEditor(record) {
  reflectionHabit = record;
  const log = (record.habit.logs || []).find((item) => item.date === record.date);
  const isToday = record.date === currentDateKey();
  document.getElementById("reflection-title").textContent = record.habit.name;
  document.getElementById("reflection-date").textContent = formatDayTitle(record.date);
  // 還沒有紀錄的日子，點進來多半是要打卡或補打卡，先選「完成」
  setReflectionStatus(log?.status || "completed");
  document.getElementById("reflection-note").value = log?.note || "";
  document.getElementById("reflection-media").value = "";
  releaseReflectionMedia();
  reflectionMedia = logMediaItems(log).map((item) => ({ ...item }));
  reflectionUploads = [];
  document.getElementById("reflection-media-hint").textContent = MEDIA_HINT;
  // 已經完成過的紀錄不再重複分享；選過分享的人預設勾選，還沒選過或選了只給自己看的人預設不勾
  // offerShare：剛用一鍵打卡完成、還沒分享出去，按「寫心得」進來時仍可分享（連同筆記一起）
  const shareToggle = document.getElementById("reflection-share");
  const canShare = Boolean(supabaseEnabled && supabaseUser) && !accountSuspended() && (log?.status !== "completed" || record.offerShare) && isToday;
  shareToggle.checked = canShare && autoShareEnabled();
  record.canShare = canShare;
  syncReflectionShare();
  const groupHint = document.getElementById("reflection-group-hint");
  const sharedHabit = Boolean(record.habit.groupId && supabaseEnabled && supabaseUser);
  groupHint.classList.toggle("hidden", !sharedHabit);
  groupHint.textContent = sharedHabit ? "這是共同習慣：夥伴和你核准的粉絲，會看到你這天有沒有完成。沒有分享的筆記和照片，只有你看得到。" : "";
  renderReflectionMedia();
  record.initial = reflectionSnapshot();
  reflectionModal.classList.add("open");
}
function reflectionStatus() {
  return reflectionModal.querySelector('input[name="reflection-status"]:checked')?.value || "completed";
}
function setReflectionStatus(status) {
  reflectionModal.querySelectorAll('input[name="reflection-status"]').forEach((input) => { input.checked = input.value === status; });
}
// 只有選「完成」才會分享，選其他狀態時把分享選項收起來
function syncReflectionShare() {
  const visible = Boolean(reflectionHabit?.canShare) && reflectionStatus() === "completed";
  document.getElementById("reflection-share").closest(".share-toggle").classList.toggle("hidden", !visible);
}
reflectionModal.addEventListener("change", (event) => {
  if (event.target.name === "reflection-status") syncReflectionShare();
});
// 用來判斷關閉視窗時有沒有還沒儲存的修改
function reflectionSnapshot() {
  return JSON.stringify([reflectionStatus(), document.getElementById("reflection-note").value.trim(), reflectionMedia.map((item) => item.path || item.preview || item.src || item.name || "")]);
}
// 打卡自動分享：一定要自己選過分享才算開。預設值也會存成 autoShare: true，所以不能只看它；
// 沒選過的人沒有 autoShareChosen 這個欄位（不要放進 initialAppData 的預設值，合併時會蓋掉別台裝置的選擇）
function autoShareEnabled() {
  return settings.autoShareChosen === true && settings.autoShare !== false;
}
function autoShareUnanswered() {
  return settings.autoShareChosen !== true && settings.autoShare !== false;
}
function setAutoShare(on) {
  settings.autoShare = on;
  settings.autoShareChosen = true;
  // 改成不分享：還在排隊等補發的也不發了
  if (!on) localStorage.removeItem(PENDING_SHARE_KEY);
  saveSettings();
}
function renderReflectionMedia() {
  const list = document.getElementById("reflection-media-list");
  list.innerHTML = "";
  reflectionMedia.forEach((item, index) => {
    const wrapper = document.createElement("div");
    wrapper.className = "reflection-media-wrapper";
    const preview = document.createElement(item.type === "video" ? "video" : "img");
    setMediaSource(preview, item);
    preview.controls = item.type === "video";
    preview.className = "reflection-media-item";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-media";
    remove.textContent = "×";
    remove.setAttribute("aria-label", item.type === "video" ? "移除影片" : "移除照片");
    remove.addEventListener("click", () => {
      if (reflectionSaving) return;
      const [removed] = reflectionMedia.splice(index, 1);
      if (removed?.preview) URL.revokeObjectURL(removed.preview);
      renderReflectionMedia();
    });
    wrapper.append(preview, remove);
    list.appendChild(wrapper);
  });
  hydrateMedia(list);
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
// 總覽的打卡圓圈：和「我的習慣」一樣放在右邊，點一下就完成；已完成的點開可以查看或修改今天的紀錄
function bindHabitCheck(check, habit) {
  const status = getHabitStatus(habit);
  check.innerHTML = uiIcon("check");
  check.classList.toggle("done", status === "completed");
  check.classList.toggle("missed", status === "missed");
  check.setAttribute("aria-label", status === "completed" ? `${habit.name}：今天已完成，查看紀錄`
    : status === "missed" ? `${habit.name}：今天記為沒做到，點一下改成完成` : `${habit.name}：打卡`);
  check.addEventListener("click", () => quickComplete(habit, currentDateKey()));
}
// 一鍵打卡：點一下就記成完成，不用再開視窗；提示裡可以「復原」，或「寫心得」補上筆記和照片。
// 已經完成的再點一次，打開紀錄查看或修改。
const recentQuickCompletes = new Map();
function quickComplete(habit, date) {
  const recentKey = `${habit.id}|${date}`;
  if (isHabitCompletedOn(habit, date)) {
    // 連點兩下時，第二下不要馬上打開紀錄視窗
    if (Date.now() - (recentQuickCompletes.get(recentKey) || 0) < 700) return;
    openRecordEditor({ habit, date });
    return;
  }
  recentQuickCompletes.set(recentKey, Date.now());
  habit.logs = habit.logs || [];
  const index = habit.logs.findIndex((entry) => entry.date === date);
  const previous = index >= 0 ? habit.logs[index] : null;
  const applied = previous ? { ...previous, status: "completed" } : { date, status: "completed", note: "", media: [] };
  if (index >= 0) habit.logs[index] = applied;
  else habit.logs.push(applied);
  const isToday = date === currentDateKey();
  const canShare = isToday && Boolean(supabaseEnabled && supabaseUser) && !accountSuspended();
  const checkin = { habit, date, applied, previous, isToday, canShare };
  afterRecordSaved(habit);
  cheerCheckin(habit, date);
  if (canShare && autoShareUnanswered() && shareAskedOn !== date) {
    // 還沒選過要不要分享：打卡先寫進這台裝置，再問一次
    flushPersist();
    openShareAsk(checkin);
    return;
  }
  showQuickCompleteToast(checkin, canShare && autoShareEnabled());
}
// 打卡完成的提示。share：自己選過公開才會是 true；等提示收起來（沒按復原）才發佈
function showQuickCompleteToast({ habit, date, applied, previous, isToday, canShare }, share) {
  let sharing = share;
  const shareNoted = sharing && setPendingShare(habit.id, true);
  const cancelShare = () => {
    if (sharing) setPendingShare(habit.id, false);
    sharing = false;
  };
  const toast = showCheckinToast(habit, date, {
    details: sharing ? ["會分享到動態"] : [],
    actions: [
      {
        label: "寫心得",
        onClick: () => {
          cancelShare();
          openRecordEditor({ habit, date, offerShare: canShare });
        }
      },
      {
        label: "復原",
        onClick: () => {
          cancelShare();
          undoQuickComplete(habit, date, applied, previous);
        }
      }
    ],
    onClose: () => {
      if (pendingShareToast === toast) pendingShareToast = null;
      if (!sharing) return;
      if (appData.habits.includes(habit) && isHabitCompletedOn(habit, date)) {
        // 提示停很久時，可能已經由另一個分頁補發了
        withShareLock(() => (shareNoted && !readPendingShares()[habit.id] ? false : shareCheckin(habit)));
      } else cancelShare();
    }
  }, isToday);
  if (sharing) pendingShareToast = toast;
}
// ───────────── 第一次打卡：分享給粉絲或只給自己看 ─────────────
// 還沒選過的人一鍵打今天的卡時問一次。打卡在問之前就存好了；沒有明確選分享（關掉、離開、登出）就不發，之後也不補發。
const SHARE_ASK_GUARD = 700;
const SHARE_ASK_AFTER = 400;
const shareAskModal = document.getElementById("share-ask-modal");
// 正在問的那次打卡：{ checkin, userId, shown, readyFrom }；shown 是畫面上的內容，readyFrom 是從什麼時候開始算 0.7 秒
let shareAsk = null;
let shareAskClosedAt = -Infinity;
// 選完視窗就關了，但手可能還按著 Enter 或空白鍵：放開之前，重複觸發的都不算
let shareAskKeyHeld = false;
// 今天問過了（只記在這次開啟的 App 裡）：關掉沒選的人，同一天不再問
let shareAskedOn = "";
document.getElementById("share-ask-public").insertAdjacentHTML("afterbegin", uiIcon("people"));
document.getElementById("share-ask-private").insertAdjacentHTML("afterbegin", uiIcon("person"));
function renderShareAsk() {
  const { name } = shareAsk.checkin.habit;
  if (shareAsk.shown === name) return;
  // 剛打開，或開著的時候別的裝置改了習慣名稱：文字換了就重新算 0.7 秒，看清楚了才按得到
  shareAsk.shown = name;
  shareAsk.readyFrom = performance.now();
  document.getElementById("share-ask-habit").textContent = name;
}
function openShareAsk(checkin) {
  shareAsk = { checkin, userId: supabaseUser.id, shown: "", readyFrom: 0 };
  shareAskedOn = checkin.date;
  // 「點右邊的圓圈打卡」已經做到了，先收起來，不要蓋在視窗上
  toastRegion.querySelectorAll('.toast[data-group="starter"]:not(.leaving)').forEach(dismissToast);
  renderShareAsk();
  shareAskModal.classList.add("open");
  const dialog = shareAskModal.querySelector(".modal");
  dialog.scrollTop = 0;
  updateInstallNudge();
  // 焦點放在視窗本身，不放在任何一個選項：不預選，按著 Enter 也不會誤選
  dialog.focus({ preventScroll: true });
}
function hideShareAsk() {
  const ask = shareAsk;
  shareAsk = null;
  shareAskClosedAt = performance.now();
  shareAskKeyHeld = true;
  shareAskModal.classList.remove("open");
  updateInstallNudge();
  return ask;
}
// 登出或換帳號：關掉視窗，不存選擇也不發
function discardShareAsk() {
  if (shareAsk) hideShareAsk();
}
// answer："public"、"private"，或空的（關掉、沒選）
function answerShareAsk(answer) {
  if (!shareAsk) return;
  const { checkin, userId } = hideShareAsk();
  if (sessionEnding || loggingOut || supabaseUser?.id !== userId) return;
  const { habit, date } = checkin;
  if (answer) {
    setAutoShare(answer === "public");
    flushPersist();
  }
  focusAfterShareAsk(habit);
  // 回答前習慣被刪掉、打卡被取消（別的裝置同步過來）：只存選擇
  if (!appData.habits.includes(habit) || !isHabitCompletedOn(habit, date)) return;
  // 過了午夜才回答：打卡是昨天的，也只存選擇不發文
  showQuickCompleteToast(checkin, answer === "public" && date === currentDateKey());
}
// 焦點回到剛才打卡的地方；畫面重畫過，所以找同一個習慣的圓圈
function focusAfterShareAsk(habit) {
  const visible = (element) => element.getClientRects().length > 0;
  const top = [...document.querySelectorAll(".modal-backdrop.open")].pop();
  const target = top
    ? [...top.querySelectorAll("#habit-page-check, .close-modal")].sort((a, b) => Number(b.id === "habit-page-check") - Number(a.id === "habit-page-check")).find(visible)
    : [...document.querySelectorAll(`[data-habit-id="${CSS.escape(habit.id)}"] .habit-check`)].find(visible);
  target?.focus({ preventScroll: true });
}
// 同步之後：已經在別的裝置選過就不用再問（這次打卡不發）；還沒選過就更新文字
function refreshShareAsk() {
  if (!shareAsk) return;
  if (autoShareUnanswered()) renderShareAsk();
  else answerShareAsk("");
}
[["share-ask-public", "public"], ["share-ask-private", "private"]].forEach(([id, answer]) => {
  document.getElementById(id).addEventListener("click", (event) => {
    if (shareAsk && event.timeStamp - shareAsk.readyFrom >= SHARE_ASK_GUARD) answerShareAsk(answer);
  });
});
document.getElementById("close-share-ask").addEventListener("click", () => answerShareAsk(""));
// 連點兩下：視窗剛出現（或文字剛換）時不接受點擊，才不會誤選；剛選完也擋一下，第二下才不會點到後面別的習慣。
// 鍵盤、返回鍵和下滑關閉送出的點擊 detail 是 0，不受影響
document.addEventListener("click", (event) => {
  if (!event.detail) return;
  const tooSoon = shareAsk ? event.timeStamp - shareAsk.readyFrom < SHARE_ASK_GUARD : event.timeStamp - shareAskClosedAt < SHARE_ASK_AFTER;
  if (!tooSoon) return;
  event.preventDefault();
  event.stopPropagation();
}, true);
// 用鍵盤選完還按著不放：焦點已經回到打卡的圓圈，不能讓它接著打開寫心得
document.addEventListener("keydown", (event) => {
  if (!shareAskKeyHeld || !["Enter", " "].includes(event.key)) return;
  if (!event.repeat) {
    shareAskKeyHeld = false;
    return;
  }
  event.preventDefault();
  event.stopPropagation();
}, true);
document.addEventListener("keyup", () => {
  shareAskKeyHeld = false;
}, true);
// 用 Tab 移動時，焦點留在視窗裡循環
document.addEventListener("keydown", (event) => {
  if (!shareAsk || event.key !== "Tab") return;
  const buttons = [...shareAskModal.querySelectorAll("button")];
  const index = buttons.indexOf(document.activeElement);
  const next = event.shiftKey ? (index <= 0 ? buttons.length - 1 : index - 1) : (index + 1) % buttons.length;
  event.preventDefault();
  buttons[next].focus();
});
// 自動分享要等打卡提示收起來才發，還沒發出去的先記在這台裝置上：
// 切到別的 App 就不等了、馬上發；沒發成的（App 被關掉、沒有網路）當天連得上時再補發。
const PENDING_SHARE_KEY = "habitly-pending-shares";
const PENDING_SHARE_WAIT = 15000;
const sharingHabits = new Set();
let pendingShareToast = null;
let resumingShares = false;
// 今天還沒發出去的：{ 習慣編號: 打卡的時間 }；換了帳號或過了一天就不算。
// chosen：選過公開之後才排進來的。舊版 App 沒問過就排隊的沒有這個標記，一律不算，之後才選公開也不會跟著發出去
function readPendingShares() {
  try {
    const saved = JSON.parse(localStorage.getItem(PENDING_SHARE_KEY) || "null");
    if (saved && saved.userId === supabaseUser?.id && saved.date === currentDateKey() && saved.chosen === true && isPlainObject(saved.habits)) return saved.habits;
  } catch {
    // 讀不懂就當作沒有
  }
  return {};
}
function setPendingShare(habitId, pending) {
  const habits = readPendingShares();
  if (pending) habits[habitId] = Date.now();
  else delete habits[habitId];
  try {
    if (supabaseUser && Object.keys(habits).length) localStorage.setItem(PENDING_SHARE_KEY, JSON.stringify({ userId: supabaseUser.id, date: currentDateKey(), chosen: true, habits }));
    else localStorage.removeItem(PENDING_SHARE_KEY);
    return true;
  } catch {
    // 寫不進去也沒關係，只是 App 被關掉時不能補發
    return false;
  }
}
// 同一時間只有一個分頁在分享，才不會兩個分頁各發一次；等太久就算了，下次連線時再補
async function withShareLock(task) {
  if (!navigator.locks) return task();
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 10000);
  try {
    return await navigator.locks.request("habitly-share", { signal: abort.signal }, () => {
      clearTimeout(timer);
      return task();
    });
  } catch (error) {
    if (error?.name !== "AbortError") throw error;
    return false;
  }
}
async function shareCheckin(habit) {
  // 等待的時候改成不分享了（在設定關掉，或別的裝置選了只給自己看），或帳號停用了：不發
  if (!autoShareEnabled() || accountSuspended()) {
    setPendingShare(habit.id, false);
    return false;
  }
  if (sharingHabits.has(habit.id)) return false;
  sharingHabits.add(habit.id);
  try {
    return await shareHabitToFeed(habit, "", { auto: true });
  } finally {
    sharingHabits.delete(habit.id);
  }
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden && pendingShareToast) dismissToast(pendingShareToast);
});
// 補發今天沒發成的。剛打的卡先不管：提示可能還在畫面上，或正在發
async function resumePendingShares() {
  if (resumingShares || !supabaseUser || !pendingShareIds().length) return;
  resumingShares = true;
  try {
    await withShareLock(resumeSharesLocked);
  } finally {
    resumingShares = false;
  }
}
function pendingShareIds() {
  return Object.entries(readPendingShares())
    .filter(([id, time]) => !sharingHabits.has(id) && Date.now() - time > PENDING_SHARE_WAIT)
    .map(([id]) => id);
}
async function resumeSharesLocked() {
  await accountStatusReady();
  // 等鎖的時候別的分頁可能已經發完了，重新看一次
  const ids = supabaseUser ? pendingShareIds() : [];
  if (!ids.length) return;
  if (accountSuspended()) {
    ids.forEach((id) => setPendingShare(id, false));
    return;
  }
  // 可能其實發出去了，只是還沒收到回覆 App 就關了：先看今天發過哪些，才不會重複
  const today = currentDateKey();
  const { data, error } = await supabaseClient.from("habitly_posts").select("habit").eq("user_id", supabaseUser.id).gte("created_at", keyToDate(today).toISOString());
  if (error) return;
  let shared = 0;
  for (const id of ids) {
    const habit = appData.habits.find((item) => item.id === id);
    // 兩邊都有共同習慣編號時只比編號：可能有兩個同名、但不同的共同習慣
    const posted = habit && (data || []).some(({ habit: shared }) => shared && (habit.groupId && shared.group_id ? shared.group_id === habit.groupId : shared.name === publicHabitName(habit)));
    // 這個分頁還看不到打卡：可能是別的分頁剛打的、還沒同步過來。先留著，過了今天就不算；自己取消打卡時會直接拿掉（afterRecordSaved）
    if (!posted && !(habit && isHabitCompletedOn(habit, today))) continue;
    if (posted || !autoShareEnabled()) setPendingShare(id, false);
    else if (await shareCheckin(habit)) shared += 1;
    else if (shareRateLimited) {
      // 到了次數上限，剩下的也發不出去：這次就算了，不要一直重試
      ids.forEach((rest) => setPendingShare(rest, false));
      break;
    }
  }
  if (shared) showToast("已分享到社群動態", "success", { group: "share" });
}
function undoQuickComplete(habit, date, applied, previous) {
  const current = appData.habits.find((item) => item.id === habit.id);
  const logs = current?.logs || [];
  const index = logs.findIndex((entry) => entry.date === date);
  // 這筆紀錄在別的地方已經改過（例如寫了心得、換了狀態），就不動它
  if (index < 0 || JSON.stringify(logs[index]) !== JSON.stringify(applied)) {
    showToast("這筆紀錄已經改過，沒有復原。可以打開紀錄調整狀態。");
    return;
  }
  if (previous) logs[index] = previous;
  else logs.splice(index, 1);
  afterRecordSaved(current);
  showToast(`已復原「${current.name}」`);
}
// 打卡紀錄改完之後：同步共同習慣、存檔，再更新所有畫面
// 今天打卡的先後，後完成的排在後面（只記在這個分頁裡，重新打開就用清單的最後一個）
const doneOrder = new Map();
function lastDoneToday(habits) {
  const today = currentDateKey();
  const order = [...doneOrder.values()];
  const at = (habit) => order.indexOf(`${today}|${habit.id}`);
  return [...habits].sort((a, b) => at(a) - at(b)).pop();
}
function afterRecordSaved(habit) {
  const doneKey = `${currentDateKey()}|${habit.id}`;
  if (!isHabitCompletedOn(habit, currentDateKey())) doneOrder.delete(doneKey);
  else if (!doneOrder.has(doneKey)) doneOrder.set(doneKey, doneKey);
  // 今天改成沒完成：還在排隊的自動分享就不發了
  if (!isHabitCompletedOn(habit, currentDateKey()) && readPendingShares()[habit.id]) setPendingShare(habit.id, false);
  queueGroupSync(habit);
  Object.assign(profile, appData.user);
  // 存檔交給 persistCurrentData（會稍微延後），畫面可以馬上更新
  persistCurrentData();
  applyProfile();
  renderHabitViews();
  renderHabitDetails();
  renderCalendar();
  updateInstallNudge();
}
document.getElementById("close-reflection-modal").addEventListener("click", () => {
  if (reflectionSaving) return;
  const record = reflectionHabit;
  if (record && record.initial !== reflectionSnapshot() && !window.confirm("還沒儲存，要放棄這次的修改嗎？")) return;
  // 一鍵打卡後按「寫心得」進來、沒存檔就關掉：選過公開的人照分享勾選的狀態，把完成分享出去。
  // 沒選過公開的人，要按儲存才算數
  if (record?.offerShare && autoShareEnabled() && document.getElementById("reflection-share").checked
    && appData.habits.includes(record.habit) && isHabitCompletedOn(record.habit, record.date)) {
    shareHabitToFeed(record.habit, "");
  }
  // 沒存檔就關掉：這次先傳上去的檔案刪掉
  removeCheckinMedia(reflectionUploads);
  reflectionUploads = [];
  releaseReflectionMedia();
  reflectionMedia = [];
  reflectionHabit = null;
  reflectionModal.classList.remove("open");
});
document.getElementById("pick-reflection-media").addEventListener("click", () => {
  if (!reflectionSaving) document.getElementById("reflection-media").click();
});
document.getElementById("reflection-media").addEventListener("change", async (event) => {
  const input = event.target;
  const files = [...input.files];
  input.value = "";
  if (!files.length || reflectionSaving) return;
  const session = reflectionHabit;
  const hint = document.getElementById("reflection-media-hint");
  hint.textContent = "處理中…";
  const added = [];
  const skipped = [];
  for (const file of files) {
    try {
      if (file.type.startsWith("image/")) {
        if (file.size > MAX_PHOTO_BYTES) throw new Error("照片超過 20 MB");
        // 手機照片常常好幾 MB：先壓縮再預覽，存檔時上傳的就是這張
        const blob = await compressImage(file);
        added.push({ type: "image", blob, contentType: "image/jpeg", preview: URL.createObjectURL(blob), name: file.name });
      } else if (file.type.startsWith("video/") || videoContentType(file)) {
        const contentType = videoContentType(file);
        if (!contentType) throw new Error("影片格式不支援，請用 MP4 或 MOV");
        if (file.size > MAX_VIDEO_BYTES) throw new Error("影片超過 30 MB");
        added.push({ type: "video", blob: file, contentType, preview: URL.createObjectURL(file), name: file.name });
      } else {
        throw new Error("只能加入照片或影片");
      }
    } catch (error) {
      skipped.push(`${file.name}：${error.message}`);
    }
  }
  if (reflectionHabit !== session) {
    added.forEach((item) => URL.revokeObjectURL(item.preview));
    return;
  }
  reflectionMedia.push(...added);
  hint.textContent = MEDIA_HINT;
  renderReflectionMedia();
  if (skipped.length) showToast(`這些檔案沒有加進來：\n${skipped.join("\n")}`, "error");
});
document.getElementById("save-reflection").addEventListener("click", async () => {
  if (!reflectionHabit || reflectionSaving) return;
  const record = reflectionHabit;
  const { habit, date } = record;
  const note = document.getElementById("reflection-note").value.trim();
  const status = reflectionStatus();
  const existingLog = (habit.logs || []).find((log) => log.date === date);
  const hint = document.getElementById("reflection-media-hint");
  const saveButton = document.getElementById("save-reflection");
  let media;
  reflectionSaving = true;
  saveButton.disabled = true;
  try {
    media = await prepareReflectionMedia(hint);
  } catch (error) {
    // 空間滿了：再按一次也一樣，但文字還是存得了
    const full = /空間.*(用完|快滿)/.test(error.message);
    showToast(`${error.message}\n${full ? "紀錄還沒儲存，先拿掉這次加的照片和影片就能存。" : "紀錄還沒儲存，可以再按一次儲存。"}`, "error");
    return;
  } finally {
    reflectionSaving = false;
    saveButton.disabled = false;
    hint.textContent = MEDIA_HINT;
  }
  if (reflectionHabit !== record) return;
  if (!appData.habits.includes(habit)) {
    // 存檔途中，這個習慣在其他裝置被刪掉了
    removeCheckinMedia(reflectionUploads);
    reflectionUploads = [];
    releaseReflectionMedia();
    reflectionMedia = [];
    reflectionHabit = null;
    reflectionModal.classList.remove("open");
    showToast("這個習慣已經在其他裝置刪除，這筆紀錄沒有儲存。", "error");
    return;
  }
  const alreadyCompleted = existingLog?.status === "completed" || (!existingLog?.status && isHabitCompletedOn(habit, date));
  const shareToFeed = document.getElementById("reflection-share").checked;
  habit.logs = habit.logs || [];
  const log = { date, status, note, media };
  const logIndex = habit.logs.findIndex((entry) => entry.date === date);
  if (logIndex >= 0) {
    const { photo, ...previous } = habit.logs[logIndex];
    habit.logs[logIndex] = { ...previous, ...log };
  } else habit.logs.push(log);
  // 拿掉的照片影片（包含這次傳上去又刪掉的）從雲端刪除
  const kept = new Set(mediaPaths(media));
  removeCheckinMedia([...mediaPaths(logMediaItems(existingLog)), ...reflectionUploads].filter((path) => !kept.has(path)));
  reflectionUploads = [];
  releaseReflectionMedia();
  reflectionMedia = [];
  if (status === "completed" && (!alreadyCompleted || record.offerShare) && shareToFeed) shareHabitToFeed(habit, note);
  afterRecordSaved(habit);
  reflectionHabit = null;
  reflectionModal.classList.remove("open");
  if (status === "completed" && !alreadyCompleted) celebrateCheckin(habit, date);
  else showToast("已儲存紀錄", "success");
});
// 打卡完成：按鈕的動畫和音效，再跳出連續紀錄的提示
function celebrateCheckin(habit, date) {
  cheerCheckin(habit, date);
  showCheckinToast(habit, date);
}
// 畫面上這個習慣的打卡按鈕彈一下、冒出一圈光，播放完成音效
function cheerCheckin(habit, date) {
  const id = CSS.escape(habit.id);
  const targets = [
    date === currentDateKey() ? document.querySelector(`.habit-card[data-habit-id="${id}"] .habit-check.done`) : null,
    date === currentDateKey() ? document.querySelector(`.habit-item[data-habit-id="${id}"] .habit-check.done`) : null,
    date === selectedCalendarKey ? document.querySelector(`#day-panel .day-row[data-habit-id="${id}"] .habit-check.done`) : null,
    selectedDetailsHabit === habit && date === currentDateKey() ? document.getElementById("habit-page-check") : null,
    selectedDetailsHabit === habit ? document.querySelector(`#habit-month-grid .hm-day[data-date="${date}"]`) : null
  ];
  const bounce = "cubic-bezier(.3, 1.5, .5, 1)";
  targets.forEach((element) => {
    animateOnce(element, [{ transform: "scale(.86)", easing: bounce }, { transform: "scale(1.1)", offset: 0.55, easing: bounce }, { transform: "scale(1)" }], { duration: 320, easing: "linear" });
    animateOnce(element?.querySelector(".check-line"), [{ strokeDasharray: "20", strokeDashoffset: 20 }, { strokeDasharray: "20", strokeDashoffset: 0 }], { duration: 200, delay: 80, fill: "backwards" });
    // 今日習慣的卡片從白色變成淺綠
    const item = element?.closest("#overview .habit-item");
    if (item) animateOnce(item, [{ backgroundColor: getComputedStyle(document.body).getPropertyValue("--surface").trim() }, {}], { duration: 250 });
  });
  playCompleteSound();
}
// toastOptions 會交給 showToast（例如一鍵打卡的「復原」「寫心得」按鈕）；回傳跳出來的提示
// isToday：打的是不是當天的卡。過了午夜才跳出提示時，不會把當天打的說成補打卡
function showCheckinToast(habit, date, toastOptions = {}, isToday = date === currentDateKey()) {
  const stats = habitStats(habit);
  const streak = !isCustomHabit(habit) && stats.current > 1 ? [`🔥 連續 ${stats.current} ${streakUnit(habit)}`] : [];
  const label = isToday ? "完成" : `補打卡 ${keyToDate(date).getMonth() + 1}/${keyToDate(date).getDate()}`;
  return showToast(`${label}「${habit.name}」`, "success", { ...toastOptions, group: "checkin", details: [...streak, ...(toastOptions.details || [])] });
}
// 完成音效：用 Web Audio 合成兩個短音（不用另外下載音檔）；force 用在設定裡試聽
let completeAudio = null;
function playCompleteSound(force = false) {
  if (!force && !settings.sounds) return;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  try {
    completeAudio = completeAudio || new AudioContextClass();
    if (completeAudio.state === "suspended") completeAudio.resume();
    const start = completeAudio.currentTime + 0.02;
    [[784, 0], [1175, 0.1]].forEach(([frequency, delay]) => {
      const tone = completeAudio.createOscillator();
      const volume = completeAudio.createGain();
      tone.type = "sine";
      tone.frequency.value = frequency;
      volume.gain.setValueAtTime(0.0001, start + delay);
      volume.gain.exponentialRampToValueAtTime(0.16, start + delay + 0.015);
      volume.gain.exponentialRampToValueAtTime(0.0001, start + delay + 0.35);
      tone.connect(volume).connect(completeAudio.destination);
      tone.start(start + delay);
      tone.stop(start + delay + 0.4);
    });
  } catch (error) {
    console.warn("無法播放完成音效：", error);
  }
}



// 選項只有兩三個的選單：改成一排直接點的按鈕。原本的選單留著存值，其他程式照常讀寫
// 回傳的函式用來在程式改了選單的值之後，讓按鈕跟上
function segmentSelect(select) {
  const picker = document.createElement("div");
  picker.className = "status-picker";
  picker.setAttribute("role", "radiogroup");
  picker.setAttribute("aria-label", select.parentElement.querySelector(".picker-label")?.textContent || "");
  picker.innerHTML = [...select.options].map((option) => `<label><input type="radio" name="${select.id}-segment" value="${escapeHtml(option.value)}" /><span>${escapeHtml(option.textContent)}</span></label>`).join("");
  const sync = () => picker.querySelectorAll("input").forEach((input) => { input.checked = input.value === select.value; });
  picker.addEventListener("change", (event) => {
    select.value = event.target.value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  select.after(picker);
  sync();
  return sync;
}
const habitFrequencyType = document.getElementById("habit-frequency-type");
const habitWeekdayOptions = document.getElementById("habit-weekday-options");
const habitCustomFrequencyField = document.getElementById("habit-custom-frequency-field");
const habitTimeType = document.getElementById("habit-time-type");
const habitTimeRange = document.getElementById("habit-time-range");
const habitStartTime = document.getElementById("habit-start-time");
const habitEndTime = document.getElementById("habit-end-time");
const habitTimePreview = document.getElementById("habit-time-preview");
const syncCreateSegments = [habitFrequencyType, habitTimeType].map(segmentSelect);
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
  revealToggle(habitTimeRange, !allDay);
  const minutes = getDurationMinutes(habitStartTime.value, habitEndTime.value);
  habitTimePreview.textContent = allDay ? "全天都可以完成" : minutes > 0 ? `時長：${formatDuration(minutes)}` : "結束時間必須晚於開始時間";
}
habitFrequencyType.addEventListener("change", () => {
  revealToggle(habitWeekdayOptions, habitFrequencyType.value === "weekly");
  revealToggle(habitCustomFrequencyField, habitFrequencyType.value === "custom");
});
habitTimeType.addEventListener("change", updateHabitTimeFields);
habitStartTime.addEventListener("input", updateHabitTimeFields);
habitEndTime.addEventListener("input", updateHabitTimeFields);
updateHabitTimeFields();

document.getElementById("create-habit").addEventListener("click", () => {
  const name = document.getElementById("habit-name").value.trim();
  if (!name) {
    document.getElementById("habit-name").focus();
    shakeElement(document.getElementById("habit-name"));
    return;
  }
  const frequencyType = habitFrequencyType.value;
  const weekdays = [...habitWeekdayOptions.querySelectorAll("input:checked")].map((input) => Number(input.value));
  if (frequencyType === "weekly" && weekdays.length === 0) {
    showToast("請至少選擇一個星期。", "error");
    shakeElement(habitWeekdayOptions);
    return;
  }
  const customFrequency = document.getElementById("habit-custom-frequency").value.trim();
  if (frequencyType === "custom" && !customFrequency) {
    document.getElementById("habit-custom-frequency").focus();
    shakeElement(document.getElementById("habit-custom-frequency"));
    return;
  }
  const timeType = habitTimeType.value;
  const startTime = habitStartTime.value;
  const endTime = habitEndTime.value;
  if (timeType === "range" && getDurationMinutes(startTime, endTime) <= 0) {
    showToast("結束時間必須晚於開始時間。", "error");
    habitEndTime.focus();
    return;
  }
  const habit = {
    id: newHabitId(),
    name,
    symbol: createPickers.symbol(),
    icon: createPickers.color(),
    createdAt: currentDateKey(),
    time: timeType === "all-day" ? "整天" : `${startTime}-${endTime}`,
    timeType,
    startTime: timeType === "all-day" ? null : startTime,
    endTime: timeType === "all-day" ? null : endTime,
    frequency: frequencyType === "daily" ? "每日" : frequencyType === "weekly" ? `每週${weekdays.map((day) => ["日", "一", "二", "三", "四", "五", "六"][day]).join("、")}` : customFrequency,
    frequencyType,
    weekdays,
    customFrequency,
    done: false
  };
  appData.habits.push(habit);
  persistCurrentData();
  renderHabitViews();
  renderCalendar();
  modal.classList.remove("open");
  document.getElementById("habit-name").value = "";
  document.getElementById("habit-custom-frequency").value = "";
  document.getElementById("habit-frequency-type").value = "daily";
  habitFrequencyType.dispatchEvent(new Event("change"));
  habitTimeType.value = "all-day";
  syncCreateSegments.forEach((sync) => sync());
  createPickers.set("✦", "purple");
  updateHabitStylePreview();
  habitStyleOptions.open = false;
  habitStartTime.value = "08:00";
  habitEndTime.value = "09:00";
  updateHabitTimeFields();
  habitWeekdayOptions.querySelectorAll("input").forEach((input) => { input.checked = false; });
  // 新卡片浮上來並亮一下框，一眼就看到剛加的是哪個
  const card = document.querySelector(`.habit-card[data-habit-id="${CSS.escape(habit.id)}"]`);
  slideIn(card, { dy: 10, duration: 380 });
  animateOnce(card, [{ boxShadow: "0 0 0 2px rgba(0, 149, 246, .55)" }, { boxShadow: "0 0 0 2px rgba(0, 149, 246, 0)" }], { duration: 1600, easing: "ease-in" });
  showToast(`已新增「${habit.name}」`, "success", inviteToastOptions(habit));
});

// ───────────── 日程：依習慣的頻率算出每天要做什麼 ─────────────
// 不再預先存好幾個月的日程：每天要不要做，直接看習慣的頻率。
// appData.schedule 存「這天加做」和「只改這天的時間」（customTime）的紀錄，habit.skips 存「這天跳過」的日期。
const calendarGrid = document.getElementById("calendar-grid");
const dayPanel = document.getElementById("day-panel");
const scheduleModal = document.getElementById("schedule-modal");
const dateKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const weekdayNames = ["日", "一", "二", "三", "四", "五", "六"];
// 習慣圖示：代號（存在資料裡的 emoji）→ [名稱, 路徑]。順序就是選圖示視窗的順序。
// 只換顯示，存的資料不變。改這份清單時，Supabase 的 habitly_clean_symbol（supabase-migration-2026-12-24-habit-symbols.sql）也要一起改
const HABIT_ICONS = {
  "✦": ["星星", "M10.3 4.59A1.89 1.89 0 0 1 13.7 4.59L15.33 7.94A.6 .6 0 0 0 15.78 8.27L19.47 8.79A1.89 1.89 0 0 1 20.52 12.02L17.84 14.6A.6 .6 0 0 0 17.67 15.14L18.32 18.8A1.89 1.89 0 0 1 15.57 20.8L12.28 19.05A.6 .6 0 0 0 11.72 19.05L8.43 20.8A1.89 1.89 0 0 1 5.68 18.8L6.33 15.14A.6 .6 0 0 0 6.16 14.6L3.48 12.02A1.89 1.89 0 0 1 4.53 8.79L8.22 8.27A.6 .6 0 0 0 8.67 7.94Z"],
  "🚶": ["走路", "M2.6 7.6C2.6 6.4 3.9 5.8 4.8 6.5C5.9 7.3 7.4 7.2 8.4 6.2L9 5.6C9.7 4.9 10.8 4.9 11.5 5.6L15.4 9.7C16 10.3 16.7 10.7 17.5 10.9L19 11.3C20.7 11.7 21.9 13.1 21.9 14.8L2.6 14.8ZM2.6 18.07A1.47 1.47 0 0 1 4.07 16.6L20.43 16.6A1.47 1.47 0 0 1 21.9 18.07L21.9 18.13A1.47 1.47 0 0 1 20.43 19.6L4.07 19.6A1.47 1.47 0 0 1 2.6 18.13ZM9.73 9.73A.8 .8 0 0 0 10.87 10.87L12.47 9.27A.8 .8 0 0 0 11.33 8.13L9.73 9.73ZM12.33 11.93A.8 .8 0 0 0 13.47 13.07L14.97 11.57A.8 .8 0 0 0 13.83 10.43L12.33 11.93Z"],
  "🏃": ["跑步", "M13.1 4.6A2.5 2.5 0 0 1 18.1 4.6A2.5 2.5 0 0 1 13.1 4.6ZM14.56 9.89L12.56 14.69A1.8 1.8 0 0 1 9.24 13.31L11.24 8.51A1.8 1.8 0 0 1 14.56 9.89ZM13.89 7.98L16.79 11.08A1.35 1.35 0 0 1 14.81 12.92L11.91 9.82A1.35 1.35 0 0 1 13.89 7.98ZM15.51 10.68L19.11 9.88A1.35 1.35 0 0 1 19.69 12.52L16.09 13.32A1.35 1.35 0 0 1 15.51 10.68ZM12.48 10.14L8.08 9.74A1.35 1.35 0 0 1 8.32 7.06L12.72 7.46A1.35 1.35 0 0 1 12.48 10.14ZM9.3 9.18L6.9 12.58A1.35 1.35 0 0 1 4.7 11.02L7.1 7.62A1.35 1.35 0 0 1 9.3 9.18ZM12.08 12.78L15.68 15.38A1.5 1.5 0 0 1 13.92 17.82L10.32 15.22A1.5 1.5 0 0 1 12.08 12.78ZM16.29 16.8L15.69 21.2A1.5 1.5 0 0 1 12.71 20.8L13.31 16.4A1.5 1.5 0 0 1 16.29 16.8ZM12.2 14.95L9.9 18.95A1.5 1.5 0 0 1 7.3 17.45L9.6 13.45A1.5 1.5 0 0 1 12.2 14.95ZM8.6 19.7L4 19.7A1.5 1.5 0 0 1 4 16.7L8.6 16.7A1.5 1.5 0 0 1 8.6 19.7Z"],
  "🚴": ["騎車", "M1.6 16A4.3 4.3 0 0 1 10.2 16A4.3 4.3 0 0 1 1.6 16ZM3.8 16A2.1 2.1 0 0 0 8 16A2.1 2.1 0 0 0 3.8 16ZM13.8 16A4.3 4.3 0 0 1 22.4 16A4.3 4.3 0 0 1 13.8 16ZM16 16A2.1 2.1 0 0 0 20.2 16A2.1 2.1 0 0 0 16 16ZM4.92 15.5L8.22 9.1A1.1 1.1 0 0 1 10.18 10.1L6.88 16.5A1.1 1.1 0 0 1 4.92 15.5ZM9.2 8.5L15.2 8.5A1.1 1.1 0 0 1 15.2 10.7L9.2 10.7A1.1 1.1 0 0 1 9.2 8.5ZM16.17 10.12L12.77 16.52A1.1 1.1 0 0 1 10.83 15.48L14.23 9.08A1.1 1.1 0 0 1 16.17 10.12ZM10.78 16.41L8.18 10.01A1.1 1.1 0 0 1 10.22 9.19L12.82 15.59A1.1 1.1 0 0 1 10.78 16.41ZM17.06 16.36L13.56 6.36A1.1 1.1 0 0 1 15.64 5.64L19.14 15.64A1.1 1.1 0 0 1 17.06 16.36ZM14.35 4.93L16.95 4.33A1.1 1.1 0 0 1 17.45 6.47L14.85 7.07A1.1 1.1 0 0 1 14.35 4.93ZM7.4 5.8L10.4 5.8A1.2 1.2 0 0 1 10.4 8.2L7.4 8.2A1.2 1.2 0 0 1 7.4 5.8Z"],
  "🏊": ["游泳", "M14.9 8.8A2.7 2.7 0 0 1 20.3 8.8A2.7 2.7 0 0 1 14.9 8.8ZM3.81 11.21L9.41 8.01A1.6 1.6 0 0 1 10.99 10.79L5.39 13.99A1.6 1.6 0 0 1 3.81 11.21ZM7.89 3.33L11.89 4.13A1.5 1.5 0 0 1 11.31 7.07L7.31 6.27A1.5 1.5 0 0 1 7.89 3.33ZM13 5.06L15.6 11.86A1.5 1.5 0 0 1 12.8 12.94L10.2 6.14A1.5 1.5 0 0 1 13 5.06ZM2.2 16.62A4.3 4.3 0 0 1 8.6 16.62A1.2 1.2 0 0 1 6.81 18.23A1.9 1.9 0 0 0 3.99 18.23A1.2 1.2 0 0 1 2.2 16.62ZM13.15 18.23A4.3 4.3 0 0 1 6.75 18.23A1.2 1.2 0 0 1 8.54 16.62A1.9 1.9 0 0 0 11.36 16.62A1.2 1.2 0 0 1 13.15 18.23ZM11.3 16.62A4.3 4.3 0 0 1 17.7 16.62A1.2 1.2 0 0 1 15.91 18.23A1.9 1.9 0 0 0 13.09 18.23A1.2 1.2 0 0 1 11.3 16.62ZM22.25 18.23A4.3 4.3 0 0 1 15.85 18.23A1.2 1.2 0 0 1 17.64 16.62A1.9 1.9 0 0 0 20.46 16.62A1.2 1.2 0 0 1 22.25 18.23Z"],
  "🤸": ["伸展", "M5.62 3.37L10.92 9.67A1.6 1.6 0 0 1 8.48 11.73L3.18 5.43A1.6 1.6 0 0 1 5.62 3.37ZM20.82 5.43L15.52 11.73A1.6 1.6 0 0 1 13.08 9.67L18.38 3.37A1.6 1.6 0 0 1 20.82 5.43ZM8.54 10.44A1.2 1.2 0 0 1 9.74 9.3L14.26 9.3A1.2 1.2 0 0 1 15.46 10.44L15.64 13.94A1.2 1.2 0 0 1 14.44 15.2L9.56 15.2A1.2 1.2 0 0 1 8.36 13.94ZM11.39 15.17L9.09 21.17A1.6 1.6 0 0 1 6.11 20.03L8.41 14.03A1.6 1.6 0 0 1 11.39 15.17ZM15.59 14.03L17.89 20.03A1.6 1.6 0 0 1 14.91 21.17L12.61 15.17A1.6 1.6 0 0 1 15.59 14.03ZM9.3 4.8A2.7 2.7 0 0 1 14.7 4.8A2.7 2.7 0 0 1 9.3 4.8Z"],
  "💪": ["運動", "M5 6.7A1.7 1.7 0 0 1 6.7 5L7.5 5A1.7 1.7 0 0 1 9.2 6.7L9.2 17.3A1.7 1.7 0 0 1 7.5 19L6.7 19A1.7 1.7 0 0 1 5 17.3ZM14.8 6.7A1.7 1.7 0 0 1 16.5 5L17.3 5A1.7 1.7 0 0 1 19 6.7L19 17.3A1.7 1.7 0 0 1 17.3 19L16.5 19A1.7 1.7 0 0 1 14.8 17.3ZM9 10.5L15 10.5A1.5 1.5 0 0 1 15 13.5L9 13.5A1.5 1.5 0 0 1 9 10.5ZM1.6 9.68A1.08 1.08 0 0 1 2.68 8.6L2.72 8.6A1.08 1.08 0 0 1 3.8 9.68L3.8 14.32A1.08 1.08 0 0 1 2.72 15.4L2.68 15.4A1.08 1.08 0 0 1 1.6 14.32ZM20.2 9.68A1.08 1.08 0 0 1 21.28 8.6L21.32 8.6A1.08 1.08 0 0 1 22.4 9.68L22.4 14.32A1.08 1.08 0 0 1 21.32 15.4L21.28 15.4A1.08 1.08 0 0 1 20.2 14.32Z"],
  "💧": ["喝水", "M12 2.4C15.8 6.4 19 9.9 19 14A7 7 0 0 1 5 14C5 9.9 8.2 6.4 12 2.4ZM11.6 18.58A.9 .9 0 0 0 11.76 16.79A2.8 2.8 0 0 1 9.21 14.24A.9 .9 0 0 0 7.42 14.4A4.6 4.6 0 0 0 11.6 18.58Z"],
  "🍳": ["煮飯", "M4.4 11.4L19.6 11.4L19.6 17.2A3.6 3.6 0 0 1 16 20.8L8 20.8A3.6 3.6 0 0 1 4.4 17.2ZM2.6 12.2L5 12.2A1.2 1.2 0 0 1 5 14.6L2.6 14.6A1.2 1.2 0 0 1 2.6 12.2ZM19 12.2L21.4 12.2A1.2 1.2 0 0 1 21.4 14.6L19 14.6A1.2 1.2 0 0 1 19 12.2ZM5.4 9.9A6.8 5 0 0 1 18.6 9.9ZM13.3 3.8L13.3 5.6A1.3 1.3 0 0 1 10.7 5.6L10.7 3.8A1.3 1.3 0 0 1 13.3 3.8ZM9 14.8A.8 .8 0 0 0 7.4 14.8L7.4 16.8A.8 .8 0 0 0 9 16.8L9 14.8Z"],
  "🥗": ["蔬菜", "M2.6 13L21.4 13A.8 .8 0 0 1 22.2 13.8C21.8 17.4 19.6 19.6 17 20.4L17 20.6A1.2 1.2 0 0 1 15.8 21.8L8.2 21.8A1.2 1.2 0 0 1 7 20.6L7 20.4C4.4 19.6 2.2 17.4 1.8 13.8A.8 .8 0 0 1 2.6 13ZM3.6 11.2C3.2 8.2 5.4 6 8 6.6C9 3.2 14 2.6 15.2 6.4C18.2 5.4 20.8 7.8 20.4 11.2ZM8.51 9.97A.75 .75 0 0 0 9.49 8.83L8.09 7.63A.75 .75 0 0 0 7.11 8.77L8.51 9.97ZM13.65 9.4A.75 .75 0 0 0 15.15 9.4L15.15 7.6A.75 .75 0 0 0 13.65 7.6L13.65 9.4Z"],
  "🍎": ["水果", "M12 7.8C13.4 6.9 14.9 6.4 16.3 6.5C19.3 6.8 21 9.6 20.8 12.9C20.5 17.4 17.7 21.6 15 21.6C13.8 21.6 13.1 21 12 21C10.9 21 10.2 21.6 9 21.6C6.3 21.6 3.5 17.4 3.2 12.9C3 9.6 4.7 6.8 7.7 6.5C9.1 6.4 10.6 6.9 12 7.8ZM12.3 5.8C12.1 3.5 13.7 1.9 16.4 1.9C16.5 4.4 14.9 5.9 12.3 5.8ZM5.17 13.78A.9 .9 0 0 0 6.94 13.47A2.7 2.7 0 0 1 8.25 10.66A.9 .9 0 0 0 7.35 9.1A4.5 4.5 0 0 0 5.17 13.78Z"],
  "💊": ["吃藥", "M9.35 8L12.21 5.14A4.7 4.7 0 0 1 18.86 11.79L16 14.65ZM14.65 16L11.79 18.86A4.7 4.7 0 0 1 5.14 12.21L8 9.35ZM13.38 6.87A.85 .85 0 0 0 14.58 8.08L15.85 6.8A.85 .85 0 0 0 14.65 5.6L13.38 6.87Z"],
  "😴": ["睡覺", "M4.4 5.4L4.4 19.4A1.4 1.4 0 0 1 1.6 19.4L1.6 5.4A1.4 1.4 0 0 1 4.4 5.4ZM3 15.2L21 15.2A1.4 1.4 0 0 1 21 18L3 18A1.4 1.4 0 0 1 3 15.2ZM22.4 16.6L22.4 19.4A1.4 1.4 0 0 1 19.6 19.4L19.6 16.6A1.4 1.4 0 0 1 22.4 16.6ZM5 10.9A2.5 2.5 0 0 1 10 10.9A2.5 2.5 0 0 1 5 10.9ZM11.2 9.4A1.2 1.2 0 0 1 12.4 8.2L17.17 8.2A3.6 3.6 0 0 1 19.64 9.19L21.93 11.36A1.5 1.5 0 0 1 22.4 12.45L22.4 13.2A.6 .6 0 0 1 21.8 13.8L12 13.8A.8 .8 0 0 1 11.2 13Z"],
  "🌙": ["晚上", "M10.2 3.2C10.9 2.9 11.5 3.6 11.2 4.3C9.2 9.4 13.6 14.9 19.6 13.8C20.4 13.7 20.9 14.4 20.6 15.1C19.2 18.6 15.9 21.2 12 21.2A9.09 9.09 0 0 1 10.2 3.2ZM15.6 6.6A1.6 1.6 0 0 1 18.8 6.6A1.6 1.6 0 0 1 15.6 6.6Z"],
  "☀️": ["白天", "M7.2 12A4.8 4.8 0 0 1 16.8 12A4.8 4.8 0 0 1 7.2 12ZM20.3 10.75L21.6 10.75A1.25 1.25 0 0 1 21.6 13.25L20.3 13.25A1.25 1.25 0 0 1 20.3 10.75ZM18.75 16.99L19.67 17.9A1.25 1.25 0 0 1 17.9 19.67L16.99 18.75A1.25 1.25 0 0 1 18.75 16.99ZM13.25 20.3L13.25 21.6A1.25 1.25 0 0 1 10.75 21.6L10.75 20.3A1.25 1.25 0 0 1 13.25 20.3ZM7.01 18.75L6.1 19.67A1.25 1.25 0 0 1 4.33 17.9L5.25 16.99A1.25 1.25 0 0 1 7.01 18.75ZM3.7 13.25L2.4 13.25A1.25 1.25 0 0 1 2.4 10.75L3.7 10.75A1.25 1.25 0 0 1 3.7 13.25ZM5.25 7.01L4.33 6.1A1.25 1.25 0 0 1 6.1 4.33L7.01 5.25A1.25 1.25 0 0 1 5.25 7.01ZM10.75 3.7L10.75 2.4A1.25 1.25 0 0 1 13.25 2.4L13.25 3.7A1.25 1.25 0 0 1 10.75 3.7ZM16.99 5.25L17.9 4.33A1.25 1.25 0 0 1 19.67 6.1L18.75 7.01A1.25 1.25 0 0 1 16.99 5.25Z"],
  "🧘": ["冥想", "M9.2 4.6A2.8 2.8 0 0 1 14.8 4.6A2.8 2.8 0 0 1 9.2 4.6ZM9.13 10.13A1.6 1.6 0 0 1 10.73 8.6L13.27 8.6A1.6 1.6 0 0 1 14.87 10.13L15.12 15.53A1.6 1.6 0 0 1 13.52 17.2L10.48 17.2A1.6 1.6 0 0 1 8.88 15.53ZM10.8 10.83L6.8 15.63A1.3 1.3 0 0 1 4.8 13.97L8.8 9.17A1.3 1.3 0 0 1 10.8 10.83ZM15.2 9.17L19.2 13.97A1.3 1.3 0 0 1 17.2 15.63L13.2 10.83A1.3 1.3 0 0 1 15.2 9.17ZM8.64 16.35A2 2 0 0 1 9.39 16.2L14.61 16.2A2 2 0 0 1 15.36 16.35L20.22 18.32A1.3 1.3 0 0 1 20.94 19.99L20.75 20.5A1.4 1.4 0 0 1 19.44 21.4L4.56 21.4A1.4 1.4 0 0 1 3.25 20.5L3.06 19.99A1.3 1.3 0 0 1 3.78 18.32Z"],
  "📖": ["閱讀", "M11 20C9.2 18.7 6.7 18.2 4 18.2A1.6 1.6 0 0 1 2.4 16.6L2.4 6.1A1.6 1.6 0 0 1 4 4.5C6.7 4.5 9.2 5.1 11 6.4ZM13 6.4C14.8 5.1 17.3 4.5 20 4.5A1.6 1.6 0 0 1 21.6 6.1L21.6 16.6A1.6 1.6 0 0 1 20 18.2C17.3 18.2 14.8 18.7 13 20ZM5.58 8.22A.8 .8 0 0 0 5.22 9.78L8.22 10.48A.8 .8 0 0 0 8.58 8.92L5.58 8.22ZM5.58 12.02A.8 .8 0 0 0 5.22 13.58L8.22 14.28A.8 .8 0 0 0 8.58 12.72L5.58 12.02Z"],
  "🧠": ["動腦", "M11.1 18.2A2.4 2.4 0 0 1 7.8 20.2A3.3 3.3 0 0 1 4 16.2A3.6 3.6 0 0 1 3.2 10.4A3.3 3.3 0 0 1 5.7 5.4A2.9 2.9 0 0 1 11.1 5.6ZM12.9 5.6A2.9 2.9 0 0 1 18.3 5.4A3.3 3.3 0 0 1 20.8 10.4A3.6 3.6 0 0 1 20 16.2A3.3 3.3 0 0 1 16.2 20.2A2.4 2.4 0 0 1 12.9 18.2ZM9.08 10.03A.75 .75 0 0 0 7.67 10.54A1.35 1.35 0 0 1 6.28 12.34A.75 .75 0 0 0 6.15 13.84A2.85 2.85 0 0 0 9.08 10.03ZM14.92 14.57A.75 .75 0 0 0 16.33 14.06A1.35 1.35 0 0 1 17.72 12.26A.75 .75 0 0 0 17.85 10.76A2.85 2.85 0 0 0 14.92 14.57Z"],
  "📚": ["念書", "M2.6 4.8A1.4 1.4 0 0 1 4 3.4L6.2 3.4A1.4 1.4 0 0 1 7.6 4.8L7.6 19.4A1.4 1.4 0 0 1 6.2 20.8L4 20.8A1.4 1.4 0 0 1 2.6 19.4ZM8.9 4.8A1.4 1.4 0 0 1 10.3 3.4L12.5 3.4A1.4 1.4 0 0 1 13.9 4.8L13.9 19.4A1.4 1.4 0 0 1 12.5 20.8L10.3 20.8A1.4 1.4 0 0 1 8.9 19.4ZM14.93 6.84A1.3 1.3 0 0 1 15.83 5.25L17.23 4.86A1.3 1.3 0 0 1 18.84 5.78L22.07 18.06A1.3 1.3 0 0 1 21.17 19.65L19.77 20.04A1.3 1.3 0 0 1 18.16 19.12ZM4.5 6.65A.75 .75 0 0 0 4.5 8.15L5.7 8.15A.75 .75 0 0 0 5.7 6.65L4.5 6.65ZM10.8 6.65A.75 .75 0 0 0 10.8 8.15L12 8.15A.75 .75 0 0 0 12 6.65L10.8 6.65ZM10.8 16.05A.75 .75 0 0 0 10.8 17.55L12 17.55A.75 .75 0 0 0 12 16.05L10.8 16.05ZM4.5 16.05A.75 .75 0 0 0 4.5 17.55L5.7 17.55A.75 .75 0 0 0 5.7 16.05L4.5 16.05Z"],
  "💻": ["寫程式", "M3.4 6.2A2.2 2.2 0 0 1 5.6 4L18.4 4A2.2 2.2 0 0 1 20.6 6.2L20.6 13.8A2.2 2.2 0 0 1 18.4 16L5.6 16A2.2 2.2 0 0 1 3.4 13.8ZM2.8 17.8L21.2 17.8A1.4 1.4 0 0 1 21.2 20.6L2.8 20.6A1.4 1.4 0 0 1 2.8 17.8ZM7.5 9.71A.4 .4 0 0 0 7.5 10.29L10.12 12.83A.4 .4 0 0 0 10.68 12.82L11.02 12.48A.4 .4 0 0 0 11.02 11.92L9.38 10.28A.4 .4 0 0 1 9.38 9.72L11.02 8.08A.4 .4 0 0 0 11.02 7.52L10.68 7.18A.4 .4 0 0 0 10.12 7.17ZM13.88 7.17A.4 .4 0 0 0 13.32 7.18L12.98 7.52A.4 .4 0 0 0 12.98 8.08L14.62 9.72A.4 .4 0 0 1 14.62 10.28L12.98 11.92A.4 .4 0 0 0 12.98 12.48L13.32 12.82A.4 .4 0 0 0 13.88 12.83L16.5 10.29A.4 .4 0 0 0 16.5 9.71Z"],
  "🎧": ["聆聽", "M2.65 12.4A9.35 9.35 0 0 1 21.35 12.4A1.35 1.35 0 0 1 18.65 12.4A6.65 6.65 0 0 0 5.35 12.4A1.35 1.35 0 0 1 2.65 12.4ZM2.65 12.4L6.7 12.4A1.3 1.3 0 0 1 8 13.7L8 18.8A2 2 0 0 1 6 20.8L5.05 20.8A2.4 2.4 0 0 1 2.65 18.4ZM16 13.7A1.3 1.3 0 0 1 17.3 12.4L21.35 12.4L21.35 18.4A2.4 2.4 0 0 1 18.95 20.8L18 20.8A2 2 0 0 1 16 18.8Z"],
  "🧹": ["打掃", "M13.4 2.9L13.4 10.6A1.4 1.4 0 0 1 10.6 10.6L10.6 2.9A1.4 1.4 0 0 1 13.4 2.9ZM8.6 11.2L15.4 11.2A2.6 2.6 0 0 1 18 13.8L18 14.2L6 14.2L6 13.8A2.6 2.6 0 0 1 8.6 11.2ZM5.8 15.8L18.2 15.8L19.4 20.6A1.2 1.2 0 0 1 18.2 22L15 22L15 18.8A.8 .8 0 0 0 13.4 18.8L13.4 22L10.6 22L10.6 18.8A.8 .8 0 0 0 9 18.8L9 22L5.8 22A1.2 1.2 0 0 1 4.6 20.6Z"],
  "💰": ["記帳", "M2.4 9.8A2.8 2.8 0 0 1 5.2 7L18.8 7A2.8 2.8 0 0 1 21.6 9.8L21.6 18A2.8 2.8 0 0 1 18.8 20.8L5.2 20.8A2.8 2.8 0 0 1 2.4 18ZM6.2 3.1L17.8 3.1A1.3 1.3 0 0 1 17.8 5.7L6.2 5.7A1.3 1.3 0 0 1 6.2 3.1ZM14.9 13.9A1.9 1.9 0 0 0 18.7 13.9A1.9 1.9 0 0 0 14.9 13.9Z"],
  "🌱": ["植物", "M11.3 14.6C5.6 14.7 2.6 11.6 2.6 6.6C8.2 6.3 11.4 9.4 11.3 14.6ZM12.7 12.4C12.5 6.8 15.6 3.4 21.4 3.4C21.7 8.9 18.4 12.6 12.7 12.4ZM13.3 13.6L13.3 19.6A1.3 1.3 0 0 1 10.7 19.6L10.7 13.6A1.3 1.3 0 0 1 13.3 13.6ZM6.6 19L17.4 19A1.4 1.4 0 0 1 17.4 21.8L6.6 21.8A1.4 1.4 0 0 1 6.6 19Z"],
  "📋": ["計畫", "M4 7A2.8 2.8 0 0 1 6.8 4.2L17.2 4.2A2.8 2.8 0 0 1 20 7L20 18.8A2.8 2.8 0 0 1 17.2 21.6L6.8 21.6A2.8 2.8 0 0 1 4 18.8ZM10.2 2L13.8 2A1.6 1.6 0 0 1 13.8 5.2L10.2 5.2A1.6 1.6 0 0 1 10.2 2ZM6.9 9.6A1.1 1.1 0 0 0 9.1 9.6A1.1 1.1 0 0 0 6.9 9.6ZM11.4 8.8A.8 .8 0 0 0 11.4 10.4L15.8 10.4A.8 .8 0 0 0 15.8 8.8L11.4 8.8ZM6.9 13.2A1.1 1.1 0 0 0 9.1 13.2A1.1 1.1 0 0 0 6.9 13.2ZM11.4 12.4A.8 .8 0 0 0 11.4 14L15.8 14A.8 .8 0 0 0 15.8 12.4L11.4 12.4ZM6.9 16.8A1.1 1.1 0 0 0 9.1 16.8A1.1 1.1 0 0 0 6.9 16.8ZM11.4 16A.8 .8 0 0 0 11.4 17.6L15.8 17.6A.8 .8 0 0 0 15.8 16L11.4 16Z"],
  "✍️": ["寫日記", "M11.9 7.4L16.6 12.1L9 19.7L4.4 20.8A1 1 0 0 1 3.2 19.6L4.3 15ZM13.2 6.1L15.6 3.7A2.6 2.6 0 0 1 19.3 3.7L20.3 4.7A2.6 2.6 0 0 1 20.3 8.4L17.9 10.8ZM14.6 19.1L20.2 19.1A1.3 1.3 0 0 1 20.2 21.7L14.6 21.7A1.3 1.3 0 0 1 14.6 19.1Z"],
  "🙏": ["感謝", "M11.2 15.63A1 1 0 0 1 10.96 16.28L9.16 18.35A.8 .8 0 0 1 7.99 18.39L5.24 15.64A1 1 0 0 1 5.18 14.3L7.15 11.9A1.5 1.5 0 0 0 7.47 11.22L8.48 5.66A2 2 0 0 1 9.09 4.55L9.93 3.78A.76 .76 0 0 1 11.2 4.33ZM12.8 4.33A.76 .76 0 0 1 14.07 3.78L14.91 4.55A2 2 0 0 1 15.52 5.66L16.53 11.22A1.5 1.5 0 0 0 16.85 11.9L18.82 14.3A1 1 0 0 1 18.76 15.64L16.01 18.39A.8 .8 0 0 1 14.84 18.35L13.04 16.28A1 1 0 0 1 12.8 15.63ZM4.12 15.88L7.72 19.48A1.3 1.3 0 0 1 5.88 21.32L2.28 17.72A1.3 1.3 0 0 1 4.12 15.88ZM21.72 17.72L18.12 21.32A1.3 1.3 0 0 1 16.28 19.48L19.88 15.88A1.3 1.3 0 0 1 21.72 17.72Z"],
  "🎨": ["畫畫", "M12 2.6C17.6 2.6 21.8 6.5 21.8 11.4C21.8 14.5 19.5 16.2 16.8 16.2L15 16.2C13.5 16.2 13 17.4 13.7 18.6C14.6 20.1 13.7 21.6 12 21.6C6.6 21.6 2.2 17.3 2.2 12.1C2.2 6.8 6.6 2.6 12 2.6ZM5.4 12.6A1.5 1.5 0 0 0 8.4 12.6A1.5 1.5 0 0 0 5.4 12.6ZM7.2 7.9A1.5 1.5 0 0 0 10.2 7.9A1.5 1.5 0 0 0 7.2 7.9ZM12 6.5A1.5 1.5 0 0 0 15 6.5A1.5 1.5 0 0 0 12 6.5ZM16.2 9.9A1.5 1.5 0 0 0 19.2 9.9A1.5 1.5 0 0 0 16.2 9.9Z"],
  "🎸": ["音樂", "M2.4 15.8A5.8 5.8 0 0 1 14 15.8A5.8 5.8 0 0 1 2.4 15.8ZM8.1 11.6A4.3 4.3 0 0 1 16.7 11.6A4.3 4.3 0 0 1 8.1 11.6ZM11.61 10.41L18.21 3.81A1.4 1.4 0 0 1 20.19 5.79L13.59 12.39A1.4 1.4 0 0 1 11.61 10.41ZM19.06 2.34L21.66 4.94A1.5 1.5 0 0 1 19.54 7.06L16.94 4.46A1.5 1.5 0 0 1 19.06 2.34ZM5.8 16.3A1.9 1.9 0 0 0 9.6 16.3A1.9 1.9 0 0 0 5.8 16.3Z"],
  "📷": ["拍照", "M2 9.8A2.8 2.8 0 0 1 4.8 7L19.2 7A2.8 2.8 0 0 1 22 9.8L22 17.6A2.8 2.8 0 0 1 19.2 20.4L4.8 20.4A2.8 2.8 0 0 1 2 17.6ZM8.24 4.66A1.4 1.4 0 0 1 9.53 3.8L14.47 3.8A1.4 1.4 0 0 1 15.76 4.66L16.59 6.66A1.4 1.4 0 0 1 15.3 8.6L8.7 8.6A1.4 1.4 0 0 1 7.41 6.66ZM8.1 14A3.9 3.9 0 0 0 15.9 14A3.9 3.9 0 0 0 8.1 14ZM10.1 14A1.9 1.9 0 0 1 13.9 14A1.9 1.9 0 0 1 10.1 14Z"],
  "💬": ["聯絡", "M6 3.4L18 3.4A3.8 3.8 0 0 1 21.8 7.2L21.8 13.4A3.8 3.8 0 0 1 18 17.2L12.4 17.2L7.8 20.9A1 1 0 0 1 6.2 20.1L6.2 17.2L6 17.2A3.8 3.8 0 0 1 2.2 13.4L2.2 7.2A3.8 3.8 0 0 1 6 3.4ZM6.15 10.3A1.35 1.35 0 0 0 8.85 10.3A1.35 1.35 0 0 0 6.15 10.3ZM10.65 10.3A1.35 1.35 0 0 0 13.35 10.3A1.35 1.35 0 0 0 10.65 10.3ZM15.15 10.3A1.35 1.35 0 0 0 17.85 10.3A1.35 1.35 0 0 0 15.15 10.3Z"]
};
const HABIT_SYMBOLS = Object.keys(HABIT_ICONS);
const HABIT_COLORS = [["purple", "紫色"], ["mint", "綠色"], ["blue", "藍色"], ["orange", "橘色"]];
let calendarDate = new Date();
calendarDate.setDate(1);
let selectedCalendarKey = dateKey(new Date());
let extraModalKey = null;

function currentDateKey() {
  return dateKey(new Date());
}
function keyToDate(key) {
  return new Date(`${key}T00:00:00`);
}
function shiftKey(key, days) {
  const date = keyToDate(key);
  date.setDate(date.getDate() + days);
  return dateKey(date);
}
function habitSymbol(habit) {
  return HABIT_SYMBOLS.includes(habit?.symbol) ? habit.symbol : "✦";
}
// 習慣的圖示（SVG）。不認得的代號，habitSymbol 會先換成 ✦，所以一定畫得出來
function habitGlyph(habit) {
  return `<svg class="habit-glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="${HABIT_ICONS[habitSymbol(habit)][1]}"/></svg>`;
}
function habitColor(habit) {
  return HABIT_COLORS.some(([value]) => value === habit?.icon) ? habit.icon : "purple";
}
function formatDayTitle(key) {
  const date = keyToDate(key);
  const today = currentDateKey();
  const prefix = key === today ? "今天 · " : key === shiftKey(today, -1) ? "昨天 · " : key === shiftKey(today, 1) ? "明天 · " : "";
  return `${prefix}${date.getMonth() + 1} 月 ${date.getDate()} 日 週${weekdayNames[date.getDay()]}`;
}
// 頻率改過的話，舊的規則記在 ruleHistory：過去的日子照當時的頻率算，紀錄不會跟著亂掉
function habitRuleOn(habit, key) {
  const past = (habit.ruleHistory || []).filter((rule) => key <= rule.until).sort((a, b) => a.until.localeCompare(b.until))[0];
  return past || habit;
}
function ruleDueOn(habit, key) {
  const rule = habitRuleOn(habit, key);
  const type = getFrequencyType(rule);
  if (type === "daily") return true;
  if (type === "weekly") return (rule.weekdays || []).map(Number).includes(keyToDate(key).getDay());
  return false;
}
// 照頻率本來就要做的日子（不管有沒有跳過）
function isRuleDay(habit, key) {
  return key >= (habit.createdAt || "0000-00-00") && ruleDueOn(habit, key);
}
function extraEntry(habit, key) {
  const list = appData.schedule?.[key];
  return Array.isArray(list) ? list.find((entry) => entry.habitId === habit.id) || null : null;
}
function isSkipped(habit, key) {
  return Array.isArray(habit?.skips) && habit.skips.includes(key);
}
function isHabitDueOn(habit, key) {
  if (!habit || isSkipped(habit, key)) return false;
  return Boolean(extraEntry(habit, key)) || isRuleDay(habit, key);
}
function isCustomHabit(habit) {
  return getFrequencyType(habit) === "custom";
}
function habitsDueOn(key) {
  return appData.habits.filter((habit) => isHabitDueOn(habit, key));
}
function habitTimeText(habit, key = null) {
  const entry = key ? extraEntry(habit, key) : null;
  const source = entry?.startTime && entry?.endTime ? entry : habit;
  if (source.startTime && source.endTime) return `${source.startTime}–${source.endTime}`;
  if (habit.timeType === "all-day" || !habit.time || ["整天", "全天"].includes(habit.time)) return "整天";
  return habit.time;
}
function toClock(minutes) {
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}
// 這天單獨改過時間
function hasDayTime(habit, key) {
  return Boolean(extraEntry(habit, key)?.customTime);
}
// 照頻率出現的日子單獨改了時間（daytime-），後來改了頻率、那天不用做了：這筆就不要了。加做的（extra-）留著
function isStrayDayTime(habit, key, entry) {
  return String(entry?.id || "").startsWith("daytime-") && !isRuleDay(habit, key);
}
// 今天和之後、還沒完成、沒有跳過的，才能改那天的時間
function canChangeDayTime(habit, key) {
  return key >= currentDateKey() && isHabitDueOn(habit, key) && !isHabitCompletedOn(habit, key);
}
// 時間那一行：能改的時候，時間是按鈕；不能改的時候只是文字。notes 是接在後面的字
function timeLineHtml(habit, key, notes) {
  const time = habitTimeText(habit, key);
  const changed = hasDayTime(habit, key);
  const note = [...notes, changed && (key === currentDateKey() ? "只有今天" : "只有這天")].filter(Boolean).join(" · ");
  if (!canChangeDayTime(habit, key)) return `<span class="time-line"><span>${escapeHtml([time, note].filter(Boolean).join(" · "))}</span></span>`;
  return `<span class="time-line"><button class="day-time${changed ? " changed" : ""}" type="button" data-action="time" aria-label="${escapeHtml(time)}，改這天的時間">${escapeHtml(time)}${uiIcon("chevron")}</button>${note ? `<span>${escapeHtml(note)}</span>` : ""}</span>`;
}
function habitStartMinutes(habit) {
  const match = /^(\d{1,2}):(\d{2})/.exec(habit.startTime || (habit.timeType === "all-day" ? "" : habit.time) || "");
  return match ? Number(match[1]) * 60 + Number(match[2]) : -1;
}
// 有給日期就照那天的時間排
function dayStartMinutes(habit, key) {
  const entry = key ? extraEntry(habit, key) : null;
  return habitStartMinutes(entry?.startTime ? entry : habit);
}
function sortByTime(habits, key = null) {
  return [...habits].sort((a, b) => dayStartMinutes(a, key) - dayStartMinutes(b, key));
}
function completedKeySet(habit) {
  return new Set((habit.logs || []).filter((log) => log?.date && (log.status || "completed") === "completed").map((log) => log.date));
}
function dayStateFor(habit, key, done = completedKeySet(habit)) {
  if (done.has(key)) return "done";
  if (isSkipped(habit, key)) return "skipped";
  if (!isHabitDueOn(habit, key)) return "off";
  const today = currentDateKey();
  return key < today ? "missed" : key === today ? "today" : "upcoming";
}
// 連續紀錄照頻率算：該做的日子有完成就 +1、沒完成就中斷（今天還沒做不算），不用做的日子跳過
function habitStats(habit) {
  const done = completedKeySet(habit);
  const today = currentDateKey();
  const earliestLog = [...done].sort()[0];
  const start = habit.createdAt || today;
  const floor = earliestLog && earliestLog < start ? earliestLog : start;
  let current = 0;
  for (let key = today, guard = 0; key >= floor && guard < 4000; key = shiftKey(key, -1), guard += 1) {
    if (done.has(key)) current += 1;
    else if (key !== today && isHabitDueOn(habit, key)) break;
  }
  let best = 0;
  let run = 0;
  for (let key = floor, guard = 0; key <= today && guard < 4000; key = shiftKey(key, 1), guard += 1) {
    if (done.has(key)) {
      run += 1;
      best = Math.max(best, run);
    } else if (key !== today && isHabitDueOn(habit, key)) {
      run = 0;
    }
  }
  let due30 = 0;
  let done30 = 0;
  let count30 = 0;
  for (let offset = 0; offset < 30; offset += 1) {
    const key = shiftKey(today, -offset);
    const isDone = done.has(key);
    if (isDone) count30 += 1;
    if (isHabitDueOn(habit, key) && (key !== today || isDone)) {
      due30 += 1;
      if (isDone) done30 += 1;
    }
  }
  const weekStart = dateKey(getWeekStart(new Date()));
  const week = [...done].filter((key) => key >= weekStart && key <= today).length;
  return { done, current, best: Math.max(best, current), total: done.size, rate30: due30 ? Math.round((done30 / due30) * 100) : null, count30, week };
}
function streakUnit(habit) {
  return getFrequencyType(habit) === "daily" ? "天" : "次";
}
function nextDueLabel(habit) {
  const today = currentDateKey();
  for (let offset = 1; offset <= 120; offset += 1) {
    const key = shiftKey(today, offset);
    if (!isHabitDueOn(habit, key)) continue;
    const date = keyToDate(key);
    if (offset === 1) return "下次 明天";
    if (offset < 7) return `下次 週${weekdayNames[date.getDay()]}`;
    return `下次 ${date.getMonth() + 1}/${date.getDate()}`;
  }
  return "還沒安排";
}
// 舊版會把每天的日程預先存起來：載入時整理掉照頻率本來就會出現的那些，只留下加做的日子
function normalizeHabitData() {
  if (!appData.schedule || typeof appData.schedule !== "object" || Array.isArray(appData.schedule)) appData.schedule = {};
  if (!Array.isArray(appData.habits)) appData.habits = [];
  const byId = new Map(appData.habits.map((habit) => [habit.id, habit]));
  const scheduleKeys = Object.keys(appData.schedule).filter((key) => /^\d{4}-\d{2}-\d{2}$/.test(key)).sort();
  appData.habits.forEach((habit) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(habit.createdAt || "")) return;
    const candidates = [];
    const stamp = /^habit-(\d{13})$/.exec(habit.id || "");
    if (stamp) candidates.push(dateKey(new Date(Number(stamp[1]))));
    (habit.logs || []).forEach((log) => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(log?.date || "")) candidates.push(log.date);
    });
    const firstScheduled = scheduleKeys.find((key) => [].concat(appData.schedule[key]).some((entry) => entry?.habitId === habit.id));
    if (firstScheduled) candidates.push(firstScheduled);
    habit.createdAt = candidates.length ? candidates.sort()[0] : currentDateKey();
  });
  Object.keys(appData.schedule).forEach((key) => {
    const seen = new Map();
    const kept = (/^\d{4}-\d{2}-\d{2}$/.test(key) ? [].concat(appData.schedule[key]) : []).filter((entry) => {
      if (!entry || typeof entry !== "object") return false;
      const habit = byId.get(entry.habitId) || appData.habits.find((item) => item.name === entry.title);
      if (!habit) return false;
      entry.habitId = habit.id;
      const automatic = entry.id === `schedule-${habit.id}-${key}`;
      if ((automatic && !entry.note && ruleDueOn(habit, key)) || isStrayDayTime(habit, key, entry)) return false;
      // 同一天同一個習慣只留一筆（兩台裝置各加了一筆時）：單獨改過時間的優先
      const first = seen.get(habit.id);
      if (!first || (entry.customTime && !first.customTime)) seen.set(habit.id, entry);
      return true;
    }).filter((entry) => seen.get(entry.habitId) === entry);
    if (kept.length) appData.schedule[key] = kept;
    else delete appData.schedule[key];
  });
}
function setSkipped(habit, key, skipped) {
  const skips = new Set(habit.skips || []);
  if (skipped) skips.add(key);
  else skips.delete(key);
  if (skips.size) habit.skips = [...skips].sort();
  else delete habit.skips;
}
function removeExtra(habit, key) {
  const remaining = (appData.schedule[key] || []).filter((entry) => entry.habitId !== habit.id);
  if (remaining.length) appData.schedule[key] = remaining;
  else delete appData.schedule[key];
}
function addExtra(habit, key) {
  if (isSkipped(habit, key)) setSkipped(habit, key, false);
  if (isHabitDueOn(habit, key)) return;
  const list = appData.schedule[key] || [];
  list.push({
    id: `extra-${habit.id}-${key}`,
    habitId: habit.id,
    title: habit.name,
    time: habit.time || "",
    timeType: habit.timeType || "all-day",
    startTime: habit.startTime || null,
    endTime: habit.endTime || null,
    note: ""
  });
  appData.schedule[key] = list;
}
function afterScheduleChange() {
  persistCurrentData();
  renderHabitViews();
  renderCalendar();
  renderHabitDetails();
}

// 月曆：每個習慣一個小圓點，實心是完成、空心是沒做到
function calendarItems(key) {
  const today = currentDateKey();
  return sortByTime(appData.habits, key).flatMap((habit) => {
    const done = isHabitCompletedOn(habit, key);
    const due = isHabitDueOn(habit, key);
    if (!done && !due) return [];
    return [{ habit, due, state: done ? "done" : key < today ? "missed" : key === today ? "today" : "upcoming" }];
  });
}
function renderCalendar() {
  if (!calendarGrid) return;
  const year = calendarDate.getFullYear();
  const month = calendarDate.getMonth();
  document.getElementById("calendar-title").textContent = `${year} 年 ${month + 1} 月`;
  const firstDay = weekdayRank(new Date(year, month, 1).getDay());
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const weeks = Math.ceil((firstDay + daysInMonth) / 7);
  const today = currentDateKey();
  const cells = [];
  for (let index = 0; index < weeks * 7; index += 1) {
    const date = new Date(year, month, index - firstDay + 1);
    const key = dateKey(date);
    const items = calendarItems(key);
    const due = items.filter((item) => item.due);
    const allDone = key <= today && due.length > 0 && due.every((item) => item.state === "done");
    const dots = items.slice(0, 6).map(({ habit, state }) => `<i class="cal-dot hc-${habitColor(habit)} ${state}"></i>`).join("")
      + (items.length > 6 ? `<em>+${items.length - 6}</em>` : "");
    const classes = ["calendar-cell", date.getMonth() === month ? "" : "muted", key === today ? "today" : "", key === selectedCalendarKey ? "selected" : "", allDone ? "all-done" : ""].filter(Boolean).join(" ");
    const label = `${formatDayTitle(key)}${items.length ? `，${items.length} 個習慣` : ""}`;
    cells.push(`<button class="${classes}" type="button" data-date="${key}" aria-label="${label}" aria-pressed="${key === selectedCalendarKey}"><span class="cell-day">${date.getDate()}</span><span class="cell-dots">${dots}</span></button>`);
  }
  calendarGrid.innerHTML = cells.join("");
  renderDayPanel();
}
// 月曆旁邊（手機在下方）的當天清單：直接打卡、補打卡、跳過或加做
function renderDayPanel() {
  if (!dayPanel) return;
  const key = selectedCalendarKey;
  const today = currentDateKey();
  if (!appData.habits.length) {
    dayPanel.innerHTML = '<div class="day-panel-head"><div><strong>還沒有習慣</strong><span>建立第一個習慣後，就會出現在日程表上。</span></div></div><button class="primary-btn full" type="button" data-action="create">＋ 新增習慣</button>';
    return;
  }
  const listed = sortByTime(appData.habits.filter((habit) => isHabitDueOn(habit, key) || isHabitCompletedOn(habit, key) || isSkipped(habit, key)), key);
  const counted = listed.filter((habit) => !isSkipped(habit, key) || isHabitCompletedOn(habit, key));
  const doneCount = counted.filter((habit) => isHabitCompletedOn(habit, key)).length;
  const summary = !counted.length ? "這天沒有安排習慣"
    : key > today ? `${counted.length} 個習慣` : `已完成 ${doneCount}/${counted.length}`;
  const rows = listed.map((habit) => {
    const done = isHabitCompletedOn(habit, key);
    const skipped = !done && isSkipped(habit, key);
    const extraOnly = Boolean(extraEntry(habit, key)) && !ruleDueOn(habit, key);
    // 打卡圓圈和總覽、我的習慣一樣：點一下就完成（過去的日子是補打卡），已完成的點開看紀錄
    const name = escapeHtml(habit.name);
    let status;
    if (done) status = `<button class="habit-check done" type="button" data-action="record" aria-label="${name}：已完成，查看紀錄">${uiIcon("check")}</button>`;
    else if (skipped) status = '<span class="day-row-note">已跳過</span>';
    else if (key > today) status = "";
    else status = `<button class="habit-check" type="button" data-action="record" aria-label="${name}：${key === today ? "打卡" : "補打卡"}" title="${key === today ? "打卡" : "補打卡"}">${uiIcon("check")}</button>`;
    let secondary = "";
    if (skipped) secondary = '<button class="text-btn day-row-more" type="button" data-action="unskip">復原</button>';
    else if (!done && extraOnly) secondary = '<button class="text-btn day-row-more" type="button" data-action="remove-extra">取消加做</button>';
    else if (!done) secondary = '<button class="text-btn day-row-more" type="button" data-action="skip">跳過</button>';
    const state = done ? "done" : skipped ? "skipped" : key < today ? "missed" : key === today ? "today" : "upcoming";
    return `<div class="day-row ${state}" data-habit-id="${escapeHtml(habit.id)}"><div class="day-row-info"><span class="habit-symbol small ${habitColor(habit)}" aria-hidden="true">${habitGlyph(habit)}</span><div class="day-row-main"><button class="day-row-open" type="button" data-action="open">${name}</button>${timeLineHtml(habit, key, extraOnly ? ["加做"] : [])}</div></div><div class="day-row-actions">${secondary}${status}</div></div>`;
  }).join("");
  dayPanel.innerHTML = `<div class="day-panel-head"><div><strong>${escapeHtml(formatDayTitle(key))}</strong><span>${summary}</span></div></div>`
    + (rows ? `<div class="day-rows">${rows}</div>` : '<p class="day-panel-empty">這天可以休息，或加做一個習慣。</p>')
    + '<button class="secondary-btn full day-add" type="button" data-action="add-extra">＋ 這天加做其他習慣</button>';
}
// 換月份時，月曆往前／往後滑進來（direction：1 是下個月、-1 是上個月）
function monthIndex(date) {
  return date.getFullYear() * 12 + date.getMonth();
}
function animateCalendarSwap(direction) {
  if (direction) {
    slideIn(calendarGrid, { dx: direction * 20, dy: 0, duration: 280 });
    slideIn(document.getElementById("calendar-title"), { dx: direction * 8, dy: 0, duration: 280 });
  }
  slideIn(dayPanel, { dy: 4, duration: 220 });
}
function selectCalendarDay(key) {
  const previousKey = selectedCalendarKey;
  selectedCalendarKey = key;
  const date = keyToDate(key);
  const direction = Math.sign(monthIndex(date) - monthIndex(calendarDate));
  const cell = calendarGrid.querySelector(`.calendar-cell[data-date="${key}"]`);
  if (direction || !cell) {
    calendarDate = new Date(date.getFullYear(), date.getMonth(), 1);
    renderCalendar();
    animateCalendarSwap(direction);
  } else {
    // 同一個月：只把選取框移過去，不用整個月曆重畫（框線會平滑地淡入淡出）
    calendarGrid.querySelectorAll(".calendar-cell.selected").forEach((item) => {
      item.classList.remove("selected");
      item.setAttribute("aria-pressed", "false");
    });
    cell.classList.add("selected");
    cell.setAttribute("aria-pressed", "true");
    renderDayPanel();
    if (key !== previousKey) slideIn(dayPanel, { dy: 4, duration: 220 });
  }
  // 手機版的清單在月曆下方：清單不在畫面裡時捲過去
  if (dayPanel && window.matchMedia("(max-width: 1100px)").matches) {
    const top = dayPanel.getBoundingClientRect().top;
    if (top > window.innerHeight - 260) window.scrollTo({ top: window.scrollY + top - 90, behavior: reducedMotion.matches ? "auto" : "smooth" });
  }
}
// 月曆左右滑換月份：往左滑是下個月。從螢幕邊緣開始的不算，那是手機的返回手勢
function bindSwipe(element, onStep) {
  let start = null;
  element?.addEventListener("touchstart", (event) => {
    const touch = event.touches[0];
    const inside = event.touches.length === 1 && touch.clientX > 24 && touch.clientX < window.innerWidth - 24;
    start = inside ? { x: touch.clientX, y: touch.clientY, time: event.timeStamp } : null;
  }, { passive: true });
  element?.addEventListener("touchend", (event) => {
    if (!start) return;
    const dx = event.changedTouches[0].clientX - start.x;
    const dy = event.changedTouches[0].clientY - start.y;
    const quick = event.timeStamp - start.time < 700;
    start = null;
    if (quick && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.8) onStep(dx < 0 ? 1 : -1);
  }, { passive: true });
  element?.addEventListener("touchcancel", () => { start = null; }, { passive: true });
}
function moveCalendarMonth(step) {
  calendarDate = new Date(calendarDate.getFullYear(), calendarDate.getMonth() + step, 1);
  const now = new Date();
  const thisMonth = calendarDate.getFullYear() === now.getFullYear() && calendarDate.getMonth() === now.getMonth();
  selectedCalendarKey = thisMonth ? currentDateKey() : dateKey(calendarDate);
  renderCalendar();
  animateCalendarSwap(Math.sign(step));
}
bindSwipe(calendarGrid, moveCalendarMonth);
calendarGrid?.addEventListener("click", (event) => {
  const cell = event.target.closest(".calendar-cell[data-date]");
  if (cell) selectCalendarDay(cell.dataset.date);
});
dayPanel?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const key = selectedCalendarKey;
  const habit = appData.habits.find((item) => item.id === button.closest("[data-habit-id]")?.dataset.habitId);
  const action = button.dataset.action;
  if (action === "create") openCreateHabit();
  else if (action === "add-extra") openExtraModal(key);
  else if (!habit) return;
  else if (action === "open") openHabitDetails(habit);
  else if (action === "time") openDayTime(habit, key);
  else if (action === "record") quickComplete(habit, key);
  else if (action === "skip" || action === "unskip") {
    setSkipped(habit, key, action === "skip");
    afterScheduleChange();
  } else if (action === "remove-extra") {
    removeExtra(habit, key);
    afterScheduleChange();
  }
});
// ── 只改某一天的時間 ──
const dayTimeModal = document.getElementById("day-time-modal");
const dayTimeStart = document.getElementById("day-time-start");
const dayTimeEnd = document.getElementById("day-time-end");
const dayTimeState = { habit: null, key: "", length: 60, openedAt: 0 };
// 一開始帶入的時段：那天現在的時間；不限時間的，今天帶下一個整點起一小時，其他天帶 08:00–09:00
function initialDayTime(habit, key) {
  const entry = extraEntry(habit, key);
  const source = entry?.startTime ? entry : habit;
  let start = dayStartMinutes(habit, key);
  if (start < 0) start = key === currentDateKey() ? Math.min(new Date().getHours() + 1, 22) * 60 : 8 * 60;
  else if (getDurationMinutes(source.startTime, source.endTime) > 0) return [source.startTime, source.endTime];
  return [toClock(start), toClock(Math.min(start + 60, DAY_MINUTES - 1))];
}
function openDayTime(habit, key) {
  if (!appData.habits.includes(habit) || !canChangeDayTime(habit, key)) {
    showDayTimeGone();
    return;
  }
  const today = key === currentDateKey();
  const date = keyToDate(key);
  const usual = habitTimeText(habit);
  const [start, end] = initialDayTime(habit, key);
  Object.assign(dayTimeState, { habit, key, length: getDurationMinutes(start, end) || 60, openedAt: performance.now() });
  document.getElementById("day-time-habit").textContent = habit.name;
  document.getElementById("day-time-title").textContent = today ? "只改今天" : `只改 ${date.getMonth() + 1} 月 ${date.getDate()} 日`;
  document.getElementById("day-time-usual").textContent = usual === "整天" ? "平常是整天都可以，其他天不會變。" : `平常是 ${usual}，其他天不會變。`;
  dayTimeStart.value = start;
  dayTimeEnd.value = end;
  const restore = document.getElementById("restore-day-time");
  restore.hidden = !hasDayTime(habit, key);
  restore.textContent = `恢復原本時間（${usual}）`;
  dayTimeModal.classList.add("open");
  dayTimeModal.querySelector(".modal").focus({ preventScroll: true });
}
// 連點兩下時間：第二下會落在剛出現的背景上，不要馬上把視窗關掉
dayTimeModal.addEventListener("click", (event) => {
  if (event.target === dayTimeModal && performance.now() - dayTimeState.openedAt < 500) event.stopImmediatePropagation();
}, true);
// 改開始時間時，結束時間跟著移，長度不變
dayTimeStart.addEventListener("change", () => {
  const match = /^(\d\d):(\d\d)$/.exec(dayTimeStart.value);
  if (match) dayTimeEnd.value = toClock(Math.min(Number(match[1]) * 60 + Number(match[2]) + dayTimeState.length, DAY_MINUTES - 1));
});
dayTimeEnd.addEventListener("change", () => {
  const length = getDurationMinutes(dayTimeStart.value, dayTimeEnd.value);
  if (length > 0) dayTimeState.length = length;
});
// 關掉視窗，焦點回到剛才那個時間（畫面可能重畫過，所以重新找）
function closeDayTime() {
  dayTimeModal.classList.remove("open");
  const selector = `[data-habit-id="${CSS.escape(dayTimeState.habit?.id || "")}"] .day-time`;
  [...document.querySelectorAll(selector)].find((item) => item.getClientRects().length)?.focus({ preventScroll: true });
}
function showDayTimeGone() {
  showToast("這天的安排剛剛有變動，時間沒有改。請看一下日程表。", "error");
}
// 按了儲存或恢復。視窗開著時，習慣可能在別的裝置刪掉、完成，或已經過了午夜：不改，說明原因
function changeDayTime(change) {
  if (!dayTimeModal.classList.contains("open")) return;
  const { habit, key } = dayTimeState;
  const allowed = appData.habits.includes(habit) && canChangeDayTime(habit, key);
  const message = allowed ? change(habit, key) : "";
  if (allowed) afterScheduleChange();
  closeDayTime();
  if (allowed) showToast(message, "success");
  else showDayTimeGone();
}
function restoreDayTime(habit, key) {
  const entry = extraEntry(habit, key);
  // 原本是加做的：只把時間換回平常的，那筆留著。就算現在的頻率包含這天，之後頻率又改掉，這天還是加做的
  if (entry && !String(entry.id).startsWith("daytime-")) {
    entry.id = `extra-${habit.id}-${key}`;
    Object.assign(entry, { time: habit.time || "", timeType: habit.timeType || "all-day", startTime: habit.startTime || null, endTime: habit.endTime || null });
    delete entry.customTime;
    return "已恢復原本時間";
  }
  removeExtra(habit, key);
  if (!isRuleDay(habit, key)) addExtra(habit, key);
  return "已恢復原本時間";
}
document.getElementById("restore-day-time").addEventListener("click", () => changeDayTime(restoreDayTime));
document.getElementById("save-day-time").addEventListener("click", () => {
  const startTime = dayTimeStart.value;
  const endTime = dayTimeEnd.value;
  if (getDurationMinutes(startTime, endTime) <= 0) {
    showToast("結束時間必須晚於開始時間。", "error");
    shakeElement(document.getElementById("day-time-range"));
    return;
  }
  changeDayTime((habit, key) => {
    const time = `${startTime}–${endTime}`;
    const restored = restoreDayTime(habit, key);
    if (time === habitTimeText(habit)) return restored;
    let entry = extraEntry(habit, key);
    if (!entry) {
      entry = { id: `daytime-${habit.id}-${key}`, habitId: habit.id, title: habit.name, note: "" };
      appData.schedule[key] = [...(appData.schedule[key] || []), entry];
    }
    Object.assign(entry, { time: `${startTime}-${endTime}`, timeType: "range", startTime, endTime, customTime: true });
    const date = keyToDate(key);
    return key === currentDateKey() ? `今天改成 ${time}` : `${date.getMonth() + 1} 月 ${date.getDate()} 日改成 ${time}`;
  });
});
document.getElementById("close-day-time").addEventListener("click", closeDayTime);
function openExtraModal(key) {
  extraModalKey = key;
  document.getElementById("schedule-date-title").textContent = formatDayTitle(key);
  const options = sortByTime(appData.habits.filter((habit) => !isHabitDueOn(habit, key) && !isHabitCompletedOn(habit, key)));
  document.getElementById("extra-habit-options").innerHTML = options.length
    ? options.map((habit) => `<button class="extra-habit-option" type="button" data-habit-id="${escapeHtml(habit.id)}"><span class="habit-symbol small ${habitColor(habit)}">${habitGlyph(habit)}</span><span class="extra-habit-main"><strong>${escapeHtml(habit.name)}</strong><span>${escapeHtml(habit.frequency || "")} · ${escapeHtml(habitTimeText(habit))}</span></span><span class="extra-habit-add" aria-hidden="true">＋</span></button>`).join("")
    : '<p class="modal-help">這天所有習慣都已經安排好了。</p>';
  scheduleModal.classList.add("open");
}
document.getElementById("extra-habit-options").addEventListener("click", (event) => {
  const option = event.target.closest(".extra-habit-option[data-habit-id]");
  const habit = option && appData.habits.find((item) => item.id === option.dataset.habitId);
  if (!habit || !extraModalKey) return;
  addExtra(habit, extraModalKey);
  scheduleModal.classList.remove("open");
  afterScheduleChange();
  // 剛加做的那一列滑進來
  if (extraModalKey === selectedCalendarKey) slideIn(dayPanel.querySelector(`.day-row[data-habit-id="${CSS.escape(habit.id)}"]`), { dy: 8, duration: 320 });
  const addedKey = extraModalKey;
  showToast(`${formatDayTitle(addedKey)} 加做「${habit.name}」`, "success", canChangeDayTime(habit, addedKey) ? { actions: [{ label: "改時間", onClick: () => openDayTime(habit, addedKey) }] } : {});
});
document.getElementById("close-schedule-modal").addEventListener("click", () => scheduleModal.classList.remove("open"));
document.getElementById("calendar-prev").addEventListener("click", () => moveCalendarMonth(-1));
document.getElementById("calendar-next").addEventListener("click", () => moveCalendarMonth(1));
document.getElementById("calendar-today").addEventListener("click", () => {
  const direction = Math.sign(monthIndex(new Date()) - monthIndex(calendarDate));
  const changed = direction !== 0 || selectedCalendarKey !== currentDateKey();
  calendarDate = new Date();
  calendarDate.setDate(1);
  selectedCalendarKey = currentDateKey();
  renderCalendar();
  if (changed) animateCalendarSwap(direction);
});

// 圖示與顏色選擇（新增、編輯習慣共用）
function setupHabitPickers(symbolPicker, colorPicker) {
  symbolPicker.innerHTML = HABIT_SYMBOLS.map((symbol) => `<button type="button" class="symbol-choice" role="radio" aria-checked="false" data-value="${symbol}" aria-label="圖示 ${HABIT_ICONS[symbol][0]}">${habitGlyph({ symbol })}</button>`).join("");
  colorPicker.innerHTML = HABIT_COLORS.map(([value, label]) => `<button type="button" class="color-swatch hc-${value}" role="radio" aria-checked="false" data-value="${value}" aria-label="${label}"></button>`).join("");
  const choose = (picker, value) => {
    picker.dataset.value = value;
    picker.querySelectorAll("[data-value]").forEach((button) => {
      const selected = button.dataset.value === value;
      button.classList.toggle("selected", selected);
      button.setAttribute("aria-checked", String(selected));
    });
    // 選中的圖示用目前選的顏色當底色，馬上看得到效果
    symbolPicker.querySelectorAll(".symbol-choice").forEach((button) => {
      HABIT_COLORS.forEach(([color]) => button.classList.remove(color));
      if (button.classList.contains("selected")) button.classList.add(colorPicker.dataset.value || "purple");
    });
  };
  symbolPicker.addEventListener("click", (event) => {
    const button = event.target.closest("[data-value]");
    if (!button) return;
    choose(symbolPicker, button.dataset.value);
    popElement(button, 1.14);
  });
  colorPicker.addEventListener("click", (event) => {
    const button = event.target.closest("[data-value]");
    if (!button) return;
    choose(colorPicker, button.dataset.value);
    popElement(button, 1.18);
    popElement(symbolPicker.querySelector(".symbol-choice.selected"), 1.08);
  });
  return {
    set(symbol, color) {
      colorPicker.dataset.value = HABIT_COLORS.some(([value]) => value === color) ? color : "purple";
      choose(colorPicker, colorPicker.dataset.value);
      choose(symbolPicker, HABIT_SYMBOLS.includes(symbol) ? symbol : "✦");
    },
    symbol: () => (HABIT_SYMBOLS.includes(symbolPicker.dataset.value) ? symbolPicker.dataset.value : "✦"),
    color: () => colorPicker.dataset.value || "purple"
  };
}
const createPickers = setupHabitPickers(document.getElementById("habit-symbol-picker"), document.getElementById("habit-color-picker"));
// 新增習慣時圖示和顏色收在「圖示和顏色」裡（有預設值），標題旁邊的小圖示顯示目前選的樣子
const habitStyleOptions = document.getElementById("habit-style-options");
const habitStylePreview = document.getElementById("habit-style-preview");
function updateHabitStylePreview() {
  habitStylePreview.innerHTML = habitGlyph({ symbol: createPickers.symbol() });
  HABIT_COLORS.forEach(([color]) => habitStylePreview.classList.remove(color));
  habitStylePreview.classList.add(createPickers.color());
}
habitStyleOptions.addEventListener("click", updateHabitStylePreview);
createPickers.set("✦", "purple");
updateHabitStylePreview();
normalizeHabitData();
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
  // 雲端帳號登入時會用到使用者 ID，還不能改：直接鎖住，不要等按了儲存才說
  profileHandleInput.readOnly = supabaseEnabled;
  if (supabaseEnabled) {
    document.getElementById("handle-change-hint").textContent = "使用者 ID 目前不能更改，朋友會用它找到你";
    return;
  }
  const account = authAccounts[sessionHandle];
  if (!account) return;
  const changes = recentHandleChanges(account);
  const remaining = Math.max(2 - changes.length, 0);
  document.getElementById("handle-change-hint").textContent = `30 天內最多可更改 2 次，目前剩餘 ${remaining} 次`;
}

// 大頭貼照片：路徑是「使用者 id/avatar-時間.jpg」，放在公開的貼文照片空間。
// 照片疊在名字第一個字上面；讀不到照片時拿掉照片，退回顏色加第一個字。
const AVATAR_BUCKET = "habitly-post-images";
const AVATAR_PATH_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/avatar-\d{10,16}\.jpg$/;
function avatarUrl(path) {
  if (typeof path !== "string" || !AVATAR_PATH_PATTERN.test(path) || !supabaseClient) return "";
  return supabaseClient.storage.from(AVATAR_BUCKET).getPublicUrl(path).data?.publicUrl || "";
}
function avatarFace(person, name) {
  const initial = escapeHtml(String(name || "?").slice(0, 1));
  const url = avatarUrl(person?.avatar);
  return url ? `${initial}<img class="avatar-img" src="${escapeHtml(url)}" alt="" loading="lazy" decoding="async" />` : initial;
}
document.addEventListener("error", (event) => {
  if (event.target instanceof HTMLImageElement && event.target.classList.contains("avatar-img")) event.target.remove();
}, true);

function applyProfile() {
  document.querySelectorAll(".profile-name").forEach((element) => { element.textContent = profile.name; });
  document.querySelectorAll(".profile-handle").forEach((element) => { element.textContent = `@${profile.handle}`; });
  document.querySelectorAll(".profile-avatar").forEach((element) => {
    element.innerHTML = avatarFace(profile, profile.name);
    element.classList.remove("avatar-indigo", "avatar-coral", "avatar-green", "avatar-purple");
    element.classList.add(profile.color);
  });
  updateStreaks();
  updateCheckinCount();
}
function updateCheckinCount() {
  const total = appData.habits.reduce((sum, habit) => sum + (habit.logs || []).filter((log) => (log.status || "completed") === "completed").length, 0);
  setCount(document.getElementById("total-checkins").firstChild, total);
  document.getElementById("total-checkins-row").hidden = !total;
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
  setCount(document.getElementById("user-best-streak").firstChild, best);
  document.getElementById("best-streak-row").hidden = !best;
  // 手機看不到側欄和「最佳連續紀錄」，連續天數改放在問候語下面
  const streakChip = document.getElementById("streak-chip");
  if (streakChip) {
    streakChip.classList.toggle("cold", !current);
    streakChip.querySelector("strong").textContent = current ? `連續 ${current} 天` : "今天開始累積連續天數";
    streakChip.querySelector(".streak-chip-best").textContent = best > current ? `最佳 ${best} 天` : "";
  }
  const streakCard = document.querySelector(".streak-card");
  if (streakCard) {
    streakCard.querySelector("strong").textContent = `連續 ${current} 天`;
    streakCard.querySelector("span").textContent = current ? "保持下去，明天也要加油！" : "開始你的第一天吧！";
  }
}


const passwordOptions = document.getElementById("password-options");
// 帳號有沒有密碼以資料庫為準。看登入方式會猜錯：Google 帳號可能自己設過密碼，也可能改過 Email 但沒有密碼
let passwordAnswer = { userId: "", has: true };
// 還沒有密碼的帳號是「設定密碼」，不用填目前密碼
function showPasswordFields(hasPassword) {
  document.getElementById("current-password-field").hidden = !hasPassword;
  passwordOptions.querySelector("summary strong").textContent = hasPassword ? "更改密碼" : "設定密碼";
  passwordOptions.querySelector("summary strong + span").textContent = hasPassword ? "不改的話不用打開" : "設好後，也能用 Email 和密碼登入";
}
async function fetchHasPassword() {
  const userId = supabaseUser?.id || "";
  const { data, error } = await supabaseClient.rpc("habitly_has_password");
  if (!error && userId === (supabaseUser?.id || "")) {
    passwordAnswer = { userId, has: data === true };
    showPasswordFields(passwordAnswer.has);
  }
  return { hasPassword: data === true, error };
}
// 打開個人檔案時先用上次的答案（還沒問過就看登入方式），同時再跟資料庫確認
function refreshPasswordFields() {
  const known = Boolean(passwordAnswer.userId) && passwordAnswer.userId === supabaseUser?.id;
  showPasswordFields(!supabaseEnabled || (known ? passwordAnswer.has : !pendingOAuthProvider(supabaseUser)));
  if (supabaseEnabled) fetchHasPassword();
}
// 編輯個人檔案裡的新密碼能不能用；不能用就說明原因，並回到那一格
function newPasswordReady() {
  const password = newPasswordInput.value;
  const problem = passwordTooShort(password) || password !== confirmPasswordInput.value
    ? "新密碼至少需要 8 個字元，且兩次輸入必須相同。"
    : passwordTooLong(password) ? LONG_PASSWORD_TEXT
    : passwordTooCommon(password) ? COMMON_PASSWORD_TEXT : "";
  if (!problem) return true;
  showToast(problem, "error");
  newPasswordInput.focus();
  return false;
}
// 換雲端帳號的密碼：先用另一個不留登入狀態的連線確認目前密碼，不會動到現在的登入
async function changeCloudPassword() {
  if (!newPasswordReady()) return false;
  const [{ hasPassword, error: passwordError }, { data: fresh, error: userError }] = await Promise.all([fetchHasPassword(), supabaseClient.auth.getUser()]);
  if (passwordError || userError || !fresh?.user) {
    showToast(authErrorMessage(passwordError || userError, "密碼更新失敗，請稍後再試。"), "error");
    return false;
  }
  if (hasPassword) {
    if (!currentPasswordInput.value) {
      showToast("請輸入目前密碼。", "error");
      currentPasswordInput.focus();
      return false;
    }
    const checker = createLinkCheckClient();
    const { error: checkError } = await checker.auth.signInWithPassword({ email: fresh.user.email, password: currentPasswordInput.value });
    if (checkError) {
      showToast(isInvalidCredentials(checkError) ? "目前密碼不正確。" : authErrorMessage(checkError, "密碼更新失敗，請稍後再試。"), "error");
      currentPasswordInput.focus();
      return false;
    }
    await checker.auth.signOut({ scope: "local" }).catch(() => {});
  }
  // 目前密碼也一起送出：Supabase 後台打開「Require current password when updating」後，伺服器會再確認一次
  const { error } = await updateOwnAccount(supabaseUser?.id, {
    password: newPasswordInput.value,
    ...(hasPassword ? { current_password: currentPasswordInput.value } : {})
  });
  if (error) {
    showToast(authErrorMessage(error, "密碼更新失敗，請稍後再試。"), "error");
    return false;
  }
  passwordAnswer = { userId: fresh.user.id, has: true };
  showToast(hasPassword ? "密碼已更新" : "密碼已設定", "success");
  return true;
}
// 頭像顏色：先只換選項和上方的預覽，按「儲存」才真的改
function pickProfileColor(color) {
  document.querySelectorAll(".color-choice").forEach((choice) => choice.classList.toggle("selected", choice.dataset.color === color));
  const preview = document.getElementById("profile-preview-avatar");
  preview.classList.remove(...avatarColors);
  preview.classList.add(safeAvatarColor(color));
}
function pickedProfileColor() {
  return document.querySelector(".color-choice.selected")?.dataset.color || profile.color;
}
function openProfileModal() {
  profileNameInput.value = profile.name;
  profileHandleInput.value = profile.handle;
  profileBioInput.value = profile.bio;
  currentPasswordInput.value = "";
  newPasswordInput.value = "";
  confirmPasswordInput.value = "";
  hidePasswords();
  passwordOptions.open = false;
  refreshPasswordFields();
  updateHandleChangeHint();
  pickProfileColor(profile.color);
  document.querySelectorAll(".color-choice").forEach((choice) => { choice.textContent = (profile.name || "我").slice(0, 1); });
  updateAvatarPhotoControls();
  profileModal.classList.add("open");
}

// 側邊欄和頂部的頭像：雲端帳號打開自己的個人頁（裡面有「編輯個人檔案」），本機帳號直接編輯
document.getElementById("edit-profile").addEventListener("click", () => openMyProfile());
document.getElementById("top-profile").addEventListener("click", () => openMyProfile());
document.getElementById("close-profile-modal").addEventListener("click", () => profileModal.classList.remove("open"));
document.querySelectorAll(".color-choice").forEach((choice) => {
  choice.addEventListener("click", () => {
    pickProfileColor(choice.dataset.color);
    popElement(choice, 1.15);
  });
});
// 上傳大頭貼：選好範圍後裁成正方形、縮到 400px，換掉或恢復預設時把舊照片刪掉
const avatarPhotoInput = document.getElementById("avatar-photo-input");
const pickAvatarPhoto = document.getElementById("pick-avatar-photo");
const resetAvatarPhoto = document.getElementById("reset-avatar-photo");
const avatarPhotoHint = document.getElementById("avatar-photo-hint");
let avatarPhotoBusy = false;
function updateAvatarPhotoControls(message = "") {
  const hasPhoto = Boolean(avatarUrl(profile.avatar));
  pickAvatarPhoto.textContent = hasPhoto ? "更換照片" : "上傳照片";
  resetAvatarPhoto.hidden = !hasPhoto;
  pickAvatarPhoto.disabled = avatarPhotoBusy;
  resetAvatarPhoto.disabled = avatarPhotoBusy;
  avatarPhotoHint.textContent = message || (hasPhoto ? "沒有照片時，會用下面的顏色加暱稱第一個字" : "可以用自己的照片，或選下面的顏色");
}
// ── 裁切大頭貼：拖曳移動、滑桿／滾輪／兩指縮放，圓框裡就是大頭貼 ──
const avatarCropModal = document.getElementById("avatar-crop-modal");
const avatarCropStage = document.getElementById("avatar-crop-stage");
const avatarCropFrame = document.getElementById("avatar-crop-frame");
const avatarCropImage = document.getElementById("avatar-crop-image");
const avatarCropZoom = document.getElementById("avatar-crop-zoom");
const saveAvatarCrop = document.getElementById("save-avatar-crop");
const AVATAR_SIZE = 400;
// cx、cy：圓框中心對到照片的哪一點（照片像素）；zoom：1 是剛好填滿圓框
let avatarCrop = null;
const cropPointers = new Map();
function loadAvatarImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("無法讀取這張照片，請換一張 JPG 或 PNG。"));
    image.src = url;
  });
}
// 圓框涵蓋照片上多大的正方形（照片像素）
function cropSide() {
  return Math.min(avatarCrop.width, avatarCrop.height) / avatarCrop.zoom;
}
// 照片 1 像素在畫面上多大
function cropScale() {
  return avatarCropFrame.clientWidth / cropSide();
}
function renderAvatarCrop() {
  if (!avatarCrop || !avatarCropFrame.clientWidth) return;
  // 照片一定要蓋滿圓框，不會露出空白
  const half = cropSide() / 2;
  avatarCrop.cx = Math.min(avatarCrop.width - half, Math.max(half, avatarCrop.cx));
  avatarCrop.cy = Math.min(avatarCrop.height - half, Math.max(half, avatarCrop.cy));
  const scale = cropScale();
  const center = avatarCropStage.clientWidth / 2;
  avatarCropImage.style.width = `${avatarCrop.width * scale}px`;
  avatarCropImage.style.height = `${avatarCrop.height * scale}px`;
  avatarCropImage.style.transform = `translate(${center - avatarCrop.cx * scale}px, ${center - avatarCrop.cy * scale}px)`;
  avatarCropZoom.value = String(avatarCrop.zoom);
}
function moveAvatarCrop(dx, dy) {
  const scale = cropScale();
  avatarCrop.cx -= dx / scale;
  avatarCrop.cy -= dy / scale;
  renderAvatarCrop();
}
// 以畫面上的某一點為中心縮放：那一點底下的照片位置不變（x、y 是離圓框中心的距離）
function zoomAvatarCrop(zoom, x = 0, y = 0) {
  const before = cropScale();
  avatarCrop.zoom = Math.min(avatarCrop.maxZoom, Math.max(1, zoom));
  const after = cropScale();
  avatarCrop.cx += x / before - x / after;
  avatarCrop.cy += y / before - y / after;
  renderAvatarCrop();
}
function cropPoint(event) {
  const rect = avatarCropStage.getBoundingClientRect();
  return { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 };
}
function closeAvatarCrop() {
  avatarCropModal.classList.remove("open");
  cropPointers.clear();
  if (!avatarCrop) return;
  URL.revokeObjectURL(avatarCrop.url);
  avatarCrop = null;
}
async function openAvatarCrop(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadAvatarImage(url);
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    if (!width || !height) throw new Error("無法讀取這張照片，請換一張 JPG 或 PNG。");
    closeAvatarCrop();
    // 最多放大 5 倍；小照片放太大會糊，至少保留 100 像素
    const maxZoom = Math.min(5, Math.max(1, Math.min(width, height) / 100));
    avatarCrop = { url, image, width, height, zoom: 1, maxZoom, cx: width / 2, cy: height / 2 };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  avatarCropImage.src = url;
  avatarCropZoom.max = String(avatarCrop.maxZoom);
  avatarCropZoom.disabled = avatarCrop.maxZoom <= 1;
  avatarCropModal.classList.add("open");
  renderAvatarCrop();
}
async function avatarCropBlob() {
  const side = cropSide();
  const output = Math.max(1, Math.round(Math.min(AVATAR_SIZE, side)));
  const canvas = document.createElement("canvas");
  canvas.width = output;
  canvas.height = output;
  const context = canvas.getContext("2d");
  context.imageSmoothingQuality = "high";
  context.fillStyle = "#fff";
  context.fillRect(0, 0, output, output);
  context.drawImage(avatarCrop.image, avatarCrop.cx - side / 2, avatarCrop.cy - side / 2, side, side, 0, 0, output, output);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
  if (!blob) throw new Error("照片處理失敗，請再試一次。");
  return blob;
}
avatarCropStage.addEventListener("pointerdown", (event) => {
  if (!avatarCrop || avatarPhotoBusy || (event.pointerType === "mouse" && event.button !== 0)) return;
  avatarCropStage.setPointerCapture(event.pointerId);
  cropPointers.set(event.pointerId, cropPoint(event));
});
avatarCropStage.addEventListener("pointermove", (event) => {
  const previous = cropPointers.get(event.pointerId);
  if (!avatarCrop || avatarPhotoBusy || !previous) return;
  const point = cropPoint(event);
  const other = [...cropPointers].find(([id]) => id !== event.pointerId)?.[1];
  cropPointers.set(event.pointerId, point);
  if (!other) {
    moveAvatarCrop(point.x - previous.x, point.y - previous.y);
    return;
  }
  // 兩指：照片跟著兩指的中點移動，再依兩指距離縮放
  moveAvatarCrop((point.x - previous.x) / 2, (point.y - previous.y) / 2);
  const distance = Math.hypot(previous.x - other.x, previous.y - other.y);
  if (distance > 0) zoomAvatarCrop(avatarCrop.zoom * (Math.hypot(point.x - other.x, point.y - other.y) / distance), (point.x + other.x) / 2, (point.y + other.y) / 2);
});
["pointerup", "pointercancel", "lostpointercapture"].forEach((type) => avatarCropStage.addEventListener(type, (event) => cropPointers.delete(event.pointerId)));
avatarCropStage.addEventListener("wheel", (event) => {
  event.preventDefault();
  if (!avatarCrop || avatarPhotoBusy) return;
  const point = cropPoint(event);
  // Firefox 的滾輪以「行」計算，換算成差不多的像素
  const delta = event.deltaMode === 1 ? event.deltaY * 30 : event.deltaY;
  zoomAvatarCrop(avatarCrop.zoom * Math.exp(-delta * (event.ctrlKey ? 0.01 : 0.0015)), point.x, point.y);
}, { passive: false });
avatarCropStage.addEventListener("keydown", (event) => {
  if (!avatarCrop || avatarPhotoBusy) return;
  const step = event.shiftKey ? 30 : 8;
  const moves = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
  if (moves[event.key]) moveAvatarCrop(...moves[event.key]);
  else if (event.key === "+" || event.key === "=") zoomAvatarCrop(avatarCrop.zoom * 1.1);
  else if (event.key === "-") zoomAvatarCrop(avatarCrop.zoom / 1.1);
  else return;
  event.preventDefault();
});
avatarCropZoom.addEventListener("input", () => {
  if (avatarCrop && !avatarPhotoBusy) zoomAvatarCrop(Number(avatarCropZoom.value));
});
// 轉動手機、改變視窗大小時重新對齊
new ResizeObserver(renderAvatarCrop).observe(avatarCropStage);
document.getElementById("close-avatar-crop-modal").addEventListener("click", closeAvatarCrop);
document.getElementById("cancel-avatar-crop").addEventListener("click", closeAvatarCrop);
function removeAvatarFile(path) {
  if (!supabaseUser || !AVATAR_PATH_PATTERN.test(path || "") || !path.startsWith(`${supabaseUser.id}/`)) return;
  supabaseClient.storage.from(AVATAR_BUCKET).remove([path]).then(({ error }) => {
    if (error) console.warn("舊的大頭貼刪除失敗：", error.message);
  });
}
function setProfileAvatar(path) {
  profile.avatar = path;
  appData.user = { ...appData.user, avatar: path };
  safeSetItem("habitly-profile", JSON.stringify(profile));
  persistCurrentData();
  flushPersist();
  applyProfile();
  pickProfileColor(pickedProfileColor());
  // 畫面上自己的貼文和個人頁先換掉，不用等重新整理
  feedState.posts.forEach((post) => { if (post.is_mine) post.avatar = path; });
  invalidateFeedHtml();
  renderFeed();
  renderCommunityStrip();
  if (userModal.classList.contains("open") && userModalState.data && (userModalState.data.is_me || userModalState.data.relation === "me")) {
    userModalState.data.avatar = path;
    renderUserProfile();
  }
}
pickAvatarPhoto.addEventListener("click", () => {
  if (!supabaseEnabled || !supabaseUser) {
    showToast("請先登入雲端帳號，才能上傳大頭貼。");
    return;
  }
  avatarPhotoInput.click();
});
avatarPhotoInput.addEventListener("change", async () => {
  const file = avatarPhotoInput.files?.[0];
  avatarPhotoInput.value = "";
  if (!file || !supabaseUser) return;
  if (!file.type.startsWith("image/")) {
    showToast("請選擇照片檔案。", "error");
    return;
  }
  if (file.size > 20 * 1024 * 1024) {
    showToast("照片太大了（超過 20 MB），請換一張。", "error");
    return;
  }
  try {
    await openAvatarCrop(file);
  } catch (error) {
    showToast(error.message, "error");
  }
});
saveAvatarCrop.addEventListener("click", async () => {
  if (!avatarCrop || avatarPhotoBusy || !supabaseUser) return;
  avatarPhotoBusy = true;
  setBusy(saveAvatarCrop, true);
  updateAvatarPhotoControls("上傳照片中…");
  try {
    const blob = await avatarCropBlob();
    const path = `${supabaseUser.id}/avatar-${Date.now()}.jpg`;
    const { error } = await supabaseClient.storage.from(AVATAR_BUCKET).upload(path, blob, { contentType: "image/jpeg", upsert: false });
    if (error) throw new Error(`上傳失敗：${friendlyError(error.message)}`);
    const previous = profile.avatar;
    setProfileAvatar(path);
    if (previous && previous !== path) removeAvatarFile(previous);
    closeAvatarCrop();
    popElement(document.getElementById("profile-preview-avatar"), 1.08);
    showToast("已更新大頭貼", "success");
  } catch (error) {
    // 裁切畫面留著，選好的範圍不會不見，可以直接再按一次
    showToast(error.message || "上傳失敗，請稍後再試。", "error");
  } finally {
    avatarPhotoBusy = false;
    setBusy(saveAvatarCrop, false);
    updateAvatarPhotoControls();
  }
});
resetAvatarPhoto.addEventListener("click", () => {
  if (!profile.avatar) return;
  const previous = profile.avatar;
  setProfileAvatar("");
  removeAvatarFile(previous);
  updateAvatarPhotoControls();
  showToast("已恢復預設大頭貼", "success");
});
document.getElementById("save-profile").addEventListener("click", async (event) => {
  const saveButton = event.currentTarget;
  const name = profileNameInput.value.trim();
  if (!name) {
    profileNameInput.focus();
    shakeElement(profileNameInput);
    return;
  }
  const nextHandle = profileHandleInput.value.replace(/^@+/, "").trim().toLowerCase();
  const account = authAccounts[sessionHandle];
  if (!account && !supabaseEnabled) return;
  const handleChanged = nextHandle !== profile.handle;
  if (!/^[a-z0-9._-]{1,30}$/.test(nextHandle)) {
    showToast("使用者 ID 只能使用英文字母、數字、句點、底線或連字號。", "error");
    profileHandleInput.focus();
    return;
  }
  if (handleChanged && supabaseEnabled) {
    // 雲端帳號用使用者 ID 組成登入帳號，改了之後會無法用新 ID 登入，所以先不開放
    showToast("雲端帳號目前無法更改使用者 ID，因為登入時會用到它。", "error");
    profileHandleInput.value = profile.handle;
    profileHandleInput.focus();
    return;
  }
  if (handleChanged) {
    if (account) {
      const changes = recentHandleChanges(account);
      if (changes.length >= 2) {
        showToast("使用者 ID 在 30 天內最多只能更改 2 次。", "error");
        profileHandleInput.focus();
        return;
      }
      if (authAccounts[nextHandle] && nextHandle !== sessionHandle) {
        showToast("這個使用者 ID 已經被使用。", "error");
        profileHandleInput.focus();
        return;
      }
    }
  }
  // 只有目前密碼被瀏覽器自動填入、沒打新密碼時，不算要改密碼
  const wantsPasswordChange = newPasswordInput.value || confirmPasswordInput.value || (passwordOptions.open && currentPasswordInput.value);
  if (wantsPasswordChange) {
    passwordOptions.open = true;
    if (supabaseEnabled) {
      setBusy(saveButton, true);
      const changed = await changeCloudPassword().catch(() => {
        showToast("密碼更新失敗，請稍後再試。", "error");
        return false;
      });
      setBusy(saveButton, false);
      if (!changed) return;
    } else if (currentPasswordInput.value !== account.password) {
      showToast("目前密碼不正確。", "error");
      currentPasswordInput.focus();
      return;
    } else if (!newPasswordReady()) {
      return;
    } else {
      account.password = newPasswordInput.value;
    }
  }
  profile.name = name;
  profile.handle = nextHandle || profileDefaults.handle;
  profile.bio = profileBioInput.value.trim();
  profile.color = pickedProfileColor();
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
  persistCurrentData();
  // 換了使用者 ID 時帳號清單要馬上寫好，避免重新整理後對不上
  if (handleChanged) flushPersist();
  applyProfile();
  profileModal.classList.remove("open");
  showToast("已儲存個人檔案", "success");
});
applyProfile();

// 問候語跟著時間換：早上「早安」、中午到傍晚「午安」、晚上「晚安」
function greetingFor(date) {
  const hour = date.getHours();
  if (hour >= 5 && hour < 11) return "早安";
  if (hour >= 11 && hour < 18) return "午安";
  return "晚安";
}
function formatToday() {
  const date = new Date();
  const weekday = date.toLocaleDateString("zh-TW", { weekday: "long" });
  document.getElementById("today-label").textContent = `${weekday}，${date.getMonth() + 1} 月 ${date.getDate()} 日`;
  document.getElementById("welcome-greeting").textContent = `${greetingFor(date)}，`;
  document.getElementById("welcome-name").textContent = appData.user.name;
}
// App 一直開著的話，切回來時更新日期和問候語
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) formatToday();
});
// 過了半夜 App 還開著：今天的清單、日程和共同習慣都要換成新的一天，不然會看到昨天的打卡
let renderedDay = currentDateKey();
function checkDayChange() {
  const today = currentDateKey();
  if (today === renderedDay) return;
  if (selectedCalendarKey === renderedDay) {
    selectedCalendarKey = today;
    calendarDate = new Date();
    calendarDate.setDate(1);
  }
  renderedDay = today;
  formatToday();
  applyProfile();
  renderHabitViews();
  renderHabitDetails();
  renderCalendar();
  loadGroups();
}
setInterval(checkDayChange, 30 * 1000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) checkDayChange();
});
document.getElementById("weekly-rate-info").addEventListener("click", () => {
  const first = weekStartDay() === 0 ? "日" : "一";
  showToast(`本週完成率＝本週到目前完成的次數 ÷ 該做的次數。今天還沒做的先不算，每週${first}重新計算。`);
});

// 頂部搜尋：找自己的習慣，點結果打開習慣紀錄（手機版沒有搜尋框）
const habitSearchInput = document.getElementById("habit-search");
const habitSearchResults = document.getElementById("search-results");
let habitSearchActive = -1;
function closeHabitSearch() {
  habitSearchResults.hidden = true;
  habitSearchResults.innerHTML = "";
  habitSearchActive = -1;
  habitSearchInput.setAttribute("aria-expanded", "false");
}
function markHabitSearchOption(options) {
  options.forEach((option, index) => {
    option.classList.toggle("active", index === habitSearchActive);
    option.setAttribute("aria-selected", String(index === habitSearchActive));
  });
}
function renderHabitSearch() {
  const raw = habitSearchInput.value.trim();
  const query = raw.toLowerCase();
  if (!query) {
    closeHabitSearch();
    return;
  }
  const matches = appData.habits.filter((habit) => String(habit.name).toLowerCase().includes(query)).slice(0, 8);
  habitSearchResults.innerHTML = matches.length
    ? matches.map((habit) => `<button type="button" class="search-result" role="option" aria-selected="false" data-habit-id="${escapeHtml(habit.id)}"><span class="habit-symbol small ${habitColor(habit)}">${habitGlyph(habit)}</span><span class="search-result-main"><strong>${escapeHtml(habit.name)}</strong><span>${escapeHtml(habit.frequency || "")} · ${escapeHtml(habitTimeText(habit))}</span></span></button>`).join("")
    : `<p class="search-empty">找不到「${escapeHtml(raw)}」，可以到「我的習慣」新增。</p>`;
  habitSearchActive = matches.length ? 0 : -1;
  markHabitSearchOption([...habitSearchResults.querySelectorAll(".search-result")]);
  habitSearchResults.hidden = false;
  habitSearchInput.setAttribute("aria-expanded", "true");
}
function openHabitSearchResult(option) {
  const habit = appData.habits.find((item) => item.id === option?.dataset.habitId);
  if (!habit) return;
  habitSearchInput.value = "";
  closeHabitSearch();
  habitSearchInput.blur();
  openHabitDetails(habit);
}
habitSearchInput.addEventListener("input", renderHabitSearch);
habitSearchInput.addEventListener("focus", renderHabitSearch);
habitSearchInput.addEventListener("blur", closeHabitSearch);
habitSearchInput.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    habitSearchInput.value = "";
    closeHabitSearch();
    return;
  }
  const options = [...habitSearchResults.querySelectorAll(".search-result")];
  if (!options.length) return;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    habitSearchActive = (habitSearchActive + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
    markHabitSearchOption(options);
  } else if (event.key === "Enter") {
    event.preventDefault();
    openHabitSearchResult(options[Math.max(0, habitSearchActive)]);
  }
});
// 按下結果時輸入框先不要失焦，不然清單會在點到之前就收起來
habitSearchResults.addEventListener("mousedown", (event) => event.preventDefault());
habitSearchResults.addEventListener("click", (event) => openHabitSearchResult(event.target.closest(".search-result")));
function createHabitItem(habit, key = currentDateKey()) {
  const item = document.createElement("article");
  const status = getHabitStatus(habit, key);
  item.className = `habit-item habit-details-trigger ${status}`;
  item.dataset.habitId = habit.id;
  item.innerHTML = `<div class="habit-icon ${habitColor(habit)}"></div><div class="habit-main"><strong></strong><span></span></div><button class="habit-check" type="button"></button>`;
  item.querySelector(".habit-icon").innerHTML = habitGlyph(habit);
  item.querySelector("strong").textContent = habit.name;
  const anytime = isCustomHabit(habit) && !isHabitDueOn(habit, key);
  item.querySelector(".habit-main > span").outerHTML = anytime
    ? `<span>隨時可做 · ${escapeHtml(habit.frequency || "")}</span>`
    : timeLineHtml(habit, key, hasDayTime(habit, key) ? [] : [habit.frequency || ""]);
  bindHabitCheck(item.querySelector(".habit-check"), habit);
  const groupTag = buildGroupTag(habit);
  if (groupTag) item.querySelector(".habit-main").appendChild(groupTag);
  item.addEventListener("click", (event) => {
    if (!event.target.closest("button")) openHabitDetails(habit);
  });
  item.querySelector(".day-time")?.addEventListener("click", () => openDayTime(habit, key));
  return item;
}
const habitDetailsModal = document.getElementById("habit-details-modal");
let selectedDetailsHabit = null;
let habitPageMonth = new Date();
habitPageMonth.setDate(1);
// 我的習慣：卡片上看得到連續天數、最近 7 天，今天要做的可以直接打卡
function createHabitCard(habit, mode) {
  const today = currentDateKey();
  const stats = habitStats(habit);
  const doneToday = stats.done.has(today);
  const card = document.createElement("article");
  card.className = `habit-card hc-${habitColor(habit)}${doneToday ? " is-done" : ""}`;
  card.dataset.habitId = habit.id;
  const symbol = document.createElement("span");
  symbol.className = `habit-symbol ${habitColor(habit)}`;
  symbol.innerHTML = habitGlyph(habit);
  const main = document.createElement("div");
  main.className = "habit-card-main";
  const name = document.createElement("strong");
  name.textContent = habit.name;
  const sub = document.createElement("span");
  sub.className = "habit-card-sub";
  sub.textContent = `${habitTimeText(habit)} · ${habit.frequency || ""}`;
  const meta = document.createElement("div");
  meta.className = "habit-card-meta";
  const streak = document.createElement("span");
  streak.className = "habit-streak";
  if (isCustomHabit(habit)) streak.textContent = stats.total ? `累積 ${stats.total} 次` : "還沒有紀錄";
  else if (stats.current > 0) streak.textContent = `🔥 連續 ${stats.current} ${streakUnit(habit)}`;
  else streak.textContent = stats.total ? `共完成 ${stats.total} 次` : "還沒有紀錄";
  if (!isCustomHabit(habit) && stats.current > 0) streak.classList.add("hot");
  const dots = document.createElement("span");
  dots.className = "week-dots";
  dots.setAttribute("aria-label", "最近 7 天");
  const stateText = { done: "完成", missed: "沒做到", skipped: "跳過", off: "不用做", today: "還沒打卡", upcoming: "還沒到" };
  for (let offset = 6; offset >= 0; offset -= 1) {
    const key = shiftKey(today, -offset);
    const state = dayStateFor(habit, key, stats.done);
    const dot = document.createElement("i");
    dot.className = `week-dot ${state}`;
    dot.title = `${formatDayTitle(key)}：${stateText[state]}`;
    dots.appendChild(dot);
  }
  meta.append(streak, dots);
  main.append(name, sub, meta);
  const groupTag = buildGroupTag(habit);
  if (groupTag) main.appendChild(groupTag);
  const action = document.createElement("div");
  action.className = "habit-card-action";
  if (mode === "later") {
    const next = document.createElement("span");
    next.className = "next-pill";
    next.textContent = isSkipped(habit, today) ? "今天跳過" : nextDueLabel(habit);
    action.appendChild(next);
  } else {
    const check = document.createElement("button");
    check.type = "button";
    check.className = `habit-check${doneToday ? " done" : ""}`;
    check.innerHTML = uiIcon("check");
    check.setAttribute("aria-label", doneToday ? `${habit.name}：今天已完成，查看紀錄` : `${habit.name}：打卡`);
    check.addEventListener("click", (event) => {
      event.stopPropagation();
      quickComplete(habit, today);
    });
    action.appendChild(check);
  }
  card.append(symbol, main, action);
  card.addEventListener("click", (event) => {
    if (!event.target.closest("button")) openHabitDetails(habit);
  });
  return card;
}
function renderHabitLibrary() {
  const library = document.getElementById("habit-library");
  if (!library) return;
  if (!appData.habits.length) {
    renderStarter(library);
    return;
  }
  library.innerHTML = "";
  const today = currentDateKey();
  const dueToday = [];
  const anytime = [];
  const otherDays = [];
  appData.habits.forEach((habit) => {
    if (isHabitDueOn(habit, today)) dueToday.push(habit);
    else if (isCustomHabit(habit) && !isSkipped(habit, today)) anytime.push(habit);
    else otherDays.push(habit);
  });
  const addSection = (title, meta, habits, mode, emptyText = "") => {
    if (!habits.length && !emptyText) return;
    const section = document.createElement("section");
    section.className = "library-section";
    const heading = document.createElement("h2");
    heading.className = "library-section-title";
    heading.textContent = title;
    if (meta) {
      const extra = document.createElement("span");
      extra.textContent = meta;
      heading.appendChild(extra);
    }
    section.appendChild(heading);
    if (habits.length) {
      const grid = document.createElement("div");
      grid.className = "habit-cards";
      sortByTime(habits).forEach((habit) => grid.appendChild(createHabitCard(habit, mode)));
      section.appendChild(grid);
    } else {
      const empty = document.createElement("p");
      empty.className = "library-empty";
      empty.textContent = emptyText;
      section.appendChild(empty);
    }
    library.appendChild(section);
  };
  const doneCount = dueToday.filter((habit) => isHabitCompletedOn(habit, today)).length;
  addSection("今天要做", dueToday.length ? `已完成 ${doneCount}/${dueToday.length}` : "", dueToday, "today", "今天沒有要做的習慣，好好休息吧。");
  addSection("隨時可做", "沒有固定日子，做了就打卡", anytime, "anytime");
  addSection("其他日子", "", otherDays, "later");
}
// 習慣頁：統計、這個月的打卡月曆、寫過的心得
function renderHabitJournal(habit, year, month) {
  const list = document.getElementById("habit-details-list");
  list.innerHTML = "";
  const prefix = `${year}-${pad(month + 1)}-`;
  const entries = (habit.logs || [])
    .filter((log) => String(log?.date || "").startsWith(prefix) && (log.note || (log.media || []).length || log.photo))
    .sort((a, b) => b.date.localeCompare(a.date));
  if (!entries.length) {
    const empty = document.createElement("p");
    empty.className = "habit-journal-empty";
    empty.textContent = "這個月還沒有心得。打卡時寫幾句話或加張照片，就會出現在這裡。";
    list.appendChild(empty);
    return;
  }
  entries.forEach((log) => {
    const status = log.status || "completed";
    const statusText = status === "completed" ? "完成" : status === "missed" ? "沒做到" : "進行中";
    const entry = document.createElement("article");
    entry.className = "journal-entry";
    entry.innerHTML = '<div class="journal-head"><strong></strong><span class="journal-status"></span></div><p class="journal-note"></p><div class="journal-media"></div><div class="journal-actions"><button class="text-btn" type="button" data-journal="edit">編輯</button><button class="text-btn" type="button" data-journal="share">分享</button></div>';
    entry.querySelector("strong").textContent = formatDayTitle(log.date);
    const chip = entry.querySelector(".journal-status");
    chip.textContent = statusText;
    chip.classList.add(status);
    const note = entry.querySelector(".journal-note");
    if (log.note) note.textContent = log.note;
    else note.remove();
    const mediaBox = entry.querySelector(".journal-media");
    const media = logMediaItems(log);
    media.forEach((item) => {
      const element = document.createElement(item.type === "video" ? "video" : "img");
      setMediaSource(element, item);
      if (item.type === "video") {
        element.controls = true;
        mediaBox.appendChild(element);
        return;
      }
      element.alt = `${log.date} 的照片`;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "journal-photo";
      button.appendChild(element);
      mediaBox.appendChild(button);
    });
    if (!media.length) mediaBox.remove();
    entry.querySelector('[data-journal="edit"]').addEventListener("click", () => openRecordEditor({ habit, date: log.date }));
    entry.querySelector('[data-journal="share"]').addEventListener("click", () => shareHabitRecord(habit, log.date, log, statusText));
    list.appendChild(entry);
  });
  hydrateMedia(list);
}
function renderHabitDetails() {
  const habit = selectedDetailsHabit;
  if (!habit) return;
  if (!appData.habits.includes(habit)) {
    selectedDetailsHabit = null;
    habitDetailsModal.classList.remove("open");
    return;
  }
  const stats = habitStats(habit);
  const color = habitColor(habit);
  document.getElementById("habit-details-title").textContent = habit.name;
  const symbol = document.getElementById("habit-page-symbol");
  symbol.className = `habit-symbol large ${color}`;
  symbol.innerHTML = habitGlyph(habit);
  document.getElementById("habit-page-schedule").textContent = `${habit.frequency || "自訂頻率"} · ${habitTimeText(habit)}`;
  const doneToday = stats.done.has(currentDateKey());
  const checkToday = document.getElementById("habit-page-check");
  checkToday.textContent = doneToday ? "✓ 今天已完成" : "今天打卡";
  checkToday.classList.toggle("done", doneToday);
  checkToday.classList.toggle("hidden", !doneToday && (isSkipped(habit, currentDateKey()) || !(isHabitDueOn(habit, currentDateKey()) || isCustomHabit(habit))));
  const start = keyToDate(habit.createdAt || currentDateKey());
  document.getElementById("habit-page-since").textContent = `${start.getFullYear()} 年 ${start.getMonth() + 1} 月 ${start.getDate()} 日開始 · 共完成 ${stats.total} 次`;
  const unit = streakUnit(habit);
  const tiles = isCustomHabit(habit)
    ? [[stats.total, "總共完成（次）"], [stats.count30, "近 30 天（次）"], [stats.week, "本週（次）"]]
    : [[stats.current, `目前連續（${unit}）`], [stats.best, `最長連續（${unit}）`], [stats.rate30 === null ? "—" : `${stats.rate30}%`, "完成率（近\u00a030\u00a0天）"]];
  document.getElementById("habit-page-stats").innerHTML = tiles.map(([value, label]) => `<div class="habit-stat"><strong>${escapeHtml(String(value))}</strong><span>${escapeHtml(label)}</span></div>`).join("");
  const year = habitPageMonth.getFullYear();
  const month = habitPageMonth.getMonth();
  document.getElementById("habit-month-title").textContent = `${year} 年 ${month + 1} 月`;
  const firstDay = weekdayRank(new Date(year, month, 1).getDay());
  const days = new Date(year, month + 1, 0).getDate();
  const today = currentDateKey();
  const noted = new Set((habit.logs || []).filter((log) => log?.note || (log?.media || []).length || log?.photo).map((log) => log.date));
  const stateText = { done: "完成", missed: "沒做到", skipped: "跳過", off: "不用做", today: "今天還沒打卡", upcoming: "還沒到" };
  let cells = "";
  for (let blank = 0; blank < firstDay; blank += 1) cells += '<span class="hm-blank"></span>';
  for (let day = 1; day <= days; day += 1) {
    const key = dateKey(new Date(year, month, day));
    const state = dayStateFor(habit, key, stats.done);
    const classes = ["hm-day", state, key === today ? "is-today" : "", noted.has(key) ? "has-note" : ""].filter(Boolean).join(" ");
    const label = `${month + 1} 月 ${day} 日：${stateText[state]}${noted.has(key) ? "，有心得" : ""}`;
    cells += `<button type="button" class="${classes}" data-date="${key}"${key > today ? " disabled" : ""} aria-label="${label}">${day}</button>`;
  }
  const grid = document.getElementById("habit-month-grid");
  grid.className = `habit-month-grid hc-${color}`;
  grid.innerHTML = cells;
  renderHabitJournal(habit, year, month);
}
document.getElementById("habit-month-grid").addEventListener("click", (event) => {
  const day = event.target.closest(".hm-day[data-date]");
  if (!day || day.disabled || !selectedDetailsHabit) return;
  openRecordEditor({ habit: selectedDetailsHabit, date: day.dataset.date });
});
document.getElementById("habit-page-check").addEventListener("click", () => {
  if (selectedDetailsHabit) quickComplete(selectedDetailsHabit, currentDateKey());
});
// 習慣頁換月份：月曆和心得往同一個方向滑進來
function moveHabitMonth(step) {
  habitPageMonth = new Date(habitPageMonth.getFullYear(), habitPageMonth.getMonth() + step, 1);
  renderHabitDetails();
  slideIn(document.getElementById("habit-month-grid"), { dx: step * 20, dy: 0, duration: 280 });
  slideIn(document.getElementById("habit-month-title"), { dx: step * 8, dy: 0, duration: 280 });
  slideIn(document.getElementById("habit-details-list"), { dy: 6, duration: 260 });
}
document.getElementById("habit-month-prev").addEventListener("click", () => moveHabitMonth(-1));
document.getElementById("habit-month-next").addEventListener("click", () => moveHabitMonth(1));
bindSwipe(document.getElementById("habit-month-grid"), moveHabitMonth);
// 分享紀錄時附上照片影片：雲端的檔案要先下載，超過 4 秒（例如大影片）就只分享文字
async function collectShareFiles(habit, date, media) {
  const gather = (async () => {
    await signMediaPaths(mediaPaths(media));
    const files = [];
    for (const item of media) {
      const source = item.data || cachedMediaUrl(item.path);
      if (!source) continue;
      const blob = await (await fetch(source)).blob();
      const extension = item.type === "video" ? videoExtension(blob.type) : "jpg";
      files.push(new File([blob], item.name || `${publicHabitName(habit)}-${date}-${files.length + 1}.${extension}`, { type: blob.type }));
    }
    return files;
  })();
  const timeout = new Promise((resolve) => setTimeout(() => resolve([]), 4000));
  return Promise.race([gather, timeout]).catch(() => []);
}
async function shareHabitRecord(habit, date, log, status) {
  const link = !supabaseEnabled ? "" : habit.groupId && supabaseUser && !accountSuspended() ? inviteLink(habit.groupId) : appUrl();
  const name = publicHabitName(habit);
  const text = `${name} · ${date}\n${tr("狀態：")}${tr(status)}${log?.note ? `\n${tr("筆記：")}${log.note}` : ""}${link ? `\n${tr("一起來養成：")}${link}` : ""}`;
  try {
    const files = await collectShareFiles(habit, date, logMediaItems(log));
    if (navigator.share) {
      const shareData = files.length ? { title: name, text, files } : { title: name, text };
      if (!navigator.canShare || navigator.canShare(shareData)) {
        await navigator.share(shareData);
        return;
      }
    }
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      showToast("分享內容已複製，可貼給朋友。", "success");
    } else {
      window.alert(text);
    }
  } catch (error) {
    if (error?.name !== "AbortError") showToast("分享失敗，請稍後再試。", "error");
  }
}
function openHabitDetails(habit) {
  selectedDetailsHabit = habit;
  habitPageMonth = new Date();
  habitPageMonth.setDate(1);
  const groupButton = document.getElementById("open-habit-group");
  groupButton.classList.toggle("hidden", !(supabaseEnabled && supabaseUser) || (accountSuspended() && !habit.groupId));
  groupButton.textContent = habit.groupId ? "共同習慣" : "邀請朋友";
  renderHabitDetails();
  habitDetailsModal.classList.add("open");
  habitDetailsModal.querySelector(".modal").scrollTop = 0;
}
const habitSettingsModal = document.getElementById("habit-settings-modal");
const settingsHabitTimeType = document.getElementById("settings-habit-time-type");
const settingsHabitTimeRange = document.getElementById("settings-habit-time-range");
const settingsHabitFrequencyType = document.getElementById("settings-habit-frequency-type");
const settingsHabitWeekdayOptions = document.getElementById("settings-habit-weekday-options");
const settingsHabitCustomField = document.getElementById("settings-habit-custom-frequency-field");
const settingsHabitCustomInput = document.getElementById("settings-habit-custom-frequency");
const syncSettingsSegments = [settingsHabitFrequencyType, settingsHabitTimeType].map(segmentSelect);
const settingsPickers = setupHabitPickers(document.getElementById("settings-symbol-picker"), document.getElementById("settings-color-picker"));
// 舊資料沒有 frequencyType，從文字推回來
function getFrequencyType(habit) {
  if (["daily", "weekly", "custom"].includes(habit.frequencyType)) return habit.frequencyType;
  return habit.frequency === "每日" || habit.frequency === "每天" ? "daily" : "custom";
}
// animate：使用者自己切換時才播淡入；打開視窗時直接擺好
function updateSettingsFrequencyFields(animate = false) {
  const toggle = animate ? revealToggle : (element, show) => element.classList.toggle("hidden", !show);
  toggle(settingsHabitWeekdayOptions, settingsHabitFrequencyType.value === "weekly");
  toggle(settingsHabitCustomField, settingsHabitFrequencyType.value === "custom");
}
settingsHabitFrequencyType.addEventListener("change", () => updateSettingsFrequencyFields(true));
// 頻率改了：把昨天以前用的規則記下來，過去的打卡紀錄和連續天數照舊計算
function recordRuleChange(habit, previousRule) {
  const today = currentDateKey();
  if ((habit.createdAt || today) >= today) return;
  const yesterday = shiftKey(today, -1);
  const history = habit.ruleHistory || [];
  if (history.some((rule) => rule.until === yesterday)) return;
  habit.ruleHistory = [...history, { until: yesterday, ...previousRule }];
}
// 名稱後面加了對方暱稱的習慣，那個名稱只有自己看得到（publicHabitName）；自己改名後就會公開，先提醒一聲
function updateHabitNameHint() {
  const name = document.getElementById("settings-habit-name").value.trim();
  const habit = selectedDetailsHabit;
  const renamed = Boolean(habit) && publicHabitName(habit) !== habit.name && name !== "" && name !== habit.name;
  const text = renamed ? "改名後，別人看到的也會是新名稱。" : "";
  const hint = document.getElementById("settings-habit-name-hint");
  // 內容沒變就不重寫，打字時螢幕閱讀器才不會一直重複念
  if (Boolean(hint.textContent) !== renamed) hint.textContent = text;
}
document.getElementById("settings-habit-name").addEventListener("input", updateHabitNameHint);
function openHabitSettings() {
  if (!selectedDetailsHabit) return;
  const habit = selectedDetailsHabit;
  document.getElementById("settings-habit-name").value = habit.name;
  updateHabitNameHint();
  settingsHabitTimeType.value = habit.timeType === "range" && habit.startTime ? "range" : "all-day";
  document.getElementById("settings-habit-start").value = habit.startTime || "08:00";
  document.getElementById("settings-habit-end").value = habit.endTime || "09:00";
  settingsHabitTimeRange.classList.toggle("hidden", settingsHabitTimeType.value === "all-day");
  settingsPickers.set(habit.symbol, habit.icon);
  const frequencyType = getFrequencyType(habit);
  settingsHabitFrequencyType.value = frequencyType;
  settingsHabitWeekdayOptions.querySelectorAll("input").forEach((input) => {
    input.checked = (habit.weekdays || []).map(Number).includes(Number(input.value));
  });
  settingsHabitCustomInput.value = frequencyType === "custom" ? (habit.customFrequency || habit.frequency || "") : "";
  syncSettingsSegments.forEach((sync) => sync());
  updateSettingsFrequencyFields();
  document.getElementById("settings-habit-hint").textContent = "改了頻率之後，以前的打卡紀錄和連續天數都會保留。";
  habitSettingsModal.classList.add("open");
}
document.getElementById("open-habit-settings").addEventListener("click", openHabitSettings);
document.getElementById("close-habit-settings").addEventListener("click", () => habitSettingsModal.classList.remove("open"));
settingsHabitTimeType.addEventListener("change", () => {
  revealToggle(settingsHabitTimeRange, settingsHabitTimeType.value !== "all-day");
});
document.getElementById("save-habit-settings").addEventListener("click", () => {
  const habit = selectedDetailsHabit;
  if (!habit) return;
  const name = document.getElementById("settings-habit-name").value.trim();
  const timeType = settingsHabitTimeType.value;
  const startTime = document.getElementById("settings-habit-start").value;
  const endTime = document.getElementById("settings-habit-end").value;
  if (!name) {
    showToast("請輸入習慣名稱。", "error");
    shakeElement(document.getElementById("settings-habit-name"));
    return;
  }
  if (timeType === "range" && getDurationMinutes(startTime, endTime) <= 0) {
    showToast("結束時間必須晚於開始時間。", "error");
    shakeElement(settingsHabitTimeRange);
    return;
  }
  const frequencyType = settingsHabitFrequencyType.value;
  const weekdays = [...settingsHabitWeekdayOptions.querySelectorAll("input:checked")].map((input) => Number(input.value));
  const customFrequency = settingsHabitCustomInput.value.trim();
  if (frequencyType === "weekly" && weekdays.length === 0) {
    showToast("請至少選擇一個星期。", "error");
    shakeElement(settingsHabitWeekdayOptions);
    return;
  }
  if (frequencyType === "custom" && !customFrequency) {
    settingsHabitCustomInput.focus();
    shakeElement(settingsHabitCustomInput);
    return;
  }
  const previousType = getFrequencyType(habit);
  const frequencyChanged = frequencyType !== previousType
    || (frequencyType === "weekly" && [...weekdays].sort().join() !== [...(habit.weekdays || [])].map(Number).sort().join());
  if (frequencyChanged) {
    recordRuleChange(habit, { frequencyType: previousType, weekdays: (habit.weekdays || []).map(Number), frequency: habit.frequency || "" });
  }
  if (habit.name !== name) delete habit.sharedAs;
  habit.name = name;
  habit.symbol = settingsPickers.symbol();
  habit.icon = settingsPickers.color();
  habit.timeType = timeType;
  habit.startTime = timeType === "all-day" ? null : startTime;
  habit.endTime = timeType === "all-day" ? null : endTime;
  habit.time = timeType === "all-day" ? "整天" : `${startTime}-${endTime}`;
  habit.frequencyType = frequencyType;
  habit.weekdays = frequencyType === "weekly" ? weekdays : [];
  habit.customFrequency = frequencyType === "custom" ? customFrequency : "";
  habit.frequency = frequencyType === "daily" ? "每日" : frequencyType === "weekly"
    ? `每週${[...weekdays].sort((a, b) => weekdayRank(a) - weekdayRank(b)).map((day) => weekdayNames[day]).join("、")}`
    : customFrequency;
  // 今天和之後加做的也跟著用新時間；過去的維持當時的安排，單獨改過那天時間的也不動
  const today = currentDateKey();
  Object.entries(appData.schedule).forEach(([key, entries]) => entries.forEach((entry) => {
    if (entry.habitId !== habit.id) return;
    entry.title = name;
    if (isStrayDayTime(habit, key, entry)) removeExtra(habit, key);
    else if (key >= today && !entry.customTime) Object.assign(entry, { time: habit.time, timeType, startTime: habit.startTime, endTime: habit.endTime });
  }));
  persistCurrentData();
  renderHabitViews();
  renderCalendar();
  renderHabitDetails();
  habitSettingsModal.classList.remove("open");
  showToast("已更新習慣", "success");
});
document.getElementById("delete-habit").addEventListener("click", () => {
  const habit = selectedDetailsHabit;
  if (!habit) return;
  const sharedHabit = Boolean(habit.groupId && supabaseEnabled && supabaseUser);
  const question = sharedHabit
    ? `確定要刪除「${habit.name}」嗎？\n所有打卡紀錄和照片會一起刪除，也會離開這個共同習慣（其他成員不受影響）。`
    : `確定要刪除「${habit.name}」嗎？\n所有打卡紀錄和照片會一起刪除，刪除後無法復原。`;
  if (!window.confirm(question)) return;
  if (sharedHabit) leaveGroupRemote(habit.groupId);
  removeCheckinMedia((habit.logs || []).flatMap((log) => mediaPaths(logMediaItems(log))));
  appData.habits = appData.habits.filter((item) => item.id !== habit.id);
  Object.keys(appData.schedule).forEach((key) => removeExtra(habit, key));
  persistCurrentData();
  habitSettingsModal.classList.remove("open");
  habitDetailsModal.classList.remove("open");
  selectedDetailsHabit = null;
  renderHabitViews();
  renderCalendar();
  applyProfile();
  showToast(`已刪除「${habit.name}」`, "success");
});
document.getElementById("close-habit-details-modal").addEventListener("click", () => {
  selectedDetailsHabit = null;
  habitDetailsModal.classList.remove("open");
});
// 每週從哪天開始：設定選「星期日」就從週日算，否則從週一
// （用 appData.settings：它和 settings 一起存、一起同步，而且在 settings 宣告前就能讀）
function weekStartDay() {
  return appData.settings?.weekStart === "星期日" ? 0 : 1;
}
// 星期幾（0 = 週日）是一週裡的第幾天，0 = 第一天
function weekdayRank(day) {
  return (Number(day) - weekStartDay() + 7) % 7;
}
function getWeekStart(date) {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - weekdayRank(start.getDay()));
  return start;
}
// 依「每週開始日」排好月曆的星期表頭，以及新增、編輯習慣時選星期的順序
function applyWeekStart() {
  const order = [0, 1, 2, 3, 4, 5, 6].sort((a, b) => weekdayRank(a) - weekdayRank(b));
  document.querySelectorAll(".calendar-days, .habit-month-days").forEach((row) => {
    row.innerHTML = order.map((day) => `<span>${weekdayNames[day]}</span>`).join("");
  });
  document.querySelectorAll(".weekday-options").forEach((box) => {
    order.forEach((day) => {
      const label = box.querySelector(`input[value="${day}"]`)?.closest("label");
      if (label) box.appendChild(label);
    });
  });
}
// 本週七天：每天一個圓圈，外圈是完成比例；點一下打開那天的日程，漏掉的可以補打卡
const weeklyDays = document.getElementById("weekly-days");
function renderWeeklyProgress() {
  if (!weeklyDays) return;
  // 已經畫過就沿用，只改數字和外圈，打卡後外圈會平滑地長出來
  if (weeklyDays.children.length !== 7) {
    weeklyDays.innerHTML = '<button class="week-day" type="button"><span class="week-day-name"></span><span class="week-day-ring"><svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18"/><circle class="value" cx="20" cy="20" r="18" pathLength="100"/></svg><b></b></span><small></small></button>'.repeat(7);
  }
  const start = dateKey(getWeekStart(new Date()));
  const today = currentDateKey();
  [...weeklyDays.children].forEach((day, offset) => {
    const key = shiftKey(start, offset);
    const date = keyToDate(key);
    const due = habitsDueOn(key);
    const done = due.filter((habit) => isHabitCompletedOn(habit, key)).length;
    const allDone = due.length > 0 && done === due.length;
    const upcoming = key > today;
    day.dataset.date = key;
    day.className = ["week-day", key === today ? "today" : "", upcoming ? "upcoming" : "", allDone ? "all-done" : "", done ? "" : "empty"].filter(Boolean).join(" ");
    day.querySelector(".week-day-name").textContent = weekdayNames[date.getDay()];
    day.querySelector("b").innerHTML = allDone ? uiIcon("check") : date.getDate();
    day.querySelector("small").textContent = upcoming ? "" : due.length ? `${done}/${due.length}` : "–";
    day.querySelector(".value").style.strokeDashoffset = String(due.length ? 100 - (done / due.length) * 100 : 100);
    day.setAttribute("aria-label", `${formatDayTitle(key)}，${!due.length ? "這天沒有安排習慣" : upcoming ? `${due.length} 個習慣` : `已完成 ${done}/${due.length}`}`);
  });
}
weeklyDays?.addEventListener("click", (event) => {
  const day = event.target.closest(".week-day[data-date]");
  if (!day) return;
  showView("calendar");
  selectCalendarDay(day.dataset.date);
});
// 本週完成率只算到今天為止；今天還沒做的先不算，不然一早打開就會看到數字往下掉
function updateWeeklyCompletionRate() {
  const start = dateKey(getWeekStart(new Date()));
  const today = currentDateKey();
  let due = 0;
  let done = 0;
  let waiting = 0;
  for (let key = start; key <= today; key = shiftKey(key, 1)) {
    habitsDueOn(key).forEach((habit) => {
      if (isHabitCompletedOn(habit, key)) {
        due += 1;
        done += 1;
      } else if (key === today) waiting += 1;
      else due += 1;
    });
  }
  const rate = due ? Math.round((done / due) * 100) : 0;
  setCount(document.getElementById("weekly-completion-rate").firstChild, rate);
  // 這週還沒打卡：不放大大的 0%，換成一句話
  document.getElementById("week-sum").classList.toggle("no-rate", !done);
  document.getElementById("weekly-completion-foot").textContent = due ? `到目前完成 ${done}/${due} 次` : waiting ? "從今天的習慣開始" : "本週還沒有要做的習慣";
  updateWeeklyProgressNote({ due, done, waiting });
  renderWeeklyProgress();
}
// 「這一週」的那句話跟著實際進度換。有漏掉的就說可以補打卡；都做到了只看數字就好。
// due 不含今天還沒做的，也不含跳過和那天不用做的，所以少掉的都是漏掉、現在還能補的
function updateWeeklyProgressNote({ due, done, waiting }) {
  const note = document.getElementById("weekly-progress-note");
  if (!note) return;
  let text = "";
  if (!due && !waiting) text = "這週到今天還沒有要做的習慣。";
  else if (!due) text = "新的一週開始了，從今天的第一個習慣做起。";
  else if (done < due) text = done / due >= 0.5 ? "進度不錯，漏掉的點那一天就能補打卡。" : "慢慢來，漏掉的點那一天就能補打卡。";
  note.textContent = text;
  note.hidden = !text;
}
// 還沒有習慣的人先選第一個習慣。最前面 6 個（STARTER_FIRST）先出現，也是「新增習慣」視窗的建議；
// 按「看更多習慣」才依分類顯示其他的。沒寫 days 就是每天，沒寫 start 就是整天
const STARTER_FIRST = 6;
const STARTER_HABITS = [
  { name: "走路 15 分鐘", symbol: "🚶", icon: "mint" },
  { name: "多喝一杯水", symbol: "💧", icon: "blue" },
  { name: "閱讀 10 分鐘", symbol: "📖", icon: "orange" },
  { name: "伸展 5 分鐘", symbol: "🤸", icon: "mint" },
  { name: "寫一句日記", symbol: "✍️", icon: "orange" },
  { name: "整理桌面", symbol: "🧹", icon: "mint" },
  { group: "動一動", name: "運動 10 分鐘", symbol: "💪", icon: "orange" },
  { group: "動一動", name: "慢跑 10 分鐘", symbol: "🏃", icon: "blue", days: [3, 6] },
  { group: "動一動", name: "騎車 15 分鐘", symbol: "🚴", icon: "blue", days: [6] },
  { group: "好好吃", name: "吃一份蔬菜", symbol: "🥗", icon: "mint" },
  { group: "好好吃", name: "吃一份水果", symbol: "🍎", icon: "orange" },
  { group: "好好吃", name: "自己煮一餐", symbol: "🍳", icon: "orange", days: [0] },
  { group: "好好休息", name: "11 點前睡覺", symbol: "😴", icon: "purple", start: "22:30", end: "23:00" },
  { group: "好好休息", name: "睡前不滑手機", symbol: "🌙", icon: "purple", start: "22:00", end: "22:30" },
  { group: "好好休息", name: "曬太陽 10 分鐘", symbol: "☀️", icon: "orange" },
  { group: "好好休息", name: "冥想 5 分鐘", symbol: "🧘", icon: "purple" },
  { group: "學一點", name: "背 5 個單字", symbol: "🧠", icon: "blue" },
  { group: "學一點", name: "念書 25 分鐘", symbol: "📚", icon: "blue" },
  { group: "學一點", name: "寫程式 15 分鐘", symbol: "💻", icon: "purple" },
  { group: "學一點", name: "聽 Podcast", symbol: "🎧", icon: "purple", days: [2, 5] },
  { group: "日常生活", name: "記今天的帳", symbol: "💰", icon: "orange" },
  { group: "日常生活", name: "幫植物澆水", symbol: "🌱", icon: "mint", days: [0, 3] },
  { group: "日常生活", name: "寫明天三件事", symbol: "📋", icon: "purple" },
  { group: "日常生活", name: "聯絡朋友", symbol: "💬", icon: "mint", days: [0] },
  { group: "創作和心情", name: "感謝一件事", symbol: "🙏", icon: "purple" },
  { group: "創作和心情", name: "畫一張小圖", symbol: "🎨", icon: "orange" },
  { group: "創作和心情", name: "練樂器 10 分鐘", symbol: "🎸", icon: "purple" },
  { group: "創作和心情", name: "拍一張照片", symbol: "📷", icon: "blue" }
];
// 總覽和「我的習慣」共用同一份選擇
const starterState = { picked: new Set(), expanded: false };
const starterDays = (item) => [...item.days].sort((a, b) => (a || 7) - (b || 7)).map((day) => "日一二三四五六"[day]).join("、");
function starterItemHtml(item) {
  const index = STARTER_HABITS.indexOf(item);
  const note = item.days ? `週${starterDays(item)}` : item.start ? `${item.start}–${item.end}` : "";
  return `<button class="starter-item" type="button" data-starter="${index}" aria-pressed="${starterState.picked.has(index)}"><span class="habit-icon ${item.icon}" aria-hidden="true">${habitGlyph(item)}</span><span>${escapeHtml(item.name)}${note ? `<small>${note}</small>` : ""}</span></button>`;
}
function starterMoreHtml() {
  if (!starterState.expanded) return '<button class="secondary-btn starter-more" type="button" data-starter-more>看更多習慣</button>';
  const more = STARTER_HABITS.slice(STARTER_FIRST);
  return [...new Set(more.map((item) => item.group))].map((group) => `<h3 class="starter-group" tabindex="-1">${group}</h3><div class="starter-grid">${more.filter((item) => item.group === group).map(starterItemHtml).join("")}</div>`).join("");
}
function starterHtml() {
  return `<div class="starter"><div class="starter-head"><strong>想從哪個開始？</strong><span>先選 1～3 個就好，之後隨時能改。</span></div><div class="starter-grid">${STARTER_HABITS.slice(0, STARTER_FIRST).map(starterItemHtml).join("")}</div><div data-starter-rest>${starterMoreHtml()}</div><div class="starter-bar"><button class="text-btn starter-custom" type="button" data-starter-custom>自己建立習慣</button><button class="primary-btn" type="button" data-starter-add disabled>加入習慣</button></div></div>`;
}
// 背景同步會一直重畫畫面：已經有這組按鈕就只更新選了哪些，捲動位置和鍵盤焦點才不會跑掉
function renderStarter(container) {
  if (!container.querySelector(".starter")) container.innerHTML = starterHtml();
  syncStarter();
}
function syncStarter() {
  const count = starterState.picked.size;
  document.querySelectorAll(".starter").forEach((starter) => {
    starter.querySelectorAll("[data-starter]").forEach((button) => button.setAttribute("aria-pressed", String(starterState.picked.has(Number(button.dataset.starter)))));
    const add = starter.querySelector("[data-starter-add]");
    add.disabled = !count;
    add.textContent = count ? `加入 ${count} 個習慣` : "加入習慣";
  });
}
function addStarterHabits() {
  const picked = [...starterState.picked].sort((a, b) => a - b).map((index) => STARTER_HABITS[index]);
  if (!picked.length) return;
  starterState.picked.clear();
  starterState.expanded = false;
  const today = currentDateKey();
  // 英文介面就用英文名稱建立，之後顯示和分享都一致
  const habits = picked.map((item) => habitFromTemplate({
    name: tr(item.name),
    symbol: item.symbol,
    icon: item.icon,
    ...(item.days ? { frequencyType: "weekly", weekdays: item.days, frequency: `每週${starterDays(item)}` } : { frequencyType: "daily", frequency: "每日" }),
    ...(item.start ? { timeType: "range", startTime: item.start, endTime: item.end, time: `${item.start}-${item.end}` } : { timeType: "all-day" })
  }));
  // 選的全都不是今天要做的：讓它們今天也出現一次，馬上就能打卡
  if (!habits.some((habit) => isHabitDueOn(habit, today))) habits.forEach((habit) => addExtra(habit, today));
  afterHabitsCreated();
  showView("overview");
  window.scrollTo({ top: 0 });
  // 焦點移到清單本身，不放在打卡圓圈上：連按兩下或按住 Enter、空白鍵都不會誤打卡，再按 Tab 就到第一個習慣
  const list = document.querySelector("#overview .habit-list");
  list.focus({ preventScroll: true });
  // 用點的連按兩下時，第二下不要按到剛換上來的東西。空白鍵的第二下也不要捲動頁面
  ignoreDoubleClick();
  const keepStill = (event) => {
    if (event.key === " " && event.target === list) event.preventDefault();
  };
  list.addEventListener("keydown", keepStill);
  showToast("做完了，點右邊的圓圈打卡", "info", { group: "starter", ...inviteToastOptions(habits[habits.length - 1]) });
  setTimeout(() => list.removeEventListener("keydown", keepStill), 400);
}
// 新增習慣視窗：名稱下面放幾個常見習慣，點一下就填好名稱和圖示，還是可以再改
const habitSuggestions = document.getElementById("habit-suggestions");
const habitNameInput = document.getElementById("habit-name");
function suggestedHabits() {
  const owned = new Set(appData.habits.map((habit) => habit.name));
  return STARTER_HABITS.slice(0, STARTER_FIRST).filter((item) => !owned.has(tr(item.name)) && !owned.has(item.name));
}
function syncHabitSuggestions() {
  habitSuggestions.querySelectorAll("button").forEach((button) => button.setAttribute("aria-pressed", String(tr(button.dataset.name) === habitNameInput.value.trim())));
}
function openCreateHabit() {
  const items = suggestedHabits();
  habitSuggestions.hidden = !items.length;
  habitSuggestions.innerHTML = items.map((item) => `<button type="button" data-name="${escapeHtml(item.name)}" aria-pressed="false"><span aria-hidden="true">${habitGlyph(item)}</span><span>${escapeHtml(item.name)}</span></button>`).join("");
  habitSuggestions.scrollLeft = 0;
  syncHabitSuggestions();
  modal.classList.add("open");
}
habitSuggestions.addEventListener("click", (event) => {
  const item = STARTER_HABITS.find((entry) => entry.name === event.target.closest("[data-name]")?.dataset.name);
  if (!item) return;
  habitNameInput.value = tr(item.name);
  createPickers.set(item.symbol, item.icon);
  updateHabitStylePreview();
  popElement(habitStylePreview, 1.2);
  syncHabitSuggestions();
});
habitNameInput.addEventListener("input", syncHabitSuggestions);
// 剛建立習慣時最想找人一起：提示上直接放「邀請朋友」
function inviteToastOptions(habit) {
  return supabaseEnabled && supabaseUser && !accountSuspended() ? { actions: [{ label: "邀請朋友", onClick: () => openInviteShare(habit) }] } : {};
}
// 還沒有夥伴一起養成任何習慣（名單讀到了才知道）
function hasNoPartners() {
  return Boolean(supabaseEnabled && supabaseUser) && !accountSuspended() && groupState.loaded && ![...groupState.byId.values()].some((group) => Number(group.member_count) > 1);
}
document.addEventListener("click", (event) => {
  if (event.target.closest("[data-today-community]")) {
    showView("community");
    return;
  }
  const inviteButton = event.target.closest("[data-today-invite]");
  if (inviteButton) {
    openInviteShare(appData.habits.find((habit) => habit.id === inviteButton.dataset.todayInvite));
    return;
  }
  if (event.target.closest("[data-starter-custom]")) {
    openCreateHabit();
    return;
  }
  const more = event.target.closest("[data-starter-more]");
  if (more) {
    const starter = more.closest(".starter");
    starterState.expanded = true;
    document.querySelectorAll("[data-starter-rest]").forEach((rest) => { rest.innerHTML = starterMoreHtml(); });
    starter.querySelector(".starter-group").focus({ preventScroll: true });
    return;
  }
  if (event.target.closest("[data-starter-add]")) {
    addStarterHabits();
    return;
  }
  const button = event.target.closest("[data-starter]");
  if (!button) return;
  const index = Number(button.dataset.starter);
  if (!starterState.picked.delete(index)) starterState.picked.add(index);
  syncStarter();
});
function renderHabitViews() {
  const todayList = document.querySelector(".habit-list");
  const today = currentDateKey();
  const todayHabits = sortByTime(appData.habits.filter((habit) => isHabitDueOn(habit, today) || (isCustomHabit(habit) && !isSkipped(habit, today))), today);
  if (!appData.habits.length) {
    renderStarter(todayList);
  } else {
    todayList.innerHTML = "";
    todayHabits.forEach((habit) => todayList.appendChild(createHabitItem(habit, today)));
    if (!todayHabits.length) todayList.innerHTML = '<div class="empty-state compact today-empty"><span>今天沒有要做的習慣，好好休息吧。</span></div>';
  }
  const todayDone = todayHabits.filter((habit) => isHabitCompletedOn(habit, today)).length;
  const todayCount = document.getElementById("today-habit-count");
  todayCount.textContent = `${todayDone}/${todayHabits.length}`;
  todayCount.hidden = !todayHabits.length;
  // 還沒有習慣時，全是 0 的統計先收起來，專心選第一個習慣
  document.getElementById("overview").classList.toggle("no-habits", !appData.habits.length);
  const allDone = todayDone > 0 && todayDone === todayHabits.length;
  todayCount.classList.toggle("all-done", allDone);
  // 今天全部完成：給一句鼓勵。還沒有夥伴的，請他找朋友一起；有夥伴的，帶去看朋友的進度
  if (allDone) {
    const inviteHabit = hasNoPartners() ? lastDoneToday(todayHabits) : null;
    const text = inviteHabit ? "下一個，找朋友一起吧。" : "明天再繼續，也去幫朋友加油。";
    const action = inviteHabit
      ? `<button class="secondary-btn small-btn" type="button" data-today-invite="${escapeHtml(inviteHabit.id)}">邀請朋友</button>`
      : supabaseEnabled && supabaseUser ? '<button class="secondary-btn small-btn" type="button" data-today-community>看看動態</button>' : "";
    todayList.insertAdjacentHTML("beforeend", `<div class="today-done"><span class="brand-mark" aria-hidden="true">${document.querySelector(".mobile-brand .brand-mark").innerHTML}</span><div><strong>今天的習慣都完成了</strong><span>${text}</span></div>${action}</div>`);
  }
  renderHabitLibrary();
  updateWeeklyCompletionRate();
}
formatToday();
renderHabitViews();

function renderSoloState() {
  renderGroupSide();
  applyProfile();
}
renderSoloState();

const settingsModal = document.getElementById("settings-modal");
const settingsDefaults = { ...initialAppData.settings, ...appData.settings };
const settings = { ...settingsDefaults, ...(JSON.parse(localStorage.getItem("habitly-settings") || "{}")) };
// animate：從設定切換時讓整頁顏色一起淡過去，而不是一閃就換掉
let themeSwitchTimer = null;
const systemDarkTheme = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : { matches: false };
function applyTheme({ animate = false } = {}) {
  const dark = settings.theme === "dark" || (settings.theme === "system" && systemDarkTheme.matches);
  if (animate && !reducedMotion.matches && dark !== document.body.classList.contains("dark-theme")) {
    document.documentElement.classList.add("theme-switching");
    clearTimeout(themeSwitchTimer);
    themeSwitchTimer = setTimeout(() => document.documentElement.classList.remove("theme-switching"), 450);
  }
  document.body.classList.toggle("dark-theme", dark);
}
// 「跟隨系統」：系統切換深淺色時跟著換
systemDarkTheme.addEventListener?.("change", () => {
  if (settings.theme === "system") applyTheme({ animate: true });
});
// 語言：選英文時由 i18n.js 把畫面翻成英文；從英文切回中文要重新載入頁面
function applyLanguage() {
  if (!window.HabitlyI18n) return;
  if (window.HabitlyI18n.setLanguage(settings.language === "en" ? "en" : "zh") === "reload") {
    flushPersist().catch(() => {}).finally(() => window.location.reload());
  }
}
document.getElementById("copy-contact-email").addEventListener("click", async () => {
  const email = document.querySelector(".contact-email");
  if (await copyText(email.textContent)) {
    showToast("信箱已複製，貼到信件的收件人就可以了。", "success");
    return;
  }
  window.getSelection().selectAllChildren(email);
  showToast("請長按信箱手動複製。");
});
const syncSettingSegments = ["setting-theme", "setting-week-start", "setting-language", "setting-reminder-mode"].map((id) => segmentSelect(document.getElementById(id)));
function openSettings() {
  resetReminderChoice();
  document.getElementById("setting-sounds").checked = settings.sounds;
  document.getElementById("setting-auto-share").checked = autoShareEnabled();
  document.getElementById("setting-theme").value = settings.theme;
  document.getElementById("setting-week-start").value = settings.weekStart;
  document.getElementById("setting-language").value = settings.language === "en" ? "en" : "zh";
  renderNotificationSettings();
  syncSettingSegments.forEach((sync) => sync());
  settingsModal.classList.add("open");
  refreshAccountSecurity();
}
document.getElementById("open-settings").addEventListener("click", openSettings);
document.getElementById("mobile-settings").addEventListener("click", openSettings);
document.getElementById("close-settings-modal").addEventListener("click", () => settingsModal.classList.remove("open"));
// 打開完成音效時先播一次，讓人知道聲音長怎樣
document.getElementById("setting-sounds").addEventListener("change", (event) => {
  if (event.target.checked) playCompleteSound(true);
});
// 設定一改就儲存並生效，不用再按「儲存」
function saveSettings() {
  appData.settings = { ...appData.settings, ...settings };
  safeSetItem("habitly-settings", JSON.stringify(settings));
  persistCurrentData();
}
const settingHandlers = {
  "setting-daily-reminder": (input) => saveNotificationSettings({ dailyReminder: "", randomReminder: input.checked ? RANDOM_ON : 0 }, input.checked),
  "setting-reminder-mode": (input) => saveNotificationSettings(input.value === "fixed"
    ? { dailyReminder: reminderChoice.time, randomReminder: 0 }
    : { dailyReminder: "", randomReminder: RANDOM_ON }, true),
  "setting-reminder-time": (input) => {
    reminderChoice.time = input.value;
    return saveNotificationSettings({ dailyReminder: input.value, randomReminder: 0 }, true);
  },
  "setting-notifications": async (input) => {
    await saveNotificationSettings({ notifications: input.checked }, input.checked);
    checkHabitReminders();
  },
  "setting-sounds": (input) => {
    settings.sounds = input.checked;
    saveSettings();
  },
  "setting-auto-share": (input) => {
    setAutoShare(input.checked);
  },
  "setting-theme": (input) => {
    settings.theme = input.value;
    saveSettings();
    applyTheme({ animate: true });
  },
  "setting-week-start": (input) => {
    settings.weekStart = input.value;
    saveSettings();
    applyWeekStart();
    renderHabitViews();
    renderHabitDetails();
    renderCalendar();
  },
  "setting-language": (input) => {
    settings.language = input.value === "en" ? "en" : "zh";
    saveSettings();
    applyLanguage();
    renderHabitViews();
    renderHabitDetails();
    renderCalendar();
  },
  "setting-social-alerts": (input) => saveNotificationSettings({ socialAlerts: input.checked }, input.checked)
};
settingsModal.addEventListener("change", (event) => settingHandlers[event.target.id]?.(event.target));
document.getElementById("reset-account").addEventListener("click", () => {
  if (!window.confirm("確定要清除所有習慣、日程與打卡紀錄（包含照片和影片）嗎？粉絲和追蹤名單不會被刪除。")) return;
  removeAllCheckinMedia();
  appData.habits = [];
  appData.schedule = {};
  appData.user.bestStreak = 0;
  appData.user.currentStreak = 0;
  safeSetItem("habitly-profile", JSON.stringify(appData.user));
  saveAppDataCopy();
  persistCurrentData();
  Object.assign(profile, appData.user);
  renderHabitViews();
  renderCalendar();
  applyProfile();
  settingsModal.classList.remove("open");
  showToast("已清除習慣與打卡紀錄", "success");
});

// ───────────── 設定：帳號與安全（雲端帳號才有） ─────────────
const accountSecurity = { user: null };
const emailModal = document.getElementById("email-modal");
const mfaModal = document.getElementById("mfa-modal");
const mfaEnrollState = { factorId: null, secret: "" };
function verifiedTotpFactors(user) {
  return (user?.factors || []).filter((factor) => factor.factor_type === "totp" && factor.status === "verified");
}
function accountHasRealEmail(user) {
  return Boolean(user?.email) && !isLegacyEmail(user.email);
}
// 已經寄出確認信、還沒點連結的新 Email。Supabase 的連結最久只有一天有效，
// 但過期後 new_email 還會留著，所以要自己看寄出時間，不然會一直以為還在等確認
const EMAIL_CONFIRM_TTL = 24 * 60 * 60 * 1000;
function pendingEmailExpired(user) {
  const sentAt = Date.parse(user?.email_change_sent_at || "");
  return Boolean(user?.new_email) && Date.now() - sentAt > EMAIL_CONFIRM_TTL;
}
// 舊帳號（用使用者 ID 登入、還沒補 Email）忘記密碼時收不到信：總覽上方提醒補上
// 按「稍後再說」這台裝置 7 天內不再出現；已經寄出確認信、等著點連結的也先不提醒，連結過期了再提醒
const EMAIL_NUDGE_KEY = "habitly-email-nudge-later";
const EMAIL_NUDGE_SNOOZE = 7 * 24 * 60 * 60 * 1000;
// 剛按掉補 Email 的卡片：這次打開 App 就不再接著問別的（通知、安裝），重新打開或隔天才出現
let emailNudgeClosedFor = "";
function emailNudgeJustClosed() {
  return emailNudgeClosedFor === `${supabaseUser?.id}|${currentDateKey()}`;
}
function updateEmailNudge() {
  const nudge = document.getElementById("email-nudge");
  const user = accountSecurity.user || supabaseUser;
  const snoozedUntil = Number(localStorage.getItem(EMAIL_NUDGE_KEY) || 0);
  const expired = pendingEmailExpired(user);
  nudge.hidden = !supabaseEnabled || !user || nudgesQuiet() || accountHasRealEmail(user) || (Boolean(user.new_email) && !expired) || Date.now() < snoozedUntil;
  document.getElementById("email-nudge-hint").textContent = expired ? "上次的確認信已經過期，請重新寄一次。" : "忘記密碼時才收得到重設信。";

  updateInstallNudge();
}
document.getElementById("email-nudge-add").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  setBusy(button, true);
  await refreshAccountSecurity();
  setBusy(button, false);
  openEmailModal();
});
document.getElementById("email-nudge-later").addEventListener("click", () => {
  safeSetItem(EMAIL_NUDGE_KEY, String(Date.now() + EMAIL_NUDGE_SNOOZE));
  emailNudgeClosedFor = `${supabaseUser?.id}|${currentDateKey()}`;
  updateEmailNudge();
});

// 改成只有粉絲看得到之前就有帳號的人，在社群頁說明一次；按 × 後這台裝置不再出現
const FOLLOWERS_ONLY_SINCE = Date.parse("2026-12-28T13:30:00+08:00");
const FOLLOWERS_ONLY_KEY = "habitly-followers-only-told";
function updateFollowersOnlyNote() {
  const joined = Date.parse(supabaseUser?.created_at);
  document.getElementById("followers-only-note").hidden = !(joined < FOLLOWERS_ONLY_SINCE) || Boolean(localStorage.getItem(FOLLOWERS_ONLY_KEY));
}
document.getElementById("close-followers-only-note").addEventListener("click", () => {
  safeSetItem(FOLLOWERS_ONLY_KEY, "1");
  // 空間滿了記不住，這次也先收起來
  document.getElementById("followers-only-note").hidden = true;
  document.getElementById("open-friend").focus({ preventScroll: true });
});

// 安裝到主畫面：手機上還沒從主畫面打開時，在總覽提醒（和補 Email 的提醒一次只出現一個）
// 按「稍後再說」這台裝置 14 天內不再出現；設定裡的「安裝到手機」隨時都能打開教學
// Android 的 Chrome 會先給我們安裝事件，這時按鈕直接跳出系統的安裝視窗
const INSTALL_NUDGE_KEY = "habitly-install-nudge-later";
const INSTALL_NUDGE_SNOOZE = 14 * 24 * 60 * 60 * 1000;
const installModal = document.getElementById("install-modal");
let deferredInstallPrompt = null;
// 「立即安裝」和它下面那句「沒有反應的話…」一起出現、一起收起
function showInstallNow(visible) {
  ["install-now", "install-or"].forEach((id) => document.getElementById(id).classList.toggle("hidden", !visible));
}
function isIOSDevice() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
function isAndroidDevice() {
  return /Android/i.test(navigator.userAgent);
}
function runningStandalone() {
  return Boolean(window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone);
}
// LINE、Facebook、Messenger、Instagram、Threads（代號 Barcelona）、微信等 App 的內建瀏覽器：
// 不能用 Google 登入（Google 會擋），也沒辦法加到主畫面，要先換到手機的瀏覽器。回傳 "line"、"app"，一般瀏覽器回傳 ""
function inAppBrowserKind() {
  const agent = navigator.userAgent;
  if (/\bLine\//i.test(agent)) return "line";
  if (/FBAN|FBAV|FB_IAB|Instagram|Barcelona|MicroMessenger|BytedanceWebview|musical_ly|TikTok|TwitterAndroid|Twitter for iPhone|LinkedInApp|Snapchat|Pinterest\/|KAKAOTALK/i.test(agent)) return "app";
  // 其他 App：Android 的內建瀏覽器有「; wv)」；iPhone 的沒有「Safari/」（從主畫面打開的 Habitly 也沒有，要排除）
  if (/Android/.test(agent) && /; wv\)/.test(agent)) return "app";
  if (/iPhone|iPad|iPod/.test(agent) && !/Safari\//.test(agent) && !runningStandalone()) return "app";
  return "";
}
function inAppBrowser() {
  return Boolean(inAppBrowserKind());
}
// 第一次打卡之後才請人把 Habitly 加到主畫面；正在問要不要公開時先不出現，一次只問一件事。
// 在 LINE、IG 這類 App 裡沒辦法加，也不出現
function installNudgeReady() {
  return !shareAsk && !inAppBrowser() && appData.habits.some((habit) => (habit.logs || []).some((log) => log?.status === "completed"));
}
function updateInstallNudge() {
  updateReminderNudge();
  const nudge = document.getElementById("install-nudge");
  const standalone = runningStandalone();
  const snoozedUntil = Number(localStorage.getItem(INSTALL_NUDGE_KEY) || 0);
  const otherNudgeShown = !document.getElementById("email-nudge").hidden || !document.getElementById("reminder-nudge").hidden;
  nudge.hidden = standalone || !(isIOSDevice() || isAndroidDevice()) || otherNudgeShown || nudgesQuiet() || emailNudgeJustClosed() || Date.now() < snoozedUntil || !installNudgeReady();
  document.getElementById("install-nudge-open").textContent = deferredInstallPrompt ? "安裝" : "看怎麼安裝";
  document.getElementById("install-setting-row").classList.toggle("hidden", standalone);
}
// 一次只問一件事：剛回應過通知卡片，安裝卡片隔幾天再出現。原本隔得更久就不縮短
function holdInstallNudge(days) {
  const until = Date.now() + days * 24 * 60 * 60 * 1000;
  safeSetItem(INSTALL_NUDGE_KEY, String(Math.max(Number(localStorage.getItem(INSTALL_NUDGE_KEY)) || 0, until)));
}
// 總覽的卡片按完收起來，鍵盤焦點會跟著不見：移到今日習慣清單。視窗開著、或焦點已經在別的地方，就不動
function focusLost() {
  const focused = document.activeElement;
  return !focused || focused === document.body || !focused.getClientRects().length;
}
function focusHabitList({ from } = {}) {
  // 視窗正在淡出，裡面的按鈕還算看得到：先放開焦點
  if (from?.contains(document.activeElement)) document.activeElement.blur();
  if (!focusLost() || currentViewId !== "overview" || document.querySelector(".modal-backdrop.open")) return;
  document.querySelector("#overview .habit-list").focus({ preventScroll: true });
}
function selectInstallTab(platform) {
  document.querySelectorAll("[data-install-tab]").forEach((tab) => tab.setAttribute("aria-selected", String(tab.dataset.installTab === platform)));
  document.querySelectorAll("[data-install-panel]").forEach((panel) => panel.classList.toggle("hidden", panel.dataset.installPanel !== platform));
}
// reminder：從通知卡片進來，上方改說明加好之後還要做什麼。welcome：剛建立帳號，自己跳出來的
function openInstallGuide({ reminder = false, welcome = false } = {}) {
  setupAsk.installWelcome = welcome;
  const standalone = runningStandalone();
  const mobile = isIOSDevice() || isAndroidDevice();
  const warning = document.getElementById("install-warning");
  const message = standalone ? ""
    : inAppBrowser() ? "你現在是在 LINE、Facebook 這類 App 裡開的網頁，這裡沒辦法加到主畫面。請先從右上角的選單選「用瀏覽器開啟」，再照下面的步驟做。"
    : !mobile ? "你現在是用電腦開的。請用手機打開 habitlyclub.com，再照下面的步驟做。"
    : "";
  warning.textContent = message;
  warning.classList.toggle("hidden", !message);
  document.getElementById("install-intro").classList.toggle("hidden", standalone || reminder || welcome);
  document.getElementById("install-welcome").classList.toggle("hidden", !welcome);
  document.getElementById("install-foot").classList.toggle("hidden", !welcome);
  document.getElementById("install-saved").classList.toggle("hidden", standalone || !reminder);
  document.getElementById("install-ios-last").textContent = reminder ? "從主畫面打開 Habitly，登入後按「開啟通知」"
    : anyNotificationOn() ? "從主畫面打開 Habitly，重新登入後，會問你要不要開通知"
    : "從主畫面打開 Habitly，登入後到「設定」開啟通知";
  document.querySelector(".install-tabs").classList.toggle("hidden", standalone);
  document.getElementById("install-done").classList.toggle("hidden", !standalone);
  showInstallNow(Boolean(deferredInstallPrompt) && isAndroidDevice());
  selectInstallTab(standalone ? "" : isAndroidDevice() ? "android" : "ios");
  installModal.classList.add("open");
  installModal.querySelector(".modal").scrollTop = 0;
  // 自己跳出來的：焦點放在視窗本身，不放在任何按鈕
  if (welcome) installModal.querySelector(".modal").focus({ preventScroll: true });
}
// 剛建立帳號看完教學：安裝的卡片隔 14 天再出現，焦點回到習慣清單，可以直接開始選
function closeInstallGuide() {
  installModal.classList.remove("open");
  if (!setupAsk.installWelcome) return;
  setupAsk.installWelcome = false;
  holdInstallNudge(14);
  updateInstallNudge();
  focusHabitList({ from: installModal });
}
// 系統的安裝視窗一個事件只能跳一次：用掉就清掉，之後 Chrome 會再給新的
async function promptInstall() {
  const promptEvent = deferredInstallPrompt;
  if (!promptEvent) return openInstallGuide();
  deferredInstallPrompt = null;
  updateInstallNudge();
  showInstallNow(false);
  try {
    await promptEvent.prompt();
  } catch {
    openInstallGuide();
  }
}
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  // 教學已經開著才等到安裝按鈕：補上去
  if (installModal.classList.contains("open") && isAndroidDevice() && !runningStandalone()) showInstallNow(true);
  updateInstallNudge();
});
window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  safeSetItem(INSTALL_NUDGE_KEY, String(Date.now() + 365 * 24 * 60 * 60 * 1000));
  updateInstallNudge();
  closeInstallGuide();
  showToast("Habitly 已加到主畫面");
});
document.getElementById("install-nudge-open").addEventListener("click", () => (deferredInstallPrompt ? promptInstall() : openInstallGuide()));
document.getElementById("install-nudge-later").addEventListener("click", () => {
  safeSetItem(INSTALL_NUDGE_KEY, String(Date.now() + INSTALL_NUDGE_SNOOZE));
  updateInstallNudge();
  focusHabitList();
});
document.getElementById("install-now").addEventListener("click", promptInstall);
document.getElementById("open-install-guide").addEventListener("click", () => openInstallGuide());
document.getElementById("close-install-modal").addEventListener("click", closeInstallGuide);
document.getElementById("install-later").addEventListener("click", closeInstallGuide);
document.querySelectorAll("[data-install-tab]").forEach((tab) => tab.addEventListener("click", () => selectInstallTab(tab.dataset.installTab)));
async function refreshAccountSecurity() {
  if (!supabaseEnabled || !supabaseUser) return;
  if (!accountSecurity.user) {
    ["account-email-status", "account-mfa-status"].forEach((id) => { document.getElementById(id).textContent = "載入中…"; });
    document.querySelectorAll("[data-provider-status]").forEach((node) => { node.textContent = "載入中…"; });
  }
  const { data, error } = await supabaseClient.auth.getUser();
  if (error || !data?.user) {
    if (!accountSecurity.user) {
      ["account-email-status", "account-mfa-status"].forEach((id) => { document.getElementById(id).textContent = "無法載入，請稍後再試"; });
      document.querySelectorAll("[data-provider-status]").forEach((node) => { node.textContent = "無法載入"; });
    }
    return;
  }
  accountSecurity.user = data.user;
  renderAccountSecurity();
  renderFeedback();
}
function renderAccountSecurity() {
  const user = accountSecurity.user;
  if (!user) return;
  const hasEmail = accountHasRealEmail(user);
  const emailStatus = document.getElementById("account-email-status");
  emailStatus.textContent = hasEmail ? user.email : "還沒設定，找回密碼需要 Email";
  if (user.new_email) emailStatus.textContent += pendingEmailExpired(user) ? `（確認信已過期：${user.new_email}）` : `（等待確認：${user.new_email}）`;
  emailStatus.classList.toggle("status-warn", !hasEmail);
  document.getElementById("open-email-modal").textContent = hasEmail ? "更改" : "設定";
  const factors = verifiedTotpFactors(user);
  const mfaStatus = document.getElementById("account-mfa-status");
  mfaStatus.textContent = factors.length ? `已開啟 · ${factors.length} 個驗證器` : "未開啟";
  mfaStatus.classList.toggle("status-on", factors.length > 0);
  document.getElementById("open-mfa-modal").textContent = factors.length ? "管理" : "開啟";
  Object.keys(OAUTH_PROVIDERS).forEach((provider) => {
    const identity = (user.identities || []).find((item) => item.provider === provider);
    const status = document.querySelector(`[data-provider-status="${provider}"]`);
    const button = document.querySelector(`[data-link-provider="${provider}"]`);
    const email = identity?.identity_data?.email;
    status.textContent = identity ? `已連結${email ? ` · ${email}` : ""}` : "未連結";
    status.classList.toggle("status-on", Boolean(identity));
    if (!button.classList.contains("is-busy")) button.textContent = identity ? "解除連結" : "連結";
  });
  updateEmailNudge();
}

function openEmailModal() {
  const user = accountSecurity.user;
  if (!user) return showToast("帳號資料還在載入，請稍等一下。");
  const hasEmail = accountHasRealEmail(user);
  document.getElementById("email-modal-title").textContent = hasEmail ? "更改 Email" : "設定 Email";
  document.getElementById("email-modal-help").textContent = hasEmail
    ? "找回密碼的信會寄到新的 Email，之後登入也要改用新的 Email。"
    : "設定之後，忘記密碼時就能用這個 Email 收重設連結。完成後請改用 Email 登入，原本的使用者 ID 就不能再拿來登入了。";
  const pending = document.getElementById("email-pending-note");
  if (!user.new_email) pending.textContent = "";
  else if (pendingEmailExpired(user)) pending.textContent = `寄到 ${user.new_email} 的確認信已經過期。請檢查 Email 有沒有打錯，再寄一次。`;
  else pending.textContent = `確認信已寄到 ${user.new_email}，點信裡的連結後才會生效。`;
  pending.classList.toggle("hidden", !user.new_email);
  document.getElementById("account-email-input").value = user.new_email || "";
  emailModal.classList.add("open");
  if (canAutoFocus()) document.getElementById("account-email-input").focus({ preventScroll: true });
}
document.getElementById("open-email-modal").addEventListener("click", openEmailModal);
document.getElementById("close-email-modal").addEventListener("click", () => emailModal.classList.remove("open"));
document.getElementById("account-email-input").addEventListener("keydown", (event) => {
  if (event.key === "Enter") document.getElementById("save-account-email").click();
});
document.getElementById("save-account-email").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  const input = document.getElementById("account-email-input");
  const email = input.value.trim().toLowerCase();
  const fail = (message) => {
    showToast(message, "error");
    shakeElement(input);
    input.focus();
  };
  if (!EMAIL_PATTERN.test(email)) return fail("請輸入正確的 Email。");
  if (isLegacyEmail(email)) return fail("這個 Email 收不到信，請換一個你自己的 Email。");
  if (email === String(accountSecurity.user?.email || "").toLowerCase()) return fail("這就是你目前的 Email。");
  setBusy(button, true);
  const { data, error } = await updateOwnAccount(supabaseUser?.id, { email }, { emailRedirectTo: appUrl() });
  setBusy(button, false);
  if (error) return fail(authErrorMessage(error, "Email 更新失敗，請稍後再試。"));
  if (data?.user) accountSecurity.user = data.user;
  renderAccountSecurity();
  emailModal.classList.remove("open");
  // 後台關掉「確認 Email」時會直接生效；開著的話要先點信裡的連結
  if (String(data?.user?.email || "").toLowerCase() === email) showToast(`Email 已更新為 ${email}，之後請用它登入。`, "success");
  else showToast(`確認信已寄到 ${email}，點信裡的連結後就會生效。`, "success");
});

function formatFactorDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()} 加入`;
}
function renderMfaOverview() {
  const factors = verifiedTotpFactors(accountSecurity.user);
  document.getElementById("mfa-overview-help").textContent = factors.length
    ? "登入時輸入下面任何一個驗證器的驗證碼都可以。建議再加一個備用驗證器（例如另一支手機或密碼管理工具），手機不見時才不會被鎖在帳號外面。"
    : "開啟後，登入時除了密碼，還要輸入驗證器 App 產生的 6 位數驗證碼。就算密碼外洩，別人也登不進你的帳號。";
  document.getElementById("mfa-factor-list").innerHTML = factors.map((factor) => `
    <div class="factor-item">
      <div><strong>${escapeHtml(factor.friendly_name || "驗證器")}</strong><span>${escapeHtml(formatFactorDate(factor.created_at))}</span></div>
      <button class="text-danger-btn" type="button" data-remove-factor="${escapeHtml(factor.id)}">移除</button>
    </div>`).join("");
  const startButton = document.getElementById("start-mfa-enroll");
  startButton.textContent = factors.length ? "新增備用驗證器" : "開始設定";
  startButton.classList.toggle("hidden", factors.length >= 10);
  document.getElementById("mfa-overview").classList.remove("hidden");
  document.getElementById("mfa-enroll").classList.add("hidden");
}
// Supabase 給的 QR code 是沒編碼的 SVG，裡面的 # 之類的字元要編碼後才能放進 <img>
function totpQrSrc(qrCode) {
  const raw = String(qrCode || "");
  const svg = raw.replace(/^data:image\/svg\+xml;[^,]*,/, "");
  return /^\s*(<\?xml|<svg)/i.test(svg) ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : raw;
}
function showMfaEnroll(factor) {
  mfaEnrollState.factorId = factor.id;
  mfaEnrollState.secret = factor.totp?.secret || "";
  document.getElementById("mfa-qr").src = totpQrSrc(factor.totp?.qr_code);
  document.getElementById("mfa-secret").textContent = mfaEnrollState.secret.replace(/(.{4})/g, "$1 ").trim();
  const openApp = document.getElementById("mfa-open-app");
  openApp.href = factor.totp?.uri || "#";
  // 手機上可以直接用 otpauth 連結打開驗證器，不用掃自己的螢幕
  openApp.classList.toggle("hidden", !factor.totp?.uri || !coarsePointer());
  document.querySelector(".mfa-manual").open = false;
  document.getElementById("mfa-enroll-code").value = "";
  document.getElementById("mfa-overview").classList.add("hidden");
  const enroll = document.getElementById("mfa-enroll");
  enroll.classList.remove("hidden");
  slideIn(enroll, { dy: 8 });
  if (canAutoFocus()) document.getElementById("mfa-enroll-code").focus({ preventScroll: true });
}
// 設定到一半就取消或關掉視窗：把還沒驗證的驗證器刪掉，不留在帳號裡
async function discardPendingEnrollment() {
  const factorId = mfaEnrollState.factorId;
  mfaEnrollState.factorId = null;
  mfaEnrollState.secret = "";
  if (!factorId) return;
  const { error } = await supabaseClient.auth.mfa.unenroll({ factorId });
  if (error) console.warn("無法刪除沒有完成設定的驗證器：", error.message);
}
document.getElementById("open-mfa-modal").addEventListener("click", () => {
  if (!accountSecurity.user) return showToast("帳號資料還在載入，請稍等一下。");
  renderMfaOverview();
  mfaModal.classList.add("open");
});
document.getElementById("close-mfa-modal").addEventListener("click", () => {
  discardPendingEnrollment();
  mfaModal.classList.remove("open");
});
document.getElementById("cancel-mfa-enroll").addEventListener("click", () => {
  discardPendingEnrollment();
  renderMfaOverview();
});
document.getElementById("start-mfa-enroll").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  setBusy(button, true);
  try {
    // 上次沒完成的設定先清掉，免得一直累積
    const { data: list } = await supabaseClient.auth.mfa.listFactors();
    for (const factor of (list?.all || []).filter((item) => item.factor_type === "totp" && item.status !== "verified")) {
      await supabaseClient.auth.mfa.unenroll({ factorId: factor.id });
    }
    const enroll = (friendlyName) => supabaseClient.auth.mfa.enroll({ factorType: "totp", issuer: "Habitly", friendlyName });
    let result = await enroll(`驗證器 ${verifiedTotpFactors(accountSecurity.user).length + 1}`);
    if (result.error?.code === "mfa_factor_name_conflict") result = await enroll(`驗證器 ${Date.now().toString(36).slice(-4).toUpperCase()}`);
    if (result.error) throw result.error;
    showMfaEnroll(result.data);
  } catch (error) {
    showToast(authErrorMessage(error, "沒辦法開始設定兩步驟驗證，請稍後再試。"), "error");
  } finally {
    setBusy(button, false);
  }
});
document.getElementById("copy-mfa-secret").addEventListener("click", () => {
  if (!mfaEnrollState.secret) return;
  if (!navigator.clipboard?.writeText) return showToast("這個瀏覽器不能自動複製，請手動選取金鑰。", "error");
  navigator.clipboard.writeText(mfaEnrollState.secret)
    .then(() => showToast("已複製金鑰", "success"))
    .catch(() => showToast("沒辦法複製，請手動選取金鑰。", "error"));
});
document.getElementById("mfa-enroll-code").addEventListener("keydown", (event) => {
  if (event.key === "Enter") document.getElementById("confirm-mfa-enroll").click();
});
document.getElementById("confirm-mfa-enroll").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  const input = document.getElementById("mfa-enroll-code");
  const code = input.value.replace(/\D/g, "");
  if (code.length !== 6) {
    showToast("請輸入驗證器顯示的 6 位數驗證碼。", "error");
    shakeElement(input);
    input.focus();
    return;
  }
  setBusy(button, true);
  const { error } = await supabaseClient.auth.mfa.challengeAndVerify({ factorId: mfaEnrollState.factorId, code });
  if (error) {
    setBusy(button, false);
    input.value = "";
    showToast(authErrorMessage(error, "驗證失敗，請再試一次。"), "error");
    shakeElement(input);
    input.focus();
    return;
  }
  mfaEnrollState.factorId = null;
  mfaEnrollState.secret = "";
  await refreshAccountSecurity();
  setBusy(button, false);
  renderMfaOverview();
  showToast("已開啟兩步驟驗證，下次登入時要輸入驗證碼。", "success");
});
document.getElementById("mfa-factor-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-remove-factor]");
  if (!button) return;
  const factors = verifiedTotpFactors(accountSecurity.user);
  const factor = factors.find((item) => item.id === button.dataset.removeFactor);
  if (!factor) return;
  const name = factor.friendly_name || "驗證器";
  const last = factors.length === 1;
  const question = last
    ? `確定要移除「${name}」嗎？這是最後一個驗證器，移除後就會關閉兩步驟驗證。`
    : `確定要移除「${name}」嗎？之後就不能再用它的驗證碼登入。`;
  if (!window.confirm(question)) return;
  setBusy(button, true);
  const { error } = await supabaseClient.auth.mfa.unenroll({ factorId: factor.id });
  if (error) {
    setBusy(button, false);
    return showToast(authErrorMessage(error, "移除失敗，請稍後再試。"), "error");
  }
  await refreshAccountSecurity();
  renderMfaOverview();
  showToast(last ? "已關閉兩步驟驗證" : `已移除「${name}」`, "success");
});

// Google、Facebook：連結後可以用它登入同一個帳號；解除前至少要留一種登入方式
document.querySelectorAll("[data-link-provider]").forEach((button) => {
  button.addEventListener("click", async () => {
    const provider = button.dataset.linkProvider;
    const label = OAUTH_PROVIDERS[provider];
    const user = accountSecurity.user;
    if (!user) return showToast("帳號資料還在載入，請稍等一下。");
    const identity = (user.identities || []).find((item) => item.provider === provider);
    if (identity) {
      if ((user.identities || []).length < 2) return showToast(`${label} 是你目前唯一的登入方式，不能解除連結。`, "error");
      if (!window.confirm(`確定要解除 ${label} 連結嗎？之後就不能用 ${label} 登入這個帳號。`)) return;
      setBusy(button, true);
      const { error } = await supabaseClient.auth.unlinkIdentity(identity);
      setBusy(button, false);
      if (error) return showToast(authErrorMessage(error, "解除連結失敗，請稍後再試。"), "error");
      await refreshAccountSecurity();
      showToast(`已解除 ${label} 連結`, "success");
      return;
    }
    if (provider === "google" && inAppBrowser()) return showToast("這裡不能連結 Google。請先用 Safari 或 Chrome 打開 Habitly，再到「設定 → 帳號與安全」連結。", "error");
    setBusy(button, true);
    // 等一下會跳到 Google / Facebook，還沒存的變更先寫完
    try {
      await flushPersist();
    } catch (error) {
      console.error("連結前存檔失敗：", error);
    }
    sessionStorage.setItem("habitly-pending-link", provider);
    const { error } = await supabaseClient.auth.linkIdentity({ provider, options: { redirectTo: appUrl() } });
    if (error) {
      sessionStorage.removeItem("habitly-pending-link");
      setBusy(button, false);
      showToast(authErrorMessage(error, `沒辦法連結 ${label}，請稍後再試。`), "error");
    }
  });
});

const friendModal = document.getElementById("friend-modal");
const friendIdInput = document.getElementById("friend-id-input");
const notificationsModal = document.getElementById("notifications-modal");
const notificationsList = document.getElementById("notifications-list");
const notificationCount = document.getElementById("notification-count");
const friendsList = document.getElementById("friends-list");
// loaded：追蹤名單載入過了；error：還沒載入過就失敗。requests：通知視窗裡的追蹤要求，剛確認的留到關掉視窗
const socialState = { incoming: [], following: [], followerCount: 0, followingCount: 0, loaded: false, error: false, acceptedKey: "", requests: [], confirmed: new Set() };
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  }[character]));
}
// ── 通知：追蹤要求（可確認／刪除）＋ 按讚、留言、一起養成、追蹤 ──
const activityList = document.getElementById("activity-list");
const notificationState = { items: [], unread: 0, seen: new Set(), loaded: false, error: "" };
function browserNotificationsAllowed() {
  return "Notification" in window && Notification.permission === "granted";
}
// ── 開始前提醒：有設定時段的習慣，開始前 10 分鐘提醒 ──
// 瀏覽器支援推播時交給伺服器（supabase/functions/habitly-reminders），網頁關著也收得到，其他通知也走同一個訂閱；
// 不支援（例如 iPhone 沒有加入主畫面）時，App 開著才會在畫面上提醒。規則要和伺服器的 upcomingReminders 一樣
let reminderPushActive = false;
const REMINDER_LEAD_MINUTES = 10;
const REMINDER_KEY = "habitly-reminded";
const DAY_MINUTES = 24 * 60;
// 舊帳號一開始帶入的範例習慣，名稱和時間都沒改、沒打過卡、也沒拿去邀請朋友：還沒用過，不提醒
function isUntouchedSample(habit, start) {
  const sample = initialAppData.habits.find((item) => item.id === habit.id);
  if (!sample || habit.groupId || habit.name?.trim() !== sample.name || start !== habitStartMinutes(sample)) return false;
  return !(habit.logs || []).some((log) => log?.date && (log.status || "completed") === "completed");
}
// 某一天的習慣裡，接下來 10 分鐘內要開始、還沒完成的。minutes 從那天 0 點算起，前一天深夜是負的
function habitsStartingSoon(key, minutes) {
  return habitsDueOn(key).flatMap((habit) => {
    const start = dayStartMinutes(habit, key);
    const minutesLeft = start - minutes;
    if (start < 0 || minutesLeft <= 0 || minutesLeft > REMINDER_LEAD_MINUTES) return [];
    if (isHabitCompletedOn(habit, key) || isUntouchedSample(habit, start)) return [];
    return [{ habit, key, minutesLeft, clock: toClock(start), mark: `${key} ${habit.id}` }];
  });
}
function checkHabitReminders() {
  // 這台裝置已經訂閱推播：提醒由伺服器送，這裡不再重複跳
  if (!settings.notifications || reminderPushActive || !document.body.classList.contains("authenticated")) return;
  const key = currentDateKey();
  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  const upcoming = habitsStartingSoon(key, minutes);
  // 剛過午夜就開始的習慣，前一天深夜就要提醒，要不要做看的是明天
  if (minutes >= DAY_MINUTES - REMINDER_LEAD_MINUTES) upcoming.push(...habitsStartingSoon(shiftKey(key, 1), minutes - DAY_MINUTES));
  // 提醒過的記「習慣那天的日期 習慣 開始時間」：重新整理、或過了午夜都不會再跳一次。過去的日子就不用留了
  const saved = readStoredJson(REMINDER_KEY)?.done;
  const reminded = (Array.isArray(saved) ? saved : []).filter((mark) => typeof mark === "string" && mark.slice(0, 10) >= key);
  // 那天的時間改晚了會再提醒一次；已經提醒過一樣或更晚的時間就不用（舊版的紀錄沒有時間，當成提醒過）。
  // 伺服器的 claimReminders 也是這個規則，兩邊要一起改
  const earlierMarks = ({ mark }) => reminded.filter((saved) => saved === mark || saved.startsWith(`${mark} `));
  const fresh = upcoming.filter((item) => !earlierMarks(item).some((saved) => saved === item.mark || saved.slice(-5) >= item.clock));
  if (!fresh.length) return;
  fresh.forEach((item) => {
    const { habit, key: habitDay, minutesLeft, clock, mark } = item;
    // 再提醒一次的 tag 要和前一則不同，手機才會再響
    const tag = `reminder-${habit.id}-${habitDay}${earlierMarks(item).length ? `-${clock}` : ""}`;
    reminded.push(`${mark} ${clock}`);
    // 和伺服器的 START_COPY 第一句、START_NOW_COPY 同一份文字：剩 2 分鐘以內不寫分鐘數
    const starting = minutesLeft <= 2;
    const text = `「${habit.name}」${starting ? "馬上開始" : `再 ${minutesLeft} 分鐘開始`}（${habitTimeText(habit, habitDay)}）`;
    let notified = false;
    if (document.hidden && browserNotificationsAllowed()) {
      try {
        new Notification(tr(starting ? "準備開始囉 👋" : "快到囉 👋"), { body: tr(text), tag });
        notified = true;
      } catch (error) {
        console.warn("無法顯示瀏覽器通知：", error);
      }
    }
    if (!notified) showToast(`⏰ ${text}`);
  });
  safeSetItem(REMINDER_KEY, JSON.stringify({ done: reminded }));
}
setInterval(checkHabitReminders, 30 * 1000);
function reminderPushSupported() {
  return Boolean(supabaseEnabled && window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window);
}
function pushKeyBytes(text) {
  const base64 = String(text).replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
// 有登入、至少開著一種通知、瀏覽器允許通知時，讓這台裝置訂閱推播並告訴伺服器。
// 同時叫好幾次只會跑一次，大家等同一個結果；成功與否看 reminderPushActive
let pushSetup = null;
let pushStopping = null;
const PUSH_SETUP_TIMEOUT = 20 * 1000;
// 這台裝置的推播登記在誰名下（帳號編號）。沒登出就換人登入時才分得出來
const PUSH_OWNER_KEY = "habitly-push-owner";
function setupReminderPush() {
  if (!pushSetup) {
    pushSetup = registerPushDevice().finally(() => {
      pushSetup = null;
      notificationDeviceChanged();
    });
    notificationDeviceChanged();
  }
  return pushSetup;
}
async function registerPushDevice() {
  if (!supabaseUser || !anyNotificationOn() || !reminderPushSupported() || Notification.permission !== "granted") {
    reminderPushActive = false;
    // 換了一個人登入、而且三種通知都關著，不會重新登記：取消前一個人留下的，才不會收到他的通知
    if (supabaseUser && !anyNotificationOn() && localStorage.getItem(PUSH_OWNER_KEY) !== supabaseUser.id) await stopReminderPush();
    return;
  }
  const userId = supabaseUser.id;
  try {
    await Promise.race([subscribePushDevice(), wait(PUSH_SETUP_TIMEOUT).then(() => { throw new Error("等太久沒有回應"); })]);
    reminderPushActive = !sessionEnding;
  } catch (error) {
    reminderPushActive = false;
    console.warn("無法開啟推播提醒：", error?.message || error);
    // 還登記在別人名下：先取消，寧可暫時收不到，也不要收到別人的通知。自己的就留著，下次再登記
    const owner = localStorage.getItem(PUSH_OWNER_KEY);
    if (owner && owner !== userId) await Promise.race([stopReminderPush(), wait(4000)]);
  }
}
async function subscribePushDevice() {
  const owner = supabaseUser.id;
  // 剛登出時的取消訂閱還沒做完：先等它，才不會把新的訂閱一起取消
  await pushStopping;
  const registration = await navigator.serviceWorker.register("sw.js");
  await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    const { data: publicKey, error } = await supabaseClient.rpc("get_habitly_push_public_key");
    if (error || !publicKey) throw new Error(error?.message || "伺服器還沒有推播金鑰");
    subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pushKeyBytes(publicKey) });
  }
  const { endpoint, keys } = subscription.toJSON();
  const { error } = await supabaseClient.rpc("save_habitly_push_subscription", {
    sub_endpoint: endpoint,
    sub_p256dh: keys?.p256dh,
    sub_auth: keys?.auth,
    sub_time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Taipei"
  });
  if (error) throw new Error(error.message);
  safeSetItem(PUSH_OWNER_KEY, owner);
}
// 登出或登入過期時取消這台裝置的推播，下一個登入的人不會收到前一位的通知
function stopReminderPush() {
  reminderPushActive = false;
  pushStopping = (async () => {
    if (!("serviceWorker" in navigator)) return;
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      // 留在通知列的先關掉，下一個人才不會點開
      (await registration?.getNotifications?.() || []).forEach((notification) => notification.close());
      const subscription = await registration?.pushManager?.getSubscription();
      if (subscription) await subscription.unsubscribe();
      localStorage.removeItem(PUSH_OWNER_KEY);
    } catch (error) {
      console.warn("無法取消推播：", error?.message || error);
    }
  })();
  return pushStopping;
}

// ── 通知設定：每日提醒（固定時間或不定時）、開始前提醒、社群通知。跟著帳號，預設都是開的 ──
// dailyReminder：固定時間 "06:00"～"21:30"，每 30 分鐘一格；randomReminder：不定時，1、2、3 都是開（以前是每天最多幾次）。關閉時是 "" 和 0
const REMINDER_TIMES = Array.from({ length: 32 }, (_, index) => `${pad(6 + Math.floor(index / 2))}:${index % 2 ? "30" : "00"}`);
const DEFAULT_REMINDER_TIME = "20:00";
// 使用者自己打開時存 3；預設開啟的沿用 2，合併時才分得出是使用者選的還是自動帶入的，和還沒更新的裝置也一致
const RANDOM_ON = 3;
const RANDOM_DEFAULT = 2;
// 兩種都有值（多台裝置同時改）時以不定時為準；看不懂的值當作關閉。和伺服器一樣
function reminderMode(source = settings) {
  if ([1, 2, 3].includes(source.randomReminder)) return "random";
  return REMINDER_TIMES.includes(source.dailyReminder) ? "fixed" : "";
}
function notificationSwitches() {
  return [Boolean(reminderMode()), settings.notifications !== false, settings.socialAlerts === true];
}
function anyNotificationOn() {
  return notificationSwitches().some(Boolean);
}
// 從來沒選過的欄位才有預設值；存過的（包括關掉的）都不動。以前關掉「習慣提醒」的人，每日提醒也維持關閉
function notificationDefaults(saved) {
  const defaults = {};
  if (saved.dailyReminder == null && saved.randomReminder == null) {
    Object.assign(defaults, { dailyReminder: "", randomReminder: saved.notifications === false ? 0 : RANDOM_DEFAULT });
  }
  if (saved.socialAlerts == null) defaults.socialAlerts = true;
  return defaults;
}
// 登入後把預設寫進帳號的設定。有替使用者打開任何一種，就記下還沒提示過（notificationsTold: false）
function applyNotificationDefaults() {
  const defaults = notificationDefaults(appData.settings);
  if (!Object.keys(defaults).length) return false;
  Object.assign(appData.settings, defaults);
  if (defaults.randomReminder || defaults.socialAlerts) appData.settings.notificationsTold = false;
  return true;
}
// 以前就允許過通知的裝置不會出現卡片，馬上就收得到：提示一次，也告訴他在哪裡調整
function announceNotificationDefaults() {
  if (!supabaseUser || document.hidden || settings.notificationsTold !== false || !reminderPushSupported() || !browserNotificationsAllowed()) return;
  settings.notificationsTold = true;
  saveSettings();
  if (anyNotificationOn()) showToast("通知已經開啟", "success", { actions: [{ label: "去調整", onClick: openSettings }] });
}

const DEVICE_KIND = isIOSDevice() ? "ios" : isAndroidDevice() ? "android" : "pc";
// 這台裝置收不收得到通知，由上往下第一個符合的就是。三種通知都關著時不會訂閱，只看有沒有允許
function pushDeviceState() {
  if (DEVICE_KIND === "ios" && !runningStandalone()) return "home";
  if (!reminderPushSupported()) return "no";
  if (Notification.permission === "denied") return "blocked";
  if (Notification.permission !== "granted") return "off";
  if (reminderPushActive || !anyNotificationOn()) return "on";
  return pushSetup ? "checking" : "retry";
}
const BELL_ICON = '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>';
const PHONE_ICON = '<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M11 18.5h2"/>';
const PUSH_STATUS = {
  home: { tone: "home", icon: PHONE_ICON, label: "要先加到主畫面", text: "iPhone 和 iPad 要從主畫面打開 Habitly，才收得到通知。", button: "看步驟" },
  no: { tone: "no", icon: '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>', label: "不支援", text: "這個瀏覽器收不到通知，請先更新，或換一個瀏覽器。iPhone 和 iPad 要 iOS 16.4 以上。" },
  blocked: { tone: "blocked", icon: '<circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/>', label: "被封鎖", text: "這台裝置擋住了 Habitly 的通知。照下面的步驟打開：" },
  off: { tone: "off", icon: BELL_ICON, label: "還沒開啟", text: "按「開啟通知」，系統問你時請選「允許」。", button: "開啟通知" },
  retry: { tone: "off", icon: BELL_ICON, label: "還沒開啟", text: "上次沒有開好，請檢查網路後再試一次。", button: "開啟通知" },
  on: { tone: "on", icon: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>', label: "已開啟", text: "這台裝置允許 Habitly 傳通知。" },
  checking: { text: "載入中…" }
};
const PUSH_BLOCKED_STEPS = {
  ios: { steps: ["打開系統的「設定」", "點「通知」，再點「Habitly」", "打開「允許通知」"], notes: ["改好後回到這裡，狀態會更新。沒變的話，關掉 Habitly 再打開。"] },
  android: { steps: ["點 Chrome 右上角的「⋮」，再點「網站控制項」", "點「權限」，再點「通知」", "選「允許」"], notes: ["改好後回到這裡，狀態會更新。沒變的話，關掉 Habitly 再打開。"] },
  pc: { steps: ["點網址列左邊的「查看網站資訊」圖示", "打開「通知」"], notes: ["這是 Chrome 的步驟，其他瀏覽器的名稱會有點不同。", "改好後回到這裡，狀態會更新。沒變的話，重新整理這一頁。"] }
}[DEVICE_KIND];
document.getElementById("push-steps").innerHTML = `<ol class="install-steps">${PUSH_BLOCKED_STEPS.steps.map((step) => `<li><span>${step}</span></li>`).join("")}</ol>${PUSH_BLOCKED_STEPS.notes.map((note) => `<p class="modal-help">${note}</p>`).join("")}`;
document.getElementById("setting-reminder-time").innerHTML = REMINDER_TIMES.map((time) => `<option value="${time}">${time}</option>`).join("");
// 內容沒變就不重寫，螢幕閱讀器才不會一直重複念
function renderPushStatus() {
  const row = document.getElementById("push-status-row");
  const state = pushDeviceState();
  const allOff = state === "on" && !anyNotificationOn();
  const view = allOff ? "all-off" : state;
  if (row.dataset.view === view) return;
  row.dataset.view = view;
  const { tone, icon, label, text, button } = PUSH_STATUS[state];
  document.getElementById("push-status-text").innerHTML = `<strong>這台裝置</strong>${label ? `<span class="push-status is-${tone}"><svg class="icon-svg" viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>${label}</span>` : ""}<span>${allOff ? "三種通知都關著。打開下面任何一種，才會收到。" : text}</span>`;
  const action = document.getElementById("push-status-action");
  action.hidden = !button;
  action.textContent = button || "";
  row.classList.toggle("has-steps", state === "blocked");
  document.getElementById("push-steps").hidden = state !== "blocked";
}
// 同一次打開設定時，在固定時間和不定時之間切來切去，記得剛才選的時間
const reminderChoice = { time: DEFAULT_REMINDER_TIME };
function resetReminderChoice() {
  reminderChoice.time = reminderMode() === "fixed" ? settings.dailyReminder : DEFAULT_REMINDER_TIME;
}
// 開關顯示的是帳號的設定，和這台裝置允不允許通知無關；差哪一步由最上面的「這台裝置」說明
function renderNotificationSettings() {
  const mode = reminderMode();
  if (mode === "fixed") reminderChoice.time = settings.dailyReminder;
  document.getElementById("setting-daily-reminder").checked = Boolean(mode);
  document.getElementById("setting-notifications").checked = settings.notifications !== false;
  document.getElementById("setting-social-alerts").checked = settings.socialAlerts === true;
  const modeSelect = document.getElementById("setting-reminder-mode");
  modeSelect.value = mode === "fixed" ? "fixed" : "random";
  modeSelect.parentElement.querySelectorAll('input[type="radio"]').forEach((input) => { input.checked = input.value === modeSelect.value; });
  document.getElementById("setting-reminder-time").value = reminderChoice.time;
  document.getElementById("reminder-mode-field").hidden = !mode;
  document.getElementById("reminder-time-row").hidden = mode !== "fixed";
  document.getElementById("setting-random-hint").hidden = mode !== "random";
  renderPushStatus();
}
// turningOn：剛打開（或正在調整）某一種通知，這台裝置還沒決定要不要允許時，接著請瀏覽器問
async function saveNotificationSettings(changes, turningOn) {
  Object.assign(settings, changes);
  // 自己動過設定，就不用再提示「通知已經開啟」
  if (settings.notificationsTold === false) settings.notificationsTold = true;
  saveSettings();
  renderNotificationSettings();
  updateInstallNudge();
  if (!turningOn) return;
  if (pushDeviceState() === "off") await turnOnThisDevice();
  else setupReminderPush();
}
function notificationDeviceChanged() {
  renderPushStatus();
  refreshPushAsk();
  updateInstallNudge();
}
// 回到 App、重新連上網路、或使用者剛到瀏覽器改了權限：重新看這台裝置的狀態
function checkPushDevice() {
  if (supabaseUser && !document.hidden) {
    if (!browserNotificationsAllowed()) reminderPushActive = false;
    else if (!reminderPushActive && anyNotificationOn()) setupReminderPush();
    announceNotificationDefaults();
  }
  notificationDeviceChanged();
}
document.addEventListener("visibilitychange", checkPushDevice);
window.addEventListener("online", checkPushDevice);
navigator.permissions?.query?.({ name: "notifications" })
  .then((status) => status.addEventListener?.("change", checkPushDevice))
  .catch(() => {});
// 請瀏覽器問要不要允許（只能在使用者按了之後呼叫），允許後訂閱推播。
// 回傳 "on"、"denied"（按了不允許）、"dismissed"（沒選就關掉）、"failed"（訂閱沒成功）
async function turnOnThisDevice() {
  if (Notification.permission === "default") {
    holdInstallNudge(3);
    try {
      await Notification.requestPermission();
    } catch (error) {
      console.warn("無法詢問通知權限：", error);
    }
  }
  if (Notification.permission !== "granted") {
    notificationDeviceChanged();
    return Notification.permission === "denied" ? "denied" : "dismissed";
  }
  await setupReminderPush();
  if (!reminderPushActive) return "failed";
  if (settings.notificationsTold === false) {
    settings.notificationsTold = true;
    saveSettings();
  }
  return "on";
}
const PUSH_FAILED_TEXT = "還沒開好，請檢查網路後再試一次。";
document.getElementById("push-status-action").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  const state = pushDeviceState();
  if (state === "home") return openInstallGuide();
  holdInstallNudge(3);
  setBusy(button, true);
  const result = await turnOnThisDevice();
  setBusy(button, false);
  // 等待時按鈕不能按，焦點會不見：放回按鈕；已開啟或被封鎖時沒有按鈕，放在那一列的說明
  if (focusLost() && settingsModal.classList.contains("open")) (button.hidden ? document.getElementById("push-status-text") : button).focus({ preventScroll: true });
  if (result === "failed") showToast(PUSH_FAILED_TEXT, "error");
});

// ── 總覽的通知卡片：第一次打卡之後才問要不要開啟通知，按了按鈕才請瀏覽器問 ──
// 「先不要」記在這台裝置，分帳號記：14 天後再問一次，再按一次就不主動問了。
// home：在 iPhone 的瀏覽器按過「開啟通知」，還差加到主畫面這一步
const REMINDER_NUDGE_KEY = "habitly-reminder-nudge";
const REMINDER_NUDGE_SNOOZE = 14 * 24 * 60 * 60 * 1000;
const REMINDER_NUDGE_TIMES = 2;
let reminderNudgeStarted = false;
function reminderNudgeMemo() {
  const memo = readStoredJson(REMINDER_NUDGE_KEY)?.[supabaseUser?.id];
  return isPlainObject(memo) ? memo : {};
}
function saveReminderNudgeMemo(changes) {
  if (!supabaseUser) return;
  const saved = readStoredJson(REMINDER_NUDGE_KEY);
  safeSetItem(REMINDER_NUDGE_KEY, JSON.stringify({ ...(isPlainObject(saved) ? saved : {}), [supabaseUser.id]: { ...reminderNudgeMemo(), ...changes } }));
}
function reminderNudgeView() {
  if (!supabaseUser || nudgesQuiet() || !anyNotificationOn() || !installNudgeReady() || !document.getElementById("email-nudge").hidden || emailNudgeJustClosed()) return "";
  const memo = reminderNudgeMemo();
  if (memo.times >= REMINDER_NUDGE_TIMES || Date.now() < Number(memo.until || 0)) return "";
  const state = pushDeviceState();
  if (state === "home" && memo.home) return "home";
  // 按了之後還在等，或沒有開成功：卡片留著，可以再按一次
  return state === "home" || state === "off" || (reminderNudgeStarted && ["checking", "retry"].includes(state)) ? "ask" : "";
}
function updateReminderNudge() {
  const nudge = document.getElementById("reminder-nudge");
  const view = reminderNudgeView();
  nudge.hidden = !view;
  if (!view) return;
  // 關過某種通知的人，不再列出所有種類
  const custom = notificationSwitches().includes(false);
  const content = `${view}${custom ? "-custom" : ""}`;
  if (nudge.dataset.content === content) return;
  nudge.dataset.content = content;
  const home = view === "home";
  document.getElementById("reminder-nudge-icon").innerHTML = home ? PHONE_ICON : BELL_ICON;
  document.getElementById("reminder-nudge-title").textContent = home ? "還差一步：加到主畫面" : "要開啟通知嗎？";
  document.getElementById("reminder-nudge-text").textContent = home ? "加好後，從主畫面打開 Habitly，再按一次「開啟通知」。"
    : custom ? "會照你在設定裡開著的項目通知，隨時可以改。"
    : "習慣快開始或還沒做完時提醒你，有人留言或邀請你也會通知。到設定隨時可以關。";
  const device = home ? "" : pushDeviceState() === "home" ? "iPhone 和 iPad 要先加到主畫面，下一步會教你。" : DEVICE_KIND === "pc" ? "通知只會送到這台電腦，瀏覽器要開著才收得到。" : "";
  document.getElementById("reminder-nudge-device").textContent = device;
  document.getElementById("reminder-nudge-device").hidden = !device;
  document.getElementById("reminder-nudge-on").textContent = home ? "看步驟" : "開啟通知";
}
// 卡片和視窗共用：請瀏覽器問完之後的說法
function announceDeviceResult(result) {
  if (result === "on") {
    showToast("通知已經開啟", "success");
    return;
  }
  // 沒選就關掉系統的視窗，也當作「先不要」
  if (result === "dismissed") postponeReminderNudge();
  showToast("沒有開啟通知。想開的話，到「設定」看步驟。");
}
function postponeReminderNudge() {
  saveReminderNudgeMemo({ until: Date.now() + REMINDER_NUDGE_SNOOZE, times: (Number(reminderNudgeMemo().times) || 0) + 1 });
}
document.getElementById("reminder-nudge-later").addEventListener("click", () => {
  postponeReminderNudge();
  holdInstallNudge(14);
  reminderNudgeStarted = false;
  updateInstallNudge();
  focusHabitList();
});
document.getElementById("reminder-nudge-on").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  if (pushDeviceState() === "home") {
    saveReminderNudgeMemo({ home: true });
    updateInstallNudge();
    openInstallGuide({ reminder: true });
    return;
  }
  reminderNudgeStarted = true;
  holdInstallNudge(3);
  setBusy(button, true);
  const result = await turnOnThisDevice();
  setBusy(button, false);
  if (result === "failed") {
    showToast(PUSH_FAILED_TEXT, "error");
  } else {
    reminderNudgeStarted = false;
    announceDeviceResult(result);
  }
  updateInstallNudge();
  if (result !== "failed") focusHabitList();
  // 沒開成功，卡片還在：焦點放回按鈕，可以直接再按一次
  else if (focusLost() && !document.querySelector(".modal-backdrop.open")) button.focus({ preventScroll: true });
});

// ── 自己跳出來的兩個視窗：教人加到主畫面、問要不要開通知 ──
// 剛建立帳號的人在手機瀏覽器先看到教學；從主畫面打開、還沒決定要不要通知的人，直接問。
// 每個帳號在每台裝置各跳一次。先讓人看到總覽，有邀請或別的視窗就等它們結束。
// 紀錄和通知卡片放在一起：installOffer 是建立帳號的時間（還沒跳過教學），pushAsked 是問過通知，
// quietOn 是哪一天跳過視窗：那天總覽的卡片都不出現，一次只問一件事
const SETUP_ASK_DELAY = 900;
const SETUP_ASK_GUARD = 500;
const INSTALL_OFFER_TTL = 24 * 60 * 60 * 1000;
const pushAskModal = document.getElementById("push-ask-modal");
const setupAsk = { readyAt: Infinity, timer: null, openedAt: 0, installWelcome: false, pushBusy: false };
function installOfferWanted() {
  const offeredAt = Number(reminderNudgeMemo().installOffer) || 0;
  if (!offeredAt || Date.now() - offeredAt > INSTALL_OFFER_TTL) return false;
  // 這台裝置已經裝過（appinstalled 會把安裝卡片延後一年）：不用再教
  const installed = Number(localStorage.getItem(INSTALL_NUDGE_KEY) || 0) - Date.now() > 100 * 24 * 60 * 60 * 1000;
  return !installed && !runningStandalone() && !inAppBrowser() && (isIOSDevice() || isAndroidDevice());
}
function pushAskWanted() {
  if (!runningStandalone() || !anyNotificationOn() || pushDeviceState() !== "off") return false;
  const memo = reminderNudgeMemo();
  return !memo.pushAsked && !(memo.times >= REMINDER_NUDGE_TIMES) && Date.now() >= Number(memo.until || 0);
}
function setupAskWanted() {
  return Boolean(supabaseUser) && (installOfferWanted() || pushAskWanted());
}
// 等一下要跳視窗，或今天跳過了：總覽的卡片（補 Email、通知、安裝）先不出現
function nudgesQuiet() {
  return Boolean(supabaseUser) && (!document.getElementById("suspended-overview-note").hidden || reminderNudgeMemo().quietOn === currentDateKey() || setupAskWanted());
}
function queueSetupAsk() {
  clearTimeout(setupAsk.timer);
  if (setupAsk.readyAt === Infinity || !setupAskWanted()) return;
  setupAsk.timer = setTimeout(openSetupAsk, Math.max(300, setupAsk.readyAt - performance.now()));
}
// 登入後的邀請、個人頁都處理完了：再過一下才跳，先看到自己的總覽
function startSetupAsk(user) {
  if (!supabaseUser || supabaseUser.id !== user.id) return;
  setupAsk.readyAt = performance.now() + SETUP_ASK_DELAY;
  queueSetupAsk();
}
// 不能跳的時候就先不跳；視窗關掉、回到總覽、切回 App 時會再排一次
function openSetupAsk() {
  if (!setupAskWanted() || sessionEnding || loggingOut || document.hidden || heldInvite) return;
  if (currentViewId !== "overview" || document.querySelector(".modal-backdrop.open")) return;
  const install = installOfferWanted();
  saveReminderNudgeMemo({ quietOn: currentDateKey(), ...(install ? { installOffer: 0 } : { pushAsked: true }) });
  setupAsk.openedAt = performance.now();
  updateEmailNudge();
  // 「歡迎加入」看過了，先收起來，不要蓋在視窗上
  toastRegion.querySelectorAll('.toast[data-group="welcome"]:not(.leaving)').forEach(dismissToast);
  if (install) openInstallGuide({ welcome: true });
  else openPushAsk();
}
// 視窗是自己跳出來的：本來要點後面習慣的那一下，不能算成按了視窗裡的按鈕或關掉。鍵盤和返回鍵送出的 detail 是 0，不受影響
[installModal, pushAskModal].forEach((backdrop) => backdrop.addEventListener("click", (event) => {
  if (!event.detail || performance.now() - setupAsk.openedAt >= SETUP_ASK_GUARD) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}, true));
function openPushAsk() {
  // 關過某種通知的人，不說會提醒哪些
  const lines = notificationSwitches().includes(false)
    ? ["會照你在設定裡開著的項目通知，隨時可以改。"]
    : ["習慣快開始、朋友找你時，跟你說一聲。", "隨時可以在設定關掉。"];
  // 一句一行
  document.getElementById("push-ask-text").replaceChildren(...lines.map((line) => {
    const span = document.createElement("span");
    span.textContent = line;
    return span;
  }));
  document.getElementById("push-ask-error").textContent = "";
  pushAskModal.classList.add("open");
  pushAskModal.querySelector(".modal").focus({ preventScroll: true });
}
function hidePushAsk() {
  pushAskModal.classList.remove("open");
  updateInstallNudge();
  focusHabitList({ from: pushAskModal });
}
// 「先不要」、×、返回、點背景都一樣：記 14 天，之後由總覽的卡片接手。
// 系統正在問、或已經允許只是還沒登記好時關掉，不算拒絕
function closePushAsk() {
  if (!setupAsk.pushBusy && pushDeviceState() === "off") postponeReminderNudge();
  hidePushAsk();
}
document.getElementById("close-push-ask").addEventListener("click", closePushAsk);
document.getElementById("push-ask-later").addEventListener("click", closePushAsk);
document.getElementById("push-ask-on").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  if (setupAsk.pushBusy) return;
  const userId = supabaseUser?.id;
  document.getElementById("push-ask-error").textContent = "";
  setupAsk.pushBusy = true;
  setBusy(button, true);
  const result = await turnOnThisDevice();
  setupAsk.pushBusy = false;
  setBusy(button, false);
  if (sessionEnding || supabaseUser?.id !== userId) return;
  if (result === "failed") {
    if (!pushAskModal.classList.contains("open")) return showToast(PUSH_FAILED_TEXT, "error");
    document.getElementById("push-ask-error").textContent = PUSH_FAILED_TEXT;
    if (focusLost()) button.focus({ preventScroll: true });
    return;
  }
  announceDeviceResult(result);
  hidePushAsk();
});
// 視窗開著時，在別的地方允許或封鎖了通知，或把通知都關掉：不用再問
function refreshPushAsk() {
  if (!pushAskModal.classList.contains("open") || setupAsk.pushBusy) return;
  const state = pushDeviceState();
  if (state === "on" || state === "blocked" || !anyNotificationOn()) hidePushAsk();
}
document.addEventListener("visibilitychange", queueSetupAsk);
// 電腦按「安裝」後，同一頁會直接變成獨立視窗
window.matchMedia?.("(display-mode: standalone)").addEventListener?.("change", () => {
  updateEmailNudge();
  queueSetupAsk();
});
function notificationText(item) {
  const detail = item.detail ? escapeHtml(item.detail) : "";
  if (item.type === "like") return "對你的貼文按讚";
  if (item.type === "comment") return detail ? `留言：「${detail}」` : "在你的貼文留言";
  if (item.type === "join") return detail ? `加入了你的習慣「${detail}」，一起養成` : "加入了你分享的習慣";
  if (item.type === "invite") return detail ? `邀請你一起養成「${detail}」` : "邀請你一起養成習慣";
  // 追蹤通知沿用 friend_accept 種類，用 detail 區分
  if (item.type === "friend_accept" && item.detail === "follow") return "開始追蹤你";
  if (item.type === "friend_accept" && item.detail === "follow_accept") return "接受了你的追蹤要求";
  if (item.type === "friend_accept") return "接受了你的好友邀請";
  return "有新的動態";
}
function updateNotificationBadge() {
  const total = socialState.incoming.length + notificationState.unread;
  const previous = Number(notificationCount.dataset.total) || 0;
  notificationCount.dataset.total = String(total);
  notificationCount.textContent = total > 99 ? "99+" : String(total);
  notificationCount.classList.toggle("hidden", total === 0);
  // 有新通知時紅點跳一下
  if (total > previous) popElement(notificationCount, 1.35);
}
// 內容一樣就不重畫：每分鐘自動更新時，正在操作的按鈕和捲動位置才不會跑掉
const lastHtml = new WeakMap();
function updateHtml(element, html) {
  if (lastHtml.get(element) === html) return;
  element.innerHTML = html;
  lastHtml.set(element, html);
}
function renderActivity() {
  if (notificationState.items.length) {
    updateHtml(activityList, renderEach(notificationState.items, (item) => {
      const name = item.name || item.handle || "使用者";
      const color = avatarColors.includes(item.color) ? item.color : "avatar-indigo";
      const invite = item.type === "invite" ? `<span class="activity-invite${item.joined ? " joined" : ""}">${item.joined ? "已加入" : "查看"}</span>` : "";
      return `<button class="activity-item${item.read ? "" : " unread"}" type="button" data-notification-type="${escapeHtml(item.type)}" data-handle="${escapeHtml(item.handle || "")}" data-post-id="${escapeHtml(item.post_id || "")}" data-group-id="${escapeHtml(item.group_id || "")}"><span class="avatar ${color}">${avatarFace(item, name)}</span><span class="activity-text"><span><strong>${escapeHtml(name)}</strong> ${notificationText(item)}</span><small>${formatRelativeTime(item.created_at)}</small></span>${invite}</button>`;
    }, "通知").join(""));
  } else if (notificationState.error) {
    updateHtml(activityList, `<p class="modal-help">通知暫時無法載入：${escapeHtml(friendlyError(notificationState.error))}</p>`);
  } else {
    updateHtml(activityList, socialState.requests.length ? "" : '<p class="modal-help">目前沒有新通知。有人按讚、留言或加入你的習慣時會出現在這裡。</p>');
  }
}
async function loadNotifications() {
  if (!supabaseEnabled || !supabaseUser) return;
  const { data, error } = await supabaseClient.rpc("get_habitly_notifications", { max_count: 50 });
  if (error) {
    console.warn("無法載入通知：", error.message);
    notificationState.error = error.message;
    renderActivity();
    return;
  }
  const items = rows(data?.items);
  const fresh = items.filter((item) => !item.read && !notificationState.seen.has(item.id));
  items.forEach((item) => notificationState.seen.add(item.id));
  // 第一次載入不跳提醒，之後只有 App 在背景時才跳；這台裝置收得到推播的話由伺服器送，不重複跳
  if (notificationState.loaded && fresh.length && settings.socialAlerts && !reminderPushActive && browserNotificationsAllowed() && document.hidden) {
    fresh.slice(0, 3).forEach((item) => {
      const text = notificationText(item).replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
      try {
        new Notification("Habitly", { body: `${item.name || item.handle || tr("有人")} ${tr(text)}`, tag: item.id });
      } catch (error) {
        // Android 的 Chrome 不能直接這樣跳通知，只能靠推播
        console.warn("無法顯示瀏覽器通知：", error);
      }
    });
  }
  notificationState.items = items;
  notificationState.unread = Number(data?.unread) || 0;
  notificationState.error = "";
  notificationState.loaded = true;
  updateNotificationBadge();
  renderActivity();
}
async function markNotificationsRead() {
  if (!notificationState.unread || !supabaseEnabled || !supabaseUser) return;
  const { error } = await supabaseClient.rpc("mark_habitly_notifications_read");
  if (error) return;
  notificationState.unread = 0;
  updateNotificationBadge();
}
// 每分鐘一起更新通知和追蹤要求：有人想追蹤你、有人核准了你，不用重新整理就看得到
function pollNotifications() {
  if (!supabaseUser) return;
  loadNotifications();
  loadSocialState();
  // 停用中的人：恢復後不用重新整理，按鈕就會回來
  if (accountStatus.suspended || !accountStatus.known) loadAccountStatus();
}
setInterval(pollNotifications, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) pollNotifications(); });
activityList.addEventListener("click", (event) => {
  const item = event.target.closest(".activity-item");
  if (!item) return;
  notificationsModal.classList.remove("open");
  // 邀請打開要不要加入的視窗，追蹤相關的打開對方的個人頁，其他的捲到那篇貼文
  if (item.dataset.notificationType === "invite") openInvite(item.dataset.groupId, item.dataset.handle);
  else if (item.dataset.notificationType === "friend_accept" && item.dataset.handle) openUserProfile(item.dataset.handle);
  else focusPostInFeed(item.dataset.postId, { openCommentsToo: item.dataset.notificationType === "comment" });
});
// 切到社群動態並捲到指定貼文（通知、共同習慣頁都會用到）
async function focusPostInFeed(postId, { openCommentsToo = false, createdAt = "" } = {}) {
  showView("community");
  if (!postId) return;
  await loadFeed();
  // 比較舊的貼文還沒載入：一頁一頁往下載，載過那則的時間（或最多 25 頁）就停
  const targetTime = Date.parse(createdAt);
  const maxPages = Number.isFinite(targetTime) ? 25 : 10;
  for (let page = 0; page < maxPages && !feedState.posts.some((post) => post.id === postId); page += 1) {
    const oldest = feedState.posts[feedState.posts.length - 1];
    if (feedState.done || feedState.error || !oldest) break;
    if (Number.isFinite(targetTime) && Date.parse(oldest.created_at) < targetTime) break;
    const before = feedState.posts.length;
    await loadMoreFeed();
    if (feedState.posts.length === before) break;
  }
  if (!feedState.posts.some((post) => post.id === postId)) {
    showToast("在動態裡找不到這則貼文，可能已經刪除了。");
    return;
  }
  if (openCommentsToo) {
    commentState.open.add(postId);
    await loadComments(postId);
  }
  const element = feedList.querySelector(`[data-post="${CSS.escape(postId)}"]`);
  if (element) {
    element.scrollIntoView({ block: "center", behavior: "smooth" });
    element.classList.add("highlight-post");
    setTimeout(() => element.classList.remove("highlight-post"), 1800);
  }
}
// ───────────── 追蹤：粉絲、追蹤中、找人 ─────────────
const followSummary = document.getElementById("follow-summary");
// 追蹤按鈕：追蹤／追蹤回去／已送出要求／追蹤中
function followButtonHtml(card, { compact = false } = {}) {
  if (!card || card.is_me || !card.handle) return "";
  const handle = escapeHtml(card.handle);
  const className = `follow-btn${compact ? " compact" : ""}`;
  if (card.following === "accepted") return `<button class="${className} following" type="button" data-follow-action="unfollow" data-handle="${handle}">追蹤中</button>`;
  if (card.following === "pending") return `<button class="${className} following" type="button" data-follow-action="cancel" data-handle="${handle}">已送出要求</button>`;
  return `<button class="${className}" type="button" data-follow-action="follow" data-handle="${handle}">${card.follows_me === "accepted" ? "追蹤回去" : "追蹤"}</button>`;
}
function personRowHtml(card, { note = "", extra = "", compact = false } = {}) {
  const name = card.name || card.handle || "使用者";
  return `<div class="person-row"><button class="person-main" type="button" data-user-handle="${escapeHtml(card.handle || "")}"><span class="avatar ${safeAvatarColor(card.color)}">${avatarFace(card, name)}</span><span class="person-text"><strong>${escapeHtml(name)}${card.is_me ? "（你）" : ""}</strong><small>@${escapeHtml(card.handle || "")}</small>${note ? `<small class="person-note">${escapeHtml(note)}</small>` : ""}</span></button>${followButtonHtml(card, { compact })}${extra}</div>`;
}
// 我追蹤了哪些人：loading 還沒載入、unknown 載入失敗、none 沒有、pending 只有等待核准的、following 至少有一個人核准了
function followRelation() {
  if (!socialState.loaded) return socialState.error ? "unknown" : "loading";
  if (socialState.following.some((card) => (card.status || "accepted") === "accepted")) return "following";
  return socialState.following.length ? "pending" : "none";
}
function followStatusOf(handle) {
  const card = socialState.following.find((item) => cleanHandle(item.handle) === cleanHandle(handle));
  return card ? card.status || "accepted" : "none";
}
function requestActionsHtml(request) {
  if (socialState.confirmed.has(request.id)) return `<span class="user-badge">已確認</span>${followButtonHtml({ handle: request.handle, following: followStatusOf(request.handle), follows_me: "accepted" })}`;
  return `<button class="primary-btn accept-request" type="button" data-request-id="${escapeHtml(request.id)}">確認</button><button class="secondary-btn decline-request" type="button" data-request-id="${escapeHtml(request.id)}">刪除</button>`;
}
const communityRequests = document.getElementById("community-requests");
const renderSocialState = () => {
  updateNotificationBadge();
  // 剛確認的留在原位，新的要求加在最上面
  const waiting = new Set(socialState.incoming.map((request) => request.id));
  const shown = new Set(socialState.requests.map((request) => request.id));
  socialState.requests = [
    ...socialState.incoming.filter((request) => !shown.has(request.id)),
    ...socialState.requests.filter((request) => waiting.has(request.id) || socialState.confirmed.has(request.id))
  ];
  const requestCount = supabaseUser ? socialState.incoming.length : 0;
  communityRequests.hidden = !requestCount || accountSuspended();
  document.getElementById("community-requests-text").textContent = requestCount ? `有 ${requestCount} 個人想追蹤你` : "";
  updateHtml(notificationsList, socialState.requests.length
    ? `<h3 class="group-section-title">追蹤要求</h3>${renderEach(socialState.requests, (request) => `<div class="notification-item" data-request="${escapeHtml(request.id)}"><div><strong><button class="user-name-link" type="button" data-user-handle="${escapeHtml(request.handle || "")}">${escapeHtml(request.name || request.handle || "使用者")}</button></strong><span>@${escapeHtml(request.handle || "")} 想要追蹤你</span></div><div class="notification-actions">${requestActionsHtml(request)}</div></div>`, "追蹤要求").join("")}`
    : "");
  renderActivity();
  const myHandle = escapeHtml(appData.user?.handle || "");
  if (followSummary) {
    updateHtml(followSummary, supabaseEnabled && supabaseUser
      ? `<button type="button" data-follow-list="followers" data-handle="${myHandle}"><strong>${socialState.followerCount}</strong><span>粉絲</span></button><button type="button" data-follow-list="following" data-handle="${myHandle}"><strong>${socialState.followingCount}</strong><span>追蹤中</span></button>`
      : "");
  }
  renderCommunityStrip();
  const following = socialState.following;
  updateHtml(friendsList, following.length
    ? renderEach(following.slice(0, 8), (card) => personRowHtml({ ...card, following: card.status || "accepted" }, { compact: true }), "追蹤名單").join("")
      + (following.length > 8 ? `<button class="link-btn" type="button" data-follow-list="following" data-handle="${myHandle}">查看全部 ${following.length} 人</button>` : "")
    : `<p class="modal-help">${accountSuspended() ? "還沒有追蹤任何人。" : "還沒有追蹤任何人。按「＋ 找人追蹤」開始吧！"}</p>`);
};
// 手機版社群頁上方：粉絲／追蹤中數字，加上追蹤中的人的頭像（可以左右滑）
const communityStrip = document.getElementById("community-strip");
function renderCommunityStrip() {
  if (!supabaseEnabled || !supabaseUser) {
    communityStrip.hidden = true;
    return;
  }
  const me = appData.user || {};
  const myHandle = escapeHtml(me.handle || "");
  const people = socialState.following.filter((card) => (card.status || "accepted") === "accepted");
  communityStrip.hidden = false;
  updateHtml(communityStrip, `<div class="strip-counts"><button class="strip-me" type="button" data-user-handle="${myHandle}"><span class="avatar ${safeAvatarColor(me.color)}">${avatarFace(me, me.name || "我")}</span><span>我的個人頁</span></button><button type="button" data-follow-list="followers" data-handle="${myHandle}"><strong>${socialState.followerCount}</strong> 粉絲</button><button type="button" data-follow-list="following" data-handle="${myHandle}"><strong>${socialState.followingCount}</strong> 追蹤中</button></div>${people.length
    ? `<div class="strip-people">${renderEach(people, (card) => `<button class="strip-person" type="button" data-user-handle="${escapeHtml(card.handle || "")}"><span class="avatar ${safeAvatarColor(card.color)}">${avatarFace(card, card.name || card.handle || "?")}</span><span>${escapeHtml(card.name || card.handle || "")}</span></button>`, "追蹤名單").join("")}</div>`
    : ""}`);
}
communityStrip.addEventListener("click", (event) => {
  const person = event.target.closest("[data-user-handle]");
  if (person) openUserProfile(person.dataset.userHandle);
});
let socialRequest = 0;
const loadSocialState = async () => {
  if (!supabaseEnabled || !supabaseUser) return;
  const request = ++socialRequest;
  const { data, error } = await supabaseClient.rpc("get_habitly_social_state");
  // 比較慢才回來的舊結果不要蓋掉新的
  if (request !== socialRequest) return;
  if (error) {
    console.warn("無法載入社群通知：", error.message);
    // 已經載入過就留著舊的，下一分鐘會再試
    if (socialState.loaded) return;
    socialState.error = true;
    updateHtml(notificationsList, `<p class="modal-help">通知暫時無法載入：${escapeHtml(friendlyError(error.message))}</p>`);
    renderFeed();
    return;
  }
  const before = followRelation();
  socialState.incoming = rows(data?.incoming);
  // 資料庫還沒更新成追蹤制時，退回用好友名單
  socialState.following = Array.isArray(data?.following)
    ? rows(data.following)
    : (Array.isArray(data?.friends) ? rows(data.friends).map((friend) => ({ ...friend, status: "accepted" })) : []);
  socialState.followingCount = Number(data?.following_count ?? socialState.following.filter((card) => card.status !== "pending").length) || 0;
  socialState.followerCount = Number(data?.follower_count) || 0;
  // 看得到的人變了（對方核准、取消追蹤、被移除）：動態整串重新載入
  const acceptedKey = socialState.following.filter((card) => (card.status || "accepted") === "accepted").map((card) => card.handle).sort().join("|");
  if (socialState.loaded && acceptedKey !== socialState.acceptedKey) feedState.stale = true;
  Object.assign(socialState, { loaded: true, error: false, acceptedKey });
  renderSocialState();
  // 正在往下看的話先不動，免得貼文突然跳走；下一分鐘再看一次
  if (feedState.stale && (currentViewId !== "community" || window.scrollY < 200)) loadFeed();
  else if (before !== followRelation() || !feedState.posts.length) renderFeed();
};
async function respondFollowRequest(requestId, decision) {
  const { data, error } = await supabaseClient.rpc("respond_habitly_follow_request", { request_id: requestId, decision });
  if (refusedAsSuspended(error)) return false;
  if (error || !data) {
    showToast(`追蹤要求處理失敗：${error ? friendlyError(error.message) : "要求已失效"}`, "error");
    await loadSocialState();
    return false;
  }
  // 先更新畫面，不用等重新載入
  if (decision === "accepted") {
    socialState.confirmed.add(requestId);
    socialState.followerCount += 1;
  }
  socialState.incoming = socialState.incoming.filter((request) => request.id !== requestId);
  renderSocialState();
  showToast(decision === "accepted" ? "已確認，對方現在看得到你的動態了。" : "已刪除這個追蹤要求。", decision === "accepted" ? "success" : undefined);
  await loadSocialState();
  return true;
}

// 找人追蹤：輸入 ID 或暱稱搜尋；沒輸入時顯示推薦（一起養成的夥伴、追蹤你的人）
const peopleResults = document.getElementById("people-results");
const peopleState = { query: "", items: [], mode: "suggest", error: "", seq: 0 };
async function loadPeople() {
  const query = friendIdInput.value.trim().replace(/^@+/, "");
  const seq = ++peopleState.seq;
  if (!supabaseEnabled || !supabaseUser) {
    peopleResults.innerHTML = '<p class="modal-help">登入雲端帳號後，就能找人追蹤。</p>';
    return;
  }
  if (!peopleState.items.length || query !== peopleState.query) peopleResults.innerHTML = skeletonRows(3);
  const { data, error } = query
    ? await supabaseClient.rpc("search_habitly_users", { search_text: query })
    : await supabaseClient.rpc("get_habitly_follow_suggestions");
  if (seq !== peopleState.seq) return;
  Object.assign(peopleState, { query, mode: query ? "search" : "suggest", items: rows(data), error: error ? friendlyError(error.message) : "" });
  renderPeople();
}
function suggestionNote(card) {
  if (card.reason === "group" && card.habit_name) return Number(card.shared) > 1 ? `和你一起養成 ${card.shared} 個習慣` : `也在養成「${card.habit_name}」`;
  return card.follows_me === "accepted" ? "追蹤了你" : "";
}
function renderPeople() {
  if (peopleState.error) {
    peopleResults.innerHTML = `<p class="modal-help">暫時無法搜尋：${escapeHtml(peopleState.error)}</p>`;
    return;
  }
  const items = peopleState.items;
  if (peopleState.mode === "search") {
    peopleResults.innerHTML = items.length
      ? renderEach(items, (card) => personRowHtml(card, { note: card.follows_me === "accepted" ? "追蹤了你" : "" }), "搜尋結果").join("")
      : `<p class="modal-help">找不到「${escapeHtml(peopleState.query)}」，換個 ID 或暱稱試試。</p>`;
    return;
  }
  peopleResults.innerHTML = items.length
    ? `<h3 class="group-section-title">推薦追蹤</h3>${renderEach(items, (card) => personRowHtml(card, { note: suggestionNote(card) }), "推薦").join("")}`
    : '<p class="modal-help">輸入朋友的使用者 ID 或暱稱來找人。和你一起養成共同習慣的夥伴也會出現在這裡。</p><p class="modal-help">還沒有朋友在用？把你的個人頁傳給他。</p><button class="secondary-btn full" type="button" data-social-action="share-profile">分享我的個人頁</button>';
}
let peopleSearchTimer = 0;
friendIdInput.addEventListener("input", () => {
  friendIdInput.value = friendIdInput.value.replace(/^@+/, "");
  clearTimeout(peopleSearchTimer);
  peopleSearchTimer = setTimeout(loadPeople, 300);
});
friendIdInput.addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  clearTimeout(peopleSearchTimer);
  loadPeople();
});
function openPeopleModal() {
  if (stopIfSuspended()) return;
  friendIdInput.value = "";
  peopleState.items = [];
  peopleState.query = "";
  friendModal.classList.add("open");
  loadPeople();
  if (canAutoFocus()) friendIdInput.focus({ preventScroll: true });
}
document.getElementById("open-friend").addEventListener("click", openPeopleModal);
document.getElementById("close-friend-modal").addEventListener("click", () => friendModal.classList.remove("open"));
peopleResults.addEventListener("click", (event) => {
  const row = event.target.closest(".person-main[data-user-handle]");
  if (!row) return;
  friendModal.classList.remove("open");
  openUserProfile(row.dataset.userHandle);
});
async function openNotifications() {
  // 上次確認過的，關掉視窗後就不用再列
  if (!notificationsModal.classList.contains("open")) {
    socialState.confirmed.clear();
    socialState.requests = [];
    if (socialState.loaded) renderSocialState();
  }
  notificationsModal.classList.add("open");
  const firstLoad = !notificationState.loaded;
  if (firstLoad) updateHtml(activityList, skeletonRows(3));
  await Promise.all([loadSocialState(), loadNotifications()]);
  if (firstLoad) slideIn(activityList, { dy: 4, duration: 240 });
  await markNotificationsRead();
}
document.getElementById("open-notifications").addEventListener("click", openNotifications);
communityRequests.addEventListener("click", openNotifications);
document.getElementById("close-notifications").addEventListener("click", () => notificationsModal.classList.remove("open"));
notificationsList.addEventListener("click", async (event) => {
  const who = event.target.closest("[data-user-handle]");
  if (who) {
    notificationsModal.classList.remove("open");
    openUserProfile(who.dataset.userHandle);
    return;
  }
  const button = event.target.closest("[data-request-id]");
  if (!button || !supabaseEnabled || !supabaseUser) return;
  const hadFocus = document.activeElement === button;
  setBusy(button, true);
  await respondFollowRequest(button.dataset.requestId, button.classList.contains("accept-request") ? "accepted" : "declined");
  setBusy(button, false);
  // 按過的按鈕換掉了：鍵盤的位置放到同一列的追蹤按鈕，或下一個要求
  if (!hadFocus || !focusLost() || !notificationsModal.classList.contains("open")) return;
  const row = notificationsList.querySelector(`[data-request="${CSS.escape(button.dataset.requestId)}"]`);
  const next = row?.querySelector(".notification-actions button") || notificationsList.querySelector(".accept-request") || document.getElementById("close-notifications");
  next.focus({ preventScroll: true });
});

// 粉絲／追蹤中名單
const followModal = document.getElementById("follow-modal");
const followBody = document.getElementById("follow-body");
const followState = { handle: "", kind: "followers", items: [], error: "", seq: 0 };
async function openFollowList(handle, kind) {
  const clean = cleanHandle(handle);
  if (!clean || !supabaseEnabled || !supabaseUser) return;
  Object.assign(followState, { handle: clean, kind: kind === "following" ? "following" : "followers", items: [], error: "" });
  const profileData = userModalState.data && cleanHandle(userModalState.data.handle) === clean ? userModalState.data : null;
  const name = profileData?.name || (clean === cleanHandle(appData.user?.handle) ? appData.user.name : "") || `@${clean}`;
  document.getElementById("follow-modal-eyebrow").textContent = name;
  followModal.classList.add("open");
  followModal.querySelector(".modal").scrollTop = 0;
  await loadFollowList();
}
async function loadFollowList() {
  const { handle, kind } = followState;
  const seq = ++followState.seq;
  document.getElementById("follow-modal-title").textContent = kind === "following" ? "追蹤中" : "粉絲";
  followModal.querySelectorAll("[data-follow-tab]").forEach((tab) => {
    const active = tab.dataset.followTab === kind;
    tab.classList.toggle("selected", active);
    tab.setAttribute("aria-selected", String(active));
  });
  followBody.innerHTML = skeletonRows(3);
  const { data, error } = await supabaseClient.rpc("get_habitly_follow_list", { target_handle: handle, kind });
  if (seq !== followState.seq) return;
  followState.items = rows(data);
  followState.error = error ? `名單暫時無法載入：${friendlyError(error.message)}` : data ? "" : "追蹤並經對方核准後，才看得到名單。";
  renderFollowList();
}
function renderFollowList() {
  if (followState.error) {
    followBody.innerHTML = `<p class="modal-help">${escapeHtml(followState.error)}</p>`;
    return;
  }
  const mine = followState.handle === cleanHandle(appData.user?.handle);
  const followersOfMine = mine && followState.kind === "followers";
  const empty = followState.kind === "following"
    ? (mine ? "你還沒有追蹤任何人。" : "還沒有追蹤任何人。")
    : (mine && !accountSuspended() ? "還沒有粉絲。分享你的個人頁，讓朋友追蹤你吧！" : "還沒有粉絲。");
  followBody.innerHTML = followState.items.length
    ? renderEach(followState.items, (card) => personRowHtml(card, {
      extra: followersOfMine ? `<button class="person-remove" type="button" data-follow-action="remove" data-handle="${escapeHtml(card.handle || "")}">移除</button>` : ""
    }), "追蹤名單").join("")
    : `<p class="modal-help">${empty}</p>`;
}
document.getElementById("close-follow-modal").addEventListener("click", () => followModal.classList.remove("open"));
followModal.querySelectorAll("[data-follow-tab]").forEach((tab) => {
  tab.addEventListener("click", () => {
    if (tab.dataset.followTab === followState.kind) return;
    followState.kind = tab.dataset.followTab;
    loadFollowList();
  });
});
followBody.addEventListener("click", (event) => {
  const row = event.target.closest(".person-main[data-user-handle]");
  if (!row) return;
  followModal.classList.remove("open");
  openUserProfile(row.dataset.userHandle);
});

// 任何地方的「粉絲／追蹤中」數字和追蹤按鈕
document.addEventListener("click", async (event) => {
  const listButton = event.target.closest("[data-follow-list]");
  if (listButton) {
    openFollowList(listButton.dataset.handle, listButton.dataset.followList);
    return;
  }
  const button = event.target.closest("[data-follow-action]");
  if (!button || !supabaseEnabled || !supabaseUser) return;
  const handle = cleanHandle(button.dataset.handle);
  const action = button.dataset.followAction;
  if (!handle || (action === "follow" && stopIfSuspended())) return;
  if (action === "unfollow" && !window.confirm(`確定要取消追蹤 @${handle} 嗎？\n之後要重新送出要求、經對方核准，才看得到他的動態。`)) return;
  if (action === "remove" && !window.confirm(`要把 @${handle} 從你的粉絲移除嗎？\n對方不會收到通知。`)) return;
  const area = document.activeElement === button ? button.closest(".modal-backdrop, #community, main") : null;
  setBusy(button, true);
  let result;
  if (action === "follow") result = await supabaseClient.rpc("follow_habitly_user", { target_handle: handle });
  else if (action === "remove") result = await supabaseClient.rpc("remove_habitly_follower", { follower_handle: handle });
  else result = await supabaseClient.rpc("unfollow_habitly_user", { target_handle: handle });
  setBusy(button, false);
  if (refusedAsSuspended(result.error)) return;
  if (result.error) {
    showToast(`${action === "follow" ? "追蹤失敗" : "操作失敗"}：${friendlyError(result.error.message)}`, "error");
    return;
  }
  const status = action === "follow" ? (result.data?.status || "pending") : "none";
  if (action === "follow") showToast(status === "pending" ? "已送出追蹤要求，對方核准後就看得到他的動態。" : `已追蹤 @${handle}`, "success");
  else if (action === "remove") showToast(`已把 @${handle} 從粉絲移除。`);
  applyFollowChange(handle, action, status);
  // 按鈕重畫過：鍵盤的位置放回同一個人的按鈕
  if (area && focusLost()) {
    const buttons = [...area.querySelectorAll("[data-follow-action]")].filter((item) => item.getClientRects().length);
    (buttons.find((item) => cleanHandle(item.dataset.handle) === handle) || [...area.querySelectorAll("[data-social-action], .close-modal")].find((item) => item.getClientRects().length))?.focus({ preventScroll: true });
  }
});
// 找人追蹤、分享我的個人頁、分享進度：動態的空白畫面和找人視窗都會用到
document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-social-action]");
  if (!button) return;
  const action = button.dataset.socialAction;
  if (action === "find") openPeopleModal();
  else if (action === "post") openPostModal();
  else if (action === "share-profile") {
    setBusy(button, true);
    await shareProfileLink();
    setBusy(button, false);
  }
});
function applyFollowChange(handle, action, status) {
  const same = (card) => cleanHandle(card.handle) === handle;
  if (action === "remove") {
    followState.items = followState.items.filter((card) => !same(card));
    peopleState.items.filter(same).forEach((card) => { card.follows_me = "none"; });
  } else {
    const known = [...peopleState.items, ...followState.items];
    known.filter(same).forEach((card) => { card.following = status; });
    // 追蹤名單先改好，不用等重新載入
    const listed = socialState.following.find(same);
    if (status === "none") socialState.following = socialState.following.filter((card) => !same(card));
    else if (listed) listed.status = status;
    else {
      const card = [...known, ...socialState.requests, userModalState.data].find((item) => item && same(item)) || { handle };
      socialState.following = [{ handle: card.handle, name: card.name, color: card.color, avatar: card.avatar, status }, ...socialState.following];
    }
    // 取消追蹤後看不到他的貼文了，馬上拿掉
    if (action === "unfollow") feedState.posts = feedState.posts.filter((post) => !same(post));
    renderSocialState();
    renderFeed();
  }
  if (friendModal.classList.contains("open")) renderPeople();
  if (followModal.classList.contains("open")) renderFollowList();
  if (userModal.classList.contains("open")) loadUserProfile();
  loadSocialState();
}
renderSocialState();
if (supabaseUser) loadSocialState();

// ───────────── 邀請連結：把共同習慣傳給還沒加入的朋友 ─────────────
const inviteModal = document.getElementById("invite-modal");
const inviteBody = document.getElementById("invite-body");
const inviteBanner = document.getElementById("invite-banner");
// linkId：加入時會接上的同名習慣；onConfirm：不是從邀請連結來的（貼文、個人頁、共同習慣），按下確認後要做的事
const inviteState = { mode: "", data: null, from: "", habit: null, link: "", groupId: "", people: null, query: "", error: "", linkId: "", onConfirm: null, opener: null };
function inviteLink(groupId) {
  const from = cleanHandle(appData.user?.handle);
  return `${appUrl()}?join=${groupId}${from ? `&from=${encodeURIComponent(from)}` : ""}&openExternalBrowser=1`;
}
function habitScheduleText(template) {
  const timeText = template.timeType === "range" && template.startTime && template.endTime ? `${template.startTime} - ${template.endTime}` : template.time;
  return [template.frequency, timeText].filter(Boolean).join(" · ");
}
function inviteSummaryHtml(data, { showInviter = true } = {}) {
  const template = data.habit || {};
  const inviter = data.inviter;
  const inviterName = inviter ? inviter.name || inviter.handle || "朋友" : "";
  const from = !showInviter ? "" : inviter
    ? `<div class="invite-from"><span class="avatar ${safeAvatarColor(inviter.color)}">${avatarFace(inviter, inviterName)}</span><span><strong>${escapeHtml(inviterName)}</strong> 邀請你一起養成</span></div>`
    : '<div class="invite-from"><span>朋友邀請你一起養成</span></div>';
  const schedule = habitScheduleText(template);
  return `${from}<div class="group-summary invite-habit"><span class="habit-icon ${safeHabitIcon(template.icon)}">${habitGlyph(template)}</span><div><strong>${escapeHtml(template.name || "共同習慣")}</strong><span>${escapeHtml([schedule, `${Number(data.member_count) || 1} 人一起養成`].filter(Boolean).join(" · "))}</span></div></div>`;
}
// 還沒登入：在登入／註冊畫面上方說明是誰邀請一起做什麼
async function renderInviteBanner(invite) {
  // 先把位置留好，讀到之後標題才不會跳
  const card = document.querySelector(".auth-card");
  const joinNote = `<p><span class="invite-next">註冊或登入後就會接著加入，不用下載。</span> <span class="invite-next-confirm">確認信箱後，回到這裡登入就能加入。</span> <span class="invite-share">${SHARE_CHOICE_TEXT}</span></p>`;
  card.classList.add("has-invite");
  inviteBanner.innerHTML = `<div class="invite-hero"><span class="avatar sk" aria-hidden="true"></span><h1>朋友邀請你一起養</h1></div><div class="sk invite-loading" aria-hidden="true"></div>${joinNote}`;
  inviteBanner.classList.remove("hidden");
  const { data, error } = await supabaseClient.rpc("get_habitly_invite", { target_group: invite.group, inviter_handle: invite.from || null });
  if (error || !data) {
    card.classList.remove("has-invite");
    inviteBanner.classList.add("hidden");
    // 連結失效就不用再提；只是暫時連不上的話先留著，登入後再試
    if (!error) {
      localStorage.removeItem(PENDING_INVITE_KEY);
      keepLinksInUrl();
    }
    return;
  }
  if (document.body.classList.contains("authenticated")) return;
  const inviter = data.inviter;
  const inviterName = inviter?.name || inviter?.handle || "";
  inviteBanner.innerHTML = `<div class="invite-hero">${inviter ? `<span class="avatar ${safeAvatarColor(inviter.color)}">${avatarFace(inviter, inviterName || "朋友")}</span>` : ""}<h1>${inviterName ? escapeHtml(`${inviterName} 邀請你一起養`) : "朋友邀請你一起養"}</h1></div>${inviteSummaryHtml(data, { showInviter: false })}${joinNote}`;
  slideIn(inviteBanner, { dy: 6, duration: 240 });
}
// 還沒登入、從個人頁連結進來：說明登入後會看到誰的頁面（訪客查不到對方的名字）
function renderProfileBanner(handle) {
  inviteBanner.innerHTML = `<div class="invite-from"><span class="avatar avatar-indigo">${escapeHtml(handle.slice(0, 1).toUpperCase())}</span><span>來看看 <strong>@${escapeHtml(handle)} 的個人頁</strong></span></div><p>註冊或登入後，就能追蹤對方、一起養成習慣。</p>`;
  inviteBanner.classList.remove("hidden");
  slideIn(inviteBanner, { dy: 6, duration: 240 });
}
// 登入完成：邀請連結優先，其次是個人頁連結
async function resumePendingLinks(user) {
  document.querySelector(".auth-card").classList.remove("has-invite");
  endAuthIntro();
  inviteBanner.classList.add("hidden");
  // 內建瀏覽器裡把邀請放在網址上（keepLinksInUrl），登入後就不需要了
  if (inAppBrowser()) history.replaceState(history.state, "", `${window.location.pathname}${window.location.hash}`);
  // 從通知來的先比對收件人，再接手邀請
  await admitPendingInvite();
  if (supabaseUser?.id !== user.id) return;
  claimPendingInvite();
  try {
    await adoptAccountLink(user);
  } catch (error) {
    console.warn("無法讀取帳號資料裡的邀請：", error);
  }
  if (!supabaseUser) return;
  const profileTarget = await takePendingProfile();
  const openedInvite = await resumePendingInvite({ admitted: true });
  if (profileTarget && !openedInvite) openUserProfile(profileTarget.handle);
  else if (!openedInvite) await openPushTarget();
}
// 這則通知是不是給現在登入的人的。open：打開；other：給別人的，丟掉；wait：暫時查不到，先留著；gone：查的時候登出或換人了
const RECIPIENT_TIMEOUT = 10 * 1000;
let recipientRetryAt = 0;
async function checkRecipient(to) {
  if (!to) return "open";
  const userId = supabaseUser?.id;
  let result;
  try {
    result = await Promise.race([supabaseClient.rpc("get_habitly_push_code"), wait(RECIPIENT_TIMEOUT).then(() => ({ error: new Error("等太久沒有回應") }))]);
  } catch (error) {
    result = { error };
  }
  if (!userId || supabaseUser?.id !== userId || sessionEnding || loggingOut) return "gone";
  const { data, error } = result;
  if (error?.code === "PGRST202") return "open";
  if (error || !recipientOf(data)) {
    console.warn("無法確認通知是給誰的：", error?.message || "沒有代碼");
    // 重試還是查不到就不用再說一次
    if (!recipientRetryAt) showToast("暫時無法打開這則通知，請稍後再試。", "error", { group: "push-recipient" });
    recipientRetryAt = Date.now();
    return "wait";
  }
  recipientRetryAt = 0;
  if (data === to) return "open";
  showToast("這則通知是給另一個帳號的。", "info", { group: "push-recipient" });
  return "other";
}
// 比對暫存的邀請：是自己的就接手，是別人的就丟掉。回傳 true 才能打開
async function admitPendingInvite() {
  const invite = readPendingInvite();
  if (!invite?.to) return Boolean(invite);
  const verdict = await checkRecipient(invite.to);
  // 查的時候又點了另一則：留給那一則處理
  const now = readPendingInvite();
  if (now?.at !== invite.at || now.to !== invite.to) return false;
  if (verdict === "open") safeSetItem(PENDING_INVITE_KEY, JSON.stringify({ group: invite.group, from: invite.from, at: invite.at, user: supabaseUser.id }));
  else if (verdict === "other") localStorage.removeItem(PENDING_INVITE_KEY);
  return verdict === "open";
}
// 拿出暫存的個人頁：可以打開就回傳，並從暫存刪掉
async function takePendingProfile() {
  const target = readPendingProfile();
  const verdict = target ? await checkRecipient(target.to) : "other";
  if (["open", "other"].includes(verdict) && (!target || readPendingProfile()?.at === target.at)) localStorage.removeItem(PENDING_PROFILE_KEY);
  return verdict === "open" ? target : null;
}
async function openPushTarget() {
  const target = pendingPushTarget;
  if (!target || !supabaseUser) return;
  const verdict = await checkRecipient(target.to);
  if (verdict === "wait" || verdict === "gone") return;
  if (pendingPushTarget === target) pendingPushTarget = null;
  if (verdict !== "open") return;
  if (target.list) document.getElementById("open-notifications").click();
  else focusPostInFeed(target.postId, { openCommentsToo: target.comments });
}
// 剛才查不到收件人的通知：恢復連線或回到 App 時再試一次；隔太久就等下次打開 App
let retryingRecipient = false;
async function retryRecipient() {
  if (!recipientRetryAt || retryingRecipient || document.hidden || !supabaseUser) return;
  if (Date.now() - recipientRetryAt > 10 * 60 * 1000) return;
  retryingRecipient = true;
  try {
    if (await resumePendingInvite()) return;
    const target = readPendingProfile()?.to ? await takePendingProfile() : null;
    if (target) openUserProfile(target.handle);
    else await openPushTarget();
  } finally {
    retryingRecipient = false;
  }
}
window.addEventListener("online", retryRecipient);
document.addEventListener("visibilitychange", retryRecipient);
// App 開著時點了推播：背景程式把連結傳過來
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", (event) => {
    if (event.data?.type !== "habitly-open") return;
    const query = new URL(event.data.url, window.location.href).searchParams;
    const to = recipientOf(event.data.to);
    // 新點的一則，查不到時要再說明一次
    recipientRetryAt = 0;
    // 還沒登入就先留著，登入完成會接著打開
    if (storePendingInvite(query, supabaseUser?.id, to)) {
      if (supabaseUser) resumePendingInvite();
      return;
    }
    const handle = cleanHandle(query.get("u"));
    if (to && storePendingProfile(handle, to)) {
      if (supabaseUser) takePendingProfile().then((target) => { if (target) openUserProfile(target.handle); });
      return;
    }
    if (supabaseUser && /^[a-z0-9._-]{1,30}$/.test(handle)) {
      openUserProfile(handle);
      return;
    }
    capturePushTarget(query, to);
    // 還沒登入就先留著，登入完成會接著打開
    if (supabaseUser) openPushTarget();
  });
}
// 從邀請連結來的就問要不要加入；有打開視窗就回傳 true
async function resumePendingInvite({ admitted = false } = {}) {
  if (!supabaseEnabled || !supabaseUser) return false;
  if (!admitted && !await admitPendingInvite()) return false;
  const invite = readPendingInvite();
  // 還帶著收件代碼的，就是還沒比對過的
  if (!invite || invite.to || !supabaseUser) return false;
  return openInvite(invite.group, invite.from);
}
// 這四個視窗會蓋在邀請上面。看照片、粉絲名單只是在看，直接關掉；
// 正在刪除帳號、正在選要不要公開，就不打斷，等那個視窗關掉再打開邀請
let heldInvite = null;
let heldInviteToast = null;
function inviteMustWait() {
  return Boolean(document.querySelector("#delete-account-modal.open, #share-ask-modal.open"));
}
function holdInvite(groupId, from) {
  if (!supabaseUser) return false;
  heldInvite = { groupId, from, userId: supabaseUser.id };
  heldInviteToast = showToast("關掉這個視窗後，就會打開邀請。", "info", { group: "held-invite" });
  return true;
}
// 有視窗關掉時檢查；等的時候登出或換人登入就不開
function openHeldInvite() {
  if (!heldInvite || inviteMustWait()) return;
  const { groupId, from, userId } = heldInvite;
  heldInvite = null;
  if (heldInviteToast?.isConnected) dismissToast(heldInviteToast);
  heldInviteToast = null;
  if (!sessionEnding && !loggingOut && supabaseUser?.id === userId) openInvite(groupId, from);
}
function closeAboveInvite() {
  ["follow-modal", "photo-modal"].forEach((id) => document.getElementById(id).classList.remove("open"));
}
// 連結和 App 內的邀請通知都從這裡打開
async function openInvite(groupId, from) {
  if (inviteMustWait()) return holdInvite(groupId, from);
  // 停用時不能加入：說明原因，邀請也不用再留著
  await accountStatusReady();
  if (stopIfSuspended()) {
    localStorage.removeItem(PENDING_INVITE_KEY);
    return false;
  }
  const { data, error } = await supabaseClient.rpc("get_habitly_invite", { target_group: groupId, inviter_handle: from || null });
  // 查詢的時候才打開的也一樣要等
  if (inviteMustWait()) return holdInvite(groupId, from);
  if (error) {
    showToast(`邀請暫時無法開啟：${friendlyError(error.message)}`, "error");
    return false;
  }
  if (readPendingInvite()) localStorage.removeItem(PENDING_INVITE_KEY);
  if (!data) {
    showToast("這個邀請已經失效了。", "error");
    return false;
  }
  closeAboveInvite();
  if (data.is_member && appData.habits.some((habit) => habit.groupId === data.id)) {
    showToast("你已經在這個共同習慣裡了。");
    openGroupModal(data.id);
    return true;
  }
  openJoinInvite(data, from);
  return true;
}
// 共同習慣的完成日期誰看得到：夥伴和你核准的粉絲
function sharedHabitAudience({ past = false } = {}) {
  const days = past ? "看得到你哪幾天有完成，包括以前的，" : "看得到你哪幾天有完成，";
  return `夥伴（包括之後加入的人）和你核准的粉絲，${days}看不到你的筆記和照片。`;
}
// 加入這個共同習慣時會接上的習慣：還不是共同習慣，而且以前就在這個共同習慣裡，或是同名
function habitToLink(name, groupId) {
  const free = appData.habits.filter((item) => !item.groupId);
  return free.find((item) => groupId && item.sharedAs?.group === groupId) || free.find((item) => item.name.trim() === String(name || "").trim()) || null;
}
function joinInviteText() {
  const habit = appData.habits.find((item) => item.id === inviteState.linkId);
  return habit ? `會接上你現有的「${habit.name}」。${sharedHabitAudience({ past: true })}` : `加入後會新增到你的習慣。${sharedHabitAudience()}`;
}
function openJoinInvite(data, from, { onConfirm = null } = {}) {
  Object.assign(inviteState, { mode: "join", data, from: from || "", habit: null, link: "", linkId: habitToLink(data.habit?.name, data.id)?.id || "", onConfirm, opener: rememberOpener() });
  document.getElementById("invite-eyebrow").textContent = onConfirm ? "共同習慣" : "收到邀請";
  document.getElementById("invite-title").textContent = "一起養成這個習慣？";
  inviteBody.innerHTML = `${inviteSummaryHtml(data, { showInviter: !onConfirm })}<p class="modal-help" id="invite-join-text">${escapeHtml(joinInviteText())}</p><p class="auth-error" id="invite-join-error" role="alert"></p><div class="invite-actions"><button class="primary-btn" type="button" data-invite-action="join">＋ 一起養成</button><button class="secondary-btn" type="button" data-invite-action="close">先不要</button></div>`;
  inviteModal.classList.add("open");
  focusInviteModal();
}
// 說明和實際會做的事不一樣了（例如習慣在別的裝置改名、刪除）：更新說明並回傳 true
function refreshJoinInvite() {
  const text = document.getElementById("invite-join-text");
  if (!text || inviteState.mode !== "join" || !inviteState.data) return false;
  const linkId = habitToLink(inviteState.data.habit?.name, inviteState.data.id)?.id || "";
  const changed = linkId !== inviteState.linkId;
  inviteState.linkId = linkId;
  text.textContent = joinInviteText();
  return changed;
}
// 最後按下的按鈕：Safari 點按鈕不會移動焦點，所以不能只看 document.activeElement
let lastPressed = null;
document.addEventListener("click", (event) => {
  lastPressed = event.target.closest?.("button, a[href], [tabindex]") || null;
}, true);
// 記下是誰打開邀請視窗。清單重畫後按鈕會換成新的，所以連找得回它的選擇器一起記
function rememberOpener() {
  const element = lastPressed;
  if (!element) return null;
  const data = [...element.attributes].filter((item) => item.name.startsWith("data-")).map((item) => `[${item.name}="${CSS.escape(item.value)}"]`).join("");
  const selector = element.id ? `#${CSS.escape(element.id)}` : data ? `${element.localName}${element.classList.length ? `.${CSS.escape(element.classList[0])}` : ""}${data}` : "";
  return { element, selector, postId: element.closest("[data-post]")?.dataset.post || "", fromNotifications: notificationsModal.contains(element) };
}
// 關掉邀請視窗：焦點回到打開它的按鈕；不在畫面上了，就依序找最接近的地方
function returnInviteFocus(opener, { habit, groupId }) {
  const find = (selector) => (selector ? [...document.querySelectorAll(selector)] : []);
  const top = [...document.querySelectorAll(".modal-backdrop.open")].pop();
  const candidates = [
    ...(opener ? [opener.element, ...find(opener.selector)] : []),
    ...(opener?.postId ? find(`[data-post="${CSS.escape(opener.postId)}"] button`) : []),
    ...(top ? [...top.querySelectorAll(".close-modal")] : []),
    ...(opener?.fromNotifications ? find("#open-notifications") : []),
    ...(habit ? find(`[data-habit-id="${CSS.escape(habit.id)}"] .habit-check`) : []),
    ...(groupId ? find(`.group-side-item[data-group-id="${CSS.escape(groupId)}"]`) : []),
    ...find(".nav-item.active, .mobile-nav-item.active")
  ];
  for (const element of candidates) {
    if (!element.isConnected || element.disabled || !element.getClientRects().length) continue;
    // 其他視窗還開著時，只能放在最上面那個視窗裡
    if (top ? !top.contains(element) : element.closest(".modal-backdrop")) continue;
    element.focus({ preventScroll: true });
    if (document.activeElement === element) return;
  }
}
// 分享自己的習慣。變成共同習慣後，別人就看得到習慣和過去的完成日期，所以還不是的先說清楚，按了確認才建立
function openInviteShare(habit) {
  if (!habit || !supabaseEnabled || !supabaseUser || stopIfSuspended()) return;
  Object.assign(inviteState, { mode: "share", data: null, from: "", habit, link: "", groupId: "", people: null, linkId: "", onConfirm: null, opener: rememberOpener() });
  document.getElementById("invite-eyebrow").textContent = "邀請朋友";
  document.getElementById("invite-title").textContent = "邀請朋友一起養成";
  if (habit.groupId) showInviteShare(habit);
  else showInviteConfirm(habit);
  inviteModal.classList.add("open");
  focusInviteModal();
  ignoreDoubleClick();
}
// 焦點移進視窗：只用鍵盤時，下一個 Tab 就是視窗裡的按鈕
function focusInviteModal() {
  inviteModal.querySelector(".modal").focus({ preventScroll: true });
}
function ownHabitSummaryHtml(habit) {
  return `<div class="group-summary"><span class="habit-icon ${habitColor(habit)}">${habitGlyph(habit)}</span><div><strong>${escapeHtml(habit.name)}</strong><span>${escapeHtml(habitScheduleText(habit) || "共同習慣")}</span></div></div>`;
}
function showInviteConfirm(habit) {
  inviteBody.innerHTML = `${ownHabitSummaryHtml(habit)}<p class="modal-help" id="invite-confirm-text">邀請朋友前，這個習慣要先變成共同習慣。夥伴（包括之後加入的人）和你核准的粉絲，都會看到這個習慣和你的完成日期，包括以前的。</p><p class="modal-help">拿到邀請連結的人不用登入，就看得到習慣內容、參加人數，以及你的暱稱、使用者 ID 和大頭貼。心得和照片不會因此公開。</p><p class="auth-error" id="invite-confirm-error" role="alert"></p><div class="invite-actions"><button class="primary-btn" id="invite-confirm" type="button" data-invite-action="create">變成共同習慣</button><button class="secondary-btn" type="button" data-invite-action="close">先不要</button></div>`;
  // 上次按了確認、還沒建立好就關掉視窗：接著等同一次的結果，不會再建立一個
  if (groupCreations.has(habit.id)) createInviteGroup(habit);
}
async function createInviteGroup(habit) {
  const button = document.getElementById("invite-confirm");
  if (!button || button.disabled) return;
  if (!appData.habits.includes(habit)) {
    closeInviteModal();
    showToast("這個習慣已經在其他裝置刪除了。", "error");
    return;
  }
  button.disabled = true;
  button.textContent = "建立中…";
  document.getElementById("invite-confirm-error").textContent = "";
  const groupId = await ensureHabitGroup(habit);
  // 按了確認就算同意：視窗關掉了也會建立好，畫面照樣更新
  if (groupId) {
    renderHabitViews();
    if (selectedDetailsHabit === habit) document.getElementById("open-habit-group").textContent = "共同習慣";
    refreshGroupsSoon();
  }
  // 等的時候視窗關掉或換成別的內容了（重新打開的話，由那一次接著顯示）
  if (!button.isConnected || inviteState.habit !== habit) return;
  if (groupId) {
    showInviteShare(habit);
    if (inviteModal.classList.contains("open")) focusInviteModal();
    return;
  }
  button.disabled = false;
  button.textContent = "變成共同習慣";
  document.getElementById("invite-confirm-error").textContent = groupFailureText(groupFailures.get(habit.id), "沒有建立成功，請確認網路後再試一次。");
  if (inviteModal.classList.contains("open")) button.focus({ preventScroll: true });
}
function showInviteShare(habit) {
  const { groupId } = habit;
  Object.assign(inviteState, { link: inviteLink(groupId), groupId, people: null, query: "", error: "" });
  const canShare = typeof navigator.share === "function";
  inviteBody.innerHTML = `${ownHabitSummaryHtml(habit)}<h3 class="group-section-title">從粉絲和追蹤中邀請</h3><div id="invite-people">${skeletonRows(2)}</div><h3 class="group-section-title">用連結邀請</h3><p class="modal-help">把連結傳給朋友，對方打開就能和你一起養成；還沒有帳號的人註冊完也會接著加入。</p><div class="invite-link-row"><input id="invite-link" type="text" readonly value="${escapeHtml(inviteState.link)}" aria-label="邀請連結" /><button class="secondary-btn" type="button" data-invite-action="copy">複製</button></div><div class="invite-actions">${canShare ? '<button class="primary-btn" type="button" data-invite-action="share">分享給朋友…</button>' : ""}<button class="secondary-btn" type="button" data-invite-action="post">發到社群動態</button></div>`;
  loadInvitePeople(groupId);
}
// 可以直接邀請的人：粉絲和追蹤中的人，按「邀請」對方就會收到通知
const INVITE_SEARCH_FROM = 8;
async function loadInvitePeople(groupId) {
  const { data, error } = await supabaseClient.rpc("get_habitly_invite_candidates", { target_group: groupId });
  if (inviteState.groupId !== groupId || inviteState.mode !== "share") return;
  inviteState.people = rows(data);
  inviteState.error = error ? friendlyError(error.message) : "";
  const container = document.getElementById("invite-people");
  if (!container) return;
  if (inviteState.error) {
    container.innerHTML = `<p class="modal-help">名單暫時無法載入：${escapeHtml(inviteState.error)}</p>`;
    return;
  }
  if (!inviteState.people.length) {
    container.innerHTML = '<p class="modal-help">還沒有粉絲或追蹤中的人。先追蹤朋友，就能在這裡直接邀請。</p>';
    return;
  }
  const search = inviteState.people.length > INVITE_SEARCH_FROM
    ? '<input id="invite-search" type="search" placeholder="搜尋名字或 ID" aria-label="搜尋要邀請的人" autocomplete="off" />'
    : "";
  container.innerHTML = `${search}<div class="invite-people-list" id="invite-people-list"></div>`;
  document.getElementById("invite-search")?.addEventListener("input", (event) => {
    inviteState.query = event.target.value.trim().toLowerCase();
    renderInvitePeople();
  });
  renderInvitePeople();
}
function inviteStatusText(status) {
  return status === "member" ? "已加入" : status === "invited" ? "已邀請" : "邀請";
}
function renderInvitePeople() {
  const list = document.getElementById("invite-people-list");
  if (!list) return;
  const matched = (inviteState.people || []).filter((person) => `${person.name || ""} ${person.handle}`.toLowerCase().includes(inviteState.query.replace(/^@/, "")));
  list.innerHTML = renderEach(matched, (person) => {
    const name = person.name || person.handle;
    const done = person.status !== "none";
    return `<div class="group-member"><span class="avatar ${safeAvatarColor(person.color)}">${avatarFace(person, name)}</span><div class="group-member-main"><strong>${escapeHtml(name)}</strong><span>@${escapeHtml(person.handle)}</span></div><button class="follow-btn${done ? " following" : ""}" type="button" data-invite-action="person" data-handle="${escapeHtml(person.handle)}"${done ? " disabled" : ` aria-label="${escapeHtml(`邀請 ${name}`)}"`}>${inviteStatusText(person.status)}</button></div>`;
  }, "邀請名單").join("") || '<p class="modal-help">找不到符合的人。</p>';
}
async function invitePerson(button) {
  const person = inviteState.people?.find((item) => item.handle === button.dataset.handle);
  if (!person || person.status !== "none") return;
  setBusy(button, true);
  const { data, error } = await supabaseClient.rpc("invite_habitly_user", { target_group: inviteState.groupId, target_handle: person.handle });
  setBusy(button, false);
  if (refusedAsSuspended(error)) return;
  if (error) {
    showToast(`邀請失敗：${friendlyError(error.message)}`, "error");
    return;
  }
  person.status = data === "member" ? "member" : "invited";
  button.textContent = inviteStatusText(person.status);
  button.classList.add("following");
  button.removeAttribute("aria-label");
  button.disabled = true;
  if (data === "sent") showToast(`已邀請 ${person.name || person.handle}`, "success");
}
// 複製文字：有些瀏覽器（或內嵌頁面）不給用剪貼簿 API，改選取文字用舊方法複製；都不行回傳 false
async function copyText(text, input = null) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (error) {
    // 改用舊方法
  }
  const field = input || document.createElement("textarea");
  if (!input) {
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
  }
  field.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch (error) {
    copied = false;
  }
  if (!input) field.remove();
  return copied;
}
function closeInviteModal({ returnFocus = true } = {}) {
  const { opener, habit, data, groupId } = inviteState;
  const wasOpen = inviteModal.classList.contains("open");
  inviteModal.classList.remove("open");
  Object.assign(inviteState, { habit: null, data: null, groupId: "", people: null, linkId: "", onConfirm: null, opener: null });
  if (wasOpen && returnFocus) returnInviteFocus(opener, { habit, groupId: groupId || data?.id });
}
function notifyInviteJoin(groupId, handle) {
  supabaseClient.rpc("notify_habitly_invite_join", { target_group: groupId, inviter_handle: handle || null }).then(({ error }) => {
    if (error) console.warn("無法通知邀請人：", error.message);
  });
}
document.getElementById("close-invite-modal").addEventListener("click", () => closeInviteModal());
inviteBody.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-invite-action]");
  if (!button) return;
  const action = button.dataset.inviteAction;
  if (action === "close") {
    closeInviteModal();
  } else if (action === "person") {
    invitePerson(button);
  } else if (action === "create") {
    if (inviteState.habit) createInviteGroup(inviteState.habit);
  } else if (action === "copy") {
    const input = document.getElementById("invite-link");
    if (await copyText(inviteState.link, input)) showToast("邀請連結已複製，貼給朋友吧！", "success");
    else {
      input?.select();
      showToast("請長按連結手動複製。");
    }
  } else if (action === "share") {
    const name = inviteState.habit ? publicHabitName(inviteState.habit) : "";
    try {
      await navigator.share({ title: tr(`一起養成「${name}」`), text: tr(`我在 Habitly 養成「${name}」，一起來吧！`), url: inviteState.link });
    } catch (error) {
      if (error?.name !== "AbortError") showToast("分享失敗，請改用複製連結。", "error");
    }
  } else if (action === "post") {
    const habit = inviteState.habit;
    closeInviteModal({ returnFocus: false });
    if (habit) openPostModal(habit.id);
  } else if (action === "join") {
    const { data, from, onConfirm } = inviteState;
    if (!data) return;
    // 按下去的那一刻，會接上的習慣和說明寫的不一樣了：先換成對的說明，看過再按一次
    if (refreshJoinInvite()) return;
    const { linkId } = inviteState;
    let failure = "";
    const onFailed = (message) => { failure = message; };
    document.getElementById("invite-join-error").textContent = "";
    setBusy(button, true);
    const habit = onConfirm
      ? await onConfirm(linkId, onFailed)
      : await joinHabitFromPost({ habit: { ...data.habit, group_id: data.id }, handle: from, name: data.inviter?.name }, { linkId, onFailed });
    setBusy(button, false);
    // 沒有加入成功：視窗留著可以再試；等的時候已經關掉或換成別的邀請，就用提示說
    if (failure) {
      if (inviteState.data !== data) {
        showToast(failure, "error");
        return;
      }
      document.getElementById("invite-join-error").textContent = failure;
      button.focus({ preventScroll: true });
      return;
    }
    const openGroup = !onConfirm && habit?.groupId === data.id;
    // 等的時候已經換成別的邀請了，就不要關到它
    if (inviteState.data === data) closeInviteModal({ returnFocus: !openGroup });
    if (openGroup) {
      notifyInviteJoin(data.id, from);
      openGroupModal(data.id);
      document.getElementById("close-group-modal").focus({ preventScroll: true });
      loadNotifications();
    }
  }
});

// ───────────── 個人頁：自己和別人都用同一個頁面（貼文、粉絲、追蹤中、一起養成中的習慣） ─────────────
const userModal = document.getElementById("user-modal");
const userBody = document.getElementById("user-body");
const userModalTitle = document.getElementById("user-modal-title");
// postsDone：個人頁的貼文已經載到最舊的那則（一開始附 30 則，滑到底再一次接 30 則）
const PROFILE_POSTS_PAGE = 30;
const userModalState = { handle: "", data: null, error: "", postsDone: false };
let userPostsPromise = null;
let userPostsObserver = null;
async function openUserProfile(handle) {
  const clean = cleanHandle(handle);
  if (!clean || !supabaseEnabled || !supabaseUser) return;
  Object.assign(userModalState, { handle: clean, data: null, error: "", postsDone: false });
  userModalTitle.textContent = `@${clean}`;
  userBody.innerHTML = skeletonRows(3);
  userModal.classList.add("open");
  userModal.querySelector(".modal").scrollTop = 0;
  await loadUserProfile();
}
function openMyProfile() {
  if (supabaseEnabled && supabaseUser && appData.user?.handle) openUserProfile(appData.user.handle);
  else openProfileModal();
}
async function loadUserProfile() {
  const handle = userModalState.handle;
  if (!handle) return;
  const { data, error } = await supabaseClient.rpc("get_habitly_user_profile", { target_handle: handle, local_today: dateKey(new Date()) });
  if (userModalState.handle !== handle) return;
  const previous = userModalState.data;
  if (data && Array.isArray(data.posts)) {
    const fresh = rows(data.posts);
    const received = data.posts.length;
    const kept = previous && Array.isArray(previous.posts) && received >= PROFILE_POSTS_PAGE ? previous.posts : [];
    const oldest = fresh[fresh.length - 1];
    const freshIds = new Set(fresh.map((post) => post.id));
    const older = oldest ? kept.filter((post) => !freshIds.has(post.id) && postIsOlder(post, oldest)) : [];
    data.posts = fresh.concat(older);
    userModalState.postsDone = received < PROFILE_POSTS_PAGE || (older.length > 0 && userModalState.postsDone);
  }
  userModalState.data = data || null;
  userModalState.error = error ? `個人頁暫時無法載入：${friendlyError(error.message)}` : data ? "" : "找不到這位使用者。";
  renderUserProfile();
}
function profileLink(handle) {
  return `${appUrl()}?u=${encodeURIComponent(cleanHandle(handle))}&openExternalBrowser=1`;
}
async function shareProfileLink() {
  const link = profileLink(appData.user?.handle);
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ title: tr("我的 Habitly 個人頁"), text: tr("來 Habitly 追蹤我，一起養成好習慣！"), url: link });
      return;
    } catch (error) {
      if (error?.name === "AbortError") return;
    }
  }
  if (await copyText(link)) showToast("個人頁連結已複製，貼給朋友吧！", "success");
  else window.prompt(tr("複製這個連結分享給朋友："), link);
}
function renderUserProfile() {
  const data = userModalState.data;
  if (!data) {
    userBody.innerHTML = `<p class="modal-help">${escapeHtml(userModalState.error || "找不到這位使用者。")}</p>`;
    return;
  }
  const name = data.name || data.handle || "使用者";
  const handle = escapeHtml(data.handle || "");
  const isMe = Boolean(data.is_me) || data.relation === "me";
  // 資料庫還沒更新成追蹤制時，從舊的好友關係推回來
  const card = {
    handle: data.handle,
    is_me: isMe,
    following: data.following || (data.relation === "friend" ? "accepted" : data.relation === "outgoing" ? "pending" : "none"),
    follows_me: data.follows_me || (data.relation === "incoming" ? "pending" : "none")
  };
  userModalTitle.textContent = name;
  const count = (value) => Number(value) || 0;
  const countItem = (kind, value, label) => data.can_view
    ? `<button class="user-count" type="button" data-follow-list="${kind}" data-handle="${handle}"><strong>${count(value)}</strong><span>${label}</span></button>`
    : `<span class="user-count"><strong>${count(value)}</strong><span>${label}</span></span>`;
  // 看不到對方的貼文時不顯示貼文數：寫「0 貼文」會讓人以為他沒發過
  const counts = `<div class="user-counts">${data.can_view ? `<span class="user-count"><strong>${count(data.post_count)}</strong><span>貼文</span></span>` : ""}${countItem("followers", data.follower_count ?? data.friend_count, "粉絲")}${countItem("following", data.following_count, "追蹤中")}</div>`;
  const badges = !isMe && card.follows_me === "accepted" ? '<span class="user-badge">追蹤了你</span>' : "";
  const actions = isMe
    ? '<div class="user-actions"><button class="secondary-btn" type="button" data-user-action="edit">編輯個人檔案</button><button class="secondary-btn" type="button" data-user-action="share-profile">分享我的個人頁</button></div>'
    : data.blocked
      ? '<div class="user-actions"><button class="secondary-btn" type="button" data-user-action="unblock">解除封鎖</button></div>'
      : `<div class="user-actions">${followButtonHtml(card)}<button class="secondary-btn" type="button" data-user-action="report">檢舉或封鎖</button></div>`;
  const request = !isMe && !data.blocked && card.follows_me === "pending" && data.request_id
    ? `<div class="user-request"><span><strong>${escapeHtml(name)}</strong> 想要追蹤你</span><div><button class="primary-btn" type="button" data-user-action="accept" data-request-id="${escapeHtml(data.request_id)}">確認</button><button class="secondary-btn" type="button" data-user-action="decline" data-request-id="${escapeHtml(data.request_id)}">刪除</button></div></div>`
    : "";
  const head = `<div class="user-head"><span class="avatar ${safeAvatarColor(isMe ? profile.color : data.color)}">${avatarFace(isMe ? profile : data, name)}</span><div class="user-head-main"><span>@${handle}</span>${badges ? `<span class="user-badges">${badges}</span>` : ""}</div></div>${counts}${actions}${request}`;
  if (data.blocked) {
    userBody.innerHTML = `${head}<div class="user-locked">🚫 你已封鎖這個人。對方看不到你的貼文和個人頁，你也不會看到對方的內容。</div>`;
    return;
  }
  if (!data.can_view) {
    userBody.innerHTML = `${head}<div class="user-locked">${card.following === "pending" ? "已送出要求。對方核准後，就看得到貼文和習慣。" : "追蹤並經對方核准後，才看得到貼文和習慣。"}</div>`;
    return;
  }
  const groups = renderEach(rows(data.groups), (group) => {
    const template = group.habit || {};
    const stats = memberStats({ days: group.days }, template);
    const unit = template.frequencyType === "daily" ? "天" : "次";
    const progressText = template.frequencyType === "custom"
      ? `累積 ${Number(group.total) || 0} 次`
      : `連續 ${stats.streak > GROUP_HISTORY_DAYS ? `${GROUP_HISTORY_DAYS}+` : stats.streak} ${unit}`;
    const joined = group.joined || appData.habits.some((habit) => habit.groupId === group.id);
    const action = isMe
      ? `<button class="join-habit joined" type="button" data-user-group="${escapeHtml(group.id)}">查看 ›</button>`
      : joined
        ? `<button class="join-habit joined" type="button" data-user-group="${escapeHtml(group.id)}">✓ 已加入</button>`
        : `<button class="join-habit" type="button" data-user-join="${escapeHtml(group.id)}">＋ 一起養成</button>`;
    return `<div class="user-group"><span class="habit-icon ${safeHabitIcon(template.icon)}">${habitGlyph(template)}</span><div class="group-member-main"><strong>${escapeHtml(template.name || "共同習慣")}</strong><span>${progressText} · ${Number(group.member_count) || 1} 人一起養成</span></div>${action}</div>`;
  }, "共同習慣").join("");
  const posts = renderEach(data.posts, profilePostHtml, "貼文").join("");
  const emptyGroups = isMe && !accountSuspended() ? "你還沒有共同習慣。在習慣詳情按「邀請朋友」就能建立。" : "還沒有共同習慣。";
  const emptyPosts = isMe && !accountSuspended() ? "你還沒有發過貼文。完成習慣時勾選「分享給粉絲」，或按「✦ 分享進度」。" : "還沒有分享過動態。";
  // 共同習慣放前面：貼文可以一直往下載，放後面才不會把共同習慣擠到看不到
  userBody.innerHTML = `${head}<h3 class="group-section-title">${isMe ? "我的共同習慣" : "一起養成中"}</h3><div class="group-members">${groups || `<p class="modal-help">${emptyGroups}</p>`}</div><h3 class="group-section-title">${isMe ? "我的貼文" : "動態"}</h3><div class="group-posts" id="user-posts">${posts || `<p class="modal-help">${emptyPosts}</p>`}</div>${userPostsFooterHtml(data)}`;
  observeUserPostsMore();
}
// 貼文的一行摘要：直接用貼文內容。附上習慣不代表已經完成（可能只是邀請別人一起養成），所以不能寫「完成了」
function postSummary(post) {
  return post.body?.trim() || (post.habit?.name ? `正在養成「${post.habit.name}」` : post.image_path ? "分享了一張照片" : "");
}
function profilePostHtml(post) {
  const imageUrl = postImageUrl(post.image_path);
  const summary = postSummary(post);
  return `<button class="group-post" type="button" data-post-id="${escapeHtml(post.id)}" data-created-at="${escapeHtml(post.created_at || "")}"><span class="group-post-main"><span>${escapeHtml(summary)}</span><small class="post-stats"><span>${formatRelativeTime(post.created_at)}</span><span>${uiIcon("heart")} ${Number(post.like_count) || 0}</span><span>${uiIcon("comment")} ${Number(post.comment_count) || 0}</span></small></span>${imageUrl ? `<img src="${escapeHtml(imageUrl)}" alt="" loading="lazy" />` : ""}</button>`;
}
function userPostsFooterHtml(data) {
  const count = data?.posts?.length || 0;
  if (!count) return "";
  if (!userModalState.postsDone) return '<button class="secondary-btn feed-more" id="user-posts-more" type="button">載入更多貼文</button>';
  return count > PROFILE_POSTS_PAGE ? '<p class="feed-end">已經看到最舊的貼文了</p>' : "";
}
// 個人頁捲到接近底部就自動載入更舊的貼文（視窗本身會捲動，所以用視窗當範圍）
function observeUserPostsMore() {
  userPostsObserver?.disconnect();
  const button = document.getElementById("user-posts-more");
  if (!button || !("IntersectionObserver" in window)) return;
  userPostsObserver = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) loadMoreUserPosts();
  }, { root: userModal.querySelector(".modal"), rootMargin: "0px 0px 400px 0px" });
  userPostsObserver.observe(button);
}
function loadMoreUserPosts() {
  if (userPostsPromise) return userPostsPromise;
  const data = userModalState.data;
  const handle = userModalState.handle;
  if (!supabaseEnabled || !supabaseUser || !data || !handle || !data.can_view || data.blocked || userModalState.postsDone || !data.posts?.length) return Promise.resolve();
  const last = data.posts[data.posts.length - 1];
  const button = document.getElementById("user-posts-more");
  if (button) setBusy(button, true);
  userPostsPromise = (async () => {
    const { data: page, error } = await supabaseClient.rpc("get_habitly_user_posts", { target_handle: handle, max_count: PROFILE_POSTS_PAGE, before_at: last.created_at, before_id: last.id });
    if (userModalState.handle !== handle || userModalState.data !== data) return;
    const currentButton = document.getElementById("user-posts-more");
    if (error) {
      if (currentButton) setBusy(currentButton, false);
      showToast(`更多貼文載入失敗：${friendlyError(error.message)}`, "error");
      return;
    }
    const list = rows(page);
    const known = new Set(data.posts.map((post) => post.id));
    const added = list.filter((post) => !known.has(post.id));
    data.posts = data.posts.concat(added);
    if (!Array.isArray(page) || page.length < PROFILE_POSTS_PAGE || !list.length) userModalState.postsDone = true;
    // 只把新的貼文接在後面：已經顯示的照片不用重新載入，捲動位置也不會跳
    const container = document.getElementById("user-posts");
    if (!container || !currentButton) {
      renderUserProfile();
      return;
    }
    container.insertAdjacentHTML("beforeend", renderEach(added, profilePostHtml, "貼文").join(""));
    const footer = document.createElement("template");
    footer.innerHTML = userPostsFooterHtml(data);
    currentButton.replaceWith(footer.content);
    observeUserPostsMore();
  })().finally(() => {
    userPostsPromise = null;
  });
  return userPostsPromise;
}
function closeUserModal() {
  userModal.classList.remove("open");
  userModalState.handle = "";
  userPostsObserver?.disconnect();
}
document.getElementById("close-user-modal").addEventListener("click", closeUserModal);
friendsList.addEventListener("click", (event) => {
  const item = event.target.closest(".person-main[data-user-handle]");
  if (item) openUserProfile(item.dataset.userHandle);
});
userBody.addEventListener("click", async (event) => {
  const data = userModalState.data;
  if (!data) return;
  const postButton = event.target.closest(".group-post[data-post-id]");
  if (postButton) {
    closeUserModal();
    focusPostInFeed(postButton.dataset.postId, { createdAt: postButton.dataset.createdAt });
    return;
  }
  if (event.target.closest("#user-posts-more")) {
    loadMoreUserPosts();
    return;
  }
  const groupButton = event.target.closest("[data-user-group]");
  if (groupButton) {
    closeUserModal();
    openGroupModal(groupButton.dataset.userGroup);
    return;
  }
  const joinButton = event.target.closest("[data-user-join]");
  if (joinButton) {
    const group = (data.groups || []).find((item) => item.id === joinButton.dataset.userJoin);
    if (!group) return;
    setBusy(joinButton, true);
    await joinHabitFromPost({ habit: { ...group.habit, group_id: group.id }, handle: data.handle, name: data.name, group_member_count: group.member_count }, {
      onJoined: (habit) => {
        if (habit.groupId !== group.id) return;
        group.joined = true;
        group.member_count = (Number(group.member_count) || 0) + 1;
        notifyInviteJoin(group.id, data.handle);
        if (userModalState.data === data) renderUserProfile();
      }
    });
    setBusy(joinButton, false);
    if (userModalState.data === data) renderUserProfile();
    return;
  }
  const actionButton = event.target.closest("[data-user-action]");
  if (!actionButton) return;
  const action = actionButton.dataset.userAction;
  if (action === "edit") {
    closeUserModal();
    openProfileModal();
  } else if (action === "share-profile") {
    shareProfileLink();
  } else if (action === "report") {
    openReportModal({ kind: "user", id: data.handle, handle: data.handle });
  } else if (action === "unblock") {
    setBusy(actionButton, true);
    await unblockUser(data.handle);
    setBusy(actionButton, false);
  } else if (action === "accept" || action === "decline") {
    setBusy(actionButton, true);
    await respondFollowRequest(actionButton.dataset.requestId, action === "accept" ? "accepted" : "declined");
    setBusy(actionButton, false);
    await loadUserProfile();
  }
});

// ───────────── 刪除帳號 ─────────────
// 先用 Storage API 刪掉自己的照片和影片（資料庫不能直接刪檔案），再請資料庫刪掉帳號和所有資料
const deleteAccountModal = document.getElementById("delete-account-modal");
const deleteAccountInput = document.getElementById("delete-account-confirm");
const deleteAccountButton = document.getElementById("confirm-delete-account");
const deleteAccountError = document.getElementById("delete-account-error");
const ACCOUNT_DELETED_KEY = "habitly-account-deleted";
function deleteConfirmWord() {
  return cleanHandle(appData.user?.handle) || "delete";
}
function openDeleteAccountModal() {
  if (!supabaseEnabled || !supabaseUser) return;
  document.getElementById("settings-modal").classList.remove("open");
  const word = deleteConfirmWord();
  document.getElementById("delete-account-label").textContent = word === "delete" ? "輸入 delete 確認" : `輸入你的使用者 ID「${word}」確認`;
  deleteAccountInput.value = "";
  deleteAccountError.textContent = "";
  deleteAccountButton.disabled = true;
  deleteAccountModal.classList.add("open");
}
document.getElementById("open-delete-account").addEventListener("click", openDeleteAccountModal);
document.getElementById("close-delete-account").addEventListener("click", () => deleteAccountModal.classList.remove("open"));
deleteAccountInput.addEventListener("input", () => {
  deleteAccountError.textContent = "";
  deleteAccountButton.disabled = cleanHandle(deleteAccountInput.value.replace(/^@+/, "")) !== deleteConfirmWord();
});
async function removeMyStorageFiles() {
  const uid = supabaseUser.id;
  // 打卡的照片和影片：列出自己的資料夾，一批一批刪
  const media = supabaseClient.storage.from(CHECKIN_MEDIA_BUCKET);
  for (let round = 0; round < 50; round += 1) {
    const { data, error } = await media.list(uid, { limit: 100 });
    if (error || !data?.length) break;
    const { error: removeError } = await media.remove(data.map((file) => `${uid}/${file.name}`));
    if (removeError) {
      console.warn("打卡照片刪除失敗：", removeError.message);
      break;
    }
  }
  // 貼文照片：從自己的貼文找出檔案路徑
  const { data: posts } = await supabaseClient.from("habitly_posts").select("image_path").eq("user_id", uid);
  const paths = (posts || []).map((post) => post.image_path).filter((path) => typeof path === "string" && path.startsWith(`${uid}/`));
  if (AVATAR_PATH_PATTERN.test(profile.avatar || "") && profile.avatar.startsWith(`${uid}/`)) paths.push(profile.avatar);
  for (let index = 0; index < paths.length; index += 100) {
    const { error } = await supabaseClient.storage.from(POST_IMAGE_BUCKET).remove(paths.slice(index, index + 100));
    if (error) console.warn("貼文照片刪除失敗：", error.message);
  }
}
deleteAccountButton.addEventListener("click", async () => {
  const typed = cleanHandle(deleteAccountInput.value.replace(/^@+/, ""));
  if (typed !== deleteConfirmWord() || !supabaseUser) return;
  setBusy(deleteAccountButton, true);
  deleteAccountError.textContent = "";
  try {
    await removeMyStorageFiles();
  } catch (error) {
    console.warn("刪除照片時發生錯誤：", error);
  }
  try {
    await stopReminderPush();
  } catch (error) {
    // 推播訂閱在資料庫那邊也會一起刪掉
  }
  // 帳號刪掉後登入就失效了，這是預期中的，不是登入過期
  expectedSignOuts += 1;
  const { error } = await supabaseClient.rpc("delete_habitly_account", { confirm_text: typed });
  if (error) {
    expectedSignOuts -= 1;
    setBusy(deleteAccountButton, false);
    deleteAccountError.textContent = friendlyError(error.message);
    return;
  }
  stopPersisting();
  sessionEnding = true;
  if (supabaseUser) {
    discardUnsynced(supabaseUser.id);
    removeFeedbackDraft(supabaseUser.id);
  }
  ["habitly-session", "habitly-app-data", "habitly-profile", "habitly-schedule", "habitly-schedule-times", REMINDER_KEY, EMAIL_NUDGE_KEY, INSTALL_NUDGE_KEY, REMINDER_NUDGE_KEY, PENDING_INVITE_KEY, PENDING_PROFILE_KEY, PENDING_SHARE_KEY, "habitly-local-import"].forEach((key) => localStorage.removeItem(key));
  sessionStorage.setItem(ACCOUNT_DELETED_KEY, "1");
  // 帳號已經不在了，伺服器說登出失敗也沒關係
  await signOutHere();
  window.location.reload();
});
if (sessionStorage.getItem(ACCOUNT_DELETED_KEY)) {
  sessionStorage.removeItem(ACCOUNT_DELETED_KEY);
  showToast("帳號和所有資料都已刪除，謝謝你使用 Habitly。", "success");
}

// 發文視窗：文字＋可選擇附上自己的一個習慣
const postModal = document.getElementById("post-modal");
const postBody = document.getElementById("post-body");
const postHabitSelect = document.getElementById("post-habit");
const postHabitChips = document.getElementById("post-habit-chips");
const postCount = document.getElementById("post-count");
const submitPost = document.getElementById("submit-post");
const POST_IMAGE_BUCKET = "habitly-post-images";
const postPhotoInput = document.getElementById("post-photo-input");
const postPhotoPreview = document.getElementById("post-photo-preview");
const postPhotoImg = document.getElementById("post-photo-img");
const postPhotoHint = document.getElementById("post-photo-hint");
let postPhoto = null;
function updatePostComposer() {
  const length = postBody.value.trim().length;
  postCount.textContent = `${postBody.value.length} / 500`;
  submitPost.disabled = length === 0 && !postHabitSelect.value && !postPhoto;
  postHabitChips.querySelectorAll("button").forEach((chip) => chip.setAttribute("aria-pressed", String(chip.dataset.habitId === postHabitSelect.value)));
}
function clearPostPhoto() {
  if (postPhoto) URL.revokeObjectURL(postPhoto.previewUrl);
  postPhoto = null;
  postPhotoInput.value = "";
  postPhotoImg.removeAttribute("src");
  postPhotoPreview.classList.add("hidden");
  postPhotoHint.textContent = "";
  updatePostComposer();
}
// 手機照片常常好幾 MB：先縮到最長邊 1600px、轉成 JPEG 再上傳
async function compressImage(file, maxSize = 1600, quality = 0.85) {
  const sourceUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("無法讀取這張照片，請換一張 JPG 或 PNG。"));
      element.src = sourceUrl;
    });
    const scale = Math.min(1, maxSize / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob) throw new Error("照片處理失敗，請再試一次。");
    return blob;
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}
document.getElementById("pick-post-photo").addEventListener("click", () => postPhotoInput.click());
document.getElementById("remove-post-photo").addEventListener("click", clearPostPhoto);
postPhotoInput.addEventListener("change", async () => {
  const file = postPhotoInput.files?.[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showToast("請選擇照片檔案。", "error");
    postPhotoInput.value = "";
    return;
  }
  if (file.size > 20 * 1024 * 1024) {
    showToast("照片太大了（超過 20 MB），請換一張。", "error");
    postPhotoInput.value = "";
    return;
  }
  postPhotoHint.textContent = "處理照片中…";
  try {
    const blob = await compressImage(file);
    if (postPhoto) URL.revokeObjectURL(postPhoto.previewUrl);
    postPhoto = { blob, previewUrl: URL.createObjectURL(blob) };
    postPhotoImg.src = postPhoto.previewUrl;
    postPhotoPreview.classList.remove("hidden");
    animateOnce(postPhotoPreview, [{ opacity: 0, transform: "scale(.97)" }, { opacity: 1, transform: "none" }], { duration: 280 });
    postPhotoHint.textContent = "";
  } catch (error) {
    clearPostPhoto();
    showToast(error.message, "error");
  }
  updatePostComposer();
});
async function uploadPostPhoto(blob) {
  const id = window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const path = `${supabaseUser.id}/${id}.jpg`;
  const { error } = await supabaseClient.storage.from(POST_IMAGE_BUCKET).upload(path, blob, { contentType: "image/jpeg", upsert: false });
  return { path, error };
}
function postImageUrl(path) {
  if (!path || !supabaseClient) return "";
  return supabaseClient.storage.from(POST_IMAGE_BUCKET).getPublicUrl(path).data?.publicUrl || "";
}
function openPostModal(habitId = "") {
  if (stopIfSuspended()) return;
  if (!supabaseEnabled || !supabaseUser) {
    showToast("請先登入雲端帳號後再分享。");
    return;
  }
  const postAvatar = document.getElementById("post-avatar");
  document.getElementById("post-author").textContent = profile.name || "我";
  postAvatar.innerHTML = avatarFace(profile, profile.name || "我");
  postAvatar.className = `avatar small ${avatarColors.includes(profile.color) ? profile.color : "avatar-indigo"}`;
  // 上次寫到一半關掉的內容還在，接著寫就好（發佈後才清掉）
  const keptHabit = habitId || postHabitSelect.value;
  // 今天完成的排前面，最可能就是要分享的那個
  const today = currentDateKey();
  const habits = [...appData.habits].sort((a, b) => Number(isHabitCompletedOn(b, today)) - Number(isHabitCompletedOn(a, today)));
  postHabitSelect.innerHTML = '<option value=""></option>' + habits.map((habit) => `<option value="${escapeHtml(habit.id)}"></option>`).join("");
  postHabitChips.innerHTML = habits.map((habit) => `<button type="button" data-habit-id="${escapeHtml(habit.id)}" aria-pressed="false"><span aria-hidden="true">${habitGlyph(habit)}</span><span>${escapeHtml(habit.name)}</span></button>`).join("");
  postHabitChips.scrollLeft = 0;
  document.getElementById("post-habit-field").hidden = !habits.length;
  postHabitSelect.value = appData.habits.some((habit) => habit.id === keptHabit) ? keptHabit : "";
  updatePostComposer();
  postModal.classList.add("open");
  setTimeout(() => postBody.focus(), 50);
}
postBody.addEventListener("input", updatePostComposer);
// 點一下附上，再點一下取消
postHabitChips.addEventListener("click", (event) => {
  const id = event.target.closest("[data-habit-id]")?.dataset.habitId;
  if (!id) return;
  postHabitSelect.value = postHabitSelect.value === id ? "" : id;
  updatePostComposer();
});
document.getElementById("share-post").addEventListener("click", () => openPostModal());
document.getElementById("close-post-modal").addEventListener("click", () => postModal.classList.remove("open"));
submitPost.addEventListener("click", async () => {
  const habit = appData.habits.find((item) => item.id === postHabitSelect.value);
  const body = postBody.value.trim() || (habit ? tr(`我正在養成「${publicHabitName(habit)}」，一起來吧！`) : "");
  if (!body && !postPhoto) return;
  submitPost.disabled = true;
  submitPost.textContent = "發佈中…";
  let imagePath = null;
  if (postPhoto) {
    submitPost.textContent = "上傳照片中…";
    const upload = await uploadPostPhoto(postPhoto.blob);
    if (upload.error) {
      submitPost.textContent = "發佈";
      updatePostComposer();
      showToast(`照片上傳失敗：${friendlyError(upload.error.message)}`, "error");
      return;
    }
    imagePath = upload.path;
  }
  const error = await insertPost(body.slice(0, 500), habit, imagePath);
  submitPost.textContent = "發佈";
  if (error) {
    if (imagePath) supabaseClient.storage.from(POST_IMAGE_BUCKET).remove([imagePath]);
    updatePostComposer();
    // 寫好的內容留著，恢復後還能發
    if (refusedAsSuspended(error)) {
      postModal.classList.remove("open");
      return;
    }
    showToast(`分享失敗：${friendlyError(error.message)}`, "error");
    return;
  }
  postBody.value = "";
  postHabitSelect.value = "";
  clearPostPhoto();
  postModal.classList.remove("open");
  showToast("已發佈到社群動態", "success");
  await loadFeed();
  highlightNewestOwnPost();
});

const feedList = document.getElementById("feed-list");
// lastHtml：上次整串畫出來的內容；內容一樣就不重畫，照片才不會一直重新載入而閃爍
// 先載 20 則，滑到底（或按「載入更多」）再接著載比最後一則更舊的 20 則，可以一直載到最舊的貼文
// done：已經載到最舊的那則；重新整理時已載入的貼文一起更新（最多 60 則），更舊的沿用
const FEED_PAGE = 20;
const FEED_REFRESH_MAX = 60;
// stale：看得到的人變了，下次載入時整串換新，不沿用舊的貼文
const feedState = { stale: false, posts: [], loading: false, loadingMore: false, done: false, error: "", lastHtml: null, lastKind: "" };
const feedMoreButton = document.getElementById("feed-more");
const feedEnd = document.getElementById("feed-end");
let feedRequest = 0;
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
function feedEmptyState(title, detail, extra = "") {
  return `<div class="empty-state"><strong>${escapeHtml(title)}</strong><span>${escapeHtml(detail)}</span>${extra}</div>`;
}
// 還沒有任何貼文：依照追蹤了誰，說明接下來可以做什麼
function feedStartHtml(relation) {
  const button = (action, label, primary) => `<button class="${primary ? "primary-btn" : "secondary-btn"}" type="button" data-social-action="${action}">${label}</button>`;
  const actions = (...buttons) => `<div class="empty-actions">${buttons.join("")}</div>`;
  if (accountSuspended()) return feedEmptyState("還沒有動態", "下拉或重新整理再看看。");
  if (relation === "none") return feedEmptyState("這裡等你的朋友來", "追蹤朋友，對方核准後，就看得到他的動態。", actions(button("find", "找人追蹤", true), button("share-profile", "分享我的個人頁")));
  if (relation === "pending") {
    const people = renderEach(socialState.following.slice(0, 3), (card) => personRowHtml({ ...card, following: "pending" }), "追蹤名單").join("");
    return feedEmptyState("等對方核准", "核准後，他的動態就會出現在這裡。", `<div class="empty-people">${people}</div>${actions(button("find", "找人追蹤", true))}`);
  }
  if (relation === "following") return feedEmptyState("朋友還沒發動態", "你先來？追蹤你的人就看得到。", actions(button("post", "分享進度", true)));
  return feedEmptyState("還沒有動態", "下拉或重新整理再看看。");
}
const feedAlone = document.getElementById("feed-alone");
// 載入中的骨架：先排出貼文的形狀，資料到了直接換上
function feedSkeleton() {
  return '<div class="post skeleton-post" aria-hidden="true"><div class="post-head"><span class="sk sk-avatar"></span><div><span class="sk sk-line" style="width:34%"></span><span class="sk sk-line" style="width:22%"></span></div></div><div class="sk-body"><span class="sk sk-line" style="width:92%"></span><span class="sk sk-line" style="width:68%"></span></div></div>'.repeat(3);
}
function skeletonRows(count) {
  return '<div class="skeleton-row" aria-hidden="true"><span class="sk sk-avatar"></span><div><span class="sk sk-line" style="width:45%"></span><span class="sk sk-line" style="width:75%"></span></div></div>'.repeat(count);
}
// 直接改過 feedList 裡的元素後要呼叫：下次 renderFeed 一定重畫，不會留著改到一半的狀態
function invalidateFeedHtml() {
  feedState.lastHtml = null;
}
function setFeedHtml(html, kind) {
  if (feedState.lastHtml === html) return;
  // 從載入中／空白換成貼文時，貼文一則接一則浮上來
  const reveal = kind === "posts" && feedState.lastKind !== "posts";
  const active = document.activeElement;
  const typing = feedList.contains(active) && (active.classList.contains("comment-input") || active.classList.contains("edit-input"))
    ? {
      selector: active.classList.contains("edit-input") ? ".edit-input" : `.comment-input[data-post-id="${CSS.escape(active.dataset.postId)}"]`,
      start: active.selectionStart,
      end: active.selectionEnd
    }
    : null;
  if (kind === "posts" && feedState.lastKind === "posts") {
    // 貼文重畫時沿用已經載好的照片元素，照片不用重新載入、也不會閃一下
    const holder = document.createElement("div");
    holder.innerHTML = html;
    holder.querySelectorAll(".post[data-post] .post-image img").forEach((fresh) => {
      const postId = fresh.closest(".post").dataset.post;
      const old = feedList.querySelector(`.post[data-post="${CSS.escape(postId)}"] .post-image img`);
      if (old && old.getAttribute("src") === fresh.getAttribute("src")) fresh.replaceWith(old);
    });
    feedList.replaceChildren(...holder.childNodes);
  } else {
    feedList.innerHTML = html;
  }
  // 正在打留言時動態剛好更新：游標放回原本的留言框，打到一半的字也還在
  if (typing) {
    const input = feedList.querySelector(typing.selector);
    if (input) {
      input.focus({ preventScroll: true });
      try {
        input.setSelectionRange(typing.start, typing.end);
      } catch (error) {
        // 有些輸入框類型不支援游標位置，略過即可
      }
    }
  }
  feedState.lastHtml = html;
  feedState.lastKind = kind;
  feedList.setAttribute("aria-busy", String(kind === "loading"));
  if (reveal) [...feedList.children].slice(0, 6).forEach((post, index) => slideIn(post, { dy: 10, duration: 340, delay: index * 50 }));
}
function renderFeed() {
  renderOverviewFeed();
  const relation = followRelation();
  // 沒追蹤任何人，動態裡只有自己的貼文
  feedAlone.hidden = !(supabaseEnabled && supabaseUser && relation === "none" && !accountSuspended() && !feedState.error && feedState.posts.length && feedState.posts.every((post) => post.is_mine));
  if (!supabaseEnabled || !supabaseUser) {
    setFeedHtml(feedEmptyState("登入雲端帳號後即可查看社群動態", "離線模式不會連線到社群。"), "empty");
    return;
  }
  if (feedState.error) {
    setFeedHtml(feedEmptyState("社群動態暫時無法載入", feedState.error), "error");
    return;
  }
  // 追蹤名單也載入完，才知道要顯示哪一種空白畫面
  if (feedState.posts.length === 0 && (feedState.loading || relation === "loading")) {
    setFeedHtml(feedSkeleton(), "loading");
    return;
  }
  if (feedState.posts.length === 0) {
    setFeedHtml(feedStartHtml(relation), "empty");
    return;
  }
  const html = renderEach(feedState.posts, renderPostHtml, "貼文").join("");
  if (html) setFeedHtml(html, "posts");
  else setFeedHtml(feedEmptyState("社群動態暫時無法載入", "請稍後再試。"), "error");
}
// 剛發的貼文：在動態最上面浮上來並亮一下框
function highlightNewestOwnPost() {
  const newest = feedState.posts.find((post) => post.is_mine);
  const element = newest && feedList.querySelector(`.post[data-post="${CSS.escape(newest.id)}"]`);
  if (!element) return;
  slideIn(element, { dy: -10, duration: 360 });
  animateOnce(element, [{ boxShadow: "0 0 0 2px rgba(0, 149, 246, .55)" }, { boxShadow: "0 0 0 2px rgba(0, 149, 246, 0)" }], { duration: 1800, easing: "ease-in" });
}
// ───────────── 共同習慣 ─────────────
// 一起養成的人連在一起：看得到彼此每天有沒有完成（看不到筆記和照片）
const GROUP_HISTORY_DAYS = 120;
const groupModal = document.getElementById("group-modal");
const groupBody = document.getElementById("group-body");
const groupTitle = document.getElementById("group-title");
const groupModalState = { groupId: null, data: null, loading: false, error: "" };
let groupsReloadTimer = null;

// 給使用者看的錯誤說明。我們自己寫的錯誤都是中文，直接顯示；
// 其他的是伺服器或瀏覽器的英文技術訊息，使用者看不懂，改說接下來怎麼做，原文留在主控台
function friendlyError(message) {
  const text = String(message || "");
  if (isNetworkError(text)) return OFFLINE_TEXT;
  if (!text || /[\u4e00-\u9fff]/.test(text)) return text;
  console.warn("伺服器的錯誤：", text);
  if (/schema cache|does not exist|could not find|bucket not found/i.test(text)) return "這個功能還在更新，請晚一點再試。";
  if (/\bjwt\b/i.test(text)) return "登入已過期，請重新登入。";
  return "伺服器暫時有問題，請稍後再試。";
}
// 對貼文按讚、留言被資料庫擋下來：貼文已經刪除，或對方改成看不到了，再試也沒用
function postActionError(error) {
  return /row-level security|foreign key/i.test(String(error?.message || "")) ? "這則貼文已經看不到了，請重新整理動態。" : friendlyError(error?.message);
}
// 伺服器的次數上限（十分鐘內或一天內做太多次）：馬上再試也不會成功
function isRateLimitError(error) {
  return /動作太快了|次數已經用完/.test(String(error?.message || error || ""));
}
function isGroupId(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || ""));
}
function safeAvatarColor(color) {
  return ["avatar-indigo", "avatar-coral", "avatar-green", "avatar-purple", "avatar-blue", "avatar-yellow"].includes(color) ? color : "avatar-indigo";
}
// 共同習慣的圖示：自己有連結的習慣就用自己的，否則用小組範本的
function groupGlyph(group) {
  const linked = group?.id ? appData.habits.find((habit) => habit.groupId === group.id) : null;
  return habitGlyph(linked || group?.habit);
}
function safeHabitIcon(icon) {
  return ["mint", "blue", "orange", "purple"].includes(icon) ? icon : "purple";
}
function groupWindowStart() {
  const start = new Date();
  start.setDate(start.getDate() - GROUP_HISTORY_DAYS);
  return dateKey(start);
}
function completedDaysSince(habit, since) {
  return [...new Set((habit.logs || [])
    .filter((log) => log.date >= since && (log.status || "completed") === "completed")
    .map((log) => log.date))];
}
// 打卡有變動就排一次同步；連續改好幾天只會送一次
function queueGroupSync(habit) {
  if (!habit?.groupId || !supabaseEnabled || !supabaseUser) return;
  updateOwnGroupProgress(habit);
  updateOpenGroupDetail(habit);
  clearTimeout(groupSyncTimers.get(habit.groupId));
  groupSyncTimers.set(habit.groupId, setTimeout(() => syncGroupCheckins(habit), 400));
}
// 自己打卡或復原後，先在畫面上更新「今天 1/2 完成」，不用等伺服器回來
function updateOwnGroupProgress(habit) {
  const group = groupState.byId.get(habit.groupId);
  const me = group?.members?.find((member) => member.is_me);
  if (!me) return;
  const done = isHabitCompletedOn(habit, currentDateKey());
  if (Boolean(me.done_today) === done) return;
  me.done_today = done;
  group.done_today = Math.max(0, (Number(group.done_today) || 0) + (done ? 1 : -1));
  renderGroupSide();
}
// 共同習慣的視窗正開著：成員清單、最近打卡裡自己的今天也馬上跟著變
function updateOpenGroupDetail(habit) {
  const data = groupModalState.data;
  const me = data?.id === habit.groupId ? data.members?.find((member) => member.is_me) : null;
  if (!me) return;
  const today = currentDateKey();
  const done = isHabitCompletedOn(habit, today);
  const days = (me.days || []).map(String);
  if (days.includes(today) === done) return;
  me.days = done ? [today, ...days] : days.filter((day) => day !== today);
  me.total = Math.max(0, (Number(me.total) || 0) + (done ? 1 : -1));
  const others = (data.checkins || []).filter((checkin) => !(checkin.is_me && checkin.day === today));
  data.checkins = done ? [{ day: today, is_me: true, name: me.name, handle: me.handle, color: me.color, avatar_path: me.avatar_path }, ...others] : others;
  renderGroupModal();
}
async function syncGroupCheckins(habit) {
  if (!habit?.groupId || !supabaseUser) return false;
  groupSyncTimers.delete(habit.groupId);
  const since = groupWindowStart();
  const { error } = await supabaseClient.rpc("sync_habitly_checkins", {
    target_group: habit.groupId,
    done_days: completedDaysSince(habit, since),
    window_start: since
  });
  if (error) {
    console.warn("無法同步共同習慣的打卡：", error.message);
    return false;
  }
  refreshGroupsSoon();
  return true;
}
function refreshGroupsSoon() {
  // 名單剛變過，還在路上的那一次已經是舊的
  groupsRequest += 1;
  clearTimeout(groupsReloadTimer);
  groupsReloadTimer = setTimeout(() => loadGroups(), 300);
}
// 只用最後一次讀到的：比較早開始、卻比較晚回來的是舊名單，會讓剛建立的共同習慣不見、剛離開的又跑回來
let groupsRequest = 0;
let groupsResync = false;
async function loadGroups({ resync = false } = {}) {
  if (!supabaseEnabled || !supabaseUser) return;
  const request = ++groupsRequest;
  groupsResync ||= resync;
  // 讀取途中才建立或加入的，這次的結果裡不會有，不能當成已經離開
  const linkedBefore = new Set(appData.habits.map((habit) => habit.groupId));
  const { data, error } = await supabaseClient.rpc("get_habitly_groups", { local_today: dateKey(new Date()) });
  if (request !== groupsRequest) return;
  if (error) {
    console.warn("無法載入共同習慣：", error.message);
    groupState.error = error.message;
    renderGroupSide();
    return;
  }
  groupState.byId = new Map(rows(data).filter((group) => isGroupId(group.id)).map((group) => [group.id, { ...group, members: rows(group.members) }]));
  groupState.loaded = true;
  groupState.error = "";
  // 在別的裝置離開了共同習慣：這裡的習慣和紀錄保留，只解除連結
  let unlinked = false;
  appData.habits.forEach((habit) => {
    if (linkedBefore.has(habit.groupId) && habit.groupId && !groupState.byId.has(habit.groupId)) {
      delete habit.groupId;
      unlinked = true;
    }
  });
  if (unlinked) persistCurrentData();
  if (groupsResync) appData.habits.forEach((habit) => queueGroupSync(habit));
  groupsResync = false;
  renderGroupSide();
  renderHabitViews();
}
// 上次沒建立成功的原因：習慣編號 → 錯誤
const groupFailures = new Map();
// 正在建立的共同習慣：習慣編號 → 進行中的建立。同一個習慣同時要建立好幾次，都等同一個結果，不會建立兩個
const groupCreations = new Map();
async function ensureHabitGroup(habit) {
  if (!habit || !supabaseEnabled || !supabaseUser) return null;
  if (habit.groupId) return habit.groupId;
  if (!groupCreations.has(habit.id)) groupCreations.set(habit.id, createHabitGroup(habit).finally(() => groupCreations.delete(habit.id)));
  return groupCreations.get(habit.id);
}
async function createHabitGroup(habit) {
  const { data, error } = await supabaseClient.rpc("create_habitly_group", { habit_data: habitPayload(habit) });
  if (error || !isGroupId(data)) {
    console.warn("無法建立共同習慣：", error?.message || "沒有回傳編號");
    groupFailures.set(habit.id, error);
    return null;
  }
  habit.groupId = data;
  persistCurrentData();
  refreshGroupsSoon();
  await syncGroupCheckins(habit);
  return data;
}
function leaveGroupRemote(groupId) {
  groupsRequest += 1;
  groupState.byId.delete(groupId);
  feedState.posts.forEach((post) => {
    if (post.habit?.group_id === groupId && post.group_joined) {
      post.group_joined = false;
      post.group_member_count = Math.max(0, (Number(post.group_member_count) || 1) - 1);
    }
  });
  renderGroupSide();
  return supabaseClient.rpc("leave_habitly_group", { target_group: groupId }).then(({ error }) => {
    if (error) showToast(`離開共同習慣失敗：${friendlyError(error.message)}`, "error");
    refreshGroupsSoon();
    return !error;
  });
}
function isScheduledOn(template, date) {
  if (template?.frequencyType !== "weekly") return true;
  return (template.weekdays || []).map(Number).includes(date.getDay());
}
function groupTodayText(group) {
  if (!isScheduledOn(group.habit, new Date())) return "今天休息";
  return `今天 ${Number(group.done_today) || 0}/${Number(group.member_count) || 1} 完成`;
}
function groupMemberLabel(group) {
  const others = (group.members || []).filter((member) => !member.is_me);
  const total = Number(group.member_count) || 1;
  if (!others.length) return accountSuspended() ? "只有你" : "只有你，邀請朋友一起";
  const names = others.slice(0, 2).map((member) => member.name || member.handle || "朋友");
  return `你和 ${names.join("、")}${total - 1 > names.length ? ` 等 ${total} 人` : ""}`;
}
// 習慣清單上的夥伴標籤：夥伴的資料有問題時就不放標籤，習慣照常顯示
function buildGroupTag(habit) {
  try {
    return createGroupTag(habit);
  } catch (error) {
    console.warn("共同習慣的夥伴標籤無法顯示，已略過：", habit.groupId, error);
    return null;
  }
}
function createGroupTag(habit) {
  const group = habit.groupId ? groupState.byId.get(habit.groupId) : null;
  if (!group) return null;
  const tag = document.createElement("button");
  tag.type = "button";
  tag.className = "habit-group-tag";
  const others = (group.members || []).filter((member) => !member.is_me).slice(0, 3);
  if (others.length) {
    const stack = document.createElement("span");
    stack.className = "avatar-stack";
    renderEach(others, (member) => {
      const avatar = document.createElement("span");
      avatar.className = `avatar ${safeAvatarColor(member.color)}${member.done_today ? " done" : ""}`;
      avatar.innerHTML = avatarFace(member, member.name || member.handle || "?");
      stack.appendChild(avatar);
      return "";
    }, "成員");
    tag.appendChild(stack);
  }
  const text = document.createElement("span");
  text.className = "habit-group-text";
  text.textContent = `${groupMemberLabel(group)} · ${groupTodayText(group)}`;
  tag.appendChild(text);
  tag.addEventListener("click", (event) => {
    event.stopPropagation();
    openGroupModal(habit.groupId);
  });
  return tag;
}
// 社群頁側欄：我的共同習慣
function renderGroupSide() {
  const container = document.getElementById("challenge-side");
  if (!container) return;
  if (!supabaseEnabled || !supabaseUser) {
    container.innerHTML = '<h2>我的共同習慣</h2><div class="empty-state compact"><span>登入雲端帳號後，就能和朋友一起養成習慣。</span></div>';
    return;
  }
  const groups = [...groupState.byId.values()];
  let body;
  if (!groups.length && groupState.error) {
    body = `<p class="modal-help">共同習慣暫時無法載入：${escapeHtml(friendlyError(groupState.error))}</p>`;
  } else if (!groups.length) {
    body = `<div class="empty-state compact"><span>${accountSuspended() ? "還沒有共同習慣。" : "還沒有共同習慣。分享你的習慣，或在動態按「＋ 一起養成」加入別人的習慣。"}</span></div>`;
  } else {
    body = `<div class="group-side-list">${renderEach(groups, (group) => {
      const avatars = renderEach((group.members || []).filter((member) => !member.is_me).slice(0, 3),
        (member) => `<span class="avatar ${safeAvatarColor(member.color)}${member.done_today ? " done" : ""}">${avatarFace(member, member.name || member.handle || "?")}</span>`, "成員")
        .join("");
      return `<button class="group-side-item" type="button" data-group-id="${escapeHtml(group.id)}"><span class="habit-icon ${safeHabitIcon(group.habit?.icon)}">${groupGlyph(group)}</span><span class="group-side-main"><strong>${escapeHtml(group.habit?.name || "共同習慣")}</strong><span>${Number(group.member_count) || 1} 人 · ${groupTodayText(group)}</span></span>${avatars ? `<span class="avatar-stack">${avatars}</span>` : ""}</button>`;
    }, "共同習慣").join("")}</div>`;
  }
  container.innerHTML = `<h2>我的共同習慣</h2>${body}`;
}
document.getElementById("challenge-side").addEventListener("click", (event) => {
  const item = event.target.closest(".group-side-item[data-group-id]");
  if (item) openGroupModal(item.dataset.groupId);
});
// 共同習慣頁面
async function openGroupModal(groupId) {
  if (!supabaseEnabled || !supabaseUser || !isGroupId(groupId)) return;
  groupModalState.groupId = groupId;
  groupModalState.data = null;
  groupModalState.error = "";
  groupModalState.loading = true;
  groupTitle.textContent = groupState.byId.get(groupId)?.habit?.name || "共同習慣";
  renderGroupModal();
  groupModal.classList.add("open");
  await loadGroupDetail();
}
async function loadGroupDetail() {
  const groupId = groupModalState.groupId;
  if (!groupId) return;
  const { data, error } = await supabaseClient.rpc("get_habitly_group", { target_group: groupId, since: groupWindowStart() });
  if (groupModalState.groupId !== groupId) return;
  groupModalState.loading = false;
  groupModalState.data = error ? null : data;
  groupModalState.error = error ? `共同習慣暫時無法載入：${friendlyError(error.message)}` : data ? "" : "找不到這個共同習慣。";
  if (data?.habit?.name) groupTitle.textContent = data.habit.name;
  renderGroupModal();
  slideIn(groupBody, { dy: 4, duration: 240 });
}
// 依習慣的頻率算連續次數：今天還沒做不算中斷，休息日跳過
function memberStats(member, template) {
  const days = new Set((member.days || []).map(String));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayKey = dateKey(today);
  let streak = 0;
  const cursor = new Date(today);
  for (let i = 0; i <= GROUP_HISTORY_DAYS; i += 1) {
    if (isScheduledOn(template, cursor)) {
      if (days.has(dateKey(cursor))) streak += 1;
      else if (i > 0) break;
    }
    cursor.setDate(cursor.getDate() - 1);
  }
  const weekStartKey = dateKey(getWeekStart(today));
  const week = [...days].filter((key) => key >= weekStartKey && key <= todayKey).length;
  return { doneToday: days.has(todayKey), streak, week };
}
function dayLabel(key) {
  const date = new Date();
  if (key === dateKey(date)) return "今天";
  date.setDate(date.getDate() - 1);
  if (key === dateKey(date)) return "昨天";
  const [, month, day] = String(key).split("-");
  return `${Number(month)}/${Number(day)}`;
}
function renderGroupModal() {
  const { data, loading, error } = groupModalState;
  if (loading && !data) {
    groupBody.innerHTML = skeletonRows(4);
    return;
  }
  if (error || !data) {
    groupBody.innerHTML = `<p class="modal-help">${escapeHtml(error || "找不到這個共同習慣。")}</p>`;
    return;
  }
  const template = data.habit || {};
  const localHabit = appData.habits.find((habit) => habit.groupId === data.id);
  const total = Number(data.member_count) || 1;
  const timeText = template.timeType === "range" && template.startTime && template.endTime ? `${template.startTime} - ${template.endTime}` : template.time;
  const scheduleText = [template.frequency, timeText].filter(Boolean).join(" · ");
  const summary = `<div class="group-summary"><span class="habit-icon ${safeHabitIcon(template.icon)}">${groupGlyph(data)}</span><div><strong>${escapeHtml(scheduleText || "共同習慣")}</strong><span>${total} 人一起養成</span></div></div>`;
  if (!data.is_member) {
    groupBody.innerHTML = `${summary}<p class="modal-help">你目前不在這個共同習慣裡，可以在動態的貼文上按「＋ 一起養成」加入。</p>`;
    return;
  }
  const scheduledToday = isScheduledOn(template, new Date());
  const members = renderEach(rows(data.members), (member) => ({ ...member, stats: memberStats(member, template) }), "成員")
    .filter(Boolean)
    .sort((a, b) => Number(b.stats.doneToday) - Number(a.stats.doneToday) || b.stats.streak - a.stats.streak);
  const doneCount = members.filter((member) => member.stats.doneToday).length;
  const myTodayDone = localHabit ? isHabitCompletedOn(localHabit, dateKey(new Date())) : true;
  const cheer = doneCount >= total ? "全員到齊，太厲害了 🎉" : !myTodayDone ? "你今天還沒打卡，一起完成吧！" : "幫還沒打卡的夥伴加油";
  const progress = scheduledToday
    ? `<div class="group-today"><div class="group-today-text"><strong>今天 ${doneCount}/${total} 人完成</strong><span>${cheer}</span></div>${myTodayDone ? "" : '<button class="primary-btn small-btn" type="button" data-group-action="checkin">打卡</button>'}<div class="group-today-bar"><i style="width:${Math.min(100, Math.round((doneCount / total) * 100))}%"></i></div></div>`
    : '<div class="group-today rest"><div class="group-today-text"><strong>今天是休息日</strong><span>這個習慣今天不用做</span></div></div>';
  const unit = template.frequencyType === "daily" ? "天" : "次";
  const memberRows = renderEach(members, (member) => {
    const name = member.name || member.handle || "使用者";
    const status = !scheduledToday ? '<span class="group-status rest">休息</span>'
      : member.stats.doneToday ? '<span class="group-status done">✓ 完成</span>' : '<span class="group-status">還沒打卡</span>';
    const streakText = template.frequencyType === "custom"
      ? `累積 ${Number(member.total) || 0} 次`
      : `連續 ${member.stats.streak > GROUP_HISTORY_DAYS ? `${GROUP_HISTORY_DAYS}+` : member.stats.streak} ${unit}`;
    return `<button class="group-member" type="button" data-user-handle="${escapeHtml(member.handle || "")}"><span class="avatar ${safeAvatarColor(member.color)}">${avatarFace(member, name)}</span><div class="group-member-main"><strong>${escapeHtml(name)}${member.is_me ? "（你）" : ""}</strong><span>${streakText} · 本週 ${member.stats.week} 次</span></div>${status}</button>`;
  }, "成員").join("");
  const byDay = new Map();
  rows(data.checkins).forEach((checkin) => {
    if (!byDay.has(checkin.day)) byDay.set(checkin.day, []);
    byDay.get(checkin.day).push(checkin);
  });
  const dayRows = renderEach([...byDay.entries()].slice(0, 7), ([day, items]) => {
    const names = items.map((item) => (item.is_me ? tr("你") : item.name || item.handle || "夥伴"));
    const avatars = items.slice(0, 4).map((item) => `<span class="avatar ${safeAvatarColor(item.color)}">${avatarFace(item, item.name || item.handle || "?")}</span>`).join("");
    return `<div class="group-day"><span class="group-day-label">${escapeHtml(dayLabel(day))}</span><span class="avatar-stack">${avatars}</span><span class="group-day-text">${escapeHtml(names.slice(0, 3).join("、"))}${names.length > 3 ? ` 等 ${names.length} 人` : ""} 完成</span></div>`;
  }, "打卡紀錄").join("") || '<p class="modal-help">還沒有人打卡，當第一個吧！</p>';
  const posts = renderEach(rows(data.posts).slice(0, 5), (post) => {
    const name = post.name || post.handle || "使用者";
    const imageUrl = postImageUrl(post.image_path);
    return `<button class="group-post" type="button" data-post-id="${escapeHtml(post.id)}" data-created-at="${escapeHtml(post.created_at || "")}"><span class="avatar ${safeAvatarColor(post.color)}">${avatarFace(post, name)}</span><span class="group-post-main"><strong>${escapeHtml(name)}</strong><span>${escapeHtml(post.body || (post.image_path ? "分享了一張照片" : ""))}</span><small>${formatRelativeTime(post.created_at)}</small></span>${imageUrl ? `<img src="${escapeHtml(imageUrl)}" alt="" loading="lazy" />` : ""}</button>`;
  }, "貼文").join("");
  const mainAction = localHabit
    ? '<button class="primary-btn" type="button" data-group-action="invite">邀請朋友一起養成</button>'
    : '<button class="primary-btn" type="button" data-group-action="add-local">加到我的習慣</button>';
  groupBody.innerHTML = `${summary}${progress}<h3 class="group-section-title">成員</h3><div class="group-members">${memberRows}</div><h3 class="group-section-title">最近打卡</h3><div class="group-days">${dayRows}</div>${posts ? `<h3 class="group-section-title">相關貼文</h3><div class="group-posts">${posts}</div>` : ""}<div class="group-actions">${mainAction}<button class="secondary-btn leave-group" type="button" data-group-action="leave">離開</button></div><p class="modal-help group-privacy">${sharedHabitAudience()}</p>`;
}
document.getElementById("close-group-modal").addEventListener("click", () => {
  groupModal.classList.remove("open");
  groupModalState.groupId = null;
});
groupBody.addEventListener("click", async (event) => {
  const memberButton = event.target.closest("[data-user-handle]");
  if (memberButton) {
    groupModal.classList.remove("open");
    groupModalState.groupId = null;
    openUserProfile(memberButton.dataset.userHandle);
    return;
  }
  const postButton = event.target.closest(".group-post[data-post-id]");
  if (postButton) {
    groupModal.classList.remove("open");
    groupModalState.groupId = null;
    focusPostInFeed(postButton.dataset.postId, { createdAt: postButton.dataset.createdAt });
    return;
  }
  const action = event.target.closest("[data-group-action]")?.dataset.groupAction;
  const data = groupModalState.data;
  if (!action || !data) return;
  const localHabit = appData.habits.find((habit) => habit.groupId === data.id);
  if (action === "checkin" && localHabit) {
    quickComplete(localHabit, currentDateKey());
  } else if (action === "invite" && localHabit) {
    groupModal.classList.remove("open");
    groupModalState.groupId = null;
    openInviteShare(localHabit);
  } else if (action === "add-local") {
    const findExisting = () => habitToLink(data.habit?.name, data.id);
    const addLocal = () => {
      const existing = findExisting();
      if (existing) {
        existing.groupId = data.id;
        persistCurrentData();
        queueGroupSync(existing);
        renderHabitViews();
      } else {
        createHabitFromTemplate(data.habit || {}, { groupId: data.id, ...privateHabitName(data.habit?.name, "", data.id) });
      }
      renderGroupModal();
    };
    // 會接上同名的習慣：以前的完成日期也會公開，先說清楚
    if (findExisting()) openJoinInvite(data, "", { onConfirm: addLocal });
    else addLocal();
  } else if (action === "leave") {
    const name = data.habit?.name || "這個共同習慣";
    if (!window.confirm(`確定要離開「${name}」嗎？\n你的習慣和打卡紀錄都會保留，只是不再和大家一起顯示。`)) return;
    const ok = await leaveGroupRemote(data.id);
    if (!ok) return;
    appData.habits.forEach((habit) => {
      if (habit.groupId === data.id) delete habit.groupId;
    });
    persistCurrentData();
    renderHabitViews();
    renderFeed();
    groupModal.classList.remove("open");
    groupModalState.groupId = null;
  }
});
document.getElementById("open-habit-group").addEventListener("click", () => {
  const habit = selectedDetailsHabit;
  if (!habit) return;
  habitDetailsModal.classList.remove("open");
  if (habit.groupId) openGroupModal(habit.groupId);
  else openInviteShare(habit);
});

function hasHabitNamed(name) {
  return appData.habits.some((habit) => habit.name.trim() === String(name || "").trim());
}
// 打卡自動產生的那一句（發文的人用中文或英文介面）。改過一個字就算自己寫的
function isAutoPost(post, habit) {
  const body = String(post.body || "").trim();
  return Boolean(habit) && (body === `今天完成了「${habit.name}」！` || body === `Completed "${habit.name}" today!`);
}
function renderPostHtml(post) {
  const name = post.name || post.handle || "使用者";
  const color = avatarColors.includes(post.color) ? post.color : "avatar-indigo";
  const menu = supabaseEnabled ? `<button class="post-more" type="button" data-post-id="${escapeHtml(post.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="更多選項" title="更多選項">⋯</button>` : "";
  const habit = post.habit && post.habit.name ? post.habit : null;
  let habitCard = "";
  if (habit) {
    const groupId = isGroupId(habit.group_id) ? habit.group_id : "";
    const inGroup = Boolean(groupId && (post.group_joined || appData.habits.some((item) => item.groupId === groupId)));
    const joined = groupId ? inGroup : hasHabitNamed(habit.name);
    const joinButton = post.is_mine ? "" : joined
      ? `<button class="join-habit joined" type="button" disabled>${groupId ? "✓ 已加入" : "✓ 已在你的習慣裡"}</button>`
      : `<button class="join-habit" data-post-id="${escapeHtml(post.id)}" type="button">＋ 一起養成</button>`;
    const memberCount = Number(post.group_member_count) || 0;
    const countLabel = `${memberCount} 人一起養成`;
    const groupCount = groupId && memberCount
      ? (inGroup ? `<button class="group-count open-group" type="button" data-group-id="${escapeHtml(groupId)}">${uiIcon("people")}<span>${countLabel} ›</span></button>` : `<span class="group-count">${uiIcon("people")}<span>${countLabel}</span></span>`)
      : "";
    habitCard = `<div class="post-habit"><div class="habit-icon ${["mint", "blue", "orange", "purple"].includes(habit.icon) ? habit.icon : "purple"}">${habitGlyph(habit)}</div><div class="post-habit-main"><strong>${escapeHtml(habit.name)}</strong><span>${escapeHtml(habit.frequency || "")}${habit.time ? ` · ${escapeHtml(habit.time)}` : ""}</span>${groupCount}</div>${joinButton}</div>`;
  }
  // 自動貼文：那一句改接在名字後面，不是今天發的就不寫「今天」
  const auto = isAutoPost(post, habit);
  const didText = auto ? ` <span class="post-did">${dateKey(new Date(post.created_at)) === currentDateKey() ? "今天完成了" : "完成了"}</span>` : "";
  const imageUrl = postImageUrl(post.image_path);
  const image = imageUrl ? `<a class="post-image" href="${escapeHtml(imageUrl)}" target="_blank" rel="noopener"><img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(name)} 分享的照片" loading="lazy" /></a>` : "";
  const commentsOpen = commentState.open.has(post.id);
  return `<article class="post" data-post="${escapeHtml(post.id)}"><div class="post-head"><button class="avatar ${color} user-link" type="button" data-user-handle="${escapeHtml(post.handle || "")}" aria-label="${escapeHtml(name)} 的個人頁">${avatarFace(post, name)}</button><div><strong><button class="user-name-link" type="button" data-user-handle="${escapeHtml(post.handle || "")}">${escapeHtml(name)}</button>${post.is_mine ? "（你）" : ""}${didText}</strong><span>${post.handle ? `@${escapeHtml(post.handle)} · ` : ""}${formatRelativeTime(post.created_at)}${post.edited_at ? " · 已編輯" : ""}</span></div>${menu}</div>${habitCard}${isEditing("post", post.id) ? editFormHtml("post", post.id, post.id) : post.body && !auto ? `<p>${escapeHtml(post.body)}</p>` : ""}${image}<div class="post-actions"><button class="like-btn${post.liked ? " liked" : ""}" data-post-id="${escapeHtml(post.id)}" aria-pressed="${Boolean(post.liked)}">${likeButtonInner(post)}</button><button class="comment-toggle${commentsOpen ? " open" : ""}" data-post-id="${escapeHtml(post.id)}" type="button" aria-expanded="${commentsOpen}"><span class="comment-icon" aria-hidden="true">${uiIcon("comment")}</span> <span class="comment-count">${Number(post.comment_count) || 0}</span><span class="sr-only"> 則留言</span></button></div>${commentsOpen ? renderCommentsHtml(post) : ""}</article>`;
}
// 愛心和數字之外，螢幕閱讀器另外念「個讚」（按過沒按過由 aria-pressed 表示）
function likeButtonInner(post) {
  return `<span class="like-icon" aria-hidden="true">${uiIcon("heart")}</span> <span>${Number(post.like_count) || 0}</span><span class="sr-only"> 個讚</span>`;
}
// 按讚只更新那一顆按鈕：不用整串重畫，照片不會閃、捲動位置也不會跳
function updateLikeButton(post, { pop = false } = {}) {
  const button = feedList.querySelector(`.like-btn[data-post-id="${CSS.escape(post.id)}"]`);
  if (!button) return;
  invalidateFeedHtml();
  button.classList.toggle("liked", Boolean(post.liked));
  button.setAttribute("aria-pressed", String(Boolean(post.liked)));
  button.innerHTML = likeButtonInner(post);
  if (pop) popElement(button.querySelector(".like-icon"), 1.45);
}
// 留言：展開哪些貼文、載入好的留言、還沒送出的草稿
const commentState = { open: new Set(), data: new Map(), drafts: new Map() };
// 正在送出留言的貼文：動態剛好重畫時，輸入框也維持送出中的狀態，不會重複送
const commentSending = new Set();
const COMMENT_CHEERS = ["👏 好棒！", "💪 一起加油", "🔥 繼續保持"];
function renderCommentsHtml(post) {
  const state = commentState.data.get(post.id) || { loading: true, items: [], error: "" };
  let list;
  if (state.error) list = `<p class="comment-empty">留言暫時無法載入：${escapeHtml(friendlyError(state.error))}</p>`;
  else if (state.loading && state.items.length === 0) list = '<p class="comment-empty">載入留言中…</p>';
  else if (state.items.length === 0) list = `<p class="comment-empty">${accountSuspended() ? "還沒有留言。" : "還沒有留言，留下第一句鼓勵吧。"}</p>`;
  else list = renderEach(state.items, (comment) => {
    const name = comment.name || comment.handle || "使用者";
    const color = avatarColors.includes(comment.color) ? comment.color : "avatar-indigo";
    const more = `<button class="post-more comment-more" type="button" data-comment-id="${escapeHtml(comment.id)}" data-post-id="${escapeHtml(post.id)}" aria-label="留言選項" aria-haspopup="menu" aria-expanded="false">⋯</button>`;
    const handle = escapeHtml(comment.handle || "");
    const face = handle
      ? `<button class="avatar ${color} user-link" type="button" data-user-handle="${handle}" aria-label="${escapeHtml(name)} 的個人頁">${avatarFace(comment, name)}</button>`
      : `<span class="avatar ${color}">${avatarFace(comment, name)}</span>`;
    const author = handle ? `<button class="user-name-link" type="button" data-user-handle="${handle}">${escapeHtml(name)}</button>` : escapeHtml(name);
    return `<div class="comment">${face}<div class="comment-main"><div class="comment-meta"><strong>${author}</strong><small>${formatRelativeTime(comment.created_at)}${comment.edited_at ? " · 已編輯" : ""}</small>${more}</div>${isEditing("comment", comment.id) ? editFormHtml("comment", comment.id, post.id) : `<p>${escapeHtml(comment.body)}</p>`}</div></div>`;
  }, "留言").join("");
  const draft = commentState.drafts.get(post.id) || "";
  const sending = commentSending.has(post.id);
  // 別人的貼文、自己還沒留言時：給幾句現成的鼓勵，點了填進留言框，再按送出
  const cheers = !post.is_mine && !state.error && !(state.loading && !state.items.length) && !state.items.some((comment) => comment.is_mine || comment.handle === profile.handle)
    ? `<div class="comment-cheers">${COMMENT_CHEERS.map((text) => `<button type="button" data-cheer>${text}</button>`).join("")}</div>`
    : "";
  return `<div class="post-comments"><div class="comment-list">${list}</div>${cheers}<form class="comment-form" data-post-id="${escapeHtml(post.id)}"><input class="comment-input" data-post-id="${escapeHtml(post.id)}" maxlength="300" placeholder="寫下留言…" value="${escapeHtml(draft)}" aria-label="留言"${sending ? " readonly" : ""} /><button class="primary-btn" type="submit"${sending ? " disabled" : ""}>送出</button></form></div>`;
}
// 只更新這一則貼文的留言區：展開時滑出來；已經展開就只換留言清單，輸入框和正在打的字不動
function updatePostComments(postId) {
  const post = feedState.posts.find((item) => item.id === postId);
  const article = feedList.querySelector(`.post[data-post="${CSS.escape(postId)}"]`);
  if (!post || !article) return;
  invalidateFeedHtml();
  const open = commentState.open.has(postId);
  const toggle = article.querySelector(".comment-toggle");
  if (toggle) {
    toggle.classList.toggle("open", open);
    toggle.setAttribute("aria-expanded", String(open));
    const count = toggle.querySelector(".comment-count");
    if (count) count.textContent = String(Number(post.comment_count) || 0);
  }
  const block = article.querySelector(".post-comments");
  if (!open) {
    block?.remove();
    return;
  }
  const template = document.createElement("template");
  template.innerHTML = renderCommentsHtml(post);
  const fresh = template.content.firstElementChild;
  if (!block) {
    article.appendChild(fresh);
    slideIn(fresh, { dy: -6, duration: 240 });
    return;
  }
  const list = block.querySelector(".comment-list");
  const freshList = fresh.querySelector(".comment-list");
  if (list && freshList) {
    list.replaceWith(freshList);
    block.querySelector(".comment-cheers")?.remove();
    const cheers = fresh.querySelector(".comment-cheers");
    if (cheers) freshList.after(cheers);
  } else block.replaceWith(fresh);
}
async function loadComments(postId) {
  const previous = commentState.data.get(postId);
  commentState.data.set(postId, { loading: true, items: previous?.items || [], error: "" });
  updatePostComments(postId);
  const { data, error } = await supabaseClient.rpc("get_habitly_comments", { target_post: postId });
  const items = rows(data);
  commentState.data.set(postId, { loading: false, items: error ? previous?.items || [] : items, error: error?.message || "" });
  const post = feedState.posts.find((item) => item.id === postId);
  if (post && !error) post.comment_count = items.length;
  updatePostComments(postId);
}
function openComments(postId, focusInput = false) {
  commentState.open.add(postId);
  loadComments(postId).then(() => {
    // 手機不自動跳出鍵盤，不然剛打開的留言會被蓋住
    if (!focusInput || !canAutoFocus()) return;
    const input = feedList.querySelector(`.comment-input[data-post-id="${CSS.escape(postId)}"]`);
    if (input) input.focus();
  });
}
const OVERVIEW_FEED_EMPTY = {
  none: "追蹤朋友，這裡會出現他們的動態。",
  pending: "等對方核准後，動態會出現在這裡。",
  following: "朋友還沒發動態。"
};
// 總覽頁只放最新 3 則，點了直接到社群頁
function renderOverviewFeed() {
  const container = document.getElementById("overview-feed");
  if (!container) return;
  if (!supabaseEnabled || !supabaseUser) {
    container.innerHTML = '<div class="empty-state compact"><span>登入雲端帳號後，就能看到朋友的習慣動態。</span></div>';
    return;
  }
  const relation = followRelation();
  if (!feedState.posts.length && !feedState.error && (feedState.loading || relation === "loading")) {
    container.innerHTML = skeletonRows(3);
    return;
  }
  const previews = renderEach(feedState.posts.slice(0, 6), (post) => {
    const name = post.name || post.handle || "使用者";
    const color = avatarColors.includes(post.color) ? post.color : "avatar-indigo";
    const summary = postSummary(post);
    return `<button class="overview-post" type="button" data-view-target="community"><span class="avatar ${color}">${avatarFace(post, name)}</span><span class="overview-post-text"><strong>${escapeHtml(name)}</strong><span>${escapeHtml(summary)}</span></span><small>${formatRelativeTime(post.created_at)}</small></button>`;
  }, "貼文").filter(Boolean).slice(0, 3);
  container.innerHTML = previews.length
    ? previews.join("")
    : `<div class="empty-state compact"><span>${feedState.error ? "社群動態暫時無法載入" : (!accountSuspended() && OVERVIEW_FEED_EMPTY[relation]) || "還沒有動態"}</span></div>`;
}
// 打卡完成時分享：貼文附上習慣資訊，別人看到可以一鍵加入
// 名稱加了對方暱稱的習慣（privateHabitName），對外一律用共同習慣的原名；自己改過名稱後就用改的
function publicHabitName(habit) {
  return habit.sharedAs?.name && habit.sharedAs.label === habit.name ? habit.sharedAs.name : habit.name;
}
function habitPayload(habit) {
  return {
      name: publicHabitName(habit),
      icon: habit.icon || "purple",
      symbol: habitSymbol(habit),
      frequency: habit.frequency || "",
      frequencyType: habit.frequencyType || (habit.frequency === "每日" ? "daily" : "custom"),
      weekdays: habit.weekdays || [],
      customFrequency: habit.customFrequency || "",
      timeType: habit.timeType || (habit.startTime ? "range" : "all-day"),
      startTime: habit.startTime || null,
      endTime: habit.endTime || null,
      time: habit.time || "",
      ...(habit.groupId ? { group_id: habit.groupId } : {})
  };
}
async function insertPost(body, habit, imagePath = null) {
  // 分享習慣時順便開成共同習慣，看到貼文的人按「一起養成」就會加入同一個小組
  if (habit) await ensureHabitGroup(habit);
  const { error } = await supabaseClient.from("habitly_posts").insert({
    user_id: supabaseUser.id,
    body,
    ...(habit ? { habit: habitPayload(habit) } : {}),
    ...(imagePath ? { image_path: imagePath } : {})
  });
  return error;
}
// auto：一鍵打卡的自動分享。提示已經說過會分享，成功時不用再跳一次；沒有網路就先留著，連上後補發
let shareRateLimited = false;
async function shareHabitToFeed(habit, note, { auto = false } = {}) {
  if (!supabaseEnabled || !supabaseUser) return false;
  shareRateLimited = false;
  const error = await insertPost((note || tr(`今天完成了「${publicHabitName(habit)}」！`)).slice(0, 500), habit);
  if (auto && isNetworkError(error)) {
    showToast("網路不穩，今天連上後會自動分享到動態", "info", { group: "share" });
    return false;
  }
  if (auto) setPendingShare(habit.id, false);
  shareRateLimited = isRateLimitError(error);
  if (refusedAsSuspended(error)) return false;
  if (error) {
    showToast(`紀錄已儲存，但分享失敗：${friendlyError(error.message)}`, "error");
    return false;
  }
  if (!auto) showToast("已分享到社群動態", "success");
  await loadFeed();
  return true;
}
// 一次加好幾個時會在同一毫秒建立，編號要避開已經有的
function newHabitId() {
  let time = Date.now();
  while (appData.habits.some((habit) => habit.id === `habit-${time}`)) time += 1;
  return `habit-${time}`;
}
// 已經有同名的習慣：名稱加上對方暱稱，例如「走路 15 分鐘（小米）」，再重複就加數字，最多 60 字。
// 這個名稱只有自己看得到，sharedAs 記下共同習慣的原名（publicHabitName）
function privateHabitName(name, nickname, groupId) {
  const original = String(name || "").trim().slice(0, 60);
  if (!hasHabitNamed(original)) return {};
  const who = Array.from(String(nickname || "").trim()).slice(0, 20).join("");
  for (let number = who ? 1 : 2; ; number += 1) {
    const note = [who, number > 1 ? number : ""].filter(Boolean).join(" ");
    const suffix = !who || settings.language === "en" ? ` (${note})` : `（${note}）`;
    const letters = Array.from(original);
    while (letters.join("").length + suffix.length > 60) letters.pop();
    const label = letters.join("").trimEnd() + suffix;
    if (!hasHabitNamed(label)) return { name: label, sharedAs: { name: original, label, group: groupId } };
  }
}
// 只放進清單，不存檔也不重畫；都加好之後呼叫 afterHabitsCreated
function habitFromTemplate(source, extra = {}) {
  const frequencyType = ["daily", "weekly", "custom"].includes(source.frequencyType) ? source.frequencyType : "custom";
  const habit = {
    id: newHabitId(),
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
    symbol: habitSymbol(source),
    createdAt: currentDateKey(),
    done: false,
    ...extra
  };
  appData.habits.push(habit);
  return habit;
}
function afterHabitsCreated() {
  persistCurrentData();
  renderHabitViews();
  renderCalendar();
  applyProfile();
}
function createHabitFromTemplate(source, extra) {
  const habit = habitFromTemplate(source, extra);
  afterHabitsCreated();
  return habit;
}
// 資料庫還沒更新，沒有這個功能
function missingInDatabase(error) {
  return /schema cache|does not exist|could not find/i.test(error?.message || "");
}
// 建立、加入共同習慣失敗時的說法：帳號停用、次數用完都不是網路問題
function groupFailureText(error, networkText) {
  if (refusedAsSuspended(error, { toast: false })) return SUSPENDED_TEXT;
  if (!isRateLimitError(error)) return networkText;
  return /次數已經用完/.test(error.message || "") ? "今天的次數已經用完，明天再繼續。" : "動作太快了，請稍後再試。";
}
function joinFailureText(error) {
  return groupFailureText(error, "沒有加入成功，請確認網路後再試一次。");
}
// linkId：已經看過說明、同意接上的習慣；onJoined：加入成功後要做的事（中間可能先停下來確認）；
// onFailed：沒加入成功時怎麼告訴使用者，沒給就用提示；original：已經查到的共同習慣內容
async function joinHabitFromPost(post, { linkId = "", original = null, onJoined, onFailed = (message) => showToast(message, "error") } = {}) {
  if (!post?.habit?.name || stopIfSuspended()) return;
  const groupId = isGroupId(post.habit.group_id) ? post.habit.group_id : null;
  const alreadyIn = () => {
    if (!groupId || !appData.habits.some((habit) => habit.groupId === groupId)) return false;
    showToast("你已經在這個共同習慣裡了。");
    return true;
  };
  if (alreadyIn()) return;
  let source = original || post.habit;
  let memberCount = post.group_member_count;
  if (groupId && post.id && !original) {
    // 貼文上是發文的人自己取的名稱，加入後用的是共同習慣的原名：先查原名，同名檢查才會準
    const { data, error } = await supabaseClient.rpc("get_habitly_group", { target_group: groupId, since: groupWindowStart() });
    if (error && !missingInDatabase(error)) {
      console.warn("無法查詢共同習慣：", error.message);
      onFailed(joinFailureText(error));
      return;
    }
    if (alreadyIn()) return;
    if (data?.habit?.name) source = { symbol: post.habit.symbol, ...data.habit };
    memberCount = data?.member_count ?? memberCount;
  }
  if (!groupId && hasHabitNamed(source.name)) {
    showToast("你已經有這個習慣了。");
    return;
  }
  const sameName = groupId ? habitToLink(source.name, groupId) : null;
  // 會接上同名的習慣：以前的完成日期也會公開，看過說明、按了確認才加入
  if (sameName && sameName.id !== linkId) {
    openJoinInvite({ id: groupId, habit: source, member_count: memberCount }, post.handle, {
      onConfirm: (confirmedId, onConfirmFailed) => joinHabitFromPost(post, { linkId: confirmedId, original: source, onJoined, onFailed: onConfirmFailed })
    });
    return;
  }
  let template = source;
  let joinedGroup = false;
  let copiedNote = "";
  if (groupId) {
    const { data, error } = await supabaseClient.rpc("join_habitly_group", { target_group: groupId });
    if (error) {
      console.warn("無法加入共同習慣：", error.message);
      // 共同習慣已不存在、額滿，或資料庫還沒更新：再試也沒用，沒有同名習慣時退回只複製習慣
      const closed = /找不到這個共同習慣|這個共同習慣的人數已滿/.exec(error.message || "")?.[0];
      const unavailable = closed || missingInDatabase(error);
      if (hasHabitNamed(source.name) || sameName || !unavailable) {
        onFailed(closed ? `${closed}。` : joinFailureText(error));
        return;
      }
      // 只複製了習慣，沒有加入共同習慣：老實說明原因
      if (closed) copiedNote = closed.includes("已滿") ? "人數已滿，先加到你自己的習慣" : "這個共同習慣已經不在了，先加到你自己的習慣";
    } else {
      joinedGroup = true;
      // 舊的共同習慣範本沒有圖示時，沿用貼文上的圖示
      if (data?.name) template = { symbol: source.symbol, ...data };
    }
  }
  // 等的時候，別的裝置可能已經加入同一個，或刪掉了要接上的習慣：先看最新的資料再決定
  if (joinedGroup) await Promise.race([pullRemoteData(), wait(3000)]);
  let habit = joinedGroup ? appData.habits.find((item) => item.groupId === groupId) : null;
  const already = Boolean(habit);
  const linked = already || !sameName ? null : appData.habits.find((item) => item.id === sameName.id && !item.groupId) || null;
  if (linked) {
    // 已經有同名的習慣：直接把它接上共同習慣，過去的打卡也一起算
    linked.groupId = groupId;
    persistCurrentData();
    habit = linked;
    queueGroupSync(habit);
  } else if (!already) {
    // 同名的習慣已經屬於另一個共同習慣：另外新增一個，名稱加上對方暱稱
    habit = createHabitFromTemplate(template, { joinedFrom: post.handle || "", ...(joinedGroup ? { groupId, ...privateHabitName(template.name, post.name || post.handle, groupId) } : {}) });
  }
  if (joinedGroup) {
    post.group_joined = true;
    if (!already) post.group_member_count = (Number(post.group_member_count) || 0) + 1;
    refreshGroupsSoon();
  }
  renderHabitViews();
  renderFeed();
  // 額滿或已不存在、只複製了習慣，就不通知發文的人
  if (supabaseEnabled && supabaseUser && post.id && !copiedNote && !already) {
    supabaseClient.rpc("notify_habitly_join", { target_post: post.id }).then(({ error }) => {
      if (error) console.warn("無法通知貼文作者：", error.message);
    });
  }
  if (copiedNote) showToast(copiedNote);
  else if (already) showToast("你已經在這個共同習慣裡了。");
  else showToast(linked
    ? `已把你的「${habit.name}」接上共同習慣，和大家一起養成！`
    : joinedGroup ? `已加入「${habit.name}」共同習慣，一起加油！` : `已把「${habit.name}」加入你的習慣，一起加油！`, "success");
  onJoined?.(habit);
  return habit;
}
function postIsOlder(post, than) {
  const a = Date.parse(post.created_at);
  const b = Date.parse(than.created_at);
  return a < b || (a === b && String(post.id) < String(than.id));
}
async function loadFeed() {
  if (!supabaseEnabled || !supabaseUser) {
    renderFeed();
    updateFeedMore();
    return;
  }
  const request = ++feedRequest;
  const { stale } = feedState;
  const wasDone = !stale && feedState.done && feedState.posts.length > 0;
  feedState.loading = true;
  feedState.error = "";
  renderFeed();
  const count = Math.min(FEED_REFRESH_MAX, Math.max(FEED_PAGE, feedState.posts.length));
  const { data, error } = await supabaseClient.rpc("get_habitly_feed_page", { max_count: count });
  if (request !== feedRequest) return;
  feedState.loading = false;
  feedState.loadingMore = false;
  if (error) {
    console.warn("無法載入社群動態：", error.message);
    // 已經有動態時留著舊的，不要因為一時沒網路就整頁換成錯誤訊息
    if (!feedState.posts.length) feedState.error = friendlyError(error.message);
  } else {
    const fresh = rows(data);
    const oldest = fresh[fresh.length - 1];
    const freshIds = new Set(fresh.map((post) => post.id));
    // 已經往下載過的更舊貼文接在後面，畫面不會因為重新整理又縮回前 20 則
    const received = Array.isArray(data) ? data.length : 0;
    const older = stale || received < count || !oldest ? [] : feedState.posts.filter((post) => !freshIds.has(post.id) && postIsOlder(post, oldest));
    feedState.posts = fresh.concat(older);
    feedState.done = received < count || wasDone;
    if (stale) feedState.stale = false;
  }
  renderFeed();
  updateFeedMore();
  return !error;
}
// 離開一分鐘以上再回來：動態和夥伴的進度自動更新。正在往下看的話先不動，免得貼文突然跳走
let hiddenSince = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    hiddenSince = Date.now();
    return;
  }
  if (!supabaseUser || !hiddenSince || Date.now() - hiddenSince < 60000) return;
  loadAccountStatus();
  loadGroups();
  if (currentViewId !== "community" || window.scrollY < 200) loadFeed();
});
// 手機在社群頁最上面往下拉，放手就更新
const PULL_REFRESH_DISTANCE = 64;
const communityView = document.getElementById("community");
const pullRefresh = document.createElement("div");
pullRefresh.className = "pull-refresh";
pullRefresh.setAttribute("aria-hidden", "true");
pullRefresh.innerHTML = '<svg class="icon-svg" viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20.5 3v4.5H16"/></svg>';
communityView.prepend(pullRefresh);
let pull = null;
let pullLoading = false;
function setPull(distance) {
  pullRefresh.style.height = `${distance}px`;
  pullRefresh.style.setProperty("--pull", String(Math.min(1, distance / PULL_REFRESH_DISTANCE)));
}
async function refreshCommunity() {
  if (pullLoading) return;
  pullLoading = true;
  pullRefresh.classList.add("loading");
  setPull(52);
  const [ok] = await Promise.all([loadFeed(), loadSocialState(), loadGroups(), loadNotifications(), new Promise((resolve) => setTimeout(resolve, 500))]).catch(() => [false]);
  pullLoading = false;
  pullRefresh.classList.remove("loading");
  setPull(0);
  if (ok === false) showToast("動態更新失敗，請檢查網路後再試一次。", "error");
}
communityView.addEventListener("touchstart", (event) => {
  pull = null;
  if (pullLoading || !supabaseUser || event.touches.length !== 1 || window.scrollY > 0) return;
  if (event.target.closest("input,textarea")) return;
  pull = { x: event.touches[0].clientX, y: event.touches[0].clientY, active: false, distance: 0 };
}, { passive: true });
communityView.addEventListener("touchmove", (event) => {
  if (!pull) return;
  const dx = event.touches[0].clientX - pull.x;
  const dy = event.touches[0].clientY - pull.y;
  if (!pull.active) {
    if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
    if (dy <= Math.abs(dx) || event.touches.length !== 1 || window.scrollY > 0) {
      pull = null;
      return;
    }
    pull.active = true;
    pullRefresh.classList.add("pulling");
  }
  if (event.cancelable) event.preventDefault();
  // 越拉越緊
  pull.distance = Math.min(96, Math.max(0, dy) * 0.5);
  setPull(pull.distance);
}, { passive: false });
const endPull = (event) => {
  const distance = pull?.active ? pull.distance : 0;
  const active = Boolean(pull?.active);
  pull = null;
  if (!active) return;
  pullRefresh.classList.remove("pulling");
  if (event.type === "touchend" && distance >= PULL_REFRESH_DISTANCE) refreshCommunity();
  else setPull(0);
};
communityView.addEventListener("touchend", endPull);
communityView.addEventListener("touchcancel", endPull);
let feedMorePromise = null;
function loadMoreFeed() {
  if (feedMorePromise) return feedMorePromise;
  if (!supabaseEnabled || !supabaseUser || feedState.loading || feedState.done || feedState.error || !feedState.posts.length) return Promise.resolve();
  feedMorePromise = fetchMoreFeed().finally(() => {
    feedMorePromise = null;
  });
  return feedMorePromise;
}
async function fetchMoreFeed() {
  const request = feedRequest;
  const last = feedState.posts[feedState.posts.length - 1];
  feedState.loadingMore = true;
  setBusy(feedMoreButton, true);
  const { data, error } = await supabaseClient.rpc("get_habitly_feed_page", { max_count: FEED_PAGE, before_at: last.created_at, before_id: last.id });
  setBusy(feedMoreButton, false);
  feedState.loadingMore = false;
  if (request !== feedRequest) return;
  if (error) {
    showToast(`更多動態載入失敗：${friendlyError(error.message)}`, "error");
    return;
  }
  const page = rows(data);
  const known = new Set(feedState.posts.map((post) => post.id));
  feedState.posts = feedState.posts.concat(page.filter((post) => !known.has(post.id)));
  if (!Array.isArray(data) || data.length < FEED_PAGE || !page.length) feedState.done = true;
  renderFeed();
  updateFeedMore();
}
function updateFeedMore() {
  const ready = Boolean(supabaseEnabled && supabaseUser) && !feedState.error && feedState.posts.length > 0;
  feedMoreButton.hidden = !ready || feedState.done;
  if (feedEnd) feedEnd.hidden = !ready || !feedState.done || feedState.posts.length < 6;
}
feedMoreButton.addEventListener("click", () => loadMoreFeed());
// 滑到接近底部就自動載入下一頁（按鈕還在，沒自動載入時也能手動按）
if ("IntersectionObserver" in window) {
  new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting) && !feedMoreButton.hidden) loadMoreFeed();
  }, { rootMargin: "0px 0px 600px 0px" }).observe(feedMoreButton);
}
feedList.addEventListener("input", (event) => {
  if (event.target.matches(".comment-input")) commentState.drafts.set(event.target.dataset.postId, event.target.value);
  if (event.target.matches(".edit-input")) editState.draft = event.target.value;
});
feedList.addEventListener("keydown", (event) => {
  if (!event.target.matches(".edit-input")) return;
  if (event.key === "Escape") {
    event.preventDefault();
    cancelEdit();
  } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    event.target.form?.requestSubmit();
  }
});
// ───────────── 編輯貼文和留言 ─────────────
// 一次只編輯一則：在原本文字的位置換成編輯框；動態重新整理時編輯框和打到一半的字都會留著
const editState = { kind: "", id: "", postId: "", draft: "", saving: false };
function isEditing(kind, id) {
  return editState.kind === kind && editState.id === id;
}
function editFormHtml(kind, id, postId) {
  const saving = editState.saving;
  const label = kind === "post" ? "編輯貼文" : "編輯留言";
  return `<form class="edit-form edit-form-${kind}" data-edit-kind="${kind}" data-edit-id="${escapeHtml(id)}" data-post-id="${escapeHtml(postId)}"><textarea class="edit-input" maxlength="${kind === "post" ? 500 : 300}" rows="${kind === "post" ? 4 : 2}" aria-label="${label}"${saving ? " readonly" : ""}>${escapeHtml(editState.draft)}</textarea><div class="edit-actions"><button class="secondary-btn small-btn edit-cancel" type="button"${saving ? " disabled" : ""}>取消</button><button class="primary-btn small-btn" type="submit"${saving ? " disabled" : ""}>儲存</button></div></form>`;
}
function findEditTarget(kind, id, postId) {
  if (kind === "post") return feedState.posts.find((post) => post.id === id) || null;
  return commentState.data.get(postId)?.items.find((comment) => comment.id === id) || null;
}
function rerenderEdit(kind, postId) {
  if (kind === "post") {
    invalidateFeedHtml();
    renderFeed();
  } else if (kind === "comment") {
    updatePostComments(postId);
  }
}
function focusEditInput() {
  const input = feedList.querySelector(".edit-input");
  if (!input) return;
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}
function clearEditState() {
  Object.assign(editState, { kind: "", id: "", postId: "", draft: "", saving: false });
}
function startEdit(kind, id, postId) {
  if (editState.saving || stopIfSuspended()) return;
  const target = findEditTarget(kind, id, postId);
  if (!target) return;
  const previous = { kind: editState.kind, postId: editState.postId };
  Object.assign(editState, { kind, id, postId, draft: target.body || "", saving: false });
  if (previous.kind && (previous.kind !== kind || previous.postId !== postId)) rerenderEdit(previous.kind, previous.postId);
  rerenderEdit(kind, postId);
  focusEditInput();
}
function cancelEdit() {
  if (!editState.kind || editState.saving) return;
  const { kind, postId } = editState;
  clearEditState();
  rerenderEdit(kind, postId);
}
function setEditFormBusy(busy) {
  const form = feedList.querySelector(".edit-form");
  if (!form) return;
  invalidateFeedHtml();
  form.querySelector(".edit-input").readOnly = busy;
  form.querySelectorAll("button").forEach((button) => { button.disabled = busy; });
  setBusy(form.querySelector('button[type="submit"]'), busy);
}
feedList.addEventListener("submit", async (event) => {
  if (!event.target.closest(".edit-form")) return;
  event.preventDefault();
  if (!supabaseEnabled || !supabaseUser || !editState.kind || editState.saving) return;
  const { kind, id, postId } = editState;
  const target = findEditTarget(kind, id, postId);
  const body = editState.draft.trim();
  if (!target || body === (target.body || "").trim()) {
    cancelEdit();
    return;
  }
  if (!body && (kind === "comment" || !target.image_path)) {
    showToast(kind === "post" ? "貼文內容不能空白" : "留言內容不能空白", "error");
    focusEditInput();
    return;
  }
  editState.saving = true;
  setEditFormBusy(true);
  const { data, error } = kind === "post"
    ? await supabaseClient.rpc("edit_habitly_post", { target_post: id, new_body: body })
    : await supabaseClient.rpc("edit_habitly_comment", { target_comment: id, new_body: body });
  if (error) {
    editState.saving = false;
    setEditFormBusy(false);
    if (refusedAsSuspended(error)) return;
    showToast(`儲存失敗：${friendlyError(error.message)}`, "error");
    focusEditInput();
    return;
  }
  // 儲存期間動態可能重新載入過：改現在清單裡的那一則
  const current = findEditTarget(kind, id, postId) || target;
  current.body = typeof data?.body === "string" ? data.body : body;
  current.edited_at = data?.edited_at || new Date().toISOString();
  clearEditState();
  rerenderEdit(kind, postId);
  if (kind === "post") renderOverviewFeed();
  showToast(kind === "post" ? "已更新貼文" : "已更新留言", "success");
});
function setCommentFormBusy(postId, busy) {
  const form = feedList.querySelector(`.comment-form[data-post-id="${CSS.escape(postId)}"]`);
  if (!form) return;
  form.querySelector(".comment-input").readOnly = busy;
  form.querySelector("button").disabled = busy;
}
feedList.addEventListener("submit", async (event) => {
  const form = event.target.closest(".comment-form");
  if (!form) return;
  event.preventDefault();
  if (!supabaseEnabled || !supabaseUser) return;
  const postId = form.dataset.postId;
  const input = form.querySelector(".comment-input");
  const body = input.value.trim();
  if (!body) {
    input.focus();
    return;
  }
  if (commentSending.has(postId)) return;
  commentSending.add(postId);
  invalidateFeedHtml();
  // 用唯讀而不是停用：送出時輸入框不會失去焦點，手機鍵盤也不會收起來，可以接著留下一則
  setCommentFormBusy(postId, true);
  let error = null;
  try {
    ({ error } = await supabaseClient.from("habitly_post_comments").insert({ post_id: postId, user_id: supabaseUser.id, body: body.slice(0, 300) }));
  } catch (requestError) {
    error = requestError;
  } finally {
    commentSending.delete(postId);
    setCommentFormBusy(postId, false);
  }
  if (refusedAsSuspended(error)) return;
  if (error) {
    showToast(`留言失敗：${postActionError(error)}`, "error");
    return;
  }
  commentState.drafts.delete(postId);
  // 送出期間動態可能重畫過：清空現在畫面上的那個輸入框
  const currentInput = feedList.querySelector(`.comment-input[data-post-id="${CSS.escape(postId)}"]`);
  if (currentInput) currentInput.value = "";
  await loadComments(postId);
  // 剛留的那則（排在最後）滑進來
  const article = feedList.querySelector(`.post[data-post="${CSS.escape(postId)}"]`);
  slideIn(article?.querySelector(".comment-list .comment:last-child"), { dy: 6, duration: 280 });
});
const likePending = new Set();
feedList.addEventListener("click", async (event) => {
  if (!supabaseEnabled || !supabaseUser) return;
  const userLink = event.target.closest("[data-user-handle]");
  if (userLink) {
    openUserProfile(userLink.dataset.userHandle);
    return;
  }
  const commentToggle = event.target.closest(".comment-toggle[data-post-id]");
  if (commentToggle) {
    const postId = commentToggle.dataset.postId;
    if (commentState.open.has(postId)) {
      commentState.open.delete(postId);
      if (editState.kind === "comment" && editState.postId === postId && !editState.saving) clearEditState();
      updatePostComments(postId);
    } else {
      openComments(postId, true);
    }
    return;
  }
  const cheer = event.target.closest("[data-cheer]");
  if (cheer) {
    const form = cheer.closest(".post-comments").querySelector(".comment-form");
    const input = form.querySelector(".comment-input");
    if (input.readOnly) return;
    input.value = cheer.textContent;
    commentState.drafts.set(input.dataset.postId, input.value);
    popElement(form.querySelector(".primary-btn"), 1.08);
    return;
  }
  const moreButton = event.target.closest(".post-more[data-post-id]");
  if (moreButton) {
    openPostMenu(moreButton);
    return;
  }
  if (event.target.closest(".edit-cancel")) {
    cancelEdit();
    return;
  }
  const joinButton = event.target.closest(".join-habit[data-post-id]");
  if (joinButton) {
    if (joinButton.disabled) return;
    invalidateFeedHtml();
    joinButton.disabled = true;
    joinButton.textContent = "加入中…";
    joinHabitFromPost(feedState.posts.find((item) => item.id === joinButton.dataset.postId)).finally(() => renderFeed());
    return;
  }
  const groupButton = event.target.closest(".open-group[data-group-id]");
  if (groupButton) {
    openGroupModal(groupButton.dataset.groupId);
    return;
  }
  const likeButton = event.target.closest(".like-btn[data-post-id]");
  if (likeButton) {
    const post = feedState.posts.find((item) => item.id === likeButton.dataset.postId);
    // 停用時只能收回以前按的讚
    if (!post || likePending.has(post.id) || (!post.liked && stopIfSuspended())) return;
    // 先在畫面上換好（愛心彈一下），再送到伺服器；送出中再點不會重複送
    likePending.add(post.id);
    const wasLiked = Boolean(post.liked);
    post.liked = !wasLiked;
    post.like_count = Math.max(0, (Number(post.like_count) || 0) + (wasLiked ? -1 : 1));
    updateLikeButton(post, { pop: !wasLiked });
    let error = null;
    try {
      ({ error } = wasLiked
        ? await supabaseClient.from("habitly_post_likes").delete().eq("post_id", post.id).eq("user_id", supabaseUser.id)
        : await supabaseClient.from("habitly_post_likes").insert({ post_id: post.id, user_id: supabaseUser.id }));
    } catch (requestError) {
      error = requestError;
    } finally {
      likePending.delete(post.id);
    }
    // 在別的裝置已經按過讚了：結果一樣，不算失敗
    if (error?.code === "23505") error = null;
    if (error) {
      post.liked = wasLiked;
      post.like_count = Math.max(0, (Number(post.like_count) || 0) + (wasLiked ? 1 : -1));
      updateLikeButton(post);
      if (refusedAsSuspended(error)) return;
      showToast(`按讚失敗：${postActionError(error)}`, "error");
    }
    return;
  }
});
async function deletePost(postId) {
  if (!window.confirm("確定要刪除這則貼文嗎？")) return;
  const { data, error } = await supabaseClient.from("habitly_posts").delete().eq("id", postId).eq("user_id", supabaseUser.id).select("id");
  if (error || !data?.length) {
    showToast(`刪除失敗：${error ? friendlyError(error.message) : "找不到這則貼文，可能已經刪除了。"}`, "error");
    return;
  }
  const removed = feedState.posts.find((item) => item.id === postId);
  if (removed?.image_path) supabaseClient.storage.from(POST_IMAGE_BUCKET).remove([removed.image_path]);
  feedState.posts = feedState.posts.filter((item) => item.id !== postId);
  // 貼文先淡出、高度收起來，下面的貼文順順地往上補；只拿掉這一則，其他貼文和照片不用重畫
  const article = feedList.querySelector(`.post[data-post="${CSS.escape(postId)}"]`);
  invalidateFeedHtml();
  const collapse = article ? collapseElement(article) : null;
  if (collapse) await collapse.finished.catch(() => {});
  if (article?.isConnected && feedState.posts.length) {
    article.remove();
    renderOverviewFeed();
  } else {
    renderFeed();
  }
  showToast("已刪除貼文", "success");
}
async function deleteComment(commentId, postId) {
  if (!window.confirm("確定要刪除這則留言嗎？")) return;
  // 用伺服器函式刪：貼文主人直接讀資料表看不到別人的留言，會刪到 0 筆
  const { error } = await supabaseClient.rpc("delete_habitly_comment", { target_comment: commentId });
  if (error) {
    showToast(`刪除失敗：${friendlyError(error.message)}`, "error");
    return;
  }
  await loadComments(postId);
}
// 貼文和留言右邊「⋯」的選單：自己的可以編輯、刪除；別人的可以檢舉、封鎖；貼文主人也能刪別人的留言
// 選單放在 body 裡（不在動態列表裡），動態重新整理時不會被一起換掉
const postMenu = document.createElement("div");
postMenu.className = "post-menu";
postMenu.setAttribute("role", "menu");
postMenu.hidden = true;
document.body.appendChild(postMenu);
const postMenuState = { postId: "", commentId: "", button: null };
function openPostMenu(button) {
  if (!postMenu.hidden && postMenuState.button === button) {
    closePostMenu();
    return;
  }
  closePostMenu();
  const post = feedState.posts.find((item) => item.id === button.dataset.postId);
  const comment = button.dataset.commentId ? findComment(button.dataset.postId, button.dataset.commentId) : null;
  if (!post || (button.dataset.commentId && !comment)) return;
  const handle = cleanHandle(post.handle);
  let items;
  const canEdit = !accountSuspended();
  if (comment) {
    items = [
      ...(comment.is_mine ? (canEdit ? [["edit", "編輯留言"]] : []) : [["report", "檢舉留言", true]]),
      ...(comment.can_delete ? [["delete", "刪除留言", true]] : [])
    ];
  } else if (post.is_mine) items = [...(canEdit ? [["edit", "編輯貼文"]] : []), ["delete", "刪除貼文", true]];
  else items = [["report", "檢舉貼文", true], ...(handle ? [["block", `封鎖 @${handle}`, true]] : [])];
  postMenu.innerHTML = items.map(([action, label, danger]) => `<button type="button" role="menuitem" tabindex="-1" class="${danger ? "danger" : ""}" data-post-action="${action}">${escapeHtml(label)}</button>`).join("");
  Object.assign(postMenuState, { postId: post.id, commentId: comment?.id || "", button });
  postMenu.hidden = false;
  // 靠齊按鈕右邊；下面放不下就往上開
  const rect = button.getBoundingClientRect();
  const height = postMenu.offsetHeight;
  const up = rect.bottom + height + 12 > window.innerHeight && rect.top - height - 6 > 0;
  postMenu.style.top = `${up ? rect.top - height - 6 : rect.bottom + 6}px`;
  postMenu.style.left = `${Math.max(8, Math.min(rect.right, document.documentElement.clientWidth - 8) - postMenu.offsetWidth)}px`;
  postMenu.classList.toggle("up", up);
  button.setAttribute("aria-expanded", "true");
  postMenu.querySelector("button").focus({ preventScroll: true });
}
function closePostMenu({ refocus = false } = {}) {
  if (postMenu.hidden) return;
  postMenu.hidden = true;
  const { button } = postMenuState;
  button?.setAttribute("aria-expanded", "false");
  if (refocus && button?.isConnected) button.focus({ preventScroll: true });
  Object.assign(postMenuState, { postId: "", commentId: "", button: null });
}
function findComment(postId, commentId) {
  return commentState.data.get(postId)?.items.find((item) => item.id === commentId) || null;
}
postMenu.addEventListener("click", async (event) => {
  const item = event.target.closest("[data-post-action]");
  if (!item) return;
  const post = feedState.posts.find((entry) => entry.id === postMenuState.postId);
  const { commentId } = postMenuState;
  const comment = commentId ? findComment(post?.id, commentId) : null;
  const opener = postMenuState.button;
  closePostMenu();
  if (!post || (commentId && !comment)) return;
  const action = item.dataset.postAction;
  if (comment) {
    if (action === "edit") startEdit("comment", comment.id, post.id);
    else if (action === "delete") deleteComment(comment.id, post.id);
    else if (action === "report") openReportModal({ kind: "comment", id: comment.id, handle: comment.handle, postId: post.id, opener });
    return;
  }
  if (action === "edit") startEdit("post", post.id, post.id);
  else if (action === "delete") deletePost(post.id);
  else if (action === "report") openReportModal({ kind: "post", id: post.id, handle: post.handle, opener });
  else if (action === "block") {
    const handle = cleanHandle(post.handle);
    if (!window.confirm(`要封鎖 @${handle} 嗎？\n你們會看不到彼此的貼文和個人頁，也會取消追蹤。對方不會收到通知。`)) return;
    if (await blockUser(handle)) showToast("已封鎖這個人", "success");
  }
});
postMenu.addEventListener("keydown", (event) => {
  const items = [...postMenu.querySelectorAll("button")];
  const index = items.indexOf(document.activeElement);
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    closePostMenu({ refocus: true });
  } else if (event.key === "Tab") {
    closePostMenu({ refocus: true });
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
  }
});
document.addEventListener("pointerdown", (event) => {
  if (!postMenu.hidden && !postMenu.contains(event.target) && !postMenuState.button?.contains(event.target)) closePostMenu();
}, true);
window.addEventListener("scroll", () => closePostMenu(), { passive: true });
window.addEventListener("resize", () => closePostMenu());
// ───────────── 設定 → 寫給我們 ─────────────
// 邊打邊把草稿存在這台裝置，每個帳號各存各的。送出成功或自己登出就刪掉；7 天沒再改，下次打開 Habitly 時刪掉
const FEEDBACK_DRAFT_PREFIX = "habitly-feedback-draft:";
const FEEDBACK_DRAFT_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const FEEDBACK_MAX_LENGTH = 1000;
const FEEDBACK_TIMEOUT = 15 * 1000;
const FEEDBACK_FAILED = "沒送出去，你寫的還在。再試一次吧。";
const FEEDBACK_REPLIES = {
  too_short: "多寫一點點，我們才看得懂。",
  too_fast: "寫得好快！過幾分鐘再送。",
  daily_limit: "今天的 5 則用完了，明天再跟我們說！"
};
const feedbackModal = document.getElementById("feedback-modal");
const feedbackBody = document.getElementById("feedback-body");
const feedbackReply = document.getElementById("feedback-reply");
// attempt：上次送的編號、內容和勾選。內容一樣就沿用編號，第一次其實已經存好時才不會變成兩則
// stored：草稿有沒有寫進這台裝置；空間滿了就只留在這個分頁
// replyChosen：打開 App 之後自己按過「可以回覆我」。重新整理會變回不勾，那不算改過勾選
const feedbackState = { userId: "", canReply: false, replyChosen: false, attempt: null, stored: true, sending: false, error: "" };
// 資料庫只收標準格式的編號；舊瀏覽器沒有 randomUUID 時自己組
function newFeedbackId() {
  if (window.crypto.randomUUID) return window.crypto.randomUUID();
  const hex = [...window.crypto.getRandomValues(new Uint8Array(16))].map((byte, index) => (index === 6 ? (byte & 15) | 64 : index === 8 ? (byte & 63) | 128 : byte).toString(16).padStart(2, "0")).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}
function removeFeedbackDraft(userId) {
  localStorage.removeItem(FEEDBACK_DRAFT_PREFIX + userId);
}
function readFeedbackDraft(userId) {
  const draft = readStoredJson(FEEDBACK_DRAFT_PREFIX + userId);
  return typeof draft?.body === "string" && Math.abs(Date.now() - Number(draft.at)) < FEEDBACK_DRAFT_MAX_AGE ? draft : null;
}
function saveFeedbackDraft() {
  if (!supabaseUser || sessionEnding) return;
  const key = FEEDBACK_DRAFT_PREFIX + supabaseUser.id;
  try {
    if (feedbackBody.value) localStorage.setItem(key, JSON.stringify({ body: feedbackBody.value, at: Date.now(), attempt: feedbackState.attempt }));
    else localStorage.removeItem(key);
    feedbackState.stored = true;
  } catch {
    feedbackState.stored = false;
  }
}
Object.keys(localStorage).filter((key) => key.startsWith(FEEDBACK_DRAFT_PREFIX)).forEach((key) => {
  const userId = key.slice(FEEDBACK_DRAFT_PREFIX.length);
  if (!readFeedbackDraft(userId)) removeFeedbackDraft(userId);
});
// 字數和資料庫的算法一樣：一個表情符號算 1 個字（用好幾個符號拼起來的，例如全家福，每個符號各算 1 個）
function feedbackLength() {
  return [...feedbackBody.value].length;
}
// 超過上限時，拿掉剛打進去或貼上的最後幾個字，不會把表情符號切成一半
function limitFeedbackLength() {
  const over = feedbackLength() - FEEDBACK_MAX_LENGTH;
  if (over <= 0) return;
  const caret = feedbackBody.selectionEnd;
  const before = [...feedbackBody.value.slice(0, caret)].slice(0, -over).join("");
  feedbackBody.value = before + feedbackBody.value.slice(caret);
  feedbackBody.setSelectionRange(before.length, before.length);
}
function renderFeedback() {
  const { sending, canReply, error } = feedbackState;
  const user = accountSecurity.user || supabaseUser;
  // 舊帳號的系統 Email 收不到信，當成沒有 Email
  const hasEmail = accountHasRealEmail(user);
  feedbackBody.readOnly = sending;
  feedbackReply.disabled = sending || !hasEmail;
  feedbackReply.checked = hasEmail && canReply;
  document.getElementById("feedback-reply-hint").textContent = !hasEmail ? "想收到回覆，先到設定補上 Email" : canReply ? `會附上你的 Email：${user.email}` : "";
  const left = FEEDBACK_MAX_LENGTH - feedbackLength();
  document.getElementById("feedback-count").textContent = left <= 100 ? `還可以寫 ${Math.max(0, left)} 字` : "";
  document.getElementById("feedback-error").textContent = error;
  const button = document.getElementById("submit-feedback");
  button.disabled = sending;
  button.setAttribute("aria-busy", sending ? "true" : "false");
  button.textContent = sending ? "送出中…" : "送出";
}
function openFeedback() {
  const userId = supabaseUser?.id || "";
  if (!feedbackState.sending) {
    if (feedbackState.userId !== userId) Object.assign(feedbackState, { userId, canReply: false, replyChosen: false, attempt: null, stored: true });
    if (feedbackState.stored) {
      const draft = readFeedbackDraft(userId);
      feedbackBody.value = draft?.body || "";
      feedbackState.attempt = draft?.attempt || null;
    }
    feedbackState.error = "";
  }
  renderFeedback();
  feedbackModal.classList.add("open");
  if (canAutoFocus()) feedbackBody.focus({ preventScroll: true });
}
function closeFeedback() {
  // 送出時按鈕不能按，鍵盤的位置會跑掉（變成 body）：關掉後一樣放回「寫給我們」
  const active = document.activeElement;
  const restoreFocus = !active || active === document.body || feedbackModal.contains(active);
  feedbackModal.classList.remove("open");
  if (restoreFocus) document.getElementById("open-feedback").focus({ preventScroll: true });
}
// 自動附上的資訊：只有這幾項，不附完整的瀏覽器識別文字
function feedbackContext() {
  const agent = navigator.userAgent;
  const kind = inAppBrowserKind();
  const device = isIOSDevice() ? (/iPhone|iPod/.test(agent) ? "iphone" : "ipad") : isAndroidDevice() ? "android" : "computer";
  const browser = kind === "line" ? "line"
    : /Barcelona/i.test(agent) ? "threads"
    : /Instagram/i.test(agent) ? "instagram"
    : /FBAN|FBAV|FB_IAB/i.test(agent) ? "facebook"
    : kind || /OPR\/|OPiOS|GSA\/|DuckDuckGo/i.test(agent) ? "other"
    : /SamsungBrowser/i.test(agent) ? "samsung"
    : /Edg(e|A|iOS)?\//.test(agent) ? "edge"
    : /Firefox|FxiOS/.test(agent) ? "firefox"
    : /Chrome|CriOS/.test(agent) ? "chrome"
    // iPhone 從主畫面打開時沒有「Safari/」這幾個字
    : /Safari\//.test(agent) || (isIOSDevice() && runningStandalone()) ? "safari" : "other";
  return { app_version: APP_VERSION, device, browser, standalone: runningStandalone(), language: settings.language === "en" ? "en" : "zh" };
}
function feedbackProblem(error) {
  if (isNetworkError(error)) return "連不上網路，你寫的還在。連上後再送一次。";
  // 沒有登入資訊時，伺服器回的是「沒有權限」
  if (["PGRST301", "PGRST302", "PGRST303", "42501"].includes(error?.code) || /\bjwt\b/i.test(error?.message || "")) return "登入過期了，你寫的還在。重新登入再送。";
  console.warn("意見沒有送出：", error?.message || error);
  return FEEDBACK_FAILED;
}
async function sendFeedback() {
  if (feedbackState.sending) return;
  const body = feedbackBody.value.trim();
  if ([...body].length < 2) {
    feedbackState.error = FEEDBACK_REPLIES.too_short;
    renderFeedback();
    feedbackBody.focus({ preventScroll: true });
    return;
  }
  const userId = supabaseUser?.id;
  if (!userId) {
    feedbackState.error = FEEDBACK_FAILED;
    renderFeedback();
    return;
  }
  const canReply = feedbackReply.checked;
  const last = feedbackState.attempt;
  // 改過內容或勾選就是新的一則：沿用舊編號的話，伺服器會以為已經收過，改的部分就不見了
  const changed = last?.body !== body || (last.canReply !== canReply && feedbackState.replyChosen);
  feedbackState.attempt = { id: changed ? newFeedbackId() : last.id, body, canReply };
  // 送出前先記下編號：沒等到回應就重新整理，再送也是同一則
  saveFeedbackDraft();
  Object.assign(feedbackState, { sending: true, error: "" });
  renderFeedback();
  const abort = new AbortController();
  let result;
  try {
    result = await Promise.race([
      supabaseClient.rpc("submit_habitly_feedback", { p_id: feedbackState.attempt.id, p_body: body, p_can_reply: canReply, p_context: feedbackContext() }).abortSignal(abort.signal),
      wait(FEEDBACK_TIMEOUT).then(() => ({ error: new Error("等太久沒有回應") }))
    ]);
  } catch (error) {
    result = { error };
  }
  abort.abort();
  feedbackState.sending = false;
  const sent = !result.error && result.data === "ok";
  if (sent) removeFeedbackDraft(userId);
  // 等的時候登出或換人了：畫面不用再更新
  if (sessionEnding || supabaseUser?.id !== userId) return;
  const open = feedbackModal.classList.contains("open");
  if (sent) {
    feedbackBody.value = "";
    Object.assign(feedbackState, { canReply: false, replyChosen: false, attempt: null, stored: true });
    renderFeedback();
    if (open) closeFeedback();
    showToast("收到了，謝謝你！", "success");
    return;
  }
  feedbackState.error = result.error ? feedbackProblem(result.error) : FEEDBACK_REPLIES[result.data] || FEEDBACK_FAILED;
  renderFeedback();
  // 送出時按鈕不能按，鍵盤的位置會跑掉：放回按鈕上，可以直接再按
  if (!open) showToast(feedbackState.error, "error");
  else if (document.activeElement === document.body) document.getElementById("submit-feedback").focus({ preventScroll: true });
}
document.getElementById("open-feedback").addEventListener("click", openFeedback);
document.getElementById("close-feedback").addEventListener("click", closeFeedback);
document.getElementById("submit-feedback").addEventListener("click", sendFeedback);
function feedbackTyped(event) {
  // 用注音、拼音選字的途中先不刪字，選好再算
  if (!event.isComposing) limitFeedbackLength();
  feedbackState.error = "";
  saveFeedbackDraft();
  renderFeedback();
}
feedbackBody.addEventListener("input", feedbackTyped);
feedbackBody.addEventListener("compositionend", feedbackTyped);
feedbackReply.addEventListener("change", () => {
  feedbackState.canReply = feedbackReply.checked;
  feedbackState.replyChosen = true;
  renderFeedback();
});

// 檢舉與封鎖：貼文、留言、個人頁都打開同一個視窗
// 檢舉送到資料庫（只有管理者看得到），送出後那則內容就不再顯示給自己；勾選封鎖時一起封鎖作者
const reportModal = document.getElementById("report-modal");
const reportState = { kind: "post", id: "", handle: "", postId: "" };
// 打開檢舉視窗的按鈕，關掉後焦點回到那裡（Safari 按按鈕時不會移動焦點，所以由呼叫的地方傳進來）
let reportOpener = null;
const REPORT_TITLES = { post: "檢舉這則貼文", comment: "檢舉這則留言", user: "檢舉這個人" };
function openReportModal({ kind, id, handle, postId = "", opener = null }) {
  if (!supabaseEnabled || !supabaseUser || !id) return;
  reportOpener = opener;
  Object.assign(reportState, { kind, id, handle: cleanHandle(handle), postId });
  document.getElementById("report-title").textContent = REPORT_TITLES[kind] || REPORT_TITLES.post;
  reportModal.querySelectorAll('input[name="report-reason"]').forEach((input) => { input.checked = false; });
  document.getElementById("report-detail").value = "";
  document.getElementById("report-block").checked = false;
  document.getElementById("report-block").closest("label").classList.toggle("hidden", !reportState.handle);
  document.getElementById("block-only").classList.toggle("hidden", !reportState.handle);
  document.getElementById("submit-report").disabled = true;
  reportModal.classList.add("open");
  reportModal.querySelector(".modal").scrollTop = 0;
  reportModal.querySelector(".modal").focus({ preventScroll: true });
}
function closeReportModal(blocked = false) {
  if (!reportModal.classList.contains("open")) return;
  reportModal.classList.remove("open");
  // 從個人頁打開時，那一頁可能重畫過；剛封鎖的話，「檢舉或封鎖」等一下就會不見，改回到個人頁的「×」
  const inProfile = userModal.classList.contains("open");
  const profileButton = !blocked && userBody.querySelector('[data-user-action="report"]');
  const back = inProfile ? profileButton || document.getElementById("close-user-modal") : reportOpener;
  reportOpener = null;
  back?.focus({ preventScroll: true });
}
document.getElementById("close-report-modal").addEventListener("click", () => closeReportModal());
reportModal.addEventListener("change", (event) => {
  if (event.target.name === "report-reason") document.getElementById("submit-report").disabled = false;
});
// 檢舉後在畫面上拿掉那則內容（資料庫之後也不會再給自己）
function hideReportedContent({ kind, id, postId }) {
  if (kind === "post") {
    feedState.posts = feedState.posts.filter((post) => post.id !== id);
    invalidateFeedHtml();
    renderFeed();
  } else if (kind === "comment" && postId) {
    const state = commentState.data.get(postId);
    if (state) state.items = state.items.filter((comment) => comment.id !== id);
    loadComments(postId);
  }
}
// 封鎖後：動態、留言裡對方的內容馬上拿掉，再重新載入追蹤名單、通知和個人頁
function hideBlockedUser(handle) {
  const clean = cleanHandle(handle).toLowerCase();
  const sameUser = (item) => cleanHandle(item.handle || "").toLowerCase() === clean;
  feedState.posts = feedState.posts.filter((post) => !sameUser(post));
  commentState.data.forEach((state) => { state.items = state.items.filter((comment) => !sameUser(comment)); });
  invalidateFeedHtml();
  renderFeed();
  loadSocialState();
  loadNotifications();
  if (userModalState.handle && userModalState.handle.toLowerCase() === clean) loadUserProfile();
}
async function blockUser(handle) {
  const { error } = await supabaseClient.rpc("block_habitly_user", { target_handle: handle });
  if (error) {
    showToast(`封鎖失敗：${friendlyError(error.message)}`, "error");
    return false;
  }
  hideBlockedUser(handle);
  return true;
}
async function unblockUser(handle) {
  const { error } = await supabaseClient.rpc("unblock_habitly_user", { target_handle: handle });
  if (error) {
    showToast(`解除封鎖失敗：${friendlyError(error.message)}`, "error");
    return false;
  }
  showToast("已解除封鎖", "success");
  if (userModalState.handle && userModalState.handle.toLowerCase() === cleanHandle(handle).toLowerCase()) loadUserProfile();
  loadFeed();
  return true;
}
document.getElementById("submit-report").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  const reason = reportModal.querySelector('input[name="report-reason"]:checked')?.value;
  if (!reason) return;
  const target = { ...reportState };
  const alsoBlock = Boolean(target.handle) && document.getElementById("report-block").checked;
  setBusy(button, true);
  const { error } = await supabaseClient.rpc("report_habitly_content", {
    target_kind: target.kind,
    target_ref: target.id,
    reason,
    detail: document.getElementById("report-detail").value.trim() || null
  });
  if (error) {
    setBusy(button, false);
    showToast(`檢舉失敗：${friendlyError(error.message)}`, "error");
    return;
  }
  const blocked = alsoBlock ? await blockUser(target.handle) : false;
  setBusy(button, false);
  closeReportModal(blocked);
  hideReportedContent(target);
  showToast(blocked ? "已送出檢舉，也封鎖了這個人" : "已送出檢舉，謝謝你幫忙維護社群", "success");
});
document.getElementById("block-only").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  if (!reportState.handle) return;
  setBusy(button, true);
  const blocked = await blockUser(reportState.handle);
  setBusy(button, false);
  if (!blocked) return;
  closeReportModal(true);
  showToast("已封鎖這個人", "success");
});

// 設定 → 封鎖名單
const blocksModal = document.getElementById("blocks-modal");
const blocksList = document.getElementById("blocks-list");
async function loadBlocks() {
  blocksList.innerHTML = skeletonRows(2);
  const { data, error } = await supabaseClient.rpc("get_habitly_blocks");
  if (error) {
    blocksList.innerHTML = `<p class="modal-help">封鎖名單暫時無法載入：${escapeHtml(friendlyError(error.message))}</p>`;
    return;
  }
  const items = rows(data);
  blocksList.innerHTML = items.length
    ? renderEach(items, (item) => {
      const name = item.name || item.handle || "使用者";
      return `<div class="block-item"><span class="avatar ${safeAvatarColor(item.color)}">${avatarFace(item, name)}</span><div class="block-item-main"><strong>${escapeHtml(name)}</strong><span>@${escapeHtml(item.handle || "")}</span></div><button class="secondary-btn small-btn" type="button" data-unblock="${escapeHtml(item.handle || "")}">解除封鎖</button></div>`;
    }, "封鎖名單").join("")
    : '<p class="modal-help">你沒有封鎖任何人。</p>';
}
document.getElementById("open-blocks-modal").addEventListener("click", () => {
  if (!supabaseEnabled || !supabaseUser) return;
  blocksModal.classList.add("open");
  loadBlocks();
});
document.getElementById("close-blocks-modal").addEventListener("click", () => blocksModal.classList.remove("open"));
blocksList.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-unblock]");
  if (!button) return;
  setBusy(button, true);
  const done = await unblockUser(button.dataset.unblock);
  setBusy(button, false);
  if (done) loadBlocks();
});
renderFeed();
document.getElementById("overview-feed").addEventListener("click", (event) => {
  if (!event.target.closest("[data-view-target]")) return;
  showView("community");
  loadFeed();
});

// 手機頂部不放登出（容易誤按），改到設定最下面
document.getElementById("settings-logout").addEventListener("click", () => {
  document.getElementById("settings-modal").classList.remove("open");
  document.getElementById("logout").click();
});
let loggingOut = false;
document.getElementById("logout").addEventListener("click", async (event) => {
  if (loggingOut) return;
  loggingOut = true;
  discardShareAsk();
  const button = event.currentTarget;
  setBusy(button, true);
  const slow = setTimeout(() => showToast("正在儲存還沒同步的紀錄…"), 1000);
  // 還沒寫完、還沒傳上雲端的變更先存好，再清掉這台裝置上的資料；網路很慢時最多等 8 秒
  try {
    await Promise.race([
      (async () => {
        await flushPersist();
        if (syncPending && supabaseUser) await saveRemoteData();
        // 其他分頁還沒同步的變更也一起存好
        if (supabaseEnabled && supabaseUser) await syncOtherTabs(supabaseUser.id, { includeOpen: true });
      })(),
      wait(8000)
    ]);
  } catch (error) {
    console.error("登出前存檔失敗：", error);
  }
  clearTimeout(slow);
  // 存檔時才發現登入已經失效：已經在回登入畫面的路上，紀錄也留在這台裝置了
  if (sessionEnding) return;
  // 還是沒傳上去（例如離線）：先問過再登出
  const unsynced = Boolean(supabaseEnabled && supabaseUser) && (syncPending || otherUnsynced(supabaseUser.id).length > 0);
  if (unsynced && !window.confirm("還有變更沒有同步到雲端，現在登出就會遺失。確定要登出嗎？")) {
    loggingOut = false;
    setBusy(button, false);
    return;
  }
  // 搬本機資料、連結第三方帳號、重設密碼到一半的紀錄也一起清掉
  localStorage.removeItem("habitly-local-import");
  sessionStorage.removeItem("habitly-pending-link");
  sessionStorage.removeItem("habitly-link-after-login");
  sessionStorage.removeItem("habitly-recovery");
  if (supabaseEnabled) {
    // 先停止存檔，下一位登入或註冊的人才不會看到前一位的習慣
    stopPersisting();
    sessionEnding = true;
    // 選了放棄：其他分頁手上的也不能再留，之後登入才不會又跑回來
    if (unsynced) discardUnsynced(supabaseUser.id);
    if (supabaseUser) removeFeedbackDraft(supabaseUser.id);
    await Promise.race([stopReminderPush(), wait(4000)]);
    // 只登出這台裝置，其他裝置照常登入
    await signOutHere();
    ["habitly-session", "habitly-app-data", "habitly-profile", "habitly-schedule", "habitly-schedule-times", REMINDER_KEY, EMAIL_NUDGE_KEY, PENDING_SHARE_KEY].forEach((key) => localStorage.removeItem(key));
    window.location.reload();
    return;
  }
  const currentHandle = localStorage.getItem("habitly-session");
  if (currentHandle && authAccounts[currentHandle]) {
    authAccounts[currentHandle].data = JSON.parse(JSON.stringify(appData));
    safeSetItem("habitly-accounts", JSON.stringify(authAccounts));
  }
  stopPersisting();
  localStorage.removeItem("habitly-session");
  window.location.reload();
});
applyTheme();
applyWeekStart();
applyLanguage();

// 視窗右上角的「×」：螢幕閱讀器念「關閉」，不是「乘號」
document.querySelectorAll(".close-modal").forEach((button) => {
  if (!button.getAttribute("aria-label")) button.setAttribute("aria-label", "關閉");
  if (!button.getAttribute("type")) button.type = "button";
});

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
// 寫心得的視窗不用點背景關閉，避免手滑弄丟還沒儲存的筆記；裁切大頭貼時拖曳容易拖到視窗外，也一樣。
// 問要不要分享的視窗也不關，連點兩下打卡才不會把它關掉
document.querySelectorAll(".modal-backdrop:not(#reflection-modal):not(#avatar-crop-modal):not(#share-ask-modal)").forEach((backdrop) => {
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) closeTopModal();
  });
});
// 點這兩個視窗的背景：視窗輕輕彈一下，讓人知道是刻意不關的，不是沒反應
[reflectionModal, shareAskModal].forEach((backdrop) => backdrop.addEventListener("click", (event) => {
  if (event.target === backdrop) animateOnce(backdrop.querySelector(".modal"), [{ transform: "scale(1)" }, { transform: "scale(1.02)" }, { transform: "scale(1)" }], { duration: 260 });
}));
// 點照片直接在 App 裡看大圖，不會跳到瀏覽器分頁
const photoModal = document.getElementById("photo-modal");
const photoModalImage = document.getElementById("photo-modal-image");
document.getElementById("close-photo-modal").addEventListener("click", () => photoModal.classList.remove("open"));
document.getElementById("photo-modal-stage").addEventListener("click", () => closeTopModal());
document.addEventListener("click", (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const trigger = event.target.closest?.(".post-image, .journal-photo");
  const image = trigger?.querySelector("img");
  if (!image?.src) return;
  event.preventDefault();
  photoModalImage.src = image.src;
  photoModalImage.alt = image.alt;
  photoModal.classList.add("open");
});
// 有視窗開著時鎖住後面的頁面捲動；捲軸消失的寬度用 padding 補回來，版面不會左右跳
const modalBackdrops = [...document.querySelectorAll(".modal-backdrop")];
function syncModalLock() {
  const root = document.documentElement;
  const locked = modalBackdrops.some((backdrop) => backdrop.classList.contains("open"));
  if (locked === root.classList.contains("modal-locked")) return;
  if (locked) root.style.setProperty("--scrollbar-gap", `${Math.max(0, window.innerWidth - root.clientWidth)}px`);
  root.classList.toggle("modal-locked", locked);
}
const modalLockObserver = new MutationObserver((changes) => {
  // 連按兩下打開視窗：第二下不能點到視窗的背景（馬上又關掉）或裡面的按鈕（例如「完成」）
  if (changes.some(({ target, oldValue }) => target.classList.contains("open") && !/\bopen\b/.test(oldValue || ""))) ignoreDoubleClick();
  syncModalLock();
  queueBackSync();
  openHeldInvite();
  queueSetupAsk();
});
modalBackdrops.forEach((backdrop) => modalLockObserver.observe(backdrop, { attributes: true, attributeOldValue: true, attributeFilter: ["class"] }));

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

// 密碼欄位右邊的眼睛：按一下看打了什麼，再按一下藏起來；送出時一律藏回去，瀏覽器才會記得密碼
function setPasswordVisible(input, visible) {
  input.type = visible ? "text" : "password";
  const button = input.nextElementSibling;
  button.innerHTML = uiIcon(visible ? "eyeOff" : "eye");
  button.setAttribute("aria-label", visible ? "隱藏密碼" : "顯示密碼");
}
const passwordInputs = [...document.querySelectorAll('input[type="password"]')];
passwordInputs.forEach((input) => {
  const field = document.createElement("span");
  field.className = "password-field";
  const button = document.createElement("button");
  button.type = "button";
  input.replaceWith(field);
  field.append(input, button);
  input.autocapitalize = "none";
  input.spellcheck = false;
  setPasswordVisible(input, false);
  button.addEventListener("pointerdown", (event) => event.preventDefault());
  button.addEventListener("click", () => setPasswordVisible(input, input.type === "password"));
});
const hidePasswords = () => passwordInputs.forEach((input) => { if (input.type !== "password") setPasswordVisible(input, false); });
document.addEventListener("submit", hidePasswords, true);

// ───────────── 手機的底部視窗 ─────────────
// 窄螢幕的視窗貼在底部（樣式在 styles.css）：從標題列、或內容捲到最上面時往下滑，就能關閉
const sheetLayout = window.matchMedia("(max-width:620px)");
const SHEET_CLOSE_DISTANCE = 110;
document.querySelectorAll(".modal-backdrop .modal").forEach((modal) => {
  const backdrop = modal.closest(".modal-backdrop");
  // 寫心得的視窗不能滑掉，避免弄丟還沒儲存的筆記（和點背景不關閉一致）
  if (backdrop.id === "reflection-modal") return;
  let drag = null;
  modal.addEventListener("touchstart", (event) => {
    drag = null;
    if (!sheetLayout.matches || event.touches.length !== 1) return;
    const target = event.target instanceof Element ? event.target : modal;
    const inHeader = Boolean(target.closest(".modal-header"));
    if (!inHeader) {
      if (target.closest("input,textarea,select,.avatar-crop-stage")) return;
      for (let node = target; node && node !== backdrop; node = node.parentElement) if (node.scrollTop > 0) return;
    }
    const touch = event.touches[0];
    drag = { x: touch.clientX, y: touch.clientY, time: event.timeStamp, active: false, distance: 0 };
  }, { passive: true });
  modal.addEventListener("touchmove", (event) => {
    if (!drag) return;
    const touch = event.touches[0];
    const dx = touch.clientX - drag.x;
    const dy = touch.clientY - drag.y;
    if (!drag.active) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      // 往上捲或左右滑：交還給瀏覽器
      if (dy <= Math.abs(dx) || event.touches.length !== 1) {
        drag = null;
        return;
      }
      drag.active = true;
      modal.classList.add("dragging");
    }
    if (event.cancelable) event.preventDefault();
    drag.distance = Math.max(0, dy);
    modal.style.transform = `translateY(${drag.distance}px)`;
  }, { passive: false });
  const finish = (event) => {
    if (!drag?.active) {
      drag = null;
      return;
    }
    const speed = drag.distance / Math.max(1, event.timeStamp - drag.time);
    const close = event.type === "touchend" && (drag.distance > SHEET_CLOSE_DISTANCE || (drag.distance > 40 && speed > 0.6));
    drag = null;
    modal.classList.remove("dragging");
    // 拿掉位移：沒關的話彈回原位，關掉的話從放手的位置繼續往下收
    if (close) modal.querySelector(".close-modal")?.click();
    modal.style.transform = "";
  };
  modal.addEventListener("touchend", finish);
  modal.addEventListener("touchcancel", finish);
});
// 手機鍵盤打開時，把底部視窗往上推到鍵盤上面，輸入框和按鈕才不會被蓋住
if (window.visualViewport) {
  const syncKeyboardInset = () => {
    const view = window.visualViewport;
    const inset = view.scale > 1.01 ? 0 : Math.max(0, window.innerHeight - view.height - view.offsetTop);
    document.documentElement.style.setProperty("--keyboard-inset", `${inset > 80 ? Math.round(inset) : 0}px`);
  };
  window.visualViewport.addEventListener("resize", syncKeyboardInset);
  window.visualViewport.addEventListener("scroll", syncKeyboardInset);
}
