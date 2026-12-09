await webpush.sendNotification(
  subscription,
  JSON.stringify({
    title,
    body,
    tag,
    senderId,
  }),
  {
    TTL: 86400,
    urgency: "high",
  }
);
