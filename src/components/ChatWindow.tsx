"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Heart,
  ImagePlus,
  Loader2,
  Reply,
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
  onBack: () => void;
  onMessagesRead?: (friendId: string) => void;
  onMessageSent?: (msg: Message) => void;
}

const QUICK_REACTIONS = ["❤️", "😂", "😮", "😢", "😡", "👍", "🔥"];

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

export default function ChatWindow({
  currentUser,
  receiver,
  settings,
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
  const [isReceiverOnline, setIsReceiverOnline] = useState(false);
  const [isReceiverTyping, setIsReceiverTyping] = useState(false);

  // 雙擊愛心動畫與本地備援狀態
  const [heartBurstMsgId, setHeartBurstMsgId] = useState<string | null>(null);
  const [localReactions, setLocalReactions] = useState<
    Record<string, ReactionMap>
  >({});
  const heartBurstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTapRef = useRef<{ id: string; time: number } | null>(null);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 全螢幕相片燈箱預覽（支援多圖切換與下載）
  const [lightbox, setLightbox] = useState<{
    urls: string[];
    index: number;
  } | null>(null);

  // 左滑回覆狀態
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [swipingMsgId, setSwipingMsgId] = useState<string | null>(null);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const touchStartRef = useRef<{
    id: string;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);

  // 長按對話操作列表狀態
  const [contextMenuMsg, setContextMenuMsg] = useState<ChatMessage | null>(
    null
  );
  const [copiedToast, setCopiedToast] = useState(false);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFiredRef = useRef(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const typingChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(
    null
  );
  const lastTypingSentRef = useRef<number>(0);

  const fontSizeClass =
    settings.fontSize === "sm"
      ? "text-xs"
      : settings.fontSize === "lg"
      ? "text-base"
      : "text-sm";

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    });
  }, []);

  const markIncomingAsRead = useCallback(async () => {
    const now = new Date().toISOString();
    await supabase
      .from("messages")
      .update({ read_at: now })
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
      (m) => !m.deleted_by?.includes(currentUser.id)
    );
    setMessages(list);
    setLoading(false);
    scrollToBottom();
    await markIncomingAsRead();
  }, [currentUser.id, receiver.id, scrollToBottom, markIncomingAsRead]);

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

  // 即時線上狀態（Presence）、打字中廣播與訊息／愛心反應同步
  useEffect(() => {
    const presenceChannel = supabase.channel("global-online-presence", {
      config: { presence: { key: currentUser.id } },
    });

    presenceChannel
      .on("presence", { event: "sync" }, () => {
        const state = presenceChannel.presenceState();
        setIsReceiverOnline(Boolean(state[receiver.id]?.length));
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await presenceChannel.track({
            user_id: currentUser.id,
            online_at: new Date().toISOString(),
          });
        }
      });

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

          if (!isRelevant || msg.deleted_by?.includes(currentUser.id)) return;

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
          if (updated.deleted_by?.includes(currentUser.id)) {
            setMessages((prev) => prev.filter((m) => m.id !== updated.id));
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
      supabase.removeChannel(presenceChannel);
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

  const getMessageReactions = (msg: ChatMessage): ReactionMap => {
    if (localReactions[msg.id]) {
      return localReactions[msg.id];
    }
    return normalizeReactions(msg.reactions);
  };

  // 切換訊息氣泡上的表情反應（支援雙擊愛心與長按快捷表情）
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

    // 立即更新畫面反應徽章
    setLocalReactions((prev) => ({ ...prev, [msg.id]: nextMap }));
    setMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, reactions: nextMap } : m))
    );

    // 同步寫入 Supabase 資料庫讓對方即時看到愛心
    await supabase
      .from("messages")
      .update({ reactions: nextMap })
      .eq("id", msg.id);
  };

  // 雙擊訊息氣泡觸發大愛心動畫＋按愛心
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

  const triggerReplyTo = (msg: ChatMessage) => {
    setReplyingTo(msg);
    setContextMenuMsg(null);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  };

  const insertMessage = async (payload: {
    content?: string | null;
    file_url?: string | null;
    file_type?: string | null;
    file_name?: string | null;
    reply_to_id?: string | null;
  }) => {
    const baseRow = {
      sender_id: currentUser.id,
      receiver_id: receiver.id,
      content: payload.content ?? null,
      file_url: payload.file_url ?? null,
      file_type: payload.file_type ?? null,
      file_name: payload.file_name ?? null,
    };

    let { data, error } = await supabase
      .from("messages")
      .insert(
        payload.reply_to_id
          ? { ...baseRow, reply_to_id: payload.reply_to_id }
          : baseRow
      )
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
        })
        .select()
        .single();
      data = fallbackRes.data;
      error = fallbackRes.error;
    }

    if (!error && data) {
      const sent = data as ChatMessage;
      setMessages((prev) =>
        prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]
      );
      if (settings.sendSoundEnabled) {
        playSendChime();
      }
      onMessageSent?.(sent);
      scrollToBottom();

      fetch("/api/push/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          receiverId: receiver.id,
          senderId: currentUser.id,
          title: currentUser.username,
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
    await insertMessage({ content: trimmed, reply_to_id: replyId });
    setSending(false);
  };

  // 輸入框空白時點擊右側愛心按鈕直接傳送大愛心（IG 經典快捷愛心）
  const handleSendQuickHeart = async () => {
    if (sending) return;
    const replyId = replyingTo?.id || null;
    setSending(true);
    setReplyingTo(null);
    await insertMessage({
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
    await insertMessage({
      file_url: payload.file_url,
      file_type: payload.file_type,
      file_name: payload.file_name,
      reply_to_id: replyId,
    });
  };

  // 支援一次選取並上傳多張相片（單張直接送出，多張自動打包為 image/gallery 相簿）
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
        await insertMessage({
          file_url: validUploads[0].url,
          file_type: validUploads[0].type,
          file_name: validUploads[0].name,
          reply_to_id: replyId,
        });
      } else if (validUploads.length > 1) {
        await insertMessage({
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

  const handleSaveGifToAccount = async (msg: ChatMessage) => {
    if (!msg.file_url) return;
    const { item } = await saveExistingGifToAccount(
      currentUser.id,
      msg.file_url,
      msg.file_name || "saved.gif"
    );
    if (item) {
      setSavedGifUrls((prev) => ({ ...prev, [msg.file_url!]: true }));
    }
    setContextMenuMsg(null);
  };

  const handleCopyMessageText = async (msg: ChatMessage) => {
    if (!msg.content) return;
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedToast(true);
      setTimeout(() => setCopiedToast(false), 2000);
    } catch {
      // 忽略剪貼簿權限限制
    }
    setContextMenuMsg(null);
  };

  const handleUnsendMessage = async (msg: ChatMessage) => {
    setContextMenuMsg(null);
    if (msg.sender_id !== currentUser.id) return;
    await supabase
      .from("messages")
      .update({
        is_unsent: true,
        content: null,
        file_url: null,
        reactions: {},
      })
      .eq("id", msg.id);
  };

  const handleDeleteForMe = async (msg: ChatMessage) => {
    setContextMenuMsg(null);
    const nextDeleted = Array.from(
      new Set([...(msg.deleted_by || []), currentUser.id])
    );
    setMessages((prev) => prev.filter((m) => m.id !== msg.id));
    await supabase
      .from("messages")
      .update({ deleted_by: nextDeleted })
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

  // 避免雙擊相片按愛心時誤觸單擊放大燈箱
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

  // 手勢處理：雙擊愛心 + 左滑回覆 + 長按開啟對話選單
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
      setContextMenuMsg(msg);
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
      el.classList.add("ring-2", "ring-indigo-400/70", "rounded-2xl");
      setTimeout(() => {
        el.classList.remove("ring-2", "ring-indigo-400/70", "rounded-2xl");
      }, 1400);
    }
  };

  return (
    <div className="relative flex h-full w-full flex-col bg-[#0c0c0f]">
      {/* 複製成功提示 */}
      {copiedToast && (
        <div className="pointer-events-none absolute left-1/2 top-16 z-40 -translate-x-1/2 rounded-full border border-zinc-700 bg-zinc-900/95 px-3.5 py-1 text-xs font-medium text-zinc-100 shadow-lg">
          已複製訊息文字
        </div>
      )}

      {/* 頂部聊天對象標題列（含即時線上狀態與輸入狀態） */}
      <header className="flex items-center justify-between border-b border-zinc-800/80 bg-[#111114] px-3.5 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="rounded-full p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white md:hidden"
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
            <span
              className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#111114] ${
                isReceiverOnline ? "bg-emerald-500" : "bg-zinc-600"
              }`}
            />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-white">
              {receiver.username}
            </h2>
            <p className="flex items-center gap-1.5 text-[11px] text-zinc-400">
              {isReceiverTyping ? (
                <span className="font-medium text-indigo-400">正在輸入...</span>
              ) : (
                <>
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isReceiverOnline ? "bg-emerald-400" : "bg-zinc-600"
                    }`}
                  />
                  <span>{isReceiverOnline ? "線上中" : "離線"}</span>
                </>
              )}
            </p>
          </div>
        </div>
      </header>

      {/* 訊息列表區（支援雙擊愛心、表情徽章、多張相片網格、左滑回覆與長按選單） */}
      <div className="flex-1 space-y-2.5 overflow-x-hidden overflow-y-auto px-3.5 py-4">
        {loading ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <Avatar
              username={receiver.username}
              avatarUrl={receiver.avatar_url}
              size="lg"
              ring
            />
            <p className="mt-3 text-sm font-semibold text-zinc-200">
              {receiver.username}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              雙擊訊息可按愛心、左滑快速回覆、長按開啟功能選單
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.sender_id === currentUser.id;
            const isSticker =
              msg.file_type === "sticker/builtin" ||
              msg.file_type === "sticker/image";
            const isGif =
              msg.file_type === "image/gif" ||
              msg.file_type === "sticker/image";
            const isGallery = msg.file_type === "image/gallery";
            const galleryUrls = isGallery ? parseGalleryUrls(msg.file_url) : [];

            const repliedMsg = msg.reply_to_id
              ? messages.find((m) => m.id === msg.reply_to_id) || null
              : null;

            const reactionEntries = Object.entries(getMessageReactions(msg));
            const currentOffset = swipingMsgId === msg.id ? swipeOffset : 0;

            if (msg.is_unsent) {
              return (
                <div
                  key={msg.id}
                  className={`flex ${isMine ? "justify-end" : "justify-start"}`}
                >
                  <span className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 px-3 py-1.5 text-xs italic text-zinc-500">
                    {isMine
                      ? "你已收回一則訊息"
                      : `${receiver.username} 已收回一則訊息`}
                  </span>
                </div>
              );
            }

            return (
              <div
                id={`msg-item-${msg.id}`}
                key={msg.id}
                onDoubleClick={() => handleDoubleTapHeart(msg)}
                onTouchStart={(e) => handleMessageTouchStart(e, msg)}
                onTouchMove={(e) => handleMessageTouchMove(e, msg)}
                onTouchEnd={() => handleMessageTouchEnd(msg)}
                onTouchCancel={() => handleMessageTouchEnd(msg)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setContextMenuMsg(msg);
                }}
                className="relative select-none transition-shadow"
              >
                {/* 左滑時在右側顯示回覆圖示指示器 */}
                {currentOffset < -12 && (
                  <div
                    style={{
                      opacity: Math.min(1, Math.abs(currentOffset) / 48),
                      transform: `scale(${Math.min(
                        1.1,
                        0.75 + Math.abs(currentOffset) / 140
                      )})`,
                    }}
                    className="pointer-events-none absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-indigo-600/90 text-white shadow-lg"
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
                      username={receiver.username}
                      avatarUrl={receiver.avatar_url}
                      size="sm"
                    />
                  )}

                  <div
                    className={`flex max-w-[78%] flex-col ${
                      isMine ? "items-end" : "items-start"
                    }`}
                  >
                    {/* 被回覆的原始訊息引用區塊 */}
                    {msg.reply_to_id && (
                      <button
                        type="button"
                        onClick={() => scrollToMessageById(msg.reply_to_id!)}
                        className="mb-1 max-w-full rounded-xl border border-zinc-800 bg-zinc-900/80 px-2.5 py-1 text-left text-[11px] text-zinc-400 transition hover:border-indigo-500/40 hover:text-zinc-200"
                      >
                        <span className="font-semibold text-indigo-400">
                          回覆{" "}
                          {repliedMsg
                            ? repliedMsg.sender_id === currentUser.id
                              ? "自己"
                              : receiver.username
                            : "訊息"}
                          ：
                        </span>
                        <span className="line-clamp-1">
                          {summarizeMessage(repliedMsg)}
                        </span>
                      </button>
                    )}

                    {/* 氣泡外層容器（承載雙擊愛心爆發動畫） */}
                    <div className="relative">
                      {heartBurstMsgId === msg.id && (
                        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
                          <span className="absolute h-14 w-14 animate-ping rounded-full bg-rose-500/40" />
                          <Heart className="h-12 w-12 fill-rose-500 text-rose-500 drop-shadow-[0_4px_16px_rgba(244,63,94,0.85)]" />
                        </div>
                      )}

                      {/* 1. 多張相片相簿網格渲染 */}
                      {isGallery && galleryUrls.length > 0 ? (
                        <div
                          className={`grid gap-1.5 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/90 p-1.5 ${
                            galleryUrls.length === 2 || galleryUrls.length === 4
                              ? "grid-cols-2"
                              : "grid-cols-3"
                          }`}
                        >
                          {galleryUrls.map((imgUrl, idx) => (
                            <button
                              key={`${msg.id}-img-${idx}`}
                              type="button"
                              onClick={() =>
                                handleImageClickWithDoubleTapGuard(
                                  msg,
                                  galleryUrls,
                                  idx
                                )
                              }
                              className="group/item relative aspect-square w-24 overflow-hidden rounded-xl bg-zinc-950 sm:w-28"
                            >
                              <img
                                src={imgUrl}
                                alt={`相片 ${idx + 1}`}
                                loading="lazy"
                                className="h-full w-full object-cover transition group-hover/item:scale-105"
                              />
                            </button>
                          ))}
                        </div>
                      ) : isSticker && msg.file_url ? (
                        /* 2. 貼圖、大愛心與自訂 GIF 無白邊渲染 */
                        <div className="relative">
                          <img
                            src={msg.file_url}
                            alt={msg.file_name || "貼圖"}
                            className="h-28 w-28 rounded-2xl object-contain sm:h-32 sm:w-32"
                          />
                        </div>
                      ) : msg.file_url && msg.file_type?.startsWith("image/") ? (
                        /* 3. 單張相片或線上 GIF 渲染（點擊可放大與下載，雙擊按愛心） */
                        <button
                          type="button"
                          onClick={() =>
                            handleImageClickWithDoubleTapGuard(
                              msg,
                              [msg.file_url!],
                              0
                            )
                          }
                          className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900"
                        >
                          <img
                            src={msg.file_url}
                            alt={msg.file_name || "圖片"}
                            className="max-h-64 max-w-full object-contain"
                          />
                        </button>
                      ) : (
                        /* 4. 純文字訊息氣泡 */
                        <div
                          className={`rounded-2xl px-3.5 py-2 leading-relaxed break-words ${fontSizeClass} ${
                            isMine
                              ? "bg-gradient-to-r from-indigo-500 via-blue-600 to-violet-600 text-white"
                              : "border border-zinc-800/90 bg-zinc-900 text-zinc-100"
                          }`}
                        >
                          {msg.content}
                        </div>
                      )}
                    </div>

                    {/* IG 風格氣泡底部表情反應徽章列 */}
                    {reactionEntries.length > 0 && (
                      <div
                        className={`-mt-1.5 z-10 flex flex-wrap items-center gap-1 ${
                          isMine ? "justify-end pr-1" : "justify-start pl-1"
                        }`}
                      >
                        {reactionEntries.map(([emoji, users]) => {
                          const iReacted = users.includes(currentUser.id);
                          return (
                            <button
                              key={`${msg.id}-rx-${emoji}`}
                              type="button"
                              onClick={() => handleToggleReaction(msg, emoji)}
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs shadow-md transition active:scale-95 ${
                                iReacted
                                  ? "border-indigo-500/60 bg-[#222233] text-white"
                                  : "border-zinc-700/80 bg-[#18181f] text-zinc-200 hover:border-zinc-600"
                              }`}
                            >
                              <span>{emoji}</span>
                              {users.length > 1 && (
                                <span className="text-[10px] font-semibold text-zinc-300">
                                  {users.length}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* 時間、已讀狀態與快捷操作 */}
                    <div className="mt-1 flex items-center gap-2 px-1 text-[10px] text-zinc-500">
                      <span>
                        {new Date(msg.created_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>

                      {isMine && settings.readReceiptsEnabled && (
                        <span className="inline-flex items-center text-indigo-400">
                          {msg.read_at ? (
                            <CheckCheck className="h-3 w-3" />
                          ) : (
                            <Check className="h-3 w-3 text-zinc-500" />
                          )}
                        </span>
                      )}

                      {isGif && msg.file_url && (
                        <button
                          type="button"
                          onClick={() => handleSaveGifToAccount(msg)}
                          className="inline-flex items-center gap-0.5 text-indigo-400 hover:text-indigo-300"
                        >
                          {savedGifUrls[msg.file_url] ? (
                            <>
                              <BookmarkCheck className="h-3 w-3" />
                              <span>已存至帳號</span>
                            </>
                          ) : (
                            <>
                              <BookmarkPlus className="h-3 w-3" />
                              <span>收藏 GIF</span>
                            </>
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => triggerReplyTo(msg)}
                        className="opacity-0 transition hover:text-indigo-400 group-hover:opacity-100"
                        title="回覆"
                      >
                        <Reply className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}

        {/* 對方正在輸入中動態氣泡 */}
        {isReceiverTyping && (
          <div className="flex items-center gap-2">
            <Avatar
              username={receiver.username}
              avatarUrl={receiver.avatar_url}
              size="sm"
            />
            <div className="flex items-center gap-1 rounded-2xl border border-zinc-800/90 bg-zinc-900 px-3.5 py-2.5">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.3s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.15s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400" />
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* 左滑／長按觸發的「正在回覆」預覽橫幅 */}
      {replyingTo && (
        <div className="flex items-center justify-between gap-2 border-t border-indigo-500/30 bg-[#15151c] px-3.5 py-2">
          <div className="min-w-0 flex-1 border-l-2 border-indigo-500 pl-2.5">
            <p className="text-[11px] font-semibold text-indigo-400">
              正在回覆{" "}
              {replyingTo.sender_id === currentUser.id
                ? "自己"
                : receiver.username}
            </p>
            <p className="truncate text-xs text-zinc-300">
              {summarizeMessage(replyingTo)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setReplyingTo(null)}
            className="rounded-full p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 線上 Emoji / 貼圖 / GIF 與帳號永久 GIF 選擇器 */}
      {showPicker && (
        <StickerGifPicker
          currentUserId={currentUser.id}
          onSelectEmojiChar={(emoji) => setText((prev) => prev + emoji)}
          onSendMedia={handleSendStickerOrGif}
          onClose={() => setShowPicker(false)}
        />
      )}

      {/* 底部輸入列（支援多選相片與輸入框空白時一鍵愛心） */}
      <form
        onSubmit={handleSendText}
        className="flex items-center gap-2 border-t border-zinc-800/80 bg-[#111114] px-3 py-2.5"
      >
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
          onClick={() => mediaInputRef.current?.click()}
          disabled={uploadingMedia}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-zinc-400 transition hover:bg-zinc-800 hover:text-indigo-400"
          title="傳送相片（可一次多選）"
        >
          {uploadingMedia ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ImagePlus className="h-4 w-4" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setShowPicker((prev) => !prev)}
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition ${
            showPicker
              ? "bg-indigo-600 text-white"
              : "bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-indigo-400"
          }`}
          title="線上 Emoji / 貼圖 / GIF"
        >
          <Smile className="h-4 w-4" />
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
          placeholder={`傳訊息給 ${receiver.username}...`}
          className="min-w-0 flex-1 rounded-full border border-zinc-800 bg-zinc-900/90 px-4 py-2 text-base text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-indigo-500 sm:text-sm"
        />

        {text.trim() ? (
          <button
            type="submit"
            disabled={sending}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-r from-indigo-500 to-violet-600 text-white shadow transition hover:brightness-110 disabled:opacity-40"
            title="傳送訊息"
          >
            <Send className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            disabled={sending}
            onClick={handleSendQuickHeart}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-rose-500 transition hover:bg-rose-950/50 active:scale-90 disabled:opacity-40"
            title="傳送愛心"
          >
            <Heart className="h-5 w-5 fill-rose-500" />
          </button>
        )}
      </form>

      {/* 全螢幕相片燈箱預覽（支援多張相片左右切換與下載） */}
      {lightbox && lightbox.urls.length > 0 && (
        <div
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-black/95 p-4 backdrop-blur-md"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-3xl items-center justify-between text-zinc-200"
          >
            <span className="text-xs font-medium text-zinc-400">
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
                className="inline-flex items-center gap-1.5 rounded-full bg-zinc-800 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-600"
              >
                <Download className="h-3.5 w-3.5" />
                <span>下載相片</span>
              </button>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="rounded-full bg-zinc-800 p-2 text-zinc-300 hover:bg-zinc-700 hover:text-white"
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
                className="absolute left-2 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/70 text-white transition hover:bg-indigo-600"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
            )}

            <img
              src={lightbox.urls[lightbox.index]}
              alt="預覽圖片"
              className="max-h-[80dvh] max-w-full rounded-xl object-contain"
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
                className="absolute right-2 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/70 text-white transition hover:bg-indigo-600"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* 長按對話彈出的快捷表情反應列與功能選單列表 */}
      {contextMenuMsg && (
        <div
          onClick={() => setContextMenuMsg(null)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 backdrop-blur-sm sm:items-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs space-y-2.5"
          >
            {/* 快捷表情反應列（直接掛載於訊息氣泡上） */}
            <div className="flex items-center justify-between rounded-full border border-zinc-800 bg-[#181820] px-2.5 py-2 shadow-2xl">
              {QUICK_REACTIONS.map((emoji) => {
                const currentMap = getMessageReactions(contextMenuMsg);
                const isSelected = Boolean(
                  currentMap[emoji]?.includes(currentUser.id)
                );
                return (
                  <button
                    key={emoji}
                    type="button"
                    onClick={async () => {
                      const target = contextMenuMsg;
                      setContextMenuMsg(null);
                      await handleToggleReaction(target, emoji);
                    }}
                    className={`flex h-9 w-9 items-center justify-center rounded-full text-xl transition hover:scale-125 active:scale-95 ${
                      isSelected ? "bg-indigo-600/35 ring-1 ring-indigo-400" : ""
                    }`}
                  >
                    {emoji}
                  </button>
                );
              })}
            </div>

            {/* 訊息內容預覽與操作列表 */}
            <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-[#181820] shadow-2xl">
              <div className="border-b border-zinc-800/80 px-4 py-2.5 text-xs text-zinc-400">
                <p className="truncate">{summarizeMessage(contextMenuMsg)}</p>
              </div>

              <div className="divide-y divide-zinc-800/70">
                <button
                  type="button"
                  onClick={() => triggerReplyTo(contextMenuMsg)}
                  className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium text-zinc-100 transition hover:bg-zinc-800/80"
                >
                  <span>回覆訊息</span>
                  <Reply className="h-4 w-4 text-indigo-400" />
                </button>

                {contextMenuMsg.content && (
                  <button
                    type="button"
                    onClick={() => handleCopyMessageText(contextMenuMsg)}
                    className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium text-zinc-100 transition hover:bg-zinc-800/80"
                  >
                    <span>複製文字</span>
                    <Copy className="h-4 w-4 text-zinc-400" />
                  </button>
                )}

                {(contextMenuMsg.file_type === "image/gif" ||
                  contextMenuMsg.file_type === "sticker/image") &&
                  contextMenuMsg.file_url && (
                    <button
                      type="button"
                      onClick={() => handleSaveGifToAccount(contextMenuMsg)}
                      className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium text-indigo-300 transition hover:bg-zinc-800/80"
                    >
                      <span>收藏 GIF 到帳號</span>
                      <BookmarkPlus className="h-4 w-4 text-indigo-400" />
                    </button>
                  )}

                {contextMenuMsg.sender_id === currentUser.id && (
                  <button
                    type="button"
                    onClick={() => handleUnsendMessage(contextMenuMsg)}
                    className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium text-amber-400 transition hover:bg-zinc-800/80"
                  >
                    <span>收回訊息</span>
                    <Undo2 className="h-4 w-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleDeleteForMe(contextMenuMsg)}
                  className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium text-rose-400 transition hover:bg-zinc-800/80"
                >
                  <span>從我的畫面刪除</span>
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
