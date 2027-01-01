import { Navigation } from "./navigation";
import { Footer } from "./footer";

export function CompactLayout({ children, chat = false, showChatLink = !chat, showSaved, navigationAction }: {
  children: React.ReactNode;
  chat?: boolean;
  showChatLink?: boolean;
  showSaved?: boolean;
  navigationAction?: React.ReactNode;
}) {
  return (
    <div className={`page-shell flex flex-col bg-background [--radius:0.75rem] ${chat ? "h-(--page-height) overflow-hidden" : ""}`}>
      <Navigation showChatLink={showChatLink} showSaved={showSaved} action={navigationAction} />
      {chat ? <div className="flex min-h-0 flex-1">{children}</div> : children}
      <Footer compact chat={chat} />
    </div>
  );
}
