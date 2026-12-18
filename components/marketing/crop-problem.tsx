import Link from "next/link";
import Image from "next/image";
import { ArrowRight, Camera, ScanSearch, MessagesSquare, Smartphone } from "lucide-react";
import tomatoLeaf from "@/public/images/yellow-tomato-leaf.png";
import { heading, section } from "./inner-page";

const steps = [
  { icon: Camera, title: "Describe what changed", text: "Tell us which leaves turned yellow first and when it started. A clear photo helps, but you can also use words alone." },
  { icon: ScanSearch, title: "Check the reply against your plants", text: "AI suggests possible causes. It can be wrong. If the damage spreads or you’re considering treatment, ask a local extension officer to inspect the crop." },
  { icon: MessagesSquare, title: "Come back with an update", text: "Sign in from your guest chat in the same browser within 24 hours to save it. Then add a new photo or describe what happened next." },
];

export function CropProblem() {
  return (
    <section id="crop-problem" aria-labelledby="crop-problem-title" className="bg-[#103b29] text-white">
      <div className={`${section} grid items-center gap-9 md:grid-cols-[0.9fr_1.1fr] lg:gap-16 xl:gap-24`}>
        <Image src={tomatoLeaf} alt="A farmer holding a yellowing tomato leaf with brown spots and green veins."
          sizes="(min-width: 1280px) 520px, (min-width: 768px) 46vw, 100vw"
          className="aspect-[5/3] w-full rounded-[1.5rem_32%_1.5rem_1.5rem] object-cover md:aspect-[4/5] md:h-full md:max-h-[36rem]" />
        <div>
          <h2 id="crop-problem-title" className={heading}>A yellow leaf doesn’t <span className="text-[#c9ed9f]">tell the whole story.</span></h2>
          <ol className="mt-7 space-y-6">
            {steps.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-4">
                <Icon aria-hidden strokeWidth={1.7} className="mt-0.5 size-6 shrink-0 text-[#f4ce73]" />
                <div>
                  <h3 className="text-lg font-semibold">{title}</h3>
                  <p className="mt-1 leading-relaxed text-pretty text-[#dbebdf]">{text}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-6 flex flex-wrap gap-x-7 border-t border-white/20 pt-4 font-semibold text-[#c9ed9f] [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center [&_a]:gap-2 [&_a:hover]:underline">
            <Link href="/how-it-works#install"><Smartphone aria-hidden className="size-5" />Add to home screen</Link>
            <Link href="/about">About FarmHack AI <ArrowRight aria-hidden className="size-4" /></Link>
          </div>
        </div>
      </div>
    </section>
  );
}
