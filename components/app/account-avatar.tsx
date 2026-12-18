import { UserRound } from "lucide-react";

export function AccountAvatar({ name, large = false }: { name: string; large?: boolean }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join("");
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center rounded-full font-semibold ${large
        ? "size-14 bg-primary text-xl text-primary-foreground sm:size-16"
        : "size-10 bg-[#e9f3e4] text-primary dark:bg-[#123526]"}`}
    >
      {initials ? initials.toUpperCase() : <UserRound className="size-4" />}
    </span>
  );
}
