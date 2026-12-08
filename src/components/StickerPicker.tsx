"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Plus, Sparkles, Trash2, X } from "lucide-react";
import { supabase } from "@/lib/supabase";

export interface BuiltinSticker {
  id: string;
  label: string;
  emoji: string;
  bgGradient: string;
  borderColor: string;
  animationClass: string;
}

export interface CustomStickerItem {
  id: string;
  url: string;
  name: string;
}

export const BUILTIN_STICKERS: BuiltinSticker[] = [
  {
    id: "love",
    label: "愛你喔",
    emoji: "🥰",
    bgGradient: "from-pink-500/25 via-rose-500/20 to-fuchsia-500/25",
    borderColor: "border-pink-500/40",
    animationClass: "animate-pulse",
  },
  {
    id: "thumbs_up",
    label: "讚啦！",
    emoji: "👍",
    bgGradient: "from-amber-500/25 via-yellow-500/20 to-orange-500/25",
    borderColor: "border-amber-500/40",
    animationClass: "animate-bounce",
  },
  {
    id: "laugh",
    label: "哈哈大笑",
    emoji: "😂",
    bgGradient: "from-yellow-500/25 via-amber-500/20 to-lime-500/25",
    borderColor: "border-yellow-500/40",
    animationClass: "animate-bounce",
  },
  {
    id: "heart_eyes",
    label: "超喜歡",
    emoji: "😍",
    bgGradient: "from-rose-500/25 via-pink-500/20 to-red-500/25",
    borderColor: "border-rose-500/40",
    animationClass: "animate-pulse",
  },
  {
    id: "cheer",
    label: "加油！",
    emoji: "🔥",
    bgGradient: "from-orange-500/25 via-red-500/20 to-amber-500/25",
    borderColor: "border-orange-500/40",
    animationClass: "animate-pulse",
  },
  {
    id: "good_night",
    label: "晚安💤",
    emoji: "😴",
    bgGradient: "from-indigo-500/25 via-blue-500/20 to-violet-500/25",
    borderColor: "border-indigo-500/40",
    animationClass: "",
  },
  {
    id: "cry",
    label: "哭哭",
    emoji: "😭",
    bgGradient: "from-sky-500/25 via-blue-500/20 to-cyan-500/25",
    borderColor: "border-sky-500/40",
    animationClass: "animate-bounce",
  },
  {
    id: "shock",
    label: "驚呆了",
    emoji: "😱",
    bgGradient: "from-purple-500/25 via-violet-500/20 to-indigo-500/25",
    borderColor: "border-purple-500/40",
    animationClass: "animate-pulse",
  },
  {
    id: "thanks",
    label: "謝謝🙏",
    emoji: "🙏",
    bgGradient: "from-emerald-500/25 via-teal-500/20 to-green-500/25",
    borderColor: "border-emerald-500/40",
    animationClass: "",
  },
  {
    id: "ok",
    label: "OK 收到",
    emoji: "👌",
    bgGradient: "from-teal-500/25 via-cyan-500/20 to-emerald-500/25",
    borderColor: "border-teal-500/40",
    animationClass: "",
  },
  {
    id: "hug",
    label: "抱抱",
    emoji: "🤗",
    bgGradient: "from-amber-400/25 via-orange-400/20 to-pink-500/25",
    borderColor: "border-amber-400/40",
    animationClass: "animate-pulse",
  },
  {
    id: "angry",
    label: "森氣氣",
    emoji: "😤",
    bgGradient: "from-red-600/25 via-orange-600/20 to-rose-600/25",
    borderColor: "border-red-500/40",
    animationClass: "animate-bounce",
  },
  {
    id: "party",
    label: "太神啦",
    emoji: "🥳",
    bgGradient: "from-fuchsia-500/25 via-purple-500/20 to-pink-500/25",
    borderColor: "border-fuchsia-500/40",
    animationClass: "animate-bounce",
  },
  {
    id: "please",
    label: "拜託拜託",
    emoji: "🥺",
    bgGradient: "from-violet-500/25 via-indigo-500/20 to-blue-500/25",
    borderColor: "border-violet-500/40",
    animationClass: "animate-pulse",
  },
  {
    id: "cool",
    label: "帥氣",
    emoji: "😎",
    bgGradient: "from-cyan-500/25 via-blue-600/20 to-indigo-600/25",
    borderColor: "border-cyan-500/40",
    animationClass: "",
  },
  {
    id: "cheers",
    label: "乾杯🍻",
    emoji: "🍻",
    bgGradient: "from-yellow-500/25 via-amber-500/20 to-orange-500/25",
    borderColor: "border-yellow-500/40",
    animationClass: "animate-bounce",
  },
];

export function renderBuiltinStickerCard(sticker: BuiltinSticker) {
  return (
    <div
      className={`inline-flex flex-col items-center justify-center rounded-3xl border ${sticker.borderColor} bg-gradient-to-br ${sticker.bgGradient} px-5 py-3.5 shadow-lg backdrop-blur-md`}
    >
      <span
        className={`text-5xl leading-none drop-shadow ${sticker.animationClass}`}
      >
        {sticker.emoji}
      </span>
      <span className="mt-2 rounded-full bg-black/45 px-2.5 py-0.5 text-xs font-bold tracking-wide text-white">
        {sticker.label}
      </span>
    </div>
  );
}

interface StickerPickerProps {
  userId: string;
  disabled?: boolean;
  onSelectBuiltin: (sticker: BuiltinSticker) => void;
  onSelectCustom: (sticker: CustomStickerItem) => void;
  onClose: () => void;
}

