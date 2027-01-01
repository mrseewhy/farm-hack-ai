import Link from "next/link";
import { ArrowRight, ArrowUpRight, Mail, MessageCircle } from "lucide-react";
import { Site, PageHeader, contactDetails } from "@/components/marketing/site";
import { Enquiry } from "@/components/marketing/enquiry";
import { action, body, heading, section, subheading, textLink } from "@/components/marketing/inner-page";

const description = "Get help with your account, talk to us about a local pilot or share feedback on Vunata.";
export const metadata = { title: "Contact | Vunata", description };

export default async function ContactPage({ searchParams }: PageProps<"/contact">) {
  const { topic } = await searchParams;
  const initialTopic = typeof topic === "string" ? topic : undefined;
  const { whatsappUrl, email } = contactDetails();

  return (
    <Site>
      <PageHeader title="Contact" description={description} />
      <div className={`${section} grid items-start gap-10 lg:grid-cols-[0.82fr_1.18fr] lg:gap-16 xl:gap-24`}>
        <section className={initialTopic ? "max-lg:order-last lg:sticky lg:top-32" : "lg:sticky lg:top-32"}>
          <h2 className={heading}>How can <span className="text-primary">we help?</span></h2>
          <p className={`${body} mt-5`}>Send a message directly to the Vunata team. Please leave out passwords, verification codes and exact farm locations.</p>
          {(whatsappUrl || email) && <div className="my-8 divide-y border-y">
            {whatsappUrl && (
              <a href={whatsappUrl} className="flex items-center gap-3 py-5 font-semibold text-primary underline-offset-4 hover:underline">
                <MessageCircle className="size-6 shrink-0" aria-hidden /><span>Message the team on WhatsApp <span className="block text-sm font-normal text-muted-foreground">A person replies when they can. There are no AI answers there.</span></span><ArrowUpRight className="ml-auto size-5 shrink-0" aria-hidden />
              </a>
            )}
            {email && (
              <a href={`mailto:${email}`} className="flex items-center gap-3 py-5 font-semibold text-primary underline-offset-4 hover:underline">
                <Mail className="size-6 shrink-0" aria-hidden /><span className="min-w-0 wrap-anywhere">{email}</span><ArrowUpRight className="ml-auto size-5 shrink-0" aria-hidden />
              </a>
            )}
          </div>}
          <h3 className={`${subheading} mt-8`}>Need help with a crop?</h3>
          <p className="mt-3 leading-relaxed text-pretty text-muted-foreground">For an AI assessment, open the crop chat. Describe what has changed and add a photo if you have one.</p>
          <Link href="/chat" className={`${action} mt-5`}>Ask Vunata <ArrowUpRight className="size-5" aria-hidden /></Link>
        </section>
        <Enquiry key={initialTopic} initialTopic={initialTopic} />
      </div>
      <section className="bg-sidebar">
        <div className={section}>
          <h2 className={heading}>Find the right help</h2>
          <div className="mt-8 grid gap-8 md:grid-cols-3 lg:gap-14">
            {[
              ["Account and upload help", "Check how to keep a guest chat, change your language or fix a failed upload.", "/faqs", "Browse FAQs"],
              ["Partnerships", "See how cooperatives, agro-dealers and agricultural professionals can take part.", "/partners", "Explore partnerships"],
              ["Privacy and data", "Find out what we save, how long we keep it and how to download your records.", "/privacy", "Read our privacy notice"],
            ].map(([title, text, href, label]) => (
              <div key={title} className="flex flex-col items-start border-t pt-5">
                <h3 className={subheading}>{title}</h3>
                <p className="mt-3 mb-2 flex-1 leading-relaxed text-pretty text-muted-foreground">{text}</p>
                <Link href={href} className={textLink}>{label} <ArrowRight aria-hidden className="size-4" /></Link>
              </div>
            ))}
          </div>
        </div>
      </section>
    </Site>
  );
}
