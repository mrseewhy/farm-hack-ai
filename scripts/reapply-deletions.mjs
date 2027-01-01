// After restoring a backup: delete again what people deleted since it was made.
// Follow docs/data-recovery.md. Shows what it would do unless --apply is given.
import { createInterface } from "node:readline/promises";
import { Pool } from "pg";

const { LAST_DATABASE_URL: last, RESTORED_DATABASE_URL: restored } = process.env;
const where = (url) => { const { hostname, pathname } = new URL(url); return hostname.replace("-pooler", "") + pathname; };
if (!last || !restored || where(last) === where(restored)) {
  console.error("Set LAST_DATABASE_URL (the database that was in use) and RESTORED_DATABASE_URL (the restored copy). They must be different.");
  process.exit(1);
}
process.env.DATABASE_URL = restored;
const apply = process.argv.includes("--apply");
const { reapplyDeletions } = await import("@/lib/data/reapply-deletions");
const pools = [last, restored].map((connectionString) => new Pool({ connectionString }));
try {
  console.log(`Reading from:  ${where(last)}\nChanging:      ${where(restored)}`);
  if (apply) {
    const ask = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await ask.question("This permanently deletes records in the restored copy. Type its database name to continue: ");
    ask.close();
    if (answer.trim() !== new URL(restored).pathname.slice(1)) throw new Error("The name did not match. Nothing was changed.");
  }
  const { chatsToCheck, ...done } = await reapplyDeletions(...pools, { apply });
  console.table(done);
  if (chatsToCheck.length) console.log(`${chatsToCheck.length} chats are in the backup but not in the last database, and nobody asked for them to be deleted. They are old chats removed by the daily cleanup, or what you are restoring. Row numbers: ${chatsToCheck.slice(0, 50).join(", ")}`);
  console.log(apply ? "Done. The hourly job deletes the photo files." : "Nothing was changed. Run again with --apply when this looks right.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await Promise.all(pools.map((pool) => pool.end()));
}
