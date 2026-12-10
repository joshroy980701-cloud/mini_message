"use client";

import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { supabase } from "@/lib/supabase";

interface NativePushRegistrarProps {
  userId?: string | null;
}

export default function NativePushRegistrar({ userId }: NativePushRegistrarProps) {
  const [diagBanner, setDiagBanner] = useState<{
    text: string;
    isError: boolean;
  } | null>(null);

  useEffect(() => {
    if (!userId) return;

    const isNative = Capacitor.isNativePlatform();
    if (!isNative) return;

    let cancelled = false;
    let hideTimer: ReturnType<typeof setTimeout> | null = null;

    const showStatus = (text: string, isError = false) => {
      if (cancelled) return;
      setDiagBanner({ text, isError });
      if (hideTimer) clearTimeout(hideTimer);
      if (!isError) {
        hideTimer = setTimeout(() => {
          setDiagBanner(null);
        }, 6000);
      }
    };

    const setupNativePush = async () => {
      try {
        showStatus("FCM 診斷：正在檢查原生推播權限...");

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
        if (permStatus.receive !== "granted") {
          showStatus(
            `FCM 權限未開啟 (${permStatus.receive})，請至手機設定允許通知`,
            true
          );
          return;
        }

        await PushNotifications.removeAllListeners();

        await PushNotifications.addListener("registration", async (token) => {
          if (cancelled || !token.value) return;
          showStatus("FCM 診斷：已取得裝置 Token，正在寫入資料庫...");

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
            showStatus(`FCM 寫入資料庫失敗：${error.message}`, true);
          } else {
            showStatus("FCM 原生推播已就緒（Token 已寫入）", false);
          }
        });

        await PushNotifications.addListener("registrationError", (err) => {
          const detail =
            typeof err === "object" && err !== null && "error" in err
              ? String((err as { error?: unknown }).error)
              : JSON.stringify(err);
          showStatus(`Firebase 註冊失敗：${detail}`, true);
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

        showStatus("FCM 診斷：正在向 Firebase 請求 Token...");
        await PushNotifications.register();
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        showStatus(`FCM 初始化例外：${msg}`, true);
      }
    };

    setupNativePush();

    return () => {
      cancelled = true;
      if (hideTimer) clearTimeout(hideTimer);
    };
  }, [userId]);

  if (!diagBanner) return null;

  return (
    <div
      onClick={() => setDiagBanner(null)}
      className={`fixed bottom-4 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 cursor-pointer rounded-2xl border px-3.5 py-2.5 text-xs font-medium shadow-lg backdrop-blur-md ${
        diagBanner.isError
          ? "border-rose-500/50 bg-rose-950/90 text-rose-100"
          : "border-pink-400/40 bg-[#14101c]/90 text-pink-100"
      }`}
    >
      {diagBanner.text}
    </div>
  );
}
