"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertOctagon,
  ArrowLeft,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  CornerUpLeft,
  Download,
  FileText,
  Image as ImageIcon,
  ImagePlus,
  Languages,
  Loader2,
  MoreHorizontal,
  Palette,
  Paperclip,
  Pin,
  Plus,
  RotateCcw,
  Send,
  Smile,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { AppSettings, playMessageChime } from "@/lib/settings";
import { UI_TEXT } from "@/lib/i18n";
import { Message, Profile } from "@/types/chat";
import Avatar from "@/components/Avatar";
import StickerPicker, {
  BUILTIN_STICKERS,
  BuiltinSticker,
  CustomStickerItem,
  renderBuiltinStickerCard,
} from "@/components/StickerPicker";

interface ChatWindowProps {
  currentUser: Profile;
  receiver: Profile;
  friends: Profile[];
  settings: AppSettings;
  onBack: () => void;
}

interface PendingAttachment {
  id: string;
  file: File;
  previewUrl: string | null;
  isImage: boolean;
}

interface ChatWallpaperConfig {
  type: "default" | "preset" | "image";
  presetId: string;
  imageUrl?: string;
  dimOpacity: number;
  blur: boolean;
}

interface WallpaperPreset {
  id: string;
  name: string;
  background: string;
  swatch: string;
  outgoingBubble: string;
}

const WALLPAPER_PRESETS: WallpaperPreset[] = [
  {
    id: "default",
    name: "經典深曜黑",
    background: "#09090b",
    swatch: "bg-[#09090b]",
    outgoingBubble:
      "from-indigo-500 via-violet-600 to-purple-600 shadow-indigo-950/40",
  },
  {
    id: "ig-violet",
    name: "IG 紫羅蘭夜幕",
    background:
      "radial-gradient(circle at 18% 18%, #3b1c71 0%, #18102c 48%, #09090b 100%)",
    swatch: "bg-gradient-to-br from-purple-700 via-indigo-950 to-zinc-950",
    outgoingBubble:
      "from-fuchsia-500 via-purple-600 to-indigo-600 shadow-purple-950/40",
  },
  {
    id: "aurora",
    name: "極光翡翠",
    background:
      "radial-gradient(circle at 82% 16%, #0f4d45 0%, #0c2229 50%, #09090b 100%)",
    swatch: "bg-gradient-to-br from-emerald-700 via-teal-950 to-zinc-950",
    outgoingBubble:
      "from-emerald-500 via-teal-600 to-cyan-600 shadow-teal-950/40",
  },
  {
    id: "rose-dusk",
    name: "星雲薔薇",
    background:
      "radial-gradient(circle at 22% 80%, #611a3b 0%, #241020 50%, #09090b 100%)",
    swatch: "bg-gradient-to-br from-rose-700 via-pink-950 to-zinc-950",
    outgoingBubble:
      "from-rose-500 via-pink-600 to-purple-600 shadow-rose-950/40",
  },
  {
    id: "deep-ocean",
    name: "深海靛藍",
    background:
      "radial-gradient(circle at 75% 24%, #163b6e 0%, #0d1a32 52%, #09090b 100%)",
    swatch: "bg-gradient-to-br from-sky-700 via-blue-950 to-zinc-950",
    outgoingBubble:
      "from-sky-500 via-blue-600 to-indigo-600 shadow-blue-950/40",
  },
  {
    id: "amber-night",
    name: "暖暮流金",
    background:
      "radial-gradient(circle at 28% 20%, #5c3413 0%, #22150d 52%, #09090b 100%)",
    swatch: "bg-gradient-to-br from-amber-700 via-orange-950 to-zinc-950",
    outgoingBubble:
      "from-amber-500 via-orange-600 to-rose-600 shadow-orange-950/40",
  },
];

const DEFAULT_WALLPAPER: ChatWallpaperConfig = {
  type: "default",
  presetId: "default",
  dimOpacity: 0.42,
  blur: false,
};

const PRIMARY_REACTIONS = ["❤️", "😂", "😮", "😢", "😡", "👍"];
const EXTRA_REACTIONS = ["🔥", "🎉", "🥰", "🙏", "👏", "💯"];
const SWIPE_TRIGGER_THRESHOLD = -52;
const SWIPE_MAX_OFFSET = -76;
const MAX_BATCH_IMAGES = 9;
const GROUP_TIME_GAP_MS = 5 * 60 * 1000;
const DIVIDER_TIME_GAP_MS = 15 * 60 * 1000;

function formatFileSize(bytes?: number | null) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function parseGalleryUrls(fileUrl?: string | null): string[] {
  if (!fileUrl) return [];
  try {
    const parsed = JSON.parse(fileUrl);
    if (Array.isArray(parsed)) {
      return parsed.filter((u): u is string => typeof u === "string");
    }
  } catch {
    // 非 JSON 陣列時退回單一網址
  }
  return [fileUrl];
}

function formatSessionDivider(isoString: string) {
  const date = new Date(isoString);
  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  const timePart = date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  if (isToday) {
    return timePart;
  }

  return `${date.getMonth() + 1}月${date.getDate()}日 ${timePart}`;
}

async function compressWallpaperFallback(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1280;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas unavailable"));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.78));
      };
      img.onerror = () => reject(new Error("Image load error"));
      img.src = reader.result as string;
    };
    reader.onerror = () => reject(new Error("File read error"));
    reader.readAsDataURL(file);
  });
}

