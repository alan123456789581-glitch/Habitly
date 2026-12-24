// 推播：資料庫排程（pg_cron）每分鐘呼叫一次，送到使用者訂閱過的裝置（網頁關著也收得到）
//   • 習慣提醒：10 分鐘內要開始、還沒完成的習慣
//   • 每日提醒：到了自己選的時間，或每天 1～3 次不定時，今天還有習慣沒做完（只寫數量）
//   • 測試通知：使用者在設定按「傳送測試通知」，確認這台裝置收得到
//   • 社群通知：新的按讚、留言、追蹤、邀請、加入習慣（要在設定打開「社群通知」；每天有上限）
// 只接受帶著排程暗號（x-habitly-cron，存在 habitly_push_keys，只有伺服器讀得到）的呼叫
import postgres from "npm:postgres@3.4.5";
import { generateVapidKeys, importVapidKeys, sendWebPush } from "./webpush.js";
import { DAILY_ID, dailyReminder, isPushEndpoint, localNow, testPayload, upcomingReminders } from "./reminders.js";
import { SOCIAL_IDS, socialPayloads } from "./social.js";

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
  return importVapidKeys(publicKey, privateJwk);
}

const timedFetch: typeof fetch = (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(10_000) });

// 每日提醒：手機離線超過 2 小時就不補送
const DAILY_TTL = 2 * 60 * 60;
// 測試通知：超過這個時間還沒送或還沒收到就作廢（request_habitly_push_test 回傳的 expires_at 也是 5 分鐘）
const TEST_TTL = 5 * 60;
// 最多同時處理幾筆：很多人選同一個時間時不會排太久，也不會一次開太多連線
const PARALLEL = 20;
// 一個人每次執行最多送幾則習慣提醒，快開始的先送；其他的不登記，下一分鐘再送
const MAX_REMINDERS_PER_RUN = 5;
// 雲端函式最多跑 150 秒就會被強制結束。過了這個時間不再登記新的提醒，留給下一分鐘的排程，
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

// 測試通知：先清掉「等著要送」的記號再送，排程重疊也不會重複；
// 過期的、裝置已經換人登入的只清掉、不送
async function sendTests(vapid: Awaited<ReturnType<typeof importVapidKeys>>) {
  const counts = { items: 0, sent: 0, removed: 0, failed: 0, skipped: 0 };
  const tests = await sql<(Subscription & { test_id: string; language: string | null })[]>`
    with waiting as (
      select endpoint, test_requested_by, test_requested_at from public.habitly_push_subscriptions
      where test_requested_by is not null
      for update skip locked
    ), claimed as (
      update public.habitly_push_subscriptions s set test_requested_by = null
      from waiting w
      where s.endpoint = w.endpoint
      returning s.endpoint, s.p256dh, s.auth, s.user_id, w.test_requested_by, w.test_requested_at
    )
    select c.endpoint, c.p256dh, c.auth, (extract(epoch from c.test_requested_at) * 1000)::bigint::text as test_id,
           p.data->'settings'->>'language' as language
    from claimed c
    left join public.habitly_profiles p on p.user_id = c.user_id
    where c.test_requested_by = c.user_id
      and c.test_requested_at > now() - make_interval(secs => ${TEST_TTL})`;
  counts.items = tests.length;
  await forEachSafely("測試通知", [...tests], (test) => deliver([test], testPayload(test.language, test.test_id), vapid, counts, TEST_TTL), () => { counts.failed += 1; });
  return counts;
}

// 社群通知：先標記「處理過了」再送，排程重疊也不會重複；
// 只看 15 分鐘內還沒讀過的，沒開社群通知或沒有訂閱裝置的只標記、不送。
// 超過每天上限的也一樣：留在 App 裡，不補送。limited 是因此沒送的則數
async function sendSocial(vapid: Awaited<ReturnType<typeof importVapidKeys>>, now: Date) {
  const counts = { items: 0, sent: 0, removed: 0, failed: 0, skipped: 0, limited: 0 };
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
  const subscriptions = await sql<(Subscription & { user_id: string; time_zone: string })[]>`
    select endpoint, user_id, p256dh, auth, time_zone from public.habitly_push_subscriptions
    where user_id in ${sql([...byUser.keys()])} order by updated_at desc, endpoint`;
  await forEachSafely("社群推播", [...byUser], async ([userId, list]) => {
    const devices = subscriptions.filter((subscription) => subscription.user_id === userId);
    if (!devices.length) return;
    // 「一天」以最近打開過 App 的裝置所在時區為準，和提醒一樣
    const payloads = socialPayloads(list, list[0].language);
    const allowed = await claimSocial(userId, localNow(devices[0].time_zone, now).key, payloads.length);
    counts.limited += payloads.length - allowed;
    // 手機關機或沒網路時，推播服務最多保留一天。名額不夠時送最新的
    for (const payload of payloads.slice(0, allowed)) await deliver(devices, payload, vapid, counts, 24 * 60 * 60);
  }, () => { counts.failed += 1; });
  return counts;
}

