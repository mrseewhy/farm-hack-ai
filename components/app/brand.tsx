import Link from "next/link";

export function Brand({
  href = "/chat",
  compact = false,
}: {
  href?: string;
  compact?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`inline-flex min-h-11 max-w-full items-center bg-[url('/brand/farmhack.svg')] bg-contain bg-left bg-no-repeat dark:bg-[url('/brand/farmhack-dark.svg')] ${compact ? "w-42" : "w-49"}`}
    >
      <span className="sr-only">FarmHack AI</span>
    </Link>
  );
}
