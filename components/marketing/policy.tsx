import { section } from "./inner-page";

type PolicySection = { title: string; body: string; id: string };

export function Policy({ title, sections, children, date }: {
  title: string;
  sections: PolicySection[];
  children: React.ReactNode;
  date?: React.ReactNode;
}) {
  return (
    <div className={`${section} grid items-start gap-10 lg:grid-cols-[20rem_1fr] lg:gap-20 xl:gap-28`}>
      <nav aria-label={title} className="rounded-3xl border bg-sidebar p-5 sm:p-7 lg:sticky lg:top-28">
        <p className="font-heading text-xl font-semibold tracking-tight">{title}</p>
        {date}
        <ol className="mt-4 border-t pt-3">
          {sections.map(({ id, title }, i) => (
            <li key={id}>
              <a href={`#${id}`} className="flex min-h-11 items-baseline gap-3 py-2.5 text-[0.9375rem] leading-6 font-medium hover:text-primary hover:underline">
                <span aria-hidden className="text-xs font-semibold text-primary tabular-nums">{String(i + 1).padStart(2, "0")}</span>{title}
              </a>
            </li>
          ))}
        </ol>
      </nav>
      <article className="max-w-[46rem]">
        {sections.map(({ id, title, body }) => (
          <section id={id} key={id} className="scroll-mt-24 border-b py-10 first:pt-0 lg:py-12">
            <h2 className="text-2xl font-semibold tracking-tight text-[#103b29] sm:text-3xl dark:text-white">{title}</h2>
            <p className="mt-4 text-base leading-[1.75] text-pretty text-muted-foreground sm:text-lg">{body}</p>
          </section>
        ))}
        <div className="flex flex-wrap items-center gap-x-8 gap-y-2 pt-7 font-semibold text-primary">{children}</div>
      </article>
    </div>
  );
}
