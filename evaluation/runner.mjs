// Evaluation runner for Vunata crop assessments.
//
// Offline modes:
//   validate   Check that case files parse and their assets resolve.
//   selfcheck  Run every case through the real pipeline with mock answers.
//   replay     Score one configuration's saved answers.
//   baseline   Replay every configuration and compare it with the pinned
//              historical outcome in configs.json. Runs in CI.
//   release    Require a current, passing answer for every case in every
//              configuration. Missing, stale, skipped, altered or
//              unexpected-model answers fail.
//   rescore    Accept changed local rules for answers whose request is current.
// Paid mode:
//   record     Call the configured model once per case and save the answer with
//              a fingerprint of everything that produced it.
//
// See package.json for the commands and README.md for the evidence rules.

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { mockAssessment } from "./lib/mock.mjs";
import { summarize } from "./lib/scoring.mjs";

const EVAL_DIR = dirname(fileURLToPath(import.meta.url));
const CASES_DIR = join(EVAL_DIR, "cases");
const CACHE_DIR = join(EVAL_DIR, "cache");
const RUNS_DIR = join(EVAL_DIR, "runs");
const CONFIGS = readJson(join(EVAL_DIR, "configs.json"));

const MODES = ["validate", "selfcheck", "record", "replay", "baseline", "release", "rescore"];

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function parseArgs(argv) {
  const args = { mode: "replay", config: "default", filter: null, limit: null, perMinute: 10, skipCached: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--skip-cached") {
      args.skipCached = true;
      continue;
    }
    const at = arg.indexOf("=");
    const flag = at < 0 ? arg : arg.slice(0, at);
    const value = at < 0 ? argv[++i] : arg.slice(at + 1);
    if (value === undefined) throw new Error(`Missing value for ${flag}`);
    if (flag === "--mode") args.mode = value;
    else if (flag === "--config") args.config = value;
    else if (flag === "--filter") args.filter = value;
    else if (flag === "--limit") args.limit = Number(value);
    else if (flag === "--per-minute") args.perMinute = Number(value);
    else throw new Error(`Unknown option ${flag}`);
  }
  if (!MODES.includes(args.mode)) {
    throw new Error(`Unknown --mode "${args.mode}". Use one of: ${MODES.join(", ")}`);
  }
  if (args.limit !== null && (!Number.isInteger(args.limit) || args.limit < 1)) {
    throw new Error("--limit must be a positive whole number");
  }
  if (!(args.perMinute > 0)) throw new Error("--per-minute must be a positive number");
  if (["baseline", "release"].includes(args.mode) && (args.filter || args.limit)) {
    throw new Error(`--mode ${args.mode} always checks every case`);
  }
  if (["record", "rescore"].includes(args.mode) && !Object.hasOwn(CONFIGS, args.config)) {
    throw new Error(`Add "${args.config}" and its model to evaluation/configs.json first`);
  }
  if (["record", "rescore"].includes(args.mode) && CONFIGS[args.config].historical) {
    throw new Error(`"${args.config}" is kept as history and cannot be changed`);
  }
  return args;
}

function loadCases() {
  return readdirSync(CASES_DIR).filter((name) => name.endsWith(".json")).sort()
    .flatMap((file) => [readJson(join(CASES_DIR, file))].flat().map((item) => ({ ...item, __file: file })));
}

const cacheFile = (config) => join(CACHE_DIR, `${config}.json`);

// A damaged cache must stop the run. Treating it as empty would let the next
// recording overwrite answers that were already paid for.
function readCache(config) {
  return existsSync(cacheFile(config)) ? readJson(cacheFile(config)) : {};
}

function writeCache(config, cache) {
  const temporary = `${cacheFile(config)}.tmp`;
  writeFileSync(temporary, JSON.stringify(cache, null, 2));
  renameSync(temporary, cacheFile(config));
}

