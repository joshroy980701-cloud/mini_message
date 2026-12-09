import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import webpush from "web-push";
import admin from "firebase-admin";

export const runtime = "nodejs";

function getFirebaseMessaging() {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!rawJson) return null;

  if (!admin.apps.length) {
    const serviceAccount = JSON.parse(rawJson);
    if (typeof serviceAccount.private_key === "string") {
      serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, "\n");
    }
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    });
  }
  return admin.messaging();
}

export async function POST(req: NextRequest) {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!supabaseUrl || !supabaseKey) {
      return NextResponse.json({ error: "缺少 Supabase 環境變數" }, { status: 500 });
    }

    const supabase = createClient(supabaseUrl, supabaseKey);
    const payload = await req.json();
    const receiverId = String(payload.receiverId || "").trim();

    if (!receiverId) {
      return NextResponse.json({ error: "缺少 receiverId" }, { status: 400 });
    }

    const title = String(payload.title || "Mini Message");
    const body = String(payload.body || "你有一則新訊息");
    const senderId = String(payload.senderId || "");
    const tag = String(payload.tag || `chat-${senderId || "general"}`);

    let fcmSent = 0;
    let webSent = 0;

    // 1. 發送原生 Android FCM 高優先級推播（穿透休眠喚醒）
    const messaging = getFirebaseMessaging();
    if (messaging) {
      const { data: tokenRows } = await supabase
        .from("fcm_tokens")
        .select("token")
        .eq("user_id", receiverId);

      const tokens = Array.from(
        new Set(
          ((tokenRows as { token?: string }[]) || [])
            .map((r) => r.token)
            .filter((t): t is string => Boolean(t))
        )
      );

      if (tokens.length > 0) {
        const batchRes = await messaging.sendEachForMulticast({
          tokens,
          notification: { title, body },
          data: { senderId, tag },
          android: {
            priority: "high",
            ttl: 86400 * 1000,
            notification: {
              channelId: "messages_high",
              sound: "default",
              visibility: "public",
              tag,
            },
          },
        });

        fcmSent = batchRes.successCount;

        // 清理已失效的裝置 Token
        const invalidTokens: string[] = [];
        batchRes.responses.forEach((resp, idx) => {
          if (!resp.success) {
            const code = resp.error?.code || "";
            if (
              code.includes("registration-token-not-registered") ||
              code.includes("invalid-argument")
            ) {
              invalidTokens.push(tokens[idx]);
            }
          }
        });
        if (invalidTokens.length > 0) {
          await supabase.from("fcm_tokens").delete().in("token", invalidTokens);
        }
      }
    }

    // 2. 保留網頁版 Web Push 推播
    const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;
    const subject = process.env.VAPID_SUBJECT || "mailto:admin@example.com";

    if (publicKey && privateKey) {
      webpush.setVapidDetails(subject, publicKey, privateKey);
      const { data: subRows } = await supabase
        .from("push_subscriptions")
        .select("*")
        .eq("user_id", receiverId);

      const notificationPayload = JSON.stringify({
        title,
        body,
        tag,
        senderId,
        icon: "/icon-192.png",
      });

      await Promise.all(
        (subRows || []).map(async (row: Record<string, unknown>) => {
          const sub = row.subscription
            ? typeof row.subscription === "string"
              ? JSON.parse(row.subscription)
              : row.subscription
            : row.endpoint && row.p256dh && row.auth
            ? {
                endpoint: row.endpoint,
                keys: { p256dh: row.p256dh, auth: row.auth },
              }
            : null;

          if (!sub?.endpoint) return;
          try {
            await webpush.sendNotification(sub, notificationPayload, {
              TTL: 86400,
              urgency: "high",
            });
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
                .eq("endpoint", sub.endpoint);
            }
          }
        })
      );
    }

    console.log(`[push/send] FCM 成功: ${fcmSent}, WebPush 成功: ${webSent}`);
    return NextResponse.json({ ok: true, fcmSent, webSent });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "推播發生未知錯誤";
    console.error("[push/send] 例外:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