export default function ChatWindow({
  currentUser,
  receiver,
  friends,
  settings,
  onBack,
}: ChatWindowProps) {
  const t = UI_TEXT[settings.language];

  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [pendingAttachments, setPendingAttachments] = useState<
    PendingAttachment[]
  >([]);
  const [sending, setSending] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [showStickerPicker, setShowStickerPicker] = useState(false);

  // 聊天室專屬自訂背景狀態
  const [wallpaper, setWallpaper] =
    useState<ChatWallpaperConfig>(DEFAULT_WALLPAPER);
  const [showWallpaperModal, setShowWallpaperModal] = useState(false);
  const [uploadingWallpaper, setUploadingWallpaper] = useState(false);

  // 圖片全螢幕燈箱狀態
  const [lightboxState, setLightboxState] = useState<{
    urls: string[];
    index: number;
  } | null>(null);

  // 雙擊愛心動畫狀態
  const [heartBurstMsgId, setHeartBurstMsgId] = useState<string | null>(null);

  // 左滑回覆手勢狀態
  const [swipingMsgId, setSwipingMsgId] = useState<string | null>(null);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const swipeStartRef = useRef<{
    msgId: string;
    x: number;
    y: number;
    locked: "horizontal" | "vertical" | null;
    vibrated: boolean;
  } | null>(null);

  // IG 長按訊息彈出覆蓋層狀態
  const [overlayMsg, setOverlayMsg] = useState<Message | null>(null);
  const [overlaySubMenu, setOverlaySubMenu] = useState<"main" | "more">("main");
  const [showExtraEmojis, setShowExtraEmojis] = useState(false);
  const [confettiEmojis, setConfettiEmojis] = useState<
    { id: number; emoji: string; left: number; delay: number }[]
  >([]);

  // 回覆、轉寄、翻譯、置頂與提示狀態
  const [replyTarget, setReplyTarget] = useState<Message | null>(null);
  const [forwardTarget, setForwardTarget] = useState<Message | null>(null);
  const [forwardingToId, setForwardingToId] = useState<string | null>(null);
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [translatingId, setTranslatingId] = useState<string | null>(null);
  const [pinnedMsgId, setPinnedMsgId] = useState<string | null>(null);
  const [toastText, setToastText] = useState("");

  const [isPeerTyping, setIsPeerTyping] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const wallpaperInputRef = useRef<HTMLInputElement | null>(null);
  const msgPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const typingChannelRef = useRef<RealtimeChannel | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const stopTypingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peerTypingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  const roomId = [currentUser.id, receiver.id].sort().join("-");
  const pinStorageKey = `mini_message_pinned_${roomId}`;
  const wallpaperStorageKey = `mini_message_wallpaper_${roomId}`;

  const showToast = (msg: string) => {
    setToastText(msg);
    setTimeout(() => {
      setToastText((prev) => (prev === msg ? "" : prev));
    }, 2200);
  };

  const activateReplyForMessage = (msg: Message) => {
    if (msg.is_unsent) return;
    setReplyTarget(msg);
    setTimeout(() => {
      textInputRef.current?.focus();
    }, 40);
  };

  // 讀取此聊天室的置頂與背景設定
  useEffect(() => {
    try {
      const savedPin = window.localStorage.getItem(pinStorageKey);
      setPinnedMsgId(savedPin || null);
    } catch {
      setPinnedMsgId(null);
    }

    try {
      const rawBg = window.localStorage.getItem(wallpaperStorageKey);
      if (rawBg) {
        const parsed = JSON.parse(rawBg) as Partial<ChatWallpaperConfig>;
        setWallpaper({
          type: parsed.type || "default",
          presetId: parsed.presetId || "default",
          imageUrl: parsed.imageUrl,
          dimOpacity:
            typeof parsed.dimOpacity === "number" ? parsed.dimOpacity : 0.42,
          blur: Boolean(parsed.blur),
        });
      } else {
        setWallpaper(DEFAULT_WALLPAPER);
      }
    } catch {
      setWallpaper(DEFAULT_WALLPAPER);
    }
  }, [pinStorageKey, wallpaperStorageKey]);

  const saveWallpaperConfig = (next: ChatWallpaperConfig) => {
    setWallpaper(next);
    try {
      window.localStorage.setItem(wallpaperStorageKey, JSON.stringify(next));
    } catch {
      showToast("背景儲存空間已滿，請改用較小圖片");
    }
  };

  const handleWallpaperFilePick = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      showToast("請選擇圖片檔案作為背景");
      return;
    }

    if (file.size > 20 * 1024 * 1024) {
      showToast("背景圖片大小請勿超過 20MB");
      return;
    }

    setUploadingWallpaper(true);
    try {
      const ext = file.name.includes(".")
        ? file.name.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "") || "jpg"
        : "jpg";
      const storagePath = `${currentUser.id}/wallpapers/${roomId}-${Date.now()}.${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from("chat-attachments")
        .upload(storagePath, file, {
          contentType: file.type,
          upsert: true,
        });

      if (!uploadErr) {
        const { data: publicData } = supabase.storage
          .from("chat-attachments")
          .getPublicUrl(storagePath);

        saveWallpaperConfig({
          type: "image",
          presetId: "custom",
          imageUrl: publicData.publicUrl,
          dimOpacity: wallpaper.dimOpacity,
          blur: wallpaper.blur,
        });
        showToast("已套用此聊天室自訂背景");
        return;
      }

      const fallbackDataUrl = await compressWallpaperFallback(file);
      saveWallpaperConfig({
        type: "image",
        presetId: "custom",
        imageUrl: fallbackDataUrl,
        dimOpacity: wallpaper.dimOpacity,
        blur: wallpaper.blur,
      });
      showToast("已套用此聊天室自訂背景");
    } catch {
      showToast("背景圖片讀取失敗，請重試");
    } finally {
      setUploadingWallpaper(false);
    }
  };

  // 燈箱鍵盤左右切換
  useEffect(() => {
    if (!lightboxState) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLightboxState(null);
      } else if (e.key === "ArrowRight") {
        setLightboxState((prev) =>
          prev
            ? { ...prev, index: (prev.index + 1) % prev.urls.length }
            : null
        );
      } else if (e.key === "ArrowLeft") {
        setLightboxState((prev) =>
          prev
            ? {
                ...prev,
                index:
                  (prev.index - 1 + prev.urls.length) % prev.urls.length,
              }
            : null
        );
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [lightboxState]);

  const markIncomingAsRead = useCallback(async () => {
    if (!settings.readReceiptsEnabled) return;
    if (
      typeof document !== "undefined" &&
      document.visibilityState !== "visible"
    ) {
      return;
    }

    const now = new Date().toISOString();
    setMessages((prev) => {
      const hasUnread = prev.some(
        (m) =>
          m.sender_id === receiver.id &&
          m.receiver_id === currentUser.id &&
          !m.read_at
      );
      if (!hasUnread) return prev;
      return prev.map((m) =>
        m.sender_id === receiver.id &&
        m.receiver_id === currentUser.id &&
        !m.read_at
          ? { ...m, read_at: now }
          : m
      );
    });

    await supabase
      .from("messages")
      .update({ read_at: now })
      .eq("sender_id", receiver.id)
      .eq("receiver_id", currentUser.id)
      .is("read_at", null);
  }, [currentUser.id, receiver.id, settings.readReceiptsEnabled]);

  useEffect(() => {
    let active = true;

    const fetchMessages = async () => {
      const { data } = await supabase
        .from("messages")
        .select("*")
        .or(
          `and(sender_id.eq.${currentUser.id},receiver_id.eq.${receiver.id}),and(sender_id.eq.${receiver.id},receiver_id.eq.${currentUser.id})`
        )
        .order("created_at", { ascending: true });

      if (active && data) {
        setMessages(data as Message[]);
        markIncomingAsRead();
      }
    };

    fetchMessages();

    const channel = supabase
      .channel(`chat-${currentUser.id}-${receiver.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
        },
        (payload) => {
          const newMsg = payload.new as Message;
          const isRelevant =
            (newMsg.sender_id === currentUser.id &&
              newMsg.receiver_id === receiver.id) ||
            (newMsg.sender_id === receiver.id &&
              newMsg.receiver_id === currentUser.id);

          if (isRelevant) {
            if (newMsg.sender_id === receiver.id) {
              setIsPeerTyping(false);
              if (settings.soundEnabled) {
                playMessageChime();
              }
            }
            setMessages((prev) =>
              prev.some((m) => m.id === newMsg.id) ? prev : [...prev, newMsg]
            );
            if (newMsg.sender_id === receiver.id) {
              markIncomingAsRead();
            }
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "messages",
        },
        (payload) => {
          const updated = payload.new as Message;
          setMessages((prev) =>
            prev.map((m) => (m.id === updated.id ? { ...m, ...updated } : m))
          );
        }
      )
      .subscribe();

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        markIncomingAsRead();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleVisibility);

    return () => {
      active = false;
      supabase.removeChannel(channel);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleVisibility);
    };
  }, [
    currentUser.id,
    receiver.id,
    markIncomingAsRead,
    settings.soundEnabled,
  ]);

  useEffect(() => {
    setIsPeerTyping(false);
    const typingChannel = supabase.channel(`typing-${roomId}`);

    typingChannel
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        if (payload?.userId !== receiver.id) return;

        if (payload.isTyping) {
          setIsPeerTyping(true);
          if (peerTypingTimeoutRef.current) {
            clearTimeout(peerTypingTimeoutRef.current);
          }
          peerTypingTimeoutRef.current = setTimeout(() => {
            setIsPeerTyping(false);
          }, 3500);
        } else {
          setIsPeerTyping(false);
          if (peerTypingTimeoutRef.current) {
            clearTimeout(peerTypingTimeoutRef.current);
          }
        }
      })
      .subscribe();

    typingChannelRef.current = typingChannel;

    return () => {
      if (stopTypingTimerRef.current) clearTimeout(stopTypingTimerRef.current);
      if (peerTypingTimeoutRef.current)
        clearTimeout(peerTypingTimeoutRef.current);
      supabase.removeChannel(typingChannel);
      typingChannelRef.current = null;
    };
  }, [currentUser.id, receiver.id, roomId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [
    messages.length,
    isPeerTyping,
    showStickerPicker,
    pendingAttachments.length,
  ]);

  const sendTypingSignal = (typing: boolean) => {
    const channel = typingChannelRef.current;
    if (!channel) return;
    channel.send({
      type: "broadcast",
      event: "typing",
      payload: { userId: currentUser.id, isTyping: typing },
    });
  };

  const handleTextChange = (value: string) => {
    setText(value);

    if (!value.trim()) {
      if (stopTypingTimerRef.current) clearTimeout(stopTypingTimerRef.current);
      lastTypingSentRef.current = 0;
      sendTypingSignal(false);
      return;
    }

    const now = Date.now();
    if (now - lastTypingSentRef.current > 1500) {
      lastTypingSentRef.current = now;
      sendTypingSignal(true);
    }

    if (stopTypingTimerRef.current) clearTimeout(stopTypingTimerRef.current);
    stopTypingTimerRef.current = setTimeout(() => {
      lastTypingSentRef.current = 0;
      sendTypingSignal(false);
    }, 2500);
  };

  const addFilesToQueue = (incomingFiles: File[]) => {
    setUploadError("");
    if (incomingFiles.length === 0) return;

    const validFiles: File[] = [];
    for (const file of incomingFiles) {
      if (file.size > 50 * 1024 * 1024) {
        setUploadError(`「${file.name}」超過 50MB 上限，已略過`);
        continue;
      }
      validFiles.push(file);
    }

    if (validFiles.length === 0) return;

    setPendingAttachments((prev) => {
      const remainingSlots = Math.max(0, MAX_BATCH_IMAGES - prev.length);
      if (remainingSlots === 0) {
        setUploadError(`單次最多可附加 ${MAX_BATCH_IMAGES} 個檔案`);
        return prev;
      }
      if (validFiles.length > remainingSlots) {
        setUploadError(
          `單次最多 ${MAX_BATCH_IMAGES} 個檔案，已選取前 ${remainingSlots} 個`
        );
      }
      const accepted = validFiles.slice(0, remainingSlots).map((file) => {
        const isImage = file.type.startsWith("image/");
        const isVideo = file.type.startsWith("video/");
        return {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          previewUrl: isImage || isVideo ? URL.createObjectURL(file) : null,
          isImage,
        };
      });
      return [...prev, ...accepted];
    });
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    addFilesToQueue(files);
    e.target.value = "";
  };

  const removePendingAttachment = (id: string) => {
    setPendingAttachments((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target?.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((item) => item.id !== id);
    });
  };

  const clearAllPendingAttachments = () => {
    setPendingAttachments((prev) => {
      prev.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
      return [];
    });
    setUploadError("");
  };

  const getReplySummary = (msg: Message) => {
    if (msg.is_unsent) return t.unsentByMe;
    if (msg.file_type === "sticker/builtin") {
      return `[Sticker] ${msg.file_name || ""}`;
    }
    if (msg.file_type === "sticker/image") {
      return "[GIF / Sticker]";
    }
    if (msg.content?.trim()) return msg.content.trim();
    if (msg.file_type === "image/gallery") {
      const count = parseGalleryUrls(msg.file_url).length;
      return `[${count || ""} 張相片]`;
    }
    if (msg.file_type === "image/gif") return "[GIF]";
    if (msg.file_type?.startsWith("image/")) return "[Photo]";
    if (msg.file_type?.startsWith("video/")) return "[Video]";
    if (msg.file_name) return `[File] ${msg.file_name}`;
    return "Message";
  };

  const buildReplyPreview = () => {
    if (!replyTarget) return null;
    return `${
      replyTarget.sender_id === currentUser.id
        ? currentUser.username
        : receiver.username
    }：${getReplySummary(replyTarget)}`;
  };

  const uploadSingleStorageFile = async (file: File) => {
    const ext = file.name.includes(".")
      ? file.name.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "") || "bin"
      : file.type === "image/gif"
      ? "gif"
      : file.type === "image/webp"
      ? "webp"
      : file.type.startsWith("image/")
      ? "jpg"
      : "bin";

    const storagePath = `${currentUser.id}/${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}.${ext}`;

    const { error: uploadErr } = await supabase.storage
      .from("chat-attachments")
      .upload(storagePath, file, {
        contentType: file.type || "application/octet-stream",
        upsert: false,
      });

    if (uploadErr) {
      throw new Error(uploadErr.message);
    }

    const { data: publicData } = supabase.storage
      .from("chat-attachments")
      .getPublicUrl(storagePath);

    return {
      publicUrl: publicData.publicUrl,
      name: file.name || `attachment.${ext}`,
      type: file.type || "application/octet-stream",
      size: file.size,
    };
  };

  const uploadAndSendSingleFile = async (
    file: File,
    captionText: string,
    asKeyboardSticker = false
  ) => {
    if (sending) return;
    if (file.size > 50 * 1024 * 1024) {
      setUploadError("檔案大小超過 50MB 上限");
      return;
    }

    setSending(true);
    setUploadError("");

    try {
      const uploaded = await uploadSingleStorageFile(file);
      const finalFileType = asKeyboardSticker ? "sticker/image" : uploaded.type;

      const { data: inserted, error: insertErr } = await supabase
        .from("messages")
        .insert({
          sender_id: currentUser.id,
          receiver_id: receiver.id,
          content: captionText.trim() || "",
          file_url: uploaded.publicUrl,
          file_name: uploaded.name,
          file_type: finalFileType,
          file_size: uploaded.size,
          reply_to_id: replyTarget?.id || null,
          reply_preview: buildReplyPreview(),
        })
        .select()
        .single();

      if (insertErr) throw new Error(insertErr.message);

      if (inserted) {
        setMessages((prev) =>
          prev.some((m) => m.id === inserted.id)
            ? prev
            : [...prev, inserted as Message]
        );
      }

      setReplyTarget(null);
    } catch (err: unknown) {
      setUploadError(
        err instanceof Error ? err.message : "傳送時發生錯誤，請稍後再試"
      );
    } finally {
      setSending(false);
    }
  };

  const handleInputPaste = async (e: React.ClipboardEvent<HTMLInputElement>) => {
    const files = Array.from(e.clipboardData?.files || []);
    if (files.length === 0 && e.clipboardData?.items) {
      for (const item of Array.from(e.clipboardData.items)) {
        if (item.kind === "file") {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
    }

    if (files.length === 0) return;

    e.preventDefault();
    setShowStickerPicker(false);

    if (files.length > 1 || pendingAttachments.length > 0) {
      addFilesToQueue(files);
      return;
    }

    const pastedFile = files[0];
    const isStickerOrGif =
      pastedFile.type === "image/gif" ||
      pastedFile.type === "image/webp" ||
      (pastedFile.type.startsWith("image/") && !text.trim());

    const currentCaption = text;
    setText("");
    await uploadAndSendSingleFile(pastedFile, currentCaption, isStickerOrGif);
  };

  const handleSendBuiltinSticker = async (sticker: BuiltinSticker) => {
    if (sending) return;
    setSending(true);
    setUploadError("");
    setShowStickerPicker(false);

    try {
      const { data: inserted, error } = await supabase
        .from("messages")
        .insert({
          sender_id: currentUser.id,
          receiver_id: receiver.id,
          content: sticker.id,
          file_name: sticker.label,
          file_type: "sticker/builtin",
          reply_to_id: replyTarget?.id || null,
          reply_preview: buildReplyPreview(),
        })
        .select()
        .single();

      if (error) throw new Error(error.message);

      if (inserted) {
        setMessages((prev) =>
          prev.some((m) => m.id === inserted.id)
            ? prev
            : [...prev, inserted as Message]
        );
      }
      setReplyTarget(null);
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : "貼圖傳送失敗");
    } finally {
      setSending(false);
    }
  };

  const handleSendCustomSticker = async (sticker: CustomStickerItem) => {
    if (sending) return;
    setSending(true);
    setUploadError("");
    setShowStickerPicker(false);

    try {
      const { data: inserted, error } = await supabase
        .from("messages")
        .insert({
          sender_id: currentUser.id,
          receiver_id: receiver.id,
          content: "",
          file_url: sticker.url,
          file_name: sticker.name,
          file_type: "sticker/image",
          reply_to_id: replyTarget?.id || null,
          reply_preview: buildReplyPreview(),
        })
        .select()
        .single();

      if (error) throw new Error(error.message);

      if (inserted) {
        setMessages((prev) =>
          prev.some((m) => m.id === inserted.id)
            ? prev
            : [...prev, inserted as Message]
        );
      }
      setReplyTarget(null);
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : "GIF 傳送失敗");
    } finally {
      setSending(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    if (!text.trim() && pendingAttachments.length === 0) return;

    if (stopTypingTimerRef.current) clearTimeout(stopTypingTimerRef.current);
    lastTypingSentRef.current = 0;
    sendTypingSignal(false);
    setShowStickerPicker(false);

    if (pendingAttachments.length > 0) {
      const itemsToSend = [...pendingAttachments];
      const caption = text.trim();
      const currentReplyId = replyTarget?.id || null;
      const currentReplyPreview = buildReplyPreview();

      setText("");
      clearAllPendingAttachments();
      setSending(true);
      setUploadError("");

      try {
        const uploadedList = await Promise.all(
          itemsToSend.map((item) => uploadSingleStorageFile(item.file))
        );

        const imageUploads = uploadedList.filter((u) =>
          u.type.startsWith("image/")
        );
        const otherUploads = uploadedList.filter(
          (u) => !u.type.startsWith("image/")
        );

        let usedCaptionAndReply = false;

        // 1. 圖片：2 張以上合併為 IG 拼貼多圖訊息；1 張則維持單圖訊息
        if (imageUploads.length >= 2) {
          const totalSize = imageUploads.reduce((acc, cur) => acc + cur.size, 0);
          const { data: inserted, error: insertErr } = await supabase
            .from("messages")
            .insert({
              sender_id: currentUser.id,
              receiver_id: receiver.id,
              content: caption,
              file_url: JSON.stringify(imageUploads.map((i) => i.publicUrl)),
              file_name: `${imageUploads.length} 張相片`,
              file_type: "image/gallery",
              file_size: totalSize,
              reply_to_id: currentReplyId,
              reply_preview: currentReplyPreview,
            })
            .select()
            .single();

          if (insertErr) throw new Error(insertErr.message);
          if (inserted) {
            setMessages((prev) =>
              prev.some((m) => m.id === inserted.id)
                ? prev
                : [...prev, inserted as Message]
            );
          }
          usedCaptionAndReply = true;
        } else if (imageUploads.length === 1) {
          const singleImg = imageUploads[0];
          const { data: inserted, error: insertErr } = await supabase
            .from("messages")
            .insert({
              sender_id: currentUser.id,
              receiver_id: receiver.id,
              content: caption,
              file_url: singleImg.publicUrl,
              file_name: singleImg.name,
              file_type: singleImg.type,
              file_size: singleImg.size,
              reply_to_id: currentReplyId,
              reply_preview: currentReplyPreview,
            })
            .select()
            .single();

          if (insertErr) throw new Error(insertErr.message);
          if (inserted) {
            setMessages((prev) =>
              prev.some((m) => m.id === inserted.id)
                ? prev
                : [...prev, inserted as Message]
            );
          }
          usedCaptionAndReply = true;
        }

        // 2. 影片或其他檔案
        for (const other of otherUploads) {
          const { data: inserted, error: insertErr } = await supabase
            .from("messages")
            .insert({
              sender_id: currentUser.id,
              receiver_id: receiver.id,
              content: !usedCaptionAndReply ? caption : "",
              file_url: other.publicUrl,
              file_name: other.name,
              file_type: other.type,
              file_size: other.size,
              reply_to_id: !usedCaptionAndReply ? currentReplyId : null,
              reply_preview: !usedCaptionAndReply ? currentReplyPreview : null,
            })
            .select()
            .single();

          if (insertErr) throw new Error(insertErr.message);
          if (inserted) {
            setMessages((prev) =>
              prev.some((m) => m.id === inserted.id)
                ? prev
                : [...prev, inserted as Message]
            );
          }
          usedCaptionAndReply = true;
        }

        setReplyTarget(null);
      } catch (err: unknown) {
        setUploadError(
          err instanceof Error ? err.message : "傳送檔案時發生錯誤，請稍後再試"
        );
      } finally {
        setSending(false);
      }
      return;
    }

    setSending(true);
    setUploadError("");

    try {
      const trimmedText = text.trim();
      const { data: inserted, error: insertErr } = await supabase
        .from("messages")
        .insert({
          sender_id: currentUser.id,
          receiver_id: receiver.id,
          content: trimmedText,
          reply_to_id: replyTarget?.id || null,
          reply_preview: buildReplyPreview(),
        })
        .select()
        .single();

      if (insertErr) throw new Error(insertErr.message);

      if (inserted) {
        setMessages((prev) =>
          prev.some((m) => m.id === inserted.id)
            ? prev
            : [...prev, inserted as Message]
        );
      }

      setText("");
      setReplyTarget(null);
    } catch (err: unknown) {
      setUploadError(
        err instanceof Error ? err.message : "傳送時發生錯誤，請稍後再試"
      );
    } finally {
      setSending(false);
    }
  };

  // 長按訊息啟動 IG 浮動選單
  const openMessageOverlay = (msg: Message) => {
    if (msg.is_unsent) return;
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate(25);
    }
    setOverlaySubMenu("main");
    setShowExtraEmojis(false);
    setOverlayMsg(msg);
  };

  const handleMessagePointerDown = (msg: Message) => {
    if (msg.is_unsent) return;
    if (msgPressTimerRef.current) clearTimeout(msgPressTimerRef.current);
    msgPressTimerRef.current = setTimeout(() => {
      openMessageOverlay(msg);
    }, 420);
  };

  const cancelMessagePressTimer = () => {
    if (msgPressTimerRef.current) {
      clearTimeout(msgPressTimerRef.current);
      msgPressTimerRef.current = null;
    }
  };

  // 左滑回覆手勢處理
  const handleSwipeTouchStart = (
    msg: Message,
    e: React.TouchEvent<HTMLDivElement>
  ) => {
    if (msg.is_unsent || e.touches.length !== 1) return;
    const touch = e.touches[0];
    swipeStartRef.current = {
      msgId: msg.id,
      x: touch.clientX,
      y: touch.clientY,
      locked: null,
      vibrated: false,
    };
  };

  const handleSwipeTouchMove = (
    msg: Message,
    e: React.TouchEvent<HTMLDivElement>
  ) => {
    const state = swipeStartRef.current;
    if (!state || state.msgId !== msg.id || e.touches.length !== 1) return;

    const touch = e.touches[0];
    const dx = touch.clientX - state.x;
    const dy = touch.clientY - state.y;

    if (!state.locked) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        state.locked = "vertical";
        return;
      }
      if (dx < -8 && Math.abs(dx) > Math.abs(dy)) {
        state.locked = "horizontal";
        cancelMessagePressTimer();
        setSwipingMsgId(msg.id);
      } else {
        return;
      }
    }

    if (state.locked === "horizontal") {
      const clamped = Math.max(SWIPE_MAX_OFFSET, Math.min(0, dx));
      setSwipeOffset(clamped);

      if (clamped <= SWIPE_TRIGGER_THRESHOLD && !state.vibrated) {
        state.vibrated = true;
        if (typeof navigator !== "undefined" && navigator.vibrate) {
          navigator.vibrate(18);
        }
      }
    }
  };

  const handleSwipeTouchEnd = (msg: Message) => {
    const state = swipeStartRef.current;
    if (
      state &&
      state.msgId === msg.id &&
      state.locked === "horizontal" &&
      swipeOffset <= SWIPE_TRIGGER_THRESHOLD
    ) {
      activateReplyForMessage(msg);
    }

    swipeStartRef.current = null;
    setSwipingMsgId(null);
    setSwipeOffset(0);
  };

  const closeOverlay = () => {
    setOverlayMsg(null);
    setOverlaySubMenu("main");
    setShowExtraEmojis(false);
  };

  const triggerReactionWithConfetti = async (msg: Message, emoji: string) => {
    closeOverlay();
    if (msg.is_unsent) return;

    const particles = Array.from({ length: 14 }).map((_, i) => ({
      id: Date.now() + i,
      emoji,
      left: 10 + Math.random() * 80,
      delay: Math.random() * 0.25,
    }));
    setConfettiEmojis(particles);
    setTimeout(() => setConfettiEmojis([]), 1300);

    const nextReaction = msg.reaction === emoji ? null : emoji;
    setMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, reaction: nextReaction } : m))
    );

    await supabase
      .from("messages")
      .update({ reaction: nextReaction })
      .eq("id", msg.id);
  };

  const handleDoubleTapHeart = (msg: Message) => {
    if (msg.is_unsent) return;
    setHeartBurstMsgId(msg.id);
    setTimeout(() => {
      setHeartBurstMsgId((prev) => (prev === msg.id ? null : prev));
    }, 650);
    triggerReactionWithConfetti(msg, "❤️");
  };

  const handleUnsend = async (msg: Message) => {
    closeOverlay();
    if (msg.sender_id !== currentUser.id) return;

    setMessages((prev) =>
      prev.map((m) =>
        m.id === msg.id
          ? {
              ...m,
              is_unsent: true,
              content: null,
              file_url: null,
              file_name: null,
              file_type: null,
              reaction: null,
            }
          : m
      )
    );

    await supabase
      .from("messages")
      .update({
        is_unsent: true,
        content: null,
        file_url: null,
        file_name: null,
        file_type: null,
        reaction: null,
      })
      .eq("id", msg.id)
      .eq("sender_id", currentUser.id);
  };

  const handleDeleteForMe = async (msg: Message) => {
    closeOverlay();
    const nextDeletedBy = Array.from(
      new Set([...(msg.deleted_by || []), currentUser.id])
    );

    setMessages((prev) =>
      prev.map((m) =>
        m.id === msg.id ? { ...m, deleted_by: nextDeletedBy } : m
      )
    );

    await supabase
      .from("messages")
      .update({ deleted_by: nextDeletedBy })
      .eq("id", msg.id);
  };

  const handleCopy = async (msg: Message) => {
    closeOverlay();
    if (!msg.content || msg.file_type === "sticker/builtin") return;
    await navigator.clipboard.writeText(msg.content);
    showToast(t.copiedToast);
  };

  const handleTranslate = async (msg: Message) => {
    closeOverlay();
    if (!msg.content || msg.file_type === "sticker/builtin") return;

    if (translations[msg.id]) {
      setTranslations((prev) => {
        const copy = { ...prev };
        delete copy[msg.id];
        return copy;
      });
      return;
    }

    setTranslatingId(msg.id);
    try {
      const hasKana = /[\u3040-\u30ff]/.test(msg.content);
      const hasCJK = /[\u4e00-\u9fff]/.test(msg.content);
      const sourceLang = hasKana ? "ja" : hasCJK ? "zh-CN" : "en";
      const targetLang =
        settings.language === "zh-TW"
          ? "zh-TW"
          : settings.language === "zh-CN"
          ? "zh-CN"
          : settings.language === "ja"
          ? "ja"
          : "en";

      const effectiveSource =
        sourceLang === targetLang
          ? targetLang === "en"
            ? "zh-CN"
            : "en"
          : sourceLang;

      const res = await fetch(
        `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
          msg.content
        )}&langpair=${effectiveSource}|${targetLang}`
      );
      const json = await res.json();
      const translatedText = json?.responseData?.translatedText;
      if (translatedText) {
        setTranslations((prev) => ({ ...prev, [msg.id]: translatedText }));
      }
    } catch {
      setTranslations((prev) => ({
        ...prev,
        [msg.id]: "無法取得翻譯結果",
      }));
    } finally {
      setTranslatingId(null);
    }
  };

  const handleTogglePin = (msg: Message) => {
    closeOverlay();
    const nextPin = pinnedMsgId === msg.id ? null : msg.id;
    setPinnedMsgId(nextPin);
    try {
      if (nextPin) {
        window.localStorage.setItem(pinStorageKey, nextPin);
      } else {
        window.localStorage.removeItem(pinStorageKey);
      }
    } catch {
      // 忽略儲存限制
    }
  };

  const handleForwardToFriend = async (targetFriend: Profile) => {
    if (!forwardTarget || forwardingToId) return;
    setForwardingToId(targetFriend.id);

    try {
      await supabase.from("messages").insert({
        sender_id: currentUser.id,
        receiver_id: targetFriend.id,
        content: forwardTarget.content || "",
        file_url: forwardTarget.file_url || null,
        file_name: forwardTarget.file_name || null,
        file_type: forwardTarget.file_type || null,
        file_size: forwardTarget.file_size || null,
      });
      setForwardTarget(null);
      showToast(`${t.forwardedToast} → ${targetFriend.username}`);
    } finally {
      setForwardingToId(null);
    }
  };

  const activePreset =
    WALLPAPER_PRESETS.find((p) => p.id === wallpaper.presetId) ||
    WALLPAPER_PRESETS[0];

  const visibleMessages = messages.filter(
    (m) => !m.deleted_by?.includes(currentUser.id)
  );

  const pinnedMessage =
    visibleMessages.find((m) => m.id === pinnedMsgId && !m.is_unsent) || null;

  const lastReadOutgoingId = settings.readReceiptsEnabled
    ? [...visibleMessages]
        .reverse()
        .find(
          (m) =>
            m.sender_id === currentUser.id && !m.is_unsent && Boolean(m.read_at)
        )?.id
    : undefined;

  const lastOverallMessage = visibleMessages[visibleMessages.length - 1];

  const fontSizeClass =
    settings.fontSize === "sm"
      ? "text-[13px]"
      : settings.fontSize === "lg"
      ? "text-[16px]"
      : "text-[14.5px]";

  // 依據連續訊息群組動態產生 IG 氣泡圓角
  const getIgBubbleRadius = (
    isMine: boolean,
    samePrev: boolean,
    sameNext: boolean
  ) => {
    if (isMine) {
      if (!samePrev && !sameNext) return "rounded-[22px] rounded-br-[6px]";
      if (!samePrev && sameNext) return "rounded-[22px] rounded-br-[6px]";
      if (samePrev && sameNext)
        return "rounded-[22px] rounded-tr-[6px] rounded-br-[6px]";
      return "rounded-[22px] rounded-tr-[6px] rounded-br-[18px]";
    } else {
      if (!samePrev && !sameNext) return "rounded-[22px] rounded-bl-[6px]";
      if (!samePrev && sameNext) return "rounded-[22px] rounded-bl-[6px]";
      if (samePrev && sameNext)
        return "rounded-[22px] rounded-tl-[6px] rounded-bl-[6px]";
      return "rounded-[22px] rounded-tl-[6px] rounded-bl-[18px]";
    }
  };

  const renderMessageContentBody = (
    msg: Message,
    isMine: boolean,
    samePrev = false,
    sameNext = false
  ) => {
    const isBuiltinSticker = msg.file_type === "sticker/builtin";
    const isImageSticker = msg.file_type === "sticker/image";
    const isGallery = msg.file_type === "image/gallery";
    const isImage =
      !isImageSticker && !isGallery && msg.file_type?.startsWith("image/");
    const isVideo = msg.file_type?.startsWith("video/");
    const isAudio = msg.file_type?.startsWith("audio/");

    if (isBuiltinSticker) {
      const matched =
        BUILTIN_STICKERS.find((s) => s.id === msg.content) ||
        BUILTIN_STICKERS[0];
      return renderBuiltinStickerCard(matched);
    }

    if (isImageSticker && msg.file_url) {
      return (
        <img
          src={msg.file_url}
          alt={msg.file_name || "Sticker"}
          className="max-h-40 max-w-[180px] rounded-2xl object-contain drop-shadow-md"
        />
      );
    }

    const galleryUrls = isGallery ? parseGalleryUrls(msg.file_url) : [];
    const hasOnlyMedia =
      (isGallery || isImage || isVideo) &&
      !msg.content &&
      !translations[msg.id] &&
      translatingId !== msg.id;

    const bubbleRadiusClass = getIgBubbleRadius(isMine, samePrev, sameNext);

    return (
      <div
        className={`relative select-none overflow-hidden ${bubbleRadiusClass} ${fontSizeClass} transition ${
          hasOnlyMedia
            ? "border border-white/10 bg-zinc-900/80 p-1 shadow-md"
            : isMine
            ? `bg-gradient-to-br ${activePreset.outgoingBubble} px-3.5 py-2 text-white shadow-md`
            : "border border-white/10 bg-[#202026]/90 px-3.5 py-2 text-zinc-100 shadow-sm backdrop-blur-md"
        }`}
      >
        {/* 多張圖片 IG 拼貼網格 */}
        {isGallery && galleryUrls.length > 0 && (
          <div
            className={`grid gap-1 overflow-hidden rounded-[18px] ${
              galleryUrls.length === 2
                ? "w-[240px] max-w-full grid-cols-2 sm:w-[270px]"
                : galleryUrls.length === 3
                ? "w-[240px] max-w-full grid-cols-2 sm:w-[270px]"
                : galleryUrls.length === 4
                ? "w-[240px] max-w-full grid-cols-2 sm:w-[270px]"
                : "w-[252px] max-w-full grid-cols-3 sm:w-[285px]"
            }`}
          >
            {galleryUrls.slice(0, 9).map((url, idx) => {
              const isThreeFirst = galleryUrls.length === 3 && idx === 0;
              const extraCount = galleryUrls.length - 9;
              return (
                <button
                  key={`${msg.id}-img-${idx}`}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightboxState({ urls: galleryUrls, index: idx });
                  }}
                  className={`group/photo relative overflow-hidden bg-zinc-900 focus:outline-none ${
                    isThreeFirst ? "col-span-2 aspect-[16/10]" : "aspect-square"
                  }`}
                >
                  <img
                    src={url}
                    alt={`Photo ${idx + 1}`}
                    loading="lazy"
                    className="h-full w-full object-cover transition duration-200 group-hover/photo:scale-105"
                  />
                  {idx === 8 && extraCount > 0 && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-base font-bold text-white">
                      +{extraCount}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* 單張圖片（點擊開啟全螢幕燈箱） */}
        {msg.file_url && isImage && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxState({ urls: [msg.file_url!], index: 0 });
            }}
            className="block overflow-hidden rounded-[18px] focus:outline-none"
          >
            <img
              src={msg.file_url}
              alt={msg.file_name || "Image"}
              className="max-h-64 w-auto rounded-[18px] object-contain"
            />
          </button>
        )}

        {msg.file_url && isVideo && (
          <video
            src={msg.file_url}
            controls
            playsInline
            preload="metadata"
            className="max-h-64 w-full rounded-[18px] bg-black"
          />
        )}

        {msg.file_url && isAudio && (
          <div className="space-y-1">
            <p className="truncate text-xs opacity-85">
              {msg.file_name || "Audio"}
            </p>
            <audio src={msg.file_url} controls className="h-9 max-w-[230px]" />
          </div>
        )}

        {msg.file_url &&
          !isGallery &&
          !isImage &&
          !isVideo &&
          !isAudio && (
            <a
              href={msg.file_url}
              target="_blank"
              rel="noopener noreferrer"
              download={msg.file_name || true}
              onClick={(e) => e.stopPropagation()}
              className={`flex items-center gap-2.5 rounded-xl p-2.5 transition ${
                isMine
                  ? "bg-black/20 text-white hover:bg-black/30"
                  : "bg-zinc-900/90 text-zinc-200 hover:bg-zinc-800"
              }`}
            >
              <FileText className="h-6 w-6 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium">
                  {msg.file_name || "File"}
                </p>
                {msg.file_size && (
                  <p className="text-[11px] opacity-70">
                    {formatFileSize(msg.file_size)}
                  </p>
                )}
              </div>
              <Download className="h-4 w-4 shrink-0" />
            </a>
          )}

        {msg.content && (
          <p
            className={`whitespace-pre-wrap break-words leading-[1.45] ${
              msg.file_url ? "mt-2 px-0.5" : ""
            }`}
          >
            {msg.content}
          </p>
        )}

        {translatingId === msg.id && (
          <p className="mt-1.5 border-t border-white/15 pt-1 text-xs italic opacity-80">
            {t.translatingText}
          </p>
        )}

        {translations[msg.id] && (
          <div className="mt-1.5 border-t border-white/15 pt-1.5 text-xs leading-relaxed opacity-95">
            <span className="mr-1 inline-block rounded bg-black/25 px-1.5 py-0.5 text-[10px]">
              譯
            </span>
            {translations[msg.id]}
          </div>
        )}

        {/* 雙擊愛心中央彈跳特效 */}
        {heartBurstMsgId === msg.id && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/15">
            <span className="animate-ping text-4xl drop-shadow-lg">❤️</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="relative flex h-full w-full min-w-0 flex-col overflow-hidden bg-[#09090b]">
      {/* 聊天室專屬自訂背景圖層 */}
      <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
        {wallpaper.type === "image" && wallpaper.imageUrl ? (
          <>
            <img
              src={wallpaper.imageUrl}
              alt="Chat Wallpaper"
              className={`h-full w-full object-cover transition-all duration-300 ${
                wallpaper.blur ? "scale-105 blur-md" : ""
              }`}
            />
            <div
              style={{
                backgroundColor: `rgba(9, 9, 11, ${wallpaper.dimOpacity})`,
              }}
              className="absolute inset-0 transition-colors duration-200"
            />
          </>
        ) : (
          <div
            style={{ background: activePreset.background }}
            className="h-full w-full transition-all duration-300"
          />
        )}
      </div>

      {/* 心情拉炮漂浮特效 */}
      {confettiEmojis.length > 0 && (
        <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
          {confettiEmojis.map((item) => (
            <span
              key={item.id}
              style={{
                left: `${item.left}%`,
                animationDelay: `${item.delay}s`,
              }}
              className="absolute bottom-24 animate-bounce text-3xl drop-shadow-lg"
            >
              {item.emoji}
            </span>
          ))}
        </div>
      )}

      {/* 頂部提示 Toast */}
      {toastText && (
        <div className="pointer-events-none fixed left-1/2 top-16 z-50 -translate-x-1/2 rounded-full border border-white/15 bg-[#26262a]/95 px-4 py-1.5 text-xs font-medium text-white shadow-xl backdrop-blur-md">
          {toastText}
        </div>
      )}

      {/* IG 風格頂部毛玻璃導覽列 */}
      <header className="relative z-10 flex min-w-0 items-center justify-between border-b border-white/[0.08] bg-[#101014]/75 px-3 py-2.5 backdrop-blur-xl sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            className="shrink-0 rounded-full p-1.5 text-zinc-300 transition hover:bg-white/10 hover:text-white md:hidden"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="relative shrink-0">
            <Avatar
              username={receiver.username}
              avatarUrl={receiver.avatar_url}
              size="md"
              ring
            />
            <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#101014] bg-emerald-500" />
          </div>

          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-semibold tracking-tight text-white">
              {receiver.username}
            </h2>
            {isPeerTyping ? (
              <p className="animate-pulse truncate text-[11px] font-medium text-indigo-300">
                {t.typingStatus}
              </p>
            ) : (
              <p className="truncate text-[11px] text-zinc-400">
                {t.chatSubHint}
              </p>
            )}
          </div>
        </div>

        {/* 右上角聊天室背景主題按鈕 */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setShowWallpaperModal(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/15 hover:text-white"
            title="自訂聊天室背景"
          >
            <Palette className="h-3.5 w-3.5 text-indigo-300" />
            <span className="hidden sm:inline">聊天室背景</span>
          </button>
        </div>
      </header>

      {/* 已置頂訊息橫幅 */}
      {pinnedMessage && (
        <div className="relative z-10 flex min-w-0 items-center justify-between border-b border-white/[0.08] bg-[#141419]/80 px-3 py-2 text-xs backdrop-blur-md sm:px-4">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Pin className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold text-indigo-400">
                {t.pinnedBanner}
              </p>
              <p className="truncate text-zinc-200">
                {getReplySummary(pinnedMessage)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleTogglePin(pinnedMessage)}
            className="shrink-0 rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
            title={t.menuUnpin}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 訊息捲動區 */}
      <div className="relative z-10 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-3 py-3 sm:px-4">
        {visibleMessages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center px-2 text-center">
            <div className="mb-3">
              <Avatar
                username={receiver.username}
                avatarUrl={receiver.avatar_url}
                size="lg"
                ring
              />
            </div>
            <p className="text-base font-semibold text-white">
              {receiver.username}
            </p>
            <p className="mt-1 text-xs text-zinc-400">{t.chatSubHint}</p>
          </div>
        )}

        {visibleMessages.map((msg, index) => {
          const isMine = msg.sender_id === currentUser.id;
          const prevMsg = index > 0 ? visibleMessages[index - 1] : null;
          const nextMsg =
            index < visibleMessages.length - 1
              ? visibleMessages[index + 1]
              : null;

          const msgTime = new Date(msg.created_at).getTime();
          const prevTime = prevMsg
            ? new Date(prevMsg.created_at).getTime()
            : 0;
          const nextTime = nextMsg
            ? new Date(nextMsg.created_at).getTime()
            : 0;

          const showTimeDivider =
            !prevMsg || msgTime - prevTime >= DIVIDER_TIME_GAP_MS;

          const isSameSenderAsPrev =
            Boolean(prevMsg) &&
            !prevMsg?.is_unsent &&
            !msg.is_unsent &&
            prevMsg?.sender_id === msg.sender_id &&
            msgTime - prevTime < GROUP_TIME_GAP_MS;

          const isSameSenderAsNext =
            Boolean(nextMsg) &&
            !nextMsg?.is_unsent &&
            !msg.is_unsent &&
            nextMsg?.sender_id === msg.sender_id &&
            nextTime - msgTime < GROUP_TIME_GAP_MS;

          const isAnySticker =
            msg.file_type === "sticker/builtin" ||
            msg.file_type === "sticker/image";

          const isBeingSwiped = swipingMsgId === msg.id;
          const currentOffset = isBeingSwiped ? swipeOffset : 0;
          const swipeProgress = Math.min(
            1,
            Math.abs(currentOffset) / Math.abs(SWIPE_TRIGGER_THRESHOLD)
          );
          const isSwipeTriggered = currentOffset <= SWIPE_TRIGGER_THRESHOLD;

          const showReadReceipt = isMine && msg.id === lastReadOutgoingId;
          const showDeliveredReceipt =
            isMine &&
            !msg.is_unsent &&
            !msg.read_at &&
            lastOverallMessage?.id === msg.id;

          if (msg.is_unsent) {
            return (
              <div key={msg.id} className="mt-3">
                {showTimeDivider && (
                  <div className="my-3 text-center">
                    <span className="rounded-full bg-black/35 px-2.5 py-0.5 text-[11px] font-medium text-zinc-400 backdrop-blur-sm">
                      {formatSessionDivider(msg.created_at)}
                    </span>
                  </div>
                )}
                <div
                  className={`flex items-center gap-2 ${
                    isMine ? "justify-end" : "justify-start"
                  }`}
                >
                  <div className="rounded-full border border-dashed border-white/15 bg-black/35 px-3.5 py-1.5 text-xs italic text-zinc-400 backdrop-blur-sm">
                    {isMine
                      ? t.unsentByMe
                      : `${receiver.username} ${t.unsentByPeer}`}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteForMe(msg)}
                    className="rounded-full p-1 text-zinc-500 hover:bg-white/10 hover:text-zinc-200"
                    title={t.menuDeleteForMe}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          }

          return (
            <div
              key={msg.id}
              onTouchStart={(e) => handleSwipeTouchStart(msg, e)}
              onTouchMove={(e) => handleSwipeTouchMove(msg, e)}
              onTouchEnd={() => handleSwipeTouchEnd(msg)}
              onTouchCancel={() => handleSwipeTouchEnd(msg)}
              className={`relative flex w-full min-w-0 flex-col ${
                isSameSenderAsPrev ? "mt-0.5" : "mt-3"
              }`}
            >
              {/* IG 置中時段分隔標籤 */}
              {showTimeDivider && (
                <div className="my-2.5 text-center">
                  <span className="rounded-full bg-black/35 px-2.5 py-0.5 text-[11px] font-medium text-zinc-300/80 backdrop-blur-sm">
                    {formatSessionDivider(msg.created_at)}
                  </span>
                </div>
              )}

              {/* 左滑回覆浮現指示圖示 */}
              {isBeingSwiped && currentOffset < -6 && (
                <div
                  style={{
                    opacity: swipeProgress,
                    transform: `translateY(-50%) scale(${
                      0.75 + swipeProgress * 0.3
                    })`,
                  }}
                  className={`pointer-events-none absolute right-1 top-1/2 z-10 flex h-8 w-8 items-center justify-center rounded-full border shadow-lg transition-colors ${
                    isSwipeTriggered
                      ? "border-indigo-400 bg-indigo-600 text-white"
                      : "border-zinc-700 bg-zinc-900 text-zinc-300"
                  }`}
                >
                  <CornerUpLeft className="h-4 w-4" />
                </div>
              )}

              {/* 可左滑位移的訊息列容器 */}
              <div
                style={{
                  transform: `translateX(${currentOffset}px)`,
                }}
                className={`group relative flex min-w-0 flex-col ${
                  isMine ? "items-end" : "items-start"
                } ${
                  isBeingSwiped
                    ? "transition-none"
                    : "transition-transform duration-200 ease-out"
                }`}
              >
                {msg.reply_preview && (
                  <div
                    className={`mb-1 max-w-[75%] truncate rounded-2xl border-l-2 border-indigo-400 bg-black/45 px-2.5 py-1 text-[11px] text-zinc-300 backdrop-blur-sm ${
                      isMine ? "mr-1" : "ml-9"
                    }`}
                  >
                    {msg.reply_preview}
                  </div>
                )}

                <div
                  className={`flex max-w-[85%] items-end gap-2 ${
                    isMine ? "flex-row-reverse" : "flex-row"
                  }`}
                >
                  {/* 對方連續訊息底部顯示迷你頭像（IG 經典對齊） */}
                  {!isMine && (
                    <div className="w-7 shrink-0">
                      {!isSameSenderAsNext && (
                        <Avatar
                          username={receiver.username}
                          avatarUrl={receiver.avatar_url}
                          size="xs"
                        />
                      )}
                    </div>
                  )}

                  {/* 可長按 / 雙擊 / 右鍵開啟 IG 選單的訊息區塊 */}
                  <div
                    onPointerDown={() => handleMessagePointerDown(msg)}
                    onPointerUp={cancelMessagePressTimer}
                    onPointerLeave={cancelMessagePressTimer}
                    onPointerCancel={cancelMessagePressTimer}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      cancelMessagePressTimer();
                      openMessageOverlay(msg);
                    }}
                    onDoubleClick={() => handleDoubleTapHeart(msg)}
                    className="relative min-w-0 cursor-pointer select-none"
                  >
                    {renderMessageContentBody(
                      msg,
                      isMine,
                      isSameSenderAsPrev,
                      isSameSenderAsNext
                    )}

                    {/* 心情回應徽章 */}
                    {msg.reaction && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          triggerReactionWithConfetti(msg, msg.reaction!);
                        }}
                        className={`absolute -bottom-2.5 z-10 ${
                          isMine ? "left-2" : "right-2"
                        } flex h-6 min-w-[24px] items-center justify-center rounded-full border border-white/15 bg-[#1e1e24] px-1.5 text-xs shadow-md`}
                      >
                        {msg.reaction}
                      </button>
                    )}
                  </div>

                  {/* 快捷功能按鈕 */}
                  <div className="flex shrink-0 items-center self-center opacity-50 transition sm:opacity-0 sm:group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => openMessageOverlay(msg)}
                      className="rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
                      title={t.menuMore}
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* 群組最後一則顯示精簡時間與已讀狀態 */}
                {(!isSameSenderAsNext ||
                  showReadReceipt ||
                  showDeliveredReceipt ||
                  isAnySticker) && (
                  <div
                    className={`flex items-center gap-1.5 text-[10px] ${
                      msg.reaction ? "mt-3" : "mt-1"
                    } ${isMine ? "pr-1" : "pl-9"}`}
                  >
                    {!isSameSenderAsNext && (
                      <span className="text-zinc-400/80">
                        {new Date(msg.created_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    )}
                    {(showReadReceipt || showDeliveredReceipt) && (
                      <span
                        className={`font-medium ${
                          showReadReceipt ? "text-zinc-300" : "text-zinc-500"
                        }`}
                      >
                        {showReadReceipt
                          ? `· ${t.readStatus}${
                              msg.read_at
                                ? ` ${new Date(msg.read_at).toLocaleTimeString(
                                    [],
                                    {
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    }
                                  )}`
                                : ""
                            }`
                          : `· ${t.deliveredStatus}`}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {isPeerTyping && (
          <div className="mt-3 flex items-end gap-2">
            <Avatar
              username={receiver.username}
              avatarUrl={receiver.avatar_url}
              size="xs"
            />
            <div className="flex items-center gap-1 rounded-[20px] rounded-bl-[6px] border border-white/10 bg-[#202026]/90 px-3.5 py-2.5 backdrop-blur-md">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.3s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.15s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400" />
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {uploadError && (
        <div className="relative z-10 border-t border-rose-900/60 bg-rose-950/80 px-3 py-2 text-xs text-rose-200 backdrop-blur-md sm:px-4">
          {uploadError}
        </div>
      )}

      {/* 引用回覆預覽條 */}
      {replyTarget && (
        <div className="relative z-10 flex min-w-0 items-center justify-between border-t border-white/10 bg-[#121217]/90 px-3 py-2 text-xs backdrop-blur-xl sm:px-4">
          <div className="min-w-0 flex-1 border-l-2 border-indigo-400 pl-2.5">
            <p className="font-medium text-indigo-300">
              {t.replyingTo}{" "}
              {replyTarget.sender_id === currentUser.id
                ? t.yourself
                : receiver.username}
            </p>
            <p className="truncate text-zinc-400">
              {getReplySummary(replyTarget)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setReplyTarget(null)}
            className="shrink-0 rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 多圖／多檔橫向縮圖預覽列 */}
      {pendingAttachments.length > 0 && (
        <div className="relative z-10 border-t border-white/10 bg-[#121217]/90 px-3 py-2.5 backdrop-blur-xl sm:px-4">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-medium text-zinc-300">
              已選取 {pendingAttachments.length} 個項目（最多 {MAX_BATCH_IMAGES}{" "}
              個）
            </span>
            <button
              type="button"
              onClick={clearAllPendingAttachments}
              className="text-[11px] text-zinc-400 hover:text-rose-400"
            >
              全部清除
            </button>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {pendingAttachments.map((item) => (
              <div
                key={item.id}
                className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-zinc-900"
              >
                {item.previewUrl && item.isImage ? (
                  <img
                    src={item.previewUrl}
                    alt={item.file.name}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center p-1 text-center text-indigo-300">
                    <FileText className="h-5 w-5" />
                    <span className="mt-0.5 w-full truncate text-[9px] text-zinc-400">
                      {item.file.name}
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => removePendingAttachment(item.id)}
                  className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/75 text-white transition hover:bg-rose-600"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}

            {pendingAttachments.length < MAX_BATCH_IMAGES && (
              <button
                type="button"
                onClick={() => mediaInputRef.current?.click()}
                className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl border border-dashed border-white/20 bg-white/[0.04] text-zinc-300 transition hover:border-indigo-400 hover:text-white"
                title="繼續加入圖片"
              >
                <Plus className="h-5 w-5" />
                <span className="mt-0.5 text-[10px]">加圖</span>
              </button>
            )}
          </div>
        </div>
      )}

      {showStickerPicker && (
        <div className="relative z-10">
          <StickerPicker
            userId={currentUser.id}
            disabled={sending}
            onSelectBuiltin={handleSendBuiltinSticker}
            onSelectCustom={handleSendCustomSticker}
            onClose={() => setShowStickerPicker(false)}
          />
        </div>
      )}

      {/* IG 膠囊型底部輸入列 */}
      <form
        onSubmit={handleSend}
        className="relative z-10 w-full min-w-0 bg-gradient-to-t from-black/70 via-black/40 to-transparent px-2 py-2.5 sm:px-3.5"
      >
        {/* 1. 直接開啟手機相機拍照 */}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFilePick}
          className="hidden"
        />
        {/* 2. 開啟相簿多選圖片／GIF／影片 */}
        <input
          ref={mediaInputRef}
          type="file"
          multiple
          accept="image/*,image/gif,image/webp,video/*"
          onChange={handleFilePick}
          className="hidden"
        />
        {/* 3. 直接開啟手機 Files（檔案）並支援多選 */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="application/*,text/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.rar,.7z,.pages,.numbers,.key"
          onChange={handleFilePick}
          className="hidden"
        />

        <div className="flex w-full min-w-0 items-center gap-1 rounded-full border border-white/15 bg-[#18181f]/90 px-2 py-1.5 shadow-xl backdrop-blur-xl sm:gap-1.5">
          {/* 左下角：直接開啟相機拍照 */}
          <button
            type="button"
            onClick={() => cameraInputRef.current?.click()}
            disabled={sending}
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr ${activePreset.outgoingBubble} text-white shadow transition hover:brightness-110 disabled:opacity-40`}
            title="開啟相機拍照"
          >
            <Camera className="h-4 w-4" />
          </button>

          <input
            ref={textInputRef}
            type="text"
            value={text}
            onChange={(e) => handleTextChange(e.target.value)}
            onPaste={handleInputPaste}
            placeholder={
              pendingAttachments.length > 0
                ? t.captionPlaceholder
                : t.inputPlaceholder
            }
            disabled={sending}
            className="min-w-0 flex-1 bg-transparent px-1.5 py-1 text-base text-white placeholder-zinc-400 outline-none disabled:opacity-50 sm:px-2 sm:text-sm"
          />

          {/* 右下角檔案圖示左邊：相簿多選圖片按鈕 */}
          <button
            type="button"
            onClick={() => mediaInputRef.current?.click()}
            disabled={sending}
            className="shrink-0 rounded-full p-1.5 text-zinc-300 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
            title="選擇單張或多張圖片"
          >
            <ImageIcon className="h-4 w-4" />
          </button>

          {/* 右下角：直接開啟手機 Files（檔案）多選 */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={sending}
            className="shrink-0 rounded-full p-1.5 text-zinc-300 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
            title="開啟手機檔案（支援多選）"
          >
            <Paperclip className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowStickerPicker((prev) => !prev)}
            disabled={sending}
            className={`shrink-0 rounded-full p-1.5 transition disabled:opacity-40 ${
              showStickerPicker
                ? "bg-indigo-500/25 text-indigo-300"
                : "text-zinc-300 hover:bg-white/10 hover:text-white"
            }`}
            title="貼圖與 GIF"
          >
            <Smile className="h-4 w-4" />
          </button>

          {(text.trim() || pendingAttachments.length > 0) && (
            <button
              type="submit"
              disabled={sending}
              className={`flex h-8 shrink-0 items-center justify-center gap-1 rounded-full bg-gradient-to-r ${activePreset.outgoingBubble} px-3 text-xs font-semibold text-white shadow transition hover:brightness-110 disabled:opacity-40 sm:px-3.5`}
            >
              {sending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <>
                  <span>傳送</span>
                  <Send className="h-3 w-3" />
                </>
              )}
            </button>
          )}
        </div>
      </form>

      {/* 自訂此聊天室背景設定彈窗 */}
      {showWallpaperModal && (
        <div
          onClick={() => setShowWallpaperModal(false)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl border border-zinc-800 bg-[#16161c] p-5 shadow-2xl sm:rounded-3xl"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-zinc-700 sm:hidden" />

            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">
                    自訂聊天室背景
                  </h3>
                  <p className="text-xs text-zinc-400">
                    僅套用於與「{receiver.username}」的對話
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowWallpaperModal(false)}
                className="rounded-full p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="max-h-[72dvh] space-y-4 overflow-y-auto pr-0.5">
              {/* 從相簿上傳自訂圖片 */}
              <div>
                <input
                  ref={wallpaperInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleWallpaperFilePick}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingWallpaper}
                  onClick={() => wallpaperInputRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-indigo-500/40 bg-indigo-500/15 py-3 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/25 disabled:opacity-50"
                >
                  {uploadingWallpaper ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ImagePlus className="h-4 w-4" />
                  )}
                  <span>
                    {uploadingWallpaper
                      ? "正在套用背景圖片..."
                      : "從相簿選擇自訂背景圖片"}
                  </span>
                </button>
              </div>

              {/* 若使用圖片背景，提供暗度與模糊微調 */}
              {wallpaper.type === "image" && wallpaper.imageUrl && (
                <div className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-200">
                        背景遮罩暗度（提升文字清晰度）
                      </span>
                      <span className="text-zinc-400">
                        {Math.round(wallpaper.dimOpacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={0.8}
                      step={0.05}
                      value={wallpaper.dimOpacity}
                      onChange={(e) =>
                        saveWallpaperConfig({
                          ...wallpaper,
                          dimOpacity: parseFloat(e.target.value),
                        })
                      }
                      className="w-full accent-indigo-500"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-zinc-200">
                      背景柔焦模糊效果
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        saveWallpaperConfig({
                          ...wallpaper,
                          blur: !wallpaper.blur,
                        })
                      }
                      className={`relative h-6 w-11 rounded-full transition ${
                        wallpaper.blur ? "bg-indigo-600" : "bg-zinc-700"
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition ${
                          wallpaper.blur ? "left-5" : "left-0.5"
                        }`}
                      />
                    </button>
                  </div>
                </div>
              )}

              {/* 內建 IG 質感漸層主題 */}
              <div>
                <p className="mb-2 text-xs font-semibold text-zinc-300">
                  IG 質感漸層主題
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {WALLPAPER_PRESETS.map((preset) => {
                    const isSelected =
                      wallpaper.type !== "image" &&
                      wallpaper.presetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          saveWallpaperConfig({
                            type:
                              preset.id === "default" ? "default" : "preset",
                            presetId: preset.id,
                            dimOpacity: wallpaper.dimOpacity,
                            blur: false,
                          })
                        }
                        className={`flex items-center justify-between rounded-2xl border p-2.5 text-left transition ${
                          isSelected
                            ? "border-indigo-500 bg-indigo-500/15 text-white"
                            : "border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:border-zinc-700"
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`h-7 w-7 shrink-0 rounded-full border border-white/20 ${preset.swatch}`}
                          />
                          <span className="text-xs font-medium">
                            {preset.name}
                          </span>
                        </div>
                        {isSelected && (
                          <Check className="h-4 w-4 shrink-0 text-indigo-400" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 重設回預設 */}
              {wallpaper.type !== "default" && (
                <button
                  type="button"
                  onClick={() => saveWallpaperConfig(DEFAULT_WALLPAPER)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 py-2.5 text-xs font-medium text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
                >
                  恢復預設純黑背景
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 全螢幕圖片燈箱預覽器（支援多圖左右切換與下載） */}
      {lightboxState && (
        <div
          onClick={() => setLightboxState(null)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-black/92 p-4 backdrop-blur-md"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-3xl items-center justify-between text-white"
          >
            <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-medium">
              {lightboxState.index + 1} / {lightboxState.urls.length}
            </span>

            <div className="flex items-center gap-2">
              <a
                href={lightboxState.urls[lightboxState.index]}
                download
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
                title="開啟／下載原圖"
              >
                <Download className="h-4 w-4" />
              </a>
              <button
                type="button"
                onClick={() => setLightboxState(null)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[78dvh] w-full max-w-4xl flex-1 items-center justify-center"
          >
            {lightboxState.urls.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setLightboxState((prev) =>
                    prev
                      ? {
                          ...prev,
                          index:
                            (prev.index - 1 + prev.urls.length) %
                            prev.urls.length,
                        }
                      : null
                  )
                }
                className="absolute left-1 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur hover:bg-black/80"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
            )}

            <img
              src={lightboxState.urls[lightboxState.index]}
              alt="Full Preview"
              className="max-h-[76dvh] max-w-full rounded-2xl object-contain shadow-2xl"
            />

            {lightboxState.urls.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setLightboxState((prev) =>
                    prev
                      ? {
                          ...prev,
                          index: (prev.index + 1) % prev.urls.length,
                        }
                      : null
                  )
                }
                className="absolute right-1 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur hover:bg-black/80"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            )}
          </div>

          {/* 底部多圖縮圖導覽列 */}
          {lightboxState.urls.length > 1 ? (
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-w-full items-center gap-2 overflow-x-auto rounded-2xl bg-white/10 p-2 backdrop-blur-md"
            >
              {lightboxState.urls.map((url, idx) => (
                <button
                  key={`lb-thumb-${idx}`}
                  type="button"
                  onClick={() =>
                    setLightboxState((prev) =>
                      prev ? { ...prev, index: idx } : null
                    )
                  }
                  className={`h-12 w-12 shrink-0 overflow-hidden rounded-xl border-2 transition ${
                    lightboxState.index === idx
                      ? "border-indigo-400 scale-105"
                      : "border-transparent opacity-60 hover:opacity-100"
                  }`}
                >
                  <img
                    src={url}
                    alt={`Thumb ${idx + 1}`}
                    className="h-full w-full object-cover"
                  />
                </button>
              ))}
            </div>
          ) : (
            <div className="h-2" />
          )}
        </div>
      )}

      {/* IG 風格長按訊息全螢幕毛玻璃覆蓋選單 */}
      {overlayMsg && (
        <div
          onClick={closeOverlay}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/75 px-5 backdrop-blur-md"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-xs flex-col items-center"
          >
            {/* 頂部心情拉炮表情列 */}
            <div className="mb-3 w-full rounded-3xl border border-zinc-700/70 bg-[#26262a] px-3 py-2.5 shadow-2xl">
              <p className="mb-1.5 text-center text-[11px] font-medium text-zinc-400">
                {t.confettiHint}
              </p>
              <div className="flex items-center justify-between gap-1">
                {PRIMARY_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() =>
                      triggerReactionWithConfetti(overlayMsg, emoji)
                    }
                    className={`flex h-9 w-9 items-center justify-center rounded-full text-2xl transition hover:scale-125 active:scale-95 ${
                      overlayMsg.reaction === emoji ? "bg-zinc-700" : ""
                    }`}
                  >
                    {emoji}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setShowExtraEmojis((prev) => !prev)}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-700/70 text-zinc-200 transition hover:bg-zinc-600"
                >
                  <Plus className="h-5 w-5" />
                </button>
              </div>

              {showExtraEmojis && (
                <div className="mt-2 flex items-center justify-between gap-1 border-t border-zinc-700/80 pt-2">
                  {EXTRA_REACTIONS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() =>
                        triggerReactionWithConfetti(overlayMsg, emoji)
                      }
                      className="flex h-9 w-9 items-center justify-center rounded-full text-2xl transition hover:scale-125"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 中央聚焦的訊息泡泡預覽 */}
            <div
              className={`mb-3 flex w-full ${
                overlayMsg.sender_id === currentUser.id
                  ? "justify-end"
                  : "justify-start"
              }`}
            >
              <div className="max-w-[85%] scale-[1.02] shadow-2xl">
                {renderMessageContentBody(
                  overlayMsg,
                  overlayMsg.sender_id === currentUser.id
                )}
              </div>
            </div>

            {/* 底部 IG 垂直功能選單卡片 */}
            <div
              className={`w-60 overflow-hidden rounded-2xl border border-zinc-700/70 bg-[#26262a] shadow-2xl ${
                overlayMsg.sender_id === currentUser.id
                  ? "self-end"
                  : "self-start"
              }`}
            >
              <div className="border-b border-zinc-700/70 px-4 py-2 text-xs font-medium text-zinc-400">
                {new Date(overlayMsg.created_at).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </div>

              {overlaySubMenu === "main" ? (
                <div className="divide-y divide-zinc-700/50 text-sm">
                  {/* 1. 回覆 */}
                  <button
                    type="button"
                    onClick={() => {
                      const target = overlayMsg;
                      closeOverlay();
                      activateReplyForMessage(target);
                    }}
                    className="flex w-full items-center gap-3.5 px-4 py-3 text-left text-zinc-100 transition hover:bg-zinc-700/60"
                  >
                    <CornerUpLeft className="h-4 w-4 text-zinc-300" />
                    <span>{t.menuReply}</span>
                  </button>

                  {/* 2. 轉寄 */}
                  <button
                    type="button"
                    onClick={() => {
                      setForwardTarget(overlayMsg);
                      closeOverlay();
                    }}
                    className="flex w-full items-center gap-3.5 px-4 py-3 text-left text-zinc-100 transition hover:bg-zinc-700/60"
                  >
                    <Send className="h-4 w-4 text-zinc-300" />
                    <span>{t.menuForward}</span>
                  </button>

                  {/* 3. 複製 */}
                  {overlayMsg.content &&
                    overlayMsg.file_type !== "sticker/builtin" && (
                      <button
                        type="button"
                        onClick={() => handleCopy(overlayMsg)}
                        className="flex w-full items-center gap-3.5 px-4 py-3 text-left text-zinc-100 transition hover:bg-zinc-700/60"
                      >
                        <Copy className="h-4 w-4 text-zinc-300" />
                        <span>{t.menuCopy}</span>
                      </button>
                    )}

                  {/* 4. 翻譯 */}
                  {overlayMsg.content &&
                    overlayMsg.file_type !== "sticker/builtin" && (
                      <button
                        type="button"
                        onClick={() => handleTranslate(overlayMsg)}
                        className="flex w-full items-center gap-3.5 px-4 py-3 text-left text-zinc-100 transition hover:bg-zinc-700/60"
                      >
                        <Languages className="h-4 w-4 text-zinc-300" />
                        <span>
                          {translations[overlayMsg.id]
                            ? t.menuHideTranslation
                            : t.menuTranslate}
                        </span>
                      </button>
                    )}

                  {/* 5. 置頂 */}
                  <button
                    type="button"
                    onClick={() => handleTogglePin(overlayMsg)}
                    className="flex w-full items-center gap-3.5 px-4 py-3 text-left text-zinc-100 transition hover:bg-zinc-700/60"
                  >
                    <Pin className="h-4 w-4 text-zinc-300" />
                    <span>
                      {pinnedMsgId === overlayMsg.id ? t.menuUnpin : t.menuPin}
                    </span>
                  </button>

                  {/* 6. 檢舉 */}
                  <button
                    type="button"
                    onClick={() => {
                      closeOverlay();
                      showToast(t.reportedToast);
                    }}
                    className="flex w-full items-center gap-3.5 px-4 py-3 text-left text-rose-400 transition hover:bg-zinc-700/60"
                  >
                    <AlertOctagon className="h-4 w-4 text-rose-400" />
                    <span>{t.menuReport}</span>
                  </button>

                  {/* 7. 更多 > */}
                  <button
                    type="button"
                    onClick={() => setOverlaySubMenu("more")}
                    className="flex w-full items-center justify-between px-4 py-3 text-left text-zinc-100 transition hover:bg-zinc-700/60"
                  >
                    <div className="flex items-center gap-3.5">
                      <MoreHorizontal className="h-4 w-4 text-zinc-300" />
                      <span>{t.menuMore}</span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-zinc-400" />
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-zinc-700/50 text-sm">
                  <button
                    type="button"
                    onClick={() => setOverlaySubMenu("main")}
                    className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-xs font-medium text-zinc-400 hover:bg-zinc-700/60"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span>{t.menuBack}</span>
                  </button>

                  {overlayMsg.sender_id === currentUser.id && (
                    <button
                      type="button"
                      onClick={() => handleUnsend(overlayMsg)}
                      className="flex w-full items-center gap-3 px-4 py-3 text-left text-amber-400 transition hover:bg-zinc-700/60"
                    >
                      <RotateCcw className="h-4 w-4" />
                      <span>{t.menuUnsend}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleDeleteForMe(overlayMsg)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left text-rose-400 transition hover:bg-zinc-700/60"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>{t.menuDeleteForMe}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 轉寄選擇好友彈窗 */}
      {forwardTarget && (
        <div
          onClick={() => setForwardTarget(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl border border-zinc-800 bg-[#18181d] p-5 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-bold text-white">
                {t.forwardTitle}
              </h3>
              <button
                type="button"
                onClick={() => setForwardTarget(null)}
                className="rounded-full p-1 text-zinc-400 hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-64 space-y-1.5 overflow-y-auto">
              {friends.map((friend) => (
                <div
                  key={friend.id}
                  className="flex items-center justify-between rounded-2xl border border-zinc-800/80 bg-zinc-900/70 px-3 py-2.5"
                >
                  <div className="flex items-center gap-2.5">
                    <Avatar
                      username={friend.username}
                      avatarUrl={friend.avatar_url}
                      size="sm"
                    />
                    <span className="text-sm font-medium text-zinc-100">
                      {friend.username}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(forwardingToId)}
                    onClick={() => handleForwardToFriend(friend)}
                    className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                  >
                    {forwardingToId === friend.id ? "..." : t.messageBtn}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
