"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertOctagon,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Copy,
  CornerUpLeft,
  Download,
  FileText,
  Image as ImageIcon,
  Languages,
  Loader2,
  MoreHorizontal,
  Paperclip,
  Pin,
  Plus,
  RotateCcw,
  Send,
  Smile,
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

const PRIMARY_REACTIONS = ["❤️", "😂", "😮", "😢", "😡", "👍"];
const EXTRA_REACTIONS = ["🔥", "🎉", "🥰", "🙏", "👏", "💯"];
const SWIPE_TRIGGER_THRESHOLD = -52;
const SWIPE_MAX_OFFSET = -76;

function formatFileSize(bytes?: number | null) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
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
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [showStickerPicker, setShowStickerPicker] = useState(false);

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
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const msgPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const typingChannelRef = useRef<RealtimeChannel | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const stopTypingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peerTypingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  const roomId = [currentUser.id, receiver.id].sort().join("-");
  const pinStorageKey = `mini_message_pinned_${roomId}`;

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

  useEffect(() => {
    try {
      const savedPin = window.localStorage.getItem(pinStorageKey);
      setPinnedMsgId(savedPin || null);
    } catch {
      setPinnedMsgId(null);
    }
  }, [pinStorageKey]);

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
  }, [messages.length, isPeerTyping, showStickerPicker]);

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

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError("");
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 50 * 1024 * 1024) {
      setUploadError("檔案大小超過 50MB 上限");
      e.target.value = "";
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);

    setSelectedFile(file);
    if (file.type.startsWith("image/") || file.type.startsWith("video/")) {
      setPreviewUrl(URL.createObjectURL(file));
    } else {
      setPreviewUrl(null);
    }
    e.target.value = "";
  };

  const clearSelectedFile = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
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

  const uploadAndSendFile = async (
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
      const ext = file.name.includes(".")
        ? file.name.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "") || "gif"
        : file.type === "image/gif"
        ? "gif"
        : file.type === "image/webp"
        ? "webp"
        : "png";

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

      const finalFileType = asKeyboardSticker
        ? "sticker/image"
        : file.type || "application/octet-stream";

      const { data: inserted, error: insertErr } = await supabase
        .from("messages")
        .insert({
          sender_id: currentUser.id,
          receiver_id: receiver.id,
          content: captionText.trim() || "",
          file_url: publicData.publicUrl,
          file_name: file.name || `sticker.${ext}`,
          file_type: finalFileType,
          file_size: file.size,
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
    const pastedFile = files[0];
    const isStickerOrGif =
      pastedFile.type === "image/gif" ||
      pastedFile.type === "image/webp" ||
      (pastedFile.type.startsWith("image/") && !text.trim());

    const currentCaption = text;
    setText("");
    setShowStickerPicker(false);
    await uploadAndSendFile(pastedFile, currentCaption, isStickerOrGif);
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
    if (!text.trim() && !selectedFile) return;

    if (stopTypingTimerRef.current) clearTimeout(stopTypingTimerRef.current);
    lastTypingSentRef.current = 0;
    sendTypingSignal(false);
    setShowStickerPicker(false);

    if (selectedFile) {
      const fileToSend = selectedFile;
      const caption = text;
      setText("");
      clearSelectedFile();
      await uploadAndSendFile(fileToSend, caption, false);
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
      ? "text-xs"
      : settings.fontSize === "lg"
      ? "text-base"
      : "text-sm";

  const renderMessageContentBody = (msg: Message, isMine: boolean) => {
    const isBuiltinSticker = msg.file_type === "sticker/builtin";
    const isImageSticker = msg.file_type === "sticker/image";
    const isImage = !isImageSticker && msg.file_type?.startsWith("image/");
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

    return (
      <div
        className={`relative select-none rounded-2xl px-3.5 py-2.5 ${fontSizeClass} transition ${
          isMine
            ? "rounded-br-sm bg-gradient-to-br from-indigo-500 via-blue-600 to-violet-600 text-white shadow-md shadow-indigo-950/40"
            : "rounded-bl-sm border border-zinc-800/90 bg-[#18181d] text-zinc-100"
        }`}
      >
        {msg.file_url && isImage && (
          <a
            href={msg.file_url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="block"
          >
            <img
              src={msg.file_url}
              alt={msg.file_name || "Image"}
              className="max-h-64 w-auto rounded-xl object-contain"
            />
          </a>
        )}

        {msg.file_url && isVideo && (
          <video
            src={msg.file_url}
            controls
            playsInline
            preload="metadata"
            className="max-h-64 w-full rounded-xl bg-black"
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

        {msg.file_url && !isImage && !isVideo && !isAudio && (
          <a
            href={msg.file_url}
            target="_blank"
            rel="noopener noreferrer"
            download={msg.file_name || true}
            onClick={(e) => e.stopPropagation()}
            className={`flex items-center gap-2.5 rounded-xl p-2.5 transition ${
              isMine
                ? "bg-black/20 text-white hover:bg-black/30"
                : "bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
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
            className={`whitespace-pre-wrap break-words leading-relaxed ${
              msg.file_url ? "mt-2" : ""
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

        <div
          className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${
            isMine ? "text-indigo-100/75" : "text-zinc-500"
          }`}
        >
          <span>
            {new Date(msg.created_at).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
        </div>

        {msg.reaction && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              triggerReactionWithConfetti(msg, msg.reaction!);
            }}
            className={`absolute -bottom-2.5 ${
              isMine ? "left-2" : "right-2"
            } flex h-6 min-w-[24px] items-center justify-center rounded-full border border-zinc-700 bg-[#1c1c22] px-1.5 text-xs shadow-md`}
          >
            {msg.reaction}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="relative flex h-full w-full min-w-0 flex-col overflow-hidden bg-[#09090b]">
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
        <div className="pointer-events-none fixed left-1/2 top-16 z-50 -translate-x-1/2 rounded-full border border-zinc-700 bg-[#26262a]/95 px-4 py-1.5 text-xs font-medium text-white shadow-xl backdrop-blur-md">
          {toastText}
        </div>
      )}

      {/* 頂部毛玻璃導覽列 */}
      <header className="flex min-w-0 items-center justify-between border-b border-zinc-800/80 bg-[#121215]/85 px-3 py-3 backdrop-blur-xl sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={onBack}
            className="shrink-0 rounded-full p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 md:hidden"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <Avatar
            username={receiver.username}
            avatarUrl={receiver.avatar_url}
            size="md"
            ring
          />
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold tracking-wide text-zinc-100">
              {receiver.username}
            </h2>
            {isPeerTyping ? (
              <p className="animate-pulse truncate text-[11px] font-medium text-indigo-400">
                {t.typingStatus}
              </p>
            ) : (
              <p className="truncate text-[11px] text-emerald-400/90">
                {t.chatSubHint}
              </p>
            )}
          </div>
        </div>
      </header>

      {/* 已置頂訊息橫幅 */}
      {pinnedMessage && (
        <div className="flex min-w-0 items-center justify-between border-b border-zinc-800/80 bg-[#141418] px-3 py-2 text-xs sm:px-4">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Pin className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold text-indigo-400">
                {t.pinnedBanner}
              </p>
              <p className="truncate text-zinc-300">
                {getReplySummary(pinnedMessage)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleTogglePin(pinnedMessage)}
            className="shrink-0 rounded-full p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
            title={t.menuUnpin}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 訊息捲動區 */}
      <div className="min-w-0 flex-1 space-y-3.5 overflow-x-hidden overflow-y-auto px-3 py-4 sm:px-4">
        {visibleMessages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center px-2 text-center text-zinc-500">
            <div className="mb-3">
              <Avatar
                username={receiver.username}
                avatarUrl={receiver.avatar_url}
                size="lg"
                ring
              />
            </div>
            <p className="text-sm font-medium text-zinc-200">
              {receiver.username}
            </p>
            <p className="mt-1 text-xs text-zinc-500">{t.chatSubHint}</p>
          </div>
        )}

        {visibleMessages.map((msg) => {
          const isMine = msg.sender_id === currentUser.id;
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
              <div
                key={msg.id}
                className={`flex items-center gap-2 ${
                  isMine ? "justify-end" : "justify-start"
                }`}
              >
                <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/40 px-3.5 py-2 text-xs italic text-zinc-500">
                  {isMine
                    ? t.unsentByMe
                    : `${receiver.username} ${t.unsentByPeer}`}
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteForMe(msg)}
                  className="rounded-full p-1 text-zinc-600 hover:bg-zinc-800 hover:text-zinc-300"
                  title={t.menuDeleteForMe}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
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
              className="relative flex w-full min-w-0 flex-col"
            >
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
                    className={`mb-1 max-w-[75%] truncate rounded-xl border-l-2 border-indigo-400 bg-zinc-900/90 px-2.5 py-1 text-[11px] text-zinc-400 ${
                      isMine ? "mr-1" : "ml-1"
                    }`}
                  >
                    {msg.reply_preview}
                  </div>
                )}

                <div
                  className={`flex max-w-[84%] items-center gap-1.5 ${
                    isMine ? "flex-row-reverse" : "flex-row"
                  }`}
                >
                  {/* 可長按 / 右鍵開啟 IG 選單的訊息區塊 */}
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
                    onDoubleClick={() =>
                      triggerReactionWithConfetti(msg, "❤️")
                    }
                    className="relative min-w-0 cursor-pointer select-none"
                  >
                    {renderMessageContentBody(msg, isMine)}

                    {isAnySticker && (
                      <>
                        <div
                          className={`mt-1 flex items-center gap-1 text-[10px] text-zinc-500 ${
                            isMine ? "justify-end" : "justify-start"
                          }`}
                        >
                          <span>
                            {new Date(msg.created_at).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                        {msg.reaction && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              triggerReactionWithConfetti(msg, msg.reaction!);
                            }}
                            className={`absolute bottom-3 ${
                              isMine ? "-left-2" : "-right-2"
                            } flex h-6 min-w-[24px] items-center justify-center rounded-full border border-zinc-700 bg-[#1c1c22] px-1.5 text-xs shadow-md`}
                          >
                            {msg.reaction}
                          </button>
                        )}
                      </>
                    )}
                  </div>

                  {/* 快捷按鈕 */}
                  <div className="flex shrink-0 items-center gap-0.5 opacity-60 transition sm:opacity-0 sm:group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => openMessageOverlay(msg)}
                      className="rounded-full p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
                      title={t.menuMore}
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {(showReadReceipt || showDeliveredReceipt) && (
                  <div
                    className={`pr-1 text-[11px] font-medium ${
                      msg.reaction ? "mt-3.5" : "mt-1"
                    } ${showReadReceipt ? "text-zinc-400" : "text-zinc-600"}`}
                  >
                    {showReadReceipt
                      ? `${t.readStatus} ${
                          msg.read_at
                            ? new Date(msg.read_at).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : ""
                        }`
                      : t.deliveredStatus}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {isPeerTyping && (
          <div className="flex items-center gap-2">
            <Avatar
              username={receiver.username}
              avatarUrl={receiver.avatar_url}
              size="xs"
            />
            <div className="flex items-center gap-1 rounded-2xl rounded-bl-sm border border-zinc-800/90 bg-[#18181d] px-3.5 py-2.5">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.3s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.15s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400" />
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {uploadError && (
        <div className="border-t border-rose-900/60 bg-rose-950/60 px-3 py-2 text-xs text-rose-300 sm:px-4">
          {uploadError}
        </div>
      )}

      {replyTarget && (
        <div className="flex min-w-0 items-center justify-between border-t border-zinc-800 bg-[#121216] px-3 py-2 text-xs sm:px-4">
          <div className="min-w-0 flex-1 border-l-2 border-indigo-500 pl-2.5">
            <p className="font-medium text-indigo-400">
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
            className="shrink-0 rounded-full p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {selectedFile && (
        <div className="flex min-w-0 items-center gap-3 border-t border-zinc-800 bg-[#121216] px-3 py-2.5 sm:px-4">
          {previewUrl && selectedFile.type.startsWith("image/") ? (
            <img
              src={previewUrl}
              alt="Preview"
              className="h-12 w-12 shrink-0 rounded-xl object-cover ring-1 ring-zinc-700"
            />
          ) : (
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400 ring-1 ring-indigo-500/30">
              <FileText className="h-6 w-6" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-zinc-200">
              {selectedFile.name}
            </p>
            <p className="text-[11px] text-zinc-500">
              {formatFileSize(selectedFile.size)}
            </p>
          </div>
          <button
            type="button"
            onClick={clearSelectedFile}
            className="shrink-0 rounded-full p-1 text-zinc-400 hover:bg-zinc-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {showStickerPicker && (
        <StickerPicker
          userId={currentUser.id}
          disabled={sending}
          onSelectBuiltin={handleSendBuiltinSticker}
          onSelectCustom={handleSendCustomSticker}
          onClose={() => setShowStickerPicker(false)}
        />
      )}

      {/* 底部輸入列 */}
      <form
        onSubmit={handleSend}
        className="flex w-full min-w-0 items-center gap-1 border-t border-zinc-800/80 bg-[#121215]/90 px-2.5 py-2.5 backdrop-blur-xl sm:gap-1.5 sm:px-3"
      >
        <input
          ref={mediaInputRef}
          type="file"
          accept="image/*,image/gif,image/webp,video/*"
          onChange={handleFilePick}
          className="hidden"
        />
        <input
          ref={fileInputRef}
          type="file"
          onChange={handleFilePick}
          className="hidden"
        />

        <button
          type="button"
          onClick={() => mediaInputRef.current?.click()}
          disabled={sending}
          className="shrink-0 rounded-full p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-40 sm:p-2"
        >
          <ImageIcon className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={sending}
          className="shrink-0 rounded-full p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-40 sm:p-2"
        >
          <Paperclip className="h-5 w-5" />
        </button>

        <input
          ref={textInputRef}
          type="text"
          value={text}
          onChange={(e) => handleTextChange(e.target.value)}
          onPaste={handleInputPaste}
          placeholder={selectedFile ? t.captionPlaceholder : t.inputPlaceholder}
          disabled={sending}
          className="min-w-0 flex-1 rounded-full border border-zinc-800 bg-zinc-900/90 px-3.5 py-2 text-base text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-indigo-500 disabled:opacity-50 sm:px-4 sm:text-sm"
        />

        <button
          type="button"
          onClick={() => setShowStickerPicker((prev) => !prev)}
          disabled={sending}
          className={`shrink-0 rounded-full p-1.5 transition disabled:opacity-40 sm:p-2 ${
            showStickerPicker
              ? "bg-indigo-600/20 text-indigo-400"
              : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          }`}
        >
          <Smile className="h-5 w-5" />
        </button>

        <button
          type="submit"
          disabled={sending || (!text.trim() && !selectedFile)}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-r from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-950/50 transition hover:brightness-110 disabled:opacity-35 sm:h-10 sm:w-10"
        >
          {sending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
        </button>
      </form>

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
