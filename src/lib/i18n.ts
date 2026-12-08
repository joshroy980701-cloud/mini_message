import { AppLanguage } from "./settings";

export const UI_TEXT: Record<
  AppLanguage,
  {
    settingsTitle: string;
    settingsSubtitle: string;
    languageLabel: string;
    notificationsLabel: string;
    notificationsDesc: string;
    soundLabel: string;
    soundDesc: string;
    readReceiptsLabel: string;
    readReceiptsDesc: string;
    fontSizeLabel: string;
    fontSmall: string;
    fontNormal: string;
    fontLarge: string;
    switchAccountBtn: string;
    searchPlaceholder: string;
    searchResults: string;
    friendRequests: string;
    acceptBtn: string;
    addFriendBtn: string;
    sentBtn: string;
    messageBtn: string;
    messagesHeader: string;
    friendsUnit: string;
    noFriendsTitle: string;
    noFriendsDesc: string;
    yourMessagesTitle: string;
    yourMessagesDesc: string;
    longPressHint: string;
    typingStatus: string;
    chatSubHint: string;
    inputPlaceholder: string;
    captionPlaceholder: string;
    readStatus: string;
    deliveredStatus: string;
    unsentByMe: string;
    unsentByPeer: string;
    confettiHint: string;
    menuReply: string;
    menuForward: string;
    menuCopy: string;
    menuTranslate: string;
    menuHideTranslation: string;
    menuPin: string;
    menuUnpin: string;
    menuReport: string;
    menuMore: string;
    menuUnsend: string;
    menuDeleteForMe: string;
    menuBack: string;
    pinnedBanner: string;
    forwardTitle: string;
    forwardedToast: string;
    copiedToast: string;
    reportedToast: string;
    translatingText: string;
    replyingTo: string;
    yourself: string;
  }
