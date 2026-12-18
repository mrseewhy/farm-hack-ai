import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ClipboardCheck, Store, UsersRound } from "lucide-react";
import fieldVisit from "@/public/images/maize-field-visit.png";
import { NextStep, action, body, heading, section, subheading, textLink } from "./inner-page";

const roles = [
  {
    icon: UsersRound, title: "Cooperatives and grower groups",
    text: "Choose a crop and a location, invite interested members and nominate a coordinator. Your group can sponsor access or bring a local sponsor into the conversation.",
  },
  {
    icon: Store, title: "Agro-dealers and input suppliers",
    text: "Help a farmer describe the problem and submit a clear photo with permission. Keep product sales separate from the assessment so the farmer can get independent advice.",
  },
  {
    icon: ClipboardCheck, title: "Agronomists and extension workers",
    text: "Review the crop guidance and local terminology, flag gaps in the available evidence and help decide which cases require an in-person visit.",
  },
];

const stages = [
  ["Agree on a local need", "Identify the problems farmers bring to you most often. Agree on crops, languages, professional oversight, costs and how participants can opt in or withdraw."],
  ["Support the first reports", "Once the guidance and language have been reviewed, help participating farmers record what changed. We’ll work with your coordinator on intake and the route to a local adviser."],
  ["Follow up in the field", "Ask growers what they checked and what happened next. Together, review which replies helped, where a professional stepped in and what needs to change before expanding."],
];

export function Partners() {
  return (
    <>
      <section className={`${section} grid items-center gap-8 md:grid-cols-2 lg:gap-16 xl:gap-24`}>
        <div>
          <p className="mb-4 text-sm font-semibold text-primary">Local pilot programme</p>
          <h2 className={heading}>Start with the crops <span className="text-primary">your members grow.</span></h2>
          <p className={`${body} mt-5`}>A grower brings a damaged maize leaf to your cooperative. By the end of the week, three more growers have asked about the same problem. How do you record what each farmer saw and find out what helped?</p>
          <p className={`${body} mt-4`}>We’re inviting organisations in Nigeria to plan a paid pilot around the crops they know best. The aim is to help farmers document each problem, get an initial assessment and know when to involve a local professional.</p>
          <Link href="/contact?topic=pilot" className={`${action} mt-7`}>Discuss a pilot <ArrowRight aria-hidden className="size-5" /></Link>
        </div>
        <Image
          src={fieldVisit}
          loading="eager"
          alt="A grower and an agricultural adviser examining a leaf together in a maize field."
          sizes="(min-width: 1280px) 560px, (min-width: 768px) 46vw, 100vw"
          className="aspect-[5/4] w-full rounded-2xl object-cover md:aspect-[4/5] xl:aspect-square"
        />
      </section>
      <section className="bg-sidebar">
        <div className={`${section} grid gap-9 lg:grid-cols-[0.72fr_1.28fr] lg:gap-20`}>
          <div>
            <h2 className={heading}>Where you can contribute</h2>
            <p className={`${body} mt-5`}>FarmHack AI provides the chat, photo assessment and follow-up tools. Local partners bring knowledge of the crops, language and growing conditions.</p>
            <Link href="/contact?topic=expertise" className={`${textLink} mt-4`}>Offer your expertise <ArrowRight aria-hidden className="size-4" /></Link>
          </div>
          <div className="divide-y border-y">
            {roles.map(({ icon: Icon, title, text }) => (
              <div key={title} className="flex gap-4 py-6 sm:gap-6">
                <Icon className="mt-1 size-7 shrink-0 text-primary" aria-hidden strokeWidth={1.6} />
                <div>
                  <h3 className={subheading}>{title}</h3>
                  <p className="mt-2 leading-relaxed text-pretty text-muted-foreground">{text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className={section}>
        <h2 className={heading}>How a pilot would run</h2>
        <ol className="mt-9 grid gap-9 md:grid-cols-3 lg:gap-14">
          {stages.map(([title, text], i) => (
            <li key={title}>
              <div className="mb-4 flex items-center gap-5 font-heading text-3xl font-semibold text-primary" aria-hidden>0{i + 1}<span className="h-px flex-1 bg-border" /></div>
              <h3 className={subheading}>{title}</h3>
              <p className="mt-3 leading-relaxed text-pretty text-muted-foreground">{text}</p>
            </li>
          ))}
        </ol>
        <div className="mt-10 border-l-4 border-primary bg-sidebar px-5 py-6 sm:px-8">
          <h3 className={subheading}>What we’ll measure together</h3>
          <p className="mt-2 max-w-4xl leading-relaxed text-pretty text-muted-foreground">How many farmers got a useful next step? How long did it take? Which cases needed a field visit? We’ll compare those answers with follow-up reports of improvement, no change or further damage.</p>
        </div>
      </section>
      <NextStep title="Tell us about your farmer group" text="Share your location, crops and approximate number of growers. We’ll use that information to discuss scope, responsibilities and a budget with you." href="/contact?topic=pilot" label="Start a pilot enquiry" />
    </>
  );
}
