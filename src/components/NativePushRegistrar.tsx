"use client";

import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { supabase } from "@/lib/supabase";

interface NativePushRegistrarProps {
  userId?: string | null;
}

export default function NativePushRegistrar({ userId }: NativePushRegistrarProps) {
  const [statusBanner, setStatusBanner] = useState<{
    text: string;
    tone: "info" | "success" | "error";
  } | null>(null);

  useEffect(() => {
    if (!userId) return;

    const platform = Capacitor.getPlatform();
    const isNative = Capacitor.isNativePlatform();

    if (!isNative) {
      setStatusBanner({
        text: `FCM 狀態：目前為網頁環境 (${platform})，未啟用原生推播`,
        tone: "info",
      });
      return;
    }

    let cancelled = false;
    let doneTimer: ReturnType<typeof setTimeout> | null = null;

    const setupNativePush = async () => {
      try {
        setStatusBanner({
          text: "FCM 進度 1/3：正在建立高優先級通知頻道...",
          tone: "info",
        });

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
        if (permStatus.receive !== "granted") {
          if (!cancelled) {
            setStatusBanner({
              text: `FCM 錯誤：手機系統未允許通知權限 (${permStatus.receive})，請長按 App 圖示 → 應用程式資訊 → 通知開啟`,
              tone: "error",
            });
          }
          return;
        }

        await PushNotifications.removeAllListeners();

        await PushNotifications.addListener("registration", async (token) => {
          if (cancelled || !token.value) return;
          setStatusBanner({
            text: "FCM 進度 3/3：已取得 Token，正在寫入 Supabase...",
            tone: "info",
          });

          const { error } = await supabase.from("fcm_tokens").upsert(
            {
              user_id: userId,
              token: token.value,
              platform,
              updated_at: new Date().toISOString(),
            } as never,
            { onConflict: "token" }
          );

          if (cancelled) return;

          if (error) {
            setStatusBanner({
              text: `FCM 寫入資料庫失敗：${error.message}`,
              tone: "error",
            });
          } else {
            setStatusBanner({
              text: "FCM Token 已成功寫入資料庫（點此關閉）",
              tone: "success",
            });
            doneTimer = setTimeout(() => {
              setStatusBanner(null);
            }, 10000);
          }
        });

        await PushNotifications.addListener("registrationError", (err) => {
          if (cancelled) return;
          const detail =
            typeof err === "object" && err !== null && "error" in err
              ? String((err as { error?: unknown }).error)
              : JSON.stringify(err);
          setStatusBanner({
            text: `Firebase 註冊失敗：${detail}`,
            tone: "error",
          });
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

        setStatusBanner({
          text: "FCM 進度 2/3：已向 Firebase 請求 Token，等待回傳...",
          tone: "info",
        });
        await PushNotifications.register();
      } catch (error) {
        if (!cancelled) {
          const msg = error instanceof Error ? error.message : String(error);
          setStatusBanner({
            text: `FCM 初始化例外：${msg}`,
            tone: "error",
          });
        }
      }
    };

    setupNativePush();

    return () => {
      cancelled = true;
      if (doneTimer) clearTimeout(doneTimer);
    };
  }, [userId]);

  if (!statusBanner) return null;

  const toneClass =
    statusBanner.tone === "error"
      ? "border-rose-500/60 bg-rose-950/95 text-rose-100"
      : statusBanner.tone === "success"
      ? "border-emerald-400/50 bg-emerald-950/95 text-emerald-100"
      : "border-pink-400/50 bg-[#14101c]/95 text-pink-100";

  return (
    <div
      onClick={() => setStatusBanner(null)}
      className={`fixed bottom-4 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 cursor-pointer rounded-2xl border px-3.5 py-2.5 text-xs font-medium shadow-xl backdrop-blur-md ${toneClass}`}
    >
      {statusBanner.text}
    </div>
  );
}
