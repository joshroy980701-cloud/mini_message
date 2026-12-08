"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  Copy,
  CornerUpLeft,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  MoreHorizontal,
  Paperclip,
  RotateCcw,
  Send,
  Smile,
  Trash2,
  X,
} from "lucide-react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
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
  onBack: () => void;
}

const QUICK_REACTIONS = ["❤️", "😂", "😮", "😢", "👍"];

function formatFileSize(bytes?: number | null) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function ChatWindow({
  currentUser,
  receiver,
  onBack,
}: ChatWindowProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [showStickerPicker, setShowStickerPicker] = useState(false);

  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<Message | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isPeerTyping, setIsPeerTyping] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const typingChannelRef = useRef<RealtimeChannel | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const stopTypingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peerTypingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  // 將對方傳來的未讀訊息標記為已讀
  const markIncomingAsRead = useCallback(async () => {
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
  }, [currentUser.id, receiver.id]);

  // 載入歷史訊息 + 監聽新增與已讀／收回狀態更新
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
  }, [currentUser.id, receiver.id, markIncomingAsRead]);

  // 建立雙方共用的「正在輸入中」即時廣播頻道
  useEffect(() => {
    setIsPeerTyping(false);
    const roomId = [currentUser.id, receiver.id].sort().join("-");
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
  }, [currentUser.id, receiver.id]);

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
      setUploadError("檔案大小超過 50MB 上限，請選擇較小的檔案。");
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
    if (msg.is_unsent) return "已收回的訊息";
    if (msg.file_type === "sticker/builtin") {
      return `[貼圖] ${msg.file_name || "動態貼圖"}`;
    }
    if (msg.file_type === "sticker/image") {
      return "[GIF / 貼圖]";
    }
    if (msg.content?.trim()) return msg.content.trim();
    if (msg.file_type === "image/gif") return "[GIF 動圖]";
    if (msg.file_type?.startsWith("image/")) return "[圖片]";
    if (msg.file_type?.startsWith("video/")) return "[影片]";
    if (msg.file_name) return `[檔案] ${msg.file_name}`;
    return "訊息";
  };

  const buildReplyPreview = () => {
    if (!replyTarget) return null;
    return `${
      replyTarget.sender_id === currentUser.id
        ? currentUser.username
        : receiver.username
    }：${getReplySummary(replyTarget)}`;
  };

  // 直接上傳並發送檔案（用於手機鍵盤貼圖／GIF 貼上，或附件傳送）
  const uploadAndSendFile = async (
    file: File,
    captionText: string,
    asKeyboardSticker = false
  ) => {
    if (sending) return;
    if (file.size > 50 * 1024 * 1024) {
      setUploadError("檔案大小超過 50MB 上限，請選擇較小的檔案。");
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
        throw new Error(`檔案上傳失敗：${uploadErr.message}`);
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

      if (insertErr) {
        throw new Error(`傳送失敗：${insertErr.message}`);
      }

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

  // 攔截手機鍵盤貼圖 / GIF 貼上事件（Gboard、iOS 鍵盤貼圖、剪貼簿圖片）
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

  // 發送內建動態貼圖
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

  // 發送自訂 GIF / 圖片貼圖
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

      if (insertErr) {
        throw new Error(`傳送失敗：${insertErr.message}`);
      }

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

  const handleUnsend = async (msg: Message) => {
    setActiveMenuId(null);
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
    setActiveMenuId(null);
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

  const handleReact = async (msg: Message, emoji: string) => {
    setActiveMenuId(null);
    if (msg.is_unsent) return;
    const nextReaction = msg.reaction === emoji ? null : emoji;

    setMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, reaction: nextReaction } : m))
    );

    await supabase
      .from("messages")
      .update({ reaction: nextReaction })
      .eq("id", msg.id);
  };

  const handleCopy = async (msg: Message) => {
    setActiveMenuId(null);
    if (!msg.content || msg.file_type === "sticker/builtin") return;
    await navigator.clipboard.writeText(msg.content);
    setCopiedId(msg.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const visibleMessages = messages.filter(
    (m) => !m.deleted_by?.includes(currentUser.id)
  );

  const lastReadOutgoingId = [...visibleMessages]
    .reverse()
    .find(
      (m) => m.sender_id === currentUser.id && !m.is_unsent && Boolean(m.read_at)
    )?.id;

  const lastOverallMessage = visibleMessages[visibleMessages.length - 1];

  return (
    <div
      className="flex h-full flex-col bg-[#09090b]"
      onClick={() => activeMenuId && setActiveMenuId(null)}
    >
      {/* 頂部毛玻璃導覽列 */}
      <header className="flex items-center justify-between border-b border-zinc-800/80 bg-[#121215]/85 px-4 py-3 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="rounded-full p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 md:hidden"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <Avatar
            username={receiver.username}
            avatarUrl={receiver.avatar_url}
            size="md"
            ring
          />
          <div>
            <h2 className="text-sm font-semibold tracking-wide text-zinc-100">
              {receiver.username}
            </h2>
            {isPeerTyping ? (
              <p className="animate-pulse text-[11px] font-medium text-indigo-400">
                正在輸入中...
              </p>
            ) : (
              <p className="text-[11px] text-emerald-400/90">
                支援貼圖、GIF 動圖與鍵盤貼圖 · 雙擊送愛心
              </p>
            )}
          </div>
        </div>
      </header>

      {/* 訊息捲動區 */}
      <div className="flex-1 space-y-3.5 overflow-y-auto px-4 py-4">
        {visibleMessages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center text-center text-zinc-500">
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
            <p className="mt-1 text-xs text-zinc-500">
              點右下角笑臉發送貼圖，或直接用手機鍵盤傳送 GIF
            </p>
          </div>
        )}

        {visibleMessages.map((msg) => {
          const isMine = msg.sender_id === currentUser.id;
          const isBuiltinSticker = msg.file_type === "sticker/builtin";
          const isImageSticker = msg.file_type === "sticker/image";
          const isAnySticker = isBuiltinSticker || isImageSticker;

          const isImage = !isImageSticker && msg.file_type?.startsWith("image/");
          const isVideo = msg.file_type?.startsWith("video/");
          const isAudio = msg.file_type?.startsWith("audio/");
          const isMenuOpen = activeMenuId === msg.id;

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
                    ? "你已收回一則訊息"
                    : `${receiver.username} 已收回一則訊息`}
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteForMe(msg);
                  }}
                  className="rounded-full p-1 text-zinc-600 hover:bg-zinc-800 hover:text-zinc-300"
                  title="從我的畫面移除"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          }

          const matchedBuiltin = isBuiltinSticker
            ? BUILTIN_STICKERS.find((s) => s.id === msg.content) ||
              BUILTIN_STICKERS[0]
            : null;

          return (
            <div
              key={msg.id}
              className={`group relative flex flex-col ${
                isMine ? "items-end" : "items-start"
              }`}
            >
              {/* 引用回覆預覽 */}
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
                className={`flex max-w-[82%] items-center gap-1.5 ${
                  isMine ? "flex-row-reverse" : "flex-row"
                }`}
              >
                {/* 無底框大貼圖 / GIF 貼圖顯示 */}
                {isAnySticker ? (
                  <div
                    onDoubleClick={() => handleReact(msg, "❤️")}
                    className="relative select-none"
                  >
                    {isBuiltinSticker &&
                      matchedBuiltin &&
                      renderBuiltinStickerCard(matchedBuiltin)}

                    {isImageSticker && msg.file_url && (
                      <img
                        src={msg.file_url}
                        alt={msg.file_name || "貼圖"}
                        className="max-h-40 max-w-[180px] rounded-2xl object-contain drop-shadow-md"
                      />
                    )}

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
                          handleReact(msg, msg.reaction!);
                        }}
                        className={`absolute bottom-3 ${
                          isMine ? "-left-2" : "-right-2"
                        } flex h-6 min-w-[24px] items-center justify-center rounded-full border border-zinc-700 bg-[#1c1c22] px-1.5 text-xs shadow-md`}
                      >
                        {msg.reaction}
                      </button>
                    )}
                  </div>
                ) : (
                  /* 一般訊息與多媒體氣泡（雙擊送愛心） */
                  <div
                    onDoubleClick={() => handleReact(msg, "❤️")}
                    className={`relative select-none rounded-2xl px-3.5 py-2.5 text-sm transition ${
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
                        className="block"
                      >
                        <img
                          src={msg.file_url}
                          alt={msg.file_name || "圖片"}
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
                          {msg.file_name || "音訊檔案"}
                        </p>
                        <audio
                          src={msg.file_url}
                          controls
                          className="h-9 max-w-[230px]"
                        />
                      </div>
                    )}

                    {msg.file_url && !isImage && !isVideo && !isAudio && (
                      <a
                        href={msg.file_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        download={msg.file_name || true}
                        className={`flex items-center gap-2.5 rounded-xl p-2.5 transition ${
                          isMine
                            ? "bg-black/20 text-white hover:bg-black/30"
                            : "bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
                        }`}
                      >
                        <FileText className="h-6 w-6 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium">
                            {msg.file_name || "附件檔案"}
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

                    <div
                      className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${
                        isMine ? "text-indigo-100/75" : "text-zinc-500"
                      }`}
                    >
                      {copiedId === msg.id && (
                        <span className="inline-flex items-center gap-0.5 text-emerald-300">
                          <Check className="h-2.5 w-2.5" />
                          已複製
                        </span>
                      )}
                      <span>
                        {new Date(msg.created_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>

                    {/* 表情符號徽章 */}
                    {msg.reaction && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleReact(msg, msg.reaction!);
                        }}
                        className={`absolute -bottom-2.5 ${
                          isMine ? "left-2" : "right-2"
                        } flex h-6 min-w-[24px] items-center justify-center rounded-full border border-zinc-700 bg-[#1c1c22] px-1.5 text-xs shadow-md`}
                      >
                        {msg.reaction}
                      </button>
                    )}
                  </div>
                )}

                {/* IG 操作按鈕 */}
                <div className="flex shrink-0 items-center gap-0.5 opacity-80 transition sm:opacity-0 sm:group-hover:opacity-100">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setReplyTarget(msg);
                    }}
                    className="rounded-full p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
                    title="回覆"
                  >
                    <CornerUpLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveMenuId(isMenuOpen ? null : msg.id);
                    }}
                    className="rounded-full p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
                    title="更多操作"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* IG 已讀 / 已送達狀態列 */}
              {(showReadReceipt || showDeliveredReceipt) && (
                <div
                  className={`pr-1 text-[11px] font-medium ${
                    msg.reaction ? "mt-3.5" : "mt-1"
                  } ${showReadReceipt ? "text-zinc-400" : "text-zinc-600"}`}
                >
                  {showReadReceipt
                    ? `已讀 ${
                        msg.read_at
                          ? new Date(msg.read_at).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : ""
                      }`
                    : "已送達"}
                </div>
              )}

              {/* 彈出式 IG 互動選單 */}
              {isMenuOpen && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className={`z-20 mt-1.5 rounded-2xl border border-zinc-800 bg-[#18181e]/95 p-2 shadow-2xl backdrop-blur-xl ${
                    isMine ? "mr-6" : "ml-6"
                  }`}
                >
                  <div className="mb-1.5 flex items-center gap-1 border-b border-zinc-800 pb-1.5">
                    {QUICK_REACTIONS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => handleReact(msg, emoji)}
                        className={`rounded-full p-1.5 text-base transition hover:scale-125 hover:bg-zinc-800 ${
                          msg.reaction === emoji ? "bg-zinc-800" : ""
                        }`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-col text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setReplyTarget(msg);
                        setActiveMenuId(null);
                      }}
                      className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-zinc-200 hover:bg-zinc-800"
                    >
                      <CornerUpLeft className="h-3.5 w-3.5 text-zinc-400" />
                      回覆訊息
                    </button>
                    {msg.content && !isBuiltinSticker && (
                      <button
                        type="button"
                        onClick={() => handleCopy(msg)}
                        className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-zinc-200 hover:bg-zinc-800"
                      >
                        <Copy className="h-3.5 w-3.5 text-zinc-400" />
                        複製文字
                      </button>
                    )}
                    {isMine && (
                      <button
                        type="button"
                        onClick={() => handleUnsend(msg)}
                        className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-amber-400 hover:bg-zinc-800"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        收回訊息（雙方移除）
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteForMe(msg)}
                      className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-rose-400 hover:bg-zinc-800"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      在我的畫面刪除
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {/* 對方正在輸入中動態氣泡 */}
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

      {/* 錯誤提示 */}
      {uploadError && (
        <div className="border-t border-rose-900/60 bg-rose-950/60 px-4 py-2 text-xs text-rose-300">
          {uploadError}
        </div>
      )}

      {/* 引用回覆列 */}
      {replyTarget && (
        <div className="flex items-center justify-between border-t border-zinc-800 bg-[#121216] px-4 py-2 text-xs">
          <div className="min-w-0 flex-1 border-l-2 border-indigo-500 pl-2.5">
            <p className="font-medium text-indigo-400">
              正在回覆{" "}
              {replyTarget.sender_id === currentUser.id
                ? "自己"
                : receiver.username}
            </p>
            <p className="truncate text-zinc-400">
              {getReplySummary(replyTarget)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setReplyTarget(null)}
            className="rounded-full p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 待傳送附件預覽 */}
      {selectedFile && (
        <div className="flex items-center gap-3 border-t border-zinc-800 bg-[#121216] px-4 py-2.5">
          {previewUrl && selectedFile.type.startsWith("image/") ? (
            <img
              src={previewUrl}
              alt="預覽"
              className="h-12 w-12 rounded-xl object-cover ring-1 ring-zinc-700"
            />
          ) : (
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400 ring-1 ring-indigo-500/30">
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
            className="rounded-full p-1 text-zinc-400 hover:bg-zinc-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 內建動態貼圖 & 自訂 GIF 抽屜 */}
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
        className="flex items-center gap-1.5 border-t border-zinc-800/80 bg-[#121215]/90 px-3 py-2.5 backdrop-blur-xl"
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
          className="rounded-full p-2 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-40"
          title="傳送圖片、GIF 或影片"
        >
          <ImageIcon className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={sending}
          className="rounded-full p-2 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-40"
          title="傳送任何檔案"
        >
          <Paperclip className="h-5 w-5" />
        </button>

        <input
          type="text"
          value={text}
          onChange={(e) => handleTextChange(e.target.value)}
          onPaste={handleInputPaste}
          placeholder={
            selectedFile ? "輸入附加說明（選填）..." : "傳送訊息或鍵盤貼圖..."
          }
          disabled={sending}
          className="min-w-0 flex-1 rounded-full border border-zinc-800 bg-zinc-900/90 px-4 py-2 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-indigo-500 disabled:opacity-50"
        />

        <button
          type="button"
          onClick={() => setShowStickerPicker((prev) => !prev)}
          disabled={sending}
          className={`rounded-full p-2 transition disabled:opacity-40 ${
            showStickerPicker
              ? "bg-indigo-600/20 text-indigo-400"
              : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          }`}
          title="開啟貼圖與 GIF 面板"
        >
          <Smile className="h-5 w-5" />
        </button>

        <button
          type="submit"
          disabled={sending || (!text.trim() && !selectedFile)}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-r from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-950/50 transition hover:brightness-110 disabled:opacity-35"
        >
          {sending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
        </button>
      </form>
    </div>
  );
}
