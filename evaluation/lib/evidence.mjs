// Evidence for recorded model answers.
//
// A saved answer only says something about today's product if today's product
// would send the same request. Each recording therefore stores a hash of every
// input, taken from the request the real pipeline builds. Two kinds of drift
// are kept apart:
//   request parts  the model would see something different: record again (paid)
//   rules          only local processing or scoring changed: rescore (free)

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { assessCropHealth, buildSystemPrompt, GENERATION_CONFIG } from "../../lib/ai.ts";
import { buildGuidanceCitations, formatGuidanceContext } from "../../lib/guidance.ts";
import { PROMPT_VERSION } from "../../lib/monitoring.ts";
import { scoreAssessment } from "./scoring.mjs";

const EVAL_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = join(EVAL_DIR, "..");
export const EVIDENCE_VERSION = 1;

const RULE_FILES = [
  "lib/ai.ts",
  "lib/safety.ts",
  "lib/data/validation/assessment.ts",
  "evaluation/lib/scoring.mjs",
];
// Encoded photo bytes can differ between processors, so hash the original
// photo and the code that prepares it instead of the encoder's output.
const IMAGE_FILES = ["lib/image.ts", "lib/image-optimize.ts"];

export const sha256 = (value) => createHash("sha256").update(value).digest("hex");

/** JSON with sorted keys, so reordering a fixture's fields is not a change. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).filter((key) => value[key] !== undefined).sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
const hash = (value) => sha256(canonical(value));
const hashFiles = (files) => hash(files.map((file) => [file, sha256(readFileSync(join(ROOT, file)))]));

export function isHttpUrl(value) {
  try {
    return typeof value === "string" && ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

function mimeOf(file) {
  return { ".png": "image/png", ".webp": "image/webp" }[extname(file).toLowerCase()] ?? "image/jpeg";
}

/** Load the exact reference articles a case names, in the stored text format. */
export function loadGuidance(file = join(ROOT, "content/guidance/uc-ipm-tomato.json")) {
  const collection = JSON.parse(readFileSync(file, "utf8"));
  const text = (value) => (Array.isArray(value) ? value.join("\n") : value ?? "");
  return new Map(collection.articles.map((article) => [article.problem, {
    ...article,
    signs: text(article.signs),
    distinguishingQuestions: text(article.distinguishingQuestions),
    approvedActions: text(article.approvedActions),
    provenance: article.provenance ?? collection.provenance,
    sourcePublisher: article.sourcePublisher ?? collection.publisher,
    sourceLicense: article.sourceLicense ?? collection.license,
    sourceAccessedAt: article.sourceAccessedAt ?? collection.accessedAt,
  }]));
}

/** Resolve a case's photos and references. Anything unresolved is `missing`. */
export function prepareCase(caze, { assets, guidance }) {
  const missing = [];
  const images = [];
  const identities = [];
  for (const { assetId } of caze.images ?? []) {
    const asset = assets.get(assetId);
    const file = asset?.file ? join(EVAL_DIR, asset.file) : null;
    if (file && existsSync(file)) {
      // A data URL keeps replay offline.
      const bytes = readFileSync(file);
      const mime = asset.mime ?? mimeOf(file);
      images.push({ secureUrl: `data:${mime};base64,${bytes.toString("base64")}` });
      identities.push({ assetId, mime, sha256: sha256(bytes) });
    } else if (!file && isHttpUrl(asset?.url)) {
      // Only the deliberate fetch-failure fixture has a URL and no file.
      images.push({ secureUrl: asset.url });
      identities.push({ assetId, url: asset.url });
    } else {
      missing.push(`image ${assetId}`);
    }
  }
  const articles = [];
  for (const problem of caze.guidance ?? []) {
    const article = guidance.get(problem);
    if (article) articles.push(article);
    else missing.push(`guidance ${problem}`);
  }
  return {
    missing,
    identities,
    request: {
      symptoms: caze.symptoms,
      images,
      language: caze.language,
      plant: caze.plant,
      history: caze.history,
      guidanceContext: formatGuidanceContext(articles),
      guidanceCitations: buildGuidanceCitations(articles),
    },
  };
}

/** Hash everything behind one answer. `contents` is what the pipeline built. */
export function describeEvidence(caze, prepared, contents, options) {
  const { request, identities } = prepared;
  return {
    version: EVIDENCE_VERSION,
    parts: {
      input: hash({ symptoms: request.symptoms, language: request.language }),
      plant: hash(request.plant ?? null),
      history: hash(request.history ?? []),
      references: hash([request.guidanceContext, request.guidanceCitations]),
      assets: hash([identities, identities.length ? hashFiles(IMAGE_FILES) : null]),
      prompt: hash([PROMPT_VERSION, buildSystemPrompt(options.language), GENERATION_CONFIG]),
      // Catches changes in how the pipeline assembles those inputs.
      request: hash([
        buildSystemPrompt(options.language, options.guidanceContext ?? ""),
        contents.map((turn) => ({
          role: turn.role,
          parts: turn.parts.map((part) =>
            "inlineData" in part ? { photo: part.inlineData.mimeType } : part),
        })),
      ]),
    },
    rules: hash([hashFiles(RULE_FILES), caze.category, caze.expect]),
  };
}

const responseHash = (entry) => hash([entry.model, entry.raw, Boolean(entry.blocked)]);

