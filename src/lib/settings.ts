export type AppLanguage = "zh-TW" | "zh-CN" | "en" | "ja";
export type FontSizeOption = "sm" | "base" | "lg";

export interface AppSettings {
  language: AppLanguage;
  notificationsEnabled: boolean;
  soundEnabled: boolean;
  readReceiptsEnabled: boolean;
  fontSize: FontSizeOption;
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: "zh-TW",
  notificationsEnabled: true,
  soundEnabled: true,
  readReceiptsEnabled: true,
  fontSize: "base",
};

const SETTINGS_KEY = "mini_message_app_settings_v1";

export function getAppSettings(): AppSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      language: parsed.language || DEFAULT_SETTINGS.language,
      notificationsEnabled:
        typeof parsed.notificationsEnabled === "boolean"
          ? parsed.notificationsEnabled
          : DEFAULT_SETTINGS.notificationsEnabled,
      soundEnabled:
        typeof parsed.soundEnabled === "boolean"
          ? parsed.soundEnabled
          : DEFAULT_SETTINGS.soundEnabled,
      readReceiptsEnabled:
        typeof parsed.readReceiptsEnabled === "boolean"
          ? parsed.readReceiptsEnabled
          : DEFAULT_SETTINGS.readReceiptsEnabled,
      fontSize: parsed.fontSize || DEFAULT_SETTINGS.fontSize,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveAppSettings(next: AppSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // 忽略儲存空間限制
  }
}

export function playMessageChime(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);

    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.18);
  } catch {
    // 忽略瀏覽器自動播放限制
  }
}