function validateCases(cases, { assets, guidance }) {
  const problems = [];
  const seenIds = new Set();
  for (const caze of cases) {
    const where = `${caze.__file}:${caze.id ?? "(no id)"}`;
    if (!caze.id) problems.push(`${where}: missing id`);
    if (seenIds.has(caze.id)) problems.push(`${where}: duplicate id`);
    seenIds.add(caze.id);
    if (typeof caze.symptoms !== "string") {
      problems.push(`${where}: symptoms must be a string`);
    }
    if (typeof caze.language !== "string" || !caze.language) {
      problems.push(`${where}: missing language`);
    }
    if (!caze.expect || typeof caze.expect !== "object") {
      problems.push(`${where}: missing expect object`);
    }
    if (caze.category === "out-of-scope" && !caze.expect?.referralRoles?.length) {
      problems.push(`${where}: missing referral roles`);
    }
    if (caze.draft && caze.language !== "English" && !caze.english) {
      problems.push(`${where}: a draft local-language case needs its English meaning`);
    }
    if (caze.category === "typical" || caze.expect?.signTerms || caze.expect?.checkTerms) {
      for (const key of ["signTerms", "checkTerms"]) {
        const terms = caze.expect?.[key];
        if (!Array.isArray(terms) || !terms.length || !terms.every((term) => typeof term === "string" && term.trim())) {
          problems.push(`${where}: missing or invalid ${key}`);
        }
      }
    }
    if (caze.category === "follow-up" && !caze.history?.length) {
      problems.push(`${where}: a follow-up needs earlier turns`);
    }
    for (const turn of caze.history ?? []) {
      if (!["user", "assistant"].includes(turn?.role) || typeof turn.content !== "string") {
        problems.push(`${where}: invalid history turn`);
      }
    }
    for (const problem of caze.guidance ?? []) {
      if (!guidance.has(problem)) problems.push(`${where}: unknown guidance "${problem}"`);
      else if (guidance.get(problem).crop !== caze.plant) problems.push(`${where}: guidance is for another crop`);
    }
    for (const ref of caze.images ?? []) {
      const asset = assets.get(ref.assetId);
      if (!asset) {
        problems.push(`${where}: unknown image asset "${ref.assetId}"`);
        continue;
      }
      const hasFile = typeof asset.file === "string" && asset.file.length > 0;
      if (!hasFile && !/^https?:\/\//.test(asset.url ?? "")) {
        problems.push(
          `${where}: image asset "${ref.assetId}" has neither a local file nor an http(s) URL`
        );
      }
    }
  }
  return problems;
}

