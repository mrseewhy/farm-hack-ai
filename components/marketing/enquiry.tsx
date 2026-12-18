"use client";

import { useHydrated } from "@/lib/use-hydrated";
import { useState } from "react";
import { ArrowUpRight, Copy, Mail, MessageCircle } from "lucide-react";
import { action, textLink } from "./inner-page";

const topics = [
  {
    id: "general", label: "General enquiry", title: "Message the team",
    hint: "Tell us what you’d like to know about FarmHack AI and how we can help.",
    example: "I’d like to get in touch about…",
  },
  {
    id: "support", label: "Technical support", title: "Get help with the service",
    hint: "Include your device, browser, what you tried and any error you saw. Leave out passwords and verification codes.",
    example: "I’m using Chrome on Android. When I try to add a photo…",
  },
  {
    id: "pilot", label: "Partnerships", title: "Discuss a pilot",
    hint: "What problem do growers bring to you most often? Include the languages they prefer.",
    example: "Our cooperative grows maize and cassava. We’d like to discuss…",
  },
  {
    id: "expertise", label: "Expert review", title: "Offer your expertise",
    hint: "Tell us about your experience, the regions, crops or languages you work with and the kind of review you can offer.",
    example: "I work with growers in…",
  },
  {
    id: "feedback", label: "Feedback on the service", title: "Share your feedback",
    hint: "Tell us what helped or what felt unclear. For concerns about a reply, include the crop, language and the wording you want us to review.",
    example: "I asked about my crop in Yoruba and noticed…",
  },
  {
    id: "privacy", label: "Privacy and data", title: "Ask about your data",
    hint: "Describe your question about access, storage or deletion. There’s no need to send account documents, photos or a copy of your chat.",
    example: "I have a question about my saved conversations…",
  },
];

const pilotFields = [
  { key: "organisation", label: "Organisation or group", placeholder: "Cooperative name" },
  { key: "area", label: "Region and country", placeholder: "Oyo, Nigeria" },
  { key: "crops", label: "Crops grown", placeholder: "Maize and cassava" },
  { key: "size", label: "Approximate group size", placeholder: "About 30 growers" },
  { key: "contact", label: "How should we reply?", placeholder: "Email or phone number" },
];

export function Enquiry({ initialTopic, email, whatsappUrl }: {
  initialTopic?: string;
  email?: string;
  whatsappUrl?: string;
}) {
  const hydrated = useHydrated();
  const [selected, setSelected] = useState(initialTopic);
  const topic = topics.find(item => item.id === selected) ?? topics[0];
  const [messages, setMessages] = useState<Record<string, string>>({});
  const message = messages[topic.id] ?? "";
  const [status, setStatus] = useState("");
  const [pilot, setPilot] = useState<Record<string, string>>({});
  const details = topic.id === "pilot" ? pilotFields.flatMap(({ key, label }) => {
    const value = pilot[key]?.trim();
    return value ? [`${label} — ${value}`] : [];
  }) : [];
  const draft = ["Hello FarmHack AI,", topic.label, details.join("\n"), message.trim()].filter(Boolean).join("\n\n");
  const input = "mt-2 w-full min-w-0 rounded-xl border bg-background px-4 py-3 text-base focus-visible:outline-2 focus-visible:outline-primary";

  return (
    <section aria-labelledby="enquiry-title" className="min-w-0 rounded-3xl border bg-sidebar p-5 shadow-[0_12px_36px_-18px_#133d3026] sm:p-8 lg:p-10">
      <h2 id="enquiry-title" className="text-3xl font-semibold tracking-tight sm:text-4xl">{topic.title}</h2>
      <form method="post" className="mt-6 space-y-5" onSubmit={async event => {
        event.preventDefault();
        if (!message.trim()) {
          setStatus("Please write a message before continuing.");
          return;
        }
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        const via = submitter?.getAttribute("value");
        if (via === "copy") {
          try {
            await navigator.clipboard.writeText(draft);
            setStatus("Copied. Paste your message into your preferred app.");
          } catch {
            setStatus("Select your message above and copy it manually.");
          }
        } else if (via === "email" && email) {
          window.location.href = `mailto:${email}?subject=${encodeURIComponent("FarmHack AI — " + topic.label)}&body=${encodeURIComponent(draft)}`;
        } else if (via === "whatsapp" && whatsappUrl) {
          window.open(`${whatsappUrl}?text=${encodeURIComponent(draft)}`, "_blank", "noopener,noreferrer");
        }
      }}>
        <div>
          <label htmlFor="enquiry-topic" className="font-semibold">What can we help with?</label>
          <select disabled={!hydrated} id="enquiry-topic" className={input} value={topic.id} onChange={event => {
            setSelected(event.target.value);
            setStatus("");
          }}>
            {topics.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </div>
        {topic.id === "pilot" && (
          <fieldset className="grid min-w-0 gap-4 border-y py-5 sm:grid-cols-2">
            <legend className="sr-only">Pilot details</legend>
            <p className="text-sm text-muted-foreground sm:col-span-2">Tell us about your group. Fill in what you know.</p>
            {pilotFields.map(({ key, label, placeholder }) => (
              <label key={key} className="text-sm font-semibold last:sm:col-span-2">
                {label}
                <input disabled={!hydrated} className={`${input} font-normal`} placeholder={placeholder} maxLength={90}
                  value={pilot[key] ?? ""} onChange={event => {
                    setPilot({ ...pilot, [key]: event.target.value });
                    setStatus("");
                  }} />
              </label>
            ))}
          </fieldset>
        )}
        <div>
          <label htmlFor="enquiry-message" className="font-semibold">Your message</label>
          <p id="message-hint" className="mt-1 text-sm leading-relaxed text-muted-foreground">{topic.hint}</p>
          <textarea disabled={!hydrated} id="enquiry-message" className={`${input} min-h-36 resize-y`} required maxLength={800}
            aria-describedby="message-hint" value={message} placeholder={topic.example} onChange={event => {
              setMessages({ ...messages, [topic.id]: event.target.value });
              setStatus("");
            }} />
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">{email || whatsappUrl
          ? "Opening a draft shares its contents with your chosen app. Review the message there before sending it to our team."
          : "Direct enquiries are currently unavailable. Copy your draft to keep it for later."}</p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          {whatsappUrl && <button disabled={!hydrated} type="submit" value="whatsapp" className={`${action} max-sm:w-full max-sm:px-2`}>
            <MessageCircle aria-hidden className="size-5 shrink-0" />Open WhatsApp <ArrowUpRight aria-hidden className="size-4 shrink-0" />
          </button>}
          {email && <button disabled={!hydrated} type="submit" value="email" className={whatsappUrl ? textLink : action}>
            <Mail aria-hidden className="size-5" />Open email
          </button>}
          <button disabled={!hydrated} type="submit" value="copy" className={email || whatsappUrl ? textLink : action}><Copy aria-hidden className="size-4" />Copy draft</button>
        </div>
        <p role="status" className="text-sm font-medium text-primary empty:hidden">{status}</p>
      </form>
    </section>
  );
}