type Reminded = { user_id: string; devices: Subscription[]; time_zone: string; last_seen: Date; data: Record<string, unknown> };

// 有訂閱裝置的人，加上判斷提醒需要的資料，一個人一列。
// 打卡紀錄會越積越多，只拿今天前後各一天的日期和狀態（世界各地的「今天」都在這三天裡），
// 備註、照片都不讀；打過卡沒有在這裡先算好。資料格式不對的一律當作空的，一個人壞掉不會讓整個查詢失敗
function loadReminded(now: Date) {
  const keys = [-1, 0, 1].map((offset) => new Date(now.getTime() + offset * 86_400_000).toISOString().slice(0, 10));
  return sql<Reminded[]>`
    select d.user_id, d.devices, d.time_zone, d.last_seen,
           jsonb_build_object(
             'settings', p.data->'settings',
             'schedule', (
               select jsonb_object_agg(k.key, p.data->'schedule'->k.key)
               from unnest(array[${keys[0]}, ${keys[1]}, ${keys[2]}]::text[]) as k(key)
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

// 先登記「今天提醒過了」，搶到的才送，排程重疊也不會重複提醒。
// 照 ids 的順序，最多登記 limit 個還沒提醒過的；回傳搶到的
async function claim(userId: string, ids: string[], key: string, limit = 1) {
  const claimed = await sql`
    insert into public.habitly_push_sent (user_id, habit_id, local_date)
    select ${userId}::uuid, wanted.id, ${key}::date
    from jsonb_array_elements_text(${sql.json(ids)}::jsonb) with ordinality as wanted(id, position)
    where not exists (
      select 1 from public.habitly_push_sent sent
      where sent.user_id = ${userId}::uuid and sent.habit_id = wanted.id and sent.local_date = ${key}::date
    )
    order by wanted.position
    limit ${limit}
    on conflict do nothing
    returning habit_id`;
  return new Set(claimed.map((row) => row.habit_id as string));
}

// 登記習慣提醒，記成「習慣@開始時間」，照順序最多登記 limit 個。
// 回傳搶到的，值是「這個習慣那天是不是已經提醒過」（時間改過，這次是再提醒）
// 同一天提醒過之後，時間改得更晚才會再提醒；同一個時間、改得更早（剛剛才提醒過）都不會。
// 第 6 版以前只記習慣、沒有時間：11 分鐘內送過的就是這一次（開始前 10 分鐘內才會送），部署當下才不會重複
async function claimReminders(userId: string, reminders: { habitId: string; start: string }[], key: string, limit: number) {
  const wanted = reminders.map(({ habitId, start }) => ({ habitId, start }));
  const claimed = await sql`
    insert into public.habitly_push_sent (user_id, habit_id, local_date)
    select ${userId}::uuid, wanted.item->>'habitId' || '@' || (wanted.item->>'start'), ${key}::date
    from jsonb_array_elements(${sql.json(wanted)}::jsonb) with ordinality as wanted(item, position)
    where not exists (
      select 1 from public.habitly_push_sent sent
      where sent.user_id = ${userId}::uuid and sent.local_date = ${key}::date
        and (
          (sent.habit_id = wanted.item->>'habitId' || '@' || right(sent.habit_id, 5) and right(sent.habit_id, 5) >= wanted.item->>'start')
          or (sent.habit_id = wanted.item->>'habitId' and sent.sent_at > now() - interval '11 minutes')
        )
    )
    order by wanted.position
    limit ${limit}
    on conflict do nothing
    returning habit_id, exists (
      select 1 from public.habitly_push_sent earlier
      where earlier.user_id = ${userId}::uuid and earlier.local_date = ${key}::date
        and earlier.habit_id in (left(habitly_push_sent.habit_id, -6), left(habitly_push_sent.habit_id, -5) || right(earlier.habit_id, 5))
    ) as again`;
  return new Map(claimed.map((row) => [row.habit_id as string, row.again as boolean]));
}

// 登記今天要送的社群通知，回傳還能送幾則。
// 兩個排程剛好搶同一個名額時，沒搶到的再試一次，才不會明明還有名額卻沒送
async function claimSocial(userId: string, key: string, wanted: number) {
  let claimed = 0;
  for (let attempt = 0; attempt < 3 && claimed < wanted; attempt += 1) {
    claimed += (await claim(userId, SOCIAL_IDS, key, wanted - claimed)).size;
  }
  return claimed;
}

// 每日提醒和習慣提醒同時進行：某個人的推播服務卡住，或同一時間有很多習慣，都不會擋住別人的每日提醒
async function sendReminders(vapid: Awaited<ReturnType<typeof importVapidKeys>>, now: Date) {
  const stopAt = Date.now() + CLAIM_SECONDS * 1000;
  const users = [...await loadReminded(now)];
  const result = { users: users.length, reminders: 0, daily: 0, random: 0, sent: 0, removed: 0, failed: 0, skipped: 0, errors: 0 };
  const onError = () => { result.errors += 1; };

  // 先算好每個人要送什麼，這一步不連線
  const habitDue: { user: Reminded; reminders: ReturnType<typeof upcomingReminders> }[] = [];
  const dailyDue: { user: Reminded; key: string; id: string; activeDays: number; payload: unknown }[] = [];
  await forEachSafely("計算提醒", users, async (user) => {
    const local = localNow(user.time_zone, now);
    const daily = dailyReminder(user.data, local, user.user_id);
    if (daily) dailyDue.push({ user, key: local.key, id: daily.id, activeDays: daily.activeDays, payload: daily.payload });
    const reminders = upcomingReminders(user.data, local);
    if (reminders.length) habitDue.push({ user, reminders });
  }, onError);

  const sendDaily = async () => {
    const seen = await lastSeen(dailyDue.map((item) => item.user));
    const active = dailyDue.filter((item) => seen.get(item.user.user_id)! >= now.getTime() - item.activeDays * 86_400_000);
    await forEachSafely("每日提醒", active, async ({ user, key, id, payload }) => {
      if (Date.now() > stopAt || !(await claim(user.user_id, [id], key)).size) return;
      result[id === DAILY_ID ? "daily" : "random"] += 1;
      await deliver(user.devices, payload, vapid, result, DAILY_TTL);
    }, onError);
  };
  const sendHabits = () => forEachSafely("習慣提醒", habitDue, async ({ user, reminders }) => {
    if (Date.now() > stopAt) return;
    // 登記在習慣那天。快到午夜時可能有今天和明天的，今天的先開始，先登記
    const wanted: typeof reminders = [];
    for (const key of new Set(reminders.map((reminder) => reminder.key))) {
      const onDay = reminders.filter((reminder) => reminder.key === key);
      const claimed = await claimReminders(user.user_id, onDay, key, MAX_REMINDERS_PER_RUN - wanted.length);
      for (const reminder of onDay) {
        const id = `${reminder.habitId}@${reminder.start}`;
        const again = claimed.get(id);
        if (!claimed.delete(id)) continue;
        // 時間改過、再提醒一次：tag 要和前一則不同，手機才會再響
        const tag = again ? `${reminder.payload.tag}-${reminder.start}` : reminder.payload.tag;
        wanted.push({ ...reminder, payload: { ...reminder.payload, tag } });
      }
    }
    // 同一個人的幾則一起送：推播服務卡住時只等一次逾時
    await forEachSafely("習慣提醒", wanted, async (reminder) => {
      result.reminders += 1;
      await deliver(user.devices, { ...reminder.payload, url: "./" }, vapid, result);
    }, onError);
  }, onError);
  await Promise.all([sendDaily(), sendHabits()]);
  return result;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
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
      return Response.json({ local, reminders: upcomingReminders(options.data, local), daily: dailyReminder(options.data, local, options.userId) });
    }

    // 測試通知、社群通知、提醒同時進行、互不影響：其中一個出錯或卡住，其他的照樣送
    const safely = <T>(label: string, work: Promise<T>) => work.catch((error) => {
      console.error(`${label}失敗：`, errorSummary(error));
      return { error: errorSummary(error) };
    });
    const [test, social, reminders] = await Promise.all([
      safely("測試通知", sendTests(vapid)),
      safely("社群推播", sendSocial(vapid, now)),
      safely("提醒", sendReminders(vapid, now))
    ]);

    // 每小時清一次舊紀錄，資料庫才不會越長越大：送出紀錄留 30 天，用來看成效；排程每分鐘的執行紀錄留 3 天
    if (now.getUTCMinutes() === 0) {
      await sql`delete from public.habitly_push_sent where sent_at < now() - interval '30 days'`
        .catch((error) => console.warn("清除送出紀錄失敗：", errorSummary(error)));
      await sql`delete from cron.job_run_details where end_time < now() - interval '3 days'`
        .catch((error) => console.warn("清除排程紀錄失敗：", errorSummary(error)));
    }
    return Response.json({ ...reminders, test, social }, { status: "error" in reminders ? 500 : 200 });
  } catch (error) {
    console.error("習慣提醒執行失敗：", errorSummary(error));
    return Response.json({ error: errorSummary(error) }, { status: 500 });
  }
});
