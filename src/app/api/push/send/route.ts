import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  StoredPushSubscription,
  sendWebPushNotification,
} from "@/lib/webPushServer";

function formatPreview(record: Record<string, unknown>): string {
  if (record.is_unsent) return "已收回一則訊息";
  const fileType = String(record.file_type || "");
  const content = String(record.content || "").trim();
  if (fileType === "sticker/builtin") return "[貼圖]";
  if (fileType === "sticker/image" || fileType === "image/gif") return "[GIF]";
  if (content) return content;
  if (fileType.startsWith("image/")) return "傳送了一張相片";
  return "傳送了一則新訊息";
}

export async function POST(request: NextRequest) {
  const vapidPublic = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const vapidPrivate = process.env.VAPID_PRIVATE_KEY;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!vapidPublic || !vapidPrivate || !supabaseUrl || !serviceKey) {
    return NextResponse.json(
      { error: "Missing VAPID or Supabase environment variables" },
      { status: 500 }
    );
  }

  const supabase = createClient(supabaseUrl, serviceKey);
  const body = await request.json();

  let receiverId = "";
  let senderId = "";
  let title = "Mini Message";
  let messageBody = "你有一則新訊息";
  let tag = "mini-message-push";

  // 支援 Supabase Database Webhook 格式（INSERT on messages / friendships）
  if (body?.type === "INSERT" && body?.record) {
    const rec = body.record as Record<string, unknown>;
    if (body.table === "messages") {
      receiverId = String(rec.receiver_id || "");
      senderId = String(rec.sender_id || "");
      messageBody = formatPreview(rec);
      tag = `chat-${senderId}`;
    } else if (body.table === "friendships" && rec.status === "pending") {
      receiverId = String(rec.addressee_id || "");
      senderId = String(rec.requester_id || "");
      messageBody = "向你傳送了好友邀請";
      tag = `req-${rec.id || senderId}`;
    }

    if (senderId) {
      const { data: senderProfile } = await supabase
        .from("profiles")
        .select("username")
        .eq("id", senderId)
        .maybeSingle();
      if (senderProfile?.username) {
        title =
          body.table === "friendships"
            ? `${senderProfile.username} · 好友邀請`
            : senderProfile.username;
      }
    }
  } else {
    // 支援直接 API 呼叫
    receiverId = String(body.receiverId || "");
    senderId = String(body.senderId || "");
    title = String(body.title || "Mini Message");
    messageBody = String(body.body || "你有一則新訊息");
    tag = String(body.tag || `chat-${senderId || "default"}`);
  }

  if (!receiverId) {
    return NextResponse.json({ skipped: true, reason: "No receiverId" });
  }

  const { data: subs, error } = await supabase
    .from("push_subscriptions")
    .select("endpoint, p256dh, auth")
    .eq("user_id", receiverId);

  if (error || !subs || subs.length === 0) {
    return NextResponse.json({
      sent: 0,
      reason: error?.message || "No subscriptions found",
    });
  }

  let sentCount = 0;
  for (const sub of subs as StoredPushSubscription[]) {
    try {
      const result = await sendWebPushNotification(
        sub,
        {
          title,
          body: messageBody,
          tag,
          senderId,
        },
        vapidPublic,
        vapidPrivate
      );

      if (result.ok) {
        sentCount += 1;
      } else if (result.status === 404 || result.status === 410) {
        // 清除已失效的裝置訂閱
        await supabase
          .from("push_subscriptions")
          .delete()
          .eq("endpoint", sub.endpoint);
      }
    } catch {
      // 忽略單一裝置推播失敗
    }
  }

  return NextResponse.json({ sent: sentCount });
}
