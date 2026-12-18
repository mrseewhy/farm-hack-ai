"use client";

import { useHydrated } from "@/lib/use-hydrated";
import { Children, isValidElement, useState, type ReactNode } from "react";
import Link from "next/link";
import { Search, X } from "lucide-react";
import { firstQuestions, QuestionList } from "./questions";

// Include link labels and inline text in search without indexing destination URLs.
function answerText(value: ReactNode): string {
  return Children.toArray(value).map(node =>
    isValidElement<{ children?: ReactNode }>(node) ? answerText(node.props.children) : String(node)
  ).join(" ");
}

export function FAQBrowser({ whatsappUrl, limit }: { whatsappUrl?: string; limit: number }) {
  const hydrated = useHydrated();
  const [search, setSearch] = useState("");
  const [topic, setTopic] = useState("All topics");
  const sections = [
    {
      name: "Getting started",
      items: [
        ...firstQuestions,
        {
          title: "What does it cost to ask a question?",
          answer: <>The web chat doesn’t ask for payment. Your usual data charges apply. We discuss costs for a <Link href="/partners">group pilot</Link> separately with the organisation sponsoring it.</>,
        },
        {
          title: "Can I use my own language?",
          answer: "Yes. Use the language selector beside the message box to choose English, Yoruba, Hausa or Igbo. You can also save your preferred language in Profile & settings. If a term is unfamiliar, describe what you see in your own words.",
        },
        {
          title: "Can I use FarmHack AI offline?",
          answer: <>You need an internet connection to send a question or get a reply. You can <Link href="/how-it-works#install">add FarmHack AI to your home screen</Link> to open it quickly when you’re back online.</>,
        },
        ...(whatsappUrl ? [{
          title: "Can I continue my website chat on WhatsApp?",
          answer: <>No. <a href={whatsappUrl}>Message the team on WhatsApp</a> for enquiries. To get an AI reply or continue a crop question, use <Link href="/chat">the web chat</Link>. Your saved messages and photos don’t transfer to WhatsApp.</>,
        }] : []),
      ],
    },
    {
      name: "Photos and replies",
      items: [
        {
          title: "Which photo should I send?",
          answer: <>Choose a close-up in daylight if the problem is on one leaf. For wilting or a change in the plant’s shape, include the whole plant. You can send a photo on its own or add details about when the change started. <Link href="/how-it-works">See a worked example</Link>.</>,
        },
        {
          title: "Why won’t my photo upload?",
          answer: "Choose a JPEG, PNG or WebP file up to 10 MB. If your phone saved a HEIC photo, export it as a JPEG first. If the upload still fails, check your connection and try a smaller copy. You can also describe the problem in words.",
        },
        {
          title: "Does an agricultural expert check every answer?",
          answer: "No. AI generates the initial assessment. The proposed pilot would test expert review of selected cases. If the damage is spreading, the cause is unclear or you’re considering a chemical treatment, speak with a qualified local agricultural professional.",
        },
        {
          title: "What does high uncertainty mean?",
          answer: "The available details leave several explanations open. Read “Things to check” and compare those questions with the plants. Even a reply marked low uncertainty can be wrong.",
        },
        {
          title: "What if my question is saved but there’s no reply?",
          answer: "If you see a message that your question is queued, the service will retry automatically. Reopen the conversation in the same browser. If a signed-in chat offers “Retry analysis”, use it to retry the saved question.",
        },
        {
          title: "How do I report an answer that concerns me?",
          answer: <>Use the feedback option below an assessment in a saved chat. For a concern that needs attention, <Link href="/contact?topic=feedback">contact the team</Link> with the crop, language and wording that worried you. Leave out names and precise farm locations.</>,
        },
      ],
    },
    {
      name: "Accounts and privacy",
      items: [
        {
          title: "Why has my guest question already been used?",
          answer: "The guest allowance is one question per public IP address. People using the same Wi-Fi or mobile network may share that address. Someone else on your network may have used the allowance, but the address alone cannot open their conversation.",
        },
        {
          title: "How do I save my guest chat?",
          answer: "Sign in or create an account from the chat in the same browser within 24 hours. We’ll automatically save the conversation to your account and reopen it so you can continue. A different device or cleared browser cookies can prevent recovery.",
        },
        {
          title: "How many questions can I ask with an account?",
          answer: <>Your account can submit up to {limit} new {limit === 1 ? "question" : "questions"} in a rolling 24-hour period. Each slot becomes available again 24 hours after use. Deleting a conversation does not reset the limit.</>,
        },
        {
          title: "Can I download or delete my conversations?",
          answer: "In Profile & settings, choose “Download my data” to export your records. To remove a conversation, use the delete option in the chat history. If photo removal fails, the conversation stays available so you can retry.",
        },
        {
          title: "What happens to my messages and photos?",
          answer: <>FarmHack AI saves crop chats and sends descriptions and photos to Gemini for analysis. Cloudinary stores crop photos. Administrators can review conversations for safety. Read our <Link href="/privacy">privacy notice</Link> for retention periods and data choices.</>,
        },
      ],
    },
    {
      name: "Partnerships",
      items: [
        {
          title: "Can our cooperative sponsor a pilot?",
          answer: <>Yes. We’re inviting organisations to discuss pilots for their members. Share the crops, area, languages and approximate group size. We’ll discuss the scope and cost before any commitment. <Link href="/partners">See how a pilot would work</Link>.</>,
        },
        {
          title: "How can I offer agricultural or language expertise?",
          answer: <>Tell us which crops, growing regions or languages you work with and what you’d like to review. <Link href="/contact?topic=expertise">Introduce yourself to the team</Link>.</>,
        },
      ],
    },
  ];

  const words = search.toLowerCase().trim().split(/\s+/);
  const results = sections
    .filter(({ name }) => topic === "All topics" || topic === name)
    .map(({ name, items }) => ({
      name,
      items: items.filter(({ title, answer }) => {
        const text = [name, title, answerText(answer)].join(" ").toLowerCase();
        return words.every(word => text.includes(word));
      }),
    }))
    .filter(({ items }) => items.length);
  const count = results.reduce((sum, group) => sum + group.items.length, 0);

  return (
    <div className="mx-auto grid max-w-7xl items-start gap-9 px-5 py-12 sm:px-8 sm:py-16 lg:grid-cols-[21rem_1fr] lg:gap-16 xl:gap-24">
      <div className="rounded-2xl border bg-sidebar p-4 sm:p-6 lg:sticky lg:top-28">
        <label htmlFor="search-help" className="font-heading text-xl font-semibold">Search the FAQs</label>
        <div className="relative mt-3">
          <Search aria-hidden className="absolute top-4 left-4 size-5 text-muted-foreground" />
          <input disabled={!hydrated} id="search-help" value={search} onChange={event => setSearch(event.target.value)}
            placeholder="Try “photo” or “guest”" className="h-13 w-full rounded-xl border bg-background px-12 focus-visible:outline-2 focus-visible:outline-primary" />
          {search && <button type="button" aria-label="Clear search" className="absolute top-1 right-1 grid size-11 place-items-center" onClick={() => setSearch("")}><X className="size-5" /></button>}
        </div>
        <div className="mt-5 flex flex-wrap gap-2 lg:flex-col" role="group" aria-label="Filter by topic">
          {["All topics", ...sections.map(s => s.name)].map(name => (
            <button type="button" disabled={!hydrated} key={name} aria-pressed={topic === name} onClick={() => setTopic(name)}
              className="min-h-11 rounded-lg border px-3 text-left text-sm font-medium hover:bg-muted aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground lg:border-transparent lg:text-base">
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className="min-w-0">
        <p role="status" className={search || topic !== "All topics" ? "mb-4 text-sm text-muted-foreground" : "sr-only"}>{count} {count === 1 ? "question" : "questions"} found</p>
        {results.map(({ name, items }) => (
          <section key={name} className="mb-12 last:mb-0">
            <h2 className="mb-5 text-3xl font-semibold tracking-tight sm:text-4xl">{name}</h2>
            <QuestionList questions={items} />
          </section>
        ))}
        {!count && (
          <div className="rounded-2xl bg-sidebar p-7">
            <h2 className="text-2xl font-semibold">Try a different search</h2>
            <p className="mt-2 leading-relaxed text-muted-foreground">Use a shorter phrase, browse all topics or <Link href="/contact" className="text-primary underline">contact the team</Link>.</p>
            <button type="button" onClick={() => { setSearch(""); setTopic("All topics"); }} className="mt-4 min-h-11 font-semibold text-primary underline">Show all questions</button>
          </div>
        )}
      </div>
    </div>
  );
}
