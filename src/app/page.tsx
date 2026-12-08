"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import {
  ArrowLeft,
  Camera,
  Check,
  ChevronDown,
  Download,
  Loader2,
  LogOut,
  MessageCircle,
  Plus,
  Search,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  SavedAccount,
  getSavedAccounts,
  removeSavedAccount,
  updateSavedAccountProfile,
  upsertSavedAccount,
} from "@/lib/accounts";
import { Friendship, Profile } from "@/types/chat";
import ChatWindow from "@/components/ChatWindow";
import Avatar from "@/components/Avatar";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function Home() {
  const [currentUser, setCurrentUser] = useState<Profile | null>(null);
  const [savedAccounts, setSavedAccounts] = useState<SavedAccount[]>([]);
  const [friends, setFriends] = useState<Profile[]>([]);
  const [friendships, setFriendships] = useState<Friendship[]>([]);
  const [incomingProfiles, setIncomingProfiles] = useState<
    Record<string, Profile>
  >({});
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  // 多帳號切換彈窗與新增帳號模式
  const [showAccountSwitcher, setShowAccountSwitcher] = useState(false);
  const [switchingAccountId, setSwitchingAccountId] = useState<string | null>(
    null
  );
  const [isAddingAccount, setIsAddingAccount] = useState(false);

  // 長按頭像偵測計時器
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);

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
    setSavedAccounts(getSavedAccounts());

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
    async (user: User, session?: Session | null) => {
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
        const typedProfile = profile as Profile;
        setCurrentUser(typedProfile);

        // 將目前登入帳號的 Token 與個人資料同步存入本機多帳號清單
        const activeSession =
          session || (await supabase.auth.getSession()).data.session;
        if (activeSession?.access_token && activeSession?.refresh_token) {
          const updatedList = upsertSavedAccount({
            id: typedProfile.id,
            email: user.email || "",
            username: typedProfile.username,
            avatar_url: typedProfile.avatar_url || null,
            access_token: activeSession.access_token,
            refresh_token: activeSession.refresh_token,
            updated_at: Date.now(),
          });
          setSavedAccounts(updatedList);
        }

        await syncFriendData(user.id);
      }
      setLoading(false);
    },
    [syncFriendData]
  );

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        loadUserAndFriends(session.user, session);
      } else {
        setLoading(false);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        loadUserAndFriends(session.user, session);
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
            setSavedAccounts(
              updateSavedAccountProfile(updated.id, {
                username: updated.username,
                avatar_url: updated.avatar_url,
              })
            );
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

  // 長按頭像事件處理（長按 450ms 彈出選擇帳戶選單，短按更換頭像）
  const handleAvatarPointerDown = () => {
    longPressTriggeredRef.current = false;
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);

    longPressTimerRef.current = setTimeout(() => {
      longPressTriggeredRef.current = true;
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        navigator.vibrate(25);
      }
      setShowAccountSwitcher(true);
    }, 450);
  };

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleAvatarClick = () => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    avatarInputRef.current?.click();
  };

  // 切換至另一個已儲存的帳戶
  const handleSwitchAccount = async (target: SavedAccount) => {
    if (switchingAccountId) return;
    if (target.id === currentUser?.id) {
      setShowAccountSwitcher(false);
      return;
    }

    setSwitchingAccountId(target.id);
    setSelectedUserId(null);
    setSearchQuery("");

    try {
      const { data, error } = await supabase.auth.setSession({
        access_token: target.access_token,
        refresh_token: target.refresh_token,
      });

      if (error || !data.session?.user) {
        throw error || new Error("登入憑證已過期");
      }

      await loadUserAndFriends(data.session.user, data.session);
      setShowAccountSwitcher(false);
      setIsAddingAccount(false);
    } catch {
      // 若該帳戶憑證過期，移除舊憑證並預填 Email 讓使用者重新輸入密碼
      setSavedAccounts(removeSavedAccount(target.id));
      setShowAccountSwitcher(false);
      setEmail(target.email);
      setPassword("");
      setIsSignUp(false);
      setAuthError(`「${target.username}」的登入憑證已過期，請重新輸入密碼`);
      setIsAddingAccount(true);
    } finally {
      setSwitchingAccountId(null);
    }
  };

  // 點擊「新增或登入其他帳戶」（保留原帳戶 Token 不登出）
  const handleStartAddAccount = () => {
    setShowAccountSwitcher(false);
    setEmail("");
    setPassword("");
    setUsername("");
    setAuthError("");
    setIsSignUp(false);
    setIsAddingAccount(true);
  };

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
      setSavedAccounts(
        updateSavedAccountProfile(currentUser.id, { avatar_url: newAvatarUrl })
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
        } else if (data.user && data.session) {
          setSelectedUserId(null);
          setIsAddingAccount(false);
          await loadUserAndFriends(data.user, data.session);
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        if (data.user && data.session) {
          setSelectedUserId(null);
          setIsAddingAccount(false);
          await loadUserAndFriends(data.user, data.session);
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

  // 登出目前帳戶（若有其他已保存帳戶則自動切換過去）
  const handleLogout = async () => {
    setShowAccountSwitcher(false);
    if (!currentUser) {
      await supabase.auth.signOut();
      return;
    }

    const remaining = removeSavedAccount(currentUser.id);
    setSavedAccounts(remaining);
    setSelectedUserId(null);

    if (remaining.length > 0) {
      const nextAcc = remaining[0];
      const { data, error } = await supabase.auth.setSession({
        access_token: nextAcc.access_token,
        refresh_token: nextAcc.refresh_token,
      });
      if (!error && data.session?.user) {
        await loadUserAndFriends(data.session.user, data.session);
        return;
      }
    }

    await supabase.auth.signOut();
  };

  if (loading) {
    return (
      <div className="flex h-[100dvh] items-center justify-center bg-[#09090b]">
        <p className="text-sm text-zinc-500">載入中...</p>
      </div>
    );
  }

  // 深色質感登入 / 註冊畫面（支援「新增其他帳戶」時返回原帳戶）
  if (!currentUser || isAddingAccount) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#09090b] px-4">
        <div className="w-full max-w-sm rounded-3xl border border-zinc-800/90 bg-[#121216] p-7 shadow-2xl">
          {currentUser && isAddingAccount && (
            <button
              type="button"
              onClick={() => {
                setIsAddingAccount(false);
                setAuthError("");
              }}
              className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/90 px-3 py-1 text-xs text-zinc-300 transition hover:bg-zinc-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              返回「{currentUser.username}」
            </button>
          )}

          <div className="mb-6 flex flex-col items-center text-center">
            <div className="mb-3 rounded-2xl bg-gradient-to-tr from-amber-500 via-fuchsia-500 to-indigo-500 p-[2px] shadow-lg shadow-indigo-950/50">
              <div className="flex h-14 w-14 items-center justify-center rounded-[14px] bg-[#121216] text-white">
                <MessageCircle className="h-7 w-7 text-indigo-400" />
              </div>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              {isAddingAccount ? "新增其他帳戶" : "Mini Message"}
            </h1>
            <p className="mt-1 text-xs text-zinc-400">
              {isSignUp
                ? "建立新個人檔案並加入多帳戶清單"
                : "登入後可長按頭像隨時切換多個帳戶"}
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

          {installPrompt && !isAddingAccount && (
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

  const selectedUser = friends.find((f) => f.id === selectedUserId) || null;

  const getRelationWith = (otherUserId: string) =>
    friendships.find(
      (f) =>
        (f.requester_id === currentUser.id && f.addressee_id === otherUserId) ||
        (f.addressee_id === currentUser.id && f.requester_id === otherUserId)
    );

  // 確保目前帳戶一定顯示在多帳號選單中
  const displayAccounts: SavedAccount[] = savedAccounts.some(
    (a) => a.id === currentUser.id
  )
    ? savedAccounts
    : [
        {
          id: currentUser.id,
          email: "",
          username: currentUser.username,
          avatar_url: currentUser.avatar_url || null,
          access_token: "",
          refresh_token: "",
          updated_at: Date.now(),
        },
        ...savedAccounts,
      ];

  return (
    <main className="relative mx-auto flex h-[100dvh] max-w-5xl border-x border-zinc-900 bg-[#09090b]">
      {/* 左側 IG 好友與搜尋面板 */}
      <aside
        className={`flex w-full flex-col border-r border-zinc-800/80 bg-[#111114] md:w-80 ${
          selectedUser ? "hidden md:flex" : "flex"
        }`}
      >
        {/* 頂部個人資訊列（長按頭像跳出帳戶切換選單，短按更換頭像） */}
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
                onPointerDown={handleAvatarPointerDown}
                onPointerUp={clearLongPressTimer}
                onPointerLeave={clearLongPressTimer}
                onPointerCancel={clearLongPressTimer}
                onContextMenu={(e) => {
                  e.preventDefault();
                  clearLongPressTimer();
                  setShowAccountSwitcher(true);
                }}
                onClick={handleAvatarClick}
                disabled={uploadingAvatar}
                className="group relative select-none rounded-full focus:outline-none"
                title="短按更換照片 · 長按切換帳戶"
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
                <button
                  type="button"
                  onClick={() => setShowAccountSwitcher(true)}
                  className="flex items-center gap-1 text-left text-base font-bold tracking-tight text-white transition hover:text-indigo-300"
                  title="開啟帳戶切換選單"
                >
                  <span>{currentUser.username}</span>
                  <ChevronDown className="h-4 w-4 text-zinc-400" />
                </button>
                <p className="text-[11px] text-zinc-500">
                  長按頭像切換帳戶（已存 {displayAccounts.length} 個）
                </p>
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
                title="登出目前帳戶"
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
            key={`${currentUser.id}-${selectedUser.id}`}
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

      {/* IG 風格底部「選擇帳戶切換」彈出選單 */}
      {showAccountSwitcher && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setShowAccountSwitcher(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl border border-zinc-800 bg-[#16161b] p-5 shadow-2xl sm:rounded-3xl"
          >
            {/* 手機版底部拉桿 */}
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-zinc-700 sm:hidden" />

            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-white">切換帳戶</h3>
                <p className="text-xs text-zinc-400">
                  點選已登入的帳戶即可立即切換身分
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAccountSwitcher(false)}
                className="rounded-full p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* 已儲存的多帳戶列表 */}
            <div className="max-h-72 space-y-1.5 overflow-y-auto">
              {displayAccounts.map((acc) => {
                const isActive = acc.id === currentUser.id;
                const isSwitching = switchingAccountId === acc.id;

                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => handleSwitchAccount(acc)}
                    disabled={Boolean(switchingAccountId)}
                    className={`flex w-full items-center justify-between rounded-2xl border px-3.5 py-3 text-left transition ${
                      isActive
                        ? "border-indigo-500/40 bg-indigo-500/10"
                        : "border-zinc-800/80 bg-zinc-900/60 hover:bg-zinc-800/80"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar
                        username={acc.username}
                        avatarUrl={acc.avatar_url}
                        size="md"
                        ring={isActive}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-zinc-100">
                          {acc.username}
                        </p>
                        {acc.email && (
                          <p className="truncate text-xs text-zinc-500">
                            {acc.email}
                          </p>
                        )}
                      </div>
                    </div>

                    {isSwitching ? (
                      <Loader2 className="h-5 w-5 shrink-0 animate-spin text-indigo-400" />
                    ) : isActive ? (
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-500 text-white">
                        <Check className="h-3.5 w-3.5" />
                      </span>
                    ) : (
                      <span className="h-5 w-5 shrink-0 rounded-full border border-zinc-700" />
                    )}
                  </button>
                );
              })}

              {/* 新增或登入其他帳戶按鈕 */}
              <button
                type="button"
                onClick={handleStartAddAccount}
                className="flex w-full items-center gap-3 rounded-2xl border border-dashed border-zinc-800 px-3.5 py-3 text-left transition hover:border-indigo-500/50 hover:bg-zinc-900/80"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900 text-zinc-200">
                  <Plus className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-zinc-100">
                    新增帳戶
                  </p>
                  <p className="text-xs text-zinc-500">
                    登入現有帳戶或註冊新的個人檔案
                  </p>
                </div>
              </button>
            </div>

            {/* 底部快捷功能列 */}
            <div className="mt-4 grid grid-cols-2 gap-2 border-t border-zinc-800/80 pt-3">
              <button
                type="button"
                onClick={() => {
                  setShowAccountSwitcher(false);
                  avatarInputRef.current?.click();
                }}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-zinc-900 py-2.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
              >
                <Camera className="h-3.5 w-3.5 text-indigo-400" />
                更換目前頭像
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-zinc-900 py-2.5 text-xs font-medium text-rose-400 transition hover:bg-rose-950/40"
              >
                <LogOut className="h-3.5 w-3.5" />
                登出此帳戶
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
