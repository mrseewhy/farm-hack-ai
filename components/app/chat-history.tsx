import Link from "next/link";
import { History, LogOut, MessageSquare, Plus, Settings, Trash2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import type { Language } from "@/lib/preferences";
import { cn } from "@/lib/utils";

type HistoryProps = {
  language: Language;
  name: string;
  conversations: { id: number; title: string }[];
  currentId: number | null;
  busy: boolean;
  onNew: () => void;
  onSelect: (id: number) => void;
  onDelete: (id: number) => void;
  onSignOut: () => void;
};

export function ChatHistory({
  language, name, conversations, currentId, busy, onNew, onSelect, onDelete, onSignOut,
}: HistoryProps) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join("");
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-4 pb-3">
      <div className="max-md:pr-10">
        <Button className="h-11 w-full gap-2 rounded-[10px] font-semibold" onClick={onNew} disabled={busy}>
          <Plus className="size-[18px]" /> {t("newChat", language)}
        </Button>
      </div>
      <nav aria-label={t("yourConversations", language)} className="mt-6 flex min-h-0 flex-1 flex-col">
        <h2 className="mb-3 px-1 text-lg font-semibold tracking-tight">
          {t("yourConversations", language)}
        </h2>
        <div className="min-h-0 space-y-1 overflow-y-auto overscroll-contain pb-3">
          {conversations.length === 0 ? (
            <div className="flex items-start gap-2 px-1 text-sm leading-6 text-muted-foreground">
              <History aria-hidden className="mt-1 size-4 shrink-0 text-primary" />
              <p>{t("conversationsWillAppear", language)}</p>
            </div>
          ) : conversations.map(({id, title}) => (
            <div key={id} className={cn(
              "group flex items-center rounded-xl transition-colors",
              currentId === id ? "bg-[#e9f3e4] text-primary dark:bg-[#123526]" : "hover:bg-accent"
            )}>
              <button
                type="button"
                aria-current={id === currentId ? "page" : undefined}
                title={title}
                disabled={busy}
                onClick={() => onSelect(id)}
                className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl py-2 pl-2 text-left text-sm wrap-anywhere focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-[current=page]:font-semibold"
              >
                <MessageSquare className="size-4 shrink-0 text-primary" />
                <span className="line-clamp-2">{title}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onDelete(id)}
                className="flex size-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-opacity group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring md:[@media(hover:hover)]:opacity-0"
                aria-label={t("deleteConversation", language)}
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
        </div>
      </nav>
      <div className="shrink-0 border-t pt-2">
        <Link
          href="/profile"
          aria-label={t("profileSettings", language)}
          className={cn("flex items-center gap-2.5 rounded-xl p-2 text-sm hover:bg-accent", busy && "pointer-events-none opacity-50")}
        >
          <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-[#e9f3e4] font-semibold text-primary dark:bg-[#123526]">
            {initials ? initials.toUpperCase() : <UserRound className="size-4" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{name}</span>
            <span className="block text-xs leading-5 text-muted-foreground">{t("profileSettings", language)}</span>
          </span>
          <Settings aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </Link>
        <button type="button" disabled={busy} onClick={onSignOut}
          className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50">
          <LogOut className="size-4" /> {t("signOut", language)}
        </button>
      </div>
    </div>
  );
}
