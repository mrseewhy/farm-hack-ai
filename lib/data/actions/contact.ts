"use server";

import { auth } from "@/lib/auth";
import { createHmac } from "node:crypto";
import { recordActivity } from "@/lib/data/activity";
import { headers } from "next/headers";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { topics } from "@/lib/enquiries";
import { guestIp } from "@/lib/guest-ip";
import { db } from "@/lib/data/dal";
import { enquiries } from "@/lib/data/dal/schema";

const singleLine = (value: string) => !value.includes("\n") && !value.includes("\r") && !value.includes("\0");
const detail = z.string().trim().max(90).refine(singleLine).optional();
const schema = z.object({
  topic: z.enum(Object.keys(topics) as (keyof typeof topics)[]),
  name: z.string().trim().min(1).max(100).refine(singleLine),
  email: z.string().trim().max(254).pipe(z.email()),
  message: z.string().trim().min(1).max(2000).refine(value => !value.includes("\0")),
  organisation: detail, area: detail, crops: detail, groupSize: detail,
  website: z.literal("").optional(),
});

export async function sendEnquiry(form: FormData): Promise<"invalid" | "limited" | "unavailable" | "sent"> {
  if (!(form instanceof FormData)) return "invalid";
  const result = schema.safeParse(Object.fromEntries(form));
  if (!result.success) return "invalid";
  const { name, topic, email, message, organisation, area, crops, groupSize } = result.data;
  const fields = topic === "pilot" ? { organisation, area, crops, groupSize } : {};
  const ip = guestIp(await headers());
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!ip || !secret) return "unavailable";
  const rateKey = createHmac("sha256", secret).update("contact:" + ip).digest("hex");
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    return await db.transaction(async tx => {
      // Serialise concurrent submissions from this sender without retaining a raw address.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${rateKey}, 1))`);
      const [recent] = await tx.select({
        count: sql<number>`count(*)::int`,
        duplicate: sql<boolean>`bool_or(${enquiries.createdAt} > now() - interval '2 minutes'
          and ${enquiries.email} = ${email} and ${enquiries.topic} = ${topic}
          and ${enquiries.message} = ${message} and ${enquiries.name} = ${name}
          and coalesce(${enquiries.organisation}, '') = ${fields.organisation ?? ""}
          and coalesce(${enquiries.area}, '') = ${fields.area ?? ""}
          and coalesce(${enquiries.crops}, '') = ${fields.crops ?? ""}
          and coalesce(${enquiries.groupSize}, '') = ${fields.groupSize ?? ""})`,
      }).from(enquiries).where(and(eq(enquiries.rateKey, rateKey),
        sql`${enquiries.createdAt} > now() - interval '1 hour'`));
      if (recent.duplicate) return "sent";
      if (recent.count >= 10) return "limited";
      const [saved] = await tx.insert(enquiries).values({ name, email, topic, message, rateKey, ...fields })
        .returning({ id: enquiries.id });
      if (session) await recordActivity(tx, session.user.id, "enquiry_sent", saved.id);
      return "sent";
    });
  } catch {
    // Never log the submission or the database error containing query parameters.
    return "unavailable";
  }
}
