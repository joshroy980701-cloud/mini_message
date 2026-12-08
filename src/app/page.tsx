"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import {
  Camera,
  Check,
  Download,
  Loader2,
  LogOut,
  MessageCircle,
  Search,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Friendship, Profile } from "@/types/chat";
import ChatWindow from "@/components/ChatWindow";
import Avatar from "@/components/Avatar";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function Home() {
  const [currentUser, setCurrentUser] = useState<Profile | null>(null);
  const [friends, setFriends] = useState<Profile[]>([]);
  const [friendships, setFriendships] = useState<Friendship[]>([]);
  const [incomingProfiles, setIncomingProfiles] = useState<
    Record<string, Profile>
  >({});
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  // 頭像上傳狀態
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarMessage, setAvatarMessage] = useState("");
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  // IG 搜尋加好友狀態
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Profile[]>([]);
  const [searching, setSearching] = useState(false);

  // 登入 / 註冊表單狀態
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

  const syncFriendData = useCallback(async (userId: string) => {
    const { data: rows } = await supabase
      .from("friendships")
      .select("*")
      .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`)
      .order("created_at", { ascending: false });

    const list = (rows as Friendship[]) || [];
    setFriendships(list);

    const acceptedFriendIds = list
      .filter((f) => f.status === "accepted")
      .map((f) => (f.requester_id === userId ? f.addressee_id : f.requester_id));

    const incomingRequesterIds = list
      .filter((f) => f.status === "pending" && f.addressee_id === userId)
      .map((f) => f.requester_id);

    const allIds = Array.from(
      new Set([...acceptedFriendIds, ...incomingRequesterIds])
    );

    if (allIds.length === 0) {
      setFriends([]);
      setIncomingProfiles({});
      return;
    }

    const { data: profileRows } = await supabase
      .from("profiles")
      .select("*")
      .in("id", allIds);

    const profileMap: Record<string, Profile> = {};
    ((profileRows as Profile[]) || []).forEach((p) => {
      profileMap[p.id] = p;
    });

    setFriends(
      acceptedFriendIds
        .map((id) => profileMap[id])
        .filter((p): p is Profile => Boolean(p))
    );
    setIncomingProfiles(profileMap);
  }, []);

  const loadUserAndFriends = useCallback(
    async (user: User) => {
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
        await syncFriendData(user.id);
      }
      setLoading(false);
    },
    [syncFriendData]
  );

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        loadUserAndFriends(session.user);
      } else {
        setLoading(false);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        loadUserAndFriends(session.user);
      } else {
        setCurrentUser(null);
        setFriends([]);
        setFriendships([]);
        setSelectedUserId(null);
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, [loadUserAndFriends]);

  // 即時監聽好友狀態與好友個人頭像更新
  useEffect(() => {
    if (!currentUser) return;

    const channel = supabase
      .channel(`user-sync-${currentUser.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "friendships",
        },
        () => {
          syncFriendData(currentUser.id);
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "profiles",
        },
        (payload) => {
          const updated = payload.new as Profile;
          if (updated.id === currentUser.id) {
            setCurrentUser((prev) => (prev ? { ...prev, ...updated } : prev));
          } else {
            syncFriendData(currentUser.id);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentUser, syncFriendData]);

  // IG 即時搜尋使用者名字
  useEffect(() => {
    if (!currentUser) return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    setSearching(true);
    const timer = setTimeout(async () => {
      const { data } = await supabase
        .from("profiles")
        .select("*")
        .neq("id", currentUser.id)
        .ilike("username", `%${trimmed}%`)
        .limit(20);

      setSearchResults((data as Profile[]) || []);
      setSearching(false);
    }, 220);

    return () => clearTimeout(timer);
  }, [searchQuery, currentUser]);

  // 自訂個人頭像上傳
  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !currentUser) return;

    if (!file.type.startsWith("image/")) {
      setAvatarMessage("請選擇圖片檔案（JPG、PNG、GIF 或 WebP）");
      setTimeout(() => setAvatarMessage(""), 3000);
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setAvatarMessage("頭像圖片大小請勿超過 10MB");
      setTimeout(() => setAvatarMessage(""), 3000);
      return;
    }

    setUploadingAvatar(true);
    setAvatarMessage("");

    try {
      const ext = file.name.includes(".")
        ? file.name.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "") || "jpg"
        : "jpg";
      const filePath = `${currentUser.id}/avatar-${Date.now()}.${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from("avatars")
        .upload(filePath, file, {
          contentType: file.type,
          upsert: true,
        });

      if (uploadErr) {
        throw new Error(uploadErr.message);
      }

      const { data: publicData } = supabase.storage
        .from("avatars")
        .getPublicUrl(filePath);

      const newAvatarUrl = publicData.publicUrl;

      const { error: updateErr } = await supabase
        .from("profiles")
        .update({ avatar_url: newAvatarUrl })
        .eq("id", currentUser.id);

      if (updateErr) {
        throw new Error(updateErr.message);
      }

      setCurrentUser((prev) =>
        prev ? { ...prev, avatar_url: newAvatarUrl } : prev
      );
      setAvatarMessage("頭像已更新");
      setTimeout(() => setAvatarMessage(""), 2500);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "頭像上傳失敗";
      setAvatarMessage(`上傳失敗：${msg}`);
      setTimeout(() => setAvatarMessage(""), 4000);
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSendFriendRequest = async (targetId: string) => {
    if (!currentUser) return;
    await supabase.from("friendships").insert({
      requester_id: currentUser.id,
      addressee_id: targetId,
      status: "pending",
    });
    await syncFriendData(currentUser.id);
  };

  const handleAcceptRequest = async (friendshipId: string) => {
    if (!currentUser) return;
    await supabase
      .from("friendships")
      .update({ status: "accepted" })
      .eq("id", friendshipId);
    await syncFriendData(currentUser.id);
  };

  const handleRemoveFriendship = async (friendshipId: string) => {
    if (!currentUser) return;
    await supabase.from("friendships").delete().eq("id", friendshipId);
    await syncFriendData(currentUser.id);
  };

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
          await loadUserAndFriends(data.user);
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

  const handleLogout = async () => {
    await supabase.auth.signOut();
  };

  if (loading) {
    return (
      <div className="flex h-[100dvh] items-center justify-center bg-[#09090b]">
        <p className="text-sm text-zinc-500">載入中...</p>
      </div>
    );
  }

  // 深色質感登入 / 註冊畫面
  if (!currentUser) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#09090b] px-4">
        <div className="w-full max-w-sm rounded-3xl border border-zinc-800/90 bg-[#121216] p-7 shadow-2xl">
          <div className="mb-6 flex flex-col items-center text-center">
            <div className="mb-3 rounded-2xl bg-gradient-to-tr from-amber-500 via-fuchsia-500 to-indigo-500 p-[2px] shadow-lg shadow-indigo-950/50">
              <div className="flex h-14 w-14 items-center justify-center rounded-[14px] bg-[#121216] text-white">
                <MessageCircle className="h-7 w-7 text-indigo-400" />
              </div>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Mini Message
            </h1>
            <p className="mt-1 text-xs text-zinc-400">
              {isSignUp ? "建立個人檔案，搜尋好友開始聊天" : "登入你的深色通訊空間"}
            </p>
          </div>

          <form onSubmit={handleAuth} className="space-y-4">
            {isSignUp && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                  顯示名稱（好友搜尋用）
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="例如：小明"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-600 outline-none transition focus:border-indigo-500"
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-600 outline-none transition focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                密碼（至少 6 個字元）
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-600 outline-none transition focus:border-indigo-500"
              />
            </div>

            {authError && (
              <p className="rounded-xl border border-rose-900/60 bg-rose-950/60 p-2.5 text-xs text-rose-300">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-gradient-to-r from-indigo-500 via-blue-600 to-violet-600 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-950/50 transition hover:brightness-110 disabled:opacity-50"
            >
              {submitting ? "處理中..." : isSignUp ? "註冊並登入" : "登入"}
            </button>
          </form>

          {installPrompt && (
            <button
              type="button"
              onClick={handleInstallClick}
              className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/80 py-2 text-xs font-medium text-indigo-400 transition hover:bg-zinc-800"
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
              className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400 hover:text-indigo-300"
            >
              <UserPlus className="h-3.5 w-3.5" />
              {isSignUp ? "已有帳號？點此登入" : "還沒有帳號？免費註冊"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const incomingRequests = friendships.filter(
    (f) => f.status === "pending" && f.addressee_id === currentUser.id
  );

  const selectedUser =
    friends.find((f) => f.id === selectedUserId) || null;

  const getRelationWith = (otherUserId: string) =>
    friendships.find(
      (f) =>
        (f.requester_id === currentUser.id && f.addressee_id === otherUserId) ||
        (f.addressee_id === currentUser.id && f.requester_id === otherUserId)
    );

  return (
    <main className="mx-auto flex h-[100dvh] max-w-5xl border-x border-zinc-900 bg-[#09090b]">
      {/* 左側 IG 好友與搜尋面板 */}
      <aside
        className={`flex w-full flex-col border-r border-zinc-800/80 bg-[#111114] md:w-80 ${
          selectedUser ? "hidden md:flex" : "flex"
        }`}
      >
        {/* 頂部個人資訊列（點擊頭像可上傳自訂照片） */}
        <div className="border-b border-zinc-800/80 px-4 py-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/*"
                onChange={handleAvatarUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                disabled={uploadingAvatar}
                className="group relative rounded-full focus:outline-none"
                title="點擊更換個人頭像"
              >
                <Avatar
                  username={currentUser.username}
                  avatarUrl={currentUser.avatar_url}
                  size="md"
                  ring
                />
                <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-[#111114] bg-indigo-500 text-white shadow">
                  {uploadingAvatar ? (
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  ) : (
                    <Camera className="h-2.5 w-2.5" />
                  )}
                </span>
              </button>

              <div>
                <h1 className="text-base font-bold tracking-tight text-white">
                  {currentUser.username}
                </h1>
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  className="text-[11px] text-zinc-500 transition hover:text-indigo-400"
                >
                  點擊頭像更換照片
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1">
              {installPrompt && (
                <button
                  type="button"
                  onClick={handleInstallClick}
                  className="rounded-full p-2 text-indigo-400 transition hover:bg-zinc-800"
                  title="安裝到桌面"
                >
                  <Download className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={handleLogout}
                className="rounded-full p-2 text-zinc-400 transition hover:bg-zinc-800 hover:text-rose-400"
                title="登出"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>

          {avatarMessage && (
            <p className="mt-2 rounded-lg bg-zinc-900 px-2.5 py-1 text-[11px] text-indigo-300">
              {avatarMessage}
            </p>
          )}
        </div>

        {/* IG 搜尋名字加好友輸入框 */}
        <div className="border-b border-zinc-800/60 p-3">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜尋名字加好友..."
              className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 py-2 pl-9 pr-8 text-xs text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-indigo-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 rounded-full p-0.5 text-zinc-500 hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {/* 搜尋結果區塊 */}
          {searchQuery.trim() ? (
            <div className="p-3">
              <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                搜尋結果
              </p>
              {searching ? (
                <p className="py-6 text-center text-xs text-zinc-500">
                  搜尋中...
                </p>
              ) : searchResults.length === 0 ? (
                <p className="py-6 text-center text-xs text-zinc-500">
                  找不到名稱包含「{searchQuery.trim()}」的使用者
                </p>
              ) : (
                <div className="space-y-1.5">
                  {searchResults.map((person) => {
                    const relation = getRelationWith(person.id);
                    const isFriend = relation?.status === "accepted";
                    const isIncoming =
                      relation?.status === "pending" &&
                      relation.addressee_id === currentUser.id;
                    const isOutgoing =
                      relation?.status === "pending" &&
                      relation.requester_id === currentUser.id;

                    return (
                      <div
                        key={person.id}
                        className="flex items-center justify-between rounded-2xl border border-zinc-800/70 bg-zinc-900/50 px-3 py-2.5"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Avatar
                            username={person.username}
                            avatarUrl={person.avatar_url}
                            size="sm"
                          />
                          <p className="truncate text-sm font-medium text-zinc-100">
                            {person.username}
                          </p>
                        </div>

                        {isFriend ? (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedUserId(person.id);
                              setSearchQuery("");
                            }}
                            className="rounded-lg bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                          >
                            發訊息
                          </button>
                        ) : isIncoming && relation ? (
                          <button
                            type="button"
                            onClick={() => handleAcceptRequest(relation.id)}
                            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                          >
                            確認邀請
                          </button>
                        ) : isOutgoing && relation ? (
                          <button
                            type="button"
                            onClick={() => handleRemoveFriendship(relation.id)}
                            className="rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-400 hover:border-rose-500/60 hover:text-rose-300"
                          >
                            已送出
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSendFriendRequest(person.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-indigo-500 to-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:brightness-110"
                          >
                            <UserPlus className="h-3.5 w-3.5" />
                            加好友
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* 收到的好友邀請區塊 */}
              {incomingRequests.length > 0 && (
                <div className="border-b border-zinc-800/80 bg-indigo-950/15 p-3">
                  <div className="mb-2 flex items-center justify-between px-1">
                    <span className="text-[11px] font-semibold text-indigo-400">
                      好友邀請（{incomingRequests.length}）
                    </span>
                  </div>
                  <div className="space-y-2">
                    {incomingRequests.map((req) => {
                      const sender = incomingProfiles[req.requester_id];
                      if (!sender) return null;
                      return (
                        <div
                          key={req.id}
                          className="flex items-center justify-between rounded-2xl border border-indigo-500/20 bg-zinc-900/80 px-3 py-2"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <Avatar
                              username={sender.username}
                              avatarUrl={sender.avatar_url}
                              size="sm"
                            />
                            <p className="truncate text-xs font-semibold text-zinc-100">
                              {sender.username}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleAcceptRequest(req.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-500"
                            >
                              <Check className="h-3 w-3" />
                              確認
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveFriendship(req.id)}
                              className="rounded-lg bg-zinc-800 p-1 text-zinc-400 hover:text-rose-300"
                              title="婉拒"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 已成為好友的訊息列表 */}
              <div className="p-2">
                <div className="mb-1 flex items-center justify-between px-2 py-1.5">
                  <span className="text-xs font-semibold text-zinc-400">
                    訊息（{friends.length} 位好友）
                  </span>
                </div>

                {friends.length === 0 ? (
                  <div className="px-4 py-10 text-center">
                    <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-900 text-zinc-500">
                      <Users className="h-6 w-6" />
                    </div>
                    <p className="text-sm font-medium text-zinc-300">
                      尚未加入任何好友
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                      在上方搜尋框輸入對方的顯示名稱並點擊「加好友」，對方確認後即可開始聊天。
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    {friends.map((friend) => (
                      <button
                        key={friend.id}
                        type="button"
                        onClick={() => setSelectedUserId(friend.id)}
                        className={`flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition ${
                          selectedUser?.id === friend.id
                            ? "bg-zinc-800/90"
                            : "hover:bg-zinc-900/90"
                        }`}
                      >
                        <Avatar
                          username={friend.username}
                          avatarUrl={friend.avatar_url}
                          size="md"
                          ring
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-sm font-semibold text-zinc-100">
                              {friend.username}
                            </p>
                            <UserCheck className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                          </div>
                          <p className="truncate text-xs text-zinc-500">
                            點擊開啟即時對話
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </aside>

      {/* 右側聊天視窗區 */}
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
            onBack={() => setSelectedUserId(null)}
          />
        ) : (
          <div className="text-center">
            <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full border border-zinc-800 bg-zinc-900/60 text-indigo-400">
              <MessageCircle className="h-8 w-8" />
            </div>
            <p className="text-base font-semibold text-zinc-200">你的訊息</p>
            <p className="mt-1 text-xs text-zinc-500">
              從左側搜尋好友或選擇聯絡人開始傳送訊息
            </p>
          </div>
        )}
      </section>
    </main>
  );
}
