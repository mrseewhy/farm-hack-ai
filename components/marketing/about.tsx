import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Languages, MessagesSquare, ScanSearch } from "lucide-react";
import farmer from "@/public/images/tomato-farmer.png";
import { NextStep, body, heading, section, subheading, textLink } from "./inner-page";

const principles = [
  {
    icon: Languages,
    title: "Use your own words",
    text: "“The leaves curl up by noon” is enough to start a conversation. Farmers can describe changes in English, Yoruba, Hausa or Igbo without having to name a disease.",
  },
  {
    icon: ScanSearch,
    title: "Understand the limits",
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
          <p className="eyebrow mb-4">Our story</p>
          <h2 className={heading}>It started with <span className="text-primary">tomato growers</span></h2>
          <div className={`${body} mt-5 space-y-4`}>
            <p>When a row of tomatoes starts to wilt, what can a grower check while waiting for an extension officer to visit?</p>
            <p>Olusegun Adeyemi, a software engineer in Lagos, built the first version of Vunata for tomato growers. Growers can now ask about maize, cassava, peppers, yams, tomatoes and other crops in four languages.</p>
            <p>Our next step is to test a local crop health clinic with farmer groups, agronomists and extension officers.</p>
          </div>
          <Link href="/how-it-works" className={`${textLink} mt-5`}>Follow a sample question <ArrowRight aria-hidden className="size-4" /></Link>
        </div>
        <Image
          src={farmer}
          alt="A grower checking her phone among tomato plants."
          loading="eager"
          sizes="(min-width: 1280px) 1120px, (min-width: 768px) 92vw, (min-resolution: 2.5dppx) 90vw, 165vw"
          className="aspect-[5/4] w-full rounded-[40%_1.5rem_1.5rem_1.5rem] object-cover object-[94%_center] md:aspect-[4/5] xl:aspect-square"
        />
      </section>
      <section className="bg-sidebar">
        <div className={section}>
          <h2 className={`${heading} max-w-3xl`}>How we help growers</h2>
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
            <p className={`${body} mt-3`}>Vunata uses your description and photos to suggest possible causes and checks. For a diagnosis, ask a qualified professional to examine your plants.</p>
          </div>
          <div>
            <h3 className={subheading}>What we want to test in a pilot</h3>
            <p className={`${body} mt-3`}>Could a local agronomist use a farmer’s photos and notes to decide when a visit is needed? We’re looking for partners to test that idea and follow up with growers to see what changed.</p>
          </div>
        </div>
      </section>
      <NextStep title="What have you noticed in the field?" text="Start with the part of the plant that looks different. A photo can help, but a description is enough to begin." href="/chat" label="Ask Vunata" />
    </>
  );
}
