"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { deleteEnquiry } from "@/lib/data/actions/admin";
import { useHydrated } from "@/lib/use-hydrated";

/** For a sender who asks, once staff know the message is theirs. Administrators only. */
export function DeleteEnquiry({ id, email }: { id: number; email: string }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <details className="mt-3">
      <summary className="flex min-h-11 w-fit cursor-pointer items-center text-sm font-semibold text-primary">Share or delete this enquiry</summary>
      <p className="my-3 max-w-2xl text-sm leading-6">Anyone can type an email address here, so the name and address are not proof. Write to <strong className="wrap-anywhere">{email}</strong> and wait for a reply from it before you send a copy or delete anything. Do not use a new address from the request. Deleting cannot be undone.</p>
      {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
      <Button variant="destructive" className="min-h-11" disabled={!hydrated || busy} onClick={async () => {
        if (!window.confirm(`Delete the enquiry from ${email} for good?`)) return;
        setBusy(true);
        setError("");
        const gone = await deleteEnquiry(id).catch(() => null);
        if (gone === null) setError("Couldn’t delete this enquiry. Please try again.");
        else router.refresh();
        setBusy(false);
      }}>Delete for good</Button>
    </details>
  );
}
