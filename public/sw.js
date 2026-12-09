self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "你有一則新訊息" };
  }

  const title = data.title || "Mini Message";
  const options = {
    body: data.body || "你有一則新訊息",
    icon: "/icon-192?v=3",
    badge: "/icon-192?v=3",
    tag: data.tag || "mini-message",
    renotify: true,
    data: {
      senderId: data.senderId || "",
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const senderId = event.notification.data?.senderId || "";
  const targetUrl = senderId ? `/?chat=${encodeURIComponent(senderId)}` : "/";

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ("focus" in client) {
            client.focus();
            if (senderId) {
              client.postMessage({ type: "OPEN_CHAT", senderId });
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
