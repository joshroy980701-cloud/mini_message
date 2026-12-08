"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Send } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Message, Profile } from "@/types/chat";

interface ChatWindowProps {
  currentUser: Profile;
  receiver: Profile;
  onBack: () => void;
}

export default function ChatWindow({
  currentUser,
  receiver,
  onBack,
}: ChatWindowProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let isMounted = true;

    const fetchMessages = async () => {
      const { data, error } = await supabase
        .from("messages")
        .select("*")
        .or(
          `and(sender_id.eq.${currentUser.id},receiver_id.eq.${receiver.id}),and(sender_id.eq.${receiver.id},receiver_id.eq.${currentUser.id})`
        )
        .order("created_at", { ascending: true });

      if (!error && data && isMounted) {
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
          const incoming = payload.new as Message;
          const isRelevant =
            (incoming.sender_id === currentUser.id &&
              incoming.receiver_id === receiver.id) ||
            (incoming.sender_id === receiver.id &&
              incoming.receiver_id === currentUser.id);

          if (isRelevant && isMounted) {
            setMessages((prev) =>
              prev.some((m) => m.id === incoming.id)
                ? prev
                : [...prev, incoming]
            );
          }
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      supabase.removeChannel(channel);
    };
  }, [currentUser.id, receiver.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = newMessage.trim();
    if (!content || sending) return;

    setSending(true);
    setNewMessage("");

    const { data, error } = await supabase
      .from("messages")
      .insert({
        sender_id: currentUser.id,
        receiver_id: receiver.id,
        content,
      })
      .select()
      .single();

    if (!error && data) {
      const inserted = data as Message;
      setMessages((prev) =>
        prev.some((m) => m.id === inserted.id) ? prev : [...prev, inserted]
      );
    } else {
      setNewMessage(content);
    }

    setSending(false);
  };

  const formatTime = (isoString: string) => {
    const date = new Date(isoString);
    return date.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <div className="flex h-[100dvh] flex-col bg-white">
      <header className="flex items-center gap-3 border-b border-gray-200 bg-white/90 px-3 py-3 backdrop-blur-md">
        <button
          type="button"
          onClick={onBack}
          className="rounded-full p-2 text-blue-500 hover:bg-gray-100 md:hidden"
          aria-label="返回聯絡人列表"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-500 font-semibold text-white">
          {receiver.username.charAt(0).toUpperCase()}
        </div>
        <div>
          <h2 className="font-semibold text-gray-900">{receiver.username}</h2>
          <p className="text-xs text-green-600">即時連線中</p>
        </div>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto bg-gray-50 px-4 py-4">
        {messages.length === 0 ? (
          <p className="pt-10 text-center text-sm text-gray-400">
            還沒有訊息，傳送第一句話打個招呼吧！
          </p>
        ) : (
          messages.map((msg) => {
            const isMine = msg.sender_id === currentUser.id;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  isMine ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-[78%] break-words px-4 py-2.5 text-sm shadow-sm ${
                    isMine
                      ? "rounded-2xl rounded-br-sm bg-blue-500 text-white"
                      : "rounded-2xl rounded-bl-sm border border-gray-200 bg-white text-gray-900"
                  }`}
                >
                  {msg.content}
                </div>
                <span className="mt-1 px-1 text-[11px] text-gray-400">
                  {formatTime(msg.created_at)}
                </span>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={handleSend}
        className="flex items-center gap-2 border-t border-gray-200 bg-white px-3 py-2.5"
      >
        <input
          type="text"
          value={newMessage}
          onChange={(e) => setNewMessage(e.target.value)}
          placeholder="輸入訊息..."
          className="flex-1 rounded-full border border-gray-300 bg-gray-100 px-4 py-2 text-sm text-gray-900 outline-none focus:border-blue-500 focus:bg-white"
        />
        <button
          type="submit"
          disabled={!newMessage.trim() || sending}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-500 text-white transition hover:bg-blue-600 disabled:opacity-40"
          aria-label="傳送訊息"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
