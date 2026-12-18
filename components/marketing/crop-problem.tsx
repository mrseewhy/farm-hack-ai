import Link from "next/link";
import Image from "next/image";
import { ArrowRight } from "lucide-react";
import tomatoLeaf from "@/public/images/yellow-tomato-leaf.png";

export function CropProblem() {
  return (
    <section
      id="crop-problem"
      aria-labelledby="crop-problem-title"
      className="mx-auto grid max-w-7xl scroll-mt-16 items-center gap-7 px-5 py-14 sm:px-8 sm:py-20 md:grid-cols-2 md:gap-10 lg:scroll-mt-20 lg:gap-16 lg:py-24 xl:gap-24"
    >
      <Image
        src={tomatoLeaf}
        alt="A farmer holding a yellowing tomato leaf with brown spots and green veins."
        sizes="(min-width: 1280px) 560px, (min-width: 768px) 46vw, 100vw"
        className="aspect-[5/4] w-full rounded-2xl object-cover md:aspect-square xl:aspect-[5/4]"
      />
      <div className="max-w-xl">
        <h2
          id="crop-problem-title"
          className="text-[clamp(1.8125rem,9vw,2.25rem)] leading-[1.08] font-semibold tracking-[-0.045em] text-balance md:text-[clamp(2rem,4vw,3.5rem)]"
        >
          A yellow leaf doesn’t <span className="text-primary">tell the whole story.</span>
        </h2>
        <div className="mt-5 space-y-4 text-base leading-relaxed text-pretty text-muted-foreground lg:mt-6 lg:text-lg">
          <p>
            You notice yellow leaves on your tomato plants. One neighbour blames
            the heavy rain. Another says you need fertiliser. Who do you trust?
          </p>
          <p>
            Tell FarmHack AI which leaves turned yellow first and whether nearby plants look the same.
            It uses those details to suggest possible causes and what to check before you spend money on treatment.
          </p>
          <p>
            If the damage spreads, take your photos and observations to a local extension officer for a closer look.
          </p>
        </div>
        <Link
          href="/about"
          className="mt-4 inline-flex min-h-11 items-center gap-2 font-semibold text-primary underline-offset-4 hover:underline"
        >
          About FarmHack AI <ArrowRight aria-hidden className="size-4" />
        </Link>
      </div>
    </section>
  );
}
