"use server";

import { headers } from "next/headers";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { isTeam, staffReady } from "@/lib/roles";
import { deleteStoredImage } from "@/lib/media";
import { db } from "@/lib/data/dal";
import { activityEvents } from "@/lib/data/dal/schema";
import { createInvitation, createRecovery, renewInvitation } from "@/lib/data/invitations";

const details = z.object({
  name: z.string().trim().min(1).max(90).refine(v => ![...v].some(c => c.charCodeAt(0) < 32)),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  role: z.enum(["farmer","reviewer","manager","admin"]),
});
const request = z.object({
  directory: z.enum(["farmers","admins"]),
  action: z.enum(["invite","renew","cancel","edit","ban","unban","delete","recover"]),
  id: z.string().max(150).optional(),
  version: z.string().max(32).optional(),
  confirmation: z.string().max(254).optional(),
});
const denied = { error:"You don’t have permission to change this account." };
const stale = { error:"This account changed. Refresh the page and try again." };

type Result = {error:string} | {success:true; invitation?:{token:string; code:string}};
type Person = {id:string; name:string; email:string; role:"farmer"|"reviewer"|"manager"|"admin"; twoFactorEnabled:boolean; banned:boolean; version:string};

export async function manageAccount(form: FormData): Promise<Result> {
  const session = await auth.api.getSession({headers:await headers()});
  if (!session || !staffReady(session.user) || !(form instanceof FormData)) return denied;
  const input = Object.fromEntries(form);
  const parsed = request.safeParse(input);
  if (!parsed.success) return denied;
  const {action, directory, id, version, confirmation} = parsed.data;
  const staff = directory === "admins";
  if (staff && session.user.role !== "admin") return denied;
  const values = action === "invite" || action === "edit" ? details.safeParse(input).data : undefined;
  if ((action === "invite" || action === "edit") && !values) return {error:"Enter a valid name, email address and role."};
  if (values && isTeam(values.role) !== staff) return denied;
  if (action !== "invite" && (!id || id === session.user.id || !version)) return denied;

  try {
    return await db.transaction(async (tx): Promise<Result> => {
      // Serialize staff changes. Re-read both roles under lock so a stale
      // browser or a forged directory cannot turn farmer access into staff access.
      if (staff) await tx.execute(sql`select pg_advisory_xact_lock(832005110)`);
      const [actor] = (await tx.execute<Person>(sql`
        SELECT id, role, "twoFactorEnabled" FROM "user" WHERE id=${session.user.id} AND NOT banned
        AND EXISTS (SELECT 1 FROM "session" WHERE id=${session.session.id}
          AND "userId"=${session.user.id} AND "expiresAt">now()) FOR UPDATE
      `)).rows;
      if (!actor || !staffReady(actor) || (staff && actor.role !== "admin")) return denied;
      let target = id!;
      let invitation: {token:string; code:string} | undefined;
      if (action === "invite" && values) {
        const created = await createInvitation(tx, actor.id, values);
        if ("error" in created) return {error:created.error!};
        target = created.id;
        invitation = {token:created.token, code:created.code};
      } else if (action === "renew" || action === "cancel") {
        const [waiting] = (await tx.execute<Person>(sql`
          SELECT role,xmin::text AS version FROM account_invitations WHERE id=${target} FOR UPDATE
        `)).rows;
        if (!waiting || waiting.version !== version) return stale;
        if (isTeam(waiting.role) !== staff) return denied;
        if (action === "renew") {
          const {token, code} = await renewInvitation(tx, actor.id, target);
          invitation = {token, code};
        } else await tx.execute(sql`DELETE FROM account_invitations WHERE id=${target}`);
      } else {
        const [member] = (await tx.execute<Person>(sql`
          SELECT id,name,email,role,banned,xmin::text AS version FROM "user" WHERE id=${target} FOR UPDATE
        `)).rows;
        if (!member || (staff ? !isTeam(member.role) : member.role !== "farmer")) return denied;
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
        } else if (action === "recover") {
          // Farmers reset a password by email. This is for a lost second step.
          if (!staff) return denied;
          if (member.banned) return {error:"Lift the ban before resetting this sign-in."};
          const {token, code} = await createRecovery(tx, actor.id, member);
          invitation = {token, code};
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
        if (action !== "recover" && (action !== "edit" || values?.email !== member.email || values?.role !== member.role)) {
          await tx.execute(sql`DELETE FROM "session" WHERE "userId"=${target}`);
          await tx.execute(sql`DELETE FROM verification WHERE identifier LIKE 'reset-password:%' AND value=${target}`);
          // A reset link was made for the account as it was.
          await tx.execute(sql`DELETE FROM account_invitations WHERE id=${target}`);
        }
      }
      await tx.insert(activityEvents).values({
        userId:actor.id, role:actor.role, subjectId:target,
        action:action === "cancel" ? "cancel_invite" : (action === "renew" ? "invite" : action) + (staff ? "_staff" : "_farmer"),
      });
      return {success:true,invitation};
    });
  } catch (error) {
    // Never log a query or its parameters here. It may include an invitation secret.
    const cause = error instanceof Error ? error.cause : null;
    if (cause && typeof cause === "object" && "code" in cause && cause.code === "23505") {
      return {error:"That email is already registered."};
    }
    return {error:"The account change could not be completed. Please try again."};
  }
}
