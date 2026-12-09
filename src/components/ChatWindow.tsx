"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  BookmarkPlus,
  Calendar,
  Camera,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Heart,
  Image as ImageIcon,
  Languages,
  Loader2,
  MoreHorizontal,
  Pin,
  PinOff,
  Plus,
  Reply,
  Search,
  Send,
  Smile,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { AppSettings, playSendChime } from "@/lib/settings";
import { saveExistingGifToAccount } from "@/lib/userStickers";
import { boostProMotionFrame } from "@/lib/frameRate";
import { Message, Profile } from "@/types/chat";
import Avatar from "@/components/Avatar";

const StickerGifPicker = dynamic(
  () => import("@/components/StickerGifPicker"),
  { ssr: false }
);

type ReactionMap = Record<string, string[]>;

type ChatMessage = Message & {
  reply_to_id?: string | null;
  reactions?: ReactionMap | null;
};

interface ChatWindowProps {
  currentUser: Profile;
  receiver: Profile;
  friends: Profile[];
  settings: AppSettings;
  isReceiverOnline?: boolean;
  onBack: () => void;
  onMessagesRead?: (friendId: string) => void;
  onMessageSent?: (msg: Message) => void;
}

interface ConfettiParticle {
  id: number;
  emoji: string;
  left: number;
  delay: number;
  duration: number;
  size: number;
}

const IG_PRIMARY_REACTIONS = ["❤️", "😂", "😮", "😢", "😡", "👍"];
const IG_EXTRA_REACTIONS = ["🔥", "🎉", "🥳", "😍", "🙏", "👌", "💯", "😭"];
const CHAT_CACHE_PREFIX = "mini_msg_room_v1_";

const roomMemoryCache = new Map<string, ChatMessage[]>();

