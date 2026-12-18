import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import farmer from "@/public/images/tomato-farmer.png";

const greeting = encodeURIComponent("Hello FarmHack AI, I have a question about my crops.");
const action =
  "inline-flex min-h-13 items-center justify-center gap-2 rounded-[10px] px-5 text-[0.9375rem] font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current md:px-4 lg:px-6 lg:text-base";

export function Hero({ whatsappUrl }: { whatsappUrl?: string }) {
  return (
    <section aria-labelledby="hero-title" className="relative isolate flex min-h-[75svh] flex-col overflow-hidden bg-[#102a1d] text-white">
      <div className="relative -z-10 min-h-[min(58vw,28svh)] flex-1 md:absolute md:inset-0 md:min-h-0">
        <Image
          src={farmer}
          alt="A Nigerian farmer using her phone beside ripe tomatoes growing on the vine."
          fill
          sizes="(max-width: 767px) max(100vw, 90svh), max(100vw, 165svh)"
          loading="eager"
          fetchPriority="high"
          className="object-cover object-[90%_center] md:object-[84%_top]"
        />
        <div className="absolute inset-0 bg-linear-to-t from-[#102a1d] via-[#102a1d]/0 via-35% to-transparent md:bg-linear-to-r md:from-[#081d12]/90 md:via-[#081d12]/70 md:via-40% md:to-transparent md:to-70% lg:via-33% lg:to-61%" />
      </div>
      <div className="relative mx-auto -mt-4 flex w-full max-w-7xl flex-col items-center px-5 pb-[clamp(1.25rem,calc(12svh-3.25rem),3rem)] text-center sm:px-8 md:mt-0 md:flex-1 md:items-start md:justify-center md:py-10 md:text-left lg:py-16">
        <h1 id="hero-title" className="text-[clamp(2rem,10vw,3.75rem)] leading-[1.04] font-semibold tracking-[-0.05em] md:text-[clamp(2.75rem,5.35vw,5rem)]">
          What’s happening <br />
          <span className="text-[#adf0b8]">to your crops?</span>
        </h1>
        <p className="mt-4 max-w-md text-base leading-6 md:mt-5 md:leading-relaxed text-pretty text-white/95 md:max-w-[43%] lg:mt-6 lg:text-lg xl:text-xl">
          From maize and cassava to tomatoes and peppers, get crop health guidance in English, Yoruba, Hausa or Igbo.
        </p>
        <ChatActions whatsappUrl={whatsappUrl} onPhoto />
      </div>
    </section>
  );
}

export function ChatActions({ whatsappUrl, onPhoto = false }: { whatsappUrl?: string; onPhoto?: boolean }) {
  return (
    <div className={`mt-7 flex w-full max-w-sm flex-col gap-3 min-[460px]:w-auto min-[460px]:max-w-none min-[460px]:flex-row lg:mt-9 ${onPhoto ? "md:max-lg:flex-col" : ""}`}>
      <Link href="/chat" className={`${action} ${onPhoto ? "bg-white text-[#184c33] hover:bg-[#e5f5e7]" : "bg-primary text-primary-foreground hover:bg-primary/90"}`}>
        Ask FarmHack AI <ArrowUpRight aria-hidden className="size-5" />
      </Link>
      {whatsappUrl && (
        <a
          href={`${whatsappUrl}?text=${greeting}`}
          target="_blank"
          rel="noopener noreferrer"
          className={`${action} border ${onPhoto ? "border-white/70 bg-black/15 hover:bg-white/15" : "border-primary text-primary hover:bg-muted"}`}
        >
          <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="currentColor">
            <path fillRule="evenodd" d="M12 1a11 11 0 0 0-9.56 16.44L1 23l5.69-1.43A11 11 0 1 0 12 1Zm0 2a9 9 0 1 1-4.95 16.51l-3.26.82.84-3.2A9 9 0 0 1 12 3Z" />
            <path d="M8.4 6.8c.3 0 .5.1.65.47l1 2.35c.12.3.05.52-.12.74l-.8.98c-.16.18-.12.38.02.6.94 1.52 2.02 2.46 3.62 3.14.26.12.46.08.64-.15l1.08-1.32c.18-.22.4-.25.67-.13l2.27 1.08c.3.15.38.23.36.55-.14 1.8-1.7 2.68-3.22 2.46-3.15-.47-6.1-2.99-7.65-5.65C5.99 10.42 6 8.5 7.43 7.05c.22-.22.49-.25.97-.25Z" />
          </svg>
          Chat on WhatsApp
        </a>
      )}
    </div>
  );
}
