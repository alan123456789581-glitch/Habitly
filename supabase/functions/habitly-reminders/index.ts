// 推播：資料庫排程（pg_cron）每分鐘呼叫一次，送到使用者訂閱過的裝置（網頁關著也收得到）
//   • 習慣提醒：10 分鐘內要開始、還沒完成的習慣
//   • 社群通知：新的按讚、留言、追蹤、邀請、加入習慣（要在設定打開「社群通知」）
// 只接受帶著排程暗號（x-habitly-cron，存在 habitly_push_keys，只有伺服器讀得到）的呼叫
import postgres from "npm:postgres@3.4.5";
import { generateVapidKeys, importVapidKeys, sendWebPush } from "./webpush.js";
import { localNow, upcomingReminders } from "./reminders.js";
import { socialPayloads } from "./social.js";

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

type Subscription = { endpoint: string; p256dh: string; auth: string };
type Counts = { sent: number; removed: number; failed: number };

async function deliver(subscriptions: Iterable<Subscription>, payload: unknown, vapid: Awaited<ReturnType<typeof importVapidKeys>>, counts: Counts, ttl?: number) {
  await Promise.all([...subscriptions].map(async (subscription) => {
    const outcome = await sendWebPush(subscription, payload, vapid, SUBJECT, { fetchImpl: timedFetch, ttl })
      .catch((error) => ({ status: 0, detail: String(error?.message || error) }));
    if (outcome.status === 404 || outcome.status === 410) {
      // 瀏覽器已經取消訂閱（例如登出、清掉網站資料）
      await sql`delete from public.habitly_push_subscriptions where endpoint = ${subscription.endpoint}`;
      counts.removed += 1;
    } else if (outcome.status >= 200 && outcome.status < 300) {
      counts.sent += 1;
    } else {
      counts.failed += 1;
      console.warn("推播失敗：", outcome.status, new URL(subscription.endpoint).host, outcome.detail);
    }
  }));
}

// 社群通知：先標記「處理過了」再送，排程重疊也不會重複；
// 只看 15 分鐘內還沒讀過的，沒開社群通知或沒有訂閱裝置的只標記、不送
async function sendSocial(vapid: Awaited<ReturnType<typeof importVapidKeys>>) {
  const counts = { items: 0, sent: 0, removed: 0, failed: 0 };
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
    select endpoint, user_id, p256dh, auth from public.habitly_push_subscriptions where user_id in ${sql([...byUser.keys()])}`;
  await Promise.all([...byUser].map(async ([userId, list]) => {
    const devices = subscriptions.filter((subscription) => subscription.user_id === userId);
    // 手機關機或沒網路時，推播服務最多保留一天
    for (const payload of socialPayloads(list, list[0].language)) await deliver(devices, payload, vapid, counts, 24 * 60 * 60);
  }));
  return counts;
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
      return Response.json({ local, reminders: upcomingReminders(options.data, local) });
    }

    // 社群通知和習慣提醒互不影響：這裡出錯，提醒照樣送
    const social = await sendSocial(vapid).catch((error) => {
      console.error("社群推播失敗：", error);
      return { error: String(error?.message || error) };
    });

    const subscriptions = await sql`
      select s.endpoint, s.user_id, s.p256dh, s.auth, s.time_zone,
             jsonb_build_object('habits', p.data -> 'habits', 'schedule', p.data -> 'schedule', 'settings', p.data -> 'settings') as data
      from public.habitly_push_subscriptions s
      join public.habitly_profiles p on p.user_id = s.user_id
      order by s.user_id, s.updated_at desc`;
    // 同一個人的裝置一起處理；時間以最近一次訂閱的裝置所在時區為準
    const users = new Map<string, { data: unknown; timeZone: string; subscriptions: typeof subscriptions }>();
    for (const subscription of subscriptions) {
      if (!users.has(subscription.user_id)) users.set(subscription.user_id, { data: subscription.data, timeZone: subscription.time_zone, subscriptions: [] as unknown as typeof subscriptions });
      users.get(subscription.user_id)!.subscriptions.push(subscription);
    }

    const result = { users: users.size, reminders: 0, sent: 0, removed: 0, failed: 0 };
    for (const [userId, user] of users) {
      const local = localNow(user.timeZone, now);
      for (const reminder of upcomingReminders(user.data, local)) {
        // 先登記「今天提醒過了」，搶到的才送，排程重疊也不會重複提醒
        const claimed = await sql`
          insert into public.habitly_push_sent (user_id, habit_id, local_date)
          values (${userId}, ${reminder.habitId}, ${local.key})
          on conflict do nothing
          returning habit_id`;
        if (!claimed.length) continue;
        result.reminders += 1;
        await deliver(user.subscriptions as unknown as Subscription[], { ...reminder.payload, url: "./" }, vapid, result);
      }
    }
    await sql`delete from public.habitly_push_sent where sent_at < now() - interval '3 days'`;
    // 排程每分鐘留一筆執行紀錄，每小時清掉三天前的，資料庫才不會越長越大
    if (now.getUTCMinutes() === 0) {
      await sql`delete from cron.job_run_details where end_time < now() - interval '3 days'`
        .catch((error) => console.warn("清除排程紀錄失敗：", error?.message || error));
    }
    return Response.json({ ...result, social });
  } catch (error) {
    console.error("習慣提醒執行失敗：", error);
    return Response.json({ error: String((error as Error)?.message || error) }, { status: 500 });
  }
});
