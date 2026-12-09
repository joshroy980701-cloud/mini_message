"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  CheckCheck,
  ImagePlus,
  Loader2,
  Send,
  Smile,
  Trash2,
  Undo2,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { AppSettings, playSendChime } from "@/lib/settings";
import { saveExistingGifToAccount } from "@/lib/userStickers";
import { Message, Profile } from "@/types/chat";
import Avatar from "@/components/Avatar";
import StickerGifPicker from "@/components/StickerGifPicker";

interface ChatWindowProps {
  currentUser: Profile;
  receiver: Profile;
  friends: Profile[];
  settings: AppSettings;
  onBack: () => void;
  onMessagesRead?: (friendId: string) => void;
  onMessageSent?: (msg: Message) => void;
}

export default function ChatWindow({
  currentUser,
  receiver,
  settings,
  onBack,
  onMessagesRead,
  onMessageSent,
}: ChatWindowProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [savedGifUrls, setSavedGifUrls] = useState<Record<string, boolean>>({});

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);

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

    const list = ((data as Message[]) || []).filter(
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

  useEffect(() => {
    const channel = supabase
      .channel(`chat-${currentUser.id}-${receiver.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
        },
        async (payload) => {
          const msg = payload.new as Message;
          const isRelevant =
            (msg.sender_id === currentUser.id &&
              msg.receiver_id === receiver.id) ||
            (msg.sender_id === receiver.id &&
              msg.receiver_id === currentUser.id);

          if (!isRelevant || msg.deleted_by?.includes(currentUser.id)) return;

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
          const updated = payload.new as Message;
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
      supabase.removeChannel(channel);
    };
  }, [currentUser.id, receiver.id, scrollToBottom, markIncomingAsRead]);

  const insertMessage = async (payload: {
    content?: string | null;
    file_url?: string | null;
    file_type?: string | null;
    file_name?: string | null;
  }) => {
    const { data, error } = await supabase
      .from("messages")
      .insert({
        sender_id: currentUser.id,
        receiver_id: receiver.id,
        content: payload.content ?? null,
        file_url: payload.file_url ?? null,
        file_type: payload.file_type ?? null,
        file_name: payload.file_name ?? null,
      })
      .select()
      .single();

    if (!error && data) {
      const sent = data as Message;
      setMessages((prev) =>
        prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]
      );
      if (settings.sendSoundEnabled) {
        playSendChime();
      }
      onMessageSent?.(sent);
      scrollToBottom();
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    setSending(true);
    setText("");
    await insertMessage({ content: trimmed });
    setSending(false);
  };

  const handleSendStickerOrGif = async (payload: {
    file_url: string;
    file_type: "sticker/builtin" | "sticker/image" | "image/gif";
    file_name: string;
  }) => {
    setShowPicker(false);
    await insertMessage({
      file_url: payload.file_url,
      file_type: payload.file_type,
      file_name: payload.file_name,
    });
  };

  const handleMediaFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploadingMedia(true);
    try {
      const ext = file.name.includes(".")
        ? file.name.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "") || "bin"
        : "bin";
      const filePath = `chat-media/${currentUser.id}/${Date.now()}.${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from("avatars")
        .upload(filePath, file, {
          contentType: file.type,
          upsert: false,
        });

      if (!uploadErr) {
        const { data: pubData } = supabase.storage
          .from("avatars")
          .getPublicUrl(filePath);

        await insertMessage({
          file_url: pubData.publicUrl,
          file_type: file.type || "application/octet-stream",
          file_name: file.name,
        });
      }
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleSaveGifToAccount = async (msg: Message) => {
    if (!msg.file_url) return;
    const { item } = await saveExistingGifToAccount(
      currentUser.id,
      msg.file_url,
      msg.file_name || "saved.gif"
    );
    if (item) {
      setSavedGifUrls((prev) => ({ ...prev, [msg.file_url!]: true }));
    }
  };

  const handleUnsendMessage = async (msg: Message) => {
    if (msg.sender_id !== currentUser.id) return;
    await supabase
      .from("messages")
      .update({
        is_unsent: true,
        content: null,
        file_url: null,
      })
      .eq("id", msg.id);
  };

  const handleDeleteForMe = async (msg: Message) => {
    const nextDeleted = Array.from(
      new Set([...(msg.deleted_by || []), currentUser.id])
    );
    setMessages((prev) => prev.filter((m) => m.id !== msg.id));
    await supabase
      .from("messages")
      .update({ deleted_by: nextDeleted })
      .eq("id", msg.id);
  };

  return (
    <div className="flex h-full w-full flex-col bg-[#0c0c0f]">
      {/* 頂部聊天對象標題列 */}
      <header className="flex items-center justify-between border-b border-zinc-800/80 bg-[#111114] px-3.5 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="rounded-full p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white md:hidden"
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
            <h2 className="truncate text-sm font-bold text-white">
              {receiver.username}
            </h2>
            <p className="text-[11px] text-zinc-500">即時加密連線中</p>
          </div>
        </div>
      </header>

      {/* 訊息列表區 */}
      <div className="flex-1 space-y-2.5 overflow-y-auto px-3.5 py-4">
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
              傳送訊息、線上貼圖或你的專屬 GIF 開始聊天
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

            if (msg.is_unsent) {
              return (
                <div
                  key={msg.id}
                  className={`flex ${isMine ? "justify-end" : "justify-start"}`}
                >
                  <span className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 px-3 py-1.5 text-xs italic text-zinc-500">
                    {isMine ? "你已收回一則訊息" : `${receiver.username} 已收回一則訊息`}
                  </span>
                </div>
              );
            }

            return (
              <div
                key={msg.id}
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
                  className={`flex max-w-[76%] flex-col ${
                    isMine ? "items-end" : "items-start"
                  }`}
                >
                  {/* 貼圖與 GIF 無氣泡白邊渲染 */}
                  {isSticker && msg.file_url ? (
                    <div className="relative">
                      <img
                        src={msg.file_url}
                        alt={msg.file_name || "貼圖"}
                        className="h-32 w-32 rounded-2xl object-contain sm:h-36 sm:w-36"
                      />
                    </div>
                  ) : msg.file_url && msg.file_type?.startsWith("image/") ? (
                    <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900">
                      <img
                        src={msg.file_url}
                        alt={msg.file_name || "圖片"}
                        className="max-h-64 max-w-full object-contain"
                      />
                    </div>
                  ) : (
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

                    {/* GIF 一鍵永久收藏至帳號 */}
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

                    {isMine && (
                      <button
                        type="button"
                        onClick={() => handleUnsendMessage(msg)}
                        className="opacity-0 transition hover:text-amber-400 group-hover:opacity-100"
                        title="收回"
                      >
                        <Undo2 className="h-3 w-3" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDeleteForMe(msg)}
                      className="opacity-0 transition hover:text-rose-400 group-hover:opacity-100"
                      title="從我的畫面刪除"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* 線上 Emoji / 貼圖 / GIF 與帳號永久 GIF 選擇器 */}
      {showPicker && (
        <StickerGifPicker
          currentUserId={currentUser.id}
          onSelectEmojiChar={(emoji) => setText((prev) => prev + emoji)}
          onSendMedia={handleSendStickerOrGif}
          onClose={() => setShowPicker(false)}
        />
      )}

      {/* 底部輸入列 */}
      <form
        onSubmit={handleSendText}
        className="flex items-center gap-2 border-t border-zinc-800/80 bg-[#111114] px-3 py-2.5"
      >
        <input
          ref={mediaInputRef}
          type="file"
          accept="image/*"
          onChange={handleMediaFileUpload}
          className="hidden"
        />

        <button
          type="button"
          onClick={() => mediaInputRef.current?.click()}
          disabled={uploadingMedia}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-zinc-400 transition hover:bg-zinc-800 hover:text-indigo-400"
          title="傳送相片"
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
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`傳訊息給 ${receiver.username}...`}
          className="min-w-0 flex-1 rounded-full border border-zinc-800 bg-zinc-900/90 px-4 py-2 text-base text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-indigo-500 sm:text-sm"
        />

        <button
          type="submit"
          disabled={!text.trim() || sending}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-r from-indigo-500 to-violet-600 text-white shadow transition hover:brightness-110 disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
