import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
// @ts-ignore
import webpush from "web-push";

export async function POST(req: Request) {
  try {
    const { receiverId, senderId, title, body, tag } = await req.json();

    if (!receiverId) {
      return NextResponse.json({ error: "Missing receiverId" }, { status: 400 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY;

    if (!supabaseUrl || !serviceRoleKey || !vapidPublicKey || !vapidPrivateKey) {
      console.error("[push/send] 缺少環境變數設定");
      return NextResponse.json(
        { error: "Missing push environment variables" },
        { status: 500 }
      );
    }

    webpush.setVapidDetails(
      "mailto:admin@minimessage.app",
      vapidPublicKey,
      vapidPrivateKey
    );

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    const { data: rows, error } = await supabaseAdmin
      .from("push_subscriptions")
      .select("*")
      .eq("user_id", receiverId);

    if (error) {
      console.error("[push/send] 讀取訂閱資料失敗:", error.message);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (!rows || rows.length === 0) {
      console.log("[push/send] 該用戶尚未綁定任何裝置推播訂閱:", receiverId);
      return NextResponse.json({ sent: 0, reason: "No subscriptions" });
    }

    const payload = JSON.stringify({
      title: title || "Mini Message",
      body: body || "你有一則新訊息",
      tag: tag || `chat-${senderId || "msg"}`,
      senderId: senderId || "",
    });

    let sentCount = 0;

    for (const row of rows) {
      const sub = row.subscription
        ? typeof row.subscription === "string"
          ? JSON.parse(row.subscription)
          : row.subscription
        : {
            endpoint: row.endpoint,
            keys: {
              p256dh: row.p256dh,
              auth: row.auth,
            },
          };

      if (!sub?.endpoint) continue;

      try {
        await webpush.sendNotification(sub, payload);
        sentCount += 1;
      } catch (err: unknown) {
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await supabaseAdmin
            .from("push_subscriptions")
            .delete()
            .eq("id", row.id);
        } else {
          console.error("[push/send] 發送單一裝置失敗:", err);
        }
      }
    }

    console.log(`[push/send] 成功推播給 ${sentCount} 個裝置`);
    return NextResponse.json({ sent: sentCount });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("[push/send] 發生未預期錯誤:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
