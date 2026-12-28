// 推播：資料庫排程（pg_cron）每分鐘呼叫一次，送到使用者訂閱過的裝置（網頁關著也收得到）
//   • 習慣提醒：10 分鐘內要開始、還沒完成的習慣
//   • 每日提醒：到了自己選的時間；或不定時，習慣過了時間還沒做就提醒，每個習慣一天最多兩次（只寫數量）
//   • 社群通知：新的按讚、留言、追蹤、邀請、加入習慣（要在設定打開「社群通知」）
// 另外也把檢舉（report.js）和 App 內的意見回饋（feedback.js）寄到我們的信箱
// 只接受帶著排程暗號（x-habitly-cron，存在 habitly_push_keys，只有伺服器讀得到）的呼叫
import postgres from "npm:postgres@3.4.5";
import { FEEDBACK_BATCH, FEEDBACK_DAILY, MAIL_RESERVE, feedbackMail, retryMinutes, sendMail } from "./feedback.js";
import { REPORT_BATCH, REPORT_DAILY, REPORT_PER_PERSON, reportMail } from "./report.js";
import { generateVapidKeys, importVapidKeys, sendWebPush } from "./webpush.js";
import { INACTIVE_DAYS, dailyReminder, isPushEndpoint, localNow, mayRemindUnfinished, unfinishedReminder, upcomingReminders } from "./reminders.js";
import { recipientCode, socialPayloads } from "./social.js";

// VAPID 規定要附上聯絡方式；用 App 的網址，不放個人信箱
const SUBJECT = "https://alan123456789581-glitch.github.io/Habitly/";
const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 2, idle_timeout: 20 });

function sameText(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

// 第一次執行時產生 VAPID 金鑰；私鑰只存在資料庫
async function loadVapid(row: { public_key: string | null; private_jwk: JsonWebKey | null }) {
  let publicKey = row.public_key;
  let privateJwk = row.private_jwk;
  if (!publicKey || !privateJwk) {
    const created = await generateVapidKeys();
    await sql`update public.habitly_push_keys set public_key = ${created.publicKey}, private_jwk = ${sql.json(created.privateJwk)} where id = 1 and public_key is null`;
    const [saved] = await sql`select public_key, private_jwk from public.habitly_push_keys where id = 1`;
    publicKey = saved.public_key;
    privateJwk = saved.private_jwk;
  }
  // secret 只用來算推播的收件代碼（recipientCode）
  return { ...await importVapidKeys(publicKey, privateJwk), secret: privateJwk.d };
}

const timedFetch: typeof fetch = (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(10_000) });

// 每日提醒：手機離線超過 2 小時就不補送
const DAILY_TTL = 2 * 60 * 60;
// 最多同時處理幾筆：很多人選同一個時間時不會排太久，也不會一次開太多連線
const PARALLEL = 20;
// 雲端函式最多跑 150 秒就會被強制結束。過了這個時間不再送新的，留給下一分鐘的排程，
// 才不會登記了「送過了」卻來不及送
const CLAIM_SECONDS = 50;

// 只記錯誤種類和發生的位置：錯誤訊息裡可能帶著習慣名稱之類的內容，不寫進紀錄
function errorSummary(error: unknown) {
  const { name, code, stack } = (error || {}) as { name?: string; code?: string; stack?: string };
  const place = String(stack || "").split("\n").find((line) => /^\s+at /.test(line))?.trim() || "";
  return [name || typeof error, code, place].filter(Boolean).join(" ");
}

function hostOf(endpoint: string) {
  try {
    return new URL(endpoint).host;
  } catch {
    return "（網址格式不對）";
  }
}

// 同時處理幾筆；其中一筆出錯就記下來跳過，不影響其他人。onError 用來計數
async function forEachSafely<T>(label: string, items: T[], work: (item: T) => Promise<void>, onError: () => void) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      try {
        await work(item);
      } catch (error) {
        onError();
        console.error(`${label}：有一筆出錯，已略過：`, errorSummary(error));
      }
    }
  }));
}

