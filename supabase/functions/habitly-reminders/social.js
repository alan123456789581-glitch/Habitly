// 社群推播：把同一個人這一分鐘內的新通知整理成要送的推播
// 文字和 App 裡的 notificationText 一致，那邊改了這裡也要跟著改

// 一次超過這麼多則就合併成一則，免得洗版
export const MAX_SEPARATE = 3;

// 每人每天（當地日期）最多推播幾則，幾台裝置都收到算一則。habitly_push_sent 用這些代號記，一則一個
const DAILY_LIMIT = 5;
export const SOCIAL_IDS = Array.from({ length: DAILY_LIMIT }, (_, index) => `@social-${index + 1}`);

function groupKey(item) {
  // 同一篇貼文的讚、留言各自合併；其他的每個人一則
  if ((item.type === "like" || item.type === "comment") && item.post_id) return `${item.type}:${item.post_id}`;
  return `${item.type}:${item.id}`;
}

function describe(items, english) {
  const [first] = items;
  const nameOf = (item) => String(item.name || item.handle || (english ? "Someone" : "有人")).slice(0, 40);
  const names = [...new Map(items.map((item) => [item.actor_id || item.id, nameOf(item)])).values()];
  const name = names[0];
  const detail = String(first.detail || "").slice(0, 80);
  if (first.type === "like") {
    if (names.length === 1) return english ? `${name} liked your post` : `${name} 對你的貼文按讚`;
    if (names.length === 2) return english ? `${names[0]} and ${names[1]} liked your post` : `${names[0]} 和 ${names[1]} 對你的貼文按讚`;
    return english ? `${name} and ${names.length - 1} others liked your post` : `${name} 和其他 ${names.length - 1} 人對你的貼文按讚`;
  }
  if (first.type === "comment") {
    if (items.length > 1) return english ? `${items.length} new comments on your post` : `你的貼文有 ${items.length} 則新留言`;
    if (!detail) return english ? `${name} commented on your post` : `${name} 在你的貼文留言`;
    return english ? `${name} commented: "${detail}"` : `${name} 留言：「${detail}」`;
  }
  if (first.type === "join") {
    if (!detail) return english ? `${name} joined a habit you shared` : `${name} 加入了你分享的習慣`;
    return english ? `${name} joined your habit "${detail}"` : `${name} 加入了你的習慣「${detail}」，一起養成`;
  }
  if (first.type === "invite") {
    if (!detail) return english ? `${name} invited you to build a habit together` : `${name} 邀請你一起養成習慣`;
    return english ? `${name} invited you to build "${detail}" together` : `${name} 邀請你一起養成「${detail}」`;
  }
  if (first.type === "follow_request") return english ? `${name} wants to follow you` : `${name} 想追蹤你`;
  if (first.type === "friend_accept" && first.detail === "follow") return english ? `${name} started following you` : `${name} 開始追蹤你`;
  if (first.type === "friend_accept" && first.detail === "follow_accept") return english ? `${name} accepted your follow request` : `${name} 接受了你的追蹤要求`;
  if (first.type === "friend_accept") return english ? `${name} accepted your friend request` : `${name} 接受了你的好友邀請`;
  return english ? `${name} has a new update` : `${name} 有新的動態`;
}

// 點通知要開哪裡：App 用 ?post=、?u=、?join=、?notifications= 接手
function targetUrl(item) {
  if (item.type === "invite" && item.group_id) return `./?join=${encodeURIComponent(item.group_id)}${item.handle ? `&from=${encodeURIComponent(item.handle)}` : ""}`;
  if (item.type === "follow_request") return "./?notifications=1";
  if (item.type === "friend_accept" && item.handle) return `./?u=${encodeURIComponent(item.handle)}`;
  if (item.post_id) return `./?post=${encodeURIComponent(item.post_id)}${item.type === "comment" ? "&comments=1" : ""}`;
  return "./?notifications=1";
}

export function socialPayloads(items, language) {
  const english = language === "en";
  const groups = new Map();
  for (const item of Array.isArray(items) ? items : []) {
    const key = groupKey(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  if (groups.size > MAX_SEPARATE) {
    return [{
      title: "Habitly",
      body: english ? `You have ${items.length} new notifications` : `你有 ${items.length} 則新通知`,
      tag: `social-${items[0].id}`,
      url: "./?notifications=1"
    }];
  }
  return [...groups.values()].map((group) => ({
    title: "Habitly",
    body: describe(group, english),
    // 同一篇貼文的讚用同一個 tag：新的蓋掉舊的，不會一直疊
    tag: group[0].type === "like" && group[0].post_id ? `like-${group[0].post_id}` : `social-${group[0].id}`,
    url: targetUrl(group[0])
  }));
}
