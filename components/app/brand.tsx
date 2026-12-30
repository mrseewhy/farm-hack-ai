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
      className={`inline-flex min-h-11 max-w-full items-center bg-[url('/brand/vunata.svg')] bg-contain bg-left bg-no-repeat dark:bg-[url('/brand/vunata-dark.svg')] ${compact ? "w-30" : "w-36"}`}
    >
      <span className="sr-only">Vunata</span>
    </Link>
  );
}
