import { Farmland } from "./farmland";

export function PageHeader({ title, description }: { title: string; description: string }) {
  return (
    <header className="relative isolate overflow-hidden bg-[#e9f3e4] dark:bg-[#123526]">
      <div className="absolute inset-x-0 bottom-0 -z-10 md:left-1/2 md:mask-l-from-70% md:mask-l-to-100%">
        <Farmland />
      </div>
      <div className="mx-auto max-w-7xl px-5 pt-10 pb-28 sm:px-8 sm:pb-36 md:py-14 lg:py-18">
        <h1 className="text-[clamp(2.4rem,5vw,4.25rem)] leading-[1.04] font-semibold tracking-[-0.045em] text-balance text-[#103b29] md:max-w-[55%] dark:text-white">
          {title}
        </h1>
        <p className="mt-4 max-w-xl leading-relaxed text-pretty text-[#375445] md:w-1/2 lg:text-lg dark:text-[#d4e9dc]">{description}</p>
      </div>
    </header>
  );
}