export default function StickerPicker({
  userId,
  disabled,
  onSelectBuiltin,
  onSelectCustom,
  onClose,
}: StickerPickerProps) {
  const [activeTab, setActiveTab] = useState<"builtin" | "custom">("builtin");
  const [customStickers, setCustomStickers] = useState<CustomStickerItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const uploadRef = useRef<HTMLInputElement | null>(null);

  const storageKey = `mini_message_custom_stickers_${userId}`;

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setCustomStickers(parsed as CustomStickerItem[]);
        }
      }
    } catch {
      // 忽略讀取錯誤
    }
  }, [storageKey]);

  const saveCustomStickers = (next: CustomStickerItem[]) => {
    setCustomStickers(next);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // 忽略儲存空間限制
    }
  };

  const handleUploadCustomSticker = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setErrorMsg("");

    if (!file.type.startsWith("image/")) {
      setErrorMsg("請選擇 GIF、WebP、PNG 或 JPG 圖片");
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setErrorMsg("貼圖或 GIF 大小請勿超過 15MB");
      return;
    }

    setUploading(true);
    try {
      const ext = file.name.includes(".")
        ? file.name.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "") || "gif"
        : "gif";
      const path = `${userId}/stickers/${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 7)}.${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from("chat-attachments")
        .upload(path, file, {
          contentType: file.type,
          upsert: false,
        });

      if (uploadErr) {
        throw new Error(uploadErr.message);
      }

      const { data: publicData } = supabase.storage
        .from("chat-attachments")
        .getPublicUrl(path);

      const newItem: CustomStickerItem = {
        id: `${Date.now()}`,
        url: publicData.publicUrl,
        name: file.name,
      };

      saveCustomStickers([newItem, ...customStickers]);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "上傳貼圖失敗");
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteCustom = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    saveCustomStickers(customStickers.filter((item) => item.id !== id));
  };

  return (
    <div className="border-t border-zinc-800/90 bg-[#121216] px-3 pb-3 pt-2.5">
      {/* 頂部分頁與關閉鈕 */}
      <div className="mb-2.5 flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab("builtin")}
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition ${
              activeTab === "builtin"
                ? "bg-indigo-600 text-white"
                : "bg-zinc-900 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Sparkles className="h-3 w-3" />
            動態貼圖
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("custom")}
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition ${
              activeTab === "custom"
                ? "bg-indigo-600 text-white"
                : "bg-zinc-900 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            我的 GIF / 貼圖（{customStickers.length}）
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="rounded-full p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          title="關閉貼圖面板"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {errorMsg && (
        <p className="mb-2 rounded-lg bg-rose-950/60 px-2.5 py-1 text-[11px] text-rose-300">
          {errorMsg}
        </p>
      )}

      {/* 分頁一：內建動態貼圖 */}
      {activeTab === "builtin" ? (
        <div className="grid max-h-52 grid-cols-4 gap-2 overflow-y-auto pr-0.5">
          {BUILTIN_STICKERS.map((sticker) => (
            <button
              key={sticker.id}
              type="button"
              disabled={disabled}
              onClick={() => onSelectBuiltin(sticker)}
              className={`flex flex-col items-center justify-center rounded-2xl border ${sticker.borderColor} bg-gradient-to-br ${sticker.bgGradient} py-2.5 transition hover:scale-105 active:scale-95 disabled:opacity-40`}
            >
              <span className="text-2xl leading-none">{sticker.emoji}</span>
              <span className="mt-1.5 text-[11px] font-semibold text-zinc-100">
                {sticker.label}
              </span>
            </button>
          ))}
        </div>
      ) : (
        /* 分頁二：自訂上傳 GIF 與圖片貼圖庫 */
        <div>
          <input
            ref={uploadRef}
            type="file"
            accept="image/gif,image/webp,image/png,image/jpeg,image/*"
            onChange={handleUploadCustomSticker}
            className="hidden"
          />

          <div className="grid max-h-52 grid-cols-4 gap-2 overflow-y-auto pr-0.5">
            <button
              type="button"
              disabled={uploading || disabled}
              onClick={() => uploadRef.current?.click()}
              className="flex h-20 flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-700 bg-zinc-900/70 text-zinc-300 transition hover:border-indigo-500 hover:text-indigo-300 disabled:opacity-50"
            >
              {uploading ? (
                <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
              ) : (
                <Plus className="h-5 w-5 text-indigo-400" />
              )}
              <span className="mt-1 text-[10px] font-medium">
                {uploading ? "上傳中..." : "新增 GIF/貼圖"}
              </span>
            </button>

            {customStickers.map((item) => (
              <div
                key={item.id}
                onClick={() => !disabled && onSelectCustom(item)}
                className="group relative flex h-20 cursor-pointer items-center justify-center overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/90 p-1.5 transition hover:border-indigo-500"
              >
                <img
                  src={item.url}
                  alt={item.name}
                  className="max-h-full max-w-full rounded-xl object-contain"
                />
                <button
                  type="button"
                  onClick={(e) => handleDeleteCustom(item.id, e)}
                  className="absolute right-1 top-1 rounded-full bg-black/75 p-1 text-zinc-300 opacity-90 hover:text-rose-400 sm:opacity-0 sm:group-hover:opacity-100"
                  title="移除此貼圖"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>

          {customStickers.length === 0 && !uploading && (
            <p className="mt-2 text-center text-[11px] text-zinc-500">
              點擊「＋ 新增 GIF/貼圖」即可把手機相簿裡的 GIF 動圖或去背貼圖加入收藏，之後一鍵發送。
            </p>
          )}
        </div>
      )}
    </div>
  );
}
