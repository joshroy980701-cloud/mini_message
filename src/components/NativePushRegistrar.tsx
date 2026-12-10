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
        if (Capacitor.getPlatform() === "android") {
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
          const { error } = await supabase.from("fcm_tokens").upsert(
            {
              user_id: userId,
              token: token.value,
              platform: Capacitor.getPlatform(),
              updated_at: new Date().toISOString(),
            } as never,
            { onConflict: "token" }
          );
          if (error) {
            console.error("[FCM] 寫入 fcm_tokens 失敗:", error.message);
          }
        });

        await PushNotifications.addListener("registrationError", (err) => {
          console.error("[FCM] 原生推播註冊失敗:", err);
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
        console.error("[FCM] 初始化原生推播發生例外:", error);
      }
    };

    setupNativePush();

    return () => {
      cancelled = true;
    };
  }, [userId]);

  return null;
}
