# 登入功能：要在後台自己設定的項目

App 的程式已經支援 Google / Facebook 登入、忘記密碼、兩步驟驗證，但要在 Supabase、Google、Facebook 的後台設定好才會真的能用。
密鑰（Client Secret、SMTP 密碼）請自己貼到後台，不要放進程式碼。

- Supabase 專案網址：`https://vnhqzzwxgndxdchychrf.supabase.co`
- 網站網址（GitHub Pages）：`https://alan123456789581-glitch.github.io/Habitly/`
- 第三方登入的回呼網址（Callback URL）：`https://vnhqzzwxgndxdchychrf.supabase.co/auth/v1/callback`

還沒設定的登入方式，登入畫面會自動藏起按鈕（App 會讀 Supabase 公開的登入設定）。

---

## 1. Supabase：網址設定（必要）

Supabase 後台 → **Authentication → URL Configuration**

- **Site URL**：`https://alan123456789581-glitch.github.io/Habitly/`
- **Redirect URLs** 加入：
  - `https://alan123456789581-glitch.github.io/Habitly/**`
  - `http://localhost:*/**`（本機測試用）
  - `http://127.0.0.1:*/**`（本機測試用）

沒加進清單的網址，信件連結和第三方登入會改跳回 Site URL。

## 2. Supabase：自己的寄信服務（找回密碼一定要）

Supabase 後台 → **Authentication → Emails → SMTP Settings**

- Supabase 內建的寄信服務只會寄給你 Supabase 組織裡的成員，而且每小時只能寄很少封。**一般使用者收不到確認信和重設密碼的信。**
- 找一家寄信服務（例如 Resend、Brevo、Postmark、Amazon SES、SendGrid），在那邊驗證一個**你自己的網域**（設定 SPF、DKIM），再把 SMTP 主機、埠、帳號、密碼填進 Supabase。寄件人用你網域的地址，例如 `no-reply@你的網域`。
- 設好之後預設每小時 30 封，可以在 **Authentication → Rate Limits** 調整。

## 3. Supabase：Email 登入的開關

Supabase 後台 → **Authentication → Sign In / Providers → Email**

- **Confirm email：設好第 2 步之後打開。**
  關著的時候，任何人都能用別人的 Email 註冊，而且會被當成已驗證；再加上 Google 的自動連結，就可能先佔用別人的帳號。
  打開之後，新註冊的人會看到「請到信箱確認」，點信裡的連結就會自動建立個人檔案。
- **Secure email change：關掉。**
  開著時改 Email 要新、舊兩個信箱都點確認。舊帳號的登入 Email 是 `ID@habitly.app`，收不到信，就沒辦法在設定裡補上真的 Email。
- 密碼最短長度：App 要求至少 6 個字元，和 Supabase 預設一樣。如果在後台改得更長，App 的提示也要一起改。

## 4. Supabase：信件範本（建議）

Supabase 後台 → **Authentication → Emails → Templates**

- 預設範本就能用，建議把文字改成中文。
- 進階（可選）：有些公司信箱會先「預覽」信裡的連結，讓連結還沒被本人點就失效。可以把連結改成 `token_hash` 的格式，App 已經支援：
  - Reset Password：`<a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery">設定新密碼</a>`
  - Confirm signup：`<a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email">完成註冊</a>`
  - Change Email Address：`<a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email_change">確認新的 Email</a>`

## 5. Supabase：兩步驟驗證

Supabase 後台 → **Authentication → Multi-Factor**

- 確認 **TOTP（Authenticator App）** 是開著的（預設就是開的，免費）。
- 不用開簡訊驗證：只限付費方案，第一個專案每月 US$75，另外還要付簡訊費。
- 使用者的驗證器全部遺失時，App 裡沒有備用碼可以用，需要你用 Supabase 的管理 API（`auth.admin.mfa.deleteFactor`）幫他刪掉驗證器。

## 6. Supabase：帳號連結

Supabase 後台 → **Authentication → Sign In / Providers**，打開 **Allow manual linking**。
設定裡的「連結 Google / Facebook」需要它；沒開的話，按下去會顯示「網站還沒開放連結其他帳號」。

