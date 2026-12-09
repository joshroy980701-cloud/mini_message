"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import {
  ArrowLeft,
  Bell,
  BellRing,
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
import { UI_TEXT } from "@/lib/i18n";
import { Friendship, Message, Profile } from "@/types/chat";
import ChatWindow from "@/components/ChatWindow";
import Avatar from "@/components/Avatar";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface InAppNotificationBanner {
  id: string;
  type: "message" | "friend_request";
  senderId: string;
  senderName: string;
  senderAvatar?: string | null;
  preview: string;
  createdAt: string;
}

const LANGUAGE_OPTIONS: { code: AppLanguage; label: string }[] = [
  { code: "zh-TW", label: "繁體中文" },
  { code: "zh-CN", label: "简体中文" },
  { code: "en", label: "English" },
  { code: "ja", label: "日本語" },
];

function formatNotificationPreview(msg: Partial<Message>): string {
  if (msg.is_unsent) return "已收回一則訊息";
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

  // 未讀訊息計數與每位好友最新訊息預覽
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
  const friendsRef = useRef<Profile[]>([]);
  const incomingProfilesRef = useRef<Record<string, Profile>>({});
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    selectedUserIdRef.current = selectedUserId;
  }, [selectedUserId]);

  useEffect(() => {
    friendsRef.current = friends;
  }, [friends]);

  useEffect(() => {
    incomingProfilesRef.current = incomingProfiles;
  }, [incomingProfiles]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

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

  const triggerInAppBanner = useCallback((banner: InAppNotificationBanner) => {
    setInAppBanner(banner);
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = setTimeout(() => {
      setInAppBanner((prev) => (prev?.id === banner.id ? null : prev));
    }, 4500);
  }, []);

  const handleOpenChatWithFriend = useCallback((friendId: string) => {
    setSelectedUserId(friendId);
    setUnreadByFriend((prev) => {
      if (!prev[friendId]) return prev;
      const copy = { ...prev };
      delete copy[friendId];
      return copy;
    });
  }, []);

  // 初始化 Service Worker、手機通知權限偵測、以及點擊通知跳轉監聽
  useEffect(() => {
    setSavedAccounts(getSavedAccounts());
    const loadedSettings = getAppSettings();
    setSettings(loadedSettings);
    settingsRef.current = loadedSettings;

    registerNotificationSW();
    setMobileNotifStatus(getMobileNotificationStatus());

    // 檢查是否透過點擊手機通知冷啟動（/?chat=xxx）
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const chatParam = params.get("chat");
      if (chatParam) {
        setSelectedUserId(chatParam);
        window.history.replaceState({}, "", "/");
      }
    }

    // 監聽 Service Worker 傳來的點擊通知跳轉訊息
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

      await sendMobileSystemNotification({
        title: "Mini Message",
        body: "手機系統通知與背景推播已開啟！關閉軟體也能即時收到通知。",
        tag: "mini-message-enabled",
      });
    }
  };

  const updateSettings = async (patch: Partial<AppSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    settingsRef.current = next;
    saveAppSettings(next);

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
      triggerInAppBanner({
        id: `test-${Date.now()}`,
        type: "message",
        senderId: currentUser?.id || "",
        senderName: "Mini Message",
        senderAvatar: currentUser?.avatar_url || null,
        preview:
          mobileNotifStatus.isIOS && !mobileNotifStatus.isStandalone
            ? "iPhone 請先按 Safari 分享鍵 →「加入主畫面」即可使用系統通知"
            : "請先允許瀏覽器的系統通知權限",
        createdAt: new Date().toISOString(),
      });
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
        .limit(400),
    ]);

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
    } else {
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
    }

    const unreadMap: Record<string, number> = {};
    const latestMap: Record<string, Message> = {};
    const msgList = (recentMsgs as Message[]) || [];

    for (const msg of msgList) {
      if (msg.deleted_by?.includes(userId)) continue;
      const peerId =
        msg.sender_id === userId ? msg.receiver_id : msg.sender_id;

      if (!latestMap[peerId]) {
        latestMap[peerId] = msg;
      }

      if (
        msg.receiver_id === userId &&
        !msg.read_at &&
        !msg.is_unsent &&
        selectedUserIdRef.current !== msg.sender_id
      ) {
        unreadMap[msg.sender_id] = (unreadMap[msg.sender_id] || 0) + 1;
      }
    }

    setUnreadByFriend(unreadMap);
    setLastMessageByFriend(latestMap);
  }, []);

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
    const now = new Date().toISOString();
    await supabase
      .from("messages")
      .update({ read_at: now })
      .eq("receiver_id", currentUser.id)
      .is("read_at", null);
  };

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

        // 登入成功後自動同步手機背景推播訂閱（確保關閉軟體仍可接收通知）
        if (
          typeof window !== "undefined" &&
          "Notification" in window &&
          Notification.permission === "granted" &&
          settingsRef.current.notificationsEnabled
        ) {
          syncBackgroundPushSubscription(typedProfile.id).then(() => {
            setMobileNotifStatus(getMobileNotificationStatus());
          });
        }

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
        setOnlineUserIds({});
        setUnreadByFriend({});
        setLastMessageByFriend({});
        setSelectedUserId(null);
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, [loadUserAndFriends]);

  // 全域線上列表（Presence）監聽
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

  // 全域 Realtime 監聽：手機系統通知、未讀計數與好友申請通知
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
          await syncFriendData(currentUser.id);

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
                .select("*")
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
          syncFriendData(currentUser.id);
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
        async (payload) => {
          const incoming = payload.new as Message;
          if (incoming.deleted_by?.includes(currentUser.id)) return;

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

          // 正在該好友聊天室畫面中直接閱讀時，不重複跳出系統通知
          if (isActivelyChattingWithSender) {
            return;
          }

          // 累加未讀則數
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
              .select("*")
              .eq("id", incoming.sender_id)
              .maybeSingle();
            if (data) {
              senderProfile = data as Profile;
              syncFriendData(currentUser.id);
            }
          }

          const senderName = senderProfile?.username || "好友";
          const previewText = formatNotificationPreview(incoming);
          const currentSettings = settingsRef.current;

          if (currentSettings.soundEnabled) {
            playMessageChime();
          }

          // 優先派發手機系統通知（ServiceWorkerRegistration.showNotification）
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

          // 若手機尚未允許系統通知或處於一般瀏覽器分頁且開啟站內橫幅，提供備援提示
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
            const peerId =
              updated.sender_id === currentUser.id
                ? updated.receiver_id
                : updated.sender_id;

            setLastMessageByFriend((prev) =>
              prev[peerId]?.id === updated.id
                ? { ...prev, [peerId]: updated }
                : prev
            );

            if (
              updated.receiver_id === currentUser.id &&
              (updated.read_at || updated.is_unsent)
            ) {
              syncFriendData(currentUser.id);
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
        .select("*")
        .neq("id", currentUser.id)
        .ilike("username", `%${trimmed}%`)
        .limit(20);

      setSearchResults((data as Profile[]) || []);
      setSearching(false);
    }, 220);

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

  // 同步更新手機主畫面 App 圖示角標（Badging API）與網頁標題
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

  const sortedFriends = useMemo(() => {
    return [...friends].sort((a, b) => {
      const timeA = lastMessageByFriend[a.id]?.created_at
        ? new Date(lastMessageByFriend[a.id].created_at).getTime()
        : 0;
      const timeB = lastMessageByFriend[b.id]?.created_at
        ? new Date(lastMessageByFriend[b.id].created_at).getTime()
        : 0;
      return timeB - timeA;
    });
  }, [friends, lastMessageByFriend]);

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
    if (settings.sendSoundEnabled) playSendChime();
    await syncFriendData(currentUser.id);
  };

  const handleAcceptRequest = async (friendshipId: string) => {
    if (!currentUser) return;
    await supabase
      .from("friendships")
      .update({ status: "accepted" })
      .eq("id", friendshipId);
    if (settings.sendSoundEnabled) playSendChime();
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

  const showEnableSystemNotifBar =
    settings.notificationsEnabled &&
    mobileNotifStatus.supported &&
    mobileNotifStatus.permission === "default";

  const showIOSAddToHomeHint =
    settings.notificationsEnabled &&
    mobileNotifStatus.isIOS &&
    !mobileNotifStatus.isStandalone;

  return (
    <main className="relative box-border flex h-[100dvh] w-full max-w-[100vw] overflow-hidden bg-[#09090b] pt-[max(0.25rem,env(safe-area-inset-top))] pb-[max(0.25rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] sm:px-3 sm:py-2">
      {/* 備援站內通知橫幅（僅在手機尚未授權系統通知時使用） */}
      {inAppBanner && (
        <div className="fixed left-1/2 top-4 z-50 w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2">
          <div
            onClick={() => {
              const targetBanner = inAppBanner;
              setInAppBanner(null);
              if (targetBanner.type === "message" && targetBanner.senderId) {
                handleOpenChatWithFriend(targetBanner.senderId);
              } else {
                setSelectedUserId(null);
              }
            }}
            className="flex cursor-pointer items-center gap-3 rounded-2xl border border-indigo-500/40 bg-[#181820]/95 p-3 shadow-2xl shadow-black/80 backdrop-blur-xl transition hover:border-indigo-400"
          >
            <Avatar
              username={inAppBanner.senderName}
              avatarUrl={inAppBanner.senderAvatar}
              size="md"
              ring
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-xs font-bold text-white">
                  {inAppBanner.senderName}
                </p>
                <span className="shrink-0 rounded-full bg-indigo-500/20 px-2 py-0.5 text-[10px] font-semibold text-indigo-300">
                  {inAppBanner.type === "message" ? "新訊息" : "好友邀請"}
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-zinc-300">
                {inAppBanner.preview}
              </p>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setInAppBanner(null);
              }}
              className="shrink-0 rounded-full p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <div className="flex h-full w-full min-w-0 overflow-hidden rounded-2xl border border-zinc-800/80 bg-[#0c0c0f] shadow-2xl">
        {/* 左側 IG 好友、線上列表與搜尋面板 */}
        <aside
          className={`flex min-w-0 w-full flex-col border-r border-zinc-800/80 bg-[#111114] md:w-80 lg:w-96 ${
            selectedUser ? "hidden md:flex" : "flex"
          }`}
        >
          {/* 頂部個人資訊列 */}
          <div className="border-b border-zinc-800/80 px-3.5 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(true)}
                  className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zinc-800 bg-zinc-900/90 text-zinc-300 transition hover:border-indigo-500/50 hover:bg-zinc-800 hover:text-white"
                  title={t.settingsTitle}
                >
                  <Settings className="h-4 w-4" />
                  {showEnableSystemNotifBar && (
                    <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-[#111114]" />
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
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(true)}
                  className="relative rounded-full p-2 text-zinc-400 transition hover:bg-zinc-800 hover:text-indigo-300"
                  title="手機系統通知設定"
                >
                  <Bell
                    className={`h-4 w-4 ${
                      mobileNotifStatus.permission === "granted" &&
                      settings.notificationsEnabled
                        ? "text-indigo-400"
                        : "text-zinc-500"
                    }`}
                  />
                  {totalUnreadMessages > 0 && (
                    <span className="absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                      {totalUnreadMessages > 99 ? "99+" : totalUnreadMessages}
                    </span>
                  )}
                </button>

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

          {/* 手機系統通知一鍵授權引導條 */}
          {showEnableSystemNotifBar && (
            <div className="flex items-center justify-between gap-2 border-b border-indigo-500/25 bg-indigo-950/35 px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <Smartphone className="h-4 w-4 shrink-0 text-indigo-400" />
                <p className="truncate text-xs font-medium text-indigo-200">
                  開啟手機系統通知，關閉軟體也能收訊息
                </p>
              </div>
              <button
                type="button"
                onClick={handleEnableMobileNotifications}
                className="shrink-0 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white shadow transition hover:bg-indigo-500"
              >
                立即允許
              </button>
            </div>
          )}

          {/* iPhone Safari 尚未加入主畫面時的系統通知引導 */}
          {showIOSAddToHomeHint && (
            <div className="flex items-center gap-2 border-b border-amber-500/20 bg-amber-950/25 px-3.5 py-2 text-[11px] text-amber-200">
              <Smartphone className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>
                iPhone 請點 Safari 底部「分享」→「加入主畫面」，即可開啟手機系統通知
              </span>
            </div>
          )}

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
                                handleOpenChatWithFriend(person.id);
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
                {/* 線上好友橫向快選列表 */}
                {onlineFriends.length > 0 && (
                  <div className="border-b border-zinc-800/70 px-3 py-2.5">
                    <div className="mb-2 flex items-center justify-between px-1">
                      <span className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400">
                        <span className="h-2 w-2 rounded-full bg-emerald-400" />
                        線上好友（{onlineFriends.length}）
                      </span>
                    </div>
                    <div className="flex items-center gap-3 overflow-x-auto pb-1">
                      {onlineFriends.map((friend) => (
                        <button
                          key={friend.id}
                          type="button"
                          onClick={() => handleOpenChatWithFriend(friend.id)}
                          className="group flex w-14 shrink-0 flex-col items-center gap-1 text-center"
                        >
                          <div className="relative">
                            <Avatar
                              username={friend.username}
                              avatarUrl={friend.avatar_url}
                              size="md"
                              ring={selectedUser?.id === friend.id}
                            />
                            <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#111114] bg-emerald-500" />
                          </div>
                          <span className="w-full truncate text-[11px] font-medium text-zinc-300 group-hover:text-white">
                            {friend.username}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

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
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-zinc-400">
                        {t.messagesHeader}（{friends.length} {t.friendsUnit}）
                      </span>
                      {totalUnreadMessages > 0 && (
                        <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white shadow-sm">
                          {totalUnreadMessages} 則新訊息
                        </span>
                      )}
                    </div>

                    {totalUnreadMessages > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllAsRead}
                        className="text-[11px] font-medium text-indigo-400 transition hover:text-indigo-300"
                      >
                        全部已讀
                      </button>
                    )}
                  </div>

                  {sortedFriends.length === 0 ? (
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
                      {sortedFriends.map((friend) => {
                        const unreadCount = unreadByFriend[friend.id] || 0;
                        const lastMsg = lastMessageByFriend[friend.id];
                        const hasUnread = unreadCount > 0;
                        const isOnline = Boolean(onlineUserIds[friend.id]);

                        const lastPreviewText = lastMsg
                          ? `${
                              lastMsg.sender_id === currentUser.id ? "你：" : ""
                            }${formatNotificationPreview(lastMsg)}`
                          : t.chatSubHint;

                        return (
                          <button
                            key={friend.id}
                            type="button"
                            onClick={() => handleOpenChatWithFriend(friend.id)}
                            className={`flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition ${
                              selectedUser?.id === friend.id
                                ? "bg-zinc-800/90"
                                : hasUnread
                                ? "bg-indigo-950/20 hover:bg-zinc-900/90"
                                : "hover:bg-zinc-900/90"
                            }`}
                          >
                            <div className="relative shrink-0">
                              <Avatar
                                username={friend.username}
                                avatarUrl={friend.avatar_url}
                                size="md"
                                ring={hasUnread || selectedUser?.id === friend.id}
                              />
                              {hasUnread ? (
                                <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-[#111114] bg-indigo-500" />
                              ) : (
                                isOnline && (
                                  <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#111114] bg-emerald-500" />
                                )
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <p
                                    className={`truncate text-sm ${
                                      hasUnread
                                        ? "font-bold text-white"
                                        : "font-semibold text-zinc-100"
                                    }`}
                                  >
                                    {friend.username}
                                  </p>
                                  <UserCheck className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                                </div>
                                {lastMsg?.created_at && (
                                  <span
                                    className={`shrink-0 text-[10px] ${
                                      hasUnread
                                        ? "font-semibold text-indigo-300"
                                        : "text-zinc-500"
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
                                      ? "font-semibold text-zinc-200"
                                      : "text-zinc-500"
                                  }`}
                                >
                                  {lastPreviewText}
                                </p>

                                {hasUnread && (
                                  <span className="flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-gradient-to-r from-indigo-500 to-violet-600 px-1.5 text-[11px] font-bold text-white shadow-sm">
                                    {unreadCount > 99 ? "99+" : unreadCount}
                                  </span>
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
              onMessagesRead={handleChatMessagesRead}
              onMessageSent={handleChatMessageSent}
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
              {totalUnreadMessages > 0 && (
                <p className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-1 text-xs font-medium text-indigo-300">
                  <BellRing className="h-3.5 w-3.5" />
                  目前有 {totalUnreadMessages} 則未讀新訊息
                </p>
              )}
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
            className="w-full max-w-md rounded-t-3xl border border-zinc-800 bg-[#16161c] p-5 shadow-2xl sm:rounded-3xl"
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

              {/* 2. 手機系統通知與背景推播設定 */}
              <div className="divide-y divide-zinc-800/80 rounded-2xl border border-zinc-800/80 bg-zinc-900/60">
                <div className="flex items-center justify-between p-3.5">
                  <div className="flex items-center gap-3">
                    <Smartphone className="h-4 w-4 shrink-0 text-indigo-400" />
                    <div>
                      <p className="text-xs font-semibold text-zinc-100">
                        手機系統通知（支援背景推播）
                      </p>
                      <p className="text-[11px] text-zinc-500">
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

                {/* 收訊提示音效 */}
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

                {/* 發訊傳送音效 */}
                <div className="flex items-center justify-between p-3.5">
                  <div className="flex items-center gap-3">
                    <Send className="h-4 w-4 shrink-0 text-indigo-400" />
                    <div>
                      <p className="text-xs font-semibold text-zinc-100">
                        發送訊息提示音
                      </p>
                      <p className="text-[11px] text-zinc-500">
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
                    className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                      settings.sendSoundEnabled
                        ? "bg-indigo-600"
                        : "bg-zinc-700"
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition ${
                        settings.sendSoundEnabled ? "left-5" : "left-0.5"
                      }`}
                    />
                  </button>
                </div>

                {/* 已讀回條 */}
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

                {/* 發送測試手機系統通知 */}
                <div className="p-3">
                  <button
                    type="button"
                    onClick={handleSendTestNotification}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/15 py-2.5 text-xs font-semibold text-indigo-300 transition hover:bg-indigo-500/25"
                  >
                    <BellRing className="h-3.5 w-3.5" />
                    <span>發送測試手機系統通知</span>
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
            className="w-full max-w-md rounded-t-3xl border border-zinc-800 bg-[#16161c] p-5 shadow-2xl sm:rounded-3xl"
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
