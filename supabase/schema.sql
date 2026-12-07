-- 1. 使用者公開資料表
create table public.profiles (
  id uuid references auth.users on delete cascade primary key,
  username text not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 2. 訊息資料表
create table public.messages (
  id uuid default gen_random_uuid() primary key,
  sender_id uuid references public.profiles(id) on delete cascade not null,
  receiver_id uuid references public.profiles(id) on delete cascade not null,
  content text not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 3. 註冊時自動同步建立 profile 的觸發器
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, username)
  values (new.id, coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)));
  return new;
end;
$$ language plpgsql security definer;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 4. 開啟 Row Level Security (RLS) 安全性規則
alter table public.profiles enable row level security;
alter table public.messages enable row level security;

create policy "允許已登入者查看所有聯絡人" on public.profiles
  for select using (auth.role() = 'authenticated');

create policy "只允許讀取自己發送或接收的訊息" on public.messages
  for select using (auth.uid() = sender_id or auth.uid() = receiver_id);

create policy "只允許以自己身分發送訊息" on public.messages
  for insert with check (auth.uid() = sender_id);

-- 5. 關鍵設定：將 messages 加入 Realtime 廣播頻道
alter publication supabase_realtime add table public.messages;
