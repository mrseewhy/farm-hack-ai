// Opt-in seed for the curated source-backed guidance collection.
//
// The prototype has no qualified agricultural expert, so this collection is
// deliberately *source-backed*: paraphrased from the cited UC IPM guidelines.
// The script refuses to publish anything that fails the provenance gate in
// `lib/guidance.ts` (publisher, title, and resolvable URL required).
//
// Usage (run from the repo root):
//   node --env-file-if-exists=.env --experimental-strip-types scripts/seed-guidance.mjs
//   node --env-file-if-exists=.env --experimental-strip-types scripts/seed-guidance.mjs --publish
//
// Setup only adds missing drafts. Explicit publication can also promote a
// matching, unreviewed draft without rewriting editorial content.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";

import { normalizeCrop } from "../lib/crops.ts";
import { validatePublication, normalizeProvenance } from "../lib/guidance.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const collectionPath = path.resolve(here, "../content/guidance/uc-ipm-tomato.json");

/** Join an array field into the single text column the schema uses. */
function joined(value) {
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim()).filter(Boolean).join("\n");
  }
  return String(value ?? "").trim();
}

// The caller owns the transaction, including the lock acquired below.
export async function seedGuidance(client, { publish = false } = {}) {
  const raw = JSON.parse(await readFile(collectionPath, "utf8"));
  const articles = Array.isArray(raw.articles) ? raw.articles : [];
  if (articles.length === 0) {
    throw new Error(`No articles found in ${collectionPath}`);
  }

  const prepared = articles.map((a) => ({
    crop: normalizeCrop(a.crop ?? "tomato"),
    problem: String(a.problem ?? "").trim(),
    signs: joined(a.signs),
    distinguishingQuestions: joined(a.distinguishingQuestions),
    approvedActions: joined(a.approvedActions),
    version: a.version ?? "1.0",
    provenance: normalizeProvenance(a.provenance ?? raw.provenance),
    sourcePublisher: a.sourcePublisher ?? raw.publisher ?? null,
    sourceTitle: a.sourceTitle ?? null,
    sourceUrl: a.sourceUrl ?? null,
    sourceLicense: a.sourceLicense ?? raw.license ?? null,
    sourceAccessedAt: a.sourceAccessedAt ?? raw.accessedAt ?? null,
  }));

  // Pre-flight the provenance gate so a bad collection can never be published.
  if (publish) {
    for (const a of prepared) {
      const errors = validatePublication(a, process.env.REQUIRE_EXPERT_GUIDANCE === "1");
      if (errors.length > 0) {
        throw new Error(`Refusing to publish "${a.problem}": ${errors.join(" ")}`);
      }
    }
  }

  // Serialize setup processes even when no row exists yet to lock.
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('farmhack:seed-guidance', 0))");
  const counts = { inserted: 0, promoted: 0, preserved: 0 };
  for (const a of prepared) {
    const content = [
      a.signs, a.distinguishingQuestions, a.approvedActions, a.provenance,
      a.sourcePublisher, a.sourceTitle, a.sourceUrl, a.sourceLicense, a.sourceAccessedAt,
    ];
    // Share the editor's lock, so setup and staff cannot race for a revision.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [`guidance:${a.crop}:${a.problem.toLowerCase()}`]);
    const existing = await client.query(
      `SELECT id, version, revision, status FROM knowledge_articles
       WHERE crop = $1 AND lower(problem) = lower($2) ORDER BY revision DESC`,
      [a.crop, a.problem]
    );
    const isNew = existing.rowCount === 0;
    // A later collection version becomes a draft for staff to compare. It never
    // replaces published guidance or someone's open draft by itself.
    const isUpdate = !isNew && !existing.rows.some((row) =>
      row.version === a.version || row.status === "draft" || row.status === "in_review");
    if (isNew || isUpdate) {
      await client.query(
        `INSERT INTO knowledge_articles
           (crop, problem, version, signs, distinguishing_questions, approved_actions,
            provenance, source_publisher, source_title, source_url, source_license,
            source_accessed_at, status, revision)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [a.crop, a.problem, a.version, ...content, publish && isNew ? "published" : "draft",
          isNew ? 1 : existing.rows[0].revision + 1]
      );
      counts.inserted++;
      continue;
    }
    // Never choose between conflicting revisions or publish editorial changes.
    if (publish && existing.rowCount === 1 && a.provenance === "source_backed") {
      const result = await client.query(
        `UPDATE knowledge_articles SET status = 'published', updated_at = now()
         WHERE id = $1 AND status = 'draft' AND reviewer IS NULL AND reviewed_at IS NULL
           AND signs = $2 AND distinguishing_questions = $3 AND approved_actions = $4
           AND provenance = $5
           AND source_publisher IS NOT DISTINCT FROM $6
           AND source_title IS NOT DISTINCT FROM $7
           AND source_url IS NOT DISTINCT FROM $8
           AND source_license IS NOT DISTINCT FROM $9
           AND source_accessed_at IS NOT DISTINCT FROM $10::timestamp`,
        [existing.rows[0].id, ...content]
      );
      if (result.rowCount === 1) {
        counts.promoted++;
        continue;
      }
    }
    counts.preserved++;
  }
  return counts;
}

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("BEGIN");
    const counts = await seedGuidance(client, { publish: process.argv.includes("--publish") });
    await client.query("COMMIT");
    console.log(
      `Guidance seed complete: ${counts.inserted} inserted, ${counts.promoted} drafts published, ${counts.preserved} preserved.`
    );
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error("Guidance seed failed:", error.message);
    process.exitCode = 1;
  });
}