type Subscription = { endpoint: string; p256dh: string; auth: string };
type Counts = { sent: number; removed: number; failed: number; skipped: number };

async function deliver(subscriptions: Iterable<Subscription>, payload: unknown, vapid: Awaited<ReturnType<typeof importVapidKeys>>, counts: Counts, ttl?: number) {
  // 一台裝置出錯，其他裝置照送
  await forEachSafely("推播", [...subscriptions], async (subscription) => {
    // 登記時已經擋過；以前登記的、從備份還原的也不能讓伺服器連到別的地方
    if (!isPushEndpoint(subscription.endpoint)) {
      counts.skipped += 1;
      console.warn("不是已知的推播服務，已略過：", hostOf(subscription.endpoint));
      return;
    }
    const outcome = await sendWebPush(subscription, payload, vapid, SUBJECT, { fetchImpl: timedFetch, ttl })
      .catch((error) => ({ status: 0, error: errorSummary(error) }));
    if (outcome.status === 404 || outcome.status === 410) {
      // 瀏覽器已經取消訂閱（例如登出、清掉網站資料）
      await sql`delete from public.habitly_push_subscriptions where endpoint = ${subscription.endpoint}`;
      counts.removed += 1;
    } else if (outcome.status >= 200 && outcome.status < 300) {
      counts.sent += 1;
    } else {
      counts.failed += 1;
      // 推播網址本身就是祕密：只記主機名稱、狀態和錯誤種類，不記錯誤訊息和推播服務回的內容（裡面可能有完整網址）
      console.warn("推播失敗：", outcome.status, hostOf(subscription.endpoint), "error" in outcome ? outcome.error : "");
    }
  }, () => { counts.failed += 1; });
}

// 社群通知：先標記「處理過了」再送，排程重疊也不會重複；
// 只看 15 分鐘內還沒讀過的，沒開社群通知或沒有訂閱裝置的只標記、不送。
// 時間到了還沒輪到的，把標記拿掉，下一分鐘再送。postponed 是這樣的則數
async function sendSocial(vapid: Awaited<ReturnType<typeof loadVapid>>, stopAt: number) {
  const counts = { items: 0, sent: 0, removed: 0, failed: 0, skipped: 0, postponed: 0 };
  const items = await sql`
    with claimed as (
      update public.habitly_notifications set pushed_at = now()
      where pushed_at is null and read_at is null and created_at > now() - interval '15 minutes'
      returning id, user_id, actor_id, type, post_id, detail, created_at, group_id
    ), requests as (
      update public.habitly_follows set request_pushed_at = now()
      where status = 'pending' and request_pushed_at is null and created_at > now() - interval '15 minutes'
      returning id, followee_id as user_id, follower_id as actor_id, 'follow_request'::text as type, null::uuid as post_id, null::text as detail, created_at, null::uuid as group_id
    ), items as (select * from claimed union all select * from requests)
    select i.id, i.user_id, i.actor_id, i.type, i.post_id, i.group_id, i.detail,
           actor.data->'user'->>'name' as name, actor.data->'user'->>'handle' as handle,
           me.data->'settings'->>'language' as language
    from items i
    join public.habitly_profiles me on me.user_id = i.user_id and me.data->'settings'->>'socialAlerts' = 'true'
    left join public.habitly_profiles actor on actor.user_id = i.actor_id
    where exists (select 1 from public.habitly_push_subscriptions s where s.user_id = i.user_id)
      and not public.habitly_blocked_between(i.user_id, i.actor_id)
    order by i.created_at desc`;
  if (!items.length) return counts;
  counts.items = items.length;
  const byUser = new Map<string, typeof items[number][]>();
  for (const item of items) byUser.set(item.user_id, [...(byUser.get(item.user_id) || []), item]);
  const subscriptions = await sql<(Subscription & { user_id: string })[]>`
    select endpoint, user_id, p256dh, auth from public.habitly_push_subscriptions
    where user_id in ${sql([...byUser.keys()])}`;
  const postponed: typeof items[number][] = [];
  await forEachSafely("社群推播", [...byUser], async ([userId, list]) => {
    if (Date.now() > stopAt) {
      postponed.push(...list);
      return;
    }
    const devices = subscriptions.filter((subscription) => subscription.user_id === userId);
    // 手機關機或沒網路時，推播服務最多保留一天
    const to = await recipientCode(vapid.secret, userId);
    for (const payload of socialPayloads(list, list[0].language)) await deliver(devices, { ...payload, to }, vapid, counts, 24 * 60 * 60);
  }, () => { counts.failed += 1; });
  counts.postponed = postponed.length;
  if (postponed.length) {
    const ids = sql.json(postponed.map((item) => item.id));
    await sql`update public.habitly_notifications set pushed_at = null
      where id in (select value::uuid from jsonb_array_elements_text(${ids}::jsonb))`;
    await sql`update public.habitly_follows set request_pushed_at = null
      where id in (select value::uuid from jsonb_array_elements_text(${ids}::jsonb))`;
  }
  return counts;
}

