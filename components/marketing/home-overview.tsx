import Image from "next/image";
import Link from "next/link";
import { ArrowRight, MessagesSquare, UsersRound } from "lucide-react";
import fieldVisit from "@/public/images/maize-field-visit.png";
import { CropDemo } from "./crop-demo";
import { action, body, heading, section, textLink } from "./inner-page";

export function SampleQuestions() {
  return (
    <section id="sample-chat" aria-labelledby="example-title" className="scroll-mt-18">
      <div className={`${section} grid items-center gap-8 md:grid-cols-[0.85fr_1.15fr] lg:gap-16 xl:gap-24`}>
        <div className="max-w-xl">
          <p className="eyebrow"><MessagesSquare className="size-5" aria-hidden /> Try an example</p>
          <h2 id="example-title" className={`${heading} mt-4`}>What would you check first?</h2>
          <p className={`${body} mt-5`}>Choose a crop to see how Vunata responds to a grower’s question. Switch languages to read the same example in English, Yoruba, Hausa or Igbo.</p>
          <Link href="/how-it-works" className={`${textLink} mt-4`}>
            See how it works <ArrowRight aria-hidden className="size-4" />
          </Link>
        </div>
        <CropDemo />
      </div>
    </section>
  );
}

export function FarmingCommunities() {
  return (
    <section aria-labelledby="community-title" className={`${section} grid items-center gap-8 md:grid-cols-2 md:gap-10 lg:gap-16 xl:gap-24`}>
      <div>
        <p className="eyebrow"><UsersRound className="size-5" aria-hidden /> Pilot partners</p>
        <h2 id="community-title" className={`${heading} mt-4`}>Support growers in your community</h2>
        <p className={`${body} mt-5`}>We’re inviting cooperatives, agro-dealers and agronomists to plan a paid pilot. A local expert would review selected crop questions and follow up with growers in the field.</p>
        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
          <Link href="/partners" className={action}>Explore partnerships <ArrowRight aria-hidden className="size-4" /></Link>
          <Link href="/contact" className={textLink}>Contact our team</Link>
        </div>
      </div>
      <Image src={fieldVisit} alt="Two people examining a maize leaf together in the field."
        sizes="(min-width: 1280px) 560px, (min-width: 768px) 46vw, (min-resolution: 2.5dppx) 67vw, 100vw"
        className="aspect-[5/4] w-full rounded-[1.5rem_1.5rem_32%_1.5rem] object-cover md:aspect-square xl:aspect-[5/4]" />
    </section>
  );
}
