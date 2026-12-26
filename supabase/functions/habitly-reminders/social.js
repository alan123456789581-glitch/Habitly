// 社群推播：把同一個人這一分鐘內的新通知整理成要送的推播
// 文字是行銷部寫的，有標題，和 App 裡通知清單的 notificationText 分開；新增通知種類時兩邊都要加

// 一次超過這麼多則就合併成一則（還是會送，只是不會連響好幾次）
export const MAX_SEPARATE = 3;

function groupKey(item) {
  // 同一篇貼文的讚、留言各自合併；其他的每個人一則
  if ((item.type === "like" || item.type === "comment") && item.post_id) return `${item.type}:${item.post_id}`;
  return `${item.type}:${item.id}`;
}

// 標題和內文。名字和動作都放在內文最前面，標題被截掉也看得懂
function describe(items, english) {
  const [first] = items;
  const say = (title, body, titleEn, bodyEn) => (english ? { title: titleEn, body: bodyEn } : { title, body });
  const nameOf = (item) => String(item.name || item.handle || (english ? "Someone" : "有人")).slice(0, 40);
  const names = [...new Map(items.map((item) => [item.actor_id || item.id, nameOf(item)])).values()];
  const [name, name2] = names;
  const detail = String(first.detail || "").slice(0, 80);
  if (first.type === "like") {
    if (names.length === 1) return say("收到一個讚 👏", `${name} 對你的貼文按讚`, "You got a like 👏", `${name} liked your post`);
    if (names.length === 2) return say("收到兩個讚 👏", `${name} 和 ${name2} 對你的貼文按讚`, "Two likes for you 👏", `${name} and ${name2} liked your post`);
    const others = names.length - 1;
    return say("你的貼文好熱鬧 🎉", `${name} 和其他 ${others} 人對你的貼文按讚`, "Your post is popular 🎉", `${name} and ${others} others liked your post`);
  }
  if (first.type === "comment") {
    const n = items.length;
    if (n > 1 && names.length === 1) return say("留言區有動靜 💬", `${name} 在你的貼文留了 ${n} 則留言`, "Your comments are busy 💬", `${name} left ${n} comments on your post`);
    if (n > 1) return say("留言區有動靜 💬", `${name} 和其他人在你的貼文留了 ${n} 則留言`, "Your comments are busy 💬", `${n} new comments on your post from ${name} and others`);
    if (!detail) return say("有新留言 💬", `${name} 在你的貼文留言`, "New comment 💬", `${name} commented on your post`);
    return say("有人跟你說話 💬", `${name} 留言：「${detail}」`, "Someone's talking to you 💬", `${name} commented: "${detail}"`);
  }
  if (first.type === "join") {
    if (!detail) return say("有伴了 🙌", `${name} 加入了你分享的習慣`, "You've got company 🙌", `${name} joined a habit you shared`);
    return say("有伴了 🙌", `${name} 加入了你的習慣「${detail}」`, "You've got company 🙌", `${name} joined your habit "${detail}"`);
  }
  if (first.type === "invite") {
    if (!detail) return say("有人揪你 ✋", `${name} 邀請你一起養成習慣`, "You're invited ✋", `${name} invited you to build a habit together`);
    return say("有人揪你 ✋", `${name} 邀請你一起養成「${detail}」`, "You're invited ✋", `${name} invited you to build "${detail}" together`);
  }
  if (first.type === "follow_request") return say("有人來敲門 🚪", `${name} 想追蹤你，要不要答應由你決定`, "Someone's at the door 🚪", `${name} wants to follow you. It's up to you.`);
  if (first.type === "friend_accept" && first.detail === "follow") return say("多了一位追蹤者 🌱", `${name} 開始追蹤你了`, "New follower 🌱", `${name} started following you`);
  if (first.type === "friend_accept" && first.detail === "follow_accept") return say("追蹤成功 🎉", `${name} 接受了你的追蹤要求`, "You're in 🎉", `${name} accepted your follow request`);
  if (first.type === "friend_accept") return say("你們是好友了 🤝", `${name} 接受了你的好友邀請`, "You're friends now 🤝", `${name} accepted your friend request`);
  return say("有新消息 👋", `${name} 有新的動態`, "Something new 👋", `${name} has a new update`);
}

// 點通知要開哪裡：App 用 ?post=、?u=、?join=、?notifications= 接手
function targetUrl(item) {
  if (item.type === "invite" && item.group_id) return `./?join=${encodeURIComponent(item.group_id)}${item.handle ? `&from=${encodeURIComponent(item.handle)}` : ""}`;
  if (item.type === "follow_request") return "./?notifications=1";
  if (item.type === "friend_accept" && item.handle) return `./?u=${encodeURIComponent(item.handle)}`;
  if (item.post_id) return `./?post=${encodeURIComponent(item.post_id)}${item.type === "comment" ? "&comments=1" : ""}`;
  return "./?notifications=1";
}

// 這個帳號的收件代碼，放在推播的 to。換人登入後點開舊通知，App 才分得出不是給他的。
// 用推播私鑰一起算，看不出是誰，拿別人的 id 也算不出來。資料庫的 get_habitly_push_code 用同樣的算法，要改就兩邊一起改
export async function recipientCode(secret, userId) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`habitly-push-to|${secret}|${userId}`));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, 32);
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
      title: english ? "It's lively in here 🎉" : "這裡好熱鬧 🎉",
      body: english ? `You have ${items.length} new notifications. See who it is.` : `你有 ${items.length} 則新通知，點開看看是誰`,
      tag: `social-${items[0].id}`,
      url: "./?notifications=1"
    }];
  }
  return [...groups.values()].map((group) => ({
    ...describe(group, english),
    // 同一篇貼文的讚用同一個 tag：新的蓋掉舊的，不會一直疊
    tag: group[0].type === "like" && group[0].post_id ? `like-${group[0].post_id}` : `social-${group[0].id}`,
    url: targetUrl(group[0])
  }));
}
