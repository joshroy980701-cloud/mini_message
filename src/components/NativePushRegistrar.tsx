"use client";

import { useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { supabase } from "@/lib/supabase";

interface NativePushRegistrarProps {
  userId?: string | null;
}

export default function NativePushRegistrar({ userId }: NativePushRegistrarProps) {
  useEffect(() => {
    if (!userId || !Capacitor.isNativePlatform()) return;

    let cancelled = false;

    const setupNativePush = async () => {
      try {
        const platform = Capacitor.getPlatform();

        if (platform === "android") {
          await PushNotifications.createChannel({
            id: "messages_high",
            name: "即時訊息通知",
            description: "新訊息高優先級推播提醒",
            importance: 5,
            visibility: 1,
            sound: "default",
            vibration: true,
          });
        }

        let permStatus = await PushNotifications.checkPermissions();
        if (permStatus.receive === "prompt") {
          permStatus = await PushNotifications.requestPermissions();
        }
        if (permStatus.receive !== "granted" || cancelled) return;

        await PushNotifications.removeAllListeners();

        await PushNotifications.addListener("registration", async (token) => {
          if (cancelled || !token.value) return;
          await supabase.from("fcm_tokens").upsert(
            {
              user_id: userId,
              token: token.value,
              platform,
              updated_at: new Date().toISOString(),
            } as never,
            { onConflict: "token" }
          );
        });

        await PushNotifications.addListener(
          "pushNotificationActionPerformed",
          (action) => {
            const senderId = action.notification.data?.senderId;
            if (senderId && typeof window !== "undefined") {
              window.location.href = `/?chat=${encodeURIComponent(String(senderId))}`;
            }
          }
        );

        await PushNotifications.register();
      } catch (error) {
        console.error("[FCM] 初始化例外:", error);
      }
    };

    // 延後執行，讓首頁 UI 與訊息清單優先完成渲染與網路請求
    const bootTimer = setTimeout(() => {
      void setupNativePush();
    }, 1200);

    return () => {
      cancelled = true;
      clearTimeout(bootTimer);
    };
  }, [userId]);

  return null;
}
