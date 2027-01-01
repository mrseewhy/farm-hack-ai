import { Policy } from "@/components/marketing/policy";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PageHeader, Site } from "@/components/marketing/site";

const description = "How to use Vunata, what to expect from crop assessments and how to get help.";

export const metadata = {
  title: "Terms of Use | Vunata",
  description,
};

const sections = [
  {
    id: "use",
    title: "Using Vunata",
    body: "These terms apply when you use Vunata as a guest or with an account. You can describe changes in your crops, share a photo and ask about possible causes. Use the service for crop questions and only share material you have permission to use.",
  },
  {
    id: "decisions",
    title: "Making decisions about your crops",
    body: "Vunata gives preliminary guidance based on the details you provide. Similar symptoms can have different causes, and an AI assessment can be wrong. Check important decisions with a local agricultural adviser or extension worker, especially before buying a treatment, applying chemicals or removing plants.",
  },
  {
    id: "accounts",
    title: "Guest questions and accounts",
    body: "You can ask one question every 24 hours as a guest. We also limit how many guest questions come from one internet connection and in total, so you may need to sign in first. When you sign in or create an account from the guest chat in the same browser within 24 hours, we automatically save the conversation to your account and reopen it.",
  },
  {
    id: "photos",
    title: "Your messages and photos",
    body: "Keep photos focused on the crop. Leave out faces, identity documents and other people’s private information. We use your messages and photos to generate crop guidance. Our Privacy Policy explains how we manage guest access, who processes your photos and how to manage your records.",
  },
  {
    id: "enquiries",
    title: "Contact and pilot enquiries",
    body: "Use the web chat for AI guidance. The Contact form sends your message and contact details to our team separately from your crop chat. Asking about a paid pilot starts a discussion. It does not enrol your group or create a payment commitment.",
  },
  {
    id: "security",
    title: "Account security and fair use",
    body: "Keep your password private and sign out on shared devices. Do not access another person’s conversations, bypass usage limits or interfere with the service. If you suspect someone else has used your account, change your password in Profile & settings and contact us.",
  },
  {
    id: "reporting",
    title: "Reporting problems",
    body: "If a reply appears inaccurate or unsafe, choose Report a concern below the reply or contact us. Include the crop, the issue and what you expected to happen. Never send a password or a password reset link.",
  },
];

export default function TermsPage() {
  return (
    <Site>
      <PageHeader title="Terms of Use" description={description} />
      <Policy title="Terms of Use" sections={sections}>
        <Link className="inline-flex min-h-11 items-center gap-2 hover:underline" href="/privacy">
          Read the Privacy Policy <ArrowRight className="size-4" aria-hidden />
        </Link>
        <Link className="inline-flex min-h-11 items-center gap-2 hover:underline" href="/contact">
          Contact Vunata <ArrowRight className="size-4" aria-hidden />
        </Link>
      </Policy>
    </Site>
  );
}
