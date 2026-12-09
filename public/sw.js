self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const data = event.notification.data || {};
  const senderId = data.senderId || "";
  const targetUrl = senderId ? `/?chat=${encodeURIComponent(senderId)}` : "/";

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ("focus" in client) {
            client.focus();
            if (senderId) {
              client.postMessage({
                type: "OPEN_CHAT",
                senderId,
              });
            }
            return;
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      })
  );
});

self.addEventListener("push", (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload = { title: "Mini Message", body: event.data.text() };
    }
  }

  const title = payload.title || "Mini Message";
  const options = {
    body: payload.body || "你有一則新訊息",
    tag: payload.tag || "mini-message-push",
    icon: "/api/icon?size=192",
    badge: "/api/icon?size=192",
    renotify: true,
    vibrate: [200, 100, 200],
    data: {
      senderId: payload.senderId || "",
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});
