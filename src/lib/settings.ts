export type AppLanguage = "zh-TW" | "zh-CN" | "en" | "ja";
export type FontSizeOption = "sm" | "base" | "lg";

export interface AppSettings {
  language: AppLanguage;
  notificationsEnabled: boolean;
  inAppBannerEnabled: boolean;
  soundEnabled: boolean;
  sendSoundEnabled: boolean;
  readReceiptsEnabled: boolean;
  fontSize: FontSizeOption;
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: "zh-TW",
  notificationsEnabled: true,
  inAppBannerEnabled: true,
  soundEnabled: true,
  sendSoundEnabled: true,
  readReceiptsEnabled: true,
  fontSize: "base",
};

const SETTINGS_STORAGE_KEY = "mini_message_settings_v1";

export function getAppSettings(): AppSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveAppSettings(settings: AppSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // 忽略儲存空間限制
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  return new AudioCtx();
}

/** 收訊雙音階清脆提示音 */
export function playMessageChime(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = "sine";
    osc2.type = "sine";

    osc1.frequency.setValueAtTime(659.25, now); // E5
    osc2.frequency.setValueAtTime(880, now + 0.09); // A5

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.12, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.08, now + 0.11);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc1.stop(now + 0.12);
    osc2.start(now + 0.09);
    osc2.stop(now + 0.35);

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 500);
  } catch {
    // 忽略瀏覽器自動播放限制
  }
}

/** 發訊輕快氣泡音效 */
export function playSendChime(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "triangle";
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.exponentialRampToValueAtTime(740, now + 0.09);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.08, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.15);

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 300);
  } catch {
    // 忽略瀏覽器自動播放限制
  }
}
