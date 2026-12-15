# 登入功能：要在後台自己設定的項目

App 的程式已經支援 Google / Facebook 登入、忘記密碼、兩步驟驗證，但要在 Supabase、Google、Facebook 的後台設定好才會真的能用。
密鑰（Client Secret、SMTP 密碼）請自己貼到後台，不要放進程式碼。

- Supabase 專案網址：`https://vnhqzzwxgndxdchychrf.supabase.co`
- 網站網址：`https://habitlyclub.com/`（GitHub Pages 的自訂網域；舊網址 `https://alan123456789581-glitch.github.io/Habitly/` 會自動轉過來）
- 第三方登入的回呼網址（Callback URL）：`https://vnhqzzwxgndxdchychrf.supabase.co/auth/v1/callback`
- 自己的網域：`habitlyclub.com`（Cloudflare 註冊、Cloudflare 管 DNS）
  - `habitlyclub.com`、`www.habitlyclub.com`：網站（GitHub Pages，`www` 會轉到不含 www 的網址），見第 9 節
  - `auth.habitlyclub.com`：寄驗證信用（Resend）
  - `users.habitlyclub.com`：舊帳號的系統 Email（`使用者 ID@users.habitlyclub.com`），**不收信**

還沒設定的登入方式，登入畫面會自動藏起按鈕（App 會讀 Supabase 公開的登入設定）。

---

## 1. Supabase：網址設定（必要）

Supabase 後台 → **Authentication → URL Configuration**

- **Site URL**：`https://habitlyclub.com/`
- **Redirect URLs** 加入：
  - `https://habitlyclub.com/**`
  - `http://localhost:*/**`（本機測試用）
  - `http://127.0.0.1:*/**`（本機測試用）

沒加進清單的網址，信件連結和第三方登入會改跳回 Site URL。
2026-12-15 已設定好 Site URL 和 `https://habitlyclub.com/**`；本機測試的兩個還沒加，要在本機測信件連結時再加。

## 2. Supabase：自己的寄信服務（找回密碼一定要）

Supabase 後台 → **Authentication → Emails → SMTP Settings**

