"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CloudCheck,
  Film,
  Loader2,
  Plus,
  Search,
  Smile,
  Sparkles,
  Sticker,
  Trash2,
  X,
} from "lucide-react";
import {
  ONLINE_EMOJIS,
  ONLINE_STICKERS,
  OnlineGifResult,
  searchOnlineGifs,
} from "@/lib/onlineMedia";
import {
  UserSticker,
  deleteUserSticker,
  fetchUserStickers,
  uploadAndSaveUserSticker,
} from "@/lib/userStickers";
import { supabase } from "@/lib/supabase";

type PickerTab = "emoji" | "sticker" | "gif" | "my_gif";
type CategoryFilter = "all" | "reaction" | "love" | "cute" | "gesture";

interface StickerGifPickerProps {
  currentUserId: string;
  onSelectEmojiChar: (emoji: string) => void;
  onSendMedia: (payload: {
    file_url: string;
    file_type: "sticker/builtin" | "sticker/image" | "image/gif";
    file_name: string;
  }) => Promise<void>;
  onClose: () => void;
}

const CATEGORY_TABS: { id: CategoryFilter; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "reaction", label: "表情" },
  { id: "love", label: "愛心" },
  { id: "cute", label: "可愛" },
  { id: "gesture", label: "慶祝" },
];

