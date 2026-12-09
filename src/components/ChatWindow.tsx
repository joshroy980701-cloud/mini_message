"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  BookmarkPlus,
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
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { AppSettings, playSendChime } from "@/lib/settings";
import { saveExistingGifToAccount } from "@/lib/userStickers";
import { Message, Profile } from "@/types/chat";
import Avatar from "@/components/Avatar";
import StickerGifPicker from "@/components/StickerGifPicker";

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
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [savedGifUrls, setSavedGifUrls] = useState<Record<string, boolean>>({});
  const [isReceiverTyping, setIsReceiverTyping] = useState(false);

  // 搜尋聊天紀錄
  const [showInChatSearch, setShowInChatSearch] = useState(false);
  const [inChatQuery, setInChatQuery] = useState("");

  // 置頂訊息
  const [pinnedMsgId, setPinnedMsgId] = useState<string | null>(null);

  // 翻譯結果快取
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [translatingId, setTranslatingId] = useState<string | null>(null);

  // 轉寄彈窗
  const [forwardingMsg, setForwardingMsg] = useState<ChatMessage | null>(null);
  const [forwardedToast, setForwardedToast] = useState<string | null>(null);

  // 選取複製彈窗
  const [selectingCopyMsg, setSelectingCopyMsg] = useState<ChatMessage | null>(
    null
  );
  const [selectedSnippet, setSelectedSnippet] = useState("");

  // 雙擊愛心與心情拉炮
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

  // 全螢幕相片檢視器
  const [lightbox, setLightbox] = useState<{
    urls: string[];
    index: number;
  } | null>(null);

  // 回覆與左滑手勢
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [swipingMsgId, setSwipingMsgId] = useState<string | null>(null);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const touchStartRef = useRef<{
    id: string;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);

  // IG 風格長按選單狀態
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
  const pinStorageKey = `mini_msg_pin_${[currentUser.id, receiver.id]
    .sort()
    .join("_")}`;

  const fontSizeClass =
    settings?.fontSize === "sm"
      ? "text-[13px]"
      : settings?.fontSize === "lg"
      ? "text-[16px]"
      : "text-[15px]";

  const showToast = (msg: string) => {
    setToastText(msg);
    setTimeout(() => {
      setToastText((prev) => (prev === msg ? null : prev));
    }, 2200);
  };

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

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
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
    setLoading(true);
    const { data } = await supabase
      .from("messages")
      .select("*")
      .or(
        `and(sender_id.eq.${currentUser.id},receiver_id.eq.${receiver.id}),and(sender_id.eq.${receiver.id},receiver_id.eq.${currentUser.id})`
      )
      .order("created_at", { ascending: true })
      .limit(200);

    const list = ((data as ChatMessage[]) || []).filter(
      (m) => !m.is_unsent && !isDeletedForUser(m.deleted_by, currentUser.id)
    );
    setMessages(list);
    setLoading(false);
    scrollToBottom();
    await markIncomingAsRead();
  }, [currentUser.id, receiver.id, scrollToBottom, markIncomingAsRead]);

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

          setMessages((prev) =>
            prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
          );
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
            setMessages((prev) => prev.filter((m) => m.id !== updated.id));
            setPinnedMsgId((prev) => (prev === updated.id ? null : prev));
            setContextMenuMsg((prev) =>
              prev?.id === updated.id ? null : prev
            );
            return;
          }
          setMessages((prev) =>
            prev.map((m) => (m.id === updated.id ? updated : m))
          );
        }
      )
      .subscribe();

    return () => {
      if (typingClearTimer) clearTimeout(typingClearTimer);
      typingChannelRef.current = null;
      supabase.removeChannel(chatRoomChannel);
      supabase.removeChannel(msgChannel);
    };
  }, [currentUser.id, receiver.id, scrollToBottom, markIncomingAsRead]);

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
    setMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, reactions: nextMap } : m))
    );

    await supabase
      .from("messages")
      .update({ reactions: nextMap } as never)
      .eq("id", msg.id);
  };

  const handleDoubleTapHeart = async (msg: ChatMessage) => {
    if (msg.is_unsent) return;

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
    if (typeof window !== "undefined") {
      window.getSelection()?.removeAllRanges();
    }
    setShowMoreReactions(false);
    setShowMoreActions(false);
    setContextMenuMsg(msg);
  };

  const triggerReplyTo = (msg: ChatMessage) => {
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
      .select()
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
        .select()
        .single();
      data = fallbackRes.data;
      error = fallbackRes.error;
    }

    if (!error && data) {
      const sent = data as ChatMessage;
      if (targetReceiverId === receiver.id) {
        setMessages((prev) =>
          prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]
        );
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
    setTimeout(() => setForwardedToast(null), 2200);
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

    setMessages((prev) => prev.filter((m) => m.id !== msg.id));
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
    setMessages((prev) => prev.filter((m) => m.id !== msg.id));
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

  const handleMessageTouchStart = (
    e: React.TouchEvent,
    msg: ChatMessage
  ) => {
    if (msg.is_unsent) return;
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
      setSwipingMsgId(null);
      setSwipeOffset(0);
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
      setSwipingMsgId(msg.id);
      setSwipeOffset(Math.max(-72, dx));
    }
  };

  const handleMessageTouchEnd = (msg: ChatMessage) => {
    clearLongPress();
    const start = touchStartRef.current;

    if (swipingMsgId === msg.id && swipeOffset <= -48) {
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        navigator.vibrate(15);
      }
      triggerReplyTo(msg);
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

    setSwipingMsgId(null);
    setSwipeOffset(0);
    touchStartRef.current = null;
  };

  const scrollToMessageById = (targetId: string) => {
    const el = document.getElementById(`msg-item-${targetId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("ring-2", "ring-[#8b5cf6]", "rounded-3xl");
      setTimeout(() => {
        el.classList.remove("ring-2", "ring-[#8b5cf6]", "rounded-3xl");
      }, 1400);
    }
  };

  const visibleMessages = messages.filter(
    (m) => !m.is_unsent && !isDeletedForUser(m.deleted_by, currentUser.id)
  );

  const pinnedMessage = pinnedMsgId
    ? visibleMessages.find((m) => m.id === pinnedMsgId) || null
    : null;

  const displayedMessages = inChatQuery.trim()
    ? visibleMessages.filter((m) =>
        m.content?.toLowerCase().includes(inChatQuery.trim().toLowerCase())
      )
    : visibleMessages;

  const lastMyMessageId = [...visibleMessages]
    .reverse()
    .find((m) => m.sender_id === currentUser.id)?.id;

  return (
    <div
      style={NO_SELECT_STYLE}
      className="relative flex h-full w-full select-none flex-col bg-black text-white"
    >
      <style jsx>{`
        @keyframes igConfettiFall {
          0% {
            transform: translateY(-20px) rotate(0deg) scale(0.8);
            opacity: 1;
          }
          100% {
            transform: translateY(105dvh) rotate(360deg) scale(1.25);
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
              }}
              className="absolute select-none"
            >
              {p.emoji}
            </span>
          ))}
        </div>
      )}

      {(toastText || forwardedToast) && (
        <div className="pointer-events-none absolute left-1/2 top-16 z-40 -translate-x-1/2 rounded-full border border-white/10 bg-[#1c1c1f]/90 px-4 py-1.5 text-xs font-medium text-white shadow-[0_8px_24px_rgba(0,0,0,0.75)] backdrop-blur-xl">
          {toastText || forwardedToast}
        </div>
      )}

      {/* 毛玻璃極簡純黑頂部導覽列 */}
      <header className="z-20 flex items-center justify-between border-b border-white/[0.06] bg-black/80 px-3 py-2.5 backdrop-blur-2xl">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex h-9 w-9 items-center justify-center rounded-full text-white transition hover:bg-white/[0.08] active:scale-90"
            title="返回首頁"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="relative shrink-0">
            <Avatar
              username={safeReceiverName}
              avatarUrl={receiver?.avatar_url}
              size="md"
            />
            {isReceiverOnline && (
              <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-black bg-[#1cd14f] shadow-[0_0_8px_rgba(28,209,79,0.6)]" />
            )}
          </div>

          <div className="min-w-0">
            <h2 className="truncate text-[16px] font-bold leading-tight tracking-tight text-white">
              {safeReceiverName}
            </h2>
            <p className="mt-0.5 truncate text-[12px] text-[#8e8e93]">
              {isReceiverTyping ? (
                <span className="text-[#c084fc]">正在輸入...</span>
              ) : isReceiverOnline ? (
                "目前在線上"
              ) : (
                "離線"
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setShowInChatSearch((prev) => !prev);
              setInChatQuery("");
            }}
            className={`flex h-9 w-9 items-center justify-center rounded-full transition active:scale-90 ${
              showInChatSearch
                ? "bg-white/[0.12] text-white"
                : "text-white/90 hover:bg-white/[0.08]"
            }`}
            title="搜尋對話訊息"
          >
            <Search className="h-[18px] w-[18px]" />
          </button>
        </div>
      </header>

      {/* 對話內搜尋列 */}
      {showInChatSearch && (
        <div className="flex items-center gap-2.5 border-b border-white/[0.06] bg-[#0c0c0e]/95 px-3.5 py-2 backdrop-blur-xl">
          <Search className="h-4 w-4 text-[#8e8e93]" />
          <input
            type="text"
            value={inChatQuery}
            onChange={(e) => setInChatQuery(e.target.value)}
            placeholder="搜尋此聊天室訊息..."
            autoFocus
            className="min-w-0 flex-1 bg-transparent text-sm text-white placeholder-[#71717a] outline-none"
          />
          <button
            type="button"
            onClick={() => {
              setShowInChatSearch(false);
              setInChatQuery("");
            }}
            className="rounded-full bg-white/[0.08] px-2.5 py-1 text-xs font-medium text-[#d4d4d8] hover:text-white"
          >
            取消
          </button>
        </div>
      )}

      {/* 置頂訊息毛玻璃橫幅 */}
      {pinnedMessage && (
        <div
          onClick={() => scrollToMessageById(pinnedMessage.id)}
          className="flex cursor-pointer items-center justify-between gap-2 border-b border-white/[0.06] bg-[#121215]/90 px-4 py-2 backdrop-blur-xl transition hover:bg-[#1a1a1f]"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#8b5cf6]/15">
              <Pin className="h-3.5 w-3.5 text-[#a855f7]" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#c084fc]">
                已置頂訊息
              </p>
              <p className="truncate text-xs text-[#e4e4e7]">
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
            className="rounded-full p-1 text-[#8e8e93] hover:bg-white/[0.08] hover:text-white"
            title="取消置頂"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 訊息清單區域（深邃 OLED 純黑底） */}
      <div className="flex-1 space-y-2 overflow-x-hidden overflow-y-auto bg-black px-3.5 py-3.5">
        {loading ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-[#8b5cf6]" />
          </div>
        ) : displayedMessages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="rounded-full p-1 ring-1 ring-white/10">
              <Avatar
                username={safeReceiverName}
                avatarUrl={receiver?.avatar_url}
                size="lg"
              />
            </div>
            <p className="mt-3.5 text-base font-bold tracking-tight text-white">
              {safeReceiverName}
            </p>
            <p className="mt-1 max-w-[240px] text-xs leading-relaxed text-[#71717a]">
              雙擊訊息按愛心、左滑快速回覆、長按開啟心情拉炮選單
            </p>
          </div>
        ) : (
          displayedMessages.map((msg, idx) => {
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
            const galleryUrls = isGallery ? parseGalleryUrls(msg.file_url) : [];

            const repliedMsg = msg.reply_to_id
              ? visibleMessages.find((m) => m.id === msg.reply_to_id) || null
              : null;

            const reactionEntries = Object.entries(getMessageReactions(msg));
            const currentOffset = swipingMsgId === msg.id ? swipeOffset : 0;

            return (
              <div key={msg.id} className="space-y-1.5">
                {showCenterTimestamp && (
                  <div className="flex justify-center py-2.5">
                    <span className="rounded-full border border-white/[0.05] bg-white/[0.03] px-3 py-0.5 text-[11px] font-medium text-[#8e8e93]">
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
                  className="relative select-none transition-shadow"
                >
                  {currentOffset < -12 && (
                    <div
                      style={{
                        opacity: Math.min(1, Math.abs(currentOffset) / 48),
                        transform: `scale(${Math.min(
                          1.1,
                          0.75 + Math.abs(currentOffset) / 140
                        )})`,
                      }}
                      className="pointer-events-none absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-white/10 bg-[#1f1f23] text-white shadow-lg"
                    >
                      <Reply className="h-4 w-4" />
                    </div>
                  )}

                  <div
                    style={{
                      transform:
                        currentOffset !== 0
                          ? `translateX(${currentOffset}px)`
                          : undefined,
                      transition:
                        swipingMsgId === msg.id ? "none" : "transform 0.18s ease",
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
                      className={`flex max-w-[75%] flex-col ${
                        isMine ? "items-end" : "items-start"
                      }`}
                    >
                      {msg.reply_to_id && (
                        <button
                          type="button"
                          onClick={() => scrollToMessageById(msg.reply_to_id!)}
                          className="mb-1 max-w-full rounded-2xl border border-white/[0.06] bg-[#161619] px-3 py-1.5 text-left text-[11px] text-[#a1a1aa] transition hover:bg-[#1f1f24]"
                        >
                          <span className="block text-[10px] text-[#71717a]">
                            回覆{" "}
                            {repliedMsg
                              ? repliedMsg.sender_id === currentUser.id
                                ? "自己"
                                : safeReceiverName
                              : "已收回的訊息"}
                          </span>
                          <span className="line-clamp-1 text-[#e4e4e7]">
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
                            className={`grid gap-1 overflow-hidden rounded-[22px] border border-white/[0.08] bg-[#161619] p-1 ${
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
                                className="relative aspect-square w-24 overflow-hidden rounded-2xl bg-black sm:w-28"
                              >
                                <img
                                  src={imgUrl}
                                  alt={`相片 ${gIdx + 1}`}
                                  loading="lazy"
                                  className="h-full w-full object-cover"
                                />
                              </button>
                            ))}
                          </div>
                        ) : isSticker && msg.file_url ? (
                          <div className="relative">
                            <img
                              src={msg.file_url}
                              alt={msg.file_name || "貼圖"}
                              className="h-28 w-28 rounded-2xl object-contain sm:h-32 sm:w-32"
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
                            className="overflow-hidden rounded-[22px] border border-white/[0.08] bg-[#161619] shadow-lg"
                          >
                            <img
                              src={msg.file_url}
                              alt={msg.file_name || "圖片"}
                              className="max-h-64 max-w-full object-contain"
                            />
                          </button>
                        ) : (
                          <div
                            style={NO_SELECT_STYLE}
                            className={`select-none rounded-[22px] px-4 py-2.5 leading-snug break-words ${fontSizeClass} ${
                              isMine
                                ? "bg-gradient-to-br from-[#8b5cf6] via-[#7c3aed] to-[#5b21b6] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_4px_16px_rgba(109,40,217,0.25)]"
                                : "border border-white/[0.07] bg-[#1b1b1f] text-[#f4f4f5] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
                            }`}
                          >
                            {msg.content}
                          </div>
                        )}
                      </div>

                      {/* 翻譯結果顯示區 */}
                      {(translations[msg.id] || translatingId === msg.id) && (
                        <div className="mt-1 rounded-2xl border border-white/[0.07] bg-[#141417] px-3 py-1.5 text-xs text-[#e4e4e7]">
                          {translatingId === msg.id ? (
                            <span className="flex items-center gap-1.5 text-[#8e8e93]">
                              <Loader2 className="h-3 w-3 animate-spin text-[#a855f7]" />
                              翻譯中...
                            </span>
                          ) : (
                            <>
                              <span className="block text-[10px] font-medium text-[#c084fc]">
                                翻譯結果
                              </span>
                              <span>{translations[msg.id]}</span>
                            </>
                          )}
                        </div>
                      )}

                      {/* 左下／右下角小型黑底愛心反應膠囊 */}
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
                              className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#1e1e22] px-2 py-0.5 text-xs text-white shadow-md ring-2 ring-black transition active:scale-90"
                            >
                              <span>{emoji}</span>
                              {users.length > 1 && (
                                <span className="text-[10px] font-semibold text-[#d4d4d8]">
                                  {users.length}
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      )}

                      {/* 最後一則自己訊息的已讀狀態 */}
                      {isMine &&
                        msg.id === lastMyMessageId &&
                        settings?.readReceiptsEnabled && (
                          <div className="mt-1 flex items-center gap-1 pr-1.5 text-[11px] text-[#71717a]">
                            {msg.read_at ? (
                              <>
                                <CheckCheck className="h-3 w-3 text-[#a855f7]" />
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
          })
        )}

        {isReceiverTyping && (
          <div className="flex items-center gap-2 pt-1">
            <Avatar
              username={safeReceiverName}
              avatarUrl={receiver?.avatar_url}
              size="sm"
            />
            <div className="flex items-center gap-1 rounded-[22px] border border-white/[0.07] bg-[#1b1b1f] px-4 py-3">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#a1a1aa] [animation-delay:-0.3s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#a1a1aa] [animation-delay:-0.15s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#a1a1aa]" />
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* 正在回覆提示條 */}
      {replyingTo && (
        <div className="flex items-center justify-between gap-2 border-t border-white/[0.07] bg-[#121215]/95 px-4 py-2 backdrop-blur-xl">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-medium text-[#a1a1aa]">
              正在回覆{" "}
              <span className="font-semibold text-white">
                {replyingTo.sender_id === currentUser.id
                  ? "自己"
                  : safeReceiverName}
              </span>
            </p>
            <p className="truncate text-xs text-[#71717a]">
              {summarizeMessage(replyingTo)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setReplyingTo(null)}
            className="rounded-full p-1 text-[#8e8e93] hover:bg-white/[0.08] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {showPicker && (
        <StickerGifPicker
          currentUserId={currentUser.id}
          onSelectEmojiChar={(emoji) => setText((prev) => prev + emoji)}
          onSendMedia={handleSendStickerOrGif}
          onClose={() => setShowPicker(false)}
        />
      )}

      {/* 懸浮毛玻璃膠囊底部輸入列（圖示化傳送按鈕） */}
      <div className="bg-black/90 px-3 pb-2.5 pt-1.5 backdrop-blur-xl">
        <form
          onSubmit={handleSendText}
          className="flex items-center gap-2 rounded-full border border-white/[0.09] bg-[#18181b]/95 p-1.5 shadow-[0_8px_28px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.06)] transition-colors focus-within:border-white/[0.18]"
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

          {/* 左側立體漸層相機圓形按鈕 */}
          <button
            type="button"
            onClick={() => cameraInputRef.current?.click()}
            disabled={uploadingMedia}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-[#2563eb] to-[#38bdf8] text-white shadow-[0_2px_10px_rgba(56,189,248,0.3)] transition hover:brightness-110 active:scale-90"
            title="拍攝相片"
          >
            {uploadingMedia ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Camera className="h-[18px] w-[18px]" />
            )}
          </button>

          {/* 輸入框 */}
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
            className="min-w-0 flex-1 bg-transparent px-1.5 text-[15px] text-white placeholder-[#71717a] outline-none"
          />

          {text.trim() ? (
            <button
              type="submit"
              disabled={sending}
              aria-label="傳送訊息"
              title="傳送訊息"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-[#7c3aed] via-[#8b5cf6] to-[#c084fc] text-white shadow-[0_2px_12px_rgba(139,92,246,0.45),inset_0_1px_0_rgba(255,255,255,0.25)] transition duration-150 hover:brightness-110 active:scale-90 disabled:opacity-40"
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
                className="flex h-8 w-8 items-center justify-center rounded-full transition hover:bg-white/[0.08] active:scale-90"
                title="傳送相片（可一次多選）"
              >
                <ImageIcon className="h-[19px] w-[19px]" />
              </button>

              <button
                type="button"
                onClick={() => setShowPicker((prev) => !prev)}
                className={`flex h-8 w-8 items-center justify-center rounded-full transition active:scale-90 ${
                  showPicker ? "text-[#38bdf8]" : "hover:bg-white/[0.08]"
                }`}
                title="貼圖與 GIF"
              >
                <Smile className="h-[19px] w-[19px]" />
              </button>

              <button
                type="button"
                disabled={sending}
                onClick={handleSendQuickHeart}
                className="flex h-8 w-8 items-center justify-center rounded-full transition hover:bg-white/[0.08] active:scale-90"
                title="傳送大愛心"
              >
                <Heart className="h-[19px] w-[19px] fill-rose-500 text-rose-500 drop-shadow-[0_0_6px_rgba(244,63,94,0.4)]" />
              </button>
            </div>
          )}
        </form>
      </div>

      {/* 全螢幕相片檢視器 */}
      {lightbox && lightbox.urls.length > 0 && (
        <div
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-black/95 p-4 backdrop-blur-xl"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-3xl items-center justify-between text-white"
          >
            <span className="text-xs font-medium text-[#a1a1aa]">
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
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#1f1f23] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#3797f0]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>下載相片</span>
              </button>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="rounded-full border border-white/10 bg-[#1f1f23] p-2 text-white hover:bg-[#2c2c32]"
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
                onClick={() =>
                  setLightbox((prev) =>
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
                className="absolute left-2 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-black/70 text-white backdrop-blur-md"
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
                onClick={() =>
                  setLightbox((prev) =>
                    prev
                      ? {
                          ...prev,
                          index: (prev.index + 1) % prev.urls.length,
                        }
                      : null
                  )
                }
                className="absolute right-2 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-black/70 text-white backdrop-blur-md"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Instagram 長按選單（玻璃擬態質感＋停用文字反白＋選取複製功能） */}
      {contextMenuMsg && (
        <div
          style={NO_SELECT_STYLE}
          onContextMenu={(e) => e.preventDefault()}
          onClick={() => setContextMenuMsg(null)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/80 px-5 backdrop-blur-xl select-none"
        >
          <div
            style={NO_SELECT_STYLE}
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-sm flex-col items-center select-none"
          >
            {/* 頂部心情回應膠囊 */}
            <div className="w-full rounded-[28px] border border-white/10 bg-[#1c1c20]/95 px-3 py-2.5 shadow-[0_16px_40px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.08)]">
              <p className="mb-1.5 text-center text-[11px] font-medium text-[#a1a1aa]">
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
                      className={`flex h-10 w-10 items-center justify-center rounded-full text-2xl transition hover:scale-125 active:scale-95 ${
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
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.08] text-white transition hover:bg-white/[0.15]"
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
                      className="flex h-9 items-center justify-center rounded-xl text-xl hover:bg-white/10"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 被選取的訊息預覽氣泡與時間 */}
            <div className="my-3 flex w-full flex-col items-end">
              <div className="max-w-[82%] rounded-[22px] bg-gradient-to-br from-[#8b5cf6] via-[#7c3aed] to-[#5b21b6] px-4 py-2.5 text-[15px] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_8px_24px_rgba(109,40,217,0.35)]">
                <p className="line-clamp-3 break-words">
                  {summarizeMessage(contextMenuMsg)}
                </p>
              </div>
              <span className="mt-1 pr-2 text-[11px] text-[#a1a1aa]">
                {formatIgCenterTimestamp(contextMenuMsg.created_at)}
              </span>
            </div>

            {/* 右側對齊直立式毛玻璃功能表 */}
            <div
              style={NO_SELECT_STYLE}
              className="w-60 self-end divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/10 bg-[#1c1c20]/95 shadow-[0_20px_50px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.08)] select-none"
            >
              <button
                type="button"
                onClick={() => triggerReplyTo(contextMenuMsg)}
                className="flex w-full items-center gap-3.5 px-4 py-3 text-[15px] font-medium text-white transition hover:bg-white/[0.07]"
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
                className="flex w-full items-center gap-3.5 px-4 py-3 text-[15px] font-medium text-white transition hover:bg-white/[0.07]"
              >
                <Send className="h-[18px] w-[18px] text-white/90" />
                <span>轉寄</span>
              </button>

              {contextMenuMsg.content && (
                <button
                  type="button"
                  onClick={() => handleCopyMessageText(contextMenuMsg)}
                  className="flex w-full items-center gap-3.5 px-4 py-3 text-[15px] font-medium text-white transition hover:bg-white/[0.07]"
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
                  className="flex w-full items-center gap-3.5 px-4 py-3 text-[15px] font-medium text-white transition hover:bg-white/[0.07]"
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
                  className="flex w-full items-center gap-3.5 px-4 py-3 text-[15px] font-medium text-white transition hover:bg-white/[0.07]"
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
                className="flex w-full items-center gap-3.5 px-4 py-3 text-[15px] font-medium text-white transition hover:bg-white/[0.07]"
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
                  className="flex w-full items-center gap-3.5 px-4 py-3 text-[15px] font-medium text-[#ff4d4f] transition hover:bg-white/[0.07]"
                >
                  <Undo2 className="h-[18px] w-[18px] text-[#ff4d4f]" />
                  <span>收回訊息</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowMoreActions((prev) => !prev)}
                className="flex w-full items-center justify-between px-4 py-3 text-[15px] font-medium text-white transition hover:bg-white/[0.07]"
              >
                <span className="flex items-center gap-3.5">
                  <MoreHorizontal className="h-[18px] w-[18px] text-white/90" />
                  <span>更多</span>
                </span>
                <ChevronRight
                  className={`h-4 w-4 text-[#a1a1aa] transition-transform ${
                    showMoreActions ? "rotate-90" : ""
                  }`}
                />
              </button>

              {showMoreActions && (
                <div className="bg-[#151518]">
                  {(contextMenuMsg.file_type === "image/gif" ||
                    contextMenuMsg.file_type === "sticker/image") &&
                    contextMenuMsg.file_url && (
                      <button
                        type="button"
                        onClick={() => handleSaveGifToAccount(contextMenuMsg)}
                        className="flex w-full items-center gap-3.5 px-4 py-2.5 text-sm font-medium text-[#c084fc] hover:bg-white/[0.07]"
                      >
                        <BookmarkPlus className="h-4 w-4" />
                        <span>收藏 GIF 到帳號</span>
                      </button>
                    )}

                  <button
                    type="button"
                    onClick={() => handleDeleteForMe(contextMenuMsg)}
                    className="flex w-full items-center gap-3.5 px-4 py-2.5 text-sm font-medium text-[#ff4d4f] hover:bg-white/[0.07]"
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

      {/* 專屬「選取複製」局部反白視窗 */}
      {selectingCopyMsg && selectingCopyMsg.content && (
        <div
          onClick={() => {
            if (typeof window !== "undefined") {
              window.getSelection()?.removeAllRanges();
            }
            setSelectingCopyMsg(null);
            setSelectedSnippet("");
          }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-4 backdrop-blur-xl sm:items-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl border border-white/10 bg-[#1c1c20] p-5 shadow-2xl"
          >
            <div className="mb-2 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-white">選取複製</h3>
                <p className="mt-0.5 text-xs text-[#a1a1aa]">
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
                className="rounded-full p-1.5 text-[#a1a1aa] hover:bg-white/[0.08] hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div
              style={ALLOW_SELECT_STYLE}
              className="mt-3 max-h-60 overflow-y-auto rounded-2xl border border-white/10 bg-[#111114] p-4 text-[16px] leading-relaxed text-white select-text break-words whitespace-pre-wrap selection:bg-[#8b5cf6] selection:text-white"
            >
              {selectingCopyMsg.content}
            </div>

            <div className="mt-2.5 rounded-xl border border-white/[0.05] bg-[#141417] px-3 py-2 text-xs text-[#a1a1aa]">
              {selectedSnippet.trim() ? (
                <p className="truncate text-[#d8b4fe]">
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
                className="rounded-xl border border-white/10 bg-white/[0.06] py-2.5 text-xs font-semibold text-white transition hover:bg-white/[0.12]"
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
                className={`rounded-xl py-2.5 text-xs font-semibold text-white transition ${
                  selectedSnippet.trim()
                    ? "bg-gradient-to-r from-[#7c3aed] to-[#3b82f6] shadow-lg hover:brightness-110"
                    : "bg-white/[0.08] text-white/50"
                }`}
              >
                複製選取文字
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 轉寄訊息選擇好友彈窗 */}
      {forwardingMsg && (
        <div
          onClick={() => setForwardingMsg(null)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-4 backdrop-blur-xl sm:items-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl border border-white/10 bg-[#1c1c20] p-4 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-bold text-white">轉寄給好友</h3>
              <button
                type="button"
                onClick={() => setForwardingMsg(null)}
                className="rounded-full p-1 text-[#a1a1aa] hover:bg-white/[0.08] hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="max-h-72 space-y-1.5 overflow-y-auto">
              {friends.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#71717a]">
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
                      <span className="truncate text-sm font-medium text-white">
                        {friend.username || "好友"}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleForwardToFriend(friend)}
                      className="rounded-full bg-gradient-to-r from-[#7c3aed] to-[#3b82f6] px-3.5 py-1.5 text-xs font-semibold text-white shadow transition hover:brightness-110 active:scale-95"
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