type Reminded = { user_id: string; devices: Subscription[]; time_zone: string; last_seen: Date; data: Record<string, unknown> };

// 有訂閱裝置的人，加上判斷提醒需要的資料，一個人一列。
// 打卡紀錄會越積越多，只拿這四天的日期和狀態（世界各地的「昨天」「今天」和深夜要看的「明天」都在裡面），
// 備註、照片都不讀；打過卡沒有在這裡先算好。資料格式不對的一律當作空的，一個人壞掉不會讓整個查詢失敗
function loadReminded(now: Date) {
  const keys = [-2, -1, 0, 1].map((offset) => new Date(now.getTime() + offset * 86_400_000).toISOString().slice(0, 10));
  return sql<Reminded[]>`
    select d.user_id, d.devices, d.time_zone, d.last_seen,
           jsonb_build_object(
             'settings', p.data->'settings',
             'schedule', (
               select jsonb_object_agg(k.key, p.data->'schedule'->k.key)
               from unnest(array[${keys[0]}, ${keys[1]}, ${keys[2]}, ${keys[3]}]::text[]) as k(key)
               where jsonb_typeof(p.data->'schedule'->k.key) = 'array'
             ),
             'habits', (
               select jsonb_agg((h.item - 'logs') || jsonb_build_object('logs', l.recent, 'everCompleted', l.ever) order by h.position)
               from jsonb_array_elements(case when jsonb_typeof(p.data->'habits') = 'array' then p.data->'habits' else '[]'::jsonb end) with ordinality as h(item, position)
               cross join lateral (
                 select coalesce(jsonb_agg(jsonb_build_object('date', log->'date', 'status', log->'status')) filter (where log->>'date' in ${sql(keys)}), '[]'::jsonb) as recent,
                        coalesce(bool_or(log->>'date' <> '' and coalesce(nullif(log->>'status', ''), 'completed') = 'completed'), false) as ever
                 from jsonb_array_elements(case when jsonb_typeof(h.item->'logs') = 'array' then h.item->'logs' else '[]'::jsonb end) as log
               ) l
               where jsonb_typeof(h.item) = 'object'
             )
           ) as data
    from (
      select s.user_id, max(s.updated_at) as last_seen,
             -- 時間以最近打開過 App 的裝置所在時區為準
             (array_agg(s.time_zone order by s.updated_at desc, s.endpoint))[1] as time_zone,
             jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)) as devices
      from public.habitly_push_subscriptions s
      group by s.user_id
    ) d
    join public.habitly_profiles p on p.user_id = d.user_id
    where p.data->'settings'->>'notifications' is distinct from 'false'
       or p.data->'settings'->>'dailyReminder' is not null
       or p.data->'settings'->>'randomReminder' in ('1', '2', '3')`;
}

