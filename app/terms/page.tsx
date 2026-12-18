import { sectionSpacing } from "@/components/marketing/inner-page";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PageHeader, Site } from "@/components/marketing/site";

const description = "How to use FarmHack AI, what to expect from crop assessments and how to get help.";

export const metadata = {
  title: "Terms of Use — FarmHack AI",
  description,
};

const sections = [
  {
    title: "Using FarmHack AI",
    body: "These terms apply when you use FarmHack AI as a guest or with an account. You can describe changes in your crops, share a photo and ask about possible causes. Use the service for crop questions and only share material you have permission to use.",
  },
  {
    title: "Making decisions about your crops",
    body: "FarmHack AI gives preliminary guidance based on the details you provide. Similar symptoms can have different causes, and an AI assessment can be wrong. Check important decisions with a local agricultural adviser or extension worker, especially before buying a treatment, applying chemicals or removing plants.",
  },
  {
    title: "Guest questions and accounts",
    body: "You can ask one question as a guest. People on a shared network may need to sign in first. When you sign in or create an account from the guest chat in the same browser within 24 hours, we automatically save the conversation to your account and reopen it.",
  },
  {
    title: "Your messages and photos",
    body: "Keep photos focused on the crop. Leave out faces, identity documents and other people’s private information. We use your messages and photos to generate crop guidance. Our Privacy Policy explains how we manage guest access, who processes your photos and how to manage your records.",
  },
  {
    title: "Contact and pilot enquiries",
    body: "Use the web chat for AI guidance. Messages sent to our team by email or WhatsApp are separate from your crop chat. Asking about a paid pilot starts a discussion. It does not enrol your group or create a payment commitment.",
  },
  {
    title: "Account security and fair use",
    body: "Keep your password private and sign out on shared devices. Do not access another person’s conversations, bypass usage limits or interfere with the service. If you suspect someone else has used your account, reset your password and contact us.",
  },
  {
    title: "Reporting problems",
    body: "If a reply appears inaccurate or unsafe, use the feedback controls on the reply or contact us. Include the crop, the issue and what you expected to happen. Never send a password or a password reset link.",
  },
];

export default function TermsPage() {
  return (
    <Site>
      <PageHeader title="Terms of Use" description={description} />
      <article className={`mx-auto max-w-4xl px-5 sm:px-8 ${sectionSpacing}`}>
        {sections.map(({ title, body }) => (
          <section key={title} className="border-t py-10 lg:py-12 first:border-0 first:pt-0">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h2>
            <p className="mt-3 leading-relaxed text-muted-foreground sm:text-lg">{body}</p>
          </section>
        ))}
        <div className="flex flex-wrap gap-x-8 border-t pt-5 font-semibold text-primary">
          <Link className="inline-flex min-h-11 items-center gap-2 hover:underline" href="/privacy">
            Read the Privacy Policy <ArrowRight className="size-4" aria-hidden />
          </Link>
          <Link className="inline-flex min-h-11 items-center gap-2 hover:underline" href="/contact">
            Contact FarmHack AI <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
      </article>
    </Site>
  );
}
