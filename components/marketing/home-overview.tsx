import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Camera, ListChecks, MessagesSquare } from "lucide-react";
import fieldVisit from "@/public/images/maize-field-visit.png";
import { CropDemo } from "./crop-demo";

const benefits = [
  { icon: Camera, title: "Start with a photo", text: "Show the damage or describe it in words." },
  { icon: MessagesSquare, title: "Use your language", text: "Ask in English, Yoruba, Hausa or Igbo." },
  { icon: ListChecks, title: "Know what to check", text: "Get possible causes and signs to look for." },
];

export function CropSupport() {
  return (
    <ul aria-label="What you can do with FarmHack AI" className="mx-auto grid max-w-7xl divide-y border-b px-5 py-2 sm:px-8 md:grid-cols-3 md:divide-x md:divide-y-0 md:py-8 lg:py-10">
      {benefits.map(({ icon: Icon, title, text }) => (
        <li key={title} className="flex gap-4 py-4 md:flex-col md:px-6 md:py-0 md:first:pl-0 md:last:pr-0 lg:flex-row xl:px-10">
          <Icon aria-hidden className="mt-1 size-8 shrink-0 text-primary" strokeWidth={1.7} />
          <div>
            <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground lg:text-base">{text}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function SampleQuestions() {
  return (
    <section aria-labelledby="example-title" className="bg-[#103b29]">
      <div className="mx-auto grid max-w-7xl items-center gap-8 px-5 py-14 sm:px-8 sm:py-20 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16 lg:py-24 xl:gap-24">
        <div className="max-w-xl text-white">
          <h2 id="example-title" className="text-[clamp(2rem,4vw,3.5rem)] leading-[1.06] font-semibold tracking-[-0.045em] text-balance">
            What would you ask <span className="text-[#adf0b8]">in your field?</span>
          </h2>
          <p className="mt-5 leading-relaxed text-pretty text-white/90 lg:text-lg">
            Holes in maize leaves, patches on cassava or wilting peppers? Pick a crop and switch languages to see how FarmHack AI responds.
          </p>
          <p className="mt-4 leading-relaxed text-white/80">You can explore every example and still ask your own first question as a guest.</p>
          <Link href="/how-it-works" className="mt-5 inline-flex min-h-11 items-center gap-2 font-semibold text-[#adf0b8] underline-offset-4 hover:underline">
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
    <section aria-labelledby="community-title" className="mx-auto grid max-w-7xl items-center gap-8 px-5 py-14 sm:px-8 sm:py-20 md:grid-cols-2 md:gap-10 lg:gap-16 lg:py-24 xl:gap-24">
      <div>
        <h2 id="community-title" className="text-[clamp(2rem,4vw,3.5rem)] leading-[1.06] font-semibold tracking-[-0.045em] text-balance">
          Bring FarmHack AI to <span className="text-primary">your farming community.</span>
        </h2>
        <p className="mt-5 leading-relaxed text-pretty text-muted-foreground lg:text-lg">
          Run a local pilot with your cooperative, extension team or farmers’ group. Choose a crop your members grow, try FarmHack AI together and tell us which advice helped in the field.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 font-semibold">
          <Link href="/partners" className="inline-flex min-h-12 items-center gap-2 rounded-[10px] bg-primary px-5 text-primary-foreground hover:bg-primary/90">
            Explore partnerships <ArrowRight aria-hidden className="size-4" />
          </Link>
          <Link href="/contact" className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline">
            Contact our team
          </Link>
        </div>
      </div>
      <Image
        src={fieldVisit}
        alt="Two people examining a maize leaf together in the field."
        sizes="(min-width: 1280px) 560px, (min-width: 768px) 46vw, 100vw"
        className="aspect-[5/4] w-full rounded-2xl object-cover md:aspect-square xl:aspect-[5/4]"
      />
    </section>
  );
}
