"use client";

import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import {
  Download,
  LogOut,
  MessageCircle,
  RefreshCw,
  UserPlus,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Profile } from "@/types/chat";
import ChatWindow from "@/components/ChatWindow";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function Home() {
  const [currentUser, setCurrentUser] = useState<Profile | null>(null);
  const [contacts, setContacts] = useState<Profile[]>([]);
  const [selectedUser, setSelectedUser] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [authError, setAuthError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  const handleInstallClick = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const result = await installPrompt.userChoice;
    if (result.outcome === "accepted") {
      setInstallPrompt(null);
    }
  };

  const loadUserAndContacts = async (user: User) => {
    const { data: existing, error: selectError } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();

    if (selectError) {
      setAuthError(`讀取個人資料失敗：${selectError.message}`);
      setLoading(false);
      return;
    }

    let profile = existing;

    if (!profile) {
      const metaName =
        typeof user.user_metadata?.username === "string"
          ? user.user_metadata.username.trim()
          : "";
      const fallbackName =
        metaName || (user.email ? user.email.split("@")[0] : "使用者");

      const { data: created, error: createError } = await supabase
        .from("profiles")
        .insert({ id: user.id, username: fallbackName })
        .select()
        .single();

      if (createError) {
        setAuthError(`建立個人資料失敗：${createError.message}`);
        setLoading(false);
        return;
      }
      profile = created;
    }

    if (profile) {
      setCurrentUser(profile as Profile);
      const { data: allProfiles } = await supabase
        .from("profiles")
        .select("*")
        .neq("id", user.id)
        .order("username", { ascending: true });

      if (allProfiles) {
        setContacts(allProfiles as Profile[]);
      }
    }
    setLoading(false);
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        loadUserAndContacts(session.user);
      } else {
        setLoading(false);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        loadUserAndContacts(session.user);
      } else {
        setCurrentUser(null);
        setContacts([]);
        setSelectedUser(null);
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    setSubmitting(true);

    try {
      if (isSignUp) {
        const displayName = username.trim() || email.split("@")[0];
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { username: displayName },
          },
        });
        if (error) throw error;
        if (data.user && !data.session) {
          setAuthError("請先至信箱點擊驗證連結，或到 Supabase 關閉 Confirm email");
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        if (data.user) {
          await loadUserAndContacts(data.user);
        }
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "驗證失敗，請檢查帳號或密碼";
      setAuthError(message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefreshContacts = async () => {
    if (!currentUser) return;
    const { data } = await supabase
      .from("profiles")
      .select("*")
      .neq("id", currentUser.id)
      .order("username", { ascending: true });
    if (data) setContacts(data as Profile[]);
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
  };

  if (loading) {
    return (
      <div className="flex h-[100dvh] items-center justify-center bg-gray-50">
        <p className="text-sm text-gray-500">載入中...</p>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-gray-50 px-4">
        <div className="w-full max-w-sm rounded-3xl border border-gray-200 bg-white p-7 shadow-sm">
          <div className="mb-6 flex flex-col items-center text-center">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-500 text-white shadow-md">
              <MessageCircle className="h-8 w-8" />
            </div>
            <h1 className="text-2xl font-bold text-gray-900">Mini Message</h1>
            <p className="mt-1 text-sm text-gray-500">
              {isSignUp ? "建立新帳號開始聊天" : "登入你的帳號"}
            </p>
          </div>

          <form onSubmit={handleAuth} className="space-y-4">
            {isSignUp && (
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-700">
                  顯示名稱
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="例如：小明"
                  className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-gray-700">
                Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-gray-700">
                密碼（至少 6 個字元）
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
              />
            </div>

            {authError && (
              <p className="rounded-lg bg-red-50 p-2.5 text-xs text-red-600">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-blue-500 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-600 disabled:opacity-50"
            >
              {submitting ? "處理中..." : isSignUp ? "註冊並登入" : "登入"}
            </button>
          </form>

          {installPrompt && (
            <button
              type="button"
              onClick={handleInstallClick}
              className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 py-2 text-xs font-medium text-blue-600 hover:bg-blue-100"
            >
              <Download className="h-3.5 w-3.5" />
              下載安裝到桌面／主畫面
            </button>
          )}

          <div className="mt-5 text-center">
            <button
              type="button"
              onClick={() => {
                setIsSignUp(!isSignUp);
                setAuthError("");
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:underline"
            >
              <UserPlus className="h-3.5 w-3.5" />
              {isSignUp ? "已有帳號？點此登入" : "還沒有帳號？免費註冊"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <main className="mx-auto flex h-[100dvh] max-w-5xl bg-white shadow-sm">
      <aside
        className={`flex w-full flex-col border-r border-gray-200 md:w-80 ${
          selectedUser ? "hidden md:flex" : "flex"
        }`}
      >
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3.5">
          <div>
            <h1 className="text-lg font-bold text-gray-900">訊息</h1>
            <p className="text-xs text-gray-500">
              目前身分：{currentUser.username}
            </p>
          </div>
          <div className="flex items-center gap-1">
            {installPrompt && (
              <button
                type="button"
                onClick={handleInstallClick}
                className="rounded-full p-2 text-blue-600 hover:bg-blue-50"
                title="安裝到桌面"
              >
                <Download className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={handleRefreshContacts}
              className="rounded-full p-2 text-gray-500 hover:bg-gray-100"
              title="重新整理聯絡人"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-full p-2 text-red-500 hover:bg-red-50"
              title="登出"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 divide-y divide-gray-100 overflow-y-auto">
          {contacts.length === 0 ? (
            <div className="p-6 text-center text-sm text-gray-400">
              <p>目前沒有其他聯絡人。</p>
              <p className="mt-1 text-xs">
                請用手機無痕分頁再註冊第二個測試帳號，並點上方重新整理按鈕。
              </p>
            </div>
          ) : (
            contacts.map((contact) => (
              <button
                key={contact.id}
                type="button"
                onClick={() => setSelectedUser(contact)}
                className={`flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-gray-50 ${
                  selectedUser?.id === contact.id ? "bg-blue-50" : ""
                }`}
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-500 font-semibold text-white">
                  {contact.username.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-gray-900">
                    {contact.username}
                  </p>
                  <p className="truncate text-xs text-gray-500">
                    點擊開始即時對話
                  </p>
                </div>
              </button>
            ))
          )}
        </div>
      </aside>

      <section
        className={`flex-1 ${
          selectedUser
            ? "block"
            : "hidden md:flex md:items-center md:justify-center"
        }`}
      >
        {selectedUser ? (
          <ChatWindow
            currentUser={currentUser}
            receiver={selectedUser}
            onBack={() => setSelectedUser(null)}
          />
        ) : (
          <div className="text-center text-gray-400">
            <MessageCircle className="mx-auto mb-2 h-10 w-10 opacity-40" />
            <p className="text-sm">從左側選擇一位聯絡人開始聊天</p>
          </div>
        )}
      </section>
    </main>
  );
}