// 這些人最近一次打開 App 是什麼時候（毫秒）。
// 打開 App 時登入憑證會更新（最多一小時一次），不管用哪台裝置；裝置登記推播的時間也算，
// 所以就算哪天讀不到登入紀錄，也只是退回看有推播的裝置
async function lastSeen(users: Reminded[]) {
  const seen = new Map(users.map((user) => [user.user_id, new Date(user.last_seen).getTime()]));
  if (users.length) {
    try {
      const sessions = await sql`
        select user_id, max(updated_at) as last_seen from auth.sessions
        where user_id in ${sql([...seen.keys()])} group by user_id`;
      for (const session of sessions) seen.set(session.user_id, Math.max(seen.get(session.user_id)!, new Date(session.last_seen).getTime()));
    } catch (error) {
      console.error("讀不到登入紀錄，改看裝置登記的時間：", errorSummary(error));
    }
  }
  return seen;
}

// 要登記的「送過了」。name 是習慣 id，或 @ 開頭的代號；time 是習慣開始的時間（HH:MM，沒有就是 null），key 是記在哪一天
type Claim = { name: string; time: string | null; key: string };

// 先登記「送過了」，搶到的才送，排程重疊也不會重複。記成「name@time」，沒有 time 的只記 name。
// 回傳搶到的（「代號 日期」），值是「這個習慣那天是不是已經提醒過」（時間改過，這次是再提醒）。
// 同一天提醒過之後，時間改得更晚才會再提醒；同一個時間、改得更早（剛剛才提醒過）都不會。
// 第 6 版以前只記習慣、沒有時間：11 分鐘內送過的就是這一次（開始前 10 分鐘內才會送），換版當下才不會重複
async function claimReminders(userId: string, claims: Claim[]) {
  const claimed = await sql`
    insert into public.habitly_push_sent (user_id, habit_id, local_date)
    select ${userId}::uuid, wanted.name || coalesce('@' || wanted.time, ''), wanted.key
    from jsonb_to_recordset(${sql.json(claims)}::jsonb) as wanted(name text, time text, key date)
    where not exists (
      select 1 from public.habitly_push_sent sent
      where sent.user_id = ${userId}::uuid and sent.local_date = wanted.key
        and (
          (sent.habit_id = wanted.name || '@' || right(sent.habit_id, 5) and right(sent.habit_id, 5) >= wanted.time)
          or (sent.habit_id = wanted.name and sent.sent_at > now() - interval '11 minutes')
        )
    )
    order by 2, 3
    on conflict do nothing
    returning habit_id, local_date::text as key, exists (
      select 1 from public.habitly_push_sent earlier
      where earlier.user_id = ${userId}::uuid and earlier.local_date = habitly_push_sent.local_date
        and earlier.habit_id in (left(habitly_push_sent.habit_id, -6), left(habitly_push_sent.habit_id, -5) || right(earlier.habit_id, 5))
    ) as again`;
  return new Map(claimed.map((row) => [`${row.habit_id} ${row.key}`, row.again as boolean]));
}

// 登記不定時提醒，回傳要送的；不用送就回傳 null。
// 先看送出紀錄算出這次提醒哪幾個習慣，再一起登記。別的排程剛好同時登記了其中一筆，資料庫會整批退回，
// 就重新讀紀錄再算一次，所以每個習慣不會超過兩次，也不會漏掉其他的
async function claimUnfinished(user: Reminded, now: Date) {
  const local = localNow(user.time_zone, now);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const sent = await sql<{ id: string; key: string; sent_at: Date }[]>`
      select habit_id as id, local_date::text as key, sent_at from public.habitly_push_sent
      where user_id = ${user.user_id}::uuid and local_date between ${local.key}::date - 1 and ${local.key}::date
        and (habit_id like '@unfinished-%' or habit_id like '@random-%')`;
    // 用當地時鐘算「幾分鐘前」，不用實際經過的時間：秋天時鐘調慢的那晚，同一個 1:30 會來兩次，第二次才認得出送過了
    const clock = ({ key, minutes }: { key: string; minutes: number }) => Date.parse(key) / 60_000 + minutes;
    const reminder = unfinishedReminder(user.data, local, user.user_id,
      sent.map((row) => ({ id: row.id, key: row.key, minutesAgo: clock(local) - clock(localNow(user.time_zone, new Date(row.sent_at))) })));
    if (!reminder) return null;
    try {
      await sql`
        insert into public.habitly_push_sent (user_id, habit_id, local_date, sent_at)
        select ${user.user_id}::uuid, record.id, record.key, ${now.toISOString()}::timestamptz
        from jsonb_to_recordset(${sql.json(reminder.records)}::jsonb) as record(id text, key date)
        order by 2, 3`;
      return reminder;
    } catch (error) {
      if ((error as { code?: string }).code !== "23505") throw error;
    }
  }
  return null;
}

