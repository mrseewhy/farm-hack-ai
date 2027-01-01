import { sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { contactDetails } from "@/lib/contact-details";
import { db } from "@/lib/data/dal";

export const dynamic = "force-dynamic";

/** Count a tap on the public WhatsApp link, then open WhatsApp. Nothing about the person is kept. */
export async function GET(request: NextRequest) {
  const { whatsappNumber } = contactDetails();
  if (!whatsappNumber) return NextResponse.redirect(new URL("/contact", request.url), 307);
  // A browser loading ahead, or a program reading the page, is not a tap.
  const people = !/prefetch|prerender/i.test(`${request.headers.get("purpose")} ${request.headers.get("sec-purpose")}`)
    && !/bot|crawl|spider|preview/i.test(request.headers.get("user-agent") ?? "bot");
  if (people) {
    await db.execute(sql`insert into link_taps (day, link, count) values ((now() at time zone 'Africa/Lagos')::date, 'whatsapp', 1)
      on conflict (day, link) do update set count = link_taps.count + 1`).catch(() => console.error("A WhatsApp tap was not counted."));
  }
  return NextResponse.redirect(`https://wa.me/${whatsappNumber}`, { status: 307, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });
}
