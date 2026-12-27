// App 內意見回饋的信：內容怎麼排、怎麼交給 Resend、失敗後多久再試
// 不讀寫資料庫；Supabase 雲端函式（Deno）和本機測試（Node）都能直接用

export const FEEDBACK_FROM = "Habitly 意見 <feedback@auth.habitlyclub.com>";
// 意見信一天最多幾封；當天確認信加意見信估到幾封就先停寄，把額度留給新朋友的確認信。
// Resend 免費方案一天 100 封，整個帳號共用，UTC 0 點（台灣早上 8 點）歸零
export const FEEDBACK_DAILY = 20;
export const MAIL_RESERVE = 70;
// 每分鐘最多寄幾封
export const FEEDBACK_BATCH = 5;

const DEVICES = { iphone: "iPhone", ipad: "iPad", android: "Android", computer: "電腦" };
const BROWSERS = {
  safari: "Safari", chrome: "Chrome", firefox: "Firefox", edge: "Edge", samsung: "Samsung Internet",
  line: "LINE", instagram: "Instagram", threads: "Threads", facebook: "Facebook", other: "其他"
};
// 舊帳號的系統 Email 收不到信
const SYSTEM_EMAIL = /@(users\.habitlyclub\.com|habitly\.app)$/i;

// 可以拿來回覆的 Email；沒有就回空字串
export function replyAddress(email) {
  const address = String(email || "").trim();
  return /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(address) && !SYSTEM_EMAIL.test(address) ? address : "";
}

// 主旨只放內容前 20 個字：換行變成空白，拿掉會讓文字顛倒或看不見的字元
export function feedbackSubject(body) {
  const line = String(body).replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "").replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, " ").trim();
  const letters = Array.from(line);
  return `[Habitly 意見] ${letters.slice(0, 20).join("").trim()}${letters.length > 20 ? "…" : ""}`;
}

// 沒勾「可以回覆我」時，信裡不能有任何看得出是誰的資料：email 就算傳進來也不會用
export function feedbackMail({ id, body, can_reply, context, created_at, email }) {
  const info = context || {};
  const address = can_reply === true ? replyAddress(email) : "";
  const time = new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", dateStyle: "medium", timeStyle: "short", hourCycle: "h23" }).format(new Date(created_at));
  const reply = address ? "對方勾了可以回覆：直接按「回覆」，就會寄到他的 Email。"
    : can_reply === true ? "對方勾了可以回覆，但帳號沒有收得到信的 Email，請不要直接回信。"
    : "對方沒有勾可以回覆，請不要直接回信。";
  return {
    from: FEEDBACK_FROM,
    subject: feedbackSubject(body),
    // 只寄純文字：意見裡的網頁程式碼會照原樣顯示，不會執行
    text: [
      body,
      "",
      "────────",
      `時間：${time}（台灣時間）`,
      `App 版本：${info.app_version || "不明"}`,
      `裝置：${DEVICES[info.device] || "不明"}`,
      `瀏覽器：${BROWSERS[info.browser] || "不明"}`,
      `打開方式：${info.standalone === true ? "主畫面" : info.standalone === false ? "瀏覽器" : "不明"}`,
      `語言：${info.language === "en" ? "英文" : info.language === "zh" ? "中文" : "不明"}`,
      `編號：${id}`,
      "",
      reply
    ].join("\n"),
    ...(address ? { reply_to: address } : {})
  };
}

// 交給 Resend。同一則用同一個防重複代碼：逾時後再試，24 小時內不會重寄。
// error 只有狀態碼和 Resend 的錯誤代號：它的說明文字裡可能有 Email，不記下來
export async function sendMail(mail, { key, to, idempotencyKey, fetchImpl = fetch }) {
  const response = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({ ...mail, to: [to] })
  });
  if (response.ok) {
    await response.body?.cancel();
    return { ok: true, status: response.status, error: "" };
  }
  const name = (await response.json().catch(() => null))?.name;
  const code = /^[a-z_]{1,40}$/.test(name) ? name : "";
  const error = [response.status, code].filter(Boolean).join(" ");
  // 這個代碼 24 小時內已經寄過、只是這次內容不一樣（例如逾時後對方改了 Email）：信已經寄出，不用再寄。
  // 另一種 409（concurrent_idempotent_requests）是上一次還在處理，不知道結果，照常再試
  return { ok: response.status === 409 && code === "invalid_idempotent_request", status: response.status, error };
}

// 第幾次失敗後，隔幾分鐘再試：慢慢拉長到每小時一次。
// 金鑰或設定不對（401、403、422）最多隔 10 分鐘，修好後很快就會補寄
export function retryMinutes(attempts, status) {
  const wait = [1, 2, 5, 15, 30][attempts - 1] ?? 60;
  return [401, 403, 422].includes(status) ? Math.min(wait, 10) : wait;
}