// 每日提醒和習慣提醒同時進行：某個人的推播服務卡住，或同一時間有很多習慣，都不會擋住別人的每日提醒
async function sendReminders(vapid: Awaited<ReturnType<typeof importVapidKeys>>, now: Date, stopAt: number) {
  const users = [...await loadReminded(now)];
  const result = { users: users.length, reminders: 0, daily: 0, random: 0, sent: 0, removed: 0, failed: 0, skipped: 0, errors: 0 };
  const onError = () => { result.errors += 1; };

  // 先算好每個人要送什麼，這一步不連線
  const habitDue: { user: Reminded; reminders: ReturnType<typeof upcomingReminders> }[] = [];
  const dailyDue: { user: Reminded; daily: ReturnType<typeof dailyReminder> }[] = [];
  await forEachSafely("計算提醒", users, async (user) => {
    const local = localNow(user.time_zone, now);
    const daily = dailyReminder(user.data, local, user.user_id);
    if (daily || mayRemindUnfinished(user.data, local, user.user_id)) dailyDue.push({ user, daily });
    const reminders = upcomingReminders(user.data, local);
    if (reminders.length) habitDue.push({ user, reminders });
  }, onError);

  const sendDaily = async () => {
    const seen = await lastSeen(dailyDue.map((item) => item.user));
    const active = dailyDue.filter(({ user }) => seen.get(user.user_id)! >= now.getTime() - INACTIVE_DAYS * 86_400_000);
    await forEachSafely("每日提醒", active, async ({ user, daily }) => {
      if (Date.now() > stopAt) return;
      if (daily) {
        if (!(await claimReminders(user.user_id, [{ name: daily.id, time: null, key: daily.key }])).size) return;
        result.daily += 1;
        await deliver(user.devices, daily.payload, vapid, result, DAILY_TTL);
        return;
      }
      const reminder = await claimUnfinished(user, now);
      if (!reminder) return;
      result.random += 1;
      await deliver(user.devices, reminder.payload, vapid, result, DAILY_TTL);
    }, onError);
  };
  // 快開始的先送，全部都送。一個人很多則時分輪：每個人都送完一批，才送下一批，
  // 有人的推播服務卡住也只佔用一次逾時，不會讓後面的人等不到
  const sendHabits = async () => {
    let waiting = habitDue;
    while (waiting.length && Date.now() <= stopAt) {
      const more: typeof habitDue = [];
      await forEachSafely("習慣提醒", waiting, async ({ user, reminders }) => {
        if (Date.now() > stopAt) return;
        if (reminders.length > PARALLEL) more.push({ user, reminders: reminders.slice(PARALLEL) });
        const batch = reminders.slice(0, PARALLEL);
        const claimed = await claimReminders(user.user_id, batch.map(({ habitId, start, key }) => ({ name: habitId, time: start, key })));
        // 同一個人的幾則一起送：推播服務卡住時只等一次逾時
        await forEachSafely("習慣提醒", batch, async ({ habitId, start, key, payload }) => {
          const id = `${habitId}@${start} ${key}`;
          const again = claimed.get(id);
          if (!claimed.delete(id)) return;
          result.reminders += 1;
          // 時間改過、再提醒一次：tag 要和前一則不同，手機才會再響
          const tag = again ? `${payload.tag}-${start}` : payload.tag;
          await deliver(user.devices, { ...payload, tag, url: "./" }, vapid, result);
        }, onError);
      }, onError);
      waiting = more;
    }
  };
  await Promise.all([sendDaily(), sendHabits()]);
  return result;
}