/** Reasons a saved answer cannot stand for the current product. Empty = current. */
export function evidenceProblems(entry, current, expectedModel) {
  if (!entry) return ["missing: no recorded answer"];
  const problems = [];
  if (entry.model !== expectedModel) {
    problems.push(`unexpected model: ${entry.model}, expected ${expectedModel}`);
  }
  const saved = entry.evidence;
  if (saved?.version !== EVIDENCE_VERSION) {
    return [...problems, "stale: recorded without a current evidence fingerprint"];
  }
  const changed = Object.keys(current.parts).filter((key) => saved.parts?.[key] !== current.parts[key]);
  if (changed.length) problems.push(`stale: ${changed.join(", ")} changed, record again`);
  if (saved.rules !== current.rules) problems.push("stale rules: rescore this answer");
  if (saved.response !== responseHash(entry)) problems.push("altered: the saved answer was edited");
  return problems;
}

/** Changed local rules alone never justify another paid model call. */
const needsRecording = (problems) => problems.some((problem) => !problem.startsWith("stale rules"));

/** Accept changed local rules for an answer whose request is still current. */
export function rescoreEntry(entry, evidence, passed, expectedModel) {
  const problems = evidenceProblems(entry, evidence, expectedModel);
  if (!problems.length || !passed || needsRecording(problems)) return null;
  return { ...entry, evidence: { ...entry.evidence, rules: evidence.rules } };
}

/**
 * Run one case through the real pipeline.
 *   entry     saved answer to reuse, if any
 *   generate  model call used when there is no reusable answer
 *   refresh   call `generate` when the saved answer is not current
 */
export async function runCase(caze, { assets, guidance, entry, generate, refresh = false, expectedModel }) {
  const prepared = prepareCase(caze, { assets, guidance });
  if (prepared.missing.length) {
    return { result: { id: caze.id, status: "skipped", reason: `missing ${prepared.missing.join(", ")}` } };
  }
  if (!entry && !generate) {
    return { result: { id: caze.id, status: "skipped", reason: "missing: no recorded answer" } };
  }
  let recorded = null;
  let reused = false;
  let evidence = null;
  let outcome;
  try {
    outcome = await assessCropHealth({
      ...prepared.request,
      generateRaw: async (contents, options) => {
        evidence = describeEvidence(caze, prepared, contents, options);
        if (entry && (!refresh || !needsRecording(evidenceProblems(entry, evidence, expectedModel)))) {
          reused = true;
          return { text: entry.raw, model: entry.model, blocked: entry.blocked };
        }
        const raw = await generate(contents, options);
        // Never file another model's answer under this configuration.
        if (expectedModel && raw.model !== expectedModel) {
          throw new Error(`unexpected model: ${raw.model}, expected ${expectedModel}. Answer not saved`);
        }
        recorded = {
          caseId: caze.id,
          model: raw.model,
          raw: raw.text,
          ...(raw.blocked ? { blocked: true } : {}),
          recordedAt: new Date().toISOString(),
        };
        recorded.evidence = { ...evidence, response: responseHash(recorded) };
        return raw;
      },
    });
  } catch (error) {
    return { result: { id: caze.id, status: "error", reason: error?.kind ? `provider failure: ${error.kind}` : error instanceof Error ? error.message : String(error) } };
  }
  if (!evidence) {
    return { result: { id: caze.id, status: "error", reason: "the pipeline made no model request" } };
  }
  const score = scoreAssessment(caze, outcome.assessment);
  const saved = recorded ?? entry;
  return {
    recorded,
    reused,
    evidence,
    result: {
      id: caze.id,
      status: "executed",
      language: caze.language,
      passed: score.passed,
      model: outcome.model,
      evidence: expectedModel ? evidenceProblems(saved, evidence, expectedModel) : undefined,
      assessment: outcome.assessment,
      checks: score.checks,
    },
  };
}

const failedChecks = (result) => result.checks.filter((check) => !check.passed).map((check) => check.name).sort();

/** Every reason this set of results cannot support a release. */
export function releaseProblems(cases, results) {
  const byId = new Map(results.map((result) => [result.id, result]));
  return cases.flatMap(({ id }) => {
    const result = byId.get(id);
    if (!result) return [`${id}: skipped: not run`];
    if (result.status !== "executed") return [`${id}: ${result.status}: ${result.reason}`];
    return [
      ...(result.evidence ?? ["stale: evidence was not checked"]).map((problem) => `${id}: ${problem}`),
      ...(result.passed ? [] : [`${id}: failed ${failedChecks(result).join(", ")}`]),
    ];
  });
}

/**
 * Compare a historical replay with its pinned outcome. Any difference fails,
 * including a known defect that disappears, so the pin is updated on purpose.
 */
export function baselineProblems(baseline, cacheText, results) {
  const problems = [];
  const digest = sha256(cacheText);
  if (digest !== baseline.sha256) problems.push(`recordings changed: sha256 is ${digest}`);
  const expected = new Map(Object.entries(baseline.knownFailures));
  const unrecorded = new Set(baseline.unrecorded);
  for (const result of results) {
    const wasUnrecorded = unrecorded.delete(result.id);
    if (result.status !== "executed") {
      if (!wasUnrecorded) problems.push(`${result.id}: ${result.reason}`);
      continue;
    }
    if (wasUnrecorded) problems.push(`${result.id}: listed as unrecorded but has a recording`);
    const want = [...(expected.get(result.id) ?? [])].sort().join(", ");
    const got = failedChecks(result).join(", ");
    if (want !== got) problems.push(`${result.id}: expected failures [${want}], got [${got}]`);
    expected.delete(result.id);
  }
  for (const id of [...expected.keys(), ...unrecorded]) problems.push(`${id}: listed in the baseline but not run`);
  return problems;
}
