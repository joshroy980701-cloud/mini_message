"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Minus, Plus, X } from "lucide-react";

interface ImageLightboxProps {
  images: string[];
  initialIndex?: number;
  onClose: () => void;
}

export default function ImageLightbox({
  images,
  initialIndex = 0,
  onClose,
}: ImageLightboxProps) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);

  const draggingRef = useRef(false);
  const startPosRef = useRef({ x: 0, y: 0 });
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartScaleRef = useRef(1);
  const lastTapRef = useRef(0);
  const pushedHistoryRef = useRef(false);

  const isOpen = images.length > 0;
  const safeIndex = Math.min(Math.max(0, currentIndex), Math.max(0, images.length - 1));
  const currentSrc = isOpen ? images[safeIndex] : null;

  useEffect(() => {
    setCurrentIndex(initialIndex);
  }, [initialIndex, images]);

  useEffect(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
    setStatusText(null);
  }, [currentSrc]);

  // 攔截手機系統返回鍵（popstate），避免看大圖時按返回直接退出聊天室
  useEffect(() => {
    if (!isOpen || typeof window === "undefined") return;

    try {
      window.history.pushState({ miniMsgLightbox: true }, "", window.location.href);
      pushedHistoryRef.current = true;
    } catch {
      pushedHistoryRef.current = false;
    }

    const handlePopState = (e: PopStateEvent) => {
      e.stopImmediatePropagation();
      pushedHistoryRef.current = false;
      onClose();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (pushedHistoryRef.current) {
          window.history.back();
        } else {
          onClose();
        }
      } else if (e.key === "ArrowLeft" && images.length > 1) {
        setCurrentIndex((prev) => (prev - 1 + images.length) % images.length);
      } else if (e.key === "ArrowRight" && images.length > 1) {
        setCurrentIndex((prev) => (prev + 1) % images.length);
      }
    };

    window.addEventListener("popstate", handlePopState, true);
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("popstate", handlePopState, true);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, images.length, onClose]);

  const handleRequestClose = useCallback(() => {
    if (typeof window !== "undefined" && pushedHistoryRef.current) {
      window.history.back();
    } else {
      onClose();
    }
  }, [onClose]);

  if (!isOpen || !currentSrc) return null;

  const updateZoom = (nextScale: number) => {
    const clamped = Math.min(3.5, Math.max(1, Number(nextScale.toFixed(2))));
    setScale(clamped);
    if (clamped === 1) {
      setOffset({ x: 0, y: 0 });
    }
  };

  const handleImageTap = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 280) {
      updateZoom(scale > 1 ? 1 : 2.2);
    }
    lastTapRef.current = now;
  };

  const getTouchDistance = (t1: React.Touch, t2: React.Touch) =>
    Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      draggingRef.current = false;
      pinchStartDistRef.current = getTouchDistance(e.touches[0], e.touches[1]);
      pinchStartScaleRef.current = scale;
      return;
    }
    if (scale <= 1 || e.touches.length !== 1) return;
    draggingRef.current = true;
    startPosRef.current = {
      x: e.touches[0].clientX - offset.x,
      y: e.touches[0].clientY - offset.y,
    };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchStartDistRef.current) {
      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      const ratio = dist / pinchStartDistRef.current;
      updateZoom(pinchStartScaleRef.current * ratio);
      return;
    }
    if (!draggingRef.current || scale <= 1 || e.touches.length !== 1) return;
    setOffset({
      x: e.touches[0].clientX - startPosRef.current.x,
      y: e.touches[0].clientY - startPosRef.current.y,
    });
  };

  const handleTouchEnd = () => {
    draggingRef.current = false;
    pinchStartDistRef.current = null;
  };

  const handleSaveToAlbum = async () => {
    if (!currentSrc || saving) return;
    setSaving(true);
    setStatusText(null);

    try {
      const response = await fetch(currentSrc, { mode: "cors" });
      if (!response.ok) throw new Error("無法取得圖片檔案");

      const blob = await response.blob();
      const mime = blob.type || "image/jpeg";
      const ext = mime.includes("png")
        ? "png"
        : mime.includes("webp")
        ? "webp"
        : mime.includes("gif")
        ? "gif"
        : "jpg";
      const fileName = `MiniMessage_${Date.now()}.${ext}`;
      const file = new File([blob], fileName, { type: mime });

      if (
        typeof navigator !== "undefined" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          files: [file],
          title: "儲存圖片到相簿",
        });
        setStatusText("已開啟系統儲存選單");
      } else {
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = blobUrl;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
        setStatusText("圖片已開始下載");
      }
    } catch (err: unknown) {
      const isAbort =
        typeof err === "object" &&
        err !== null &&
        "name" in err &&
        (err as { name?: string }).name === "AbortError";
      if (!isAbort) {
        console.error("[ImageLightbox] 下載失敗:", err);
        setStatusText("儲存失敗，請確認網路後重試");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/95 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] select-none"
      onClick={handleRequestClose}
    >
      {/* 頂部操作列 */}
      <div
        className="z-10 flex items-center justify-between bg-gradient-to-b from-black/80 to-transparent px-4 py-3"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={handleRequestClose}
          className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3.5 py-2 text-xs font-semibold text-white active:bg-white/25"
        >
          <X className="h-4 w-4" />
          <span>關閉</span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => updateZoom(scale - 0.5)}
            disabled={scale <= 1}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white disabled:opacity-40"
          >
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => updateZoom(scale > 1 ? 1 : 2)}
            className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-white/90"
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            onClick={() => updateZoom(scale + 0.5)}
            disabled={scale >= 3.5}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white disabled:opacity-40"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={handleSaveToAlbum}
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#db2777] to-[#9333ea] px-4 py-2 text-xs font-bold text-white shadow-lg active:opacity-85 disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" />
          <span>{saving ? "處理中..." : "儲存相簿"}</span>
        </button>
      </div>

      {/* 中央可縮放圖片區 */}
      <div
        className="relative flex flex-1 items-center justify-center overflow-hidden p-3"
        onClick={handleRequestClose}
      >
        {images.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setCurrentIndex((prev) => (prev - 1 + images.length) % images.length);
            }}
            className="absolute left-3 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white active:bg-white/25"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        <img
          src={currentSrc}
          alt="放大預覽"
          onClick={(e) => {
            e.stopPropagation();
            handleImageTap();
          }}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          style={{
            transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
            transition:
              draggingRef.current || pinchStartDistRef.current
                ? "none"
                : "transform 0.2s ease-out",
          }}
          className="max-h-full max-w-full rounded-lg object-contain"
        />

        {images.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setCurrentIndex((prev) => (prev + 1) % images.length);
            }}
            className="absolute right-3 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white active:bg-white/25"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* 底部操作提示 */}
      <div
        className="pb-4 pt-2 text-center text-xs text-white/65"
        onClick={(e) => e.stopPropagation()}
      >
        {statusText ? (
          <span className="rounded-full bg-white/15 px-3 py-1 text-white">
            {statusText}
          </span>
        ) : images.length > 1 ? (
          `${safeIndex + 1} / ${images.length} ・雙指或雙擊放大・點右上角「儲存相簿」`
        ) : (
          "雙指或雙擊圖片可放大・點右上角「儲存相簿」可存至手機"
        )}
      </div>
    </div>
  );
}
