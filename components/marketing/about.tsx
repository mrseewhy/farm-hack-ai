import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Languages, MessagesSquare, ScanSearch } from "lucide-react";
import farmer from "@/public/images/tomato-farmer.png";
import { NextStep, body, heading, section, subheading, textLink } from "./inner-page";

const principles = [
  {
    icon: Languages,
    title: "Start in familiar words",
    text: "“The leaves curl up by noon” is enough to start a conversation. Farmers can describe changes in English, Yoruba, Hausa or Igbo without having to name a disease.",
  },
  {
    icon: ScanSearch,
    title: "Make uncertainty visible",
    text: "We separate the signs a farmer reports from possible causes. When a photo leaves questions open, the reply should explain what to look for and when to call a local adviser.",
  },
  {
    icon: MessagesSquare,
    title: "Follow the crop over time",
    text: "With an account, farmers can revisit a conversation, add a new photo and record whether the advice helped. That history gives them something concrete to share during a field visit.",
  },
];

export function About() {
  return (
    <>
      <section className={`${section} grid items-center gap-8 md:grid-cols-2 lg:gap-16 xl:gap-24`}>
        <div>
          <p className="mb-4 text-sm font-semibold text-primary">Our story</p>
          <h2 className={heading}>The first signs are often <span className="text-primary">easy to miss.</span></h2>
          <div className={`${body} mt-5 space-y-4`}>
            <p>FarmHack AI began with a question about tomatoes. When a few leaves change colour, what can a grower check today while waiting for an extension officer to visit?</p>
            <p>For a maize grower, the first clue might be holes in a new leaf. For a cassava farmer, it might be a change in colour across one row. In each case, deciding what to do next starts with a closer look.</p>
            <p>Olusegun Adeyemi, a software engineer based in Lagos, founded FarmHack AI to put that first conversation within reach of smallholder farmers across Nigeria.</p>
          </div>
          <Link href="/how-it-works" className={`${textLink} mt-5`}>How we guide a crop question <ArrowRight aria-hidden className="size-4" /></Link>
        </div>
        <Image
          src={farmer}
          alt="A grower checking her phone among tomato plants."
          loading="eager"
          sizes="(min-width: 1280px) 1120px, (min-width: 768px) 92vw, 165vw"
          className="aspect-[5/4] w-full rounded-2xl object-cover object-[90%_center] md:aspect-[4/5] xl:aspect-square"
        />
      </section>
      <section className="bg-sidebar">
        <div className={section}>
          <h2 className={`${heading} max-w-3xl`}>What matters in the field</h2>
          <div className="mt-9 grid gap-8 md:grid-cols-3 lg:gap-14">
            {principles.map(({ icon: Icon, title, text }) => (
              <div key={title} className="border-t pt-6">
                <Icon aria-hidden strokeWidth={1.6} className="mb-5 size-8 text-primary" />
                <h3 className={subheading}>{title}</h3>
                <p className="mt-3 leading-relaxed text-pretty text-muted-foreground">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className={`${section} grid gap-8 lg:grid-cols-[0.85fr_1.15fr] lg:gap-20`}>
        <div>
          <h2 className={heading}>Where local expertise comes in</h2>
          <Link href="/partners" className={`${textLink} mt-4`}>Explore partnerships <ArrowRight aria-hidden className="size-4" /></Link>
        </div>
        <div className="space-y-8">
          <div>
            <h3 className={subheading}>What farmers can use today</h3>
            <p className={`${body} mt-3`}>FarmHack AI uses written descriptions and photos to suggest possible causes and checks. AI can be wrong. A specialist does not review every reply. For a diagnosis or a decision about treatment, speak to a qualified local professional.</p>
          </div>
          <div>
            <h3 className={subheading}>The crop health clinic we’re building</h3>
            <p className={`${body} mt-3`}>Our goal is for farmers to bring difficult cases to an agricultural professional through FarmHack AI. We’re inviting agronomists, extension workers and farmer groups to help design that service, from the first report to the follow-up visit.</p>
          </div>
        </div>
      </section>
      <NextStep title="What would make FarmHack AI more useful to you?" text="Tell us about a crop problem, a local term we missed or a question you wish the service had asked." href="/contact?topic=feedback" label="Give feedback" />
    </>
  );
}
