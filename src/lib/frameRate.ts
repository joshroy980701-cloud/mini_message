export interface RefreshRateProfile {
  hz: number;
  frameBudgetMs: number;
  motionScale: number;
}

let currentProfile: RefreshRateProfile = {
  hz: 60,
  frameBudgetMs: 16.67,
  motionScale: 1,
};

let initialized = false;
let calibrating = false;
let boostRafId: number | null = null;
let boostEndTime = 0;

function snapToDisplayHz(medianDeltaMs: number): number {
  if (!Number.isFinite(medianDeltaMs) || medianDeltaMs <= 0) return 60;
  const rawHz = 1000 / medianDeltaMs;
  if (rawHz >= 134) return 144;
  if (rawHz >= 108) return 120;
  if (rawHz >= 82) return 90;
  if (rawHz >= 68) return 75;
  return 60;
}

function applyProfileToDocument(profile: RefreshRateProfile) {
  currentProfile = profile;
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.refreshHz = String(profile.hz);
  root.style.setProperty("--device-hz", String(profile.hz));
  root.style.setProperty(
    "--frame-budget-ms",
    `${profile.frameBudgetMs.toFixed(2)}ms`
  );
  root.style.setProperty("--motion-scale", String(profile.motionScale));
}

export function calibrateRefreshRate(): Promise<RefreshRateProfile> {
  if (typeof window === "undefined" || typeof requestAnimationFrame === "undefined") {
    return Promise.resolve(currentProfile);
  }
  if (calibrating) return Promise.resolve(currentProfile);

  calibrating = true;
  return new Promise((resolve) => {
    const deltas: number[] = [];
    let lastTime = 0;
    let frameCount = 0;
    const totalSamples = 20;

    const tick = (now: number) => {
      if (lastTime > 0) {
        const dt = now - lastTime;
        // 忽略前 2 幀暖機與切頁造成的異常長間隔
        if (frameCount >= 2 && dt > 3 && dt < 40) {
          deltas.push(dt);
        }
      }
      lastTime = now;
      frameCount += 1;

      if (frameCount < totalSamples) {
        requestAnimationFrame(tick);
        return;
      }

      calibrating = false;
      if (deltas.length >= 6) {
        deltas.sort((a, b) => a - b);
        const median = deltas[Math.floor(deltas.length / 2)];
        const hz = snapToDisplayHz(median);
        const frameBudgetMs = 1000 / hz;
        const motionScale = hz >= 120 ? 0.86 : hz >= 90 ? 0.93 : 1;
        applyProfileToDocument({ hz, frameBudgetMs, motionScale });
      }
      resolve(currentProfile);
    };

    requestAnimationFrame(tick);
  });
}

/**
 * 在轉場、手勢滑動或開啟視窗期間維持活躍 VSync 節拍，
 * 讓 iOS ProMotion 與 Android 高刷螢幕自動拉滿至最高支援更新率（最高 120Hz+）
 */
export function boostProMotionFrame(durationMs = 420) {
  if (typeof window === "undefined" || typeof requestAnimationFrame === "undefined") {
    return;
  }
  const targetEnd = performance.now() + durationMs;
  if (targetEnd > boostEndTime) {
    boostEndTime = targetEnd;
  }
  if (boostRafId !== null) return;

  const pump = (now: number) => {
    if (now < boostEndTime) {
      boostRafId = requestAnimationFrame(pump);
    } else {
      boostRafId = null;
      boostEndTime = 0;
    }
  };

  boostRafId = requestAnimationFrame(pump);
}

export function getDetectedRefreshRate(): RefreshRateProfile {
  return currentProfile;
}

export function initAdaptiveRefreshRate() {
  if (typeof window === "undefined" || initialized) return;
  initialized = true;

  calibrateRefreshRate();

  const handleVisibility = () => {
    if (document.visibilityState === "visible") {
      boostProMotionFrame(350);
      calibrateRefreshRate();
    }
  };

  const handleFirstTouch = () => {
    boostProMotionFrame(450);
    calibrateRefreshRate();
  };

  document.addEventListener("visibilitychange", handleVisibility, {
    passive: true,
  });
  window.addEventListener("touchstart", handleFirstTouch, {
    passive: true,
    once: true,
  });
}