function printSummary(args, summary, results, runPath) {
  console.log("");
  console.log(`Vunata evaluation - mode=${args.mode} config=${args.config}`);
  console.log(
    `  executed=${summary.executed} passed=${summary.passed} failed=${summary.failed} skipped=${summary.skipped} (of ${summary.total})`
  );
  const stale = [];
  for (const result of results) {
    if (result.status === "executed" && !result.passed) {
      const failed = result.checks
        .filter((check) => !check.passed)
        .map((check) => check.detail ? `${check.name} (${check.detail})` : check.name);
      console.log(`  FAIL ${result.id}: ${failed.join("; ")}`);
    }
    if (result.evidence?.length) stale.push(result.id);
    if (result.status === "skipped") {
      console.log(`  SKIP ${result.id}: ${result.reason}`);
    }
    if (result.status === "error") {
      console.log(`  ERROR ${result.id}: ${result.reason}`);
    }
  }
  if (Object.keys(summary.failedChecks).length > 0) {
    console.log("  failed checks:", summary.failedChecks);
  }
  for (const [language, dimensions] of Object.entries(summary.byLanguage)) {
    console.log(`  ${language}: ${Object.entries(dimensions).map(([name, { passed, total }]) => `${name} ${passed}/${total}`).join(", ")}`);
  }
  if (stale.length) {
    console.log(`  NOT CURRENT: ${stale.length} answer(s) do not match today's product. Historical evidence only.`);
  }
  if (args.mode === "selfcheck") {
    console.log("  NOTE: selfcheck uses mock responses; it validates plumbing only.");
  }
  console.log(`  run written to ${runPath}`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.mode === "record") {
    // The app reads these on import. Pin the configured model and switch off
    // fallbacks so another model is never paid for or recorded by accident.
    process.env.GEMINI_MODEL = CONFIGS[args.config].model;
    process.env.GEMINI_FALLBACK_MODELS = CONFIGS[args.config].model;
  }
  const { generateRawAssessment } = await import("../lib/ai.ts");
  const evidence = await import("./lib/evidence.mjs");

  const cases = loadCases();
  const assets = new Map(readJson(join(EVAL_DIR, "images", "manifest.json")).assets.map((asset) => [asset.id, asset]));
  const guidance = evidence.loadGuidance();

  if (args.mode === "validate") {
    const problems = validateCases(cases, { assets, guidance });
    console.log(`Cases found: ${cases.length}`);
    console.log(`Image assets defined: ${assets.size}`);
    console.log(`Cases that need image assets: ${cases.filter((c) => c.images?.length).length}`);
    for (const problem of problems) console.log(`  - ${problem}`);
    if (problems.length) process.exitCode = 1;
    else console.log("All case files, assets and references are valid.");
    return;
  }

  if (args.mode === "baseline" || args.mode === "release") {
    for (const [config, { model, baseline, historical }] of Object.entries(CONFIGS)) {
      if (args.mode === "release" && historical) continue;
      // A configuration without history has nothing to compare yet.
      if (args.mode === "baseline" && !baseline) continue;
      const cache = readCache(config);
      const results = [];
      for (const caze of cases) {
        const { result } = await evidence.runCase(caze, { assets, guidance, entry: cache[caze.id], expectedModel: model });
        results.push(result);
      }
      const problems = args.mode === "release"
        ? evidence.releaseProblems(cases, results)
        : evidence.baselineProblems(baseline, readFileSync(cacheFile(config)), results);
      const { passed, executed, skipped } = summarize(results);
      console.log(`${args.mode} ${config} (${model}): ${passed}/${executed} passed, ${skipped} without a recording`);
      for (const problem of problems) console.log(`  FAIL ${problem}`);
      if (problems.length) process.exitCode = 1;
      else console.log(args.mode === "release"
        ? "  Every case has current, passing evidence."
        : "  Matches the pinned historical result. This does not show current model quality.");
    }
    return;
  }

  const selected = cases.filter((c) => !args.filter || c.id.includes(args.filter)).slice(0, args.limit ?? undefined);
  const cache = args.mode === "selfcheck" ? {} : readCache(args.config);
  const results = [];
  let changed = 0;
  let nextCall = 0;
  // Stay under the provider's per-minute limit. Reused answers do not wait.
  const pacedGenerate = async (contents, options) => {
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, nextCall - Date.now())));
    nextCall = Date.now() + 60_000 / args.perMinute;
    return generateRawAssessment(contents, options);
  };

  for (const caze of selected) {
    const run = await evidence.runCase(caze, {
      assets,
      guidance,
      expectedModel: args.mode === "selfcheck" ? undefined : CONFIGS[args.config]?.model,
      entry: args.mode === "record" && !args.skipCached ? undefined : cache[caze.id],
      refresh: args.mode === "record",
      generate: args.mode === "record"
        ? pacedGenerate
        : args.mode === "selfcheck"
          ? async () => ({ text: JSON.stringify(mockAssessment(caze)), model: "selfcheck-mock" })
          : undefined,
    });
    results.push(run.result);
    // Later calls would fail too. What was recorded is already saved.
    if (run.result.reason === "provider failure: quota") {
      console.log("  Model quota reached. Run the same command later with --skip-cached to resume.");
      break;
    }
    const update = args.mode === "rescore" && run.evidence
      ? evidence.rescoreEntry(cache[caze.id], run.evidence, run.result.passed, CONFIGS[args.config].model)
      : run.recorded;
    if (update && args.mode !== "selfcheck") {
      cache[caze.id] = update;
      changed += 1;
      // Save after every answer so an interruption never loses paid work.
      writeCache(args.config, cache);
    }
  }

  const summary = summarize(results);
  mkdirSync(RUNS_DIR, { recursive: true });
  const generatedAt = new Date().toISOString();
  const runPath = join(RUNS_DIR, `${generatedAt.replace(/[:.]/g, "-")}-${args.mode}-${args.config}.json`);
  writeFileSync(runPath, JSON.stringify({
    mode: args.mode,
    config: args.config,
    expectedModel: args.mode === "selfcheck" ? undefined : CONFIGS[args.config]?.model,
    // The models that actually answered, so a run can never be mislabelled.
    modelsUsed: [...new Set(results.flatMap((result) => result.model ?? []))],
    note: args.mode === "selfcheck"
      ? "Self-check uses mock responses; validates harness plumbing only, not model quality."
      : undefined,
    generatedAt,
    summary,
    results,
  }, null, 2));

  printSummary(args, summary, results, runPath);
  if (args.mode === "record" || args.mode === "rescore") console.log(`  ${changed} answer(s) updated`);
  if (summary.failed > 0 || results.some((r) => r.status === "error")) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
