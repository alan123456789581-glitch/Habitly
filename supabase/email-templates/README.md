# Habitly 系統信件範本（中文）

貼到 Supabase 後台 → **Authentication → Emails → Templates**。每種信填「Subject」和「Message body」（切到 Source / HTML，整份貼上）。

| 後台的範本 | Subject（主旨） | 內容檔案 |
|---|---|---|
| Confirm signup | 完成你的 Habitly 註冊 | `confirm-signup.html` |
| Reset Password | 重設你的 Habitly 密碼 | `reset-password.html` |
| Change Email Address | 確認你的 Habitly 新 Email | `change-email.html` |
| Magic Link | 你的 Habitly 登入連結 | `magic-link.html` |

## 為什麼連結長這樣

連結是 `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=…`，直接回到網站，由網站自己完成驗證（`app.js` 的 `verifyOtp`）。
好處：公司信箱或防毒軟體先「預覽」信裡的連結時，連結不會被用掉；使用者在別的瀏覽器點開也能用。

`type` 要和範本對應：註冊與登入連結用 `email`、重設密碼用 `recovery`、改 Email 用 `email_change`。改了 App 的網址處理時，這裡也要跟著檢查。
