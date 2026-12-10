"use client";

import { useEffect, useRef, useState } from "react";

interface ImageLightboxProps {
  src: string | null;
  onClose: () => void;
}

export default function ImageLightbox({ src, onClose }: ImageLightboxProps) {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);

  const draggingRef = useRef(false);
  const startPosRef = useRef({ x: 0, y: 0 });
  const lastTapRef = useRef(0);

  useEffect(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
    setStatusText(null);
  }, [src]);

  useEffect(() => {
    if (!src) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [src, onClose]);

  if (!src) return null;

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

  const handleTouchStart = (e: React.TouchEvent) => {
    if (scale <= 1 || e.touches.length !== 1) return;
    draggingRef.current = true;
    startPosRef.current = {
      x: e.touches[0].clientX - offset.x,
      y: e.touches[0].clientY - offset.y,
    };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!draggingRef.current || scale <= 1 || e.touches.length !== 1) return;
    setOffset({
      x: e.touches[0].clientX - startPosRef.current.x,
      y: e.touches[0].clientY - startPosRef.current.y,
    });
  };

  const handleTouchEnd = () => {
    draggingRef.current = false;
  };

  const handleSaveToAlbum = async () => {
    if (!src || saving) return;
    setSaving(true);
    setStatusText(null);

    try {
      const response = await fetch(src, { mode: "cors" });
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
      className="fixed inset-0 z-50 flex flex-col bg-black/95 select-none"
      onClick={onClose}
    >
      {/* 頂部操作列 */}
      <div
        className="flex items-center justify-between px-4 pt-10 pb-3 bg-gradient-to-b from-black/80 to-transparent z-10"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="px-3.5 py-2 rounded-full bg-white/15 text-white text-sm font-medium active:bg-white/25"
        >
          ✕ 關閉
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => updateZoom(scale - 0.5)}
            disabled={scale <= 1}
            className="w-9 h-9 rounded-full bg-white/15 text-white text-base font-bold disabled:opacity-40"
          >
            −
          </button>
          <button
            type="button"
            onClick={() => updateZoom(scale > 1 ? 1 : 2)}
            className="px-2.5 py-1.5 rounded-full bg-white/10 text-white/90 text-xs"
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            onClick={() => updateZoom(scale + 0.5)}
            disabled={scale >= 3.5}
            className="w-9 h-9 rounded-full bg-white/15 text-white text-base font-bold disabled:opacity-40"
          >
            +
          </button>
        </div>

        <button
          type="button"
          onClick={handleSaveToAlbum}
          disabled={saving}
          className="px-4 py-2 rounded-full bg-gradient-to-r from-pink-500 to-purple-600 text-white text-sm font-medium shadow-lg active:opacity-85 disabled:opacity-50"
        >
          {saving ? "處理中..." : "儲存相簿"}
        </button>
      </div>

      {/* 中央可縮放圖片區 */}
      <div
        className="flex-1 flex items-center justify-center overflow-hidden p-3"
        onClick={onClose}
      >
        <img
          src={src}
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
            transition: draggingRef.current ? "none" : "transform 0.2s ease-out",
          }}
          className="max-h-full max-w-full object-contain rounded-lg"
        />
      </div>

      {/* 底部操作提示 */}
      <div
        className="pb-8 pt-2 text-center text-xs text-white/60"
        onClick={(e) => e.stopPropagation()}
      >
        {statusText ? (
          <span className="px-3 py-1 rounded-full bg-white/15 text-white">
            {statusText}
          </span>
        ) : (
          "雙擊圖片可放大檢視・點右上角「儲存相簿」可存至手機"
        )}
      </div>
    </div>
  );
}
