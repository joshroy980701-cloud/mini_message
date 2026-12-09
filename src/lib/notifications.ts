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

function getSafeNotificationApi(): typeof Notification | null {
  if (typeof window === "undefined") return null;
  try {
    if ("Notification" in window && typeof window.Notification !== "undefined") {
      return window.Notification;
    }
  } catch {
    return null;
  }
  return null;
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

export async function syncBackgroundPushSubscription(
  userId: string
): Promise<boolean> {
  const NotifApi = getSafeNotificationApi();
  if (
    typeof window === "undefined" ||
    !NotifApi ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    NotifApi.permission !== "granted"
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

    await supabase.from("push_subscriptions" as never).upsert(
      {
        user_id: userId,
        endpoint: jsonSub.endpoint,
        p256dh: jsonSub.keys.p256dh,
        auth: jsonSub.keys.auth,
        updated_at: new Date().toISOString(),
      } as never,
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

  let isStandalone = false;
  try {
    isStandalone =
      Boolean(window.matchMedia?.("(display-mode: standalone)")?.matches) ||
      Boolean(
        (window.navigator as Navigator & { standalone?: boolean }).standalone
      );
  } catch {
    isStandalone = false;
  }

  const NotifApi = getSafeNotificationApi();
  let permission: NotificationPermission | "unsupported" = "unsupported";
  if (NotifApi) {
    try {
      permission = NotifApi.permission;
    } catch {
      permission = "unsupported";
    }
  }

  return {
    supported: Boolean(NotifApi),
    permission,
    isIOS,
    isStandalone,
    pushSubscribed: permission === "granted" && "PushManager" in window,
  };
}

export async function requestMobileNotificationPermission(
  userId?: string
): Promise<NotificationPermission | "unsupported"> {
  const NotifApi = getSafeNotificationApi();
  if (!NotifApi) {
    return "unsupported";
  }

  await registerNotificationSW();

  try {
    const result = await NotifApi.requestPermission();
    if (result === "granted" && userId) {
      await syncBackgroundPushSubscription(userId);
    }
    return result;
  } catch {
    return NotifApi.permission;
  }
}

export async function sendMobileSystemNotification(
  payload: SystemNotificationPayload
): Promise<boolean> {
  const NotifApi = getSafeNotificationApi();
  if (!NotifApi) {
    return false;
  }

  try {
    if (NotifApi.permission !== "granted") {
      return false;
    }
  } catch {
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
    const fallbackNotif = new NotifApi(payload.title, options);
    fallbackNotif.onclick = () => {
      window.focus();
      fallbackNotif.close();
    };
    return true;
  } catch {
    return false;
  }
}
