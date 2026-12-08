"use client";

interface AvatarProps {
  username: string;
  avatarUrl?: string | null;
  size?: "xs" | "sm" | "md" | "lg";
  ring?: boolean;
}

const SIZE_CLASSES = {
  xs: "h-6 w-6 text-[10px]",
  sm: "h-8 w-8 text-xs",
  md: "h-10 w-10 text-sm",
  lg: "h-16 w-16 text-xl",
};

export default function Avatar({
  username,
  avatarUrl,
  size = "md",
  ring = false,
}: AvatarProps) {
  const initial = (username?.trim().charAt(0) || "?").toUpperCase();
  const sizeClass = SIZE_CLASSES[size];

  const inner = avatarUrl ? (
    <img
      src={avatarUrl}
      alt={username}
      className={`${sizeClass} rounded-full bg-zinc-900 object-cover`}
    />
  ) : (
    <div
      className={`${sizeClass} flex items-center justify-center rounded-full bg-zinc-800 font-bold text-zinc-100`}
    >
      {initial}
    </div>
  );

  if (!ring) {
    return <div className="shrink-0">{inner}</div>;
  }

  return (
    <div className="shrink-0 rounded-full bg-gradient-to-tr from-amber-500 via-fuchsia-500 to-indigo-500 p-[2px]">
      <div className="rounded-full bg-[#111114] p-[1px]">{inner}</div>
    </div>
  );
}
