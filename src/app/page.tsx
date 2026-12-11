"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import {
  ArrowLeft,
  Bell,
  BellRing,
  Calendar,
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
  Send,
  Settings,
  Smartphone,
  Sparkles,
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
  playSendChime,
  saveAppSettings,
} from "@/lib/settings";
import {
  MobileNotificationStatus,
  getMobileNotificationStatus,
  registerNotificationSW,
  requestMobileNotificationPermission,
  sendMobileSystemNotification,
  syncBackgroundPushSubscription,
} from "@/lib/notifications";
import {
  boostProMotionFrame,
  initAdaptiveRefreshRate,
} from "@/lib/frameRate";
import { UI_TEXT } from "@/lib/i18n";
import { Friendship, Message, Profile } from "@/types/chat";
import ChatWindow from "@/components/ChatWindow";
import Avatar from "@/components/Avatar";
import NativePushRegistrar from "@/components/NativePushRegistrar";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface InAppNotificationBanner {
  id: string;
  type: "message" | "friend_request" | "system";
  senderId: string;
  senderName: string;
  senderAvatar?: string | null;
  preview: string;
  createdAt: string;
}

interface HomeSnapshotCache {
  user: Profile;
  friends: Profile[];
  friendships: Friendship[];
  incomingProfiles: Record<string, Profile>;
  unreadByFriend: Record<string, number>;
  lastMessageByFriend: Record<string, Message>;
}

type CategoryFilter = "all" | "online" | "unread";

const HOME_CACHE_PREFIX = "mini_msg_home_cache_v1_";

const LANGUAGE_OPTIONS: { code: AppLanguage; label: string }[] = [
  { code: "zh-TW", label: "繁體中文" },
  { code: "zh-CN", label: "简体中文" },
  { code: "en", label: "English" },
  { code: "ja", label: "日本語" },
];

function readHomeSnapshot(userId: string): HomeSnapshotCache | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${HOME_CACHE_PREFIX}${userId}`);
    if (!raw) return null;
    return JSON.parse(raw) as HomeSnapshotCache;
  } catch {
    return null;
  }
}

function writeHomeSnapshot(userId: string, snapshot: HomeSnapshotCache) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${HOME_CACHE_PREFIX}${userId}`,
      JSON.stringify(snapshot)
    );
  } catch {
    // 忽略儲存空間限制
  }
}

function isDeletedForUser(deletedBy: unknown, userId: string): boolean {
  return Array.isArray(deletedBy) && deletedBy.includes(userId);
}

function formatNotificationPreview(msg: Partial<Message>): string {
  if (msg.is_unsent) return "";
  if (msg.file_type === "sticker/builtin") {
    return `[貼圖] ${msg.file_name || ""}`.trim();
  }
  if (msg.file_type === "sticker/image") {
    return "[GIF / 貼圖]";
  }
  if (msg.content?.trim()) {
    return msg.content.trim();
  }
  if (msg.file_type === "image/gallery") {
    try {
      const arr = JSON.parse(msg.file_url || "[]");
      if (Array.isArray(arr) && arr.length > 0) {
        return `傳送了 ${arr.length} 張相片`;
      }
    } catch {
      // 忽略解析錯誤
    }
    return "傳送了多張相片";
  }
  if (msg.file_type === "image/gif") return "傳送了一張 GIF";
  if (msg.file_type?.startsWith("image/")) return "傳送了一張相片";
  if (msg.file_type?.startsWith("video/")) return "傳送了一段影片";
  if (msg.file_type?.startsWith("audio/")) return "傳送了一則語音訊息";
  if (msg.file_name) return `傳送了檔案：${msg.file_name}`;
  return "傳送了一則新訊息";
}

