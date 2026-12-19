import { LoaderCircle } from "lucide-react";
import { Farmland } from "@/components/marketing/farmland";

export default function DashboardLoading() {
  return (
    <div className="space-y-6">
      <div className="field-sky relative isolate overflow-hidden rounded-3xl px-5 pt-10 pb-24 sm:px-8 sm:py-16">
        <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 sm:left-1/2 sm:mask-l-from-75% sm:mask-l-to-100% [&_svg]:min-w-[125%] max-sm:[&_svg]:max-h-16">
          <Farmland />
        </div>
        <p role="status" className="flex items-center gap-3 text-lg font-semibold tracking-tight text-[#103b29] dark:text-white">
          <LoaderCircle aria-hidden className="size-6 motion-safe:animate-spin" />
          Loading dashboard…
        </p>
      </div>
      <div aria-hidden className="space-y-6 motion-safe:animate-pulse">
        <div className="grid grid-cols-2 gap-6 rounded-3xl border bg-card p-6 md:grid-cols-4">
          {[0, 1, 2, 3].map(i => (
            <div key={i} className="space-y-3">
              <div className="h-3 w-3/4 rounded-full bg-muted" />
              <div className="h-7 w-12 rounded-lg bg-muted" />
            </div>
          ))}
        </div>
        <div className="h-16 rounded-3xl border bg-card" />
        <div className="divide-y rounded-3xl border bg-card px-6">
          {[0, 1, 2].map(i => (
            <div key={i} className="space-y-3 py-6">
              <div className="h-4 w-1/3 rounded-full bg-muted" />
              <div className="h-3 w-2/3 rounded-full bg-muted" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
