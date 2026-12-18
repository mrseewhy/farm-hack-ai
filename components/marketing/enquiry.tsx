"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, CircleCheck, Send } from "lucide-react";
import { useHydrated } from "@/lib/use-hydrated";
import { sendEnquiry } from "@/lib/data/actions/contact";
import { topics, pilotFields, type Topic } from "@/lib/enquiries";
import { action, textLink } from "./inner-page";

const prompts: Record<Topic, [string, string]> = {
  general: ["Message the team", "What would you like to know about FarmHack AI?"],
  support: ["Get help with the service", "What happened? Include your device and browser if you can."],
  pilot: ["Discuss a pilot", "Which crop problems would you like to address with your group?"],
  expertise: ["Offer your expertise", "Tell us about the crops, regions or languages you work with."],
  feedback: ["Share your feedback", "What worked well, and what could we improve?"],
  privacy: ["Ask about your data", "Tell us what you’d like to know about your records."],
};

const input = "mt-2 block min-h-12 w-full min-w-0 rounded-xl border border-input bg-background px-4 py-3 text-base font-normal text-foreground focus-visible:outline-2 focus-visible:outline-primary";
const errors = {
  invalid: "Check your name, email address and message, then try again.",
  limited: "You’ve sent several messages recently. Please try again in an hour.",
  unavailable: "We couldn’t confirm delivery. Please check your connection and try again.",
};

export function Enquiry({ initialTopic }: { initialTopic?: string }) {
  const hydrated = useHydrated();
  const [topic, setTopic] = useState<Topic>(initialTopic && Object.hasOwn(topics, initialTopic) ? initialTopic as Topic : "general");
  const [messages, setMessages] = useState<Partial<Record<Topic, string>>>({});
  const [pilot, setPilot] = useState<Record<string, string>>({});
  const [status, setStatus] = useState("");
  const [title, hint] = prompts[topic];
  const busy = status === "sending";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setStatus("sending");
    try {
      const outcome = await sendEnquiry(form);
      if (outcome === "sent") {
        setMessages({});
        setPilot({});
        setStatus("sent");
      } else {
        setStatus(errors[outcome]);
      }
    } catch {
      setStatus(errors.unavailable);
    }
  }

  return (
    <section aria-labelledby="enquiry-title" className="min-w-0 rounded-3xl border bg-card p-5 shadow-[0_12px_36px_-18px_#133d3026] sm:p-8 lg:p-10">
      {status === "sent" ? (
        <div className="py-6 text-center" role="status">
          <CircleCheck aria-hidden className="mx-auto mb-5 size-12 text-primary" />
          <h2 id="enquiry-title" className="text-3xl font-semibold tracking-tight">Message received</h2>
          <p className="mx-auto mt-3 max-w-sm leading-relaxed text-muted-foreground">Thank you for contacting FarmHack AI. Our team can reply to the email address you provided.</p>
          <button onClick={() => setStatus("")} className={`${textLink} mt-5`}>Send another message <ArrowRight className="size-4" aria-hidden /></button>
        </div>
      ) : (
        <>
          <h2 id="enquiry-title" className="text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h2>
          <form method="post" className="mt-6" onSubmit={submit} aria-busy={busy}>
            <fieldset disabled={!hydrated || busy} className="min-w-0 space-y-5 text-sm font-semibold">
              <label className="block">What can we help with?
                <select name="topic" className={input} value={topic} onChange={event => {
                  setTopic(event.target.value as Topic);
                  setStatus("");
                }}>
                  {Object.entries(topics).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
              </label>
              <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                <label>Your name<input name="name" autoComplete="name" className={input} required maxLength={100} /></label>
                <label>Email address<input name="email" autoComplete="email" type="email" className={input} required maxLength={254} /></label>
                <input name="website" hidden tabIndex={-1} autoComplete="off" aria-hidden />
              </div>
              {topic === "pilot" && (
                <fieldset className="grid min-w-0 gap-4 border-t pt-4 sm:grid-cols-2">
                  <legend className="pr-3 text-muted-foreground">Group details (optional)</legend>
                  {pilotFields.map(({ key, label, placeholder }) => (
                    <label key={key}>{label}
                      <input name={key} className={input} placeholder={placeholder} maxLength={90} value={pilot[key] ?? ""}
                        onChange={event => setPilot({ ...pilot, [key]: event.target.value })} />
                    </label>
                  ))}
                </fieldset>
              )}
              <div>
                <label htmlFor="enquiry-message">Your message</label>
                <p id="message-hint" className="mt-1 font-normal leading-relaxed text-muted-foreground">{hint}</p>
                <textarea id="enquiry-message" name="message" className={`${input} min-h-32 resize-y`} required maxLength={2000}
                  aria-describedby="message-hint" value={messages[topic] ?? ""}
                  onChange={event => setMessages({ ...messages, [topic]: event.target.value })} />
              </div>
              <p className="font-normal leading-relaxed text-muted-foreground">We use these details to respond to your enquiry. <Link href="/privacy#enquiries" target="_blank" rel="noreferrer" className="font-semibold text-primary underline underline-offset-4">Privacy Policy</Link></p>
              {status && !busy && <p role="alert" className="text-destructive">{status}</p>}
              <button type="submit" className={`${action} w-full text-base disabled:opacity-60 sm:w-auto`}>
                <Send aria-hidden className="size-4" />{busy ? "Sending…" : "Send message"}
              </button>
            </fieldset>
          </form>
        </>
      )}
    </section>
  );
}
