"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CirclePause } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { pauseAiAnswers, resumeAiAnswers } from "@/lib/data/actions/pause";
import { useHydrated } from "@/lib/use-hydrated";

/** Stop new AI answers, or start them again. Shown to managers and administrators. */
export function AnswerPause({ pause, admin }: {
  pause: { id: number; reason: string; by: string; at: string } | null; admin: boolean;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const form = (
    <form method="post" onSubmit={async (event) => {
      event.preventDefault();
      setBusy(true);
      const result = await (pause ? resumeAiAnswers(pause.id, text) : pauseAiAnswers(text))
        .catch(() => ({ error: "Couldn’t save this. Please try again." }));
      setError(result.error ?? "");
      if (!result.error) setText("");
      setBusy(false);
      router.refresh();
    }}>
      <fieldset disabled={!hydrated || busy} className="min-w-0 space-y-3">
        <Label htmlFor="pause-text">{pause ? "What was fixed, and who checked it?" : "Why are you pausing?"}</Label>
        <Textarea id="pause-text" required minLength={5} maxLength={1000} value={text} onChange={(event) => setText(event.target.value)} />
        <p className="text-sm text-muted-foreground">Staff only. Leave out names and phone numbers.</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" variant={pause ? "default" : "destructive"} className="min-h-11">
          {pause ? "Resume answers" : "Pause now"}
        </Button>
      </fieldset>
    </form>
  );

  if (!pause) return (
    <details className="rounded-3xl border bg-card px-5 py-3 shadow-sm sm:px-6">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold text-primary">
        <CirclePause aria-hidden className="size-5" /> Pause AI answers
      </summary>
      <p className="my-3 max-w-2xl text-sm leading-6">Use this if Vunata may be giving harmful advice or exposing private information. New answers stop for everyone at once. Saved chats, corrections and reports keep working.</p>
      {form}
    </details>
  );
  return (
    <section aria-label="Answers paused" className="space-y-4 rounded-3xl border-2 border-destructive bg-card px-5 py-5 shadow-sm sm:px-6">
      <div>
        <h2 className="flex items-center gap-2 text-xl font-semibold text-destructive"><CirclePause aria-hidden className="size-5" /> AI answers are paused</h2>
        <p className="mt-1 text-sm text-muted-foreground">{pause.by} · {pause.at}</p>
        <p className="mt-2 text-sm leading-6 break-words whitespace-pre-wrap">{pause.reason}</p>
        <p className="mt-2 text-sm leading-6">Questions already sent are kept. They are answered after you resume, starting with the next hourly retry.</p>
      </div>
      {admin ? form : <p className="text-sm font-semibold">Only an administrator can resume answers.</p>}
    </section>
  );
}
