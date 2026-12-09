export interface Profile {
  id: string;
  username: string;
  avatar_url?: string | null;
  created_at?: string;
}

export interface Friendship {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: "pending" | "accepted";
  created_at: string;
}

export interface Message {
  id: string;
  sender_id: string;
  receiver_id: string;
  content: string | null;
  file_url?: string | null;
  file_name?: string | null;
  file_type?: string | null;
  file_size?: number | null;
  is_unsent?: boolean;
  deleted_by?: string[];
  reply_to_id?: string | null;
  reply_preview?: string | null;
  reaction?: string | null;
  reactions?: Record<string, string[]> | null;
  read_at?: string | null;
  created_at: string;
}