// 寄信要的金鑰和收件信箱；還沒設定就是空的
const mailSecrets = () => ({ key: Deno.env.get("RESEND_API_KEY")?.trim() || "", to: Deno.env.get("FEEDBACK_TO")?.trim() || "" });

// 今天（UTC）用掉的寄信額度：意見信、檢舉信、確認信。剛試過、還不知道結果的也先算進去。
// 確認信的數量是從帳號資料推算的，和 launch-check.sql 一樣
const mailUsed = (tx: typeof sql) => tx`
  today as (
    select date_trunc('day', now(), 'UTC') as start
  ), used as (
    select (select count(*) from public.habitly_feedback, today
             where mailed_at >= today.start or (mailed_at is null and mail_tried_at > now() - interval '5 minutes' and mail_next_at > now())) as feedback,
           (select count(*) from public.habitly_reports, today
             where mailed_at >= today.start or (mailed_at is null and mail_tried_at > now() - interval '5 minutes' and mail_next_at > now())) as reports,
           (select count(*) filter (where u.confirmation_sent_at >= today.start)
                 + count(*) filter (where u.recovery_sent_at >= today.start)
                 + count(*) filter (where u.email_change_sent_at >= today.start)
              from auth.users u, today) as account
  )`;

type Report = {
  id: string; target_kind: string; reason: string; snapshot: Record<string, unknown> | null; created_at: Date; mail_attempts: number;
  handle: string | null; deleted: boolean; mail_text: string | null; has_detail: boolean; people: number; hidden: boolean; suspended: boolean;
};

// 檢舉通知：寄到同一個信箱，比意見信先寄。已經處理過的（不是 open）不寄。
// 查詢只拿信裡要用的欄位，檢舉的人是誰、補充說明的內容都不會讀出來
async function sendReports(stopAt: number) {
  const counts = { sent: 0, failed: 0, waiting: 0 };
  const [{ waiting, due }] = await sql`
    select count(*)::int as waiting, count(*) filter (where mail_next_at <= now())::int as due
    from public.habitly_reports where mailed_at is null and status = 'open'`;
  counts.waiting = waiting;
  const { key, to } = mailSecrets();
  if (!due || !key || !to || Date.now() > stopAt) return counts;

  // 和意見信用同一把鎖：一次只有一個排程能登記，兩種信加起來也不會超過額度。
  // 每個人的第一則先寄，再輪到第二則，有人一次檢舉很多則也不會擋住別人
  const claimed = await sql.begin(async (tx) => {
    const [{ mine }] = await tx`select pg_try_advisory_xact_lock(hashtextextended('habitly_feedback_mail', 0)) as mine`;
    if (!mine) return [];
    return await tx<Report[]>`
      with ${mailUsed(tx as unknown as typeof sql)}, ranked as (
        select r.id, r.created_at, r.mail_next_at,
               row_number() over (partition by r.reporter_id order by r.created_at, r.id)
               + (select count(*) from public.habitly_reports o, today where o.reporter_id = r.reporter_id and o.mailed_at >= today.start) as nth
        from public.habitly_reports r
        where r.mailed_at is null and r.status = 'open'
      ), picked as (
        select ranked.id from ranked
        where ranked.nth <= ${REPORT_PER_PERSON}::int and ranked.mail_next_at <= now()
        order by ranked.nth, ranked.created_at
        limit (select greatest(0, least(${REPORT_BATCH}::int, ${REPORT_DAILY}::int - reports, ${MAIL_RESERVE}::int - feedback - reports - account)) from used)
      )
      update public.habitly_reports r
         set mail_attempts = r.mail_attempts + 1, mail_tried_at = now(), mail_next_at = now() + interval '10 minutes'
        from picked
       where r.id = picked.id
      returning r.id, r.target_kind, r.reason, r.snapshot, r.created_at, r.mail_attempts, r.mail_text, r.detail is not null as has_detail,
                r.target_user_id is null as deleted,
                (select p.data->'user'->>'handle' from public.habitly_profiles p where p.user_id = r.target_user_id) as handle,
                (select count(*)::int from public.habitly_reports o
                  where o.target_kind = r.target_kind and o.target_id = r.target_id and o.status <> 'dismissed') as people,
                public.habitly_report_hidden(r.target_kind, r.target_id) as hidden,
                public.habitly_is_suspended(r.target_user_id) as suspended`;
  });

  const left = waiting - claimed.length;
  await forEachSafely("檢舉信", [...claimed], async (item) => {
    const mail = reportMail({ ...item, waiting: left });
    // 人數、狀態、等待數會變，重寄一定要用第一次存下來的那份：同一個代碼配上不同內容，Resend 會拒絕（409），
    // 我們會以為已經寄過，信就不見了。先存好再寄，存不進去就不寄
    if (item.mail_text) mail.text = item.mail_text;
    else await sql`update public.habitly_reports set mail_text = ${mail.text} where id = ${item.id}`;
    const outcome = await sendMail(mail, { key, to, idempotencyKey: `habitly-report-${item.id}`, fetchImpl: timedFetch })
      .catch((error) => ({ ok: false, status: 0, error: errorSummary(error).slice(0, 60) }));
    if (outcome.ok) {
      counts.sent += 1;
      counts.waiting -= 1;
      await sql`update public.habitly_reports set mailed_at = now(), mail_error = ${outcome.error || null}, mail_text = null where id = ${item.id}`;
    } else {
      counts.failed += 1;
      console.warn("檢舉信沒寄出去，晚點再試：", outcome.error);
      await sql`
        update public.habitly_reports
           set mail_error = ${outcome.error}, mail_next_at = now() + make_interval(mins => ${retryMinutes(item.mail_attempts, outcome.status)})
         where id = ${item.id}`;
    }
  }, () => { counts.failed += 1; });
  return counts;
}

