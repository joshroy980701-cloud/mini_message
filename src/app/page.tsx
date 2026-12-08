"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import {
  ArrowLeft,
  Bell,
  Camera,
  Check,
  CheckCheck,
  ChevronDown,
  Download,
  Globe,
  Loader2,
  LogOut,
  Maximize2,
  MessageCircle,
  Minimize2,
  Plus,
  Search,
  Settings,
  Type,
  UserCheck,
  UserPlus,
  Users,
  Volume2,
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
import {
  AppLanguage,
  AppSettings,
  DEFAULT_SETTINGS,
  FontSizeOption,
  getAppSettings,
  playMessageChime,
  saveAppSettings,
} from "@/lib/settings";
import { UI_TEXT } from "@/lib/i18n";
import { Friendship, Profile } from "@/types/chat";
import ChatWindow from "@/components/ChatWindow";
import Avatar from "@/components/Avatar";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const LANGUAGE_OPTIONS: { code: AppLanguage; label: string }[] = [
  { code: "zh-TW", label: "繁體中文" },
  { code: "zh-CN", label: "简体中文" },
  { code: "en", label: "English" },
  { code: "ja", label: "日本語" },
];

export default function Home() {
  const [currentUser, setCurrentUser] = useState<Profile | null>(null);
  const [savedAccounts, setSavedAccounts] = useState<SavedAccount[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [friends, setFriends] = useState<Profile[]>([]);
  const [friendships, setFriendships] = useState<Friendship[]>([]);
  const [incomingProfiles, setIncomingProfiles] = useState<
    Record<string, Profile>
  >({});
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  const [showAccountSwitcher, setShowAccountSwitcher] = useState(false);
  const [switchingAccountId, setSwitchingAccountId] = useState<string | null>(
    null
  );
  const [isAddingAccount, setIsAddingAccount] = useState(false);

  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);

  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarMessage, setAvatarMessage] = useState("");
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Profile[]>([]);
  const [searching, setSearching] = useState(false);

  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [authError, setAuthError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const t = UI_TEXT[settings.language];

  useEffect(() => {
    setSavedAccounts(getSavedAccounts());
    setSettings(getAppSettings());

    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const fsHandler = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };

    window.addEventListener("beforeinstallprompt", handler);
    document.addEventListener("fullscreenchange", fsHandler);
    return () => {
      window.removeEventListener("beforeinstallprompt", handler);
      document.removeEventListener("fullscreenchange", fsHandler);
    };
  }, []);

  const toggleFullscreen = async () => {
    if (typeof document === "undefined") return;
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // iOS Safari 需透過「加入主畫面」進入無網址列全螢幕模式
    }
  };

  const updateSettings = async (patch: Partial<AppSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveAppSettings(next);

    if (
      patch.notificationsEnabled &&
      typeof window !== "undefined" &&
      "Notification" in window &&
      Notification.permission === "default"
    ) {
      await Notification.requestPermission();
    }

    if (patch.soundEnabled) {
      playMessageChime();
    }
  };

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
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
        },
        (payload) => {
          const incoming = payload.new as {
            sender_id: string;
            receiver_id: string;
            content?: string;
          };
          if (incoming.receiver_id !== currentUser.id) return;

          if (
            settings.notificationsEnabled &&
            typeof window !== "undefined" &&
            "Notification" in window &&
            Notification.permission === "granted" &&
            document.visibilityState !== "visible"
          ) {
            new Notification("Mini Message", {
              body: incoming.content || "傳送了一則多媒體訊息",
            });
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentUser, syncFriendData, settings.notificationsEnabled]);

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
        throw error || new Error("Expired");
      }

      await loadUserAndFriends(data.session.user, data.session);
      setShowAccountSwitcher(false);
      setIsAddingAccount(false);
    } catch {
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

  const handleStartAddAccount = () => {
    setShowAccountSwitcher(false);
    setEmail("");
    setPassword("");
    setUsername("");
    setAuthError("");
    setIsSignUp(false);
    setIsAddingAccount(true);
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !currentUser) return;

    if (!file.type.startsWith("image/")) {
      setAvatarMessage("請選擇圖片檔案");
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

      if (uploadErr) throw new Error(uploadErr.message);

      const { data: publicData } = supabase.storage
        .from("avatars")
        .getPublicUrl(filePath);

      const newAvatarUrl = publicData.publicUrl;

      const { error: updateErr } = await supabase
        .from("profiles")
        .update({ avatar_url: newAvatarUrl })
        .eq("id", currentUser.id);

      if (updateErr) throw new Error(updateErr.message);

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
      <div className="box-border flex h-[100dvh] w-full max-w-[100vw] items-center justify-center overflow-hidden bg-[#09090b] px-4">
        <p className="text-sm text-zinc-500">Loading...</p>
      </div>
    );
  }

  if (!currentUser || isAddingAccount) {
    return (
      <div className="box-border flex h-[100dvh] w-full max-w-[100vw] flex-col items-center justify-center overflow-hidden bg-[#09090b] px-4">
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
              {currentUser.username}
            </button>
          )}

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
                  顯示名稱
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="例如：小明"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 px-3.5 py-2.5 text-base text-zinc-100 placeholder-zinc-600 outline-none transition focus:border-indigo-500 sm:text-sm"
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
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 px-3.5 py-2.5 text-base text-zinc-100 placeholder-zinc-600 outline-none transition focus:border-indigo-500 sm:text-sm"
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
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 px-3.5 py-2.5 text-base text-zinc-100 placeholder-zinc-600 outline-none transition focus:border-indigo-500 sm:text-sm"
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
              {submitting ? "..." : isSignUp ? "註冊並登入" : "登入"}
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
    <main className="relative box-border flex h-[100dvh] w-full max-w-[100vw] overflow-hidden bg-[#09090b] pt-[max(0.25rem,env(safe-area-inset-top))] pb-[max(0.25rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] sm:px-3 sm:py-2">
      <div className="flex h-full w-full min-w-0 overflow-hidden rounded-2xl border border-zinc-800/80 bg-[#0c0c0f] shadow-2xl">
        {/* 左側 IG 好友與搜尋面板 */}
        <aside
          className={`flex min-w-0 w-full flex-col border-r border-zinc-800/80 bg-[#111114] md:w-80 lg:w-96 ${
            selectedUser ? "hidden md:flex" : "flex"
          }`}
        >
          {/* 頂部個人資訊列：頭像左邊放置「設定按鈕」 */}
          <div className="border-b border-zinc-800/80 px-3.5 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                {/* 頭像左側的設定按鈕 */}
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(true)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zinc-800 bg-zinc-900/90 text-zinc-300 transition hover:border-indigo-500/50 hover:bg-zinc-800 hover:text-white"
                  title={t.settingsTitle}
                >
                  <Settings className="h-4 w-4" />
                </button>

                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarUpload}
                  className="hidden"
                />

                {/* 個人頭像（短按換照片，長按切換帳戶） */}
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
                  className="group relative shrink-0 select-none rounded-full focus:outline-none"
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

                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => setShowAccountSwitcher(true)}
                    className="flex max-w-full items-center gap-1 text-left text-sm font-bold tracking-tight text-white transition hover:text-indigo-300"
                  >
                    <span className="truncate">{currentUser.username}</span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  </button>
                  <p className="truncate text-[10px] text-zinc-500">
                    {t.longPressHint}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-0.5">
                {/* 一鍵全螢幕切換按鈕 */}
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="rounded-full p-2 text-zinc-400 transition hover:bg-zinc-800 hover:text-indigo-300"
                  title={isFullscreen ? "退出全螢幕" : "進入全螢幕"}
                >
                  {isFullscreen ? (
                    <Minimize2 className="h-4 w-4" />
                  ) : (
                    <Maximize2 className="h-4 w-4" />
                  )}
                </button>
                {installPrompt && (
                  <button
                    type="button"
                    onClick={handleInstallClick}
                    className="rounded-full p-2 text-indigo-400 transition hover:bg-zinc-800"
                  >
                    <Download className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleLogout}
                  className="rounded-full p-2 text-zinc-400 transition hover:bg-zinc-800 hover:text-rose-400"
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
                placeholder={t.searchPlaceholder}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 py-2 pl-9 pr-8 text-base text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-indigo-500 sm:text-xs"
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
            {searchQuery.trim() ? (
              <div className="p-3">
                <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  {t.searchResults}
                </p>
                {searching ? (
                  <p className="py-6 text-center text-xs text-zinc-500">...</p>
                ) : searchResults.length === 0 ? (
                  <p className="py-6 text-center text-xs text-zinc-500">
                    「{searchQuery.trim()}」— 0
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
                              {t.messageBtn}
                            </button>
                          ) : isIncoming && relation ? (
                            <button
                              type="button"
                              onClick={() => handleAcceptRequest(relation.id)}
                              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                            >
                              {t.acceptBtn}
                            </button>
                          ) : isOutgoing && relation ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleRemoveFriendship(relation.id)
                              }
                              className="rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-400 hover:border-rose-500/60 hover:text-rose-300"
                            >
                              {t.sentBtn}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSendFriendRequest(person.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-indigo-500 to-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:brightness-110"
                            >
                              <UserPlus className="h-3.5 w-3.5" />
                              {t.addFriendBtn}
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
                {incomingRequests.length > 0 && (
                  <div className="border-b border-zinc-800/80 bg-indigo-950/15 p-3">
                    <div className="mb-2 flex items-center justify-between px-1">
                      <span className="text-[11px] font-semibold text-indigo-400">
                        {t.friendRequests}（{incomingRequests.length}）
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
                                {t.acceptBtn}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveFriendship(req.id)}
                                className="rounded-lg bg-zinc-800 p-1 text-zinc-400 hover:text-rose-300"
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

                <div className="p-2">
                  <div className="mb-1 flex items-center justify-between px-2 py-1.5">
                    <span className="text-xs font-semibold text-zinc-400">
                      {t.messagesHeader}（{friends.length} {t.friendsUnit}）
                    </span>
                  </div>

                  {friends.length === 0 ? (
                    <div className="px-4 py-10 text-center">
                      <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-900 text-zinc-500">
                        <Users className="h-6 w-6" />
                      </div>
                      <p className="text-sm font-medium text-zinc-300">
                        {t.noFriendsTitle}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                        {t.noFriendsDesc}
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
                              {t.chatSubHint}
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

        {/* 右側全螢幕聊天視窗區 */}
        <section
          className={`h-full min-w-0 flex-1 overflow-hidden ${
            selectedUser
              ? "flex flex-col"
              : "hidden md:flex md:items-center md:justify-center"
          }`}
        >
          {selectedUser ? (
            <ChatWindow
              key={`${currentUser.id}-${selectedUser.id}`}
              currentUser={currentUser}
              receiver={selectedUser}
              friends={friends}
              settings={settings}
              onBack={() => setSelectedUserId(null)}
            />
          ) : (
            <div className="text-center">
              <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full border border-zinc-800 bg-zinc-900/60 text-indigo-400">
                <MessageCircle className="h-8 w-8" />
              </div>
              <p className="text-base font-semibold text-zinc-200">
                {t.yourMessagesTitle}
              </p>
              <p className="mt-1 text-xs text-zinc-500">{t.yourMessagesDesc}</p>
            </div>
          )}
        </section>
      </div>

      {/* 應用程式設定彈窗 */}
      {showSettingsModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setShowSettingsModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl border border-zinc-800 bg-[#16161b] p-5 shadow-2xl sm:rounded-3xl"
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-zinc-700 sm:hidden" />

            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
                  <Settings className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">
                    {t.settingsTitle}
                  </h3>
                  <p className="text-xs text-zinc-400">{t.settingsSubtitle}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="rounded-full p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="max-h-[72dvh] space-y-4 overflow-y-auto pr-0.5">
              {/* 1. 語言選擇 */}
              <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-3.5">
                <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-zinc-200">
                  <Globe className="h-4 w-4 text-indigo-400" />
                  <span>{t.languageLabel}</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {LANGUAGE_OPTIONS.map((opt) => {
                    const active = settings.language === opt.code;
                    return (
                      <button
                        key={opt.code}
                        type="button"
                        onClick={() => updateSettings({ language: opt.code })}
                        className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-medium transition ${
                          active
                            ? "border-indigo-500 bg-indigo-600/20 text-white"
                            : "border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        <span>{opt.label}</span>
                        {active && (
                          <Check className="h-3.5 w-3.5 text-indigo-400" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. 通知、提示音、已讀回條開關 */}
              <div className="divide-y divide-zinc-800/80 rounded-2xl border border-zinc-800/80 bg-zinc-900/60">
                <div className="flex items-center justify-between p-3.5">
                  <div className="flex items-center gap-3">
                    <Bell className="h-4 w-4 shrink-0 text-indigo-400" />
                    <div>
                      <p className="text-xs font-semibold text-zinc-100">
                        {t.notificationsLabel}
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        {t.notificationsDesc}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateSettings({
                        notificationsEnabled: !settings.notificationsEnabled,
                      })
                    }
                    className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                      settings.notificationsEnabled
                        ? "bg-indigo-600"
                        : "bg-zinc-700"
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition ${
                        settings.notificationsEnabled ? "left-5" : "left-0.5"
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between p-3.5">
                  <div className="flex items-center gap-3">
                    <Volume2 className="h-4 w-4 shrink-0 text-indigo-400" />
                    <div>
                      <p className="text-xs font-semibold text-zinc-100">
                        {t.soundLabel}
                      </p>
                      <p className="text-[11px] text-zinc-500">{t.soundDesc}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateSettings({ soundEnabled: !settings.soundEnabled })
                    }
                    className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                      settings.soundEnabled ? "bg-indigo-600" : "bg-zinc-700"
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition ${
                        settings.soundEnabled ? "left-5" : "left-0.5"
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between p-3.5">
                  <div className="flex items-center gap-3">
                    <CheckCheck className="h-4 w-4 shrink-0 text-indigo-400" />
                    <div>
                      <p className="text-xs font-semibold text-zinc-100">
                        {t.readReceiptsLabel}
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        {t.readReceiptsDesc}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateSettings({
                        readReceiptsEnabled: !settings.readReceiptsEnabled,
                      })
                    }
                    className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                      settings.readReceiptsEnabled
                        ? "bg-indigo-600"
                        : "bg-zinc-700"
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition ${
                        settings.readReceiptsEnabled ? "left-5" : "left-0.5"
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* 3. 聊天文字大小 */}
              <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-3.5">
                <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-zinc-200">
                  <Type className="h-4 w-4 text-indigo-400" />
                  <span>{t.fontSizeLabel}</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "sm", label: t.fontSmall },
                      { id: "base", label: t.fontNormal },
                      { id: "lg", label: t.fontLarge },
                    ] as { id: FontSizeOption; label: string }[]
                  ).map((item) => {
                    const active = settings.fontSize === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => updateSettings({ fontSize: item.id })}
                        className={`rounded-xl border py-2 text-xs font-medium transition ${
                          active
                            ? "border-indigo-500 bg-indigo-600/20 text-white"
                            : "border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 4. 快捷切換帳戶 */}
              <button
                type="button"
                onClick={() => {
                  setShowSettingsModal(false);
                  setShowAccountSwitcher(true);
                }}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/90 py-3 text-xs font-semibold text-indigo-300 transition hover:bg-zinc-800"
              >
                <Users className="h-4 w-4" />
                <span>{t.switchAccountBtn}</span>
              </button>
            </div>
          </div>
        </div>
      )}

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
