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
- 密碼最短長度：設成 **8**，和 App 一樣（Supabase 預設是 6）。要等 App 改成 8 碼的版本（2026122805）上線後再改，順序反過來的話，畫面會收 6 碼，伺服器卻退回。以後要再加長，也是先改 App（`app.js` 的 `PASSWORD_MIN_LENGTH` 和畫面上的「8 個字元」），再改後台。「必須包含的字元」維持不要求。舊的短密碼照樣能登入。

## 4. Supabase：信件範本（建議）

Supabase 後台 → **Authentication → Emails → Templates**

中文範本已經寫好，放在 [`supabase/email-templates/`](supabase/email-templates/README.md)：每種信的主旨和要貼上的 HTML 都在裡面（註冊確認、重設密碼、更改 Email、登入連結）。
範本的連結用 `token_hash` 格式直接回到網站：公司信箱或防毒軟體先「預覽」連結時不會讓連結失效，App 已經支援。

## 5. Supabase：兩步驟驗證

Supabase 後台 → **Authentication → Multi-Factor**

- 確認 **TOTP（Authenticator App）** 是開著的（預設就是開的，免費）。
- 不用開簡訊驗證：只限付費方案，第一個專案每月 US$75，另外還要付簡訊費。
- 使用者的驗證器全部遺失時，App 裡沒有備用碼可以用，需要你用 Supabase 的管理 API（`auth.admin.mfa.deleteFactor`）幫他刪掉驗證器。

## 6. Supabase：帳號連結

Supabase 後台 → **Authentication → Sign In / Providers**，打開 **Allow manual linking**。
設定裡的「連結 Google / Facebook」需要它；沒開的話，按下去會顯示「網站還沒開放連結其他帳號」。

### 舊帳號第一次用 Google / Facebook 登入（2026-12-20）

舊帳號（用使用者 ID 登入、Email 是 `ID@users.habitlyclub.com` 的帳號）還沒連結 Google 時，按「使用 Google 繼續」會被 Supabase 當成新使用者，另外建一個空帳號，然後跳到「建立你的個人檔案」。
那個畫面上方有「以前就有 Habitly 帳號？連結到原本的帳號」：

1. 輸入原本帳號的使用者 ID（或 Email）和密碼。App 用另一個不存登入狀態的連線確認密碼，密碼錯就什麼都不動。
2. 密碼正確後，呼叫資料庫函式 `delete_habitly_empty_account()` 刪掉剛剛自動建立的空帳號，Google 才能改連到原本的帳號（同一個 Google 帳號不能同時連到兩個 Habitly 帳號）。這個函式只刪完全沒資料的帳號：沒有個人檔案、貼文、打卡、群組，不是用 Email 密碼註冊，也沒開兩步驟驗證。
3. 換成原本的帳號登入（有開兩步驟驗證的話要先輸入驗證碼），進 App 後自動跳到 Google 完成連結。之後按「使用 Google 繼續」就會直接進原本的帳號。

資料庫函式在 `supabase-migration-2026-12-20-link.sql`（2026-12-20 已套用）。這個流程也需要上面的 **Allow manual linking**；沒開的話，使用者還是會登入原本的帳號，只是 Google 連結不起來。

## 7. Google 登入

