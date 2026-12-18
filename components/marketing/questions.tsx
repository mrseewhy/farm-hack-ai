import Link from "next/link";
import { ArrowRight, Plus } from "lucide-react";

const firstQuestions = [
  {
    title: "Which crops can I ask about?",
    answer: "You can ask about maize, cassava, pepper, yam, tomatoes and other crops. If your crop isn’t listed in the chat, choose “Other / not sure” and type its name. Our reference library currently covers tomatoes. For other crops, AI relies on your description, any photo you send and its general knowledge.",
  },
  {
    title: "Do I need an account?",
    answer: <>You can <Link href="/chat">ask one crop question</Link> without an account. The limit is one question per public IP address, so people on a shared network may share it. Sign in from the same chat within 24 hours to save it and ask follow-up questions.</>,
  },
  {
    title: "Can I ask a question without a photo?",
    answer: "Yes. Describe the part of the plant that looks different, how long it has looked that way and whether nearby plants are affected. If you have a photo, you can add it to your message.",
  },
];

export function QuestionList({ questions }: { questions: { title: string; answer: React.ReactNode }[] }) {
  return (
    <div className="border-t">
      {questions.map(({ title, answer }) => (
        <details key={title} className="group border-b">
          <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 py-5 font-heading text-lg leading-tight font-semibold tracking-tight hover:text-primary sm:text-xl [&::-webkit-details-marker]:hidden">
            {title}
            <Plus aria-hidden className="size-5 shrink-0 text-primary group-open:rotate-45" />
          </summary>
          <div className="max-w-prose pb-6 leading-relaxed text-muted-foreground sm:pr-8 [&_a]:font-medium [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-4">
            {answer}
          </div>
        </details>
      ))}
    </div>
  );
}

export function Questions() {
  return (
    <section id="common-questions" aria-labelledby="faq-title" className="bg-sidebar">
      <div className="mx-auto grid max-w-7xl gap-7 px-5 py-14 sm:px-8 sm:py-20 lg:grid-cols-[2fr_3fr] lg:gap-16 lg:py-24">
        <div>
          <h2 id="faq-title" className="max-w-md text-[clamp(2rem,3.7vw,3.25rem)] leading-[1.08] font-semibold tracking-[-0.045em] text-balance">Frequently asked questions</h2>
          <Link href="/faqs" className="mt-4 inline-flex min-h-11 items-center gap-2 font-semibold text-primary underline-offset-4 hover:underline">
            View all FAQs <ArrowRight aria-hidden className="size-4" />
          </Link>
        </div>
        <QuestionList questions={firstQuestions} />
      </div>
    </section>
  );
}

export { firstQuestions };
