# 💬 Mini Message

一款採用日系深邃暗黑毛玻璃（Dark Glassmorphism）設計的即時通訊 PWA 應用程式，支援跨裝置安裝、系統級推播通知、多帳號快速切換與手機原生分享選單整合。

🌐 **線上預覽**：`https://message.vercel.app`

---

## ✨ 核心功能

- **即時通訊與多媒體互動**
  - 支援文字訊息、多圖相簿（Gallery）、影片、語音訊息、檔案傳輸、內建貼圖與 GIF。
  - 支援訊息收回、單方刪除、已讀回執（Read Receipts）以及自訂收發提示音效。
- **好友系統與即時上線狀態**
  - 透過 Supabase Realtime Presence 即時顯示好友在線綠燈狀態。
  - 支援用戶名稱搜尋、發送／接受／管理好友邀請，並提供「全部 / 線上 / 未讀 / 月份」多維度對話篩選。
- **多帳號一鍵切換**
  - 長按個人頭像或點擊頂部使用者名稱，即可在已登入的多組帳號之間無縫切換，支援雲端頭像上傳與即時同步。
- **PWA 桌面安裝與系統通知**
  - 內建動態圖示生成（`/pwa-icon/[size]`）與離線 Service Worker（`public/sw.js`）。
  - 支援 Android 與 iOS「加入主畫面」全螢幕體驗，關閉應用程式時仍可接收手機系統通知。
- **原生系統分享接收（Web Share Target）**
  - 整合 `share_target` 與 Service Worker 快取機制，可直接從手機相簿、瀏覽器或其他 App 點選「分享 → Mini Message」，將圖片、影片、檔案或網址快速轉發給好友。
- **多語系與閱讀偏好設定**
  - 支援 **繁體中文**、**简体中文**、**English**、**日本語** 四種介面語言，並可自由切換訊息字體大小。

---

## 🛠️ 技術架構

- **前端框架**：Next.js（App Router）、React、TypeScript
- **樣式與圖示**：Tailwind CSS、Lucide React
- **後端與即時資料庫**：Supabase（Auth 身份驗證、PostgreSQL 資料庫、Realtime 即時訂閱、Storage 雲端儲存）
- **PWA 與原生整合**：Web App Manifest、Service Worker、Web Share Target API（相容 PWABuilder / Capacitor 打包為 Android APK）

---

## 📁 專案結構

```text
├── public/
│   └── sw.js                          # Service Worker（推播通知與系統分享攔截）
├── src/
│   ├── app/
│   │   ├── manifest.ts                # PWA Manifest 與 Web Share Target 設定
│   │   ├── page.tsx                   # 主介面（登入註冊、好友列表、多帳號切換、設定）
│   │   ├── pwa-icon/[size]/route.tsx  # 動態生成 192x192 / 512x512 應用程式圖示
│   │   └── share-target/page.tsx      # 系統分享備用接收頁面
│   ├── components/
│   │   ├── Avatar.tsx                 # 使用者頭像元件
│   │   ├── ChatWindow.tsx             # 即時聊天室視窗
│   │   ├── NativePushRegistrar.tsx    # 原生推播註冊元件
│   │   └── ShareTargetReceiver.tsx    # 外部系統分享內容預覽與好友轉發視窗
│   ├── lib/
│   │   ├── accounts.ts                # 多帳號本機憑證管理
│   │   ├── frameRate.ts               # 自適應高更新率動畫優化
│   │   ├── i18n.ts                    # 多語系字典檔
│   │   ├── notifications.ts           # 系統通知與背景推播訂閱封裝
│   │   ├── settings.ts                # 偏好設定與提示音效控制
│   │   └── supabase.ts                # Supabase Client 初始化
│   └── types/
│       └── chat.ts                    # 資料模型型別定義
```

---

## 🚀 本機開發與部署

### 1. 安裝專案套件

```bash
npm install
```

### 2. 設定環境變數

在專案根目錄建立 `.env.local` 檔案，並填入你的 Supabase 專案設定：

```env
NEXT_PUBLIC_SUPABASE_URL=your_supabase_project_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
```

### 3. 設定 Supabase 資料表與儲存空間

請確認你的 Supabase 專案已建立以下資源並開啟對應的 RLS（Row Level Security）與 Realtime 權限：

- **資料表（Tables）**：
  - `profiles`：儲存使用者基本資料（`id`、`username`、`avatar_url`）
  - `friendships`：儲存好友關係與邀請狀態（`id`、`requester_id`、`addressee_id`、`status`）
  - `messages`：儲存即時訊息與媒體紀錄（`id`、`sender_id`、`receiver_id`、`content`、`file_url`、`file_type`、`file_name`、`read_at`、`is_unsent`、`deleted_by`、`created_at`）
- **儲存桶（Storage Buckets）**：
  - `avatars`：公開讀取，用於存放使用者上傳的大頭貼圖片。

### 4. 啟動開發伺服器

```bash
npm run dev
```

開啟瀏覽器前往 `http://localhost:3000` 即可開始使用。

---

## 📱 打包為 Android APK 注意事項

1. **更新圖示與分享清單**：Android 系統會在安裝 APK 時快取應用程式圖示與 `Intent Filter`。若更新了 `src/app/pwa-icon/[size]/route.tsx` 或 `src/app/manifest.ts` 的 `share_target`，請重新透過 **PWABuilder** 或 **Capacitor / Android Studio** 打包新版 APK。
2. **重新安裝覆蓋**：安裝新版 APK 前，請先解除安裝手機上的舊版本，以確保桌面圖示與系統「分享」選單正常更新。

---

## 📄 License

MIT License
