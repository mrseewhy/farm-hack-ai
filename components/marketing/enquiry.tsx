"use client";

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
    hint: "Include your organisation, location, crops, preferred languages and roughly how many farmers would take part.",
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

export function Enquiry({ initialTopic, email, whatsappUrl }: {
  initialTopic?: string;
  email?: string;
  whatsappUrl?: string;
}) {
  const [selected, setSelected] = useState(initialTopic);
  const topic = topics.find(item => item.id === selected) ?? topics[0];
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState("");
  const draft = `Hello FarmHack AI,\n\n${topic.label}\n\n${message.trim()}`;
  const input = "mt-2 w-full min-w-0 rounded-xl border bg-background px-4 py-3 text-base focus-visible:outline-2 focus-visible:outline-primary";

  return (
    <section aria-labelledby="enquiry-title" className="min-w-0 rounded-2xl border bg-sidebar p-5 sm:p-8 lg:p-10">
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
          <select id="enquiry-topic" className={input} value={topic.id} onChange={event => {
            setSelected(event.target.value);
            setStatus("");
          }}>
            {topics.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="enquiry-message" className="font-semibold">Your message</label>
          <p id="message-hint" className="mt-1 text-sm leading-relaxed text-muted-foreground">{topic.hint}</p>
          <textarea id="enquiry-message" className={`${input} min-h-36 resize-y`} required maxLength={800}
            aria-describedby="message-hint" value={message} placeholder={topic.example} onChange={event => {
              setMessage(event.target.value);
              setStatus("");
            }} />
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">{email || whatsappUrl
          ? "Choose an app below to review and send your message. FarmHack AI won’t receive it until you send it there."
          : "Direct enquiries are currently unavailable. Copy your draft to keep it for later."}</p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          {whatsappUrl && <button type="submit" value="whatsapp" className={`${action} max-sm:w-full max-sm:px-2`}>
            <MessageCircle aria-hidden className="size-5 shrink-0" />Open WhatsApp <ArrowUpRight aria-hidden className="size-4 shrink-0" />
          </button>}
          {email && <button type="submit" value="email" className={whatsappUrl ? textLink : action}>
            <Mail aria-hidden className="size-5" />Open email
          </button>}
          <button type="submit" value="copy" className={textLink}><Copy aria-hidden className="size-4" />Copy</button>
        </div>
        <p role="status" className="text-sm font-medium text-primary empty:hidden">{status}</p>
      </form>
    </section>
  );
}
