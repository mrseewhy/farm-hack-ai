import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowUpRight, MessageCircle } from "lucide-react";
import farmer from "@/public/images/tomato-farmer.png";
import leaf from "@/public/images/yellow-tomato-leaf.png";

export function Hero() {
  return (
    <section aria-labelledby="hero-title" className="field-sky overflow-hidden">
      <div className="home-hero mx-auto grid max-w-7xl items-center px-5 sm:px-8">
        <div className="hero-copy @container relative z-10">
          <h1 id="hero-title" className="text-[clamp(1.95rem,10vw,3.5rem)] leading-[1.02] font-semibold tracking-[-0.055em] text-[#103b29] dark:text-white">
            What’s happening <br />
            <span className="text-primary">to your <span className="relative inline-block">crops?
              <svg aria-hidden viewBox="0 0 220 18" className="absolute top-[95%] left-0 w-full fill-[#ecb346] dark:fill-[#f6d47b]">
                <path d="M2 13C49 0 166-6 218 11c4 2-1 5-7 4C135 4 69 12 6 17c-6 0-7-2-4-4Z" />
              </svg>
            </span></span>
          </h1>
          <p className="mt-7 max-w-[29rem] text-base leading-relaxed text-pretty text-[#365548] sm:text-lg lg:mt-9 lg:text-xl dark:text-[#d0e4d7]">
            Describe what you see or share a photo. Explore possible causes and what to check next.
          </p>
          <ChatActions sample />
        </div>
        <div className="hero-photo relative isolate mx-auto w-full max-w-xl">
          <div aria-hidden className="absolute top-[2%] left-[6%] -z-10 aspect-square w-[29%] rounded-full bg-[#f4cc70]" />
          <div className="hero-image absolute inset-x-0 top-0 bottom-5 overflow-hidden rounded-[42%_1.5rem_1.5rem_1.5rem] md:bottom-7 md:rounded-[44%_2rem_2rem_2rem]">
            <Image src={farmer} alt="A farmer checking her phone beside tomatoes growing on the vine." fill
              sizes="(min-width: 1280px) 1140px, (min-width: 768px) 98vw, (min-resolution: 2.5dppx) 90vw, 165vw" loading="eager" fetchPriority="high"
              className="object-cover object-[94%_32%]" />
          </div>
          <Link href="/how-it-works" className="group absolute bottom-0 left-3 flex max-w-[calc(100%-1.5rem)] items-center gap-3 rounded-2xl border border-black/5 bg-card p-2.5 pr-4 shadow-[0_12px_32px_-9px_#133d3040] md:-left-5 md:max-w-full lg:-left-8 lg:gap-4 lg:p-3 lg:pr-5 dark:border-white/10">
            <Image src={leaf} alt="" sizes="72px" className="size-13 shrink-0 rounded-xl object-cover lg:size-17" />
            <span>
              <span className="block text-xs font-semibold text-primary">Sample question</span>
              <span className="mt-1 block max-w-48 text-sm leading-tight font-semibold text-balance lg:text-base">Why are my tomato leaves turning yellow?</span>
            </span>
            <ArrowUpRight className="size-5 shrink-0 text-primary transition-transform motion-safe:group-hover:-translate-y-1" aria-hidden />
          </Link>
        </div>
      </div>
    </section>
  );
}

export function ChatActions({ sample = false, whatsappUrl }: { sample?: boolean; whatsappUrl?: string }) {
  return (
    <div className="mt-6 lg:mt-8">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-sm min-[350px]:gap-x-4 min-[400px]:gap-x-5 lg:gap-x-6 lg:text-base">
        <Link href="/chat" aria-label="Ask Vunata" className="inline-flex min-h-13 items-center justify-center gap-1.5 rounded-xl bg-primary px-2 min-[350px]:gap-2 min-[350px]:px-3 sm:px-5 font-semibold text-primary-foreground transition-colors hover:bg-primary/90 lg:px-6">
          {sample ? (
            <>
              <span className="@[350px]:hidden">Ask AI</span>
              <span className="hidden @[350px]:inline">Ask Vunata</span>
            </>
          ) : "Ask Vunata"}
          <ArrowUpRight aria-hidden className="size-5" />
        </Link>
        {sample && (
          <a href="#sample-chat" className="inline-flex min-h-11 items-center gap-1 font-semibold text-primary underline-offset-4 hover:underline">
            See a sample <ArrowDown aria-hidden className="hidden size-4 min-[350px]:block" />
          </a>
        )}
        {whatsappUrl && (
          <span>
            <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary underline-offset-4 hover:underline">
              <MessageCircle aria-hidden className="size-5" /> Message the team on WhatsApp
            </a>
            <span className="block text-sm text-muted-foreground">A person replies when they can. There are no AI answers there.</span>
          </span>
        )}
      </div>
    </div>
  );
}
