// Service worker TradeBot IA : notifications uniquement (aucun cache, l'application reste toujours à jour).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

self.addEventListener("push", event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: "TradeBot IA", body: event.data ? event.data.text() : "" }; }
  const title = typeof data.title === "string" ? data.title : "TradeBot IA";
  event.waitUntil(self.registration.showNotification(title, {
    body: typeof data.body === "string" ? data.body : "",
    tag: typeof data.tag === "string" ? data.tag : undefined,
    icon: "/tradebot-icon-192.png",
    badge: "/tradebot-icon-192.png",
    data: { url: typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/" },
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const url = event.notification.data && event.notification.data.url || "/";
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    for (const client of list) {
      if ("focus" in client) { client.navigate(url).catch(() => undefined); return client.focus(); }
    }
    return self.clients.openWindow(url);
  }));
});
