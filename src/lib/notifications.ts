import { supabase } from "@/lib/supabase";

export interface MobileNotificationStatus {
  supported: boolean;
  permission: NotificationPermission | "unsupported";
  isIOS: boolean;
  isStandalone: boolean;
  pushSubscribed: boolean;
}

export interface SystemNotificationPayload {
  title: string;
  body: string;
  tag?: string;
  senderId?: string;
  icon?: string;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function registerNotificationSW(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  try {
    return await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  } catch {
    return null;
  }
}

/** 向手機推播服務註冊背景 Web Push 並同步至 Supabase（關掉 App 也能收到通知） */
export async function syncBackgroundPushSubscription(
  userId: string
): Promise<boolean> {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    Notification.permission !== "granted"
  ) {
    return false;
  }

  try {
    let vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";
    if (!vapidPublicKey) {
      const res = await fetch("/api/push/vapid");
      const json = await res.json();
      if (json?.configured && json?.publicKey) {
        vapidPublicKey = json.publicKey;
      }
    }

    if (!vapidPublicKey) return false;

    await registerNotificationSW();
    const reg = await navigator.serviceWorker.ready;
    let subscription = await reg.pushManager.getSubscription();

    if (!subscription) {
      const appServerKey = urlBase64ToUint8Array(vapidPublicKey);
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey.buffer as ArrayBuffer,
      });
    }

    const jsonSub = subscription.toJSON();
    if (!jsonSub.endpoint || !jsonSub.keys?.p256dh || !jsonSub.keys?.auth) {
      return false;
    }

    await supabase.from("push_subscriptions").upsert(
      {
        user_id: userId,
        endpoint: jsonSub.endpoint,
        p256dh: jsonSub.keys.p256dh,
        auth: jsonSub.keys.auth,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "endpoint" }
    );

    return true;
  } catch {
    return false;
  }
}

export function getMobileNotificationStatus(): MobileNotificationStatus {
  if (typeof window === "undefined") {
    return {
      supported: false,
      permission: "unsupported",
      isIOS: false,
      isStandalone: false,
      pushSubscribed: false,
    };
  }

  const ua = window.navigator.userAgent || "";
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    Boolean(
      (window.navigator as Navigator & { standalone?: boolean }).standalone
    );

  const supported = "Notification" in window;
  const permission: NotificationPermission | "unsupported" = supported
    ? Notification.permission
    : "unsupported";

  return {
    supported,
    permission,
    isIOS,
    isStandalone,
    pushSubscribed: permission === "granted" && "PushManager" in window,
  };
}

export async function requestMobileNotificationPermission(
  userId?: string
): Promise<NotificationPermission | "unsupported"> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }

  await registerNotificationSW();

  try {
    const result = await Notification.requestPermission();
    if (result === "granted" && userId) {
      await syncBackgroundPushSubscription(userId);
    }
    return result;
  } catch {
    return Notification.permission;
  }
}

export async function sendMobileSystemNotification(
  payload: SystemNotificationPayload
): Promise<boolean> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return false;
  }

  if (Notification.permission !== "granted") {
    return false;
  }

  const options: NotificationOptions & {
    vibrate?: number[];
    renotify?: boolean;
  } = {
    body: payload.body,
    tag: payload.tag || "mini-message-default",
    renotify: true,
    vibrate: [200, 100, 200],
    icon: payload.icon || "/api/icon?size=192",
    data: {
      senderId: payload.senderId || "",
    },
  };

  try {
    if ("serviceWorker" in navigator) {
      let reg = await navigator.serviceWorker.getRegistration("/");
      if (!reg) {
        reg = (await registerNotificationSW()) || undefined;
      }
      const readyReg = reg || (await navigator.serviceWorker.ready);
      if (readyReg && typeof readyReg.showNotification === "function") {
        await readyReg.showNotification(payload.title, options);
        return true;
      }
    }
  } catch {
    // 退回標準 Notification
  }

  try {
    const fallbackNotif = new Notification(payload.title, options);
    fallbackNotif.onclick = () => {
      window.focus();
      fallbackNotif.close();
    };
    return true;
  } catch {
    return false;
  }
}
