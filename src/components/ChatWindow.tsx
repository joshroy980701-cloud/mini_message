'use client';

import { useEffect, useRef, useState } from 'react';
import { Send, ArrowLeft } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Message, Profile } from '@/types/chat';

interface ChatWindowProps {
  currentUserId: string;
  peer: Profile;
  onBack: () => void;
}

export default function ChatWindow({ currentUserId, peer, onBack }: ChatWindowProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  // 載入歷史訊息並訂閱即時新訊息
  useEffect(() => {
    const fetchMessages = async () => {
      const { data } = await supabase
        .from('messages')
        .select('*')
        .or(
          `and(sender_id.eq.${currentUserId},receiver_id.eq.${peer.id}),and(sender_id.eq.${peer.id},receiver_id.eq.${currentUserId})`
        )
        .order('created_at', { ascending: true });

      if (data) setMessages(data);
    };

    fetchMessages();

    const channel = supabase
      .channel(`chat:${currentUserId}:${peer.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        (payload) => {
          const newMsg = payload.new as Message;
          const isCurrentChat =
            (newMsg.sender_id === currentUserId && newMsg.receiver_id === peer.id) ||
            (newMsg.sender_id === peer.id && newMsg.receiver_id === currentUserId);

          if (isCurrentChat) {
            setMessages((prev) =>
              prev.some((m) => m.id === newMsg.id) ? prev : [...prev, newMsg]
            );
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentUserId, peer.id]);

  // 有新訊息時自動捲動至底部
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = input.trim();
    if (!content || sending) return;

    setSending(true);
    setInput('');

    await supabase.from('messages').insert({
      sender_id: currentUserId,
      receiver_id: peer.id,
      content,
    });

    setSending(false);
  };

  return (
    <div className="flex flex-col h-full bg-white">
      {/* 頂部聯絡人資訊列 */}
      <header className="flex items-center gap-3 px-4 py-3 border-b border-zinc-200 bg-zinc-50/80 backdrop-blur">
        <button
          onClick={onBack}
          className="md:hidden p-1.5 -ml-1.5 text-blue-500 hover:bg-zinc-200/60 rounded-full"
          aria-label="返回列表"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-blue-500 to-cyan-400 flex items-center justify-center text-white font-semibold">
          {peer.username[0]?.toUpperCase()}
        </div>
        <div>
          <h2 className="font-semibold text-zinc-900 leading-tight">{peer.username}</h2>
          <p className="text-xs text-zinc-400">iMessage 即時連線</p>
        </div>
      </header>

      {/* 對話氣泡區塊 */}
      <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
        {messages.map((msg) => {
          const isMe = msg.sender_id === currentUserId;
          return (
            <div key={msg.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[75%] px-4 py-2 rounded-2xl text-sm leading-relaxed break-words ${
                  isMe
                    ? 'bg-blue-500 text-white rounded-br-sm'
                    : 'bg-zinc-200/80 text-zinc-900 rounded-bl-sm'
                }`}
              >
                <p>{msg.content}</p>
                <span
                  className={`block text-[10px] mt-1 ${
                    isMe ? 'text-blue-100 text-right' : 'text-zinc-500'
                  }`}
                >
                  {new Date(msg.created_at).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {/* 底部輸入框 */}
      <form onSubmit={handleSend} className="p-3 border-t border-zinc-200 bg-white flex gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="輸入訊息..."
          className="flex-1 px-4 py-2 text-sm text-zinc-900 bg-zinc-100 rounded-full border border-transparent focus:border-blue-500 focus:bg-white focus:outline-none transition"
        />
        <button
          type="submit"
          disabled={!input.trim() || sending}
          className="p-2.5 bg-blue-500 text-white rounded-full hover:bg-blue-600 disabled:opacity-40 disabled:cursor-not-allowed transition"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}