type Feedback = { id: string; body: string; can_reply: boolean; context: Record<string, unknown>; created_at: Date; email: string | null; mail_attempts: number };

// 意見回饋：寄到 FEEDBACK_TO。還沒設定金鑰時只存著，不算失敗，設定好的下一分鐘就會補寄。
// waiting 是還沒寄出的則數
async function sendFeedback(stopAt: number) {
  const counts = { sent: 0, failed: 0, waiting: 0 };
  const [{ waiting, due }] = await sql`
    select count(*)::int as waiting, count(*) filter (where mail_next_at <= now())::int as due
    from public.habitly_feedback where mailed_at is null`;
  counts.waiting = waiting;
  const { key, to } = mailSecrets();
  if (!due || !key || !to || Date.now() > stopAt) return counts;

  // 先登記再寄，一次只有一個排程能登記，才不會重複寄或超過上限。
  // 登記後 10 分鐘內沒有結果（例如函式被強制結束）就會再試
  const claimed = await sql.begin(async (tx) => {
    const [{ mine }] = await tx`select pg_try_advisory_xact_lock(hashtextextended('habitly_feedback_mail', 0)) as mine`;
    if (!mine) return [];
    return await tx<Feedback[]>`
      with ${mailUsed(tx as unknown as typeof sql)}, picked as (
        select f.id from public.habitly_feedback f
        where f.mailed_at is null and f.mail_next_at <= now()
        order by f.created_at
        limit (select greatest(0, least(${FEEDBACK_BATCH}::int, ${FEEDBACK_DAILY}::int - feedback, ${MAIL_RESERVE}::int - feedback - reports - account)) from used)
        for update skip locked
      )
      update public.habitly_feedback f
         set mail_attempts = f.mail_attempts + 1, mail_tried_at = now(), mail_next_at = now() + interval '10 minutes'
        from picked
       where f.id = picked.id
      returning f.id, f.body, f.can_reply, f.context, f.created_at, f.mail_attempts,
                case when f.can_reply then (select u.email from auth.users u where u.id = f.user_id and u.email_confirmed_at is not null) end as email`;
  });

  await forEachSafely("意見信", [...claimed], async (item) => {
    const outcome = await sendMail(feedbackMail(item), { key, to, idempotencyKey: `habitly-feedback-${item.id}`, fetchImpl: timedFetch })
      .catch((error) => ({ ok: false, status: 0, error: errorSummary(error).slice(0, 60) }));
    if (outcome.ok) {
      counts.sent += 1;
      counts.waiting -= 1;
      await sql`update public.habitly_feedback set mailed_at = now(), mail_error = ${outcome.error || null} where id = ${item.id}`;
    } else {
      counts.failed += 1;
      console.warn("意見信沒寄出去，晚點再試：", outcome.error);
      await sql`
        update public.habitly_feedback
           set mail_error = ${outcome.error}, mail_next_at = now() + make_interval(mins => ${retryMinutes(item.mail_attempts, outcome.status)})
         where id = ${item.id}`;
    }
  }, () => { counts.failed += 1; });
  return counts;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const stopAt = Date.now() + CLAIM_SECONDS * 1000;
  try {
    const [row] = await sql`select public_key, private_jwk, cron_token from public.habitly_push_keys where id = 1`;
    if (!row || !sameText(request.headers.get("x-habitly-cron") ?? "", row.cron_token)) {
      return new Response("Forbidden", { status: 403 });
    }
    const vapid = await loadVapid(row);
    const options = await request.json().catch(() => ({}));
    const now = options?.now ? new Date(options.now) : new Date();

    // 測試用：只算給定的資料會送出哪些推播，不讀寫資料庫、不送推播
    if (options?.dryRun === true) {
      if (options.social) return Response.json({ social: socialPayloads(options.social, options.language) });
      const local = localNow(options.timeZone || "Asia/Taipei", now);
      return Response.json({ local, reminders: upcomingReminders(options.data, local), daily: dailyReminder(options.data, local, options.userId) || unfinishedReminder(options.data, local, options.userId, options.sent || []) });
    }

    // 社群通知、提醒、寄信同時進行、互不影響：其中一個出錯或卡住，其他的照樣送
    const safely = <T>(label: string, work: Promise<T>) => work.catch((error) => {
      console.error(`${label}失敗：`, errorSummary(error));
      return { error: errorSummary(error) };
    });
    // 檢舉信先寄，額度不夠時留給它；它出錯也不會擋住意見信
    const sendMails = async () => ({
      reports: await safely("檢舉信", sendReports(stopAt)),
      feedback: await safely("意見信", sendFeedback(stopAt))
    });
    const [social, reminders, mails] = await Promise.all([
      safely("社群推播", sendSocial(vapid, stopAt)),
      safely("提醒", sendReminders(vapid, now, stopAt)),
      sendMails()
    ]);

    // 每小時清一次舊紀錄，資料庫才不會越長越大：送出紀錄留 30 天，用來看成效；排程每分鐘的執行紀錄留 3 天；意見回饋留 180 天（隱私權政策有寫，要改就一起改）
    if (now.getUTCMinutes() === 0) {
      await sql`delete from public.habitly_push_sent where sent_at < now() - interval '30 days'`
        .catch((error) => console.warn("清除送出紀錄失敗：", errorSummary(error)));
      await sql`delete from cron.job_run_details where end_time < now() - interval '3 days'`
        .catch((error) => console.warn("清除排程紀錄失敗：", errorSummary(error)));
      await sql`delete from public.habitly_feedback where created_at < now() - interval '180 days'`
        .catch((error) => console.warn("清除意見回饋失敗：", errorSummary(error)));
    }
    return Response.json({ ...reminders, social, ...mails }, { status: "error" in reminders ? 500 : 200 });
  } catch (error) {
    console.error("習慣提醒執行失敗：", errorSummary(error));
    return Response.json({ error: errorSummary(error) }, { status: 500 });
  }
});
