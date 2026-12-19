"use server";

import { randomBytes, randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { hashPassword } from "better-auth/crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { isStaff } from "@/lib/roles";
import { deleteStoredImage } from "@/lib/media";
import { db } from "@/lib/data/dal";
import { activityEvents } from "@/lib/data/dal/schema";

const details = z.object({
  name: z.string().trim().min(1).max(90).refine(v => ![...v].some(c => c.charCodeAt(0) < 32)),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  role: z.enum(["farmer","manager","admin"]),
});
const request = z.object({
  directory: z.enum(["farmers","admins"]),
  action: z.enum(["create","edit","ban","unban","delete"]),
  id: z.string().max(150).optional(),
  version: z.string().max(32).optional(),
  confirmation: z.string().max(254).optional(),
});
const denied = { error:"You don’t have permission to change this account." };
const stale = { error:"This account changed. Refresh the page and try again." };

type Result = {error:string} | {success:true; password?:string};
type Person = {id:string; email:string; role:string; banned:boolean; version:string};

export async function manageAccount(form: FormData): Promise<Result> {
  const session = await auth.api.getSession({headers:await headers()});
  if (!session || !isStaff(session.user.role) || !(form instanceof FormData)) return denied;
  const input = Object.fromEntries(form);
  const parsed = request.safeParse(input);
  if (!parsed.success) return denied;
  const {action, directory, id, version, confirmation} = parsed.data;
  const staff = directory === "admins";
  if (staff && session.user.role !== "admin") return denied;
  const values = action === "create" || action === "edit" ? details.safeParse(input).data : undefined;
  if ((action === "create" || action === "edit") && !values) return {error:"Enter a valid name, email address and role."};
  if (values && isStaff(values.role) !== staff) return denied;
  if (action !== "create" && (!id || id === session.user.id || !version)) return denied;

  try {
    const password = action === "create" ? randomBytes(18).toString("base64url") : undefined;
    const hash = password ? await hashPassword(password) : null;
    return await db.transaction(async (tx): Promise<Result> => {
      // Serialize staff changes. Re-read both roles under lock so a stale
      // browser or a forged directory cannot turn farmer access into staff access.
      if (staff) await tx.execute(sql`select pg_advisory_xact_lock(832005110)`);
      const [actor] = (await tx.execute<Person>(sql`
        SELECT id, role FROM "user" WHERE id=${session.user.id} AND NOT banned
        AND EXISTS (SELECT 1 FROM "session" WHERE id=${session.session.id}
          AND "userId"=${session.user.id} AND "expiresAt">now()) FOR UPDATE
      `)).rows;
      if (!actor || !isStaff(actor.role) || (staff && actor.role !== "admin")) return denied;
      const target = action === "create" ? randomUUID() : id!;
      if (action === "create" && values && hash) {
        await tx.execute(sql`
          INSERT INTO "user"(id,name,email,role,"preferredLanguage","emailVerified","createdAt","updatedAt")
          VALUES (${target},${values.name},${values.email},${values.role},'English',false,now(),now())
        `);
        await tx.execute(sql`
          INSERT INTO "account"(id,"accountId","providerId","userId",password,"createdAt","updatedAt")
          VALUES (${randomUUID()},${target},'credential',${target},${hash},now(),now())
        `);
      } else {
        const [member] = (await tx.execute<Person>(sql`
          SELECT id,email,role,banned,xmin::text AS version FROM "user" WHERE id=${target} FOR UPDATE
        `)).rows;
        if (!member || (staff ? !isStaff(member.role) : member.role !== "farmer")) return denied;
        if (member.version !== version) return stale;
        // An active admin cannot target themselves. Any action affecting
        // another admin therefore always leaves at least one active admin.
        if (action === "edit" && values) {
          await tx.execute(sql`
            UPDATE "user" SET name=${values.name}, email=${values.email}, role=${values.role},
              "emailVerified"=CASE WHEN email=${values.email} THEN "emailVerified" ELSE false END,
              "updatedAt"=now() WHERE id=${target}
          `);
        } else if (action === "ban" || action === "unban") {
          if (member.banned === (action === "ban")) return stale;
          await tx.execute(sql`UPDATE "user" SET banned=${action === "ban"}, "updatedAt"=now() WHERE id=${target}`);
        } else if (action === "delete") {
          if (confirmation !== member.email) return {error:"Enter the account email to confirm deletion."};
          const photos = await tx.execute<{publicId:string}>(sql`
            SELECT i.cloudinary_public_id AS "publicId" FROM message_images i
            JOIN messages m ON m.id=i.message_id JOIN conversations c ON c.id=m.conversation_id
            WHERE c.user_id=${target} FOR UPDATE OF c,m,i
          `);
          for (const image of photos.rows) await deleteStoredImage(image.publicId);
          await tx.execute(sql`DELETE FROM conversations WHERE user_id=${target}`);
          await tx.execute(sql`DELETE FROM assessment_usage WHERE user_id=${target}`);
          await tx.execute(sql`DELETE FROM user_consents WHERE user_id=${target}`);
          await tx.execute(sql`DELETE FROM "user" WHERE id=${target}`);
        } else return denied;
        if (action !== "edit" || values?.email !== member.email || values?.role !== member.role) {
          await tx.execute(sql`DELETE FROM "session" WHERE "userId"=${target}`);
          await tx.execute(sql`DELETE FROM verification WHERE identifier LIKE 'reset-password:%' AND value=${target}`);
        }
      }
      await tx.insert(activityEvents).values({
        userId:actor.id, role:actor.role, subjectId:target,
        action:action + (staff ? "_staff" : "_farmer"),
      });
      return {success:true,password};
    });
  } catch (error) {
    // Never log a query or its parameters here. It may include a credential hash.
    const cause = error instanceof Error ? error.cause : null;
    if (cause && typeof cause === "object" && "code" in cause && cause.code === "23505") {
      return {error:"That email is already registered."};
    }
    return {error:"The account change could not be completed. Please try again."};
  }
}
