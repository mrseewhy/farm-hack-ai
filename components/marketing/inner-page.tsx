import Link from "next/link";
import { ArrowRight } from "lucide-react";

export const frame = "mx-auto max-w-7xl px-5 sm:px-8";
export const section = frame + " py-14 sm:py-18 lg:py-22";
export const heading = "text-[clamp(2rem,3.7vw,3.25rem)] leading-[1.08] font-semibold tracking-[-0.045em] text-balance";
export const subheading = "font-heading text-xl leading-tight font-semibold tracking-tight sm:text-2xl";
export const body = "leading-relaxed text-pretty text-muted-foreground lg:text-lg";
export const action = "inline-flex min-h-12 items-center justify-center gap-2 rounded-[10px] bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary/90";
export const textLink = "inline-flex min-h-11 items-center gap-2 font-semibold text-primary underline-offset-4 hover:underline";

export function NextStep({ title, text, href, label }: {
  title: string;
  text: string;
  href: string;
  label: string;
}) {
  return (
    <section className="bg-[#103b29] text-white">
      <div className={`${frame} flex flex-col items-start gap-6 py-12 sm:py-16 md:flex-row md:items-center md:justify-between md:gap-12`}>
        <div className="max-w-2xl">
          <h2 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{title}</h2>
          <p className="mt-3 leading-relaxed text-pretty text-white/85 sm:text-lg">{text}</p>
        </div>
        <Link href={href} className="inline-flex min-h-12 shrink-0 items-center justify-center gap-3 rounded-[10px] bg-white px-5 font-semibold text-[#103b29] hover:bg-[#e5f5e7]">
          {label} <ArrowRight className="size-5" aria-hidden />
        </Link>
      </div>
    </section>
  );
}
