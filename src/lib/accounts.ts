export interface SavedAccount {
  id: string;
  email: string;
  username: string;
  avatar_url?: string | null;
  access_token: string;
  refresh_token: string;
  updated_at: number;
}

const STORAGE_KEY = "mini_message_saved_accounts_v1";

export function getSavedAccounts(): SavedAccount[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedAccount[]) : [];
  } catch {
    return [];
  }
}

export function upsertSavedAccount(account: SavedAccount): SavedAccount[] {
  if (typeof window === "undefined") return [];
  const current = getSavedAccounts();
  const index = current.findIndex((item) => item.id === account.id);
  const next = [...current];

  if (index >= 0) {
    next[index] = { ...next[index], ...account };
  } else {
    next.push(account);
  }

  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function updateSavedAccountProfile(
  userId: string,
  updates: { username?: string; avatar_url?: string | null }
): SavedAccount[] {
  if (typeof window === "undefined") return [];
  const current = getSavedAccounts();
  const next = current.map((item) =>
    item.id === userId ? { ...item, ...updates, updated_at: Date.now() } : item
  );
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function removeSavedAccount(userId: string): SavedAccount[] {
  if (typeof window === "undefined") return [];
  const next = getSavedAccounts().filter((item) => item.id !== userId);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}
