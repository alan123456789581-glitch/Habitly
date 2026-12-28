// 檢舉通知信：內容怎麼排。寄送、重試和意見信共用（feedback.js 的 sendMail、retryMinutes）
// 不讀寫資料庫；Supabase 雲端函式（Deno）和本機測試（Node）都能直接用

export const REPORT_FROM = "Habitly 檢舉 <feedback@auth.habitlyclub.com>";
// 檢舉信一天最多幾封，同一個人的檢舉一天最多寄幾封：有人亂檢舉時，別人的檢舉還寄得出來。
// 超過的都還在資料庫，隔天早上 8 點後接著寄。和確認信、意見信一起受 MAIL_RESERVE 限制
export const REPORT_DAILY = 20;
export const REPORT_PER_PERSON = 5;
// 每分鐘最多寄幾封
export const REPORT_BATCH = 5;

const KINDS = { post: "貼文", comment: "留言", user: "帳號" };
const REASONS = { spam: "垃圾訊息", harassment: "騷擾", inappropriate: "不當內容", other: "其他" };

// 被檢舉的文字是別人寫的：每行前面加「> 」，才不會冒充信裡的其他欄位；拿掉會讓文字顛倒或看不見的字元
function quote(text) {
  const clean = String(text ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, "").trim();
  return clean ? clean.split("\n").map((line) => `> ${line}`).join("\n") : "> （沒有文字）";
}

// 信裡不能有檢舉的人是誰：就算 reporter_id、detail 傳進來也不會用。
// 補充說明可能會寫到自己是誰，所以只提醒有寫，內容到後台看
export function reportMail({ id, target_kind, reason, snapshot, created_at, handle, deleted, has_detail, people, hidden, suspended, waiting }) {
  const snap = snapshot || {};
  const kind = KINDS[target_kind] || "內容";
  const why = REASONS[reason] || "其他";
  const account = String(handle || snap.author_handle || "");
  const name = /^[A-Za-z0-9._-]{1,30}$/.test(account) ? account : "";
  const time = new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", dateStyle: "medium", timeStyle: "short", hourCycle: "h23" }).format(new Date(created_at));
  return {
    from: REPORT_FROM,
    subject: `[Habitly 檢舉] ${kind}：${why}`,
    text: [
      `對象：${kind}`,
      `原因：${why}`,
      `被檢舉的使用者 ID：${name || "不明"}${deleted ? "（帳號已刪除）" : suspended ? "（已經停用）" : ""}`,
      `檢舉時間：${time}（台灣時間）`,
      `目前幾人檢舉：${Number(people) || 1}`,
      `現在的狀態：${hidden ? "已經對作者以外的人隱藏" : target_kind === "user" ? "沒有隱藏" : "還沒隱藏，作者的粉絲看得到"}`,
      ...(has_detail ? ["補充說明：有寫，請到後台看"] : []),
      ...(snap.image_path ? ["照片：有附照片，請到後台看"] : []),
      `編號：${id}`,
      "",
      "檢舉當下的內容（別人寫的，裡面的連結不要點）：",
      quote(target_kind === "user" ? [snap.name, snap.bio].filter(Boolean).join("\n") : snap.body),
      "",
      "────────",
      "處理方式：到 Supabase 後台的 SQL Editor，選一個執行。完整步驟在 AUTH_SETUP.md 第 26 節。",
      "",
      "看全部還沒處理的：",
      "select * from habitly_admin.reports();",
      ...(target_kind === "user" ? [] : ["隱藏這則：", `select habitly_admin.hide('${id}', '原因');`]),
      "沒有問題：",
      `select habitly_admin.dismiss('${id}');`,
      // 用檢舉編號停用，不用使用者 ID：那個 ID 之後可能換別人用。帳號已刪除就不附
      ...(deleted || suspended ? [] : ["停用這個帳號：", `select habitly_admin.suspend_reported('${id}', '原因');`]),
      ...(waiting > 0 ? ["", `另外還有 ${waiting} 則檢舉在等著寄，請到後台一起看。`] : [])
    ].join("\n")
  };
}