function readRoomCache(roomKey: string): ChatMessage[] | null {
  const mem = roomMemoryCache.get(roomKey);
  if (mem) return mem;
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`${CHAT_CACHE_PREFIX}${roomKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ChatMessage[];
    if (Array.isArray(parsed)) {
      roomMemoryCache.set(roomKey, parsed);
      return parsed;
    }
  } catch {
    // 忽略儲存限制
  }
  return null;
}

function writeRoomCache(roomKey: string, list: ChatMessage[]) {
  const trimmed = list.slice(-80);
  roomMemoryCache.set(roomKey, trimmed);
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      `${CHAT_CACHE_PREFIX}${roomKey}`,
      JSON.stringify(trimmed)
    );
  } catch {
    // 忽略儲存限制
  }
}

const NO_SELECT_STYLE: React.CSSProperties = {
  userSelect: "none",
  WebkitUserSelect: "none",
  WebkitTouchCallout: "none",
};

const ALLOW_SELECT_STYLE: React.CSSProperties = {
  userSelect: "text",
  WebkitUserSelect: "text",
  WebkitTouchCallout: "default",
};

function isDeletedForUser(deletedBy: unknown, userId: string): boolean {
  return Array.isArray(deletedBy) && deletedBy.includes(userId);
}

function normalizeReactions(raw: unknown): ReactionMap {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: ReactionMap = {};
  for (const [emoji, users] of Object.entries(
    raw as Record<string, unknown>
  )) {
    if (Array.isArray(users)) {
      const validUsers = users.filter(
        (u): u is string => typeof u === "string" && Boolean(u)
      );
      if (validUsers.length > 0) {
        result[emoji] = Array.from(new Set(validUsers));
      }
    }
  }
  return result;
}

function parseGalleryUrls(rawUrl?: string | null): string[] {
  if (!rawUrl) return [];
  try {
    const parsed = JSON.parse(rawUrl);
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (u): u is string => typeof u === "string" && Boolean(u)
      );
    }
  } catch {
    // 忽略非 JSON 格式
  }
  return [];
}

function summarizeMessage(msg?: ChatMessage | null): string {
  if (!msg) return "原始訊息";
  if (msg.is_unsent) return "已收回的訊息";
  if (msg.file_type === "sticker/builtin") {
    return `[貼圖] ${msg.file_name || ""}`.trim();
  }
  if (msg.file_type === "sticker/image" || msg.file_type === "image/gif") {
    return "[GIF 動態圖]";
  }
  if (msg.file_type === "image/gallery") {
    const urls = parseGalleryUrls(msg.file_url);
    return urls.length > 0 ? `[${urls.length} 張相片]` : "[多張相片]";
  }
  if (msg.file_type?.startsWith("image/")) return "[相片]";
  return msg.content?.trim() || "訊息";
}

function formatIgCenterTimestamp(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();

  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const startOfTarget = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  ).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86400000);

  const timeStr = date.toLocaleTimeString("zh-TW", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

  if (diffDays === 0) return timeStr;
  if (diffDays === 1) return `昨天 ${timeStr}`;
  if (diffDays < 7) {
    const weekdays = ["週日", "週一", "週二", "週三", "週四", "週五", "週六"];
    return `${weekdays[date.getDay()]} ${timeStr}`;
  }
  return `${date.getMonth() + 1}月${date.getDate()}日 ${timeStr}`;
}

function getMonthKey(isoString?: string): string | null {
  if (!isoString) return null;
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function formatMonthLabel(monthKey: string): string {
  const parts = monthKey.split("-");
  if (parts.length !== 2) return monthKey;
  return `${Number(parts[1])}月`;
}

function ChatMessagesSkeleton() {
  const rows = [
    { mine: false, width: "w-44", height: "h-10" },
    { mine: true, width: "w-56", height: "h-12" },
    { mine: false, width: "w-36", height: "h-10" },
    { mine: true, width: "w-60", height: "h-11" },
    { mine: false, width: "w-48", height: "h-14" },
    { mine: true, width: "w-40", height: "h-10" },
  ];

  return (
    <div className="space-y-3 py-2">
      {rows.map((item, idx) => (
        <div
          key={idx}
          style={{ "--stagger-index": idx } as React.CSSProperties}
          className={`jp-waterfall-item flex items-end gap-2 ${
            item.mine ? "justify-end" : "justify-start"
          }`}
        >
          {!item.mine && (
            <div className="jp-shimmer h-7 w-7 shrink-0 rounded-full border border-white/10" />
          )}
          <div
            className={`jp-shimmer jp-glass-card ${item.height} ${item.width} rounded-[22px]`}
          />
        </div>
      ))}
    </div>
  );
}

export default function ChatWindow({
  currentUser,
  receiver,
  friends,
  settings,
  isReceiverOnline = false,
  onBack,
  onMessagesRead,
  onMessageSent,
}: ChatWindowProps) {
  const roomKey = useMemo(
    () => [currentUser.id, receiver.id].sort().join("_"),
    [currentUser.id, receiver.id]
  );

  const [messages, setMessages] = useState<ChatMessage[]>(
    () => readRoomCache(roomKey) || []
  );
  const [loading, setLoading] = useState<boolean>(
    () => !readRoomCache(roomKey)
  );
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [, setSavedGifUrls] = useState<Record<string, boolean>>({});
  const [isReceiverTyping, setIsReceiverTyping] = useState(false);

  const [showInChatSearch, setShowInChatSearch] = useState(false);
  const [inChatQuery, setInChatQuery] = useState("");
  const [selectedChatMonth, setSelectedChatMonth] = useState<string>("all");

  const [pinnedMsgId, setPinnedMsgId] = useState<string | null>(null);
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [translatingId, setTranslatingId] = useState<string | null>(null);
  const [forwardingMsg, setForwardingMsg] = useState<ChatMessage | null>(null);
  const [forwardedToast, setForwardedToast] = useState<string | null>(null);

  const [selectingCopyMsg, setSelectingCopyMsg] = useState<ChatMessage | null>(
    null
  );
  const [selectedSnippet, setSelectedSnippet] = useState("");

  const [heartBurstMsgId, setHeartBurstMsgId] = useState<string | null>(null);
  const [confettiParticles, setConfettiParticles] = useState<
    ConfettiParticle[]
  >([]);
  const [localReactions, setLocalReactions] = useState<
    Record<string, ReactionMap>
  >({});
  const heartBurstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const emojiHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const emojiHoldFiredRef = useRef(false);
  const lastTapRef = useRef<{ id: string; time: number } | null>(null);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [lightbox, setLightbox] = useState<{
    urls: string[];
    index: number;
  } | null>(null);

  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);

  // 120fps 零重繪跟手左滑：全程由 requestAnimationFrame 直接驅動 GPU translate3d
  const rowContentRefs = useRef>(new Map());
  const replyIndicatorRefs = useRef>(new Map());
  const activeSwipeRef = useRef<{ id: string; offset: number } | null>(null);
  const swipeRafRef = useRef<number | null>(null);
  const touchStartRef = useRef<{
    id: string;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);

  const [contextMenuMsg, setContextMenuMsg] = useState<ChatMessage | null>(
    null
  );
  const [showMoreReactions, setShowMoreReactions] = useState(false);
  const [showMoreActions, setShowMoreActions] = useState(false);
  const [toastText, setToastText] = useState<string | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFiredRef = useRef(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const typingChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(
    null
  );
  const lastTypingSentRef = useRef<number>(0);

  const safeReceiverName = receiver?.username || "好友";
  const safeCurrentUserName = currentUser?.username || "我";
  const pinStorageKey = `mini_msg_pin_${roomKey}`;

  const fontSizeClass =
    settings?.fontSize === "sm"
      ? "text-[13px]"
      : settings?.fontSize === "lg"
      ? "text-[16px]"
      : "text-[15px]";

  const showToast = (msg: string) => {
    boostProMotionFrame(320);
    setToastText(msg);
    setTimeout(() => {
      setToastText((prev) => (prev === msg ? null : prev));
    }, 2200);
  };

  useEffect(() => {
    return () => {
      if (swipeRafRef.current !== null) {
        cancelAnimationFrame(swipeRafRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!selectingCopyMsg) {
      setSelectedSnippet("");
      return;
    }

    const handleSelectionChange = () => {
      if (typeof window === "undefined") return;
      const currentSel = window.getSelection()?.toString() || "";
      if (currentSel) {
        setSelectedSnippet(currentSel);
      }
    };

    document.addEventListener("selectionchange", handleSelectionChange);
    return () => {
      document.removeEventListener("selectionchange", handleSelectionChange);
    };
  }, [selectingCopyMsg]);

  useEffect(() => {
    try {
      const savedPin = window.localStorage.getItem(pinStorageKey);
      if (savedPin) setPinnedMsgId(savedPin);
    } catch {
      // 忽略本機儲存限制
    }
  }, [pinStorageKey]);

  const scrollToBottom = useCallback((instant = false) => {
    boostProMotionFrame(instant ? 180 : 380);
    requestAnimationFrame(() => {
      bottomRef.current?.scrollIntoView({
        behavior: instant ? "auto" : "smooth",
      });
    });
  }, []);

  const markIncomingAsRead = useCallback(async () => {
    const now = new Date().toISOString();
    await supabase
      .from("messages")
      .update({ read_at: now } as never)
      .eq("sender_id", receiver.id)
      .eq("receiver_id", currentUser.id)
      .is("read_at", null);

    onMessagesRead?.(receiver.id);
  }, [currentUser.id, receiver.id, onMessagesRead]);

  const loadMessages = useCallback(async () => {
    const cached = readRoomCache(roomKey);
    if (cached) {
      setMessages(cached);
      setLoading(false);
      scrollToBottom(true);
    } else {
      setLoading(true);
    }

    const [{ data }] = await Promise.all([
      supabase
        .from("messages")
        .select("*")
        .or(
          `and(sender_id.eq.${currentUser.id},receiver_id.eq.${receiver.id}),and(sender_id.eq.${receiver.id},receiver_id.eq.${currentUser.id})`
        )
        .order("created_at", { ascending: false })
        .limit(80),
      markIncomingAsRead(),
    ]);

    const list = ((data as ChatMessage[]) || [])
      .reverse()
      .filter(
        (m) => !m.is_unsent && !isDeletedForUser(m.deleted_by, currentUser.id)
      );

    setMessages(list);
    writeRoomCache(roomKey, list);
    setLoading(false);
    scrollToBottom(!cached);
  }, [
    roomKey,
    currentUser.id,
    receiver.id,
    scrollToBottom,
    markIncomingAsRead,
  ]);

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

  useEffect(() => {
    const roomIds = [currentUser.id, receiver.id].sort().join("-");
    let typingClearTimer: ReturnType<typeof setTimeout> | null = null;

    const chatRoomChannel = supabase
      .channel(`room-live-${roomIds}`)
      .on("broadcast", { event: "typing" }, (payload) => {
        if (payload.payload?.senderId === receiver.id) {
          setIsReceiverTyping(Boolean(payload.payload?.isTyping));
          if (typingClearTimer) clearTimeout(typingClearTimer);
          if (payload.payload?.isTyping) {
            typingClearTimer = setTimeout(() => {
              setIsReceiverTyping(false);
            }, 3500);
          }
        }
      })
      .subscribe();

    typingChannelRef.current = chatRoomChannel;

    const msgChannel = supabase
      .channel(`chat-${currentUser.id}-${receiver.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
        },
        async (payload) => {
          const msg = payload.new as ChatMessage;
          const isRelevant =
            (msg.sender_id === currentUser.id &&
              msg.receiver_id === receiver.id) ||
            (msg.sender_id === receiver.id &&
              msg.receiver_id === currentUser.id);

          if (
            !isRelevant ||
            msg.is_unsent ||
            isDeletedForUser(msg.deleted_by, currentUser.id)
          ) {
            return;
          }

          if (msg.sender_id === receiver.id) {
            setIsReceiverTyping(false);
          }

          setMessages((prev) => {
            const next = prev.some((m) => m.id === msg.id)
              ? prev
              : [...prev, msg];
            writeRoomCache(roomKey, next);
            return next;
          });
          scrollToBottom();

          if (msg.sender_id === receiver.id) {
            await markIncomingAsRead();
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
          const updated = payload.new as ChatMessage;
          if (
            updated.is_unsent ||
            isDeletedForUser(updated.deleted_by, currentUser.id)
          ) {
            setMessages((prev) => {
              const next = prev.filter((m) => m.id !== updated.id);
              writeRoomCache(roomKey, next);
              return next;
            });
            setPinnedMsgId((prev) => (prev === updated.id ? null : prev));
            setContextMenuMsg((prev) =>
              prev?.id === updated.id ? null : prev
            );
            return;
          }
          setMessages((prev) => {
            const next = prev.map((m) => (m.id === updated.id ? updated : m));
            writeRoomCache(roomKey, next);
            return next;
          });
        }
      )
      .subscribe();

    return () => {
      if (typingClearTimer) clearTimeout(typingClearTimer);
      typingChannelRef.current = null;
      supabase.removeChannel(chatRoomChannel);
      supabase.removeChannel(msgChannel);
    };
  }, [
    roomKey,
    currentUser.id,
    receiver.id,
    scrollToBottom,
    markIncomingAsRead,
  ]);

  const emitTypingStatus = (isTyping: boolean) => {
    const now = Date.now();
    if (isTyping && now - lastTypingSentRef.current < 1500) return;
    lastTypingSentRef.current = isTyping ? now : 0;

    typingChannelRef.current?.send({
      type: "broadcast",
      event: "typing",
      payload: {
        senderId: currentUser.id,
        isTyping,
      },
    });
  };

  const triggerEmojiConfetti = (emoji: string) => {
    boostProMotionFrame(1800);
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate([25, 40, 25]);
    }
    const items: ConfettiParticle[] = Array.from({ length: 24 }, (_, idx) => ({
      id: Date.now() + idx,
      emoji,
      left: Math.random() * 92 + 4,
      delay: Math.random() * 0.35,
      duration: 1.2 + Math.random() * 0.8,
      size: 20 + Math.floor(Math.random() * 16),
    }));
    setConfettiParticles(items);
    setTimeout(() => {
      setConfettiParticles([]);
    }, 2200);
  };

  const getMessageReactions = (msg: ChatMessage): ReactionMap => {
    if (localReactions[msg.id]) {
      return localReactions[msg.id];
    }
    return normalizeReactions(msg.reactions);
  };

  const handleToggleReaction = async (
    msg: ChatMessage,
    emoji: string,
    forceAddOnly = false
  ) => {
    boostProMotionFrame(300);
    const currentMap = getMessageReactions(msg);
    const existingUsers = currentMap[emoji] || [];
    const alreadyReacted = existingUsers.includes(currentUser.id);

    let nextUsers: string[];
    if (forceAddOnly) {
      nextUsers = alreadyReacted
        ? existingUsers
        : [...existingUsers, currentUser.id];
    } else {
      nextUsers = alreadyReacted
        ? existingUsers.filter((id) => id !== currentUser.id)
        : [...existingUsers, currentUser.id];
    }

    const nextMap: ReactionMap = { ...currentMap };
    if (nextUsers.length > 0) {
      nextMap[emoji] = nextUsers;
    } else {
      delete nextMap[emoji];
    }

    setLocalReactions((prev) => ({ ...prev, [msg.id]: nextMap }));
    setMessages((prev) => {
      const next = prev.map((m) =>
        m.id === msg.id ? { ...m, reactions: nextMap } : m
      );
      writeRoomCache(roomKey, next);
      return next;
    });

    await supabase
      .from("messages")
      .update({ reactions: nextMap } as never)
      .eq("id", msg.id);
  };

  const handleDoubleTapHeart = async (msg: ChatMessage) => {
    if (msg.is_unsent) return;
    boostProMotionFrame(650);

    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate([18, 30, 18]);
    }

    setHeartBurstMsgId(msg.id);
    if (heartBurstTimerRef.current) clearTimeout(heartBurstTimerRef.current);
    heartBurstTimerRef.current = setTimeout(() => {
      setHeartBurstMsgId((prev) => (prev === msg.id ? null : prev));
    }, 750);

    await handleToggleReaction(msg, "❤️", true);
  };

  const openContextMenuFor = (msg: ChatMessage) => {
    boostProMotionFrame(380);
    if (typeof window !== "undefined") {
      window.getSelection()?.removeAllRanges();
    }
    setShowMoreReactions(false);
    setShowMoreActions(false);
    setContextMenuMsg(msg);
  };

  const triggerReplyTo = (msg: ChatMessage) => {
    boostProMotionFrame(320);
    setReplyingTo(msg);
    setContextMenuMsg(null);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  };

  const insertMessageToTarget = async (
    targetReceiverId: string,
    payload: {
      content?: string | null;
      file_url?: string | null;
      file_type?: string | null;
      file_name?: string | null;
      reply_to_id?: string | null;
    }
  ) => {
    const baseRow = {
      sender_id: currentUser.id,
      receiver_id: targetReceiverId,
      content: payload.content ?? null,
      file_url: payload.file_url ?? null,
      file_type: payload.file_type ?? null,
      file_name: payload.file_name ?? null,
    };

    const insertPayload = payload.reply_to_id
      ? { ...baseRow, reply_to_id: payload.reply_to_id }
      : baseRow;

    let { data, error } = await supabase
      .from("messages")
      .insert(insertPayload as never)
      .select("*")
      .single();

    if (error && payload.reply_to_id) {
      const target = messages.find((m) => m.id === payload.reply_to_id);
      const quoteText = target ? `「${summarizeMessage(target)}」\n` : "";
      const fallbackRes = await supabase
        .from("messages")
        .insert({
          ...baseRow,
          content: baseRow.content
            ? `${quoteText}${baseRow.content}`
            : baseRow.content,
        } as never)
        .select("*")
        .single();
      data = fallbackRes.data;
      error = fallbackRes.error;
    }

    if (!error && data) {
      const sent = data as ChatMessage;
      if (targetReceiverId === receiver.id) {
        setMessages((prev) => {
          const next = prev.some((m) => m.id === sent.id)
            ? prev
            : [...prev, sent];
          writeRoomCache(roomKey, next);
          return next;
        });
        scrollToBottom();
      }
      if (settings?.sendSoundEnabled) {
        playSendChime();
      }
      onMessageSent?.(sent);

      fetch("/api/push/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          receiverId: targetReceiverId,
          senderId: currentUser.id,
          title: safeCurrentUserName,
          body: summarizeMessage(sent),
          tag: `chat-${currentUser.id}`,
        }),
      }).catch(() => {});
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    const replyId = replyingTo?.id || null;
    setSending(true);
    setText("");
    setReplyingTo(null);
    emitTypingStatus(false);
    await insertMessageToTarget(receiver.id, {
      content: trimmed,
      reply_to_id: replyId,
    });
    setSending(false);
  };

  const handleSendQuickHeart = async () => {
    if (sending) return;
    const replyId = replyingTo?.id || null;
    setSending(true);
    setReplyingTo(null);
    await insertMessageToTarget(receiver.id, {
      file_url:
        "https://fonts.gstatic.com/s/e/notoemoji/latest/2764_fe0f/512.webp",
      file_type: "sticker/builtin",
      file_name: "愛心",
      reply_to_id: replyId,
    });
    setSending(false);
  };

  const handleSendStickerOrGif = async (payload: {
    file_url: string;
    file_type: "sticker/builtin" | "sticker/image" | "image/gif";
    file_name: string;
  }) => {
    const replyId = replyingTo?.id || null;
    setShowPicker(false);
    setReplyingTo(null);
    await insertMessageToTarget(receiver.id, {
      file_url: payload.file_url,
      file_type: payload.file_type,
      file_name: payload.file_name,
      reply_to_id: replyId,
    });
  };

  const handleMediaFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const selectedFiles = Array.from(e.target.files || []).slice(0, 12);
    e.target.value = "";
    if (selectedFiles.length === 0) return;

    const replyId = replyingTo?.id || null;
    setReplyingTo(null);
    setUploadingMedia(true);

    try {
      const uploadResults = await Promise.all(
        selectedFiles.map(async (file, idx) => {
          const ext = file.name.includes(".")
            ? file.name.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "") || "jpg"
            : "jpg";
          const uniqueSuffix = `${Date.now()}-${idx}-${Math.random()
            .toString(36)
            .slice(2, 7)}`;
          const filePath = `chat-media/${currentUser.id}/${uniqueSuffix}.${ext}`;

          const { error: uploadErr } = await supabase.storage
            .from("avatars")
            .upload(filePath, file, {
              contentType: file.type || "image/jpeg",
              upsert: false,
            });

          if (uploadErr) return null;

          const { data: pubData } = supabase.storage
            .from("avatars")
            .getPublicUrl(filePath);

          return {
            url: pubData.publicUrl,
            type: file.type || "image/jpeg",
            name: file.name,
          };
        })
      );

      const validUploads = uploadResults.filter(
        (item): item is { url: string; type: string; name: string } =>
          Boolean(item?.url)
      );

      if (validUploads.length === 1) {
        await insertMessageToTarget(receiver.id, {
          file_url: validUploads[0].url,
          file_type: validUploads[0].type,
          file_name: validUploads[0].name,
          reply_to_id: replyId,
        });
      } else if (validUploads.length > 1) {
        await insertMessageToTarget(receiver.id, {
          file_url: JSON.stringify(validUploads.map((u) => u.url)),
          file_type: "image/gallery",
          file_name: `${validUploads.length} 張相片`,
          reply_to_id: replyId,
        });
      }
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleTranslateMessage = async (msg: ChatMessage) => {
    setContextMenuMsg(null);
    if (!msg.content) return;

    if (translations[msg.id]) {
      setTranslations((prev) => {
        const next = { ...prev };
        delete next[msg.id];
        return next;
      });
      return;
    }

    setTranslatingId(msg.id);
    try {
      const hasChinese = /[\u4e00-\u9fa5]/.test(msg.content);
      const langPair = hasChinese ? "zh-TW|en" : "en|zh-TW";
      const res = await fetch(
        `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
          msg.content
        )}&langpair=${encodeURIComponent(langPair)}`
      );
      const data = await res.json();
      const translatedText = data?.responseData?.translatedText;
      if (translatedText) {
        setTranslations((prev) => ({ ...prev, [msg.id]: translatedText }));
      } else {
        showToast("目前無法翻譯此訊息");
      }
    } catch {
      showToast("翻譯連線失敗，請稍後再試");
    } finally {
      setTranslatingId(null);
    }
  };

  const handlePinMessage = (msg: ChatMessage) => {
    setContextMenuMsg(null);
    const nextPin = pinnedMsgId === msg.id ? null : msg.id;
    setPinnedMsgId(nextPin);
    try {
      if (nextPin) {
        window.localStorage.setItem(pinStorageKey, nextPin);
        showToast("已置頂此訊息");
      } else {
        window.localStorage.removeItem(pinStorageKey);
        showToast("已取消置頂");
      }
    } catch {
      // 忽略本機儲存限制
    }
  };

  const handleForwardToFriend = async (friend: Profile) => {
    if (!forwardingMsg) return;
    const targetMsg = forwardingMsg;
    setForwardingMsg(null);
    await insertMessageToTarget(friend.id, {
      content: targetMsg.content,
      file_url: targetMsg.file_url,
      file_type: targetMsg.file_type,
      file_name: targetMsg.file_name,
    });
    setForwardedToast(`已轉寄給 ${friend.username}`);
    setTimeout(() => setForwardedToast(null), 2400);
  };

  const handleSaveGifToAccount = async (msg: ChatMessage) => {
    if (!msg.file_url) return;
    const { item } = await saveExistingGifToAccount(
      currentUser.id,
      msg.file_url,
      msg.file_name || "saved.gif"
    );
    if (item) {
      setSavedGifUrls((prev) => ({ ...prev, [msg.file_url!]: true }));
      showToast("已收藏 GIF 到帳號");
    }
    setContextMenuMsg(null);
  };

  const handleCopyTextDirect = async (
    textToCopy: string,
    toastLabel = "已複製文字"
  ) => {
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      showToast(toastLabel);
    } catch {
      // 忽略剪貼簿權限限制
    }
  };

  const handleCopyMessageText = async (msg: ChatMessage) => {
    setContextMenuMsg(null);
    if (!msg.content) return;
    await handleCopyTextDirect(msg.content, "已複製文字");
  };

  const handleConfirmSelectCopy = async () => {
    const liveSel =
      typeof window !== "undefined" ? window.getSelection()?.toString() : "";
    const finalText = (liveSel || selectedSnippet).trim();
    if (!finalText) {
      showToast("請先反白選取要複製的文字");
      return;
    }
    await handleCopyTextDirect(finalText, "已複製選取文字");
    if (typeof window !== "undefined") {
      window.getSelection()?.removeAllRanges();
    }
    setSelectingCopyMsg(null);
    setSelectedSnippet("");
  };

  const handleUnsendMessage = async (msg: ChatMessage) => {
    setContextMenuMsg(null);
    if (msg.sender_id !== currentUser.id) return;

    setMessages((prev) => {
      const next = prev.filter((m) => m.id !== msg.id);
      writeRoomCache(roomKey, next);
      return next;
    });
    if (pinnedMsgId === msg.id) {
      setPinnedMsgId(null);
      try {
        window.localStorage.removeItem(pinStorageKey);
      } catch {
        // 忽略本機儲存限制
      }
    }

    await supabase
      .from("messages")
      .update({
        is_unsent: true,
        content: null,
        file_url: null,
        reactions: {},
      } as never)
      .eq("id", msg.id);
  };

  const handleDeleteForMe = async (msg: ChatMessage) => {
    setContextMenuMsg(null);
    const existingDeleted = Array.isArray(msg.deleted_by) ? msg.deleted_by : [];
    const nextDeleted = Array.from(new Set([...existingDeleted, currentUser.id]));
    setMessages((prev) => {
      const next = prev.filter((m) => m.id !== msg.id);
      writeRoomCache(roomKey, next);
      return next;
    });
    await supabase
      .from("messages")
      .update({ deleted_by: nextDeleted } as never)
      .eq("id", msg.id);
  };

  const handleDownloadImage = async (url: string) => {
    try {
      const res = await fetch(url);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = `mini-message-${Date.now()}.jpg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const handleImageClickWithDoubleTapGuard = (
    msg: ChatMessage,
    urls: string[],
    index: number
  ) => {
    const now = Date.now();
    if (
      lastTapRef.current &&
      lastTapRef.current.id === msg.id &&
      now - lastTapRef.current.time < 300
    ) {
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
      lastTapRef.current = null;
      handleDoubleTapHeart(msg);
      return;
    }

    lastTapRef.current = { id: msg.id, time: now };
    if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
    singleTapTimerRef.current = setTimeout(() => {
      boostProMotionFrame(360);
      setLightbox({ urls, index });
      lastTapRef.current = null;
    }, 260);
  };

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const scheduleSwipeFrame = useCallback(() => {
    if (swipeRafRef.current !== null) return;
    swipeRafRef.current = requestAnimationFrame(() => {
      swipeRafRef.current = null;
      const current = activeSwipeRef.current;
      if (!current) return;

      const rowEl = rowContentRefs.current.get(current.id);
      if (rowEl) {
        rowEl.style.transition = "none";
        rowEl.style.transform = `translate3d(${current.offset}px, 0, 0)`;
      }

      const badgeEl = replyIndicatorRefs.current.get(current.id);
      if (badgeEl) {
        const absOffset = Math.abs(current.offset);
        if (absOffset > 10) {
          const opacity = Math.min(1, absOffset / 48);
          const scale = Math.min(1.1, 0.75 + absOffset / 140);
          badgeEl.style.opacity = String(opacity);
          badgeEl.style.transform = `translate3d(0, -50%, 0) scale(${scale})`;
        } else {
          badgeEl.style.opacity = "0";
        }
      }
    });
  }, []);

  const resetSwipeVisual = useCallback((msgId: string) => {
    const rowEl = rowContentRefs.current.get(msgId);
    if (rowEl) {
      rowEl.style.transition =
        "transform calc(0.22s * var(--motion-scale, 1)) cubic-bezier(0.22, 1, 0.36, 1)";
      rowEl.style.transform = "translate3d(0, 0, 0)";
    }
    const badgeEl = replyIndicatorRefs.current.get(msgId);
    if (badgeEl) {
      badgeEl.style.opacity = "0";
      badgeEl.style.transform = "translate3d(0, -50%, 0) scale(0.75)";
    }
  }, []);

  const handleMessageTouchStart = (
    e: React.TouchEvent,
    msg: ChatMessage
  ) => {
    if (msg.is_unsent) return;
    boostProMotionFrame(450);
    const touch = e.touches[0];
    longPressFiredRef.current = false;
    touchStartRef.current = {
      id: msg.id,
      x: touch.clientX,
      y: touch.clientY,
      moved: false,
    };

    clearLongPress();
    longPressTimerRef.current = setTimeout(() => {
      longPressFiredRef.current = true;
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        navigator.vibrate(22);
      }
      if (activeSwipeRef.current) {
        resetSwipeVisual(activeSwipeRef.current.id);
        activeSwipeRef.current = null;
      }
      openContextMenuFor(msg);
    }, 420);
  };

  const handleMessageTouchMove = (e: React.TouchEvent, msg: ChatMessage) => {
    const start = touchStartRef.current;
    if (!start || start.id !== msg.id) return;
    const touch = e.touches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
      start.moved = true;
      clearLongPress();
    }

    if (Math.abs(dx) > Math.abs(dy) && dx < -10) {
      boostProMotionFrame(250);
      activeSwipeRef.current = {
        id: msg.id,
        offset: Math.max(-72, dx),
      };
      scheduleSwipeFrame();
    }
  };

  const handleMessageTouchEnd = (msg: ChatMessage) => {
    clearLongPress();
    const start = touchStartRef.current;
    const activeSwipe = activeSwipeRef.current;

    if (activeSwipe && activeSwipe.id === msg.id) {
      const triggered = activeSwipe.offset <= -48;
      resetSwipeVisual(msg.id);
      activeSwipeRef.current = null;

      if (triggered) {
        if (typeof navigator !== "undefined" && navigator.vibrate) {
          navigator.vibrate(15);
        }
        triggerReplyTo(msg);
      }
    } else if (
      start &&
      start.id === msg.id &&
      !start.moved &&
      !longPressFiredRef.current &&
      !msg.is_unsent
    ) {
      const now = Date.now();
      if (
        lastTapRef.current &&
        lastTapRef.current.id === msg.id &&
        now - lastTapRef.current.time < 300
      ) {
        if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
        lastTapRef.current = null;
        handleDoubleTapHeart(msg);
      } else {
        lastTapRef.current = { id: msg.id, time: now };
      }
    }

    touchStartRef.current = null;
  };

  const scrollToMessageById = (targetId: string) => {
    boostProMotionFrame(420);
    const el = document.getElementById(`msg-item-${targetId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("ring-2", "ring-[#f472b6]", "rounded-3xl");
      setTimeout(() => {
        el.classList.remove("ring-2", "ring-[#f472b6]", "rounded-3xl");
      }, 1400);
    }
  };

  const visibleMessages = useMemo(
    () =>
      messages.filter(
        (m) => !m.is_unsent && !isDeletedForUser(m.deleted_by, currentUser.id)
      ),
    [messages, currentUser.id]
  );

  const messageByIdMap = useMemo(() => {
    const map = new Map<string, ChatMessage>();
    for (const m of visibleMessages) {
      map.set(m.id, m);
    }
    return map;
  }, [visibleMessages]);

  const availableChatMonths = useMemo(() => {
    const set = new Set<string>();
    visibleMessages.forEach((m) => {
      const key = getMonthKey(m.created_at);
      if (key) set.add(key);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [visibleMessages]);

  const pinnedMessage = pinnedMsgId
    ? messageByIdMap.get(pinnedMsgId) || null
    : null;

  const displayedMessages = useMemo(() => {
    return visibleMessages.filter((m) => {
      if (selectedChatMonth !== "all") {
        const key = getMonthKey(m.created_at);
        if (key !== selectedChatMonth) return false;
      }
      if (inChatQuery.trim()) {
        return m.content
          ?.toLowerCase()
          .includes(inChatQuery.trim().toLowerCase());
      }
      return true;
    });
  }, [visibleMessages, selectedChatMonth, inChatQuery]);

  const lastMyMessageId = useMemo(() => {
    for (let i = visibleMessages.length - 1; i >= 0; i--) {
      if (visibleMessages[i].sender_id === currentUser.id) {
        return visibleMessages[i].id;
      }
    }
    return undefined;
  }, [visibleMessages, currentUser.id]);

  const chatWaterfallKey = `${receiver.id}-${selectedChatMonth}-${inChatQuery.trim()}`;

  return (
    <div
      style={NO_SELECT_STYLE}
      className="relative flex h-full w-full select-none flex-col overflow-hidden bg-[#07060a] text-white"
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(219,39,119,0.15),transparent_58%),radial-gradient(ellipse_at_bottom_right,rgba(147,51,234,0.13),transparent_62%)]" />

      <style jsx>{`
        @keyframes igConfettiFall {
          0% {
            transform: translate3d(0, -20px, 0) rotate(0deg) scale(0.8);
            opacity: 1;
          }
          100% {
            transform: translate3d(0, 105dvh, 0) rotate(360deg) scale(1.25);
            opacity: 0;
          }
        }
      `}</style>

      {confettiParticles.length > 0 && (
        <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
          {confettiParticles.map((p) => (
            <span
              key={p.id}
              style={{
                left: `${p.left}%`,
                top: "-32px",
                fontSize: `${p.size}px`,
                animation: `igConfettiFall ${p.duration}s ease-in ${p.delay}s forwards`,
                willChange: "transform, opacity",
              }}
              className="absolute select-none"
            >
              {p.emoji}
            </span>
          ))}
        </div>
      )}

      {(toastText || forwardedToast) && (
        <div className="jp-toast-capsule jp-glass-modal pointer-events-none fixed left-1/2 top-4 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold text-white">
          <Sparkles className="h-3.5 w-3.5 text-[#f472b6]" />
          <span className="jp-title-nowrap">{toastText || forwardedToast}</span>
        </div>
      )}

      <header className="jp-glass-nav relative z-20 flex items-center justify-between px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="jp-spring jp-glass-pill flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white"
            title="返回首頁"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>

          <div className="relative shrink-0">
            <Avatar
              username={safeReceiverName}
              avatarUrl={receiver?.avatar_url}
              size="md"
              ring={isReceiverOnline}
            />
            {isReceiverOnline && (
              <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#0e0c14] bg-[#22c55e] shadow-[0_0_8px_rgba(34,197,94,0.75)]" />
            )}
          </div>

          <div className="min-w-0">
            <h2 className="jp-title-nowrap truncate text-[16px] font-extrabold leading-tight tracking-tight text-white">
              {safeReceiverName}
            </h2>
            <p className="mt-0.5 truncate text-[12px] text-[#a49cb5]">
              {isReceiverTyping ? (
                <span className="font-medium text-[#f472b6]">正在輸入...</span>
              ) : isReceiverOnline ? (
                "目前在線上"
              ) : (
                "離線"
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {(selectedChatMonth !== "all" || inChatQuery.trim()) && (
            <button
              type="button"
              onClick={() => {
                setSelectedChatMonth("all");
                setInChatQuery("");
              }}
              className="jp-spring jp-glass-pill jp-title-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold text-[#f9a8d4]"
            >
              重設篩選
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              boostProMotionFrame(300);
              setShowInChatSearch((prev) => {
                const next = !prev;
                if (!next) {
                  setInChatQuery("");
                  setSelectedChatMonth("all");
                }
                return next;
              });
            }}
            className={`jp-spring flex h-9 w-9 items-center justify-center rounded-full ${
              showInChatSearch
                ? "jp-glass-pill-active text-white"
                : "jp-glass-pill text-white/90"
            }`}
            title="搜尋與月份篩選"
          >
            <Search className="h-[17px] w-[17px]" />
          </button>
        </div>
      </header>

      {showInChatSearch && (
        <div className="relative z-10 space-y-2.5 border-b border-white/[0.08] bg-[#120f1a]/95 px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <div className="jp-glass-pill flex flex-1 items-center gap-2 rounded-full px-3 py-1.5">
              <Search className="h-3.5 w-3.5 shrink-0 text-[#9d95ae]" />
              <input
                type="text"
                value={inChatQuery}
                onChange={(e) => setInChatQuery(e.target.value)}
                placeholder="搜尋此聊天室訊息..."
                autoFocus
                className="min-w-0 flex-1 bg-transparent text-sm text-white placeholder-[#877f99] outline-none"
              />
              {inChatQuery && (
                <button
                  type="button"
                  onClick={() => setInChatQuery("")}
                  className="jp-spring rounded-full p-0.5 text-[#9d95ae] hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setShowInChatSearch(false);
                setInChatQuery("");
                setSelectedChatMonth("all");
              }}
              className="jp-spring jp-glass-pill jp-title-nowrap rounded-full px-3 py-1.5 text-xs font-semibold text-[#e4dff0] hover:text-white"
            >
              關閉
            </button>
          </div>

          {availableChatMonths.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setSelectedChatMonth("all")}
                className={`jp-spring jp-title-nowrap shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                  selectedChatMonth === "all"
                    ? "jp-glass-pill-active text-white"
                    : "jp-glass-pill text-[#cfc8de] hover:text-white"
                }`}
              >
                全部月份
              </button>
              {availableChatMonths.map((monthKey) => {
                const active = selectedChatMonth === monthKey;
                return (
                  <button
                    key={monthKey}
                    type="button"
                    onClick={() =>
                      setSelectedChatMonth((prev) =>
                        prev === monthKey ? "all" : monthKey
                      )
                    }
                    className={`jp-spring jp-title-nowrap inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ${
                      active
                        ? "jp-glass-pill-active text-white"
                        : "jp-glass-pill text-[#cfc8de] hover:text-white"
                    }`}
                  >
                    <Calendar className="h-3 w-3 opacity-80" />
                    <span>{formatMonthLabel(monthKey)}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {pinnedMessage && (
        <div
          onClick={() => scrollToMessageById(pinnedMessage.id)}
          className="jp-spring relative z-10 flex cursor-pointer items-center justify-between gap-2 border-b border-white/[0.08] bg-[#161221]/95 px-4 py-2"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-pink-500/20">
              <Pin className="h-3.5 w-3.5 text-[#f472b6]" />
            </div>
            <div className="min-w-0">
              <p className="jp-title-nowrap text-[11px] font-bold text-[#f9a8d4]">
                已置頂訊息
              </p>
              <p className="truncate text-xs text-[#e5e0f0]">
                {summarizeMessage(pinnedMessage)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handlePinMessage(pinnedMessage);
            }}
            className="jp-spring rounded-full p-1 text-[#9d95ae] hover:bg-white/[0.08] hover:text-white"
            title="取消置頂"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div
        onScroll={() => boostProMotionFrame(320)}
        className="jp-scroll-gpu relative z-10 flex-1 px-3.5 py-3.5"
      >
        {loading ? (
          <ChatMessagesSkeleton />
        ) : displayedMessages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="jp-glass-card rounded-3xl px-7 py-8">
              <div className="mx-auto w-fit rounded-full p-1 ring-1 ring-pink-400/35">
                <Avatar
                  username={safeReceiverName}
                  avatarUrl={receiver?.avatar_url}
                  size="lg"
                />
              </div>
              <p className="jp-title-nowrap mt-3.5 text-base font-extrabold tracking-tight text-white">
                {safeReceiverName}
              </p>
              <p className="mt-1 max-w-[230px] text-xs leading-relaxed text-[#9d95ae]">
                {selectedChatMonth !== "all" || inChatQuery.trim()
                  ? "此篩選條件下沒有符合的對話紀錄"
                  : "雙擊訊息按愛心、左滑快速回覆、長按開啟心情拉炮選單"}
              </p>
            </div>
          </div>
        ) : (
          <div key={chatWaterfallKey} className="space-y-2.5">
            {displayedMessages.map((msg, idx) => {
              const prevMsg = idx > 0 ? displayedMessages[idx - 1] : null;
              const showCenterTimestamp =
                !prevMsg ||
                new Date(msg.created_at).getTime() -
                  new Date(prevMsg.created_at).getTime() >
                  15 * 60 * 1000;

              const isMine = msg.sender_id === currentUser.id;
              const isSticker =
                msg.file_type === "sticker/builtin" ||
                msg.file_type === "sticker/image";
              const isGallery = msg.file_type === "image/gallery";
              const galleryUrls = isGallery
                ? parseGalleryUrls(msg.file_url)
                : [];

              const repliedMsg = msg.reply_to_id
                ? messageByIdMap.get(msg.reply_to_id) || null
                : null;

              const reactionEntries = Object.entries(getMessageReactions(msg));

              const tailStart = Math.max(0, displayedMessages.length - 8);
              const staggerIdx = Math.max(0, idx - tailStart);

              return (
                <div
                  key={msg.id}
                  style={{ "--stagger-index": staggerIdx } as React.CSSProperties}
                  className="jp-waterfall-item jp-msg-row space-y-1.5"
                >
                  {showCenterTimestamp && (
                    <div className="flex justify-center py-2.5">
                      <span className="jp-glass-pill jp-title-nowrap rounded-full px-3.5 py-0.5 text-[11px] font-medium text-[#c5bed4]">
                        {formatIgCenterTimestamp(msg.created_at)}
                      </span>
                    </div>
                  )}

                  <div
                    id={`msg-item-${msg.id}`}
                    style={NO_SELECT_STYLE}
                    onDoubleClick={() => handleDoubleTapHeart(msg)}
                    onTouchStart={(e) => handleMessageTouchStart(e, msg)}
                    onTouchMove={(e) => handleMessageTouchMove(e, msg)}
                    onTouchEnd={() => handleMessageTouchEnd(msg)}
                    onTouchCancel={() => handleMessageTouchEnd(msg)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      openContextMenuFor(msg);
                    }}
                    className="relative select-none"
                  >
                    <div
                      ref={(el) => {
                        if (el) {
                          replyIndicatorRefs.current.set(msg.id, el);
                        } else {
                          replyIndicatorRefs.current.delete(msg.id);
                        }
                      }}
                      style={{
                        opacity: 0,
                        transform: "translate3d(0, -50%, 0) scale(0.75)",
                        willChange: "transform, opacity",
                      }}
                      className="jp-glass-pill pointer-events-none absolute right-2 top-1/2 flex h-8 w-8 items-center justify-center rounded-full text-white"
                    >
                      <Reply className="h-4 w-4" />
                    </div>

                    <div
                      ref={(el) => {
                        if (el) {
                          rowContentRefs.current.set(msg.id, el);
                        } else {
                          rowContentRefs.current.delete(msg.id);
                        }
                      }}
                      style={{
                        transform: "translate3d(0, 0, 0)",
                        willChange: "transform",
                      }}
                      className={`group flex items-end gap-2 ${
                        isMine ? "justify-end" : "justify-start"
                      }`}
                    >
                      {!isMine && (
                        <Avatar
                          username={safeReceiverName}
                          avatarUrl={receiver?.avatar_url}
                          size="sm"
                        />
                      )}

                      <div
                        className={`flex max-w-[76%] flex-col ${
                          isMine ? "items-end" : "items-start"
                        }`}
                      >
                        {msg.reply_to_id && (
                          <button
                            type="button"
                            onClick={() =>
                              scrollToMessageById(msg.reply_to_id!)
                            }
                            className="jp-spring jp-glass-card mb-1.5 max-w-full rounded-2xl px-3 py-1.5 text-left text-[11px] text-[#b4adc2]"
                          >
                            <span className="block text-[10px] font-medium text-[#f9a8d4]">
                              回覆{" "}
                              {repliedMsg
                                ? repliedMsg.sender_id === currentUser.id
                                  ? "自己"
                                  : safeReceiverName
                                : "已收回的訊息"}
                            </span>
                            <span className="line-clamp-1 text-[#ece7f5]">
                              {repliedMsg
                                ? summarizeMessage(repliedMsg)
                                : "原始訊息已收回"}
                            </span>
                          </button>
                        )}

                        <div className="relative">
                          {heartBurstMsgId === msg.id && (
                            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
                              <span className="absolute h-14 w-14 animate-ping rounded-full bg-rose-500/40" />
                              <Heart className="h-12 w-12 fill-rose-500 text-rose-500 drop-shadow-[0_4px_16px_rgba(244,63,94,0.85)]" />
                            </div>
                          )}

                          {isGallery && galleryUrls.length > 0 ? (
                            <div
                              className={`jp-glass-card grid gap-1.5 overflow-hidden rounded-[22px] p-1.5 ${
                                galleryUrls.length === 2 ||
                                galleryUrls.length === 4
                                  ? "grid-cols-2"
                                  : "grid-cols-3"
                              }`}
                            >
                              {galleryUrls.map((imgUrl, gIdx) => (
                                <button
                                  key={`${msg.id}-img-${gIdx}`}
                                  type="button"
                                  onClick={() =>
                                    handleImageClickWithDoubleTapGuard(
                                      msg,
                                      galleryUrls,
                                      gIdx
                                    )
                                  }
                                  className="jp-spring relative aspect-square w-24 overflow-hidden rounded-2xl bg-[#07060a] sm:w-28"
                                >
                                  <img
                                    src={imgUrl}
                                    alt={`相片 ${gIdx + 1}`}
                                    loading="lazy"
                                    decoding="async"
                                    className="h-full w-full object-cover"
                                  />
                                </button>
                              ))}
                            </div>
                          ) : isSticker && msg.file_url ? (
                            <div className="jp-spring relative">
                              <img
                                src={msg.file_url}
                                alt={msg.file_name || "貼圖"}
                                loading="lazy"
                                decoding="async"
                                className="h-28 w-28 rounded-2xl object-contain drop-shadow-[0_8px_18px_rgba(0,0,0,0.45)] sm:h-32 sm:w-32"
                              />
                            </div>
                          ) : msg.file_url &&
                            msg.file_type?.startsWith("image/") ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleImageClickWithDoubleTapGuard(
                                  msg,
                                  [msg.file_url!],
                                  0
                                )
                              }
                              className="jp-spring jp-glass-card overflow-hidden rounded-[22px] p-1"
                            >
                              <img
                                src={msg.file_url}
                                alt={msg.file_name || "圖片"}
                                loading="lazy"
                                decoding="async"
                                className="max-h-64 max-w-full rounded-[18px] object-contain"
                              />
                            </button>
                          ) : (
                            <div
                              style={NO_SELECT_STYLE}
                              className={`jp-spring select-none rounded-[22px] px-4 py-2.5 leading-snug break-words ${fontSizeClass} ${
                                isMine
                                  ? "jp-bubble-mine text-white"
                                  : "jp-bubble-other text-[#f5f3fa]"
                              }`}
                            >
                              {msg.content}
                            </div>
                          )}
                        </div>

                        {(translations[msg.id] || translatingId === msg.id) && (
                          <div className="jp-glass-card mt-1.5 rounded-2xl px-3.5 py-2 text-xs text-[#ece7f5]">
                            {translatingId === msg.id ? (
                              <span className="flex items-center gap-1.5 text-[#9d95ae]">
                                <Loader2 className="h-3 w-3 animate-spin text-[#f472b6]" />
                                翻譯中...
                              </span>
                            ) : (
                              <>
                                <span className="block text-[10px] font-bold text-[#f9a8d4]">
                                  翻譯結果
                                </span>
                                <span className="mt-0.5 block leading-relaxed">
                                  {translations[msg.id]}
                                </span>
                              </>
                            )}
                          </div>
                        )}

                        {reactionEntries.length > 0 && (
                          <div
                            className={`-mt-2 z-10 flex flex-wrap items-center gap-1 ${
                              isMine ? "justify-end pr-2" : "justify-start pl-2"
                            }`}
                          >
                            {reactionEntries.map(([emoji, users]) => (
                              <button
                                key={`${msg.id}-rx-${emoji}`}
                                type="button"
                                onClick={() => handleToggleReaction(msg, emoji)}
                                className="jp-spring jp-glass-pill inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs text-white ring-2 ring-[#07060a]"
                              >
                                <span>{emoji}</span>
                                {users.length > 1 && (
                                  <span className="text-[10px] font-bold text-[#e4dff0]">
                                    {users.length}
                                  </span>
                                )}
                              </button>
                            ))}
                          </div>
                        )}

                        {isMine &&
                          msg.id === lastMyMessageId &&
                          settings?.readReceiptsEnabled && (
                            <div className="mt-1 flex items-center gap-1 pr-1.5 text-[11px] text-[#9d95ae]">
                              {msg.read_at ? (
                                <>
                                  <CheckCheck className="h-3 w-3 text-[#f472b6]" />
                                  <span>已讀</span>
                                </>
                              ) : (
                                <>
                                  <Check className="h-3 w-3" />
                                  <span>已傳送</span>
                                </>
                              )}
                            </div>
                          )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {isReceiverTyping && (
          <div className="mt-2 flex items-center gap-2">
            <Avatar
              username={safeReceiverName}
              avatarUrl={receiver?.avatar_url}
              size="sm"
            />
            <div className="jp-bubble-other flex items-center gap-1.5 rounded-[22px] px-4 py-3">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#f472b6] [animation-delay:-0.3s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#f472b6] [animation-delay:-0.15s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#f472b6]" />
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {replyingTo && (
        <div className="relative z-10 flex items-center justify-between gap-2 border-t border-white/[0.08] bg-[#14101c]/95 px-4 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-medium text-[#b4adc2]">
              正在回覆{" "}
              <span className="font-bold text-[#f9a8d4]">
                {replyingTo.sender_id === currentUser.id
                  ? "自己"
                  : safeReceiverName}
              </span>
            </p>
            <p className="truncate text-xs text-[#9d95ae]">
              {summarizeMessage(replyingTo)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setReplyingTo(null)}
            className="jp-spring rounded-full p-1 text-[#9d95ae] hover:bg-white/[0.08] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {showPicker && (
        <div className="relative z-20">
          <StickerGifPicker
            currentUserId={currentUser.id}
            onSelectEmojiChar={(emoji) => setText((prev) => prev + emoji)}
            onSendMedia={handleSendStickerOrGif}
            onClose={() => setShowPicker(false)}
          />
        </div>
      )}

      <div className="relative z-10 bg-gradient-to-t from-[#07060a] via-[#07060a]/90 to-transparent px-3 pb-2.5 pt-1.5">
        <form
          onSubmit={handleSendText}
          className="jp-glass-pill flex items-center gap-2 rounded-full p-1.5 transition-colors focus-within:border-pink-400/45"
        >
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleMediaFileUpload}
            className="hidden"
          />
          <input
            ref={mediaInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleMediaFileUpload}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => cameraInputRef.current?.click()}
            disabled={uploadingMedia}
            className="jp-spring flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-[#2563eb] to-[#38bdf8] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.38),0_4px_14px_rgba(56,189,248,0.35)]"
            title="拍攝相片"
          >
            {uploadingMedia ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Camera className="h-[18px] w-[18px]" />
            )}
          </button>

          <input
            ref={inputRef}
            type="text"
            value={text}
            onChange={(e) => {
              const val = e.target.value;
              setText(val);
              emitTypingStatus(Boolean(val.trim()));
            }}
            onBlur={() => emitTypingStatus(false)}
            placeholder="發送訊息..."
            className="min-w-0 flex-1 bg-transparent px-1.5 text-[15px] text-white placeholder-[#877f99] outline-none"
          />

          {text.trim() ? (
            <button
              type="submit"
              disabled={sending}
              aria-label="傳送訊息"
              title="傳送訊息"
              className="jp-spring jp-glass-pill-active flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white disabled:opacity-40"
            >
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4 -translate-x-[0.5px] translate-y-[0.5px]" />
              )}
            </button>
          ) : (
            <div className="flex shrink-0 items-center gap-0.5 pr-1 text-white/90">
              <button
                type="button"
                onClick={() => mediaInputRef.current?.click()}
                disabled={uploadingMedia}
                className="jp-spring flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/[0.08]"
                title="傳送相片（可一次多選）"
              >
                <ImageIcon className="h-[19px] w-[19px]" />
              </button>

              <button
                type="button"
                onClick={() => {
                  boostProMotionFrame(320);
                  setShowPicker((prev) => !prev);
                }}
                className={`jp-spring flex h-8 w-8 items-center justify-center rounded-full ${
                  showPicker ? "text-[#f472b6]" : "hover:bg-white/[0.08]"
                }`}
                title="貼圖與 GIF"
              >
                <Smile className="h-[19px] w-[19px]" />
              </button>

              <button
                type="button"
                disabled={sending}
                onClick={handleSendQuickHeart}
                className="jp-spring flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/[0.08]"
                title="傳送大愛心"
              >
                <Heart className="h-[19px] w-[19px] fill-rose-500 text-rose-500 drop-shadow-[0_0_8px_rgba(244,63,94,0.5)]" />
              </button>
            </div>
          )}
        </form>
      </div>

      {lightbox && lightbox.urls.length > 0 && (
        <div
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-black/95 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-3xl items-center justify-between text-white"
          >
            <span className="jp-title-nowrap text-xs font-semibold text-[#b4adc2]">
              {lightbox.urls.length > 1
                ? `${lightbox.index + 1} / ${lightbox.urls.length}`
                : "相片預覽"}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  handleDownloadImage(lightbox.urls[lightbox.index])
                }
                className="jp-spring jp-glass-pill-active inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white"
              >
                <Download className="h-3.5 w-3.5" />
                <span>下載相片</span>
              </button>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="jp-spring jp-glass-pill rounded-full p-2 text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex w-full max-w-4xl flex-1 items-center justify-center overflow-hidden py-4"
          >
            {lightbox.urls.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  boostProMotionFrame(260);
                  setLightbox((prev) =>
                    prev
                      ? {
                          ...prev,
                          index:
                            (prev.index - 1 + prev.urls.length) %
                            prev.urls.length,
                        }
                      : null
                  );
                }}
                className="jp-spring jp-glass-pill absolute left-2 z-10 flex h-10 w-10 items-center justify-center rounded-full text-white"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
            )}

            <img
              src={lightbox.urls[lightbox.index]}
              alt="預覽圖片"
              className="max-h-[80dvh] max-w-full rounded-2xl object-contain shadow-2xl"
            />

            {lightbox.urls.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  boostProMotionFrame(260);
                  setLightbox((prev) =>
                    prev
                      ? {
                          ...prev,
                          index: (prev.index + 1) % prev.urls.length,
                        }
                      : null
                  );
                }}
                className="jp-spring jp-glass-pill absolute right-2 z-10 flex h-10 w-10 items-center justify-center rounded-full text-white"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>
      )}

      {contextMenuMsg && (
        <div
          style={NO_SELECT_STYLE}
          onContextMenu={(e) => e.preventDefault()}
          onClick={() => setContextMenuMsg(null)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/80 px-5 select-none"
        >
          <div
            style={NO_SELECT_STYLE}
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-sm flex-col items-center select-none"
          >
            <div className="jp-glass-modal w-full rounded-[28px] px-3 py-2.5">
              <p className="mb-1.5 text-center text-[11px] font-medium text-[#b4adc2]">
                按住可發射心情拉炮
              </p>
              <div className="flex items-center justify-between gap-1">
                {IG_PRIMARY_REACTIONS.map((emoji) => {
                  const currentMap = getMessageReactions(contextMenuMsg);
                  const isSelected = Boolean(
                    currentMap[emoji]?.includes(currentUser.id)
                  );
                  return (
                    <button
                      key={emoji}
                      type="button"
                      onPointerDown={() => {
                        emojiHoldFiredRef.current = false;
                        if (emojiHoldTimerRef.current) {
                          clearTimeout(emojiHoldTimerRef.current);
                        }
                        emojiHoldTimerRef.current = setTimeout(async () => {
                          emojiHoldFiredRef.current = true;
                          const target = contextMenuMsg;
                          setContextMenuMsg(null);
                          triggerEmojiConfetti(emoji);
                          await handleToggleReaction(target, emoji, true);
                        }, 380);
                      }}
                      onPointerUp={() => {
                        if (emojiHoldTimerRef.current) {
                          clearTimeout(emojiHoldTimerRef.current);
                        }
                      }}
                      onPointerLeave={() => {
                        if (emojiHoldTimerRef.current) {
                          clearTimeout(emojiHoldTimerRef.current);
                        }
                      }}
                      onClick={async () => {
                        if (emojiHoldFiredRef.current) return;
                        const target = contextMenuMsg;
                        setContextMenuMsg(null);
                        await handleToggleReaction(target, emoji);
                      }}
                      className={`jp-spring flex h-10 w-10 items-center justify-center rounded-full text-2xl hover:scale-125 ${
                        isSelected ? "bg-white/15" : ""
                      }`}
                    >
                      {emoji}
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => setShowMoreReactions((prev) => !prev)}
                  className="jp-spring flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.08] text-white hover:bg-white/[0.15]"
                  title="更多表情"
                >
                  <Plus className="h-5 w-5" />
                </button>
              </div>

              {showMoreReactions && (
                <div className="mt-2.5 grid grid-cols-4 gap-1.5 border-t border-white/[0.08] pt-2.5">
                  {IG_EXTRA_REACTIONS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={async () => {
                        const target = contextMenuMsg;
                        setContextMenuMsg(null);
                        await handleToggleReaction(target, emoji);
                      }}
                      className="jp-spring flex h-9 items-center justify-center rounded-xl text-xl hover:bg-white/10"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="my-3 flex w-full flex-col items-end">
              <div className="jp-bubble-mine max-w-[82%] rounded-[22px] px-4 py-2.5 text-[15px] text-white">
                <p className="line-clamp-3 break-words">
                  {summarizeMessage(contextMenuMsg)}
                </p>
              </div>
              <span className="mt-1 pr-2 text-[11px] text-[#b4adc2]">
                {formatIgCenterTimestamp(contextMenuMsg.created_at)}
              </span>
            </div>

            <div
              style={NO_SELECT_STYLE}
              className="jp-glass-modal w-60 self-end divide-y divide-white/[0.07] overflow-hidden rounded-2xl select-none"
            >
              <button
                type="button"
                onClick={() => triggerReplyTo(contextMenuMsg)}
                className="jp-spring flex w-full items-center gap-3.5 px-4 py-3 text-[15px] font-medium text-white hover:bg-white/[0.07]"
              >
                <Reply className="h-[18px] w-[18px] text-white/90" />
                <span>回覆</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = contextMenuMsg;
                  setContextMenuMsg(null);
                  setForwardingMsg(target);
                }}
                className="jp-spring flex w-full items-center gap-3.5 px-4 py-3 text-[15px] font-medium text-white hover:bg-white/[0.07]"
              >
                <Send className="h-[18px] w-[18px] text-white/90" />
                <span>轉寄</span>
              </button>

              {contextMenuMsg.content && (
                <button
                  type="button"
                  onClick={() => handleCopyMessageText(contextMenuMsg)}
                  className="jp-spring flex w-full items-center gap-3.5 px-4 py-3 text-[15px] font-medium text-white hover:bg-white/[0.07]"
                >
                  <Copy className="h-[18px] w-[18px] text-white/90" />
                  <span>複製</span>
                </button>
              )}

              {contextMenuMsg.content && (
                <button
                  type="button"
                  onClick={() => {
                    const target = contextMenuMsg;
                    setContextMenuMsg(null);
                    setSelectedSnippet("");
                    setSelectingCopyMsg(target);
                  }}
                  className="jp-spring flex w-full items-center gap-3.5 px-4 py-3 text-[15px] font-medium text-white hover:bg-white/[0.07]"
                >
                  <svg
                    className="h-[18px] w-[18px] text-white/90"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M5 3a2 2 0 0 0-2 2" />
                    <path d="M19 3a2 2 0 0 1 2 2" />
                    <path d="M21 19a2 2 0 0 1-2 2" />
                    <path d="M5 21a2 2 0 0 1-2-2" />
                    <path d="M9 3h1" />
                    <path d="M9 21h1" />
                    <path d="M14 3h1" />
                    <path d="M14 21h1" />
                    <path d="M3 9v1" />
                    <path d="M21 9v1" />
                    <path d="M3 14v1" />
                    <path d="M21 14v1" />
                    <line x1="7" y1="9" x2="17" y2="9" />
                    <line x1="7" y1="13" x2="17" y2="13" />
                    <line x1="7" y1="17" x2="13" y2="17" />
                  </svg>
                  <span>選取複製</span>
                </button>
              )}

              {contextMenuMsg.content && (
                <button
                  type="button"
                  onClick={() => handleTranslateMessage(contextMenuMsg)}
                  className="jp-spring flex w-full items-center gap-3.5 px-4 py-3 text-[15px] font-medium text-white hover:bg-white/[0.07]"
                >
                  <Languages className="h-[18px] w-[18px] text-white/90" />
                  <span>
                    {translations[contextMenuMsg.id] ? "顯示原文" : "翻譯"}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => handlePinMessage(contextMenuMsg)}
                className="jp-spring flex w-full items-center gap-3.5 px-4 py-3 text-[15px] font-medium text-white hover:bg-white/[0.07]"
              >
                {pinnedMsgId === contextMenuMsg.id ? (
                  <>
                    <PinOff className="h-[18px] w-[18px] text-white/90" />
                    <span>取消置頂</span>
                  </>
                ) : (
                  <>
                    <Pin className="h-[18px] w-[18px] text-white/90" />
                    <span>置頂</span>
                  </>
                )}
              </button>

              {contextMenuMsg.sender_id === currentUser.id && (
                <button
                  type="button"
                  onClick={() => handleUnsendMessage(contextMenuMsg)}
                  className="jp-spring flex w-full items-center gap-3.5 px-4 py-3 text-[15px] font-medium text-[#fb7185] hover:bg-white/[0.07]"
                >
                  <Undo2 className="h-[18px] w-[18px] text-[#fb7185]" />
                  <span>收回訊息</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowMoreActions((prev) => !prev)}
                className="jp-spring flex w-full items-center justify-between px-4 py-3 text-[15px] font-medium text-white hover:bg-white/[0.07]"
              >
                <span className="flex items-center gap-3.5">
                  <MoreHorizontal className="h-[18px] w-[18px] text-white/90" />
                  <span>更多</span>
                </span>
                <ChevronRight
                  className={`h-4 w-4 text-[#b4adc2] transition-transform ${
                    showMoreActions ? "rotate-90" : ""
                  }`}
                />
              </button>

              {showMoreActions && (
                <div className="bg-black/30">
                  {(contextMenuMsg.file_type === "image/gif" ||
                    contextMenuMsg.file_type === "sticker/image") &&
                    contextMenuMsg.file_url && (
                      <button
                        type="button"
                        onClick={() => handleSaveGifToAccount(contextMenuMsg)}
                        className="jp-spring flex w-full items-center gap-3.5 px-4 py-2.5 text-sm font-medium text-[#f9a8d4] hover:bg-white/[0.07]"
                      >
                        <BookmarkPlus className="h-4 w-4" />
                        <span>收藏 GIF 到帳號</span>
                      </button>
                    )}

                  <button
                    type="button"
                    onClick={() => handleDeleteForMe(contextMenuMsg)}
                    className="jp-spring flex w-full items-center gap-3.5 px-4 py-2.5 text-sm font-medium text-[#fb7185] hover:bg-white/[0.07]"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>從我的畫面刪除</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {selectingCopyMsg && selectingCopyMsg.content && (
        <div
          onClick={() => {
            if (typeof window !== "undefined") {
              window.getSelection()?.removeAllRanges();
            }
            setSelectingCopyMsg(null);
            setSelectedSnippet("");
          }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-4 sm:items-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="jp-glass-modal w-full max-w-md rounded-3xl p-5"
          >
            <div className="mb-2 flex items-center justify-between">
              <div>
                <h3 className="jp-title-nowrap text-base font-bold text-white">
                  選取複製
                </h3>
                <p className="mt-0.5 text-xs text-[#b4adc2]">
                  長按下方文字並拖曳反白選取需要的片段
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (typeof window !== "undefined") {
                    window.getSelection()?.removeAllRanges();
                  }
                  setSelectingCopyMsg(null);
                  setSelectedSnippet("");
                }}
                className="jp-spring rounded-full p-1.5 text-[#b4adc2] hover:bg-white/[0.08] hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div
              style={ALLOW_SELECT_STYLE}
              className="mt-3 max-h-60 overflow-y-auto rounded-2xl border border-white/10 bg-black/40 p-4 text-[16px] leading-relaxed text-white select-text break-words whitespace-pre-wrap selection:bg-[#db2777] selection:text-white"
            >
              {selectingCopyMsg.content}
            </div>

            <div className="mt-2.5 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-xs text-[#b4adc2]">
              {selectedSnippet.trim() ? (
                <p className="truncate text-[#f9a8d4]">
                  已選取：「{selectedSnippet.trim()}」
                </p>
              ) : (
                <p>尚未反白選取文字</p>
              )}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={async () => {
                  const full = selectingCopyMsg.content || "";
                  await handleCopyTextDirect(full, "已複製全部文字");
                  if (typeof window !== "undefined") {
                    window.getSelection()?.removeAllRanges();
                  }
                  setSelectingCopyMsg(null);
                  setSelectedSnippet("");
                }}
                className="jp-spring jp-glass-pill rounded-xl py-2.5 text-xs font-semibold text-white"
              >
                複製全部
              </button>
              <button
                type="button"
                onPointerDown={() => {
                  if (typeof window !== "undefined") {
                    const live = window.getSelection()?.toString() || "";
                    if (live) setSelectedSnippet(live);
                  }
                }}
                onClick={handleConfirmSelectCopy}
                className={`jp-spring rounded-xl py-2.5 text-xs font-semibold text-white ${
                  selectedSnippet.trim()
                    ? "jp-glass-pill-active"
                    : "bg-white/[0.08] text-white/50"
                }`}
              >
                複製選取文字
              </button>
            </div>
          </div>
        </div>
      )}

      {forwardingMsg && (
        <div
          onClick={() => setForwardingMsg(null)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-4 sm:items-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="jp-glass-modal w-full max-w-sm rounded-3xl p-4"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="jp-title-nowrap text-base font-bold text-white">
                轉寄給好友
              </h3>
              <button
                type="button"
                onClick={() => setForwardingMsg(null)}
                className="jp-spring rounded-full p-1 text-[#b4adc2] hover:bg-white/[0.08] hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="jp-scroll-gpu max-h-72 space-y-1.5">
              {friends.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#8f87a1]">
                  目前沒有其他好友可轉寄
                </p>
              ) : (
                friends.map((friend) => (
                  <div
                    key={friend.id}
                    className="flex items-center justify-between rounded-2xl px-2 py-2 transition hover:bg-white/[0.06]"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar
                        username={friend.username || "好友"}
                        avatarUrl={friend.avatar_url}
                        size="sm"
                      />
                      <span className="jp-title-nowrap truncate text-sm font-semibold text-white">
                        {friend.username || "好友"}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleForwardToFriend(friend)}
                      className="jp-spring jp-glass-pill-active jp-title-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold text-white"
                    >
                      傳送
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
