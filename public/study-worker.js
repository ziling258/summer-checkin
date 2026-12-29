// 只缓存公开离线页，避免账户、聊天和 API 数据留在 Cache Storage 中。
const cacheName = "study-offline-v1";
self.addEventListener("install", (event) =>
  event.waitUntil(caches.open(cacheName).then((cache) => cache.add("/offline.html"))),
);
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  if (
    event.request.method === "GET" &&
    event.request.mode === "navigate" &&
    new URL(event.request.url).origin === location.origin
  ) {
    event.respondWith(fetch(event.request).catch(() => caches.match("/offline.html")));
  }
});
