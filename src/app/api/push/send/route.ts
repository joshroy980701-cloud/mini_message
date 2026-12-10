import { NextResponse } from "next/server";
import {
  getApps,
  initializeApp,
  cert,
  type ServiceAccount,
} from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import { createClient } from "@supabase/supabase-js";
import webpush from "web-push";

function getFirebaseMessaging() {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!rawJson) return null;

  try {
    if (getApps().length === 0) {
      const serviceAccount = JSON.parse(rawJson) as Record<string, unknown>;
      if (typeof serviceAccount.private_key === "string") {
        serviceAccount.private_key = serviceAccount.private_key.replace(
          /\\n/g,
          "\n"
        );
      }
      initializeApp({
        credential: cert(serviceAccount as unknown as ServiceAccount),
      });
    }
    return getMessaging();
  } catch (err) {
    console.error("[push/send] Firebase Admin 初始化失敗:", err);
    return null;
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const targetUserId = body.receiverId || body.recipientId || body.userId;
    const senderId = body.senderId || "";
    const title = body.title || body.senderName || "新訊息";
    const messageBody =
      body.body || body.message || body.content || "你有一則新訊息";

    if (!targetUserId) {
      return NextResponse.json(
        { error: "Missing receiverId" },
        { status: 400 }
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!supabaseUrl || !supabaseKey) {
      return NextResponse.json(
        { error: "Supabase env missing" },
        { status: 500 }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseKey);
    let fcmSent = 0;
    let webSent = 0;

    // 1. 發送 Android / iOS 原生 FCM 高優先級推播（每則帶入獨立 tag 與震動時序）
    const messaging = getFirebaseMessaging();
    const { data: fcmRows } = await supabase
      .from("fcm_tokens")
      .select("token")
      .eq("user_id", targetUserId);

    const tokens = (fcmRows || [])
      .map((row: { token?: string }) => row.token)
      .filter((t): t is string => Boolean(t));

    if (messaging && tokens.length > 0) {
      const uniqueTag = `msg_${Date.now()}_${Math.random()
        .toString(36)
        .slice(2, 7)}`;

      const fcmRes = await messaging.sendEachForMulticast({
        tokens,
        notification: {
          title: String(title),
          body: String(messageBody),
        },
        data: {
          senderId: String(senderId),
          tag: uniqueTag,
          url: senderId
            ? `/?chat=${encodeURIComponent(String(senderId))}`
            : "/",
        },
        android: {
          priority: "high",
          notification: {
            channelId: "messages_high",
            tag: uniqueTag,
            sound: "default",
            defaultVibrateTimings: false,
            vibrateTimingsMillis: [0, 220, 100, 220],
          },
        },
      });

      fcmSent = fcmRes.successCount;

      const invalidTokens: string[] = [];
      fcmRes.responses.forEach((resp, idx) => {
        if (!resp.success) {
          const code = resp.error?.code || "";
          if (
            code === "messaging/registration-token-not-registered" ||
            code === "messaging/invalid-registration-token"
          ) {
            invalidTokens.push(tokens[idx]);
          }
        }
      });

      if (invalidTokens.length > 0) {
        await supabase
          .from("fcm_tokens")
          .delete()
          .in("token", invalidTokens);
      }
    }

    // 2. 同步發送網頁版 Web Push 推播（保留雙軌支援）
    const vapidPublic = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    const vapidPrivate = process.env.VAPID_PRIVATE_KEY;

    if (vapidPublic && vapidPrivate) {
      webpush.setVapidDetails(
        "mailto:support@minimessage.app",
        vapidPublic,
        vapidPrivate
      );

      const { data: webSubs } = await supabase
        .from("push_subscriptions")
        .select("id, subscription")
        .eq("user_id", targetUserId);

      if (webSubs && webSubs.length > 0) {
        const payload = JSON.stringify({
          title: String(title),
          body: String(messageBody),
          senderId: String(senderId),
          url: senderId
            ? `/?chat=${encodeURIComponent(String(senderId))}`
            : "/",
        });

        await Promise.all(
          webSubs.map(async (row: { id: string; subscription: unknown }) => {
            try {
              await webpush.sendNotification(
                row.subscription as webpush.PushSubscription,
                payload
              );
              webSent += 1;
            } catch (err: unknown) {
              const statusCode =
                typeof err === "object" && err !== null && "statusCode" in err
                  ? Number((err as { statusCode?: number }).statusCode)
                  : 0;
              if (statusCode === 404 || statusCode === 410) {
                await supabase
                  .from("push_subscriptions")
                  .delete()
                  .eq("id", row.id);
              }
            }
          })
        );
      }
    }

    console.log(`[push/send] FCM 成功: ${fcmSent}, WebPush 成功: ${webSent}`);
    return NextResponse.json({ ok: true, fcmSent, webSent });
  } catch (error) {
    console.error("[push/send] 例外錯誤:", error);
    return NextResponse.json(
      { error: "Internal push send error" },
      { status: 500 }
    );
  }
}
