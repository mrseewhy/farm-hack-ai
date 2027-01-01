"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { deleteGuestChat } from "@/lib/data/actions/admin";
import { chatReference } from "@/lib/public-id";
import { useHydrated } from "@/lib/use-hydrated";

/** For a guest who asks after their 24 hours. Administrators only. */
export function DeleteGuestChat({ id }: { id: string }) {
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <details className="mb-6 rounded-3xl border bg-card px-5 py-3 shadow-sm sm:px-6">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-primary">Delete this guest chat</summary>
      <p className="my-3 max-w-2xl text-sm leading-6">Only do this when the guest asks. The chat number alone is not proof. Ask them to describe the question and roughly when they sent it. This deletes the question, photo and answer, and it cannot be undone.</p>
      {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
      <Button variant="destructive" className="mb-2 min-h-11" disabled={!hydrated || busy} onClick={async () => {
        if (!window.confirm(`Delete guest chat ${chatReference(id)} for good?`)) return;
        setBusy(true);
        const result = await deleteGuestChat(id).catch(() => ({ error: "Couldn’t delete this chat. Please try again." }));
        if (!result.error) return window.location.replace("/admin/dashboard");
        setError(result.error);
        setBusy(false);
      }}>Delete for good</Button>
    </details>
  );
}