## 7. Google 登入

在 [Google Cloud Console](https://console.cloud.google.com/)：

1. 建一個專案，設定 **OAuth 同意畫面**（應用程式名稱 Habitly、支援信箱；授權網域加上 `vnhqzzwxgndxdchychrf.supabase.co`）。範圍用預設的 `openid`、`email`、`profile` 就好。
2. **憑證 → 建立憑證 → OAuth 用戶端 ID**，類型選「網頁應用程式」：
   - 已授權的 JavaScript 來源：`https://alan123456789581-glitch.github.io`（本機測試可再加 `http://localhost:5173`）
   - 已授權的重新導向 URI：`https://vnhqzzwxgndxdchychrf.supabase.co/auth/v1/callback`
3. 同意畫面在「測試中」時只有測試使用者能登入，要給大家用請發布應用程式。
4. 把 **Client ID** 和 **Client Secret** 貼到 Supabase 後台 → **Authentication → Sign In / Providers → Google**，然後啟用。

參考：<https://supabase.com/docs/guides/auth/social-sign-in/auth-google>

## 8. Facebook 登入

在 [Meta for Developers](https://developers.facebook.com/)：

1. 建立應用程式，使用案例選「使用 Facebook 登入驗證並向用戶要求資料」。
2. 在 Facebook 登入的設定裡，**有效的 OAuth 重新導向 URI** 填：`https://vnhqzzwxgndxdchychrf.supabase.co/auth/v1/callback`
3. 權限加上 `email`（`public_profile` 是預設的）。
4. 要給一般人使用，應用程式要切成「上線」模式；上線前 Meta 會要求隱私權政策網址和資料刪除說明。
5. 把**應用程式編號（App ID）**和**應用程式密鑰（App Secret）**貼到 Supabase 後台 → **Authentication → Sign In / Providers → Facebook**，然後啟用。

Facebook 帳號沒有設定 Email 時會登入失敗，App 會提示改用其他方式。

參考：<https://supabase.com/docs/guides/auth/social-sign-in/auth-facebook>

---

## 已知風險與之後可以做的事

1. **`habitly.app` 不是你的網域。**
   舊的雲端帳號用 `ID@habitly.app` 當登入 Email，而這個網域目前是別人的停放網域。設好寄信服務之後，任何人都能直接呼叫 Supabase 的重設密碼 API，讓重設信寄到 `ID@habitly.app`；萬一有人買下這個網域並開始收信，就能重設舊帳號的密碼。App 畫面已經擋掉寄到 `@habitly.app`，但擋不住直接呼叫 API。可以考慮：
   - 請舊帳號使用者盡快到「設定 → 帳號與安全」補上自己的 Email（補上後就不再用 `@habitly.app`）。
   - 有了自己的網域後，把舊帳號的 Email 改成那個網域底下、不收信的地址，並同步修改 `app.js` 的 `remoteEmail()`。
   - 如果 `habitly.app` 買得到，直接買下來。
2. **兩步驟驗證目前只在 App 畫面上把關。** 知道密碼的人如果直接呼叫 API，仍然讀寫得到資料。要真正擋住，需要在資料表的 RLS 加上「有開兩步驟驗證的帳號必須是 aal2」的限制（Supabase 的 MFA 文件有範例）。
3. **舊帳號忘記密碼、又還沒補 Email：** 沒辦法用信件找回，只能由你用 Supabase 的管理 API（`auth.admin.updateUserById`）幫他設定新密碼。

## 部署後怎麼確認

1. 用真的 Email 註冊 → 收到確認信 → 點連結回到網站 → 自動建立個人檔案。
2. 登出 → 「忘記密碼？」→ 收信 → 設定新密碼 → 用新密碼登入。
3. 設定 → 兩步驟驗證 → 用驗證器掃 QR code → 登出再登入，要輸入驗證碼。
4. 用 Google、Facebook 登入；在設定裡連結和解除連結。
5. 舊帳號用使用者 ID 登入 → 設定裡補上 Email → 之後改用 Email 登入。
