// Last resort: the only administrator has lost their phone and recovery codes.
// Whoever can reach the database makes a reset link and code. It uses the same
// path as Reset sign-in on the Admins page and is recorded in the activity log.
import { config } from "dotenv";
config({ path: process.env.FARMHACK_ENV_FILE ?? ".env", quiet: true });

const email = process.argv[2]?.trim().toLowerCase();
if (!process.env.DATABASE_URL || !email) {
  console.error("Usage: npm run auth:recover-admin -- admin@example.com (with DATABASE_URL configured)");
  process.exit(1);
}
const [{ db }, { pool }, { createRecovery }, { sql }] = await Promise.all([
  import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/data/invitations"), import("drizzle-orm"),
]);
try {
  const made = await db.transaction(async (tx) => {
    const { rows: [admin] } = await tx.execute(sql`
      select id, name, email, role from "user" where lower(email) = ${email} and role = 'admin' and not banned for update`);
    if (!admin) return null;
    await tx.execute(sql`insert into activity_events (user_id, role, action, subject_id) values (${admin.id}, 'admin', 'recover_staff', ${admin.id})`);
    return createRecovery(tx, admin.id, admin);
  });
  if (!made) {
    console.error("No active administrator has that email address. Nothing was changed.");
    process.exitCode = 1;
  } else {
    console.log(`Database: ${new URL(process.env.DATABASE_URL).hostname}`);
    console.log(`Link: ${process.env.BETTER_AUTH_URL ?? "http://localhost:3000"}/join?token=${made.token}`);
    console.log(`Code: ${made.code}`);
    console.log("They have been signed out. The link works once, for 7 days. Confirm who they are before giving them the code.");
  }
} finally {
  await pool.end();
}
