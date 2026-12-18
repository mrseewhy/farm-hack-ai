/** The ridge falls to the left so the illustration meets the copy without a faded edge. */
function FieldIllustration() {
  return (
    <svg viewBox="0 0 760 300" aria-hidden className="pointer-events-none absolute right-0 bottom-0 -z-10 w-full max-w-[31rem] md:w-[54%] md:max-w-[56rem]" fill="none">
      <circle cx="501" cy="140" r="93" fill="#f6d679" opacity=".32" />
      <circle cx="501" cy="140" r="71" fill="#f3c259" />
      <g stroke="#37684b" className="dark:stroke-[#9dc89b]" strokeWidth="3" strokeLinecap="round">
        <path d="M315 94q11-2 18 8 3-10 16-13m-56 28q8-1 12 5 3-7 10-8m50-51q8 0 12 6 4-8 13-8" />
      </g>
      <path d="M10 300Q232 195 342 199T566 160Q665 126 760 155V300Z" fill="#bfd6ac" className="dark:fill-[#587c5b]" />
      <path d="M85 300Q239 170 409 190T760 206V300Z" fill="#8eb981" className="dark:fill-[#3d714f]" />
      <g fill="#326846">
        <path d="M304 209v-45l34-23 35 23v45h-25v-25h-17v25zm42-68h57l36 22h-59zm34 28h59v38h-59z" />
        <path d="M281 222v-39c-27-9-13-57 2-58 16 0 30 48 5 58v39zm-28 8v-28c-20-3-12-42 3-42s23 39 3 42v28z"/>
      </g>
      <path d="M0 300Q201 161 435 222Q600 123 760 175V300Z" fill="#508958" />
      <path d="M130 300Q440 170 760 237V300Z" fill="#9ab86d" className="dark:fill-[#599060]" />
      <path d="M356 300Q560 197 760 195V300Z" fill="#226744" />
      <path d="M451 300Q566 229 760 202M541 300Q630 232 760 213M642 300Q688 249 760 227M728 300Q743 273 760 262" stroke="#80ae62" strokeWidth="5" />
      <path d="M0 300Q211 170 490 274T760 266V300Z" fill="#235638" />
      <path d="M78 300Q239 213 418 252M165 300Q292 228 445 261M260 300Q342 247 466 268" stroke="#619558" strokeWidth="4" />
      <g fill="#123d2b">
        <path d="M274 300Q535 236 760 272V300Z"/>
        <path d="M642 272l5-117q-45 5-47-22-33-8-14-38 0-26 29-26 14-33 52-13 36-7 43 24 37 17 10 49 0 28-61 26l5 117z"/>
        <path d="M729 277l3-83c-45-1-48-35-29-46 8-23 37-27 51-11l6 2v47l-18 8 5 83z"/>
      </g>
      <path d="M653 209l-1-107m0 53-29-36m30 21 24-31" stroke="#487952" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

export function PageHeader({ title, description }: { title: string; description: string }) {
  return (
    <header className="relative isolate overflow-hidden field-sky">
      <FieldIllustration />
      <div className="mx-auto max-w-7xl px-5 pt-16 pb-[clamp(9rem,40vw,13rem)] sm:px-8 sm:pt-20 md:py-24 lg:py-28">
        <h1 className="text-[clamp(2.4rem,5vw,4.25rem)] leading-[1.04] font-semibold tracking-[-0.045em] text-balance text-[#103b29] md:max-w-[55%] dark:text-white">
          {title}
        </h1>
        <p className="mt-5 max-w-xl leading-relaxed text-pretty text-[#375445] md:w-[46%] lg:text-xl dark:text-[#d4e9dc]">{description}</p>
      </div>
    </header>
  );
}