- Supabase 內建的寄信服務只會寄給你 Supabase 組織裡的成員，而且每小時只能寄很少封。**一般使用者收不到確認信和重設密碼的信。**
- 用 [Resend](https://resend.com)（免費方案每天 100 封、每月 3,000 封）：
  1. Resend → **Domains → Add Domain**，輸入 `auth.habitlyclub.com`，按 **Sign in to Cloudflare** 讓它自動加 DNS 紀錄，等到 **Verified**。
     手動加的話：Cloudflare 的 Name 欄位不要加網域（例如只填 `send.auth`），Proxy status 選 **DNS only**。
  2. Resend → **API Keys → Create API Key**，權限選 **Sending access**。
  3. Supabase 的 SMTP Settings 打開 **Enable Custom SMTP**，填：
     - Sender email：`no-reply@auth.habitlyclub.com`
     - Sender name：`Habitly`
     - Host：`smtp.resend.com`
     - Port：`465`
     - Username：`resend`
     - Password：Resend 的 API Key
- 設好之後預設每小時 30 封，可以在 **Authentication → Rate Limits** 調整。

## 3. Supabase：Email 登入的開關

Supabase 後台 → **Authentication → Sign In / Providers → Email**

- **Confirm email：設好第 2 步之後打開。**
  關著的時候，任何人都能用別人的 Email 註冊，而且會被當成已驗證；再加上 Google 的自動連結，就可能先佔用別人的帳號。
  打開之後，新註冊的人會看到「請到信箱確認」，點信裡的連結就會自動建立個人檔案。
- **Secure email change：關掉。**
  開著時改 Email 要新、舊兩個信箱都點確認。舊帳號的登入 Email 是 `ID@users.habitlyclub.com`（以前是 `ID@habitly.app`），收不到信，就沒辦法在設定裡補上真的 Email。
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
   - 已授權的 JavaScript 來源：`https://habitlyclub.com`（本機測試可再加 `http://localhost:5173`）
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

## 9. 網站網域（2026-12-15 已設定好）

網站從 `alan123456789581-glitch.github.io/Habitly/` 搬到 `habitlyclub.com`。下面是現在的設定，之後不用再動，只是留個紀錄。

- **Cloudflare → DNS → Records**（全部選 **DNS only**，灰色雲朵；開橘色雲朵會讓 GitHub 發不出 HTTPS 憑證）：
  - `@` A：`185.199.108.153`、`185.199.109.153`、`185.199.110.153`、`185.199.111.153`
  - `@` AAAA：`2606:50c0:8000::153`、`2606:50c0:8001::153`、`2606:50c0:8002::153`、`2606:50c0:8003::153`
  - `www` CNAME：`alan123456789581-glitch.github.io`
  - `_github-pages-challenge-alan123456789581-glitch` TXT：GitHub 的網域驗證。**不要刪**，刪了網域會變回未驗證，別人就有機會把這個網域接到他自己的 GitHub Pages。
- **GitHub → 個人 Settings → Pages → Verified domains**：`habitlyclub.com` 已驗證。
- **GitHub → Habitly 儲存庫 Settings → Pages**：Custom domain 填 `habitlyclub.com`，**Enforce HTTPS** 打開。網站是用 GitHub Actions 部署的，所以儲存庫裡不需要 `CNAME` 檔案。
- **換網址的影響**（瀏覽器的資料是跟著網址存的）：
  - 雲端帳號：資料都在 Supabase，到新網址重新登入一次就好。
  - 習慣提醒推播：要在新網址的設定裡重新打開。
  - 沒有註冊、只存在瀏覽器裡的本機資料：留在舊網址，新網址讀不到；舊網址現在會自動轉走，所以也回不去了。

---

## 已知風險與之後可以做的事

1. **舊帳號的系統 Email 已改到自己的網域。**
   舊的雲端帳號以前用 `ID@habitly.app` 當登入 Email，而 `habitly.app` 是別人的網域：萬一有人買下它並開始收信，就能用重設密碼的信搶走舊帳號。
   - 執行 `supabase-migration-2026-12-14f.sql` 後，這些帳號改用 `ID@users.habitlyclub.com`。App 用使用者 ID 登入時先試新地址，找不到再試舊地址，所以 SQL 跑之前、之後都能登入。
   - **`users.habitlyclub.com` 不可以設定 MX 紀錄或收信轉寄**（包括 Cloudflare Email Routing 的萬用收件）。一旦能收信，任何收得到信的人都能重設舊帳號的密碼。
   - 也請舊帳號使用者到「設定 → 帳號與安全」補上自己的 Email，才能用信件找回密碼。
   - `habitlyclub.com` 記得開自動續約；過期被別人買走，就等於把舊帳號交出去。
2. **兩步驟驗證目前只在 App 畫面上把關。** 知道密碼的人如果直接呼叫 API，仍然讀寫得到資料。要真正擋住，需要在資料表的 RLS 加上「有開兩步驟驗證的帳號必須是 aal2」的限制（Supabase 的 MFA 文件有範例）。
3. **舊帳號忘記密碼、又還沒補 Email：** 沒辦法用信件找回，只能由你用 Supabase 的管理 API（`auth.admin.updateUserById`）幫他設定新密碼。

## 部署後怎麼確認

1. 打開舊網址 `https://alan123456789581-glitch.github.io/Habitly/` 和 `https://www.habitlyclub.com/`，都會轉到 `https://habitlyclub.com/`。
2. 用真的 Email 註冊 → 收到確認信 → 點連結回到網站 → 自動建立個人檔案。
3. 登出 → 「忘記密碼？」→ 收信 → 設定新密碼 → 用新密碼登入。
4. 設定 → 兩步驟驗證 → 用驗證器掃 QR code → 登出再登入，要輸入驗證碼。
5. 用 Google、Facebook 登入；在設定裡連結和解除連結。
6. 舊帳號用使用者 ID 登入 → 設定裡補上 Email → 之後改用 Email 登入。