> = {
  "zh-TW": {
    settingsTitle: "設定",
    settingsSubtitle: "自訂語言、通知與聊天室偏好",
    languageLabel: "顯示語言",
    notificationsLabel: "新訊息通知",
    notificationsDesc: "收到好友新訊息時顯示系統通知",
    soundLabel: "訊息提示音",
    soundDesc: "收到新訊息時播放輕柔提示音效",
    readReceiptsLabel: "顯示已讀回條",
    readReceiptsDesc: "讓對方知道你已閱讀訊息",
    fontSizeLabel: "聊天文字大小",
    fontSmall: "小",
    fontNormal: "標準",
    fontLarge: "大",
    switchAccountBtn: "管理與切換多個帳戶",
    searchPlaceholder: "搜尋名字加好友...",
    searchResults: "搜尋結果",
    friendRequests: "好友邀請",
    acceptBtn: "確認",
    addFriendBtn: "加好友",
    sentBtn: "已送出",
    messageBtn: "發訊息",
    messagesHeader: "訊息",
    friendsUnit: "位好友",
    noFriendsTitle: "尚未加入任何好友",
    noFriendsDesc: "在上方搜尋框輸入對方名稱並點擊「加好友」，確認後即可聊天。",
    yourMessagesTitle: "你的訊息",
    yourMessagesDesc: "從左側搜尋好友或選擇聯絡人開始傳送訊息",
    longPressHint: "點設定調整語言 · 長按頭像切換帳戶",
    typingStatus: "正在輸入中...",
    chatSubHint: "長按訊息可回覆、翻譯、置頂或發射心情拉炮",
    inputPlaceholder: "發送訊息......",
    captionPlaceholder: "輸入附加說明（選填）...",
    readStatus: "已讀",
    deliveredStatus: "已送達",
    unsentByMe: "你已收回一則訊息",
    unsentByPeer: "已收回一則訊息",
    confettiHint: "按住可發射心情拉炮",
    menuReply: "回覆",
    menuForward: "轉寄",
    menuCopy: "複製",
    menuTranslate: "翻譯",
    menuHideTranslation: "隱藏翻譯",
    menuPin: "置頂",
    menuUnpin: "取消置頂",
    menuReport: "檢舉",
    menuMore: "更多",
    menuUnsend: "收回訊息（雙方移除）",
    menuDeleteForMe: "在我的畫面刪除",
    menuBack: "返回",
    pinnedBanner: "已置頂訊息",
    forwardTitle: "轉寄給好友",
    forwardedToast: "已轉寄訊息",
    copiedToast: "已複製到剪貼簿",
    reportedToast: "已收到你的檢舉回報",
    translatingText: "翻譯中...",
    replyingTo: "正在回覆",
    yourself: "自己",
  },
  "zh-CN": {
    settingsTitle: "设置",
    settingsSubtitle: "自定义语言、通知与聊天室偏好",
    languageLabel: "显示语言",
    notificationsLabel: "新消息通知",
    notificationsDesc: "收到好友新消息时显示系统通知",
    soundLabel: "消息提示音",
    soundDesc: "收到新消息时播放提示音效",
    readReceiptsLabel: "显示已读回执",
    readReceiptsDesc: "让对方知道你已阅读消息",
    fontSizeLabel: "聊天文字大小",
    fontSmall: "小",
    fontNormal: "标准",
    fontLarge: "大",
    switchAccountBtn: "管理与切换多个账号",
    searchPlaceholder: "搜索名字加好友...",
    searchResults: "搜索结果",
    friendRequests: "好友请求",
    acceptBtn: "确认",
    addFriendBtn: "加好友",
    sentBtn: "已发送",
    messageBtn: "发消息",
    messagesHeader: "消息",
    friendsUnit: "位好友",
    noFriendsTitle: "尚未添加任何好友",
    noFriendsDesc: "在上方搜索框输入对方名称并点击“加好友”，确认后即可聊天。",
    yourMessagesTitle: "你的消息",
    yourMessagesDesc: "从左侧搜索好友或选择联系人开始发送消息",
    longPressHint: "点设置调整语言 · 长按头像切换账号",
    typingStatus: "正在输入...",
    chatSubHint: "长按消息可回复、翻译、置顶或发射心情礼炮",
    inputPlaceholder: "发送消息......",
    captionPlaceholder: "输入附加说明（选填）...",
    readStatus: "已读",
    deliveredStatus: "已送达",
    unsentByMe: "你已撤回一条消息",
    unsentByPeer: "已撤回一条消息",
    confettiHint: "按住可发射心情礼炮",
    menuReply: "回复",
    menuForward: "转发",
    menuCopy: "复制",
    menuTranslate: "翻译",
    menuHideTranslation: "隐藏翻译",
    menuPin: "置顶",
    menuUnpin: "取消置顶",
    menuReport: "举报",
    menuMore: "更多",
    menuUnsend: "撤回消息（双方移除）",
    menuDeleteForMe: "在我的画面删除",
    menuBack: "返回",
    pinnedBanner: "已置顶消息",
    forwardTitle: "转发给好友",
    forwardedToast: "已转发消息",
    copiedToast: "已复制到剪贴板",
    reportedToast: "已收到你的举报反馈",
    translatingText: "翻译中...",
    replyingTo: "正在回复",
    yourself: "自己",
  },
  en: {
    settingsTitle: "Settings",
    settingsSubtitle: "Customize language, alerts & chat preferences",
    languageLabel: "Language",
    notificationsLabel: "Push Notifications",
    notificationsDesc: "Show alerts when new messages arrive",
    soundLabel: "Message Sound",
    soundDesc: "Play a subtle chime on incoming messages",
    readReceiptsLabel: "Read Receipts",
    readReceiptsDesc: "Let friends see when you've read messages",
    fontSizeLabel: "Chat Font Size",
    fontSmall: "Small",
    fontNormal: "Normal",
    fontLarge: "Large",
    switchAccountBtn: "Manage & Switch Accounts",
    searchPlaceholder: "Search username to add...",
    searchResults: "Search Results",
    friendRequests: "Friend Requests",
    acceptBtn: "Confirm",
    addFriendBtn: "Add",
    sentBtn: "Sent",
    messageBtn: "Message",
    messagesHeader: "Messages",
    friendsUnit: "friends",
    noFriendsTitle: "No friends yet",
    noFriendsDesc: "Search a friend's name above and send a request to chat.",
    yourMessagesTitle: "Your Messages",
    yourMessagesDesc: "Select a friend on the left to start chatting",
    longPressHint: "Tap gear for settings · Hold avatar to switch",
    typingStatus: "Typing...",
    chatSubHint: "Hold any message to reply, translate, pin or react",
    inputPlaceholder: "Send message......",
    captionPlaceholder: "Add a caption (optional)...",
    readStatus: "Seen",
    deliveredStatus: "Delivered",
    unsentByMe: "You unsent a message",
    unsentByPeer: "unsent a message",
    confettiHint: "Hold to launch reaction confetti",
    menuReply: "Reply",
    menuForward: "Forward",
    menuCopy: "Copy",
    menuTranslate: "Translate",
    menuHideTranslation: "Hide Translation",
    menuPin: "Pin",
    menuUnpin: "Unpin",
    menuReport: "Report",
    menuMore: "More",
    menuUnsend: "Unsend (for everyone)",
    menuDeleteForMe: "Delete for me",
    menuBack: "Back",
    pinnedBanner: "Pinned Message",
    forwardTitle: "Forward to Friend",
    forwardedToast: "Message forwarded",
    copiedToast: "Copied to clipboard",
    reportedToast: "Report submitted",
    translatingText: "Translating...",
    replyingTo: "Replying to",
    yourself: "yourself",
  },
  ja: {
    settingsTitle: "設定",
    settingsSubtitle: "言語・通知・チャット設定のカスタマイズ",
    languageLabel: "表示言語",
    notificationsLabel: "新着メッセージ通知",
    notificationsDesc: "メッセージ受信時に通知を表示する",
    soundLabel: "通知サウンド",
    soundDesc: "受信時にチャイム音を再生する",
    readReceiptsLabel: "既読証明",
    readReceiptsDesc: "メッセージを読んだことを相手に知らせる",
    fontSizeLabel: "文字サイズ",
    fontSmall: "小",
    fontNormal: "標準",
    fontLarge: "大",
    switchAccountBtn: "複数アカウントの切り替え",
    searchPlaceholder: "名前を検索して友達追加...",
    searchResults: "検索結果",
    friendRequests: "友達リクエスト",
    acceptBtn: "承認",
    addFriendBtn: "追加",
    sentBtn: "送信済み",
    messageBtn: "送信",
    messagesHeader: "メッセージ",
    friendsUnit: "人の友達",
    noFriendsTitle: "友達がまだいません",
    noFriendsDesc: "上の検索バーから名前を探してリクエストを送りましょう。",
    yourMessagesTitle: "メッセージ",
    yourMessagesDesc: "左側から友達を選んでチャットを始めましょう",
    longPressHint: "左の歯車で設定 · アイコン長押しで切替",
    typingStatus: "入力中...",
    chatSubHint: "メッセージ長押しで返信・翻訳・ピン留め・リアクション",
    inputPlaceholder: "メッセージを送信......",
    captionPlaceholder: "キャプションを追加（任意）...",
    readStatus: "既読",
    deliveredStatus: "送信済み",
    unsentByMe: "メッセージの送信を取り消しました",
    unsentByPeer: "が送信を取り消しました",
    confettiHint: "長押しでリアクション砲を発射",
    menuReply: "返信",
    menuForward: "転送",
    menuCopy: "コピー",
    menuTranslate: "翻訳",
    menuHideTranslation: "翻訳を隠す",
    menuPin: "ピン留め",
    menuUnpin: "ピン留め解除",
    menuReport: "報告",
    menuMore: "その他",
    menuUnsend: "送信を取り消す（全員）",
    menuDeleteForMe: "自分のみ削除",
    menuBack: "戻る",
    pinnedBanner: "ピン留めされたメッセージ",
    forwardTitle: "友達に転送",
    forwardedToast: "転送しました",
    copiedToast: "コピーしました",
    reportedToast: "報告を受け付けました",
    translatingText: "翻訳中...",
    replyingTo: "返信先：",
    yourself: "自分",
  },
};
