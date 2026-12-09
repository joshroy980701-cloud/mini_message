import { supabase } from "@/lib/supabase";

export interface UserSticker {
  id: string;
  user_id: string;
  file_url: string;
  file_name: string;
  created_at: string;
}

const cacheKey = (userId: string) => `mini_msg_user_stickers_${userId}`;

function readLocalCache(userId: string): UserSticker[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(cacheKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalCache(userId: string, list: UserSticker[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(cacheKey(userId), JSON.stringify(list));
  } catch {
    // 忽略儲存空間滿的錯誤
  }
}

/** 讀取該帳號永久雲端同步的自訂 GIF / 貼圖 */
export async function fetchUserStickers(
  userId: string
): Promise<{ items: UserSticker[]; syncError?: string }> {
  const cached = readLocalCache(userId);

  const { data, error } = await supabase
    .from("user_stickers")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error) {
    return {
      items: cached,
      syncError: error.message,
    };
  }

  const remoteList = (data as UserSticker[]) || [];
  writeLocalCache(userId, remoteList);
  return { items: remoteList };
}

/** 上傳新 GIF 至雲端儲存空間並永久同步寫入該帳號 */
export async function uploadAndSaveUserSticker(
  userId: string,
  file: File
): Promise<{ item?: UserSticker; error?: string }> {
  if (!file.type.startsWith("image/")) {
    return { error: "請選擇 GIF 或圖片檔案" };
  }

  if (file.size > 15 * 1024 * 1024) {
    return { error: "GIF 檔案大小請勿超過 15MB" };
  }

  const ext = file.name.includes(".")
    ? file.name.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "") || "gif"
    : "gif";

  const storagePath = `user-stickers/${userId}/${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}.${ext}`;

  const { error: uploadErr } = await supabase.storage
    .from("avatars")
    .upload(storagePath, file, {
      contentType: file.type || "image/gif",
      upsert: false,
    });

  if (uploadErr) {
    return { error: `雲端上傳失敗：${uploadErr.message}` };
  }

  const { data: pubData } = supabase.storage
    .from("avatars")
    .getPublicUrl(storagePath);

  const publicUrl = pubData.publicUrl;

  const { data: inserted, error: insertErr } = await supabase
    .from("user_stickers")
    .insert({
      user_id: userId,
      file_url: publicUrl,
      file_name: file.name || "custom.gif",
    })
    .select()
    .single();

  if (insertErr || !inserted) {
    return {
      error: `帳號資料庫同步失敗（請確認已執行 user_stickers SQL）：${
        insertErr?.message || "未知錯誤"
      }`,
    };
  }

  const saved = inserted as UserSticker;
  const current = readLocalCache(userId);
  writeLocalCache(userId, [
    saved,
    ...current.filter((x) => x.id !== saved.id),
  ]);

  return { item: saved };
}

/** 將聊天室收到的 GIF 一鍵收藏並永久同步到該帳號 */
export async function saveExistingGifToAccount(
  userId: string,
  fileUrl: string,
  fileName = "saved.gif"
): Promise<{ item?: UserSticker; error?: string }> {
  const existing = readLocalCache(userId).find((s) => s.file_url === fileUrl);
  if (existing) {
    return { item: existing };
  }

  const { data: inserted, error } = await supabase
    .from("user_stickers")
    .insert({
      user_id: userId,
      file_url: fileUrl,
      file_name: fileName,
    })
    .select()
    .single();

  if (error || !inserted) {
    return { error: error?.message || "收藏失敗" };
  }

  const saved = inserted as UserSticker;
  const current = readLocalCache(userId);
  writeLocalCache(userId, [
    saved,
    ...current.filter((x) => x.id !== saved.id),
  ]);
  return { item: saved };
}

/** 從該帳號永久刪除指定自訂 GIF */
export async function deleteUserSticker(
  userId: string,
  stickerId: string
): Promise<boolean> {
  const { error } = await supabase
    .from("user_stickers")
    .delete()
    .eq("id", stickerId)
    .eq("user_id", userId);

  if (!error) {
    const next = readLocalCache(userId).filter((s) => s.id !== stickerId);
    writeLocalCache(userId, next);
    return true;
  }
  return false;
}