export default function StickerGifPicker({
  currentUserId,
  onSelectEmojiChar,
  onSendMedia,
  onClose,
}: StickerGifPickerProps) {
  const [activeTab, setActiveTab] = useState<PickerTab>("emoji");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [sendEmojiAsLargeSticker, setSendEmojiAsLargeSticker] = useState(false);

  // 線上 GIF 搜尋狀態
  const [gifQuery, setGifQuery] = useState("");
  const [onlineGifs, setOnlineGifs] = useState<OnlineGifResult[]>([]);
  const [loadingGifs, setLoadingGifs] = useState(false);

  // 帳號永久同步的自訂 GIF 狀態
  const [myStickers, setMyStickers] = useState<UserSticker[]>([]);
  const [loadingMyStickers, setLoadingMyStickers] = useState(true);
  const [uploadingGif, setUploadingGif] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string>("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadAccountStickers = useCallback(async () => {
    setLoadingMyStickers(true);
    const { items, syncError } = await fetchUserStickers(currentUserId);
    setMyStickers(items);
    if (syncError) {
      setStatusMsg(`雲端同步提示：${syncError}`);
    }
    setLoadingMyStickers(false);
  }, [currentUserId]);

  useEffect(() => {
    loadAccountStickers();

    // 監聽同帳號跨裝置即時新增／刪除自訂 GIF
    const channel = supabase
      .channel(`user-stickers-${currentUserId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "user_stickers",
          filter: `user_id=eq.${currentUserId}`,
        },
        () => {
          loadAccountStickers();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentUserId, loadAccountStickers]);

  // 載入與搜尋線上 GIF
  useEffect(() => {
    if (activeTab !== "gif") return;
    let active = true;
    setLoadingGifs(true);

    const timer = setTimeout(async () => {
      const results = await searchOnlineGifs(gifQuery);
      if (active) {
        setOnlineGifs(results);
        setLoadingGifs(false);
      }
    }, 250);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [activeTab, gifQuery]);

  const handleUploadNewGif = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploadingGif(true);
    setStatusMsg("");

    const { item, error } = await uploadAndSaveUserSticker(currentUserId, file);
    if (error) {
      setStatusMsg(error);
    } else if (item) {
      setMyStickers((prev) => [
        item,
        ...prev.filter((existing) => existing.id !== item.id),
      ]);
      setStatusMsg("已新增並永久同步至你的帳號");
      setTimeout(() => setStatusMsg(""), 3000);
    }

    setUploadingGif(false);
  };

  const handleDeleteCustomGif = async (
    e: React.MouseEvent,
    stickerId: string
  ) => {
    e.stopPropagation();
    const ok = await deleteUserSticker(currentUserId, stickerId);
    if (ok) {
      setMyStickers((prev) => prev.filter((item) => item.id !== stickerId));
    }
  };

  const filteredEmojis = ONLINE_EMOJIS.filter(
    (item) => category === "all" || item.category === category
  );

  const filteredStickers = ONLINE_STICKERS.filter(
    (item) => category === "all" || item.category === category
  );

  return (
    <div className="border-t border-zinc-800/90 bg-[#141419] px-3 pb-3 pt-2.5">
      {/* 頂部切換列：線上 Emoji / 線上貼圖 / 線上 GIF / 我的 GIF（帳號同步） */}
      <div className="mb-2.5 flex items-center justify-between gap-1.5">
        <div className="flex flex-1 items-center gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab("emoji")}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition ${
              activeTab === "emoji"
                ? "bg-indigo-600 text-white shadow"
                : "bg-zinc-900 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Smile className="h-3.5 w-3.5" />
            <span>線上 Emoji</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("sticker")}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition ${
              activeTab === "sticker"
                ? "bg-indigo-600 text-white shadow"
                : "bg-zinc-900 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Sticker className="h-3.5 w-3.5" />
            <span>線上貼圖</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("gif")}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition ${
              activeTab === "gif"
                ? "bg-indigo-600 text-white shadow"
                : "bg-zinc-900 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Film className="h-3.5 w-3.5" />
            <span>線上 GIF</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("my_gif")}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition ${
              activeTab === "my_gif"
                ? "bg-indigo-600 text-white shadow"
                : "bg-zinc-900 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>我的 GIF</span>
            {myStickers.length > 0 && (
              <span className="rounded-full bg-white/15 px-1.5 text-[10px]">
                {myStickers.length}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="shrink-0 rounded-full p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* 子分類過濾列（線上 Emoji 與線上貼圖共用） */}
      {(activeTab === "emoji" || activeTab === "sticker") && (
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 overflow-x-auto">
            {CATEGORY_TABS.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`shrink-0 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                  category === cat.id
                    ? "bg-zinc-800 text-indigo-300"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {activeTab === "emoji" && (
            <button
              type="button"
              onClick={() =>
                setSendEmojiAsLargeSticker(!sendEmojiAsLargeSticker)
              }
              className={`shrink-0 rounded-lg border px-2 py-1 text-[10px] font-medium transition ${
                sendEmojiAsLargeSticker
                  ? "border-indigo-500/50 bg-indigo-500/20 text-indigo-300"
                  : "border-zinc-800 bg-zinc-900 text-zinc-400"
              }`}
            >
              {sendEmojiAsLargeSticker ? "模式：大表情貼圖" : "模式：插入文字"}
            </button>
          )}
        </div>
      )}

      {/* 分頁 1：線上 Emoji（Google Noto Animated Emoji + 備援向量） */}
      {activeTab === "emoji" && (
        <div className="grid max-h-52 grid-cols-6 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-8">
          {filteredEmojis.map((item) => (
            <button
              key={item.id}
              type="button"
              title={item.label}
              onClick={() => {
                if (sendEmojiAsLargeSticker) {
                  onSendMedia({
                    file_url: item.url,
                    file_type: "sticker/builtin",
                    file_name: item.label,
                  });
                } else if (item.char) {
                  onSelectEmojiChar(item.char);
                }
              }}
              className="flex aspect-square flex-col items-center justify-center rounded-xl border border-transparent bg-zinc-900/70 p-1.5 transition hover:border-indigo-500/40 hover:bg-zinc-800"
            >
              <img
                src={item.url}
                alt={item.label}
                loading="lazy"
                onError={(e) => {
                  const img = e.currentTarget;
                  if (img.src !== item.fallbackUrl) {
                    img.src = item.fallbackUrl;
                  }
                }}
                className="h-8 w-8 object-contain"
              />
            </button>
          ))}
        </div>
      )}

      {/* 分頁 2：線上貼圖 */}
      {activeTab === "sticker" && (
        <div className="grid max-h-52 grid-cols-4 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-6">
          {filteredStickers.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                onSendMedia({
                  file_url: item.url,
                  file_type: "sticker/builtin",
                  file_name: item.label,
                })
              }
              className="group flex flex-col items-center justify-center gap-1 rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-2 transition hover:border-indigo-500/50 hover:bg-zinc-800/90"
            >
              <img
                src={item.url}
                alt={item.label}
                loading="lazy"
                onError={(e) => {
                  const img = e.currentTarget;
                  if (img.src !== item.fallbackUrl) {
                    img.src = item.fallbackUrl;
                  }
                }}
                className="h-12 w-12 object-contain transition group-hover:scale-110"
              />
              <span className="w-full truncate text-center text-[10px] text-zinc-400">
                {item.label}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* 分頁 3：線上 GIF（支援即時關鍵字搜尋） */}
      {activeTab === "gif" && (
        <div>
          <div className="relative mb-2 flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-zinc-500" />
            <input
              type="text"
              value={gifQuery}
              onChange={(e) => setGifQuery(e.target.value)}
              placeholder="搜尋線上 GIF（例如：大笑、愛心、貓咪、慶祝...）"
              className="w-full rounded-xl border border-zinc-800 bg-zinc-900 py-1.5 pl-8 pr-7 text-base text-zinc-100 placeholder-zinc-500 outline-none focus:border-indigo-500 sm:text-xs"
            />
            {gifQuery && (
              <button
                type="button"
                onClick={() => setGifQuery("")}
                className="absolute right-2 text-zinc-500 hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {loadingGifs ? (
            <div className="flex h-44 items-center justify-center text-xs text-zinc-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-400" />
              載入線上 GIF 中...
            </div>
          ) : (
            <div className="grid max-h-48 grid-cols-3 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-4">
              {onlineGifs.map((gif) => (
                <button
                  key={gif.id}
                  type="button"
                  onClick={() =>
                    onSendMedia({
                      file_url: gif.url,
                      file_type: "image/gif",
                      file_name: `${gif.label}.gif`,
                    })
                  }
                  className="group relative aspect-square overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-1.5 transition hover:border-indigo-500"
                >
                  <img
                    src={gif.url}
                    alt={gif.label}
                    loading="lazy"
                    onError={(e) => {
                      const img = e.currentTarget;
                      if (gif.fallbackUrl && img.src !== gif.fallbackUrl) {
                        img.src = gif.fallbackUrl;
                      }
                    }}
                    className="h-full w-full rounded-lg object-contain transition group-hover:scale-105"
                  />
                  <span className="absolute bottom-1 left-1 right-1 truncate rounded bg-black/65 px-1 py-0.5 text-center text-[9px] text-zinc-200">
                    {gif.label}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 分頁 4：我的 GIF（保留新增上傳 GIF 功能 + 帳號永久雲端同步） */}
      {activeTab === "my_gif" && (
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] text-emerald-400">
              <CloudCheck className="h-3.5 w-3.5 shrink-0" />
              <span>已永久同步至目前帳號</span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/gif,image/webp,image/png,image/jpeg"
              onChange={handleUploadNewGif}
              className="hidden"
            />

            <button
              type="button"
              disabled={uploadingGif}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-3 py-1.5 text-xs font-semibold text-white shadow transition hover:brightness-110 disabled:opacity-50"
            >
              {uploadingGif ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              <span>{uploadingGif ? "上傳同步中..." : "新增上傳 GIF"}</span>
            </button>
          </div>

          {statusMsg && (
            <p className="mb-2 rounded-lg border border-indigo-500/30 bg-indigo-950/40 px-2.5 py-1 text-[11px] text-indigo-200">
              {statusMsg}
            </p>
          )}

          {loadingMyStickers ? (
            <div className="flex h-40 items-center justify-center text-xs text-zinc-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-400" />
              同步帳號 GIF 庫中...
            </div>
          ) : myStickers.length === 0 ? (
            <div className="flex h-40 flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/40 px-4 text-center">
              <p className="text-xs font-medium text-zinc-300">
                你的帳號還沒有自訂 GIF
              </p>
              <p className="mt-1 text-[11px] text-zinc-500">
                點擊右上角「新增上傳 GIF」或收藏聊天室裡的 GIF，即可永久保存於帳號
              </p>
            </div>
          ) : (
            <div className="grid max-h-48 grid-cols-3 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-4">
              {myStickers.map((item) => (
                <div
                  key={item.id}
                  onClick={() =>
                    onSendMedia({
                      file_url: item.file_url,
                      file_type: "sticker/image",
                      file_name: item.file_name,
                    })
                  }
                  className="group relative aspect-square cursor-pointer overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/80 p-1 transition hover:border-indigo-500"
                >
                  <img
                    src={item.file_url}
                    alt={item.file_name}
                    loading="lazy"
                    className="h-full w-full rounded-lg object-cover"
                  />
                  <button
                    type="button"
                    onClick={(e) => handleDeleteCustomGif(e, item.id)}
                    title="從帳號移除此 GIF"
                    className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/75 text-zinc-300 opacity-90 transition hover:bg-rose-600 hover:text-white sm:opacity-0 sm:group-hover:opacity-100"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
