// Habitly 背景程式：網頁關著時也能收到伺服器送來的提醒和社群通知，點通知就回到 App
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(self.registration.showNotification(data.title || "Habitly", {
    body: data.body || "",
    tag: data.tag || undefined,
    // 同一個 tag 的新通知會蓋掉舊的；伺服器要求時再提醒一次（沒有 tag 時不能設，瀏覽器會出錯）
    renotify: Boolean(data.renotify && data.tag),
    icon: "icons/icon-192.png",
    badge: "icons/badge-96.png",
    // to：這則通知是給哪個帳號的（代碼）。打開前由 App 比對，換人登入就不會打開別人的
    data: { url: new URL(data.url || "./", self.registration.scope).href, ...(data.to ? { to: String(data.to) } : {}) }
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = event.notification.data?.url || self.registration.scope;
  const to = event.notification.data?.to;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const open = windows.find((client) => client.url.startsWith(self.registration.scope));
    if (open) {
      // App 已經開著：請它打開通知指的貼文或個人頁，不用重新載入
      open.postMessage({ type: "habitly-open", url: target, ...(to ? { to } : {}) });
      return open.focus();
    }
    const url = new URL(target);
    if (to) url.searchParams.set("to", to);
    return self.clients.openWindow(url.href);
  })());
});
