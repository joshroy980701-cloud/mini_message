self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch {
      data = { body: event.data.text() };
    }
  }

  const title = data.title || "Mini Message";
  const body = data.body || "你有一則新訊息";
  const senderId = data.senderId || "";
  const tag =
    (typeof data.tag === "string" && data.tag.trim()) ||
    (senderId ? `chat-${senderId}` : "mini-message");

  const options = {
    body,
    icon: data.icon || "/icon-192.png",
    badge: "/icon-192.png",
    tag,
    renotify: true,
    vibrate: [200, 100, 200],
    silent: false,
    data: {
      senderId,
      url: senderId ? `/?chat=${encodeURIComponent(senderId)}` : "/",
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const notifData = event.notification.data || {};
  const senderId = notifData.senderId || "";
  const targetUrl = notifData.url || "/";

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
