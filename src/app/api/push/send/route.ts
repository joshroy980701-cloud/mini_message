import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import webpush from "web-push";

export const runtime = "nodejs";

interface PushRequestBody {
  receiverId?: string;
  senderId?: string;
  title?: string;
  body?: string;
  tag?: string;
  icon?: string;
}

interface SubscriptionRow {
  id?: string;
  user_id?: string;
  endpoint?: string;
  p256dh?: string;
  auth?: string;
  subscription?:
    | string
    | {
        endpoint: string;
        keys: {
          p256dh: string;
          auth: string;
        };
      };
}

export async function POST(req: NextRequest) {
  try {
    const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;
    const subject = process.env.VAPID_SUBJECT || "mailto:admin@example.com";

    if (!publicKey || !privateKey) {
      return NextResponse.json(
        { error: "缺少 VAPID 環境變數設定" },
        { status: 500 }
      );
    }

    webpush.setVapidDetails(subject, publicKey, privateKey);

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!supabaseUrl || !supabaseKey) {
      return NextResponse.json(
        { error: "缺少 Supabase 環境變數設定" },
        { status: 500 }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseKey);
    const payload = (await req.json()) as PushRequestBody;

    const receiverId = payload.receiverId?.trim();
    if (!receiverId) {
      return NextResponse.json(
        { error: "缺少 receiverId" },
        { status: 400 }
      );
    }

    const { data: rows, error: queryError } = await supabase
      .from("push_subscriptions")
      .select("*")
      .eq("user_id", receiverId);

    if (queryError) {
      console.error("[push/send] 查詢訂閱失敗:", queryError.message);
      return NextResponse.json(
        { error: queryError.message },
        { status: 500 }
      );
    }

    const list = (rows as SubscriptionRow[]) || [];
    if (list.length === 0) {
      return NextResponse.json({ ok: true, sent: 0 });
    }

    const notificationPayload = JSON.stringify({
      title: payload.title || "Mini Message",
      body: payload.body || "你有一則新訊息",
      tag: payload.tag || `chat-${payload.senderId || "general"}`,
      senderId: payload.senderId || "",
      icon: payload.icon || "/icon-192.png",
    });

    const pushOptions: webpush.RequestOptions = {
      TTL: 86400,
      urgency: "high",
    };

    let successCount = 0;

    await Promise.all(
      list.map(async (row) => {
        const sub = row.subscription
          ? typeof row.subscription === "string"
            ? JSON.parse(row.subscription)
            : row.subscription
          : row.endpoint && row.p256dh && row.auth
          ? {
              endpoint: row.endpoint,
              keys: {
                p256dh: row.p256dh,
                auth: row.auth,
              },
            }
          : null;

        if (!sub?.endpoint) return;

        try {
          await webpush.sendNotification(sub, notificationPayload, pushOptions);
          successCount += 1;
        } catch (err: unknown) {
          const statusCode =
            typeof err === "object" && err !== null && "statusCode" in err
              ? Number((err as { statusCode?: number }).statusCode)
              : 0;

          if (statusCode === 404 || statusCode === 410) {
            if (row.id) {
              await supabase
                .from("push_subscriptions")
                .delete()
                .eq("id", row.id);
            } else {
              await supabase
                .from("push_subscriptions")
                .delete()
                .eq("endpoint", sub.endpoint);
            }
          } else {
            console.error("[push/send] 單一裝置推播失敗:", err);
          }
        }
      })
    );

    console.log(`[push/send] 成功推播給 ${successCount} 個裝置`);
    return NextResponse.json({ ok: true, sent: successCount });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "推播伺服器發生未知錯誤";
    console.error("[push/send] 執行例外:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
