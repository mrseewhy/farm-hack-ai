// Make photos stored before FH-17 private, and strip their hidden details.
// Without --apply it only counts them and changes nothing.
import { config } from "dotenv";
config({ path: process.env.FARMHACK_ENV_FILE ?? ".env", quiet: true });
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}
const [{ openPhotoCount, securePhotos }, { pool }, { db, messageImages }, { v2: cloudinary }] = await Promise.all([
  import("@/lib/data/secure-photos"), import("@/lib/auth"), import("@/lib/data/dal"), import("cloudinary"), import("@/lib/media"),
]);
try {
  console.log(`Database: ${new URL(process.env.DATABASE_URL).hostname}`);
  console.log(`Openly stored photos in chats: ${await openPhotoCount()}`);
  if (process.argv.includes("--apply")) {
    const { secured, failed } = await securePhotos();
    console.log(`Made private: ${secured}. Failed and left as they were: ${failed.length}${failed.length ? ` (photo ids ${failed.join(", ")})` : ""}`);
    if (failed.length) process.exitCode = 1;
  } else {
    console.log("Nothing was changed. Add --apply to make them private.");
  }
  // Files whose chat is gone would otherwise stay open without anyone noticing.
  const known = new Set((await db.select({ id: messageImages.cloudinaryPublicId }).from(messageImages)).map(({ id }) => id));
  for (const type of ["upload", "authenticated"]) {
    const stray = [];
    let next;
    do {
      const page = await cloudinary.api.resources({ resource_type: "image", type, prefix: "farmhackai/crops/", max_results: 500, next_cursor: next });
      stray.push(...page.resources.map((file) => file.public_id).filter((id) => !known.has(id)));
      next = page.next_cursor;
    } while (next);
    console.log(`${type === "upload" ? "Open" : "Private"} files with no chat: ${stray.length}${stray.length ? `\n  ${stray.join("\n  ")}` : ""}`);
  }
} finally {
  await pool.end();
}