在 [Google Cloud Console](https://console.cloud.google.com/)：

1. 建一個專案，設定 **OAuth 同意畫面**（應用程式名稱 Habitly、支援信箱；授權網域加上 `vnhqzzwxgndxdchychrf.supabase.co`）。範圍用預設的 `openid`、`email`、`profile` 就好。
2. **憑證 → 建立憑證 → OAuth 用戶端 ID**，類型選「網頁應用程式」：
   - 已授權的 JavaScript 來源：`https://habitlyclub.com`（本機測試可再加 `http://localhost:5173`）
   - 已授權的重新導向 URI：`https://vnhqzzwxgndxdchychrf.supabase.co/auth/v1/callback`
3. 到 [Google Auth Platform → 目標對象](https://console.cloud.google.com/auth/audience)，使用者類型選 **External**，再按 **Publish app** 切到 **In production**（正式版）。
   - 只要求 `openid`、`email`、`profile` 時，就算還在「測試中」（Testing），不在測試名單上的人也能登入（[Google 說明](https://support.google.com/cloud/answer/15549945)）。之後要是加了其他範圍，測試中就只有測試使用者能用。
   - 沒做過品牌驗證時，Google 的登入畫面可能不顯示 Habitly 的名稱和標誌，不影響登入。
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

## 10. 資安設定（2026-12-19 已套用）

`supabase-migration-2026-12-19.sql` 已經在正式資料庫執行過，網頁的部分在 `index.html` 和 `app.js`。

- **誰看得到貼文**：貼文和按讚紀錄，直接呼叫 API 也只有看得到的人讀得到；看不到的貼文也不能按讚。執行第 25 節的 SQL 後，看得到的只有自己和核准的粉絲。
- **使用者 ID**：資料庫裡不分大小寫也不能重複，別人沒辦法改資料冒用你的 ID。
- **函式權限**：沒登入的訪客不能呼叫 Habitly 的資料庫函式，觸發器函式不能被直接呼叫。之後新增函式時，如果只給登入的人用，記得加上 `revoke execute on function ... from public, anon;`（Supabase 預設會開放給訪客）。
- **兩步驟驗證在伺服器端強制**：開了驗證器的帳號，這次登入沒完成驗證（`aal2`），資料 API 一律回 403，照片和影片也讀寫不到。做法是資料 API 的「請求前檢查」（`pgrst.db_pre_request` → `public.habitly_check_request`）加上 Storage 的限制規則。要關掉時執行：
  ```sql
  alter role authenticator reset pgrst.db_pre_request;
  notify pgrst, 'reload config';
  ```
- **網頁的內容安全政策（CSP）**：寫在 `index.html` 開頭的 `<meta>`，只允許自己的網站、固定版本的 supabase-js、Google 字型和這個 Supabase 專案。被塞進頁面的 `<script>`、`onerror=`、`javascript:` 連結都不會執行。**換 Supabase 專案或加新的外部服務時，要一起改 CSP**，不然會被瀏覽器擋掉。
- **supabase-js 固定在 2.120.1，並加上完整性檢查（SRI）**：CDN 上的檔案被改過就不會執行。要升級時：
  1. 把 `index.html` 裡網址的版本號改掉（CSP 裡的網址也要一起改）。
  2. 重新計算雜湊，換掉 `integrity`：
     ```bash
     curl -s https://cdn.jsdelivr.net/npm/@supabase/supabase-js@版本/dist/umd/supabase.js | openssl dgst -sha384 -binary | openssl base64 -A
     ```
- **防止被嵌入別的網站（點擊劫持）**：GitHub Pages 不能設定 HTTP 標頭，所以由 `app.js` 開頭檢查，被放進 iframe 時整個畫面隱藏。

---

## 11. 檢舉與封鎖（2026-12-20 已套用）

SQL 是 `supabase-migration-2026-12-20-blocks-reports.sql`，已經在 Supabase 執行過，可以重複執行。

- **封鎖**：雙向生效。兩個人互相看不到對方的貼文、留言和個人頁，也不能按讚、留言、追蹤；封鎖時會一併取消兩人之間的追蹤。使用者在「設定 → 帳號與安全 → 封鎖名單」可以解除封鎖。
- **檢舉**：貼文、留言、使用者都能檢舉。檢舉後那則內容立刻對檢舉的人隱藏；同一則內容被 3 個人以上檢舉，除了作者以外的人都看不到，等你處理。
- **怎麼處理檢舉**：有人檢舉會寄信到我們的信箱，步驟看第 26 節。

### 次數上限與防騷擾（2026-12-23 已套用）

遷移檔：`supabase-migration-2026-12-23-rate-limits.sql`

- 會打擾別人的動作都有上限，每個人各自計算，「一天」從台灣時間 0 點算起：

  | 動作 | 10 分鐘 | 一天 |
  |---|---|---|
  | 發文 | 40 | 100 |
  | 留言 | 30 | 300 |
  | 按讚 | 100 | 500 |
  | 追蹤 | 50 | 200 |
  | 加入習慣的通知 | 20 | 50 |

  邀請和檢舉沿用原本的上限（一天 50 次、20 次）。刪掉留言、收回讚不會把次數還回來。
- 反覆按讚、反覆送追蹤要求，一天最多推播 3 次；對方已經看過的讚，收回再按不會再通知。
- 發文和留言的時間一律由伺服器填，前端送的 `created_at` 會被蓋掉。貼文附的習慣會先整理過，也只能連到自己有參加的共同習慣。
- 讚只能新增和刪除，不能更新；舊的 `habitly_friend_requests` 不再接受任何寫入。不要把這兩個更新政策加回來，不然可以繞過封鎖、假造通知。
- 計次存在 `habitly_rate_limits`，每個人自己的舊紀錄過兩天會自動清掉，也不會進備份。有人被誤擋時，在 SQL Editor 執行 `delete from public.habitly_rate_limits where user_id = '使用者 uuid';` 就會歸零。
- 要調整數字：改遷移檔裡的上限，整份重新執行。
- 之後新增會通知別人的動作，在函式裡先呼叫 `habitly_limit_action('動作名稱', 10 分鐘上限, 一天上限)`。

### 個人檔案檢查與封鎖補強（2026-12-23 已套用）

遷移檔：`supabase-migration-2026-12-23-profile-blocks.sql`（要先套用上面的 rate-limits）

- 個人檔案存檔時，伺服器會先整理：已經有的使用者 ID 不能清空，也不能換成別的（剛註冊、還沒再存過檔時例外）；暱稱截短成 20 字、自我介紹 100 字；頭像顏色和照片只接受 App 會用的值，照片只能是自己資料夾裡的。
- 能修正的都直接修正、照常存檔。只有資料裡的帳號編號（`user.id`）是別人的（換人登入後，舊分頁還拿著前一個人的資料）、資料不是物件、整份超過 6 MB 又比原本更大、新帳號沒有合格的使用者 ID 才會拒絕。在 SQL Editor 手動改資料或還原備份不受限制。
- 規則寫在 `habitly_clean_profile`。App 改了 `HANDLE_PATTERN`、`avatarColors`、`AVATAR_PATH_PATTERN` 或暱稱、自我介紹的字數，這裡也要改，不然存進去會被改掉。
- 沒有個人檔案（沒有使用者 ID）的帳號不能發文、留言、按讚、追蹤、建立或加入共同習慣，也不能邀請或通知別人。由 `habitly_require_profile` 觸發器擋；之後新增別人看得到的資料表，也要掛上去。
- 不要幫 `habitly_profiles` 加 DELETE 政策，不然刪掉個人檔案就能繞過上面的檢查和封鎖。
- 和共同習慣的建立者之間有封鎖時，不能看邀請、不能加入；和邀請人之間有封鎖時，看不到他給的邀請，但別的成員給的還是能用。回應都和邀請失效一樣。判斷寫在 `habitly_invite_blocked`。
- 和其他成員之間有封鎖時可以加入，但成員名單、人數和打卡紀錄互相看不到，也不會通知對方。封鎖時已經在同一個共同習慣裡的話，兩個人都留著。

## 12. 動態分頁與編輯（2026-12-20 已套用）

遷移檔：`supabase-migration-2026-12-20-feed-pages-edit.sql`

- 社群動態一次載 20 則，滑到底自動接著載更舊的，沒有上限（`get_habitly_feed_page`，用最後一則的時間和 id 當書籤）。舊的 `get_habitly_feed` 還在，舊版 App 照常可用。
- 自己的貼文和留言可以編輯：貼文只能改文字（照片、習慣不能改），改過會顯示「已編輯」。資料表本身仍然不開放 update，只能透過 `edit_habitly_post`、`edit_habitly_comment` 改。
- 檢舉時存的 snapshot 是檢舉當下的內容，之後被編輯也看得到原本寫了什麼。
- 個人頁的貼文也一樣：`get_habitly_user_profile` 附最近 30 則，更舊的用 `get_habitly_user_posts` 一次接 30 則（遷移檔 `supabase-migration-2026-12-20-profile-posts.sql`）。

## 13. 資料庫效能（2026-12-21 已套用）

遷移檔：`supabase-migration-2026-12-21-db-performance.sql`

- RLS 政策一律寫 `(select auth.uid())`，不要直接寫 `auth.uid()`：前者整個查詢只算一次，後者每一列都算一次。之後新增政策也照這個寫法。
- `habitly_post_likes` 的「管理自己的讚」拆成新增、更新、刪除三條，不再跟讀取政策重疊。誰能看、誰能改都沒有變。
- 8 個外鍵補上索引。Supabase 後台會提示這些索引「還沒被用過」，資料少的時候是正常的，不用刪。

## 14. 自訂大頭貼（2026-12-22 已套用）

遷移檔：`supabase-migration-2026-12-22-avatar.sql`

- 在「編輯個人檔案」可以上傳照片當大頭貼，也可以按「恢復預設大頭貼」回到顏色加暱稱第一個字。選好照片後可以拖曳、縮放來選範圍，再裁成正方形、縮到最大 400px（只上傳裁好的照片，不保留原圖，所以要重新調整範圍得再選一次照片）。
- 照片放在 `habitly-post-images`，路徑是 `使用者 id/avatar-時間.jpg`，記在個人資料的 `data.user.avatar`（空字串＝預設）。換照片或恢復預設時，舊照片會刪掉；刪除帳號時也會一起刪。
- 會回傳 `color` 的伺服器函式都多回傳 `avatar`，只接受上面那種格式的路徑（`habitly_avatar_path`），所以不能塞外部網址。之後新增回傳使用者資料的函式，記得也加上 `'avatar', public.habitly_avatar_path(p.data)`。
- 照片讀不到時，畫面會自動退回顏色加第一個字。

## 15. 刪除留言（2026-12-22 已套用）

遷移檔：`supabase-migration-2026-12-22-delete-comment.sql`

- 留言的人和貼文主人都能刪留言，App 一律透過 `delete_habitly_comment` 刪。
- 不要改回直接對 `habitly_post_comments` 下 delete：讀取政策只看得到自己的留言，貼文主人會刪到 0 筆。也不要為此放寬讀取政策，不然會繞過封鎖和檢舉的隱藏規則。

## 16. 社群推播（2026-12-22 已套用）

遷移檔：`supabase-migration-2026-12-22-social-push.sql`；程式：`supabase/functions/habitly-reminders`（`social.js` 整理文字，`index.ts` 負責送）

- 按讚、留言、追蹤、邀請、加入習慣，以及追蹤要求，App 關著也收得到。使用者要在設定打開「社群通知」，並允許瀏覽器通知。
- 沿用每分鐘執行的 `habitly-reminders` 排程，所以最慢約一分鐘會送到。只送 15 分鐘內、還沒讀過的；處理過的記在 `habitly_notifications.pushed_at`、`habitly_follows.request_pushed_at`，不會重複送。
- 同一篇貼文的讚、留言會合併；同一分鐘超過 3 則就合併成一則，只寫有幾則。沒有每天的上限。封鎖的人不會送。
- 點通知會打開那篇貼文（`?post=`）、對方的個人頁（`?u=`）、習慣邀請（`?join=`）或通知列表（`?notifications=1`）。
- 標題和內文在 `social.js` 的 `describe`（合併成一則的在 `socialPayloads`）。名字和動作放在內文最前面，標題被截掉也看得懂。App 裡通知清單的文字是另外一份（`app.js` 的 `notificationText`），兩邊不用一樣，但新增通知種類時都要加。
- 改了雲端函式要重新部署（`verify_jwt` 要關，函式自己會檢查排程暗號）。要先跑 SQL 再部署。

## 17. 每天自動備份（2026-12-22 已套用）

遷移檔：`supabase-migration-2026-12-22-backup.sql`

- Supabase 免費方案沒有內建備份，所以用排程 `habitly-daily-backup` 每天台灣時間 04:15 存一份快照到 `habitly_backup.snapshots`，保留 14 天。內容是帳號（`auth.users`、`identities`、`mfa_factors`）和所有 `habitly_` 資料表（`habitly_push_sent` 除外），之後新增的 `habitly_` 資料表會自動包含。
- 快照裡有 Email、密碼雜湊和兩步驟驗證的金鑰，所以網站和 API 的角色（`anon`、`authenticated`、`service_role`）都讀不到，只能從 SQL Editor 用。不要把 `habitly_backup` 加進 API 的 Exposed schemas，也不要把內容貼到公開的地方。
- 在 SQL Editor 還原：
  1. 看有哪些備份：`select * from habitly_backup.list();`
  2. 先試算缺了什麼（不會改資料）：`select * from habitly_backup.restore('備份時間');`
  3. 確認後補回來：`select * from habitly_backup.restore('備份時間', p_apply => true);`，可以加 `p_table => 'habitly_posts'` 只補一張表，或 `p_user => '使用者 uuid'` 只補一個人。
- 還原只補回「現在不見了」的資料，不會覆蓋還在的。沒指定範圍時，使用者自己刪掉的貼文、留言也會一起回來，所以盡量指定資料表或使用者。
- 只補一個人時，別人在他貼文上的讚和留言要另外用 `p_table` 補。
- 做大改動之前，可以先執行 `select habitly_backup.take();` 多存一份。
- **還沒涵蓋：** 照片和影片的檔案；以及整個 Supabase 專案不見的情況，因為快照和資料放在同一個資料庫。這兩種要另外備份到 Supabase 外面。

## 18. 在 App 內直接邀請好友（2026-12-22 已套用）

遷移檔：`supabase-migration-2026-12-22-direct-invite.sql`

- 按「邀請朋友」時，除了傳連結，也可以直接從粉絲和追蹤中的人選。對方會收到通知，點開就能加入；加入後邀請人也會收到通知。
- 要是那個共同習慣的成員才能邀請。封鎖的人不會出現在名單上，也邀請不到。
- 同一個人、同一個習慣，7 天內只能邀請一次；一個人一天最多邀請 50 次。上限寫在 `invite_habitly_user`。
- 邀請存在 `habitly_notifications`（`type = 'invite'`、`group_id` 是哪個共同習慣），共同習慣刪掉時會一起刪。
- 有開「社群通知」的人，App 關著也會收到邀請，點了會打開 `?join=`。推播文字在 `habitly-reminders/social.js`，改了要重新部署函式。

## 19. 改密碼前確認目前密碼（2026-12-23 已套用）

遷移檔：`supabase-migration-2026-12-23-has-password.sql`

- 「編輯個人檔案 → 更改密碼」會先問資料庫函式 `habitly_has_password()` 這個帳號有沒有密碼。有密碼就一定要填目前密碼；只用 Google / Facebook 登入、沒設過密碼的帳號，畫面會寫「設定密碼」，不用填。
- 函式只回答自己的帳號「有」或「沒有」，沒登入的訪客不能呼叫。
- 目前密碼是 App 確認的：用另一個不存登入狀態的連線試登入，密碼錯就不會更新。
- 想讓伺服器也強制檢查（擋住不經過 App、直接呼叫 API 的情況）：Supabase 後台 → **Authentication → Sign In / Providers → Email**，打開 **Require current password when updating**。App 已經會把目前密碼一起送出，打開後不用改程式，「忘記密碼」的信也照常能用。

## 20. 每日提醒

遷移檔：`supabase-migration-2026-12-23-daily-reminder.sql`；程式：`supabase/functions/habitly-reminders`（規則在 `reminders.js`）。

- 時間存在 `settings.dailyReminder`，只接受 `"06:00"`–`"21:30"`、每 30 分鐘一格；沒有這個欄位、空字串或其他值都當作關閉。和「開始前提醒」（原本叫「習慣提醒」）、「社群通知」的開關互不影響。
- 到了選的時間，今天還有該做的習慣沒做完才送，只寫數量。排程漏跑時，10 分鐘內會補送（已經送出但推播服務回錯誤的不會重送）；手機離線超過 2 小時就不補。
- **不定時**：`settings.randomReminder` 是數字 1、2、3 都當作「開」（以前是每天最多幾次，舊版 App 還會寫），其他值都當作關閉。兩種都有值時只送不定時。**每個習慣一天最多提醒兩次**，整個人一天收到幾則沒有上限。
  - **習慣過了時間**：有設時間的習慣，過了結束時間還沒完成就送；沒有結束時間的是開始 1 小時後。任何時間都送，深夜也送。
  - **兩個時段**：12:00–16:00、18:00–21:30（當地時間）各挑一個時間，到時還沒完成、時間已經過了、也還沒提醒滿兩次的習慣才算；一個都沒有就不送。時間用「帳號＋當地日期＋時段」算出來，不用存；規則在 `reminders.js` 的 `randomReminderTimes`，改了的話當天的時間會跟著變。
  - 所以有時間的習慣是剛過時間一次、下一個時段再一次（晚上那個時段之後才過時間的只有一次）；不限時間的是下午一次、晚上一次。
  - 同一個習慣的兩次至少隔 30 分鐘（`HABIT_GAP_MINUTES`），時段太接近時把第二次延後到滿 30 分鐘。
  - 當天把時間改得更晚，新的時間過了會再提醒，但那天合計還是最多兩次。
  - 過了午夜才結束的，看的是習慣那天有沒有完成，次數也算在那天。
  - 同時要提醒的習慣合併成一則，每個都算提醒過一次。通知裡的數量只算這一則提醒的習慣；固定時間的算今天到那時為止該做還沒做的，開始時間到了就算。
  - 每一則用不同的 `tag`（`random-日期-時分`，例如 `random-2026-12-25-1357`），每一則都會響，也會各自留在通知中心。不共用同一個，是因為 iPhone 和 Firefox 不支援 `renotify`，第二則以後可能不會響。同一則重複送到時 `tag` 一樣，只會蓋掉前一則；所以也不帶 `renotify`，帶了反而會響兩次。
  - 該送的時間過了 10 分鐘就不補送，中途才開啟的人才不會因為早就結束的習慣立刻收到。
  - 送出紀錄：`@unfinished-1-習慣 id`、`@unfinished-2-習慣 id` 是那個習慣那天的第幾次；`@random-12`、`@random-18` 是那個時段送過了。送之前一起登記，排程重疊時其中一筆重複就整批退回、重新計算，所以不會超過兩次。不需要另外執行 SQL。
- **通知文字**：都在 `reminders.js`，每一種有好幾句輪流，中英文要一起改。

  | 哪一種 | 什麼時候用 | 在哪裡改 |
  |---|---|---|
  | `start` | 習慣快開始；剩 2 分鐘以內固定用 `START_NOW_COPY` | `START_COPY` |
  | `missed2` | 這一則裡的習慣全部都是第二次提醒 | `COUNT_COPY` |
  | `afternoon`、`evening` | 有習慣是因為下午或晚上的時段才送的 | `COUNT_COPY` |
  | `missed` | 其他的不定時提醒 | `COUNT_COPY` |
  | `daily` | 使用者自己選的固定時間 | `COUNT_COPY` |

  - 不定時提醒照 `missed2` → `afternoon`／`evening` → `missed` 的順序選。凌晨送的不會用到下午、晚上的句子。
  - 輪到哪一句是算出來的，不是亂數：每天往下一句，同一天的第二、三則跳著選，晚幾分鐘補送也是同一句。一天太多則、句子不夠輪時，隔天會重複。
  - 除了 `start`，都不能出現習慣名稱，鎖定畫面旁人看得到。
  - 不定時的數量不是今天全部，不能寫「今天還有」「只剩」。固定時間的可以寫「今天還有」。兩種都不能寫「做完就全部完成」。
  - `missed2` 不能寫「今天不會再吵你」，別的習慣還是會提醒。
  - 只改文字不用執行 SQL，重新部署函式就好。沒開推播的裝置由 App 自己跳提醒，文字在 `app.js` 的 `checkHabitReminders`，是另外一份。
- 不算：略過、休息日、自訂頻率（當天有「加做」的除外）、開始時間還沒到的、今天已經記成「沒做到」的（「進行中」照算）、名稱沒改、沒打過卡、也沒拿去邀請朋友（`groupId`）的範例習慣。範例習慣的 id 和名稱寫在 `SAMPLE_HABITS`，App 的 `initialAppData` 改了要一起改。
- 14 天沒打開 App，每日提醒（固定時間和不定時）就暫停。看 `auth.sessions.updated_at`（打開 App 會更新登入憑證，不管哪台裝置）和推播裝置的登記時間，取比較新的。
  - 已知限制：分頁或電腦上的 App 一直開在畫面上的人，登入憑證會自動更新，看起來像一直有在用，14 天後可能不會暫停。先不處理。
- 固定時間送過的記在 `habitly_push_sent`（`habit_id = '@daily-reminder'`），一個人一個日期一次。所有送出紀錄留 30 天，刪除帳號時一起刪。
- 社群通知、每日提醒、開始前提醒同時進行，一種卡住不會擋住其他的。開始前提醒沒有則數上限，快開始的先送；一個人很多則時每次送 20 則，大家輪流。執行超過 50 秒就不再送新的，留給下一分鐘的排程接著送（社群通知也是）；雲端函式最多跑 150 秒（免費方案）。
- 推播網址本身就是祕密，執行紀錄只寫主機名稱、狀態碼和錯誤種類。
- 推播裝置只收已知推播服務的主機：`fcm.googleapis.com`（Chrome 和多數 Chromium 瀏覽器）、`jmt17.google.com`（Chrome 的 Beta、Dev、Canary）、`updates.push.services.mozilla.com`（Firefox）、`*.push.apple.com`（Safari、iPhone）、`*.notify.windows.com`（Windows 版 Edge）。登記時和送出前各檢查一次，清單在 `save_habitly_push_subscription` 和 `reminders.js` 的 `PUSH_ENDPOINT`，要一起改。用其他推播服務的瀏覽器登記不了，只能開著 App 時提醒。
  - 重新執行 `supabase-migration-2026-12-23-rate-limits.sql` 會把主機檢查蓋掉，之後要再執行一次這份 SQL。

- 開始前提醒也不算沒用過的範例習慣；自己改過時間的照送。沒有時段限制：00:00–00:09 開始的習慣，前一天深夜就提醒，該不該做和「提醒過了」都看習慣那天的日期。
- 開始前提醒送過的記成「習慣 id@開始時間」（例如 `habit-1766000000000@09:00`），日期是習慣那天。
  - 提醒過之後把時間改得更晚（只改那天，或改平常的時間都算），新的時間前 10 分鐘會再提醒一次。同一個時間不會重複；改早幾分鐘也不會，因為剛剛才提醒過。已經完成或略過的不提醒。
  - 時間先看 `schedule[日期]` 裡那個習慣的 `startTime`，沒有才用習慣自己的。同一天同一個習慣只能有一筆，有兩筆時只看第一筆。伺服器不看 `customTime`。
  - 通知的 `tag`：那天第一次提醒是 `reminder-習慣 id-日期`，和 App 自己跳的（`checkHabitReminders`）一樣，兩邊都送時只會蓋掉前一則，不會響兩次；改時間後的再次提醒，後面多加 `-開始時間`，才會再響。
- **社群通知**任何時間都送，沒有每天的上限。同一分鐘超過 3 則合併成一則。

**部署**

1. 執行 SQL。
2. 部署 `habitly-reminders`，`index.ts`、`reminders.js`、`social.js`、`webpush.js`、`feedback.js` 五個檔案都要上傳，`verify_jwt` 要設成 `false`（函式自己檢查排程暗號，開了排程會被擋下）。
3. 看下一分鐘的排程回應：`select created, status_code, content from net._http_response order by created desc limit 3;`。`status_code` 要是 200，`content` 裡有 `daily`、`social`、`errors`，`social` 裡沒有 `error`，`errors` 是 0。
   - 排程只等 20 秒：推播服務卡住時 `status_code` 可能是空的，不代表失敗，看下一分鐘的。
4. 正常之後前端再上線。

**退回**

- 只想恢復原本的上限（不定時每天最多 1～3 次、社群每天 5 則、開始前提醒每次 5 則）：先執行這段，馬上重新部署 git `be15e1a` 的四個檔案。沒先執行的話，幾分鐘內剛收到不定時提醒的人可能再收到一次。只新增紀錄，可以重複執行。要退到更舊的版本，也要先執行這段。

<!-- 退回不定時 -->
```sql
insert into public.habitly_push_sent (user_id, habit_id, local_date, sent_at)
select sent.user_id,
       '@random-reminder-' || ((profile.data->'settings'->>'randomReminder')::int - case sent.habit_id when '@random-12' then 1 else 0 end),
       sent.local_date, sent.sent_at
from public.habitly_push_sent sent
join public.habitly_profiles profile on profile.user_id = sent.user_id
where sent.local_date >= current_date - 1
  and case sent.habit_id
        when '@random-12' then profile.data->'settings'->>'randomReminder' in ('2', '3')
        when '@random-18' then profile.data->'settings'->>'randomReminder' in ('1', '2', '3')
        else false
      end
on conflict do nothing;
```

- 只想拿掉「改時間後再提醒一次」：先執行這段，馬上重新部署 git `a8576da` 的四個檔案。沒先執行的話，10 分鐘內提醒過的人可能再收到一次。只新增紀錄，可以重複執行。

<!-- 退回提醒 -->
```sql
insert into public.habitly_push_sent (user_id, habit_id, local_date, sent_at)
select user_id, left(habit_id, -6), local_date, max(sent_at)
from public.habitly_push_sent
where habit_id ~ '@[0-9]{2}:[0-9]{2}$' and local_date >= current_date - 1
group by 1, 2, 3
on conflict do nothing;
```

- 重新部署上一版的四個檔案（內容在 git `2c1cfcd`，一樣 `verify_jwt=false`），SQL 不用退。留著的主機檢查和新欄位，舊函式都能用。
- 只想拿掉不定時：改用 git `a05d647` 的四個檔案，每日提醒照常，社群通知會回到沒有上限；選不定時的人會收不到提醒，前端要先收起這個選項。
- 退到 `2c1cfcd` 就不會送每日提醒，前端的入口要一起收起來。
- 舊函式每分鐘會把 `habitly_push_sent` 刪到剩 3 天，30 天的紀錄會不見，救不回來（每日備份不含這張表）。要留的話先匯出再退回。

## 21. 發文前後的人潮（2026-12-26，空間保護已套用；登記推播變快那段還沒）

遷移檔分兩份：

- `supabase-migration-2026-12-26-launch-guard.sql`：照片影片的空間保護，**已套用**。
- `supabase-migration-2026-12-26-push-register-speed.sql`：登記推播變快，**還沒套用**，不急。函式裡有原本就有的 `delete`（只留最近用過的 10 台裝置），連接器會跳出確認，要有人在旁邊按。

當晚的檢查表：[`supabase/launch-check.sql`](supabase/launch-check.sql)（只讀不寫）。

最先滿的會是寄信。從 Instagram 點進來的人在內建瀏覽器裡不能用 Google 登入，多半用 Email 註冊，每個人至少要寄一封確認信。

- **兩道寄信上限**，滿了之後新的人就註冊不了（帳號不會留下來，晚點可以重新註冊）：
  - Supabase：**Authentication → Rate Limits → 每小時寄信數**，用自己的寄信服務時預設 30。2026-12-26 已調到 100。
  - Resend 免費方案：一天 100 封，台灣早上 8 點歸零。升級 Pro（每月 US$20、50,000 封）就沒有每天的上限；升級後 Supabase 那邊再調到 500。先不升級，一天寄到 70 封時再決定。
- **照片影片空間**：免費方案整個網站 1 GB，流量每月 5 GB。每個人最多 300 MB、3000 個檔案；全站到 800 MB 停收影片，到 950 MB 照片影片都停收，其他功能照常。數字寫在 `habitly_check_upload`，升級付費方案後要調高。
- **資料庫**：本機用 3,000 個假帳號、15,000 則貼文測過，動態、通知、搜尋都不用調整。
- **當晚**：發文後 15 分鐘、1 小時、睡前，各執行一次 `supabase/launch-check.sql`。
  - 寄信快滿：照上面調高或升級。不要為了省信關掉 **Confirm email**，關掉後任何人都能用別人的 Email 註冊。
  - 很多人沒點確認信：先看 Resend 後台有沒有寄出、有沒有被退回，再用自己的信箱註冊一次，看是不是進了垃圾信。

## 22. 舊通知不替別人打開（資料庫和函式 2026-12-27 已上線，網頁還沒比對）

登出後，舊的邀請通知還留在手機上。下一個人在登入畫面點開它再登入，邀請會變成他的。

做法：每則社群推播多帶一個 `to`，是收件人的代碼。App 登入後查自己的代碼，不一樣就不打開。代碼用只有伺服器知道的推播私鑰算出來，看不出是誰，拿別人的使用者 ID 也算不出來。提醒不帶，因為它只會打開首頁。

照這個順序上線，每一步單獨上都不會壞：

1. 執行 `supabase-migration-2026-12-26-push-recipient.sql`：新增 `get_habitly_push_code()`，還沒有人呼叫。
2. 部署 `habitly-reminders`：推播開始帶 `to`，舊網頁會忽略。
3. 網頁（`sw.js`、`app.js`）開始比對。沒有 `to` 的舊通知照樣打開。

**退回**：網頁先退，再退函式。`get_habitly_push_code()` 留著沒有影響；要拿掉就在網頁退回後執行 `drop function if exists public.get_habitly_push_code();`。

**注意**：換推播金鑰時代碼會跟著變，換之前送出的通知點了不會打開。算法在 `social.js` 的 `recipientCode` 和這個資料庫函式各有一份，要改就一起改。

同一版函式也修好：秋天時鐘調慢的那晚，不定時提醒不會再因為同一個時間出現兩次而多送一次。

## 23. 拿掉「傳送測試通知」（2026-12-27 都已上線）

遷移檔：`supabase-migration-2026-12-27-remove-push-test.sql`；程式：`supabase/functions/habitly-reminders`。

全部做完了：函式 2026-12-27 23:08 部署（第 12 版），和意見回饋一起。

1. ✅ 網頁拿掉按鈕並上線（12/27 03:07）。
2. ✅ 確認沒有人再按：上線後是 0 台。查詢只讀，每台裝置只記最近一次：

   ```sql
   select count(*) as 上線後還按過的裝置, max(test_requested_at) as 最近一次
   from public.habitly_push_subscriptions
   where test_requested_at > timestamptz '2026-12-27 03:07+08';
   ```

3. ✅ 執行遷移檔（12/27 03:14）。`request_habitly_push_test` 改成只回說明，還沒更新的分頁按了會看到「這個功能還在更新，請晚一點再試。」
4. 等 2 分鐘，讓已經按下去的送完。
5. **還沒做**：部署函式，和第 24 節一起部署，做法和檢查見第 20 節。部署前回應裡還會有 `test`，數字都是 0；部署後就沒有了。

第 3、5 步不能對調：函式先拿掉的話，舊分頁會一直說「傳送中」，卻永遠收不到。

- 說明文字裡的 `does not exist` 不能拿掉，舊網頁靠它判斷「功能還在更新」，沒有的話會說成網路問題。
- `habitly_push_subscriptions` 的 `test_requested_at`、`test_requested_by` 和索引都留著，也沒有清資料。留著才能直接退回舊版函式。
- 重新執行 `supabase-migration-2026-12-23-daily-reminder.sql` 會把舊的 `request_habitly_push_test` 帶回來，之後要再執行一次這份。

**退回**：先部署 git `0d05e36` 的四個檔案，再執行 `supabase-migration-2026-12-23-daily-reminder.sql` 裡建立 `request_habitly_push_test` 的那一段（從 `create or replace` 到 `grant`）。不要整份重跑，不然 `save_habitly_push_subscription` 也會變回那一版。網頁也要退回，按鈕才會回來。

## 24. App 內意見回饋（2026-12-27 已上線）

遷移檔：`supabase-migration-2026-12-27-feedback.sql`；程式：`supabase/functions/habitly-reminders` 的 `feedback.js`（信的內容和額度）和 `index.ts` 的 `sendFeedback`（登記和補寄）。

使用者在設定打字送出 → `submit_habitly_feedback` 存進 `habitly_feedback` → 每分鐘的排程寄到我們的信箱。存好就算送出成功，不等寄信。

- **誰看得到**：任何使用者都讀不到，包括自己送的。要看全部的意見，到 Supabase 後台的 Table Editor。
- **可以回覆**：使用者有勾，才在寄信那一刻查他的 Email，放在回覆地址；資料表不存 Email。沒勾的信裡沒有 Email、暱稱和使用者 ID。舊帳號的系統 Email 當成沒有 Email。
- **次數**：10 分鐘 3 則、一天 5 則。10 分鐘是固定的一格（例如 10:00～10:10），剛好跨格時可以多送。
- **額度**：一天最多寄 20 封意見信；當天確認信、意見信、檢舉信加起來估到 70 封就先停，把額度留給新朋友的確認信。台灣早上 8 點重新算，沒寄的會接著寄。數字在 `feedback.js` 的 `FEEDBACK_DAILY`、`MAIL_RESERVE`。
- **補寄**：失敗後隔 1、2、5、15、30 分鐘再試，之後每小時一次；金鑰或設定不對時最多隔 10 分鐘。同一則用同一個防重複代碼，24 小時內重試不會重寄。
- **保存**：滿 180 天由排程清掉；刪除帳號時一起刪，還沒寄的也不寄。備份最多再留 14 天。已經寄到信箱的信不會跟著刪。

**密鑰**（由帳號擁有者自己貼，不要放進程式碼、文件或對話）：Supabase 後台 → **Edge Functions → Secrets**

- `RESEND_API_KEY`：Resend 的新金鑰，權限 **Sending access**，網域只限 `auth.habitlyclub.com`。不要和登入信共用同一把，之後才能分開停用。
- `FEEDBACK_TO`：收意見的信箱。專案是公開的，地址只放在這裡。

兩個都貼好才會開始寄。沒貼之前意見照樣存著，貼好的下一分鐘自動補寄，不用重新部署。

**上線順序**

1. 執行遷移檔。
2. 部署函式，五個檔案（多了 `feedback.js`），`verify_jwt` 一樣是 `false`。第 23 節的最後一步也一起完成。
3. 看下一分鐘的排程回應（做法見第 20 節）：多了 `feedback`，裡面沒有 `error`。
4. 貼上兩個密鑰。
5. 用自己的帳號送一則，確認信箱收得到，而且不在垃圾信件匣。
6. 網頁上線，隱私權政策一起更新。

**寄不出去時**：看卡住的原因，只有狀態碼，沒有內容。

```sql
select mail_error as 原因, count(*) as 則數, max(mail_attempts) as 最多試過幾次, min(created_at) as 最早一則
from public.habitly_feedback where mailed_at is null group by 1;
```

- 原因是空的：還沒貼密鑰，或今天的額度用完了。
- `401`、`403`：金鑰不對、被停用，或寄件網域沒有驗證。換好後 10 分鐘內會自動補寄。
- `422`：多半是 `FEEDBACK_TO` 的地址格式不對。
- `429`：Resend 今天或這個月的額度用完了，會自動再試。
- `409 concurrent_idempotent_requests`：上一次還在處理，會自動再試。

`409 invalid_idempotent_request` 不會出現在這裡：它表示同一則 24 小時內已經寄過，只是再試時內容變了（例如逾時後對方改了 Email）。這種直接當成已經寄出，不再寄第二封，`mail_error` 會留著這個代號。信箱裡的是第一次寄的內容。

**退回**：網頁先收起入口，再部署 git `0d05e36` 的四個檔案。資料表和函式留著沒有影響，已經收到的意見也不會不見。舊版函式不會清滿 180 天的意見，長期退回時要另外手動清，才符合隱私權政策。只想先停寄信的話，刪掉 `RESEND_API_KEY` 這個密鑰就好，意見會繼續存著。

## 25. 只有核准的粉絲看得到（2026-12-28 已上線）

沒有公開帳號了。追蹤一律先送要求，對方核准後才看得到貼文、參加的共同習慣、完成日期、粉絲和追蹤中名單。追蹤是單向的。

- 伺服器不看設定裡的 `private`，舊版網頁存什麼都不會變回公開。設定的內容沒有動。
- 已經核准的追蹤全部保留。共同習慣的夥伴互看完成日期、邀請、封鎖、檢舉、搜尋都不變。
- 每次核准都會通知對方，同兩個人一天最多 3 次。

**上線**（一定要先資料庫、後網頁；反過來的話，實際會比畫面說的更公開）

1. 執行 `supabase-migration-2026-12-28-followers-only.sql`。推播函式不用重新部署。
2. 執行下面這段，確認三個數字：`看得到` 是 0、`已核准` 和執行前一樣、`私人` 是 true。
3. 接著上網頁。

```sql
-- 用一個不存在的人當陌生人，只讀不寫
begin;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000000","role":"authenticated"}';
select
  (select count(*) from public.habitly_posts where public.habitly_can_view_post(id)) as 看得到,
  (select count(*) from public.habitly_follows where status = 'accepted') as 已核准,
  (select bool_and(public.habitly_is_private(user_id)) from public.habitly_profiles) as 私人;
rollback;
```

**退回**：網頁可以退回舊版。資料庫的函式出問題時，執行 `supabase-rollback-2026-12-28-followers-only.sql`，它換回舊函式，但仍然只有粉絲看得到。**不可以把資料庫退回公開規則**：大家以為只有粉絲看得到才發的貼文，會馬上變成所有登入的人都看得到。

## 26. 處理檢舉和停用帳號（還沒上線）

遷移檔：`supabase-migration-2026-12-28-report-alerts.sql`；信的內容在 `supabase/functions/habitly-reminders/report.js`，寄送在 `index.ts` 的 `sendReports`。

有人檢舉 → 一分鐘內寄信到 `FEEDBACK_TO` 的信箱 → 我們到 Supabase 後台的 **SQL Editor** 處理。信裡已經放好可以貼上執行的指令。

信裡沒有檢舉的人是誰。對方寫的補充說明可能會提到自己，所以信裡只提醒有寫，內容到後台看。

### 收到檢舉後

**盡量在 24 小時內處理完。**

1. **看內容**：列出全部還沒處理的檢舉。

   ```sql
   select * from habitly_admin.reports();
   ```

   - 有照片時，`照片` 欄是檔案位置：到 **Storage → habitly-post-images** 找同一個檔名。
   - 查這個人以前有沒有被停用過：`select * from habitly_admin.suspended();`
   - 不要告訴被檢舉的人是誰檢舉的。

2. **決定怎麼做**：

   | 情況 | 做法 |
   |---|---|
   | 沒有違規 | 標成不成立 |
   | 一則內容違規 | 隱藏那則 |
   | 一直騷擾別人、假帳號、垃圾帳號，或內容很嚴重 | 隱藏那則，再停用帳號 |
   | 有人可能有危險，或內容可能違法 | 先隱藏和停用，不要刪資料，再找警方或律師 |

3. **執行**（把編號、使用者 ID 和原因換掉。原因只有我們看得到，一定要寫）：

   ```sql
   -- 隱藏：除了作者以外的人都看不到，同一則的檢舉一起標成已處理
   select habitly_admin.hide('檢舉編號', '原因');

   -- 沒有違規，或隱藏錯了要恢復：內容重新顯示，同一則的檢舉一起標成不成立
   select habitly_admin.dismiss('檢舉編號');

   -- 停用被檢舉的帳號（用檢舉編號，對方改了使用者 ID 也不會停錯人；帳號已刪除會告訴你）
   select habitly_admin.suspend_reported('檢舉編號', '原因');

   -- 停用帳號：不是從檢舉來的才用這個，先確認使用者 ID 沒有打錯
   select habitly_admin.suspend('使用者ID', '原因');

   -- 恢復帳號
   select habitly_admin.restore('使用者ID');
   ```

4. **確認**：再執行一次第 1 步的指令，處理好的不會再出現。停用帳號時，只有「檢舉帳號」的會一起標成已處理，他的貼文和留言要不要隱藏另外決定。

不要直接在 Table Editor 改 `status`：改成 `resolved` 不會隱藏內容。

**檢舉的人刪了帳號，怎麼恢復隱藏的內容**：他的檢舉會一起刪掉，`dismiss` 就找不到那個編號，但內容還是隱藏的。先列出我們隱藏的內容，再用「內容編號」恢復：

```sql
select * from habitly_admin.hidden();
select habitly_admin.unhide('內容編號');
```

### 停用之後

- **不能做**：發文、留言、編輯貼文和留言、按讚、追蹤、核准追蹤、邀請、建立和加入共同習慣。他會看到「你的帳號已停用」和客服信箱。
- **別人看不到**：他的個人頁、貼文、留言、搜尋結果、在共同習慣裡的完成日期，還有他造成的通知。別人看到的和帳號不存在一樣，不會說是停用。
- **他發出的邀請連結打不開**。他建立的共同習慣，別人也不能再加入；已經在裡面的人照常使用。
- **仍然可以**：登入、記錄習慣、看原本看得到的人、寫意見給我們、看和刪除自己的資料。
- **恢復後**：追蹤、貼文、留言、讚全部回來，和停用前一樣。
- 數字可能差一點：他留過的讚和留言還算在數量裡，但看不到內容。

### 這個做法擋不住的

- **照片**：隱藏貼文或停用帳號後，拿到照片網址的人還是打得開。一定要讓照片消失時，到 Storage 刪掉那個檔案；刪了救不回來，先確認。
- **上傳照片**：被停用的人不能發文，但懂技術的人還是可以直接把照片傳到公開空間 `habitly-post-images`，再把網址貼到別的地方。App 裡不會出現，檔案大小、格式和總容量的限制照樣有效。發現時到 Storage 他的資料夾（名稱是帳號編號）刪掉。
- **被猜到停用**：畫面和訊息都不會說誰被停用。但懂技術的粉絲直接讀追蹤資料表，會看到自己還追蹤著一個找不到的人；封鎖和刪除帳號都會刪掉追蹤，所以推得出對方是被停用。看不到停用原因，也看不到他的內容。
- **換帳號**：被停用的人可以刪掉帳號、用新的 Email 重新註冊，停用紀錄會跟著刪掉。

### 信的額度

- 一天最多 20 封，同一個人的檢舉一天最多寄 5 封。每個人的第一則先寄，有人亂檢舉也不會擋住別人。
- 檢舉信比意見信先寄。確認信、意見信、檢舉信加起來估到 70 封就先停，台灣早上 8 點後接著寄。
- 沒寄出去的都還在 `habitly_admin.reports()` 裡。`supabase/launch-check.sql` 的最後一行也會提醒。
- 重寄時用第一次存下來的同一份內容（`mail_text`，寄出後清空），所以信裡的人數和狀態是第一次寄的時候的，最新狀況看 `habitly_admin.reports()`。內容不同的話 Resend 會拒絕。
- 失敗後的補寄方式和意見信一樣，看第 24 節。卡住的原因：

  ```sql
  select mail_error as 原因, count(*) as 則數, min(created_at) as 最早一則
  from public.habitly_reports where mailed_at is null and status = 'open' group by 1;
  ```

### 上線順序

一定要先資料庫、後函式。反過來的話，檢舉信和意見信都會先停寄，補上 SQL 後會自己恢復；推播和提醒不受影響。

1. 執行 `supabase-migration-2026-12-28-report-alerts.sql`。
2. 部署函式，六個檔案（多了 `report.js`），`verify_jwt` 一樣是 `false`。金鑰和收件信箱沿用第 24 節的，不用再設定。
3. 看下一分鐘的排程回應（做法見第 20 節）：多了 `reports`，裡面沒有 `error`。
4. 用自己的兩個帳號試：一個檢舉另一個，確認收到信；停用再恢復，確認畫面正常。

### 退回

- **信有問題**：部署回 git `f8fe11b` 的五個檔案，SQL 不用動。
- **動態、通知或發文壞掉，而且確定是這份 SQL 造成的**：執行 `supabase-rollback-2026-12-28-report-alerts.sql`。執行後停用的帳號和我們隱藏的內容會重新出現，修好後重新執行遷移檔就會恢復生效。只有核准的粉絲看得到，這點不受影響。

## 已知風險與之後可以做的事

1. **舊帳號的系統 Email 已改到自己的網域。**
   舊的雲端帳號以前用 `ID@habitly.app` 當登入 Email，而 `habitly.app` 是別人的網域：萬一有人買下它並開始收信，就能用重設密碼的信搶走舊帳號。
   - 執行 `supabase-migration-2026-12-14f.sql` 後，這些帳號改用 `ID@users.habitlyclub.com`。App 用使用者 ID 登入時先試新地址，找不到再試舊地址，所以 SQL 跑之前、之後都能登入。
   - **`users.habitlyclub.com` 不可以設定 MX 紀錄或收信轉寄**（包括 Cloudflare Email Routing 的萬用收件）。一旦能收信，任何收得到信的人都能重設舊帳號的密碼。
   - 也請舊帳號使用者到「設定 → 帳號與安全」補上自己的 Email，才能用信件找回密碼。
   - `habitlyclub.com` 記得開自動續約；過期被別人買走，就等於把舊帳號交出去。
2. **兩步驟驗證已經在伺服器端強制**（見第 10 節）。剩下的小問題：在 A 裝置開啟驗證後，B 裝置上原本的登入會讀不到資料、顯示「請重新登入並完成驗證」，要登出再登入一次。
3. **舊帳號忘記密碼、又還沒補 Email：** 沒辦法用信件找回，只能由你用 Supabase 的管理 API（`auth.admin.updateUserById`）幫他設定新密碼。
4. **外洩密碼檢查（HaveIBeenPwned）沒開**：這是 Supabase Pro 方案才有的功能。
5. **DMARC 已設定（2026-12-19）**：Cloudflare DNS 有一筆 TXT，名稱 `_dmarc`，內容 `v=DMARC1; p=quarantine; adkim=r; aspf=r; rua=mailto:e774846249c4478a949b2178d39b861a@dmarc-reports.cloudflare.net;`。假冒 `habitlyclub.com`（包括 `auth.`、`users.` 等子網域）寄出、沒通過 SPF/DKIM 的信會被丟進垃圾郵件；Resend 寄的系統信件兩項都有通過。
   - DMARC 報告已開啟（2026-12-20）：`rua=` 是 Cloudflare **Email → DMARC Management** 提供的專用收件地址，不是個人信箱（DNS 是公開的，不要把自己的 Email 寫進去）。報告在 Cloudflare 後台的 DMARC Management 頁面看，會列出哪些服務用這個網域寄信，以及每個來源的通過率。
   - 要改 `p=` 之類的設定時，保留 `rua=` 那段，不然報告會斷掉。
   - 之後如果用別的服務（例如電子報）以 `@habitlyclub.com` 寄信，要先在那個服務設定好這個網域的 SPF/DKIM，不然信會進垃圾郵件。
6. **公開的貼文照片和大頭貼**：貼文照片和大頭貼放在公開的儲存空間，拿到網址的人不用登入也看得到（貼文照片網址是隨機的，猜不到；大頭貼的網址包含使用者 id 和上傳時間）。不是粉絲的人拿到網址也打得開。
7. **本機帳號模式的密碼**：沒有連上雲端時（或很早期的本機帳號），密碼是明文存在瀏覽器的 localStorage 裡，只用來把舊資料搬進雲端帳號。正式網站一律用雲端登入，不受影響。

## 部署後怎麼確認

1. 打開舊網址 `https://alan123456789581-glitch.github.io/Habitly/` 和 `https://www.habitlyclub.com/`，都會轉到 `https://habitlyclub.com/`。
2. 用真的 Email 註冊 → 收到確認信 → 點連結回到網站 → 自動建立個人檔案。
3. 登出 → 「忘記密碼？」→ 收信 → 設定新密碼 → 用新密碼登入。
4. 設定 → 兩步驟驗證 → 用驗證器掃 QR code → 登出再登入，要輸入驗證碼。
5. 用 Google、Facebook 登入；在設定裡連結和解除連結。
6. 舊帳號用使用者 ID 登入 → 設定裡補上 Email → 之後改用 Email 登入。
