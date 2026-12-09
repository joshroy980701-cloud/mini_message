export interface MobileNotificationStatus {
  supported: boolean;
  permission: NotificationPermission | "unsupported";
  isIOS: boolean;
  isStandalone: boolean;
}

export interface SystemNotificationPayload {
  title: string;
  body: string;
  tag?: string;
  senderId?: string;
  icon?: string;
}

/** 註冊通知專用 Service Worker */
export async function registerNotificationSW(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  try {
    const registration = await navigator.serviceWorker.register("/sw.js", {
      scope: "/",
    });
    return registration;
  } catch {
    return null;
  }
}

/** 檢測目前手機／瀏覽器的系統通知環境 */
export function getMobileNotificationStatus(): MobileNotificationStatus {
  if (typeof window === "undefined") {
    return {
      supported: false,
      permission: "unsupported",
      isIOS: false,
      isStandalone: false,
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
  };
}

/** 透過使用者點擊請求手機系統通知權限 */
export async function requestMobileNotificationPermission(): Promise<
  NotificationPermission | "unsupported"
> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }

  await registerNotificationSW();

  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

/** 發送手機系統通知（優先透過 ServiceWorkerRegistration.showNotification） */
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
    icon: payload.icon || undefined,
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
    // 若部分桌面瀏覽器不支援 SW showNotification，退回標準 Notification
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
