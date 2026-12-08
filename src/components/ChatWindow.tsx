"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Send,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Message, Profile } from "@/types/chat";

interface ChatWindowProps {
  currentUser: Profile;
  receiver: Profile;
  onBack: () => void;
}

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

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
            setMessages((prev) =>
              prev.some((m) => m.id === newMsg.id) ? prev : [...prev, newMsg]
            );
          }
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [currentUser.id, receiver.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError("");
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 50 * 1024 * 1024) {
      setUploadError("檔案大小超過 50MB 上限，請選擇較小的檔案。");
      e.target.value = "";
      return;
    }

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }

    setSelectedFile(file);
    if (file.type.startsWith("image/") || file.type.startsWith("video/")) {
      setPreviewUrl(URL.createObjectURL(file));
    } else {
      setPreviewUrl(null);
    }
    e.target.value = "";
  };

  const clearSelectedFile = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedFile(null);
    setPreviewUrl(null);
    setUploadError("");
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    if (!text.trim() && !selectedFile) return;

    setSending(true);
    setUploadError("");

    try {
      let fileUrl: string | null = null;
      let fileName: string | null = null;
      let fileType: string | null = null;
      let fileSize: number | null = null;

      if (selectedFile) {
        const ext = selectedFile.name.includes(".")
          ? selectedFile.name.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "") ||
            "bin"
          : "bin";
        const storagePath = `${currentUser.id}/${Date.now()}-${Math.random()
          .toString(36)
          .slice(2, 8)}.${ext}`;

        const { error: uploadErr } = await supabase.storage
          .from("chat-attachments")
          .upload(storagePath, selectedFile, {
            contentType: selectedFile.type || "application/octet-stream",
            upsert: false,
          });

        if (uploadErr) {
          throw new Error(`檔案上傳失敗：${uploadErr.message}`);
        }

        const { data: publicData } = supabase.storage
          .from("chat-attachments")
          .getPublicUrl(storagePath);

        fileUrl = publicData.publicUrl;
        fileName = selectedFile.name;
        fileType = selectedFile.type || "application/octet-stream";
        fileSize = selectedFile.size;
      }

      const trimmedText = text.trim();
      const { data: inserted, error: insertErr } = await supabase
        .from("messages")
        .insert({
          sender_id: currentUser.id,
          receiver_id: receiver.id,
          content: trimmedText || "",
          file_url: fileUrl,
          file_name: fileName,
          file_type: fileType,
          file_size: fileSize,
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
      clearSelectedFile();
    } catch (err: unknown) {
      setUploadError(
        err instanceof Error ? err.message : "傳送時發生錯誤，請稍後再試"
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-gray-50">
      <header className="flex items-center gap-3 border-b border-gray-200 bg-white px-4 py-3">
        <button
          type="button"
          onClick={onBack}
          className="rounded-full p-1.5 text-gray-600 hover:bg-gray-100 md:hidden"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-500 font-semibold text-white">
          {receiver.username.charAt(0).toUpperCase()}
        </div>
        <div>
          <h2 className="font-semibold text-gray-900">{receiver.username}</h2>
          <p className="text-xs text-green-600">支援文字、圖片、GIF、影片與任何檔案</p>
        </div>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {messages.map((msg) => {
          const isMine = msg.sender_id === currentUser.id;
          const isImage = msg.file_type?.startsWith("image/");
          const isVideo = msg.file_type?.startsWith("video/");
          const isAudio = msg.file_type?.startsWith("audio/");

          return (
            <div
              key={msg.id}
              className={`flex ${isMine ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-sm shadow-sm ${
                  isMine
                    ? "rounded-br-sm bg-blue-500 text-white"
                    : "rounded-bl-sm border border-gray-200 bg-white text-gray-900"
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
                      className="h-9 max-w-[240px]"
                    />
                  </div>
                )}

                {msg.file_url && !isImage && !isVideo && !isAudio && (
                  <a
                    href={msg.file_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    download={msg.file_name || true}
                    className={`flex items-center gap-2.5 rounded-xl p-2 transition ${
                      isMine
                        ? "bg-blue-600/80 text-white hover:bg-blue-600"
                        : "bg-gray-100 text-gray-800 hover:bg-gray-200"
                    }`}
                  >
                    <FileText className="h-6 w-6 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium">
                        {msg.file_name || "附件檔案"}
                      </p>
                      {msg.file_size && (
                        <p className="text-[11px] opacity-75">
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

                <p
                  className={`mt-1 text-right text-[10px] ${
                    isMine ? "text-blue-100" : "text-gray-400"
                  }`}
                >
                  {new Date(msg.created_at).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </p>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {uploadError && (
        <div className="border-t border-red-200 bg-red-50 px-4 py-2 text-xs text-red-600">
          {uploadError}
        </div>
      )}

      {selectedFile && (
        <div className="flex items-center gap-3 border-t border-gray-200 bg-gray-100 px-4 py-2.5">
          {previewUrl && selectedFile.type.startsWith("image/") ? (
            <img
              src={previewUrl}
              alt="預覽"
              className="h-12 w-12 rounded-lg object-cover"
            />
          ) : (
            <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-blue-100 text-blue-600">
              <FileText className="h-6 w-6" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-gray-800">
              {selectedFile.name}
            </p>
            <p className="text-[11px] text-gray-500">
              {formatFileSize(selectedFile.size)}
            </p>
          </div>
          <button
            type="button"
            onClick={clearSelectedFile}
            className="rounded-full p-1 text-gray-500 hover:bg-gray-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <form
        onSubmit={handleSend}
        className="flex items-center gap-2 border-t border-gray-200 bg-white px-3 py-2.5"
      >
        <input
          ref={mediaInputRef}
          type="file"
          accept="image/*,video/*"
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
          className="rounded-full p-2 text-gray-500 hover:bg-gray-100 disabled:opacity-40"
          title="傳送圖片、GIF 或影片"
        >
          <ImageIcon className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={sending}
          className="rounded-full p-2 text-gray-500 hover:bg-gray-100 disabled:opacity-40"
          title="傳送任何檔案"
        >
          <Paperclip className="h-5 w-5" />
        </button>

        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={selectedFile ? "輸入附加說明（選填）..." : "輸入訊息..."}
          disabled={sending}
          className="flex-1 rounded-full border border-gray-300 px-4 py-2 text-sm outline-none focus:border-blue-500 disabled:bg-gray-100"
        />

        <button
          type="submit"
          disabled={sending || (!text.trim() && !selectedFile)}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-500 text-white transition hover:bg-blue-600 disabled:opacity-40"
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