function formatShortTime(isoString?: string): string {
  if (!isoString) return "";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (isToday) {
    return date.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

function getMonthKey(isoString?: string): string | null {
  if (!isoString) return null;
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function formatMonthLabel(monthKey: string): string {
  const parts = monthKey.split("-");
  if (parts.length !== 2) return monthKey;
  return `${Number(parts[1])}月`;
}

function FriendListSkeleton() {
  return (
    <div className="space-y-2.5 px-3 py-2">
      {[0, 1, 2, 3, 4].map((idx) => (
        <div
          key={idx}
          style={{ "--stagger-index": idx } as React.CSSProperties}
          className="jp-waterfall-item jp-glass-card flex items-center gap-3 rounded-2xl p-3"
        >
          <div className="jp-shimmer h-11 w-11 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="jp-shimmer h-3.5 w-24 rounded-full" />
              <div className="jp-shimmer h-3 w-10 rounded-full" />
            </div>
            <div className="jp-shimmer h-3 w-40 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Home() {
  const [currentUser, setCurrentUser] = useState<Profile | null>(null);
  const [savedAccounts, setSavedAccounts] = useState<SavedAccount[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [mobileNotifStatus, setMobileNotifStatus] =
    useState<MobileNotificationStatus>({
      supported: false,
      permission: "unsupported",
      isIOS: false,
      isStandalone: false,
      pushSubscribed: false,
    });

  const [friends, setFriends] = useState<Profile[]>([]);
  const [friendships, setFriendships] = useState<Friendship[]>([]);
  const [incomingProfiles, setIncomingProfiles] = useState<
    Record<string, Profile>
  >({});
  const [onlineUserIds, setOnlineUserIds] = useState<Record<string, boolean>>(
    {}
  );
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [selectedMonth, setSelectedMonth] = useState<string>("all");

  const [unreadByFriend, setUnreadByFriend] = useState<Record<string, number>>(
    {}
  );
  const [lastMessageByFriend, setLastMessageByFriend] = useState<
    Record<string, Message>
  >({});
  const [inAppBanner, setInAppBanner] =
    useState<InAppNotificationBanner | null>(null);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectedUserIdRef = useRef<string | null>(null);
  const showSettingsModalRef = useRef(false);
  const showAccountSwitcherRef = useRef(false);
  const isAddingAccountRef = useRef(false);
  const hasPushedChatHistoryRef = useRef(false);
  const activeLoadingUidRef = useRef<string | null>(null);

  const friendsRef = useRef<Profile[]>([]);
  const incomingProfilesRef = useRef<Record<string, Profile>>({});
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);

  const [showAccountSwitcher, setShowAccountSwitcher] = useState(false);
  const [switchingAccountId, setSwitchingAccountId] = useState<string | null>(
    null
  );
  const [isAddingAccount, setIsAddingAccount] = useState(false);

  useEffect(() => {
    initAdaptiveRefreshRate();
  }, []);

  useEffect(() => {
    selectedUserIdRef.current = selectedUserId;
  }, [selectedUserId]);

  useEffect(() => {
    showSettingsModalRef.current = showSettingsModal;
  }, [showSettingsModal]);

  useEffect(() => {
    showAccountSwitcherRef.current = showAccountSwitcher;
  }, [showAccountSwitcher]);

  useEffect(() => {
    isAddingAccountRef.current = isAddingAccount;
  }, [isAddingAccount]);

  useEffect(() => {
    friendsRef.current = friends;
  }, [friends]);

  useEffect(() => {
    incomingProfilesRef.current = incomingProfiles;
  }, [incomingProfiles]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);

  const [uploadingAvatar, setUploadingAvatar] = useState(false);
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

  const t = UI_TEXT[settings.language] || UI_TEXT["zh-TW"];

  const triggerInAppBanner = useCallback((banner: InAppNotificationBanner) => {
    boostProMotionFrame(360);
    setInAppBanner(banner);
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = setTimeout(() => {
      setInAppBanner((prev) => (prev?.id === banner.id ? null : prev));
    }, 3200);
  }, []);

  const showSystemToast = useCallback(
    (title: string, preview: string, avatar?: string | null) => {
      triggerInAppBanner({
        id: `sys-${Date.now()}`,
        type: "system",
        senderId: "",
        senderName: title,
        senderAvatar: avatar || null,
        preview,
        createdAt: new Date().toISOString(),
      });
    },
    [triggerInAppBanner]
  );

  const handleOpenChatWithFriend = useCallback((friendId: string) => {
    boostProMotionFrame(420);
    if (
      typeof window !== "undefined" &&
      !hasPushedChatHistoryRef.current &&
      !selectedUserIdRef.current
    ) {
      try {
        window.history.pushState(
          { miniMsgView: "chat", friendId },
          "",
          window.location.href
        );
        hasPushedChatHistoryRef.current = true;
      } catch {
        // 忽略歷史紀錄限制
      }
    }

    setSelectedUserId(friendId);
    setUnreadByFriend((prev) => {
      if (!prev[friendId]) return prev;
      const copy = { ...prev };
      delete copy[friendId];
      return copy;
    });
  }, []);

  const handleCloseChatToHome = useCallback(() => {
    boostProMotionFrame(420);
    setSelectedUserId(null);
    if (typeof window !== "undefined" && hasPushedChatHistoryRef.current) {
      hasPushedChatHistoryRef.current = false;
      try {
        window.history.back();
      } catch {
        // 忽略歷史紀錄限制
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handlePopState = () => {
      boostProMotionFrame(360);
      if (showSettingsModalRef.current) {
        setShowSettingsModal(false);
        return;
      }
      if (showAccountSwitcherRef.current) {
        setShowAccountSwitcher(false);
        return;
      }
      if (isAddingAccountRef.current) {
        setIsAddingAccount(false);
        setAuthError("");
        return;
      }
      if (selectedUserIdRef.current) {
        hasPushedChatHistoryRef.current = false;
        setSelectedUserId(null);
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, []);

  useEffect(() => {
    try {
      setSavedAccounts(getSavedAccounts());
      const loadedSettings = getAppSettings();
      setSettings(loadedSettings);
      settingsRef.current = loadedSettings;
    } catch {
      // 忽略本機儲存異常
    }

    registerNotificationSW();
    setMobileNotifStatus(getMobileNotificationStatus());

    if (typeof window !== "undefined") {
      try {
        const params = new URLSearchParams(window.location.search);
        const chatParam = params.get("chat");
        if (chatParam) {
          window.history.replaceState({}, "", "/");
          handleOpenChatWithFriend(chatParam);
        }
      } catch {
        // 忽略網址解析異常
      }
    }

    const handleSWMessage = (event: MessageEvent) => {
      if (event.data?.type === "OPEN_CHAT" && event.data?.senderId) {
        handleOpenChatWithFriend(event.data.senderId);
      }
    };

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", handleSWMessage);
    }

    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const fsHandler = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    const visibilityRefresh = () => {
      if (document.visibilityState === "visible") {
        setMobileNotifStatus(getMobileNotificationStatus());
      }
    };

    window.addEventListener("beforeinstallprompt", handler);
    document.addEventListener("fullscreenchange", fsHandler);
    document.addEventListener("visibilitychange", visibilityRefresh);

    return () => {
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", handleSWMessage);
      }
      window.removeEventListener("beforeinstallprompt", handler);
      document.removeEventListener("fullscreenchange", fsHandler);
      document.removeEventListener("visibilitychange", visibilityRefresh);
    };
  }, [handleOpenChatWithFriend]);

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

  const handleEnableMobileNotifications = async () => {
    const result = await requestMobileNotificationPermission(currentUser?.id);
    if (result === "granted" && currentUser?.id) {
      await syncBackgroundPushSubscription(currentUser.id);
    }
    const updatedStatus = getMobileNotificationStatus();
    setMobileNotifStatus(updatedStatus);

    if (result === "granted") {
      const next = { ...settings, notificationsEnabled: true };
      setSettings(next);
      settingsRef.current = next;
      saveAppSettings(next);
      showSystemToast("已儲存設定", "手機系統通知與背景推播已開啟");

      await sendMobileSystemNotification({
        title: "Mini Message",
        body: "手機系統通知與背景推播已開啟！關閉軟體也能即時收到通知。",
        tag: "mini-message-enabled",
      });
    }
  };

  const updateSettings = async (patch: Partial<AppSettings>) => {
    boostProMotionFrame(300);
    const next = { ...settings, ...patch };
    setSettings(next);
    settingsRef.current = next;
    saveAppSettings(next);
    showSystemToast("設定已同步儲存", "偏好設定已即時套用至目前裝置");

    if (patch.notificationsEnabled) {
      const result = await requestMobileNotificationPermission(currentUser?.id);
      if (result === "granted" && currentUser?.id) {
        await syncBackgroundPushSubscription(currentUser.id);
      }
      setMobileNotifStatus(getMobileNotificationStatus());
      if (result === "granted") {
        await sendMobileSystemNotification({
          title: "Mini Message",
          body: "手機系統通知與背景推播已開啟",
          tag: "mini-message-toggle",
        });
      }
    }

    if (patch.soundEnabled) {
      playMessageChime();
    }

    if (patch.sendSoundEnabled) {
      playSendChime();
    }
  };

  const handleSendTestNotification = async () => {
    let currentPerm = mobileNotifStatus.permission;
    if (currentPerm === "default") {
      currentPerm = await requestMobileNotificationPermission(currentUser?.id);
    }
    if (currentPerm === "granted" && currentUser?.id) {
      await syncBackgroundPushSubscription(currentUser.id);
    }
    setMobileNotifStatus(getMobileNotificationStatus());

    if (settings.soundEnabled) {
      playMessageChime();
    }

    const sentSystem = await sendMobileSystemNotification({
      title: "Mini Message",
      body: "手機系統通知測試成功！背景推播已同步綁定此裝置。",
      tag: `test-${Date.now()}`,
      senderId: selectedUserId || undefined,
      icon: currentUser?.avatar_url || undefined,
    });

    if (!sentSystem) {
      showSystemToast(
        "Mini Message",
        mobileNotifStatus.isIOS && !mobileNotifStatus.isStandalone
          ? "iPhone 請先按 Safari 分享鍵 →「加入主畫面」即可使用系統通知"
          : "請先允許瀏覽器的系統通知權限",
        currentUser?.avatar_url
      );
    } else {
      showSystemToast("測試推播已發送", "系統通知已成功傳送至本機裝置");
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

  const syncFriendData = useCallback(
    async (userId: string, profileForCache?: Profile | null) => {
      const [{ data: rows }, { data: recentMsgs }] = await Promise.all([
        supabase
          .from("friendships")
          .select("*")
          .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`)
          .order("created_at", { ascending: false }),
        supabase
          .from("messages")
          .select("*")
          .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
          .order("created_at", { ascending: false })
          .limit(120),
      ]);

      const list = (rows as Friendship[]) || [];
      setFriendships(list);

      const acceptedFriendIds = list
        .filter((f) => f.status === "accepted")
        .map((f) =>
          f.requester_id === userId ? f.addressee_id : f.requester_id
        );

      const incomingRequesterIds = list
        .filter((f) => f.status === "pending" && f.addressee_id === userId)
        .map((f) => f.requester_id);

      const allIds = Array.from(
        new Set([...acceptedFriendIds, ...incomingRequesterIds])
      );

      let nextFriends: Profile[] = [];
      let nextIncomingProfiles: Record<string, Profile> = {};

      if (allIds.length > 0) {
        const { data: profileRows } = await supabase
          .from("profiles")
          .select("id, username, avatar_url")
          .in("id", allIds);

        ((profileRows as Profile[]) || []).forEach((p) => {
          nextIncomingProfiles[p.id] = p;
        });

        nextFriends = acceptedFriendIds
          .map((id) => nextIncomingProfiles[id])
          .filter((p): p is Profile => Boolean(p));
      }

      setFriends(nextFriends);
      setIncomingProfiles(nextIncomingProfiles);

      const unreadMap: Record<string, number> = {};
      const latestMap: Record<string, Message> = {};
      const msgList = (recentMsgs as Message[]) || [];

      for (const msg of msgList) {
        if (msg.is_unsent || isDeletedForUser(msg.deleted_by, userId)) continue;
        const peerId =
          msg.sender_id === userId ? msg.receiver_id : msg.sender_id;

        if (!latestMap[peerId]) {
          latestMap[peerId] = msg;
        }

        if (
          msg.receiver_id === userId &&
          !msg.read_at &&
          selectedUserIdRef.current !== msg.sender_id
        ) {
          unreadMap[msg.sender_id] = (unreadMap[msg.sender_id] || 0) + 1;
        }
      }

      setUnreadByFriend(unreadMap);
      setLastMessageByFriend(latestMap);

      if (profileForCache) {
        writeHomeSnapshot(userId, {
          user: profileForCache,
          friends: nextFriends,
          friendships: list,
          incomingProfiles: nextIncomingProfiles,
          unreadByFriend: unreadMap,
          lastMessageByFriend: latestMap,
        });
      }
    },
    []
  );

  const handleChatMessagesRead = useCallback((friendId: string) => {
    setUnreadByFriend((prev) => {
      if (!prev[friendId]) return prev;
      const copy = { ...prev };
      delete copy[friendId];
      return copy;
    });
  }, []);

  const handleChatMessageSent = useCallback((sentMsg: Message) => {
    setLastMessageByFriend((prev) => ({
      ...prev,
      [sentMsg.receiver_id]: sentMsg,
    }));
  }, []);

  const handleMarkAllAsRead = async () => {
    if (!currentUser) return;
    setUnreadByFriend({});
    showSystemToast("全部已讀", "所有未讀訊息標記已清除");
    const now = new Date().toISOString();
    await supabase
      .from("messages")
      .update({ read_at: now } as never)
      .eq("receiver_id", currentUser.id)
      .is("read_at", null);
  };

  const loadUserAndFriends = useCallback(
    async (user: User, session?: Session | null, forceReload = false) => {
      if (!forceReload && activeLoadingUidRef.current === user.id) {
        return;
      }
      activeLoadingUidRef.current = user.id;
      setAuthError("");

      try {
        const cached = readHomeSnapshot(user.id);
        if (cached?.user) {
          setCurrentUser(cached.user);
          setFriends(cached.friends || []);
          setFriendships(cached.friendships || []);
          setIncomingProfiles(cached.incomingProfiles || {});
          setUnreadByFriend(cached.unreadByFriend || {});
          setLastMessageByFriend(cached.lastMessageByFriend || {});
          setLoading(false);
        }

        const { data: existing, error: selectError } = await supabase
          .from("profiles")
          .select("id, username, avatar_url")
          .eq("id", user.id)
          .maybeSingle();

        if (selectError) {
          if (!cached) {
            setAuthError(`讀取個人資料失敗：${selectError.message}`);
            setLoading(false);
          }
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
            .insert({ id: user.id, username: fallbackName } as never)
            .select("id, username, avatar_url")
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

          try {
            if (
              typeof window !== "undefined" &&
              "Notification" in window &&
              window.Notification?.permission === "granted" &&
              settingsRef.current.notificationsEnabled
            ) {
              syncBackgroundPushSubscription(typedProfile.id).then(() => {
                setMobileNotifStatus(getMobileNotificationStatus());
              });
            }
          } catch {
            // 忽略部分 WebView 的通知權限存取限制
          }

          const activeSession =
            session || (await supabase.auth.getSession()).data.session;
          if (activeSession?.access_token && activeSession?.refresh_token) {
            const updatedList = upsertSavedAccount({
              id: typedProfile.id,
              email: user.email || "",
              username: typedProfile.username || "使用者",
              avatar_url: typedProfile.avatar_url || null,
              access_token: activeSession.access_token,
              refresh_token: activeSession.refresh_token,
              updated_at: Date.now(),
            });
            setSavedAccounts(updatedList);
          }

          await syncFriendData(user.id, typedProfile);
        }
        setLoading(false);
      } finally {
        activeLoadingUidRef.current = null;
      }
    },
    [syncFriendData]
  );

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!mounted) return;
      if (session?.user) {
        loadUserAndFriends(session.user, session);
      } else {
        setLoading(false);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === "INITIAL_SESSION") return;

      if (session?.user) {
        loadUserAndFriends(
          session.user,
          session,
          event === "USER_UPDATED" || event === "SIGNED_IN"
        );
      } else if (event === "SIGNED_OUT") {
        setCurrentUser(null);
        setFriends([]);
        setFriendships([]);
        setOnlineUserIds({});
        setUnreadByFriend({});
        setLastMessageByFriend({});
        setSelectedUserId(null);
        hasPushedChatHistoryRef.current = false;
        setLoading(false);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadUserAndFriends]);

  useEffect(() => {
    if (!currentUser) return;

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let activeChannel: ReturnType<typeof supabase.channel> | null = null;

    const connectPresence = () => {
      if (cancelled) return;
      const channel = supabase.channel("global-online-presence", {
        config: { presence: { key: currentUser.id } },
      });
      activeChannel = channel;

      channel
        .on("presence", { event: "sync" }, () => {
          const state = channel.presenceState();
          const onlineMap: Record<string, boolean> = {};
          Object.keys(state).forEach((uid) => {
            if (state[uid]?.length) {
              onlineMap[uid] = true;
            }
          });
          setOnlineUserIds(onlineMap);
        })
        .subscribe(async (status) => {
          if (status === "SUBSCRIBED") {
            await channel.track({
              user_id: currentUser.id,
              online_at: new Date().toISOString(),
            });
          } else if (status === "CLOSED" && !cancelled) {
            reconnectTimer = setTimeout(connectPresence, 800);
          }
        });
    };

    connectPresence();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (activeChannel) supabase.removeChannel(activeChannel);
    };
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) return;

    const channel = supabase
      .channel(`user-sync-${currentUser.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "friendships",
        },
        async (payload) => {
          const row = payload.new as Friendship;
          await syncFriendData(currentUser.id, currentUser);

          if (
            row.addressee_id === currentUser.id &&
            row.status === "pending"
          ) {
            let senderProfile =
              incomingProfilesRef.current[row.requester_id] ||
              friendsRef.current.find((f) => f.id === row.requester_id);

            if (!senderProfile) {
              const { data } = await supabase
                .from("profiles")
                .select("id, username, avatar_url")
                .eq("id", row.requester_id)
                .maybeSingle();
              if (data) senderProfile = data as Profile;
            }

            const senderName = senderProfile?.username || "新用戶";
            const currentSettings = settingsRef.current;

            if (currentSettings.soundEnabled) {
              playMessageChime();
            }

            let sentSystem = false;
            if (currentSettings.notificationsEnabled) {
              sentSystem = await sendMobileSystemNotification({
                title: "Mini Message · 好友邀請",
                body: `${senderName} 想加你為好友`,
                tag: `req-${row.id}`,
                icon: senderProfile?.avatar_url || undefined,
              });
            }

            if (!sentSystem && currentSettings.inAppBannerEnabled) {
              triggerInAppBanner({
                id: `req-${row.id}`,
                type: "friend_request",
                senderId: row.requester_id,
                senderName,
                senderAvatar: senderProfile?.avatar_url || null,
                preview: "向你傳送了好友邀請",
                createdAt: row.created_at || new Date().toISOString(),
              });
            }
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "friendships",
        },
        () => {
          syncFriendData(currentUser.id, currentUser);
        }
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "friendships",
        },
        () => {
          syncFriendData(currentUser.id, currentUser);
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
            syncFriendData(currentUser.id, currentUser);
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
        async (payload) => {
          const incoming = payload.new as Message;
          if (
            incoming.is_unsent ||
            isDeletedForUser(incoming.deleted_by, currentUser.id)
          ) {
            return;
          }

          if (incoming.sender_id === currentUser.id) {
            setLastMessageByFriend((prev) => ({
              ...prev,
              [incoming.receiver_id]: incoming,
            }));
            return;
          }

          if (incoming.receiver_id !== currentUser.id) return;

          setLastMessageByFriend((prev) => ({
            ...prev,
            [incoming.sender_id]: incoming,
          }));

          const isPageVisible =
            typeof document !== "undefined" &&
            document.visibilityState === "visible";
          const isActivelyChattingWithSender =
            selectedUserIdRef.current === incoming.sender_id && isPageVisible;

          if (isActivelyChattingWithSender) {
            return;
          }

          setUnreadByFriend((prev) => ({
            ...prev,
            [incoming.sender_id]: (prev[incoming.sender_id] || 0) + 1,
          }));

          let senderProfile =
            friendsRef.current.find((f) => f.id === incoming.sender_id) ||
            incomingProfilesRef.current[incoming.sender_id];

          if (!senderProfile) {
            const { data } = await supabase
              .from("profiles")
              .select("id, username, avatar_url")
              .eq("id", incoming.sender_id)
              .maybeSingle();
            if (data) {
              senderProfile = data as Profile;
              syncFriendData(currentUser.id, currentUser);
            }
          }

          const senderName = senderProfile?.username || "好友";
          const previewText = formatNotificationPreview(incoming);
          const currentSettings = settingsRef.current;

          if (currentSettings.soundEnabled) {
            playMessageChime();
          }

          let sentSystem = false;
          if (currentSettings.notificationsEnabled) {
            sentSystem = await sendMobileSystemNotification({
              title: senderName,
              body: previewText,
              tag: `chat-${incoming.sender_id}`,
              senderId: incoming.sender_id,
              icon: senderProfile?.avatar_url || undefined,
            });
          }

          if (
            !sentSystem &&
            currentSettings.inAppBannerEnabled &&
            selectedUserIdRef.current !== incoming.sender_id
          ) {
            triggerInAppBanner({
              id: incoming.id,
              type: "message",
              senderId: incoming.sender_id,
              senderName,
              senderAvatar: senderProfile?.avatar_url || null,
              preview: previewText,
              createdAt: incoming.created_at,
            });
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
          if (
            updated.sender_id === currentUser.id ||
            updated.receiver_id === currentUser.id
          ) {
            if (updated.is_unsent) {
              syncFriendData(currentUser.id, currentUser);
              return;
            }

            const peerId =
              updated.sender_id === currentUser.id
                ? updated.receiver_id
                : updated.sender_id;

            setLastMessageByFriend((prev) =>
              prev[peerId]?.id === updated.id
                ? { ...prev, [peerId]: updated }
                : prev
            );

            if (updated.receiver_id === currentUser.id && updated.read_at) {
              syncFriendData(currentUser.id, currentUser);
            }
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentUser, syncFriendData, triggerInAppBanner]);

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
        .select("id, username, avatar_url")
        .neq("id", currentUser.id)
        .ilike("username", `%${trimmed}%`)
        .limit(20);

      setSearchResults((data as Profile[]) || []);
      setSearching(false);
    }, 180);

    return () => clearTimeout(timer);
  }, [searchQuery, currentUser]);

  const incomingRequests = useMemo(
    () =>
      friendships.filter(
        (f) => f.status === "pending" && f.addressee_id === currentUser?.id
      ),
    [friendships, currentUser?.id]
  );

  const onlineFriends = useMemo(
    () => friends.filter((f) => Boolean(onlineUserIds[f.id])),
    [friends, onlineUserIds]
  );

  const totalUnreadMessages = useMemo(
    () =>
      Object.values(unreadByFriend).reduce(
        (acc, count) => acc + (count > 0 ? count : 0),
        0
      ),
    [unreadByFriend]
  );

  const totalBadgeCount = totalUnreadMessages + incomingRequests.length;

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.title =
        totalBadgeCount > 0
          ? `(${totalBadgeCount}) Mini Message`
          : "Mini Message";
    }

    if (typeof navigator !== "undefined") {
      const navWithBadge = navigator as Navigator & {
        setAppBadge?: (count?: number) => Promise<void>;
        clearAppBadge?: () => Promise<void>;
      };
      if (totalBadgeCount > 0) {
        navWithBadge.setAppBadge?.(totalBadgeCount).catch(() => {});
      } else {
        navWithBadge.clearAppBadge?.().catch(() => {});
      }
    }
  }, [totalBadgeCount]);

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    Object.values(lastMessageByFriend).forEach((m) => {
      const key = getMonthKey(m?.created_at);
      if (key) set.add(key);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [lastMessageByFriend]);

  const sortedFriends = useMemo(() => {
    return [...friends]
      .sort((a, b) => {
        const timeA = lastMessageByFriend[a.id]?.created_at
          ? new Date(lastMessageByFriend[a.id].created_at).getTime()
          : 0;
        const timeB = lastMessageByFriend[b.id]?.created_at
          ? new Date(lastMessageByFriend[b.id].created_at).getTime()
          : 0;
        return timeB - timeA;
      })
      .filter((friend) => {
        if (categoryFilter === "online" && !onlineUserIds[friend.id]) {
          return false;
        }
        if (
          categoryFilter === "unread" &&
          (unreadByFriend[friend.id] || 0) <= 0
        ) {
          return false;
        }
        if (selectedMonth !== "all") {
          const mKey = getMonthKey(lastMessageByFriend[friend.id]?.created_at);
          if (mKey !== selectedMonth) return false;
        }
        return true;
      });
  }, [
    friends,
    lastMessageByFriend,
    categoryFilter,
    selectedMonth,
    onlineUserIds,
    unreadByFriend,
  ]);

  const handleAvatarPointerDown = () => {
    longPressTriggeredRef.current = false;
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);

    longPressTimerRef.current = setTimeout(() => {
      longPressTriggeredRef.current = true;
      boostProMotionFrame(360);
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

    boostProMotionFrame(450);
    setSwitchingAccountId(target.id);
    setSelectedUserId(null);
    hasPushedChatHistoryRef.current = false;
    setSearchQuery("");

    try {
      const { data, error } = await supabase.auth.setSession({
        access_token: target.access_token,
        refresh_token: target.refresh_token,
      });

      if (error || !data.session?.user) {
        throw error || new Error("Expired");
      }

      await loadUserAndFriends(data.session.user, data.session, true);
      setShowAccountSwitcher(false);
      setIsAddingAccount(false);
      showSystemToast(
        "已切換帳戶",
        `目前使用「${target.username}」身分登入`,
        target.avatar_url
      );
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
    boostProMotionFrame(360);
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
      showSystemToast("格式不支援", "請選擇圖片檔案");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      showSystemToast("檔案過大", "頭像圖片大小請勿超過 10MB");
      return;
    }

    setUploadingAvatar(true);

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
        .update({ avatar_url: newAvatarUrl } as never)
        .eq("id", currentUser.id);

      if (updateErr) throw new Error(updateErr.message);

      setCurrentUser((prev) =>
        prev ? { ...prev, avatar_url: newAvatarUrl } : prev
      );
      setSavedAccounts(
        updateSavedAccountProfile(currentUser.id, { avatar_url: newAvatarUrl })
      );
      showSystemToast("頭像已發布更新", "你的新大頭貼已同步至雲端", newAvatarUrl);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "頭像上傳失敗";
      showSystemToast("頭像上傳失敗", msg);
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
    } as never);
    if (settings.sendSoundEnabled) playSendChime();
    showSystemToast("已送出好友邀請", "對方確認後即可開始即時聊天");
    await syncFriendData(currentUser.id, currentUser);
  };

  const handleAcceptRequest = async (friendshipId: string) => {
    if (!currentUser) return;
    await supabase
      .from("friendships")
      .update({ status: "accepted" } as never)
      .eq("id", friendshipId);
    if (settings.sendSoundEnabled) playSendChime();
    showSystemToast("已成為好友", "現在可以開始傳送訊息了");
    await syncFriendData(currentUser.id, currentUser);
  };

  const handleRemoveFriendship = async (friendshipId: string) => {
    if (!currentUser) return;
    await supabase.from("friendships").delete().eq("id", friendshipId);
    await syncFriendData(currentUser.id, currentUser);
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
          await loadUserAndFriends(data.user, data.session, true);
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
          await loadUserAndFriends(data.user, data.session, true);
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
    hasPushedChatHistoryRef.current = false;

    if (remaining.length > 0) {
      const nextAcc = remaining[0];
      const { data, error } = await supabase.auth.setSession({
        access_token: nextAcc.access_token,
        refresh_token: nextAcc.refresh_token,
      });
      if (!error && data.session?.user) {
        await loadUserAndFriends(data.session.user, data.session, true);
        return;
      }
    }

    await supabase.auth.signOut();
  };

  if (loading) {
    return (
      <div className="box-border flex h-[100dvh] w-full max-w-[100vw] flex-col bg-[#07060a] pt-[env(safe-area-inset-top)]">
        <div className="jp-glass-nav flex items-center justify-between px-4 py-3.5">
          <div className="flex items-center gap-3">
            <div className="jp-shimmer h-9 w-9 rounded-full" />
            <div className="jp-shimmer h-10 w-10 rounded-full" />
            <div className="space-y-1.5">
              <div className="jp-shimmer h-4 w-24 rounded-full" />
              <div className="jp-shimmer h-2.5 w-32 rounded-full" />
            </div>
          </div>
          <div className="jp-shimmer h-8 w-20 rounded-full" />
        </div>
        <div className="mx-auto w-full max-w-md pt-3">
          <FriendListSkeleton />
        </div>
      </div>
    );
  }

  if (!currentUser || isAddingAccount) {
    return (
      <div className="relative box-border flex h-[100dvh] w-full max-w-[100vw] flex-col items-center justify-center overflow-hidden bg-[#07060a] px-4">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_18%,rgba(219,39,119,0.22),transparent_52%),radial-gradient(circle_at_80%_75%,rgba(124,58,237,0.18),transparent_50%)]" />
        <div className="jp-glass-modal relative w-full max-w-sm rounded-3xl p-7">
          {currentUser && isAddingAccount && (
            <button
              type="button"
              onClick={() => {
                setIsAddingAccount(false);
                setAuthError("");
              }}
              className="jp-spring jp-glass-pill mb-4 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="jp-title-nowrap">
                {currentUser.username || "返回"}
              </span>
            </button>
          )}

          <div className="mb-6 flex flex-col items-center text-center">
            <div className="relative mb-3.5 flex h-20 w-20 items-center justify-center overflow-hidden rounded-[22px] bg-[radial-gradient(circle_at_45%_35%,rgba(244,63,94,0.38),rgba(139,92,246,0.24)_55%,#07060a_85%)] ring-1 ring-white/20 shadow-[0_12px_36px_rgba(219,39,119,0.5)]">
              <svg
                viewBox="0 0 120 120"
                className="h-16 w-16 drop-shadow-[0_4px_12px_rgba(236,72,153,0.55)]"
                fill="none"
                aria-label="Mini Message"
              >
                <defs>
                  <linearGradient
                    id="miniMsgLoginGrad"
                    x1="20"
                    y1="26"
                    x2="100"
                    y2="88"
                    gradientUnits="userSpaceOnUse"
                  >
                    <stop offset="0%" stopColor="#f43f5e" />
                    <stop offset="48%" stopColor="#db2777" />
                    <stop offset="100%" stopColor="#8b5cf6" />
                  </linearGradient>
                </defs>

                {/* 外層毛玻璃光暈框 */}
                <path
                  d="M34 22 H86 A18 18 0 0 1 104 40 V66 A18 18 0 0 1 86 84 H46 L31 98 C29.5 99.3 27 98.2 27 96.2 V83.2 A18 18 0 0 1 16 66 V40 A18 18 0 0 1 34 22 Z"
                  fill="rgba(255, 255, 255, 0.08)"
                  stroke="rgba(255, 255, 255, 0.36)"
                  strokeWidth="2.6"
                />

                {/* 主體粉紫漸層對話框 */}
                <path
                  d="M36 28 H84 A14 14 0 0 1 98 42 V64 A14 14 0 0 1 84 78 H47 L35.5 89 C34.2 90.2 32 89.2 32 87.4 V77.3 A14 14 0 0 1 22 64 V42 A14 14 0 0 1 36 28 Z"
                  fill="url(#miniMsgLoginGrad)"
                  stroke="rgba(255, 255, 255, 0.65)"
                  strokeWidth="2.2"
                />

                {/* 中央白色發光小對話框 */}
                <path
                  d="M49 41 H71 A6 6 0 0 1 77 47 V57 A6 6 0 0 1 71 63 H55 L49.8 68 C49 68.7 47.8 68.1 47.8 67.1 V62.8 A6 6 0 0 1 43 57 V47 A6 6 0 0 1 49 41 Z"
                  stroke="#ffffff"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {/* 內部微笑折線 */}
                <path
                  d="M53 50.5 L60 55.5 L67 50.5"
                  stroke="#ffffff"
                  strokeWidth="3.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <h1 className="jp-title-nowrap text-2xl font-extrabold tracking-tight text-white">
              Mini Message
            </h1>
            <p className="mt-1 text-xs text-[#b4adc2]">
              {isSignUp ? "建立個人檔案，搜尋好友開始聊天" : "登入你的日系深邃通訊空間"}
            </p>
          </div>

          <form onSubmit={handleAuth} className="space-y-4">
            {isSignUp && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#b4adc2]">
                  顯示名稱
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="例如：小明"
                  className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-base text-white placeholder-[#787189] outline-none transition focus:border-[#f472b6] sm:text-sm"
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#b4adc2]">
                Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-base text-white placeholder-[#787189] outline-none transition focus:border-[#f472b6] sm:text-sm"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#b4adc2]">
                密碼（至少 6 個字元）
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-base text-white placeholder-[#787189] outline-none transition focus:border-[#f472b6] sm:text-sm"
              />
            </div>

            {authError && (
              <p className="rounded-xl border border-rose-500/30 bg-rose-950/60 p-2.5 text-xs text-rose-200">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="jp-spring jp-glass-pill-active w-full rounded-xl py-2.5 text-sm font-bold text-white disabled:opacity-50"
            >
              {submitting ? "..." : isSignUp ? "註冊並登入" : "登入"}
            </button>
          </form>

          {installPrompt && !isAddingAccount && (
            <button
              type="button"
              onClick={handleInstallClick}
              className="jp-spring jp-glass-pill mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-medium text-[#f9a8d4]"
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
              className="jp-spring inline-flex items-center gap-1.5 text-xs font-semibold text-[#f472b6] hover:text-white"
            >
              <UserPlus className="h-3.5 w-3.5" />
              {isSignUp ? "已有帳號？點此登入" : "還沒有帳號？免費註冊"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const selectedUser = friends.find((f) => f.id === selectedUserId) || null;
  const safeCurrentUsername = currentUser.username || "使用者";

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
          username: safeCurrentUsername,
          avatar_url: currentUser.avatar_url || null,
          access_token: "",
          refresh_token: "",
          updated_at: Date.now(),
        },
        ...savedAccounts,
      ];

  const showEnableSystemNotifBar =
    settings.notificationsEnabled &&
    mobileNotifStatus.supported &&
    mobileNotifStatus.permission === "default";

  const showIOSAddToHomeHint =
    settings.notificationsEnabled &&
    mobileNotifStatus.isIOS &&
    !mobileNotifStatus.isStandalone;

  const filterSequenceKey = `${categoryFilter}-${selectedMonth}`;

  return (
    <main className="relative box-border flex h-[100dvh] w-full max-w-[100vw] overflow-hidden bg-[#07060a] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <NativePushRegistrar userId={currentUser.id} />

      {inAppBanner && (
        <div className="jp-toast-capsule fixed left-1/2 top-4 z-50 w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2">
          <div
            onClick={() => {
              const targetBanner = inAppBanner;
              setInAppBanner(null);
              if (targetBanner.type === "message" && targetBanner.senderId) {
                handleOpenChatWithFriend(targetBanner.senderId);
              } else if (targetBanner.type === "friend_request") {
                handleCloseChatToHome();
              }
            }}
            className="jp-spring jp-glass-modal flex cursor-pointer items-center gap-3 rounded-full px-3.5 py-2.5"
          >
            {inAppBanner.type === "system" ? (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-[#db2777] to-[#9333ea] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]">
                <Sparkles className="h-4 w-4" />
              </div>
            ) : (
              <Avatar
                username={inAppBanner.senderName || "新通知"}
                avatarUrl={inAppBanner.senderAvatar}
                size="sm"
                ring
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="jp-title-nowrap truncate text-xs font-bold text-white">
                  {inAppBanner.senderName}
                </p>
                <span className="jp-title-nowrap shrink-0 rounded-full bg-pink-500/20 px-2 py-0.5 text-[10px] font-semibold text-[#f9a8d4]">
                  {inAppBanner.type === "message"
                    ? "新訊息"
                    : inAppBanner.type === "friend_request"
                    ? "好友邀請"
                    : "已完成"}
                </span>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-[#d8d2e5]">
                {inAppBanner.preview}
              </p>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setInAppBanner(null);
              }}
              className="jp-spring shrink-0 rounded-full p-1 text-[#b4adc2] hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      <div className="flex h-full w-full min-w-0 overflow-hidden bg-[#07060a]">
        <aside
          className={`relative flex min-w-0 w-full flex-col border-r border-white/[0.08] bg-[#07060a] md:w-80 lg:w-96 ${
            selectedUser ? "hidden md:flex" : "flex"
          }`}
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 h-44 bg-[radial-gradient(ellipse_at_top,rgba(219,39,119,0.16),transparent_72%)]" />

          <div className="jp-glass-nav relative z-10 px-3.5 py-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    boostProMotionFrame(360);
                    setShowSettingsModal(true);
                  }}
                  className="jp-spring jp-glass-pill relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white"
                  title={t.settingsTitle}
                >
                  <Settings className="h-4 w-4" />
                  {showEnableSystemNotifBar && (
                    <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-[#f472b6] ring-2 ring-[#07060a]" />
                  )}
                </button>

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
                    boostProMotionFrame(360);
                    setShowAccountSwitcher(true);
                  }}
                  onClick={handleAvatarClick}
                  disabled={uploadingAvatar}
                  className="jp-spring group relative shrink-0 select-none rounded-full focus:outline-none"
                >
                  <Avatar
                    username={safeCurrentUsername}
                    avatarUrl={currentUser.avatar_url}
                    size="md"
                    ring
                  />
                  <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-[#07060a] bg-gradient-to-tr from-[#db2777] to-[#9333ea] text-white shadow">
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
                    onClick={() => {
                      boostProMotionFrame(360);
                      setShowAccountSwitcher(true);
                    }}
                    className="jp-spring flex max-w-full items-center gap-1 text-left text-base font-extrabold tracking-tight text-white hover:text-[#f9a8d4]"
                  >
                    <span className="jp-title-nowrap truncate">
                      {safeCurrentUsername}
                    </span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-[#b4adc2]" />
                  </button>
                  <p className="truncate text-[11px] text-[#8f87a1]">
                    {t.longPressHint}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    boostProMotionFrame(360);
                    setShowSettingsModal(true);
                  }}
                  className="jp-spring relative flex h-8 w-8 items-center justify-center rounded-full text-white hover:bg-white/[0.08]"
                  title="手機系統通知設定"
                >
                  <Bell
                    className={`h-4 w-4 ${
                      mobileNotifStatus.permission === "granted" &&
                      settings.notificationsEnabled
                        ? "text-[#f472b6]"
                        : "text-[#9d95ae]"
                    }`}
                  />
                  {totalUnreadMessages > 0 && (
                    <span className="absolute right-0.5 top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-gradient-to-r from-[#db2777] to-[#9333ea] px-1 text-[9px] font-bold text-white shadow">
                      {totalUnreadMessages > 99 ? "99+" : totalUnreadMessages}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="jp-spring flex h-8 w-8 items-center justify-center rounded-full text-white/90 hover:bg-white/[0.08]"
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
                    className="jp-spring flex h-8 w-8 items-center justify-center rounded-full text-[#f472b6] hover:bg-white/[0.08]"
                  >
                    <Download className="h-4 w-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleLogout}
                  className="jp-spring flex h-8 w-8 items-center justify-center rounded-full text-[#9d95ae] hover:bg-white/[0.08] hover:text-rose-400"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {showEnableSystemNotifBar && (
            <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] bg-[#14101c]/90 px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <Smartphone className="h-4 w-4 shrink-0 text-[#f472b6]" />
                <p className="truncate text-xs font-medium text-[#ece7f5]">
                  開啟手機系統通知，關閉軟體也能收訊息
                </p>
              </div>
              <button
                type="button"
                onClick={handleEnableMobileNotifications}
                className="jp-spring jp-glass-pill-active jp-title-nowrap shrink-0 rounded-full px-3 py-1 text-xs font-semibold text-white"
              >
                立即允許
              </button>
            </div>
          )}

          {showIOSAddToHomeHint && (
            <div className="flex items-center gap-2 border-b border-white/[0.08] bg-[#14101c]/90 px-3.5 py-2 text-[11px] text-pink-200">
              <Smartphone className="h-3.5 w-3.5 shrink-0 text-[#f472b6]" />
              <span>
                iPhone 請點 Safari 底部「分享」→「加入主畫面」，即可開啟手機系統通知
              </span>
            </div>
          )}

          <div className="px-3 pt-2.5">
            <div className="jp-glass-pill relative flex items-center rounded-full">
              <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#9d95ae]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.searchPlaceholder}
                className="w-full bg-transparent py-2 pl-10 pr-8 text-base text-white placeholder-[#877f99] outline-none sm:text-sm"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="jp-spring absolute right-3 rounded-full p-0.5 text-[#9d95ae] hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {!searchQuery.trim() && (
            <div className="flex items-center gap-2 overflow-x-auto px-3 py-2.5">
              {(
                [
                  { id: "all", label: "全部", count: friends.length },
                  { id: "online", label: "線上", count: onlineFriends.length },
                  {
                    id: "unread",
                    label: "未讀",
                    count: Object.keys(unreadByFriend).length,
                  },
                ] as { id: CategoryFilter; label: string; count: number }[]
              ).map((tab) => {
                const active = categoryFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      boostProMotionFrame(300);
                      setCategoryFilter(tab.id);
                    }}
                    className={`jp-spring jp-title-nowrap inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${
                      active
                        ? "jp-glass-pill-active text-white"
                        : "jp-glass-pill text-[#cfc8de] hover:text-white"
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.count > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                          active
                            ? "bg-white/25 text-white"
                            : "bg-white/[0.08] text-[#b4adc2]"
                        }`}
                      >
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}

              {availableMonths.length > 0 && (
                <div className="mx-0.5 h-4 w-[1px] shrink-0 bg-white/15" />
              )}

              {availableMonths.map((monthKey) => {
                const active = selectedMonth === monthKey;
                return (
                  <button
                    key={monthKey}
                    type="button"
                    onClick={() => {
                      boostProMotionFrame(300);
                      setSelectedMonth((prev) =>
                        prev === monthKey ? "all" : monthKey
                      );
                    }}
                    className={`jp-spring jp-title-nowrap inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold ${
                      active
                        ? "jp-glass-pill-active text-white"
                        : "jp-glass-pill text-[#cfc8de] hover:text-white"
                    }`}
                  >
                    <Calendar className="h-3 w-3 opacity-80" />
                    <span>{formatMonthLabel(monthKey)}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div
            onScroll={() => boostProMotionFrame(320)}
            className="jp-scroll-gpu flex-1"
          >
            {searchQuery.trim() ? (
              <div className="p-3">
                <p className="jp-title-nowrap mb-2.5 px-1 text-[11px] font-semibold uppercase tracking-wider text-[#9d95ae]">
                  {t.searchResults}
                </p>
                {searching ? (
                  <FriendListSkeleton />
                ) : searchResults.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#8f87a1]">
                    「{searchQuery.trim()}」— 0
                  </p>
                ) : (
                  <div className="space-y-2">
                    {searchResults.map((person, idx) => {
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
                          style={
                            { "--stagger-index": idx } as React.CSSProperties
                          }
                          className="jp-waterfall-item jp-glass-card flex items-center justify-between rounded-2xl px-3.5 py-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <Avatar
                              username={person.username || "用戶"}
                              avatarUrl={person.avatar_url}
                              size="sm"
                            />
                            <p className="jp-title-nowrap truncate text-sm font-semibold text-white">
                              {person.username || "用戶"}
                            </p>
                          </div>

                          {isFriend ? (
                            <button
                              type="button"
                              onClick={() => {
                                handleOpenChatWithFriend(person.id);
                                setSearchQuery("");
                              }}
                              className="jp-spring jp-glass-pill jp-title-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold text-white"
                            >
                              {t.messageBtn}
                            </button>
                          ) : isIncoming && relation ? (
                            <button
                              type="button"
                              onClick={() => handleAcceptRequest(relation.id)}
                              className="jp-spring jp-glass-pill-active jp-title-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold text-white"
                            >
                              {t.acceptBtn}
                            </button>
                          ) : isOutgoing && relation ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleRemoveFriendship(relation.id)
                              }
                              className="jp-spring jp-glass-pill jp-title-nowrap rounded-full px-3 py-1.5 text-xs text-[#b4adc2] hover:text-rose-300"
                            >
                              {t.sentBtn}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSendFriendRequest(person.id)}
                              className="jp-spring jp-glass-pill-active jp-title-nowrap inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white"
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
                {onlineFriends.length > 0 && categoryFilter === "all" && (
                  <div className="px-3 pb-2 pt-0.5">
                    <div className="flex items-center gap-3 overflow-x-auto pb-1">
                      {onlineFriends.map((friend, idx) => (
                        <button
                          key={friend.id}
                          type="button"
                          style={
                            { "--stagger-index": idx } as React.CSSProperties
                          }
                          onClick={() => handleOpenChatWithFriend(friend.id)}
                          className="jp-spring jp-waterfall-item group flex w-16 shrink-0 flex-col items-center gap-1.5 text-center"
                        >
                          <div className="relative rounded-full p-0.5 ring-1 ring-pink-400/30">
                            <Avatar
                              username={friend.username || "好友"}
                              avatarUrl={friend.avatar_url}
                              size="lg"
                            />
                            <span className="absolute bottom-0.5 right-0.5 h-3.5 w-3.5 rounded-full border-2 border-[#07060a] bg-[#22c55e] shadow-[0_0_10px_rgba(34,197,94,0.75)]" />
                          </div>
                          <span className="jp-title-nowrap w-full truncate text-xs font-medium text-[#e4dff0]">
                            {friend.username || "好友"}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {incomingRequests.length > 0 && (
                  <div className="px-3 py-2">
                    <div className="jp-glass-card rounded-2xl p-3">
                      <div className="mb-2 flex items-center justify-between px-0.5">
                        <span className="jp-title-nowrap text-xs font-bold text-[#f9a8d4]">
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
                              className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-white/[0.03] px-2.5 py-2"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <Avatar
                                  username={sender.username || "用戶"}
                                  avatarUrl={sender.avatar_url}
                                  size="sm"
                                />
                                <p className="jp-title-nowrap truncate text-xs font-semibold text-white">
                                  {sender.username || "用戶"}
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleAcceptRequest(req.id)}
                                  className="jp-spring jp-glass-pill-active jp-title-nowrap inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold text-white"
                                >
                                  <Check className="h-3 w-3" />
                                  {t.acceptBtn}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleRemoveFriendship(req.id)
                                  }
                                  className="jp-spring rounded-full bg-white/[0.08] p-1.5 text-[#b4adc2] hover:text-rose-300"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                <div className="px-3 py-1.5">
                  <div className="mb-2 flex items-center justify-between px-1 py-0.5">
                    <div className="flex items-center gap-2">
                      <span className="jp-title-nowrap text-sm font-extrabold tracking-tight text-white">
                        {t.messagesHeader}
                      </span>
                      {totalUnreadMessages > 0 && (
                        <span className="jp-glass-pill-active rounded-full px-2 py-0.5 text-[10px] font-bold text-white">
                          {totalUnreadMessages}
                        </span>
                      )}
                    </div>

                    {totalUnreadMessages > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllAsRead}
                        className="jp-spring jp-title-nowrap text-xs font-semibold text-[#f472b6] hover:text-white"
                      >
                        全部已讀
                      </button>
                    )}
                  </div>

                  {sortedFriends.length === 0 ? (
                    <div className="jp-glass-card mt-2 rounded-3xl px-4 py-12 text-center">
                      <div className="jp-glass-pill mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl text-[#f472b6]">
                        <Users className="h-6 w-6" />
                      </div>
                      <p className="jp-title-nowrap text-sm font-bold text-white">
                        {categoryFilter !== "all" || selectedMonth !== "all"
                          ? "目前篩選條件下沒有對話"
                          : t.noFriendsTitle}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-[#9d95ae]">
                        {categoryFilter !== "all" || selectedMonth !== "all"
                          ? "點選上方「全部」即可檢視所有好友訊息"
                          : t.noFriendsDesc}
                      </p>
                    </div>
                  ) : (
                    <div key={filterSequenceKey} className="space-y-2 pb-4">
                      {sortedFriends.map((friend, idx) => {
                        const unreadCount = unreadByFriend[friend.id] || 0;
                        const lastMsg = lastMessageByFriend[friend.id];
                        const hasUnread = unreadCount > 0;
                        const isOnline = Boolean(onlineUserIds[friend.id]);
                        const isSelected = selectedUser?.id === friend.id;

                        const lastPreviewText = lastMsg
                          ? `${
                              lastMsg.sender_id === currentUser.id ? "你：" : ""
                            }${formatNotificationPreview(lastMsg)}`
                          : t.chatSubHint;

                        return (
                          <button
                            key={friend.id}
                            type="button"
                            style={
                              { "--stagger-index": idx } as React.CSSProperties
                            }
                            onClick={() => handleOpenChatWithFriend(friend.id)}
                            className={`jp-waterfall-item jp-spring jp-glass-card flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-left ${
                              isSelected ? "ring-1 ring-[#f472b6]/60" : ""
                            }`}
                          >
                            <div className="relative shrink-0">
                              <Avatar
                                username={friend.username || "好友"}
                                avatarUrl={friend.avatar_url}
                                size="md"
                              />
                              {isOnline && (
                                <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#0e0c14] bg-[#22c55e] shadow-[0_0_8px_rgba(34,197,94,0.75)]" />
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <p
                                    className={`jp-title-nowrap truncate text-sm ${
                                      hasUnread
                                        ? "font-extrabold text-white"
                                        : "font-semibold text-white"
                                    }`}
                                  >
                                    {friend.username || "好友"}
                                  </p>
                                  <UserCheck className="h-3.5 w-3.5 shrink-0 text-[#f472b6]" />
                                </div>
                                {lastMsg?.created_at && (
                                  <span
                                    className={`jp-title-nowrap shrink-0 text-[11px] ${
                                      hasUnread
                                        ? "font-bold text-[#f9a8d4]"
                                        : "text-[#8f87a1]"
                                    }`}
                                  >
                                    {formatShortTime(lastMsg.created_at)}
                                  </span>
                                )}
                              </div>

                              <div className="mt-0.5 flex items-center justify-between gap-2">
                                <p
                                  className={`truncate text-xs ${
                                    hasUnread
                                      ? "font-semibold text-white"
                                      : "text-[#a49cb5]"
                                  }`}
                                >
                                  {lastPreviewText}
                                </p>

                                {hasUnread && (
                                  <span className="flex h-2.5 w-2.5 shrink-0 rounded-full bg-gradient-to-r from-[#ec4899] to-[#8b5cf6] shadow-[0_0_10px_rgba(236,72,153,0.9)]" />
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </aside>

        <section
          className={`h-full min-w-0 flex-1 overflow-hidden bg-[#07060a] ${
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
              isReceiverOnline={Boolean(onlineUserIds[selectedUser.id])}
              onBack={handleCloseChatToHome}
              onMessagesRead={handleChatMessagesRead}
              onMessageSent={handleChatMessageSent}
            />
          ) : (
            <div className="jp-glass-card rounded-3xl px-8 py-10 text-center">
              <div className="jp-glass-pill mx-auto mb-3.5 flex h-16 w-16 items-center justify-center rounded-full text-white">
                <MessageCircle className="h-8 w-8 text-[#f472b6]" />
              </div>
              <p className="jp-title-nowrap text-base font-bold text-white">
                {t.yourMessagesTitle}
              </p>
              <p className="mt-1 text-xs text-[#9d95ae]">{t.yourMessagesDesc}</p>
              {totalUnreadMessages > 0 && (
                <p className="jp-glass-pill mt-4 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-semibold text-[#f9a8d4]">
                  <BellRing className="h-3.5 w-3.5" />
                  目前有 {totalUnreadMessages} 則未讀新訊息
                </p>
              )}
            </div>
          )}
        </section>
      </div>

      {showSettingsModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 sm:items-center sm:p-4"
          onClick={() => setShowSettingsModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="jp-glass-modal w-full max-w-md rounded-t-3xl p-5 sm:rounded-3xl"
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20 sm:hidden" />

            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="jp-glass-pill flex h-9 w-9 items-center justify-center rounded-xl text-[#f472b6]">
                  <Settings className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="jp-title-nowrap text-base font-bold text-white">
                    {t.settingsTitle}
                  </h3>
                  <p className="text-xs text-[#b4adc2]">{t.settingsSubtitle}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="jp-spring rounded-full p-1.5 text-[#b4adc2] hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="jp-scroll-gpu max-h-[72dvh] space-y-3.5 pr-0.5">
              <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3.5">
                <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-white">
                  <Globe className="h-4 w-4 text-[#f472b6]" />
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
                        className={`jp-spring flex items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold ${
                          active
                            ? "jp-glass-pill-active text-white"
                            : "bg-white/[0.05] text-[#b4adc2] hover:text-white"
                        }`}
                      >
                        <span>{opt.label}</span>
                        {active && <Check className="h-3.5 w-3.5" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="divide-y divide-white/[0.07] rounded-2xl border border-white/[0.08] bg-white/[0.03]">
                <div className="flex items-center justify-between p-3.5">
                  <div className="flex items-center gap-3">
                    <Smartphone className="h-4 w-4 shrink-0 text-[#f472b6]" />
                    <div>
                      <p className="text-xs font-semibold text-white">
                        手機系統通知（支援背景推播）
                      </p>
                      <p className="text-[11px] text-[#8f87a1]">
                        {mobileNotifStatus.permission === "granted"
                          ? "已授權，即使關閉軟體仍可推播至手機通知列"
                          : mobileNotifStatus.permission === "denied"
                          ? "已被封鎖，請至手機／瀏覽器網站設定開啟通知"
                          : mobileNotifStatus.isIOS &&
                            !mobileNotifStatus.isStandalone
                          ? "iPhone 請先「加入主畫面」再開啟系統通知"
                          : "透過手機通知中心顯示新訊息與好友邀請"}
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
                    className={`jp-spring relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                      settings.notificationsEnabled
                        ? "bg-gradient-to-r from-[#db2777] to-[#9333ea]"
                        : "bg-white/15"
                    }`}
                  >
                    <span
                      style={{
                        transform: settings.notificationsEnabled
                          ? "translate3d(20px, 0, 0)"
                          : "translate3d(2px, 0, 0)",
                      }}
                      className="jp-spring absolute left-0 top-0.5 h-5 w-5 rounded-full bg-white shadow"
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between p-3.5">
                  <div className="flex items-center gap-3">
                    <Volume2 className="h-4 w-4 shrink-0 text-[#f472b6]" />
                    <div>
                      <p className="text-xs font-semibold text-white">
                        {t.soundLabel}
                      </p>
                      <p className="text-[11px] text-[#8f87a1]">{t.soundDesc}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateSettings({ soundEnabled: !settings.soundEnabled })
                    }
                    className={`jp-spring relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                      settings.soundEnabled
                        ? "bg-gradient-to-r from-[#db2777] to-[#9333ea]"
                        : "bg-white/15"
                    }`}
                  >
                    <span
                      style={{
                        transform: settings.soundEnabled
                          ? "translate3d(20px, 0, 0)"
                          : "translate3d(2px, 0, 0)",
                      }}
                      className="jp-spring absolute left-0 top-0.5 h-5 w-5 rounded-full bg-white shadow"
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between p-3.5">
                  <div className="flex items-center gap-3">
                    <Send className="h-4 w-4 shrink-0 text-[#f472b6]" />
                    <div>
                      <p className="text-xs font-semibold text-white">
                        發送訊息提示音
                      </p>
                      <p className="text-[11px] text-[#8f87a1]">
                        成功送出訊息或媒體時播放輕快提示音
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateSettings({
                        sendSoundEnabled: !settings.sendSoundEnabled,
                      })
                    }
                    className={`jp-spring relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                      settings.sendSoundEnabled
                        ? "bg-gradient-to-r from-[#db2777] to-[#9333ea]"
                        : "bg-white/15"
                    }`}
                  >
                    <span
                      style={{
                        transform: settings.sendSoundEnabled
                          ? "translate3d(20px, 0, 0)"
                          : "translate3d(2px, 0, 0)",
                      }}
                      className="jp-spring absolute left-0 top-0.5 h-5 w-5 rounded-full bg-white shadow"
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between p-3.5">
                  <div className="flex items-center gap-3">
                    <CheckCheck className="h-4 w-4 shrink-0 text-[#f472b6]" />
                    <div>
                      <p className="text-xs font-semibold text-white">
                        {t.readReceiptsLabel}
                      </p>
                      <p className="text-[11px] text-[#8f87a1]">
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
                    className={`jp-spring relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                      settings.readReceiptsEnabled
                        ? "bg-gradient-to-r from-[#db2777] to-[#9333ea]"
                        : "bg-white/15"
                    }`}
                  >
                    <span
                      style={{
                        transform: settings.readReceiptsEnabled
                          ? "translate3d(20px, 0, 0)"
                          : "translate3d(2px, 0, 0)",
                      }}
                      className="jp-spring absolute left-0 top-0.5 h-5 w-5 rounded-full bg-white shadow"
                    />
                  </button>
                </div>

                <div className="p-3">
                  <button
                    type="button"
                    onClick={handleSendTestNotification}
                    className="jp-spring jp-glass-pill flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold text-[#f9a8d4]"
                  >
                    <BellRing className="h-3.5 w-3.5" />
                    <span>發送測試手機系統通知</span>
                  </button>
                </div>
              </div>

              <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3.5">
                <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-white">
                  <Type className="h-4 w-4 text-[#f472b6]" />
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
                        className={`jp-spring rounded-xl py-2 text-xs font-semibold ${
                          active
                            ? "jp-glass-pill-active text-white"
                            : "bg-white/[0.05] text-[#b4adc2] hover:text-white"
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  boostProMotionFrame(360);
                  setShowSettingsModal(false);
                  setShowAccountSwitcher(true);
                }}
                className="jp-spring jp-glass-pill flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-xs font-semibold text-white"
              >
                <Users className="h-4 w-4" />
                <span>{t.switchAccountBtn}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {showAccountSwitcher && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 sm:items-center sm:p-4"
          onClick={() => setShowAccountSwitcher(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="jp-glass-modal w-full max-w-md rounded-t-3xl p-5 sm:rounded-3xl"
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20 sm:hidden" />

            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="jp-title-nowrap text-base font-bold text-white">
                  切換帳戶
                </h3>
                <p className="text-xs text-[#b4adc2]">
                  點選已登入的帳戶即可立即切換身分
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAccountSwitcher(false)}
                className="jp-spring rounded-full p-1.5 text-[#b4adc2] hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="jp-scroll-gpu max-h-72 space-y-2">
              {displayAccounts.map((acc) => {
                const isActive = acc.id === currentUser.id;
                const isSwitching = switchingAccountId === acc.id;

                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => handleSwitchAccount(acc)}
                    disabled={Boolean(switchingAccountId)}
                    className={`jp-spring flex w-full items-center justify-between rounded-2xl px-3.5 py-3 text-left ${
                      isActive
                        ? "border border-pink-400/35 bg-white/[0.09]"
                        : "border border-white/[0.07] bg-white/[0.03] hover:bg-white/[0.06]"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar
                        username={acc.username || "帳戶"}
                        avatarUrl={acc.avatar_url}
                        size="md"
                        ring={isActive}
                      />
                      <div className="min-w-0">
                        <p className="jp-title-nowrap truncate text-sm font-bold text-white">
                          {acc.username || "帳戶"}
                        </p>
                        {acc.email && (
                          <p className="truncate text-xs text-[#8f87a1]">
                            {acc.email}
                          </p>
                        )}
                      </div>
                    </div>

                    {isSwitching ? (
                      <Loader2 className="h-5 w-5 shrink-0 animate-spin text-[#f472b6]" />
                    ) : isActive ? (
                      <span className="jp-glass-pill-active flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white">
                        <Check className="h-3.5 w-3.5" />
                      </span>
                    ) : (
                      <span className="h-5 w-5 shrink-0 rounded-full border border-white/25" />
                    )}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={handleStartAddAccount}
                className="jp-spring flex w-full items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] px-3.5 py-3 text-left hover:bg-white/[0.06]"
              >
                <div className="jp-glass-pill flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white">
                  <Plus className="h-5 w-5" />
                </div>
                <div>
                  <p className="jp-title-nowrap text-sm font-bold text-white">
                    新增帳戶
                  </p>
                  <p className="text-xs text-[#8f87a1]">
                    登入現有帳戶或註冊新的個人檔案
                  </p>
                </div>
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 border-t border-white/[0.08] pt-3">
              <button
                type="button"
                onClick={() => {
                  setShowAccountSwitcher(false);
                  avatarInputRef.current?.click();
                }}
                className="jp-spring jp-glass-pill flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold text-white"
              >
                <Camera className="h-3.5 w-3.5 text-[#f472b6]" />
                更換目前頭像
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="jp-spring jp-glass-pill flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold text-[#fb7185]"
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
