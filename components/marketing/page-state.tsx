import Link from "next/link";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { CompactLayout } from "./compact-layout";
import { Farmland } from "./farmland";
import { action, textLink } from "./inner-page";

export function PageState({ retry }: { retry?: () => void }) {
  return (
    <CompactLayout>
      <main id="main" className="field-sky flex flex-1 flex-col justify-between text-center">
        <div className="mx-auto my-auto max-w-2xl px-5 pt-24 pb-10">
          {!retry && <p className="mb-4 font-semibold text-primary">404</p>}
          <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-6xl">{retry ? "This page couldn’t load" : "Page not found"}</h1>
          <p className="mx-auto mt-5 max-w-md leading-relaxed text-pretty text-muted-foreground sm:text-lg">{retry ? "Please try again. If the problem continues, let our team know which page you were visiting." : "The link may be out of date. Check the address or head back to FarmHack AI."}</p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-x-7 gap-y-3">
            {retry ? <button className={action} onClick={retry}><RefreshCw className="size-4" aria-hidden />Try again</button>
              : <Link className={action} href="/"><ArrowLeft className="size-4" aria-hidden />Back to home</Link>}
            <Link className={textLink} href={retry ? "/contact?topic=support" : "/faqs"}>{retry ? "Contact support" : "Browse FAQs"}</Link>
          </div>
        </div>
        <Farmland />
      </main>
    </CompactLayout>
  );
}
