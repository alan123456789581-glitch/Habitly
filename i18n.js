// 英文介面：App 的文字都是用中文寫的，選英文時由這裡把畫面上的中文換成英文
// - EN：整段文字對照（畫面上一段文字完全等於左邊時換成右邊）
// - PATTERNS：含數字、名稱的句子（例如「連續 3 天」）
// - 畫面有新內容時（MutationObserver）自動翻譯；使用者自己寫的貼文、留言、筆記不翻
// 新增或修改 App 裡的中文時，記得在這裡補上英文
(function () {
  const CJK = /[　-〿一-鿿＀-￯]/;
  const SKIP = "script, style, textarea, code, [contenteditable], [data-i18n-skip], .post > p, .comment-main > p, .journal-note, .group-post-main > span";
  const ATTRIBUTES = ["placeholder", "aria-label", "title", "alt"];
  // 同一個詞在不同地方意思不同時，照位置另外翻（「設定」在側欄是 Settings，在帳號與安全的按鈕是 Set up）
  const CONTEXT = [[".setting-row .small-btn", { 設定: "Set up" }]];
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const DAYS = { 日: "Sun", 一: "Mon", 二: "Tue", 三: "Wed", 四: "Thu", 五: "Fri", 六: "Sat" };
  const DAYS_LONG = { 日: "Sunday", 一: "Monday", 二: "Tuesday", 三: "Wednesday", 四: "Thursday", 五: "Friday", 六: "Saturday" };
  const plural = (count, word, many = `${word}s`) => `${count} ${Number(count) === 1 ? word : many}`;
  const streak = (count, unit) => (unit === "次" ? `${count} in a row` : `${count}-day streak`);

  const EN = {
    // 登入、註冊
    "Habitly｜把小事做成大事": "Habitly | Small steps, big change",
    "建立你的日常": "Build your everyday",
    "登入 Habitly": "Log in to Habitly",
    "建立 Habitly 帳號": "Create a Habitly account",
    "登入後繼續管理你的習慣與日程。": "Log in to keep managing your habits and schedule.",
    "建立帳號後開始養成你的第一個習慣。": "Create an account to start your first habit.",
    "使用者 ID": "User ID",
    "例如：anlin": "e.g. anlin",
    "密碼": "Password",
    "輸入密碼": "Enter password",
    "登入": "Log in",
    "暱稱": "Nickname",
    "你的暱稱": "Your nickname",
    "至少 6 個字元": "At least 6 characters",
    "建立帳號": "Create account",
    "還沒有帳號？註冊": "No account yet? Sign up",
    "已經有帳號？登入": "Already have an account? Log in",
    "這個使用者 ID 已經被使用。": "This user ID is already taken.",
    "使用者 ID 或密碼錯誤。": "Incorrect user ID or password.",
    "請填寫暱稱、使用者 ID，並使用至少 6 個字元的密碼。": "Enter a nickname and user ID, and use a password of at least 6 characters.",
    "註冊失敗，請稍後再試。": "Sign-up failed. Please try again later.",
    "註冊成功，請依郵件完成驗證後登入。": "Signed up! Verify your email, then log in.",
    "無法讀取帳號資料：": "Couldn't load account data: ",
    "無法取得登入狀態：": "Couldn't check login status: ",

    // 導覽、側邊欄
    "更多選項": "More options",
    "主要導覽": "Main navigation",
    "主要導覽（手機）": "Main navigation (mobile)",
    "總覽": "Overview",
    "我的習慣": "My habits",
    "日程表": "Calendar",
    "社群": "Community",
    "設定": "Settings",
    "開始你的第一天吧！": "Start your first day!",
    "保持下去，明天也要加油！": "Keep it up — see you tomorrow!",
    "搜尋": "Search",
    "搜尋習慣、朋友...": "Search habits, friends...",
    "搜尋我的習慣…": "Search my habits…",
    "搜尋我的習慣": "Search my habits",
    "搜尋結果": "Search results",
    "關閉": "Close",
    "通知": "Notifications",
    "編輯個人檔案": "Edit profile",
    "登出": "Log out",
    "登出失敗：": "Couldn't log out: ",
    "還有變更沒有同步到雲端，現在登出就會遺失。確定要登出嗎？": "Some changes haven't synced to the cloud and will be lost if you log out now. Log out anyway?",
    "還沒同步到雲端，連上網路後會自動再試": "Not synced yet — will retry when you're back online",
    "瀏覽器儲存空間已滿，最新的變更可能沒有存到這台裝置。請刪除一些照片或影片後再試。": "Browser storage is full, so your latest changes may not be saved on this device. Delete some photos or videos and try again.",

    // 總覽
    "早安，": "Good morning, ",
    "午安，": "Good afternoon, ",
    "晚安，": "Good evening, ",
    "今天也一起，把理想變成日常。": "Let's turn goals into everyday life, today too.",
    "本週完成率": "This week's completion",
    "本週完成率怎麼算": "How this week's completion is calculated",
    "完成第一個習慣後開始累積": "Complete your first habit to start counting",
    "本週還沒有安排習慣": "No habits scheduled this week",
    "累積打卡": "Total check-ins",
    "次": "times",
    "天": "days",
    "每一次完成都會留在你的紀錄裡": "Every check-in stays in your record",
    "最佳連續紀錄": "Best streak",
    "開始你的第一個紀錄": "Start your first record",
    "今日習慣": "Today's habits",
    "完成每天的小目標，累積不平凡的自己。": "Small daily goals add up to something remarkable.",
    "查看日程表 →": "View calendar →",
    "本週進度": "This week",
    "保持穩定，你做得很棒！": "Steady progress — you're doing great!",
    "進度不錯，再加把勁！": "Good progress — keep pushing!",
    "慢慢來，每完成一次都算數。": "Take it slow — every check-in counts.",
    "新的一週開始了，從今天的第一個習慣做起。": "A new week begins — start with today's first habit.",
    "這週還沒有完成紀錄，今天就開始吧。": "No check-ins yet this week — start today.",
    "這週到今天還沒有要做的習慣。": "Nothing has been due so far this week.",
    "新增第一個習慣後，這裡會顯示每天的完成比例。": "Add your first habit to see your daily completion here.",
    "本週": "This week",
    "社群最新動態": "Latest from the community",
    "看看大家在養成什麼習慣": "See what habits everyone is building",
    "查看全部 →": "See all →",
    "今天沒有要做的習慣，好好休息吧。": "Nothing due today — enjoy the rest.",
    "還沒有習慣，到「我的習慣」新增第一個吧。": "No habits yet — add your first one in \"My habits\".",

    // 我的習慣
    "習慣管理": "Habits",
    "打卡、看進度，點習慣就能看完整紀錄。": "Check in and track progress. Tap a habit to see its full history.",
    "新增習慣": "Add habit",
    "＋ 新增習慣": "＋ Add habit",
    "還沒有習慣": "No habits yet",
    "按「＋ 新增習慣」建立第一個習慣，之後每天在這裡打卡。": "Tap \"＋ Add habit\" to create your first habit, then check in here every day.",
    "今天要做": "Due today",
    "沒有固定日子，做了就打卡": "No fixed days — check in whenever you do it",
    "其他日子": "Other days",
    "習慣狀態": "Habit status",
    "隨時可做": "Any time",
    "還沒有紀錄": "No check-ins yet",
    "最近 7 天": "Last 7 days",
    "今天跳過": "Skipped today",
    "今天還沒打卡": "Not checked in today",
    "還沒打卡": "Not checked in",
    "不用做": "Not due",
    "沒做到": "Missed",
    "跳過": "Skip",
    "已跳過": "Skipped",
    "還沒到": "Upcoming",
    "還沒安排": "Not scheduled",
    "每日": "Daily",
    "每天": "Every day",
    "整天": "All day",
    "全天": "All day",
    "自訂頻率": "Custom frequency",

    // 日程表
    "習慣安排": "Schedule",
    "看看每天做了哪些習慣，點日期就能打卡或調整安排。": "See what you did each day. Tap a date to check in or adjust the plan.",
    "上一個月": "Previous month",
    "下一個月": "Next month",
    "回到今天": "Today",
    "日": "Sun",
    "一": "Mon",
    "二": "Tue",
    "三": "Wed",
    "四": "Thu",
    "五": "Fri",
    "六": "Sat",
    "完成": "Done",
    "✓ 完成": "✓ Done",
    "建立第一個習慣後，就會出現在日程表上。": "Create your first habit and it'll show up on the calendar.",
    "這天沒有安排習慣": "Nothing scheduled this day",
    "打卡": "Check in",
    "補打卡": "Check in late",
    "復原": "Undo",
    "取消加做": "Cancel extra",
    "加做": "Extra",
    "這天可以休息，或加做一個習慣。": "Take a rest day, or add an extra habit.",
    "＋ 這天加做其他習慣": "＋ Add another habit this day",
    "這天所有習慣都已經安排好了。": "Every habit is already scheduled this day.",
    "加做習慣": "Add an extra habit",
    "選一個習慣，這天會多安排一次。": "Pick a habit to schedule an extra session on this day.",
    "今天": "Today",
    "昨天": "Yesterday",
    "明天": "Tomorrow",

    // 新增、編輯習慣
    "建立新習慣": "New habit",
    "今天想養成什麼？": "What do you want to build?",
    "習慣名稱": "Habit name",
    "例如：冥想 10 分鐘": "e.g. Meditate for 10 minutes",
    "圖示": "Icon",
    "圖示和顏色": "Icon and color",
    "可以先跳過，之後隨時能改": "Optional — you can change it anytime",
    "顏色": "Color",
    "紫色": "Purple",
    "綠色": "Green",
    "藍色": "Blue",
    "橘色": "Orange",
    "頻率": "Frequency",
    "每週指定星期": "Specific weekdays",
    "自訂日期／頻率": "Custom",
    "選擇星期（可複選）": "Choose days (pick any)",
    "例如：每月 1、15 日": "e.g. 1st and 15th of each month",
    "時間": "Time",
    "不限時間（整天）": "Any time (all day)",
    "指定時段": "Set a time",
    "開始時間": "Start time",
    "結束時間": "End time",
    "整天都可以完成": "Can be done any time of day",
    "全天都可以完成": "Can be done any time of day",
    "結束時間必須晚於開始時間": "End time must be after start time",
    "結束時間必須晚於開始時間。": "End time must be after start time.",
    "請至少選擇一個星期。": "Choose at least one day.",
    "請輸入習慣名稱。": "Enter a habit name.",
    "建立習慣": "Create habit",
    "習慣設定": "Habit settings",
    "改了頻率之後，以前的打卡紀錄和連續天數都會保留。": "If you change the frequency, your past check-ins and streaks are kept.",
    "儲存": "Save",
    "刪除這個習慣": "Delete this habit",
    "已更新習慣": "Habit updated",
    "所有打卡紀錄和照片會一起刪除，也會離開這個共同習慣（其他成員不受影響）。": "All check-ins and photos will be deleted, and you'll leave this shared habit (other members aren't affected).",
    "所有打卡紀錄和照片會一起刪除，刪除後無法復原。": "All check-ins and photos will be deleted. This can't be undone.",

    // 習慣紀錄頁
    "習慣紀錄": "Habit history",
    "習慣": "Habit",
    "編輯習慣": "Edit habit",
    "邀請朋友": "Invite friends",
    "點日期可以補打卡，或修改那天的筆記和照片。": "Tap a date to check in late, or edit that day's notes and photos.",
    "心得紀錄": "Notes",
    "總共完成（次）": "Total (times)",
    "近 30 天（次）": "Last 30 days (times)",
    "本週（次）": "This week (times)",
    "完成率（近 30 天）": "Completion (last 30 days)",
    "這個月還沒有心得。打卡時寫幾句話或加張照片，就會出現在這裡。": "No notes this month yet. Add a few words or a photo when you check in and they'll show up here.",
    "編輯": "Edit",
    "分享": "Share",
    "狀態：": "Status: ",
    "筆記：": "Notes: ",
    "分享內容已複製，可貼給好友。": "Copied — paste it to a friend.",
    "分享失敗，請稍後再試。": "Couldn't share. Please try again later.",

    // 打卡紀錄
    "記錄這次體驗": "Log this session",
    "可記錄任何狀態，並加入多張照片或影片。": "Record any status and add photos or videos.",
    "紀錄狀態": "Status",
    "已完成": "Done",
    "進行中": "In progress",
    "未完成": "Not done",
    "體驗筆記": "Notes",
    "今天的感受或進度如何？": "How did it go today?",
    "上傳照片或影片": "Upload photos or videos",
    "照片會自動壓縮，影片最大 30 MB，只有你自己看得到。": "Photos are compressed automatically; videos up to 30 MB. Only you can see them.",
    "完成時分享到社群動態，讓朋友也能一起加入這個習慣": "Share to the community feed when done, so friends can join this habit",
    "儲存紀錄": "Save",
    "完成並儲存": "Complete & save",
    "這是共同習慣：夥伴會看到你這天有沒有完成，不會看到筆記和照片。": "This is a shared habit: partners see whether you completed it that day, but not your notes or photos.",
    "刪除": "Delete",
    "處理中…": "Processing…",
    "無法讀取檔案": "Couldn't read the file",
    "照片超過 20 MB": "Photo is over 20 MB",
    "影片格式不支援": "Unsupported video format",
    "影片格式不支援，請用 MP4 或 MOV": "Unsupported video format. Use MP4 or MOV",
    "影片超過 30 MB": "Video is over 30 MB",
    "只能加入照片或影片": "Only photos or videos can be added",
    "這些檔案沒有加進來：": "These files weren't added:",
    "紀錄還沒儲存，可以再按一次儲存。": "Not saved yet — you can press Save again.",
    "這個習慣已經在其他裝置刪除，這筆紀錄沒有儲存。": "This habit was deleted on another device, so this entry wasn't saved.",
    "已儲存紀錄": "Saved",

    // 個人檔案
    "個人檔案": "Profile",
    "編輯你的資料": "Edit your profile",
    "你的個人檔案會顯示在社群貼文中": "Your profile appears on your community posts",
    "輸入暱稱": "Enter a nickname",
    "30 天內最多可更改 2 次": "Can be changed up to 2 times in 30 days",
    "自我介紹": "Bio",
    "介紹一下自己正在養成的習慣": "Tell people about the habits you're building",
    "選擇頭像顏色": "Choose avatar color",
    "帳號安全": "Account security",
    "目前密碼": "Current password",
    "輸入目前密碼": "Enter current password",
    "新密碼": "New password",
    "確認新密碼": "Confirm new password",
    "再次輸入新密碼": "Enter the new password again",
    "儲存變更": "Save changes",
    "使用者 ID 只能使用英文字母、數字、句點、底線或連字號。": "User IDs can only use letters, numbers, periods, underscores or hyphens.",
    "雲端帳號目前無法更改使用者 ID，因為登入時會用到它。": "Cloud accounts can't change their user ID, because it's used to log in.",
    "使用者 ID 在 30 天內最多只能更改 2 次。": "Your user ID can only be changed 2 times in 30 days.",
    "新密碼至少需要 6 個字元，且兩次輸入必須相同。": "The new password needs at least 6 characters, and both entries must match.",
    "密碼更新失敗：": "Couldn't update password: ",
    "密碼已更新": "Password updated",
    "目前密碼不正確。": "Current password is incorrect.",
    "已儲存個人檔案": "Profile saved",

    // 設定
    "偏好設定": "Preferences",
    "習慣提醒": "Habit reminders",
    "有設定時段的習慣，開始前 10 分鐘提醒": "Get a reminder 10 minutes before habits with a set time",
    "有設定時段的習慣，開始前 10 分鐘通知（關掉網頁也收得到）": "Get a notification 10 minutes before habits with a set time (even when the page is closed)",
    "有設定時段的習慣，開始前 10 分鐘提醒。瀏覽器封鎖了 Habitly 的通知，要到網站設定允許，關掉網頁時才收得到": "Get a reminder 10 minutes before habits with a set time. This browser is blocking Habitly's notifications — allow them in site settings to get reminders when the page is closed",
    "有設定時段的習慣，開始前 10 分鐘提醒。iPhone 要先在 Safari 按「分享 → 加入主畫面」，從主畫面打開才收得到通知": "Get a reminder 10 minutes before habits with a set time. On iPhone, tap Share → Add to Home Screen in Safari, then open Habitly from the home screen to get notifications",
    "有設定時段的習慣，開始前 10 分鐘提醒（這個瀏覽器要開著 App 才收得到）": "Get a reminder 10 minutes before habits with a set time (this browser needs the app open)",
    "完成音效": "Completion sound",
    "打卡完成時播放提示音": "Play a sound when you complete a check-in",
    "主題": "Theme",
    "淺色模式": "Light",
    "深色模式": "Dark",
    "跟隨系統": "Match system",
    "每週開始日": "Week starts on",
    "星期一": "Monday",
    "星期日": "Sunday",
    "語言": "Language",
    "私人帳號": "Private account",
    "只有好友能看到你的社群貼文": "Only friends can see your community posts",
    "社群通知": "Community notifications",
    "有人按讚、留言或一起養成時，在瀏覽器跳出提醒": "Browser alerts when someone likes, comments or joins your habit",
    "儲存設定": "Save settings",
    "重製帳戶資料": "Reset account data",
    "已儲存設定": "Settings saved",
    "App 內的通知列表仍然可以使用。": "The in-app notification list still works.",
    "習慣提醒只會顯示在 App 畫面上。": "Habit reminders will only show inside the app.",
    "確定要清除所有習慣、日程與打卡紀錄（包含照片和影片）嗎？好友不會被刪除。": "Clear all habits, schedules and check-ins (including photos and videos)? Your friends won't be removed.",
    "已清除習慣與打卡紀錄": "Habits and check-ins cleared",
    "Habitly 習慣提醒": "Habitly reminder",

    // 社群
    "一起變得更好": "Better together",
    "社群動態": "Community feed",
    "分享你的進步，也為別人的堅持喝采。": "Share your progress and cheer on others.",
    "＋ 加入好友": "＋ Add friend",
    "✦ 分享進度": "✦ Share progress",
    "推薦": "For you",
    "追蹤中": "Following",
    "我的好友": "My friends",
    "尚未有好友": "No friends yet",
    "尚未有好友。": "No friends yet.",
    "最新動態": "Latest",
    "載入中...": "Loading...",
    "分享進度": "Share progress",
    "寫點什麼吧": "Write something",
    "今天的進度、心得，或想找人一起堅持的習慣…": "Today's progress, thoughts, or a habit you'd like company on…",
    "要分享的照片預覽": "Preview of the photo to share",
    "移除照片": "Remove photo",
    "📷 加入照片": "📷 Add photo",
    "照片會自動壓縮，最大 1600px": "Photos are compressed automatically, up to 1600px",
    "附上習慣": "Attach a habit",
    "不附上": "None",
    "附上習慣後，朋友可以在貼文上按「一起養成」加入。": "With a habit attached, friends can tap \"Join in\" on your post.",
    "發佈": "Post",
    "發佈中…": "Posting…",
    "上傳照片中…": "Uploading photo…",
    "處理照片中…": "Processing photo…",
    "無法讀取這張照片，請換一張 JPG 或 PNG。": "Couldn't read this photo. Try a JPG or PNG.",
    "照片處理失敗，請再試一次。": "Couldn't process the photo. Please try again.",
    "請選擇照片檔案。": "Choose a photo file.",
    "照片太大了（超過 20 MB），請換一張。": "That photo is too large (over 20 MB). Try another one.",
    "請先登入雲端帳號後再分享。": "Log in to a cloud account to share.",
    "照片上傳失敗：": "Photo upload failed: ",
    "（如果是第一次使用照片功能，請確認已在 Supabase 執行最新的 SQL。）": "(If this is the first time using photos, make sure the latest SQL has been run in Supabase.)",
    "分享失敗：": "Couldn't share: ",
    "已發佈到社群動態": "Posted to the community feed",
    "已分享到社群動態": "Shared to the community feed",
    "紀錄已儲存，但分享失敗：": "Saved, but sharing failed: ",
    "剛剛": "Just now",
    "登入雲端帳號後即可查看社群動態": "Log in to a cloud account to see the community feed",
    "離線模式不會連線到社群。": "Offline mode doesn't connect to the community.",
    "社群動態暫時無法載入": "The community feed couldn't load right now",
    "你和好友還沒有分享任何動態": "You and your friends haven't shared anything yet",
    "加入好友，或先分享你自己的進度吧。": "Add friends, or share your own progress first.",
    "目前還沒有社群動態": "No community posts yet",
    "完成第一個習慣後，分享你的進步吧。": "Complete your first habit, then share your progress.",
    "登入雲端帳號後，就能看到大家的習慣動態。": "Log in to a cloud account to see everyone's habit updates.",
    "還沒有人分享動態，完成習慣時勾選「分享到社群」吧。": "No one has posted yet. Tick \"Share to community\" when you complete a habit.",
    "資料庫還沒更新，請在 Supabase 執行最新的 SQL。": "The database isn't up to date. Run the latest SQL in Supabase.",
    "分享了一張照片": "shared a photo",
    "刪除貼文": "Delete post",
    "確定要刪除這則貼文嗎？": "Delete this post?",
    "確定要刪除這則留言嗎？": "Delete this comment?",
    "刪除失敗：": "Couldn't delete: ",
    "沒有刪除權限": "You don't have permission to delete this",
    "沒有刪除權限，請確認已在 Supabase 執行最新的 SQL。": "No permission to delete. Make sure the latest SQL has been run in Supabase.",
    "已刪除貼文": "Post deleted",
    "按讚失敗：": "Couldn't like: ",
    "留言": "Comment",
    "個讚": "likes",
    "則留言": "comments",
    "寫下留言…": "Write a comment…",
    "送出": "Send",
    "留言失敗：": "Couldn't post comment: ",
    "留言暫時無法載入：": "Comments couldn't load: ",
    "載入留言中…": "Loading comments…",
    "還沒有留言，留下第一句鼓勵吧。": "No comments yet — leave the first word of encouragement.",
    "✓ 已加入": "✓ Joined",
    "✓ 已在你的習慣裡": "✓ In your habits",
    "＋ 一起養成": "＋ Join in",
    "加入中…": "Joining…",
    "你已經在這個共同習慣裡了。": "You're already in this shared habit.",
    "你已經有一個同名的共同習慣，先改名或刪除後再加入。": "You already have a shared habit with this name. Rename or delete it before joining.",
    "你已經有這個習慣了。": "You already have this habit.",

    // 好友、通知
    "擴展你的社群": "Grow your circle",
    "加入好友": "Add friend",
    "輸入好友的使用者 ID，和對方一起完成習慣。": "Enter a friend's user ID to build habits together.",
    "送出好友邀請": "Send request",
    "好友邀請已送出，對方登入後即可看到。": "Friend request sent. They'll see it next time they log in.",
    "目前為離線模式，好友邀請只會保存在本機。": "You're in offline mode, so the friend request is only saved on this device.",
    "好友邀請失敗：": "Couldn't send the friend request: ",
    "好友邀請處理失敗：": "Couldn't handle the friend request: ",
    "邀請已失效": "The request has expired",
    "接受": "Accept",
    "拒絕": "Decline",
    "使用者": "User",
    "對你的貼文按讚": "liked your post",
    "在你的貼文留言": "commented on your post",
    "加入了你分享的習慣": "joined a habit you shared",
    "接受了你的好友邀請": "accepted your friend request",
    "有新的動態": "has a new update",
    "有人": "Someone",
    "通知暫時無法載入：": "Notifications couldn't load: ",
    "目前沒有新通知。有人按讚、留言或加入你的習慣時會出現在這裡。": "No new notifications. Likes, comments and people joining your habits will show up here.",

    // 共同習慣
    "共同習慣": "Shared habit",
    "我的共同習慣": "My shared habits",
    "登入雲端帳號後，就能和朋友一起養成習慣。": "Log in to a cloud account to build habits with friends.",
    "還沒有共同習慣。分享你的習慣，或在動態按「＋ 一起養成」加入別人的習慣。": "No shared habits yet. Share one of your habits, or tap \"＋ Join in\" on a post to join someone else's.",
    "共同習慣暫時無法載入：": "Shared habits couldn't load: ",
    "找不到這個共同習慣。": "Couldn't find this shared habit.",
    "這個共同習慣": "this shared habit",
    "你目前不在這個共同習慣裡，可以在動態的貼文上按「＋ 一起養成」加入。": "You're not in this shared habit. Tap \"＋ Join in\" on its post in the feed to join.",
    "今天休息": "Rest day today",
    "只有你，邀請朋友一起": "Just you — invite friends",
    "朋友": "Friend",
    "你": "You",
    "夥伴": "Partner",
    "全員到齊，太厲害了 🎉": "Everyone's done — amazing 🎉",
    "你今天還沒打卡，一起完成吧！": "You haven't checked in today — let's do it together!",
    "幫還沒打卡的夥伴加油": "Cheer on the partners who haven't checked in",
    "今天是休息日": "Today is a rest day",
    "這個習慣今天不用做": "This habit isn't due today",
    "休息": "Rest",
    "還沒有人打卡，當第一個吧！": "No one has checked in yet — be the first!",
    "邀請朋友一起養成": "Invite friends to join",
    "邀請你一起養成": "invited you to build this habit together",
    "朋友邀請你一起養成": "A friend invited you to build this habit together",
    "註冊或登入後就會接著加入。": "Sign up or log in and you'll join right after.",
    "這個邀請連結已經失效了。": "This invite link is no longer valid.",
    "邀請連結暫時無法開啟：": "Couldn't open the invite link: ",
    "收到邀請": "Invitation",
    "一起養成這個習慣？": "Build this habit together?",
    "加入後會新增到你的習慣。成員只看得到每天有沒有完成，看不到你的筆記和照片。": "Joining adds it to your habits. Members only see whether you completed it each day — not your notes or photos.",
    "先不要": "Not now",
    "邀請連結暫時無法建立，請確認網路後再試一次。": "Couldn't create an invite link. Check your connection and try again.",
    "把連結傳給朋友，對方打開就能和你一起養成；還沒有帳號的人註冊完也會接著加入。": "Send this link to friends — opening it lets them build this habit with you. People without an account join right after signing up.",
    "邀請連結": "Invite link",
    "分享給朋友…": "Share with friends…",
    "發到社群動態": "Post to the feed",
    "邀請連結已複製，貼給朋友吧！": "Invite link copied — paste it to your friends!",
    "請長按連結手動複製。": "Press and hold the link to copy it.",
    "分享失敗，請改用複製連結。": "Couldn't share. Copy the link instead.",
    "一起來養成：": "Join me: ",
    "個人頁": "Profile",
    "個人頁暫時無法載入：": "Couldn't load the profile: ",
    "找不到這位使用者。": "Couldn't find this user.",
    "＋ 加好友": "+ Add friend",
    "已送出邀請": "Request sent",
    "接受好友邀請": "Accept friend request",
    "✓ 好友": "✓ Friends",
    "這是你": "This is you",
    "🔒 這是私人帳號，成為好友後才看得到對方的習慣和動態。": "🔒 This account is private. Become friends to see their habits and posts.",
    "一起養成中": "Building together",
    "還沒有共同習慣。": "No shared habits yet.",
    "最近動態": "Recent posts",
    "還沒有分享過動態。": "No posts yet.",
    "你們已經是好友了！": "You're now friends!",
    "（你）": " (you)",
    "加到我的習慣": "Add to my habits",
    "成員": "Members",
    "最近打卡": "Recent check-ins",
    "相關貼文": "Related posts",
    "離開": "Leave",
    "成員只看得到每天有沒有完成，看不到你的筆記和照片。": "Members only see whether you completed each day — not your notes or photos.",
    "離開共同習慣失敗：": "Couldn't leave the shared habit: ",
    "你的習慣和打卡紀錄都會保留，只是不再和大家一起顯示。": "Your habit and check-ins are kept; they just won't show with the group anymore.",
    // 登入方式、找回密碼、兩步驟驗證、帳號與安全
    "幫帳號補上 Email": "Add an email to your account",
    "還沒設定 Email 的話，忘記密碼時收不到重設信。": "Without an email, you can't get a reset link if you forget your password.",
    "補上 Email": "Add email",
    "稍後再說": "Later",
    "隱私權政策": "Privacy Policy",
    "請稍候": "Please wait",
    "正在確認登入狀態…": "Checking your login…",
    "使用 Google 繼續": "Continue with Google",
    "使用 Facebook 繼續": "Continue with Facebook",
    "或": "or",
    "Email 或使用者 ID": "Email or user ID",
    "you@example.com 或 anlin": "you@example.com or anlin",
    "忘記密碼？": "Forgot password?",
    "忘記密碼了嗎？": "Forgot your password?",
    "找回密碼": "Reset password",
    "輸入註冊時用的 Email，我們會寄一封重設密碼的信給你。": "Enter the email you signed up with and we'll send you a link to reset your password.",
    "Email 用來登入和找回密碼，不會公開給其他人。": "Your email is used to log in and reset your password. It's never shown to others.",
    "寄出重設連結": "Send reset link",
    "還沒在設定裡補上 Email 的舊帳號，沒辦法用信件找回密碼。": "Older accounts without an email in Settings can't reset their password by email.",
    "回到登入": "Back to login",
    "請查看你的信箱": "Check your inbox",
    "快完成了": "Almost there",
    "請到信箱確認": "Confirm in your inbox",
    "信可能要幾分鐘才會到，沒看到的話也請看看垃圾郵件。點信裡的連結後，就能設定新密碼。": "The email may take a few minutes to arrive — check your spam folder too. Open the link in it to set a new password.",
    "點信裡的確認連結就能完成註冊。信可能要幾分鐘才會到，沒看到的話也請看看垃圾郵件。": "Open the confirmation link in the email to finish signing up. It may take a few minutes to arrive — check your spam folder too.",
    "重新寄送": "Resend",
    "重新寄送確認信": "Resend confirmation email",
    "已經確認了？登入": "Already confirmed? Log in",
    "兩步驟驗證": "Two-step verification",
    "輸入驗證碼": "Enter your code",
    "打開你的驗證器 App，輸入 Habitly 的 6 位數驗證碼。": "Open your authenticator app and enter the 6-digit code for Habitly.",
    "驗證器": "Authenticator",
    "6 位數驗證碼": "6-digit code",
    "驗證": "Verify",
    "驗證碼": "Code",
    "驗證器不見了？請聯絡 Habitly 管理員協助關閉兩步驟驗證。": "Lost your authenticator? Contact the Habitly admin to turn off two-step verification.",
    "使用其他帳號登入": "Log in with another account",
    "重設密碼": "Reset password",
    "設定新密碼": "Set a new password",
    "請輸入新的密碼，之後就用它登入。": "Enter a new password — you'll use it to log in from now on.",
    "再輸入一次": "Enter it again",
    "更新密碼": "Update password",
    "取消並登出": "Cancel and log out",
    "最後一步": "One last step",
    "建立你的個人檔案": "Create your profile",
    "取一個暱稱和使用者 ID，朋友可以用 ID 找到你。": "Pick a nickname and a user ID. Friends can find you by your ID.",
    "使用者 ID 只能用英文小寫、數字、句點、底線或連字號，朋友會用它找到你。": "User IDs can only use lowercase letters, numbers, periods, underscores or hyphens. Friends use it to find you.",
    "使用者 ID 只能用英文小寫、數字、句點、底線或連字號。": "User IDs can only use lowercase letters, numbers, periods, underscores or hyphens.",
    "開始使用": "Get started",
    "目前是本機帳號模式，資料只存在這台裝置。Google、Facebook 登入和找回密碼要連上雲端才能使用。": "You're using a local account — data is only stored on this device. Google and Facebook login and password reset need a cloud connection.",
    "這台裝置上有這個 ID 的本機資料。用 Email 建立雲端帳號後，習慣和紀錄會一起帶過去。": "This device has local data for this ID. Create a cloud account with your email and your habits and records will come along.",
    "帳號或密碼錯誤。": "Wrong account or password.",
    "這個 Email 還沒完成驗證，請先到信箱點確認連結。": "This email isn't verified yet. Open the confirmation link in your inbox first.",
    "這個 Email 已經被其他帳號使用了。": "This email is already used by another account.",
    "密碼太容易被猜到，請換一個更長、更複雜的密碼。": "This password is too easy to guess. Please use a longer, more complex one.",
    "新密碼不能和目前的密碼一樣。": "Your new password can't be the same as your current one.",
    "寄信次數太多了，請過一段時間再試。": "Too many emails sent. Please wait a while and try again.",
    "嘗試次數太多了，請稍後再試。": "Too many attempts. Please try again later.",
    "這個 Email 無法使用，請換一個。": "This email can't be used. Please try another.",
    "網站的寄信服務還沒設定好，暫時沒辦法寄信到這個 Email。": "The site's email service isn't set up yet, so it can't send mail to this address for now.",
    "目前暫停開放註冊。": "Sign-ups are paused right now.",
    "目前不開放用 Email 註冊或登入。": "Email sign-up and login are not available right now.",
    "這個登入方式還沒開放。": "This login method isn't available yet.",
    "這個信件連結已經失效或用過了，請重新寄一次。": "This email link has expired or was already used. Please send a new one.",
    "驗證碼不正確，請確認後再試一次。": "That code isn't right. Please check it and try again.",
    "驗證碼已過期，請輸入新的驗證碼。": "That code has expired. Please enter a new one.",
    "這次驗證被拒絕，請稍後再試。": "Verification was rejected. Please try again later.",
    "找不到這個驗證器，請重新整理後再試。": "Couldn't find this authenticator. Please refresh and try again.",
    "網站還沒開放兩步驟驗證。": "Two-step verification isn't available on this site yet.",
    "驗證器數量已達上限（10 個）。": "You've reached the limit of 10 authenticators.",
    "請先完成兩步驟驗證。": "Please finish two-step verification first.",
    "這個帳號已經連結到另一個 Habitly 帳號了。": "This account is already linked to another Habitly account.",
    "找不到要處理的連結帳號，請重新整理後再試。": "Couldn't find that linked account. Please refresh and try again.",
    "這是你目前唯一的登入方式，不能解除連結。": "This is your only way to log in, so it can't be unlinked.",
    "解除後會讓帳號的 Email 和其他帳號衝突，所以不能解除這個連結。": "Unlinking would make your email conflict with another account, so it can't be unlinked.",
    "網站還沒開放連結其他帳號。": "Linking other accounts isn't available on this site yet.",
    "請先到第三方帳號驗證你的 Email，再回來登入。": "Please verify your email with that provider first, then come back and log in.",
    "登入已過期，請重新登入。": "Your login has expired. Please log in again.",
    "為了安全，請重新登入後再修改密碼。": "For your security, please log in again before changing your password.",
    "這個帳號已被停用。": "This account has been disabled.",
    "第三方登入沒有完成，請再試一次。": "The login with that provider didn't finish. Please try again.",
    "發生錯誤，請稍後再試。": "Something went wrong. Please try again later.",
    "連不上伺服器，請檢查網路後再試。": "Can't reach the server. Check your connection and try again.",
    "已取消登入。": "Login cancelled.",
    "沒辦法從這個帳號取得 Email，請確認帳號有設定 Email，或改用其他方式登入。": "Couldn't get an email from this account. Make sure it has one, or log in another way.",
    "登入沒有完成，請再試一次。": "Login didn't finish. Please try again.",
    "無法讀取登入方式設定：": "Couldn't load login options: ",
    "請填寫暱稱。": "Please enter a nickname.",
    "請輸入正確的 Email。": "Please enter a valid email.",
    "這個 Email 收不到信，請換一個你自己的 Email。": "This email can't receive mail. Please use your own email.",
    "密碼至少需要 6 個字元。": "Password must be at least 6 characters.",
    "請輸入 Email 或使用者 ID。": "Enter your email or user ID.",
    "請輸入使用者 ID。": "Enter your user ID.",
    "請輸入密碼。": "Enter your password.",
    "請輸入註冊時填的 Email（不是使用者 ID）。": "Enter the email you signed up with (not your user ID).",
    "這是舊帳號的系統 Email，收不到信，沒辦法用信件找回密碼。": "This is a system email for an older account. It can't receive mail, so the password can't be reset by email.",
    "寄送失敗，請稍後再試。": "Couldn't send. Please try again later.",
    "重新寄送失敗，請稍後再試。": "Couldn't resend. Please try again later.",
    "請輸入 6 位數驗證碼。": "Enter the 6-digit code.",
    "驗證失敗，請再試一次。": "Verification failed. Please try again.",
    "新密碼至少需要 6 個字元。": "Your new password must be at least 6 characters.",
    "兩次輸入的密碼不一樣。": "The passwords don't match.",
    "密碼更新失敗，請再試一次。": "Couldn't update your password. Please try again.",
    "密碼更新失敗，請稍後再試。": "Couldn't update your password. Please try again later.",
    "密碼已更新，之後請用新密碼登入。": "Password updated. Use your new password to log in from now on.",
    "建立失敗，請再試一次。": "Couldn't create it. Please try again.",
    "這個 Email 已經註冊過了，請直接登入；忘記密碼可以按「忘記密碼？」重設。": "This email is already registered. Log in instead — use \"Forgot password?\" if you need to reset it.",
    "使用者 ID 或密碼錯誤。用 Email 註冊的帳號，請輸入 Email 登入。": "Wrong user ID or password. If you signed up with email, log in with your email.",
    "登入失敗，請稍後再試。": "Couldn't log in. Please try again later.",
    "這個信件連結沒辦法使用，請重新寄一次。": "This email link can't be used. Please send a new one.",
    "已確認這個信箱，請再到另一個信箱點確認連結，Email 才會更新。": "This address is confirmed. Open the confirmation link sent to your other address too to finish changing your email.",
    "重設密碼的連結已經失效，請重新寄一次。": "This password reset link has expired. Please send a new one.",
    "無法取得登入狀態，請重新登入。": "Couldn't get your login status. Please log in again.",
    "無法確認登入狀態，請重新登入。": "Couldn't confirm your login. Please log in again.",
    "找不到這個帳號的驗證器，請重新登入。": "No authenticator found for this account. Please log in again.",
    "這個帳號開啟了兩步驟驗證。設定新密碼前，請先輸入驗證器 App 的 6 位數驗證碼。": "This account has two-step verification on. Enter the 6-digit code from your authenticator app before setting a new password.",
    "無法讀取帳號資料，請再試一次。": "Couldn't load your account. Please try again.",
    "無法檢查使用者 ID 是否重複：": "Couldn't check whether the user ID is taken: ",
    "無法建立帳號資料，請檢查網路後再試一次。": "Couldn't create your account data. Check your connection and try again.",
    "已把這台裝置上的習慣和紀錄帶進雲端帳號": "Moved this device's habits and records into your cloud account",
    "帳號與安全": "Account & security",
    "載入中…": "Loading…",
    "連結": "Link",
    "解除連結": "Unlink",
    "已連結": "Linked",
    "未連結": "Not linked",
    "已開啟": "On",
    "未開啟": "Off",
    "開啟": "Turn on",
    "管理": "Manage",
    "更改": "Change",
    "取消": "Cancel",
    "複製": "Copy",
    "無法載入，請稍後再試": "Couldn't load. Please try again later",
    "無法載入": "Couldn't load",
    "還沒設定，找回密碼需要 Email": "Not set — needed to reset your password",
    "等待確認：": "Pending confirmation: ",
    "目前是本機帳號模式，資料只存在這台裝置。Email、兩步驟驗證和 Google、Facebook 連結要連上雲端帳號才能使用。": "You're using a local account — data is only stored on this device. Email, two-step verification and Google/Facebook linking need a cloud account.",
    "帳號資料還在載入，請稍等一下。": "Your account is still loading. Please wait a moment.",
    "設定 Email": "Set email",
    "更改 Email": "Change email",
    "找回密碼的信會寄到這個 Email。": "Password reset emails will be sent to this address.",
    "找回密碼的信會寄到新的 Email，之後登入也要改用新的 Email。": "Password reset emails will go to the new address, and you'll log in with it from now on.",
    "設定之後，忘記密碼時就能用這個 Email 收重設連結。完成後請改用 Email 登入，原本的使用者 ID 就不能再拿來登入了。": "Once set, you can get a reset link at this email if you forget your password. After that, log in with your email — your user ID will no longer work for logging in.",
    "寄出確認信": "Send confirmation email",
    "這就是你目前的 Email。": "That's already your email.",
    "Email 更新失敗，請稍後再試。": "Couldn't update your email. Please try again later.",
    "開啟後，登入時除了密碼，還要輸入驗證器 App 產生的 6 位數驗證碼。就算密碼外洩，別人也登不進你的帳號。": "Once on, logging in needs your password plus a 6-digit code from an authenticator app. Even if your password leaks, no one else can get in.",
    "登入時輸入下面任何一個驗證器的驗證碼都可以。建議再加一個備用驗證器（例如另一支手機或密碼管理工具），手機不見時才不會被鎖在帳號外面。": "When logging in, a code from any authenticator below works. Add a backup (another phone or a password manager) so you won't be locked out if you lose your phone.",
    "開始設定": "Set up",
    "新增備用驗證器": "Add a backup authenticator",
    "在手機安裝驗證器 App，例如 Google Authenticator、Microsoft Authenticator 或 1Password。": "Install an authenticator app on your phone, such as Google Authenticator, Microsoft Authenticator or 1Password.",
    "用驗證器掃描下面的 QR code。": "Scan the QR code below with your authenticator.",
    "輸入驗證器顯示的 6 位數驗證碼。": "Enter the 6-digit code shown in your authenticator.",
    "兩步驟驗證的 QR code": "QR code for two-step verification",
    "用這台裝置上的驗證器開啟": "Open in an authenticator on this device",
    "沒辦法掃描？改用手動輸入金鑰": "Can't scan? Enter the key manually",
    "開啟後，其他裝置上的登入可能需要重新驗證。": "After turning this on, logins on other devices may need to verify again.",
    "確認並開啟": "Confirm and turn on",
    "沒辦法開始設定兩步驟驗證，請稍後再試。": "Couldn't start two-step verification setup. Please try again later.",
    "這個瀏覽器不能自動複製，請手動選取金鑰。": "This browser can't copy automatically. Please select the key manually.",
    "已複製金鑰": "Key copied",
    "沒辦法複製，請手動選取金鑰。": "Couldn't copy. Please select the key manually.",
    "請輸入驗證器顯示的 6 位數驗證碼。": "Enter the 6-digit code shown in your authenticator.",
    "已開啟兩步驟驗證，下次登入時要輸入驗證碼。": "Two-step verification is on. You'll need a code next time you log in.",
    "移除失敗，請稍後再試。": "Couldn't remove it. Please try again later.",
    "已關閉兩步驟驗證": "Two-step verification is off",
    "解除連結失敗，請稍後再試。": "Couldn't unlink. Please try again later.",
    "連結前存檔失敗：": "Couldn't save before linking: ",
    "無法刪除沒有完成設定的驗證器：": "Couldn't delete an unfinished authenticator: ",
    "登出失敗，請稍後再試。": "Couldn't log out. Please try again later.",
    "寫心得": "Add notes",
    "今天開始累積連續天數": "Start your streak today",
    "這筆紀錄已經改過，沒有復原。可以打開紀錄調整狀態。": "This record was already changed, so it wasn't undone. Open the record to adjust it."
  };

  const dayName = (char) => DAYS[char] || char;
  const shortDate = (month, day) => `${MONTHS_SHORT[Number(month) - 1]} ${Number(day)}`;
  const PATTERNS = [
    // 日期
    [/^(\d+) 月 (\d+) 日 週([日一二三四五六])$/, (_, m, d, w) => `${dayName(w)}, ${shortDate(m, d)}`],
    [/^(\d{4}) 年 (\d+) 月$/, (_, y, m) => `${MONTHS[Number(m) - 1]} ${y}`],
    [/^星期([日一二三四五六])，(\d+) 月 (\d+) 日$/, (_, w, m, d) => `${DAYS_LONG[w]}, ${MONTHS[Number(m) - 1]} ${Number(d)}`],
    [/^(\d{4}) 年 (\d+) 月 (\d+) 日開始$/, (_, y, m, d) => `Started ${shortDate(m, d)}, ${y}`],
    [/^(\d+) 月 (\d+) 日：(.+?)(，有心得)?$/, (_, m, d, state, note) => `${shortDate(m, d)}: ${translateCore(state)}${note ? ", with notes" : ""}`],
    [/^(\d+) (分鐘|小時|天)前$/, (_, n, unit) => `${n} ${{ 分鐘: "min", 小時: "h", 天: "d" }[unit]} ago`],
    [/^下次 明天$/, () => "Next: tomorrow"],
    [/^下次 週([日一二三四五六])$/, (_, w) => `Next: ${dayName(w)}`],
    [/^下次 (\d+\/\d+)$/, (_, date) => `Next: ${date}`],
    [/^每週([日一二三四五六](?:、[日一二三四五六])*)$/, (_, list) => `Every ${list.split("、").map(dayName).join(", ")}`],
    [/^時長：(.+)$/, (_, text) => `Duration: ${text.replace(/(\d+) 小時/g, "$1 h").replace(/(\d+) 分鐘/g, "$1 min")}`],
    [/^(\d+) 小時$/, (_, n) => `${n} h`],
    [/^(\d+) 分鐘$/, (_, n) => `${n} min`],
    // 連續、次數
    [/^目前連續 (\d+) 天$/, (_, n) => `Current streak: ${plural(n, "day")}`],
    [/^🔥 連續 (\d+\+?) (天|次)$/, (_, n, unit) => `🔥 ${streak(n, unit)}`],
    [/^連續 (\d+\+?) (天|次)$/, (_, n, unit) => streak(n, unit)],
    [/^目前連續（(天|次)）$/, (_, unit) => `Current streak (${unit === "天" ? "days" : "times"})`],
    [/^最長連續（(天|次)）$/, (_, unit) => `Longest streak (${unit === "天" ? "days" : "times"})`],
    [/^累積 (\d+) 次$/, (_, n) => plural(n, "check-in")],
    [/^共完成 (\d+) 次$/, (_, n) => `Done ${plural(n, "time")}`],
    [/^本週 (\d+) 次$/, (_, n) => `${n} this week`],
    [/^已完成 (\d+)\/(\d+)$/, (_, a, b) => `Done ${a}/${b}`],
    [/^(\d+) 個習慣$/, (_, n) => plural(n, "habit")],
    [/^(.+)，(\d+) 個習慣$/, (_, day, n) => `${translateCore(day)}, ${plural(n, "habit")}`],
    [/^(\d+) \/ (\d+) 個習慣已完成$/, (_, a, b) => `${a} / ${b} habits done`],
    [/^共 (\d+) 個習慣在進行中$/, (_, n) => `${plural(n, "habit")} in progress`],
    [/^30 天內最多可更改 2 次，目前剩餘 (\d+) 次$/, (_, n) => `Can be changed up to 2 times in 30 days. ${n} left.`],
    // 打卡、習慣
    [/^(完成|補打卡 (\d+)\/(\d+))「(.+)」(?: · 🔥 連續 (\d+) (天|次))?$/, (_, label, m, d, name, n, unit) => `${label === "完成" ? "Completed" : `Checked in for ${m}/${d}:`} "${name}"${n ? ` · 🔥 ${streak(n, unit)}` : ""}`],
    [/^已新增「(.+)」$/, (_, name) => `Added "${name}"`],
    [/^已刪除「(.+)」$/, (_, name) => `Deleted "${name}"`],
    [/^確定要刪除「(.+)」嗎？$/, (_, name) => `Delete "${name}"?`],
    [/^確定要離開「(.+)」嗎？$/, (_, name) => `Leave "${name}"?`],
    [/^(.+)：今天已完成，查看紀錄$/, (_, name) => `${name}: done today, view history`],
    [/^(.+)：打卡$/, (_, name) => `${name}: check in`],
    [/^(.+) 加做「(.+)」$/, (_, day, name) => `${translateCore(day)}: extra "${name}"`],
    [/^圖示 (.+)$/, (_, symbol) => `Icon ${symbol}`],
    [/^(.+) 的照片$/, (_, date) => `Photo from ${date}`],
    [/^上傳中…（(\d+)\/(\d+)）$/, (_, a, b) => `Uploading… (${a}/${b})`],
    [/^已壓縮為 (\d+) KB$/, (_, n) => `Compressed to ${n} KB`],
    [/^「(.+)」超過 2 MB：沒登入時照片影片存在這台裝置，空間有限。$/, (_, name) => `"${name}" is over 2 MB. Without logging in, photos and videos are stored on this device, which has limited space.`],
    [/^「(.+)」上傳失敗：(.*)$/, (_, name, detail) => `"${name}" failed to upload: ${detail}`],
    // 提醒
    [/^⏰ (.+)$/, (_, text) => `⏰ ${translateCore(text)}`],
    [/^找不到「(.+)」，可以到「我的習慣」新增。$/, (_, query) => `No habits match "${query}". Add one in "My habits".`],
    [/^本週完成率＝本週已完成的次數 ÷ 本週所有要做的次數（包含還沒到的日子），每週([日一])重新計算。$/, (_, w) => `This week's completion = check-ins done this week ÷ all check-ins due this week (including days still ahead). Resets every ${DAYS_LONG[w]}.`],
    [/^「(.+)」再 (\d+) 分鐘開始(?:（(.+)）)?$/, (_, name, n, range) => `"${name}" starts in ${n} min${range ? ` (${range})` : ""}`],
    [/^瀏覽器沒有允許通知，(.+)$/, (_, rest) => `Notifications weren't allowed. ${translateCore(rest)}`],
    [/^這個瀏覽器目前不允許通知，請到瀏覽器的網站設定開啟。(.+)$/, (_, rest) => `This browser is blocking notifications — turn them on in site settings. ${translateCore(rest)}`],
    // 社群、共同習慣
    [/^@(\S*) 邀請你成為好友$/, (_, handle) => `@${handle} sent you a friend request`],
    [/^留言：「(.*)」$/, (_, text) => `commented: "${text}"`],
    [/^加入了你的習慣「(.+)」，一起養成$/, (_, name) => `joined your habit "${name}"`],
    [/^完成了「(.+)」$/, (_, name) => `completed "${name}"`],
    [/^今天完成了「(.+)」！$/, (_, name) => `Completed "${name}" today!`],
    [/^我正在養成「(.+)」，一起來吧！$/, (_, name) => `I'm building "${name}" — join me!`],
    [/^已把你的「(.+)」接上共同習慣，和大家一起養成！$/, (_, name) => `Linked your "${name}" to the shared habit — building it together!`],
    [/^已加入「(.+)」共同習慣，一起加油！$/, (_, name) => `Joined the shared habit "${name}" — let's go!`],
    [/^已把「(.+)」加入你的習慣，一起加油！$/, (_, name) => `Added "${name}" to your habits — let's go!`],
    [/^(.+) 分享的照片$/, (_, name) => `Photo shared by ${name}`],
    [/^(.*)（你）$/, (_, name) => `${name} (you)`],
    [/^(\d+) 人$/, (_, n) => plural(n, "person", "people")],
    [/^👥 (\d+) 人一起養成( ›)?$/, (_, n, arrow) => `👥 ${n} building together${arrow || ""}`],
    [/^(\d+) 位好友$/, (_, n) => plural(n, "friend")],
    [/^(\d+) 個共同習慣$/, (_, n) => plural(n, "shared habit")],
    [/^(.+) 的個人頁$/, (_, name) => `${name}'s profile`],
    [/^一起養成「(.+)」$/, (_, name) => `Build "${name}" together`],
    [/^我在 Habitly 養成「(.+)」，一起來吧！$/, (_, name) => `I'm building "${name}" on Habitly — join me!`],
    [/^(\d+) 人一起養成$/, (_, n) => `${plural(n, "person", "people")} building this together`],
    [/^今天 (\d+)\/(\d+) 人?完成$/, (_, a, b) => `Today ${a}/${b} done`],
    [/^你和 (.+?)(?: 等 (\d+) 人)?$/, (_, names, total) => (total ? `You, ${names.replace(/、/g, ", ")} and others (${total} people)` : `You and ${names.replace(/、/g, ", ")}`)],
    // 登入、帳號與安全
    [/^(.+)（(\d+) 秒）$/, (_, label, n) => `${translateCore(label)} (${n}s)`],
    [/^(\d+) 個驗證器$/, (_, n) => plural(n, "authenticator")],
    [/^(\d{4})\/(\d+)\/(\d+) 加入$/, (_, y, m, d) => `Added ${shortDate(m, d)}, ${y}`],
    [/^驗證器 (\S+)$/, (_, id) => `Authenticator ${id}`],
    [/^確定要移除「(.+)」嗎？這是最後一個驗證器，移除後就會關閉兩步驟驗證。$/, (_, name) => `Remove "${translateCore(name)}"? It's your last authenticator, so two-step verification will be turned off.`],
    [/^確定要移除「(.+)」嗎？之後就不能再用它的驗證碼登入。$/, (_, name) => `Remove "${translateCore(name)}"? You won't be able to log in with its codes anymore.`],
    [/^已移除「(.+)」$/, (_, name) => `Removed "${translateCore(name)}"`],
    [/^(.+) 是你目前唯一的登入方式，不能解除連結。$/, (_, label) => `${label} is your only way to log in, so it can't be unlinked.`],
    [/^確定要解除 (.+) 連結嗎？之後就不能用 .+ 登入這個帳號。$/, (_, label) => `Unlink ${label}? You won't be able to log in to this account with ${label} anymore.`],
    [/^已解除 (.+) 連結$/, (_, label) => `Unlinked ${label}`],
    [/^沒辦法連結 (.+)，請稍後再試。$/, (_, label) => `Couldn't link ${label}. Please try again later.`],
    [/^沒辦法用 (.+) 登入，請稍後再試。$/, (_, label) => `Couldn't log in with ${label}. Please try again later.`],
    [/^已連結 (.+) 帳號，之後也可以用它登入。$/, (_, label) => `Linked your ${label} account — you can log in with it too.`],
    [/^如果 (\S+) 有註冊 Habitly，重設密碼的連結已經寄過去了。$/, (_, email) => `If ${email} has a Habitly account, a password reset link is on its way.`],
    [/^已重新寄出重設連結到 (\S+)$/, (_, email) => `Sent another reset link to ${email}`],
    [/^已重新寄出確認信到 (\S+)$/, (_, email) => `Sent another confirmation email to ${email}`],
    [/^確認信已寄到 ([^\s，]+)，點信裡的連結後(?:才|就)會生效。$/, (_, email) => `Confirmation email sent to ${email}. The change takes effect once you open the link in it.`],
    [/^確認信已寄到 ([^\s，]+)。$/, (_, email) => `Confirmation email sent to ${email}.`],
    [/^([^\s，]+) 還沒完成驗證，請到信箱點確認連結。$/, (_, email) => `${email} isn't verified yet. Open the confirmation link in your inbox.`],
    [/^Email 已更新為 ([^\s，]+)，之後請用它登入。$/, (_, email) => `Your email is now ${email}. Use it to log in from now on.`],
    [/^@(\S+) 已經有人用了，請換一個使用者 ID。$/, (_, handle) => `@${handle} is taken. Please pick another user ID.`],
    [/^歡迎加入 Habitly，(.+)！$/, (_, name) => `Welcome to Habitly, ${name}!`],
    // 點一下打卡
    [/^(.+)：今天記為沒做到，點一下改成完成$/, (_, name) => `${name}: marked as missed today, tap to complete`],
    [/^(.+)：已完成，查看紀錄$/, (_, name) => `${name}: done, view history`],
    [/^(.+)：補打卡$/, (_, name) => `${name}: check in late`],
    [/^已復原「(.+)」$/, (_, name) => `Undid "${name}"`],
    [/^最佳 (\d+) 天$/, (_, n) => `Best: ${plural(n, "day")}`],
    // 共同習慣某天有誰完成（名字用「、」分隔）；不能吃到「A · B」這種好幾段的文字
    [/^([^·\/]+?)(?: 等 (\d+) 人)? 完成$/, (_, names, total) => `${names.replace(/、/g, ", ")}${total ? ` and ${Number(total) - 3} more` : ""} checked in`]
  ];

  let english = false;

  // 一段文字（已去掉前後空白）翻成英文；翻不了就原樣回傳
  function translateCore(text, depth = 0) {
    if (!text || !CJK.test(text)) return text;
    if (Object.prototype.hasOwnProperty.call(EN, text)) return EN[text];
    for (const [pattern, replace] of PATTERNS) {
      const match = pattern.exec(text);
      if (match) return replace(...match);
    }
    if (depth > 3) return text;
    // 好幾行：每行分開翻
    if (text.includes("\n")) {
      return text.split("\n").map((line) => translateCore(line.trim(), depth + 1)).join("\n");
    }
    // 「A · B」：每一段分開翻（例如「每日 · 整天」）
    if (text.includes(" · ")) {
      const parts = text.split(" · ");
      const translated = parts.map((part) => translateCore(part.trim(), depth + 1));
      if (translated.some((part, index) => part !== parts[index].trim())) return translated.join(" · ");
    }
    // 「錯誤說明：詳細內容」、「名稱：狀態」
    const colon = text.indexOf("：");
    if (colon > 0) {
      const prefix = text.slice(0, colon + 1);
      const rest = text.slice(colon + 1).trim();
      if (Object.prototype.hasOwnProperty.call(EN, prefix)) return EN[prefix] + translateCore(rest, depth + 1);
      const restTranslated = translateCore(rest, depth + 1);
      if (restTranslated !== rest) return `${translateCore(text.slice(0, colon), depth + 1)}: ${restTranslated}`;
    }
    // 「名稱（說明）」：前後任一段翻得出來就翻（例如「寄送失敗，請稍後再試。（英文錯誤訊息）」）
    const paren = /^(.+)（([^（）]+)）$/.exec(text);
    if (paren) {
      const head = translateCore(paren[1], depth + 1);
      const inner = translateCore(paren[2], depth + 1);
      if (head !== paren[1] || inner !== paren[2]) return `${head} (${inner})`;
    }
    return text;
  }

  function translate(text) {
    if (!english || typeof text !== "string" || !CJK.test(text)) return text;
    const core = text.trim();
    const translated = translateCore(core);
    if (translated === core) return text;
    return text.slice(0, text.indexOf(core)) + translated + text.slice(text.indexOf(core) + core.length);
  }

  function skipped(element) {
    return Boolean(element?.closest?.(SKIP));
  }
  function translateAttributes(element) {
    if (skipped(element)) return;
    ATTRIBUTES.forEach((name) => {
      const value = element.getAttribute(name);
      if (!value || !CJK.test(value)) return;
      const translated = translate(value);
      if (translated !== value) element.setAttribute(name, translated);
    });
  }
  function contextual(node) {
    const text = node.nodeValue.trim();
    const entry = CONTEXT.find(([selector, words]) => Object.prototype.hasOwnProperty.call(words, text) && node.parentElement?.matches(selector));
    return entry ? node.nodeValue.replace(text, entry[1][text]) : "";
  }
  function translateTextNode(node) {
    if (!node.nodeValue || !CJK.test(node.nodeValue) || skipped(node.parentElement)) return;
    const translated = (english && contextual(node)) || translate(node.nodeValue);
    if (translated !== node.nodeValue) node.nodeValue = translated;
  }
  function translateTree(root) {
    if (!english || !root) return;
    if (root.nodeType === Node.TEXT_NODE) return translateTextNode(root);
    if (root.nodeType !== Node.ELEMENT_NODE || skipped(root)) return;
    translateAttributes(root);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => (node.nodeType === Node.ELEMENT_NODE && node.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
    });
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === Node.TEXT_NODE) translateTextNode(node);
      else translateAttributes(node);
    }
  }

  // 畫面有新內容就翻（在畫面重畫之前執行，不會先閃一下中文）
  const observer = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      if (mutation.type === "childList") mutation.addedNodes.forEach(translateTree);
      else if (mutation.type === "characterData") translateTextNode(mutation.target);
      else if (mutation.type === "attributes") translateAttributes(mutation.target);
    });
  });

  // 回傳 "reload"：從英文切回中文時，要重新載入頁面才會換回原本的中文
  function setLanguage(language) {
    const next = language === "en";
    if (next === english) return "";
    if (!next) return "reload";
    english = true;
    document.documentElement.lang = "en";
    translateTree(document.documentElement);
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });
    return "";
  }

  // alert、confirm 也一起翻
  const nativeAlert = window.alert.bind(window);
  const nativeConfirm = window.confirm.bind(window);
  window.alert = (message) => nativeAlert(translate(String(message ?? "")));
  window.confirm = (message) => nativeConfirm(translate(String(message ?? "")));

  window.HabitlyI18n = { setLanguage, t: translate, isEnglish: () => english };

  // 一載入就套用上次選的語言，頁面不會先出現中文再換成英文
  try {
    const saved = JSON.parse(localStorage.getItem("habitly-settings") || "{}");
    if (saved.language === "en") setLanguage("en");
  } catch {
    // 讀不到設定就維持中文
  }
})();
