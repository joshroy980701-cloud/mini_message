'use client';

import { useEffect, useState } from 'react';
import { LogOut, MessageSquare } from 'lucide-react';
import { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { Profile } from '@/types/chat';
import ChatWindow from '@/components/ChatWindow';

export default function HomePage() {
  const [session, setSession] = useState<Session | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [selectedPeer, setSelectedPeer] = useState<Profile | null>(null);

  // 登入表單狀態
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => setSession(session));

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => setSession(session));

    return () => subscription.unsubscribe();
  }, []);

  // 取得其他使用者作為聯絡人列表
  useEffect(() => {
    if (!session?.user) return;

    const loadProfiles = async () => {
      const { data } = await supabase
        .from('profiles')
        .select('*')
        .neq('id', session.user.id)
        .order('username');

      if (data) setProfiles(data);
    };

    loadProfiles();
  }, [session]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');

    const { error } = isSignUp
      ? await supabase.auth.signUp({
          email,
          password,
          options: { data: { username: username || email.split('@')[0] } },
        })
      : await supabase.auth.signInWithPassword({ email, password });

    if (error) setAuthError(error.message);
  };

  // 未登入畫面
  if (!session) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-zinc-100 p-4">
        <div className="w-full max-w-sm bg-white p-6 rounded-2xl shadow-sm border border-zinc-200">
          <div className="flex items-center gap-2 mb-6">
            <div className="p-2 bg-blue-500 rounded-xl text-white">
              <MessageSquare className="w-5 h-5" />
            </div>
            <h1 className="text-xl font-bold text-zinc-900">Mini Message</h1>
          </div>

          <form onSubmit={handleAuth} className="space-y-3">
            {isSignUp && (
              <input
                type="text"
                placeholder="顯示暱稱"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                className="w-full px-3.5 py-2 text-sm text-zinc-900 border border-zinc-300 rounded-xl focus:outline-none focus:border-blue-500"
              />
            )}
            <input
              type="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full px-3.5 py-2 text-sm text-zinc-900 border border-zinc-300 rounded-xl focus:outline-none focus:border-blue-500"
            />
            <input
              type="password"
              placeholder="密碼（至少 6 碼）"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="w-full px-3.5 py-2 text-sm text-zinc-900 border border-zinc-300 rounded-xl focus:outline-none focus:border-blue-500"
            />
            {authError && <p className="text-xs text-red-500">{authError}</p>}
            <button
              type="submit"
              className="w-full py-2.5 bg-blue-500 text-white text-sm font-medium rounded-xl hover:bg-blue-600 transition"
            >
              {isSignUp ? '建立帳號' : '登入'}
            </button>
          </form>

          <button
            onClick={() => setIsSignUp(!isSignUp)}
            className="w-full mt-4 text-xs text-zinc-500 hover:text-zinc-800"
          >
            {isSignUp ? '已有帳號？點此登入' : '還沒有帳號？點此註冊'}
          </button>
        </div>
      </main>
    );
  }

  // 已登入：桌面版左右分欄 / 手機版切換視圖
  return (
    <main className="h-screen flex bg-zinc-100 md:p-4">
      <div className="w-full max-w-5xl mx-auto bg-white md:rounded-2xl md:border md:border-zinc-200 shadow-sm flex overflow-hidden">
        {/* 左側聯絡人清單 */}
        <aside
          className={`w-full md:w-80 border-r border-zinc-200 flex flex-col bg-zinc-50/50 ${
            selectedPeer ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="p-4 border-b border-zinc-200 flex items-center justify-between">
            <h1 className="text-lg font-bold text-zinc-900">訊息</h1>
            <button
              onClick={() => supabase.auth.signOut()}
              className="p-2 text-zinc-500 hover:text-zinc-800 hover:bg-zinc-200/60 rounded-full"
              title="登出"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-zinc-100">
            {profiles.length === 0 ? (
              <p className="p-6 text-center text-sm text-zinc-400">
                目前沒有其他聯絡人，請開啟無痕視窗註冊第二個帳號測試。
              </p>
            ) : (
              profiles.map((profile) => (
                <button
                  key={profile.id}
                  onClick={() => setSelectedPeer(profile)}
                  className={`w-full flex items-center gap-3 px-4 py-3 text-left transition ${
                    selectedPeer?.id === profile.id ? 'bg-blue-500 text-white' : 'hover:bg-zinc-100'
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center font-semibold ${
                      selectedPeer?.id === profile.id
                        ? 'bg-white/20 text-white'
                        : 'bg-zinc-200 text-zinc-700'
                    }`}
                  >
                    {profile.username[0]?.toUpperCase()}
                  </div>
                  <div className="truncate">
                    <p
                      className={`font-medium text-sm ${
                        selectedPeer?.id === profile.id ? 'text-white' : 'text-zinc-900'
                      }`}
                    >
                      {profile.username}
                    </p>
                    <p
                      className={`text-xs truncate ${
                        selectedPeer?.id === profile.id ? 'text-blue-100' : 'text-zinc-400'
                      }`}
                    >
                      點擊開始即時對話
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </aside>

        {/* 右側對話視窗 */}
        <section className={`flex-1 ${!selectedPeer ? 'hidden md:flex' : 'flex'} flex-col`}>
          {selectedPeer ? (
            <ChatWindow
              currentUserId={session.user.id}
              peer={selectedPeer}
              onBack={() => setSelectedPeer(null)}
            />
          ) : (
            <div className="flex-1 flex items-center justify-center text-sm text-zinc-400">
              從左側選擇一位聯絡人開始傳送訊息
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
