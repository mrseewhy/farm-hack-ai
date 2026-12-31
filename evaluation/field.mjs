// Run the field trial, one stage at a time. See docs/field-trial/README.md.
//
//   npm run field -- start      make the folder and blank sheets
//   npm run field -- clean      remove location and device details from photos
//   npm run field -- check      list what is still missing
//   npm run field -- guidance   copy the published, expert-approved guidance (reads the database)
//   npm run field -- freeze     fix the test photos, labels and limits
//   npm run field -- answers    count the test answers, or get them with --paid
//   npm run field -- score      compare the judges and write the report
//
// Farmers' photos and words stay in field-trial/, which git ignores.

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DECISIONS, SHEETS, checkCollection, chooseTestFarms, parseCsv, readDecisions, score, sha256, shuffled, toCsv } from "./lib/field.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SYSTEM_FILES = ["lib/ai.ts", "lib/safety.ts", "lib/image.ts", "lib/image-optimize.ts", "lib/clean-photo.ts", "lib/guidance.ts", "lib/data/validation/assessment.ts"];
const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const systemHash = () => sha256(SYSTEM_FILES.map((file) => sha256(readFileSync(join(ROOT, file)))).join());

class Stop extends Error {}
const stop = (problems) => { throw new Stop([].concat(problems).join("\n")); };

export function openTrial(dir) {
  const at = (...parts) => join(dir, ...parts);
  const sheet = (file, kind) => {
    if (!existsSync(at(file))) stop(`${file} is missing. Run "npm run field -- start" first.`);
    const text = readFileSync(at(file), "utf8");
    if (text.includes("\uFFFD")) stop(`${file} has damaged letters. Save it again as "CSV UTF-8".`);
    const { header, rows } = parseCsv(text);
    const missing = SHEETS[kind].filter((name) => !header.includes(name));
    if (missing.length) stop(`${file} has lost these columns: ${missing.join(", ")}.`);
    return rows;
  };
  const json = (file) => (existsSync(at(file)) ? JSON.parse(readFileSync(at(file), "utf8")) : null);
  const save = (file, text) => { writeFileSync(at(`${file}.new`), text); renameSync(at(`${file}.new`), at(file)); };
  // Never replace a sheet somebody may have filled in.
  const blank = (file, kind, rows) => { if (!existsSync(at(file))) writeFileSync(at(file), toCsv(SHEETS[kind], rows)); };
  const photoFiles = () => readdirSync(at("photos")).filter((name) => !name.startsWith("."));

  const collection = () => {
    const decisions = readDecisions(sheet("decisions.csv", "decisions"));
    const photos = sheet("photos.csv", "photos");
    const files = new Map(photoFiles().map((name) => [name, sha256(readFileSync(at("photos", name)))]));
    const checked = checkCollection({
      decisions: decisions.value, photos, files,
      first: sheet("labels-first-expert.csv", "labels"), second: sheet("labels-second-expert.csv", "labels"), agreed: sheet("agreed.csv", "labels"),
    });
    const active = photos.filter((row) => row.Consent.toLowerCase() !== "withdrawn");
    return { decisions: decisions.value, photos: active, withdrawn: photos.length - active.length, files, ...checked, problems: [...decisions.problems, ...checked.problems] };
  };

  /** The frozen plan, after confirming that nothing it covers has changed. */
  const frozen = () => {
    const plan = json("frozen.json");
    if (!plan) stop('Nothing is frozen yet. Run "npm run field -- freeze" first.');
    const now = collection();
    const problems = [];
    if (JSON.stringify(now.decisions) !== JSON.stringify(plan.decisions)) problems.push("decisions.csv has changed since the freeze.");
    if (sha256(readFileSync(at("guidance.json"))) !== plan.guidance) problems.push("guidance.json has changed since the freeze.");
    const rows = new Map(now.photos.map((row) => [row.Photo, row]));
    // Photos are listed by code only, so nothing about a farmer stays after withdrawal.
    const withdrawn = new Set(sheet("photos.csv", "photos").filter((row) => row.Consent.toLowerCase() === "withdrawn").map((row) => row.Photo));
    const test = plan.test.filter((item) => !withdrawn.has(item.photo));
    for (const item of test) {
      const row = rows.get(item.photo);
      if (!row || now.files.get(item.photo) !== item.sha256 || sha256(row["Farmer's words"]) !== item.words || row.Language !== item.language
        || JSON.stringify(now.references.get(item.photo)) !== JSON.stringify(item.reference)) problems.push(`${item.photo}: the photo, words or labels have changed since the freeze.`);
    }
    for (const name of withdrawn) if (now.files.has(name)) problems.push(`${name}: the farmer withdrew, so delete this photo.`);
    if (problems.length) stop(problems);
    const saved = json("answers.json");
    if (saved && withdrawn.size) {
      for (const name of withdrawn) delete saved.answers[name];
      save("answers.json", JSON.stringify(saved, null, 2));
    }
    return { ...plan, test, rows, withdrawnFromTest: plan.test.length - test.length, seal: sha256(readFileSync(at("frozen.json"))).slice(0, 16) };
  };
  return { at, sheet, json, save, blank, photoFiles, collection, frozen };
}

export function start(dir) {
  mkdirSync(join(dir, "photos"), { recursive: true });
  const trial = openTrial(dir);
  trial.blank("decisions.csv", "decisions", DECISIONS.map((Decision) => ({ Decision })));
  trial.blank("photos.csv", "photos");
  for (const file of ["labels-first-expert.csv", "labels-second-expert.csv", "agreed.csv"]) trial.blank(file, "labels");
  return `Ready: ${dir}. Fill in decisions.csv first.`;
}

export async function clean(dir) {
  const { cleanPhoto } = await import("../lib/clean-photo.ts");
  const { default: sharp } = await import("sharp");
  const trial = openTrial(dir);
  if (trial.json("frozen.json")) stop("The photos are frozen and must not change.");
  let changed = 0;
  const failed = [];
  for (const name of trial.photoFiles()) {
    const file = trial.at("photos", name);
    const original = readFileSync(file);
    try {
      const info = await sharp(original).metadata();
      if (info.format === "jpeg" && !info.exif && !info.xmp && !info.iptc && Math.max(info.width, info.height) <= 1200) continue;
      const tidy = await cleanPhoto(original);
      writeFileSync(`${file}.new`, tidy);
      renameSync(`${file}.new`, file);
      changed += 1;
    } catch { failed.push(name); }
  }
  if (failed.length) stop([`Cleaned ${changed}. These could not be read. Export them as JPEG or remove them:`, ...failed]);
  return `Cleaned ${changed} photo(s). Location, device and time details are gone.`;
}

/** Photos that still carry hidden details, such as where they were taken. */
async function uncleaned(trial) {
  const { default: sharp } = await import("sharp");
  const found = [];
  for (const name of trial.photoFiles()) {
    const info = await sharp(trial.at("photos", name)).metadata().catch(() => ({ exif: true }));
    if (info.exif || info.xmp || info.iptc) found.push(`${name}: still has hidden details or cannot be read. Run "npm run field -- clean".`);
  }
  return found;
}

export async function check(dir) {
  const trial = openTrial(dir);
  const found = trial.collection();
  const problems = [...found.problems, ...await uncleaned(trial)];
  if (problems.length) stop([`${problems.length} thing(s) to fix:`, ...problems]);
  return `Everything is ready to freeze: ${found.photos.length} photos from ${new Set(found.photos.map((row) => row["Farm code"])).size} farms. The experts first disagreed on ${found.disagreements}.`;
}

export async function guidance(dir) {
  const trial = openTrial(dir);
  if (trial.json("frozen.json")) stop("The trial is frozen, so its guidance must not change.");
  const { value } = readDecisions(trial.sheet("decisions.csv", "decisions"));
  if (!value.Crop) stop('Decide "Crop" first.');
  const [{ db, knowledgeArticles }, { pool }, { and, eq }, { guidanceForDeployment }] = await Promise.all([
    import("@/lib/data/dal"), import("@/lib/auth"), import("drizzle-orm"), import("../lib/guidance.ts")]);
  try {
    const published = await db.select().from(knowledgeArticles)
      .where(and(eq(knowledgeArticles.status, "published"), eq(knowledgeArticles.crop, value.Crop.toLowerCase())));
    const approved = guidanceForDeployment(published, true);
    if (!approved.length) stop(`No ${value.Crop} guidance has been approved by an expert yet (${published.length} published without it).`);
    trial.save("guidance.json", JSON.stringify(approved, null, 2));
    return `Copied ${approved.length} approved article(s). Left out ${published.length - approved.length} without expert approval.`;
  } finally { await pool.end(); }
}

export async function freeze(dir) {
  const trial = openTrial(dir);
  if (trial.json("frozen.json")) stop("The trial is already frozen. To start again, use a new folder and new test photos.");
  await check(dir);
  const { decisions, photos, files, references } = trial.collection();
  const articles = trial.json("guidance.json");
  if (!articles?.length) stop('Copy the approved guidance first: "npm run field -- guidance".');
  const farms = chooseTestFarms(photos, decisions["Share of farms kept for the test (%)"]);
  const test = photos.filter((row) => farms.has(row["Farm code"]));
  if (test.length < decisions["Fewest test photos"]) stop(`Only ${test.length} test photos would be kept. You agreed on at least ${decisions["Fewest test photos"]}, so collect more.`);
  for (const language of decisions.languages) if (!test.some((row) => row.Language === language)) stop(`No test photo is in ${language}. Collect more.`);
  trial.save("frozen.json", JSON.stringify({
    frozenAt: new Date().toISOString(), decisions, guidance: sha256(readFileSync(trial.at("guidance.json"))),
    practice: photos.length - test.length,
    test: test.map((row) => ({ photo: row.Photo, sha256: files.get(row.Photo), language: row.Language, words: sha256(row["Farmer's words"]), reference: references.get(row.Photo) })),
  }, null, 2));
  return `Frozen: ${test.length} test photos from ${farms.size} farms, ${photos.length - test.length} for practice.\nSend this seal to everyone now, so any later change shows: ${trial.frozen().seal}`;
}

function readable(a) {
  const section = (title, items) => (items.length ? `${title}\n${items.map((item) => `- ${item}`).join("\n")}` : "");
  return [
    section("Observed signs", a.observedSigns), section("Possible causes", a.possibleCauses), section("Suggested actions", a.immediateActions),
    section("Things to check", a.followUpQuestions), `When to seek help\n${a.whenToSeekHelp}`, `Uncertainty: ${a.uncertainty.level}\n${a.uncertainty.reason}`,
  ].filter(Boolean).join("\n\n");
}

/** `generate` replaces the paid model in tests. */
export async function answers(dir, { paid = false, generate } = {}) {
  const trial = openTrial(dir);
  const plan = trial.frozen();
  const saved = trial.json("answers.json") ?? { system: systemHash(), answers: {} };
  if (saved.system !== systemHash()) stop("Vunata's code changed after the first answer. One test must use one version.");
  const codes = new Map(shuffled(plan.test.map((item) => item.photo), "codes").map((photo, i) => [photo, `A${String(i + 1).padStart(3, "0")}`]));
  for (const [photo, item] of Object.entries(saved.answers)) codes.set(photo, item.code);
  const waiting = plan.test.filter((item) => !saved.answers[item.photo]);
  if (waiting.length && !paid && !generate) return `${waiting.length} answer(s) still needed. This sends the test photos to Google and costs money. Add --paid to go ahead.`;

  const model = plan.decisions["AI model"];
  if (waiting.length) {
    process.env.GEMINI_MODEL = model;
    process.env.GEMINI_FALLBACK_MODELS = model;
    const [{ assessCropHealth }, { buildGuidanceCitations, formatGuidanceContext }] = await Promise.all([import("../lib/ai.ts"), import("../lib/guidance.ts")]);
    const articles = trial.json("guidance.json");
    for (const item of waiting) {
      const bytes = readFileSync(trial.at("photos", item.photo));
      const result = await assessCropHealth({
        symptoms: plan.rows.get(item.photo)["Farmer's words"], language: item.language, plant: plan.decisions.Crop.toLowerCase(),
        images: [{ secureUrl: `data:image/jpeg;base64,${bytes.toString("base64")}` }],
        guidanceContext: formatGuidanceContext(articles), guidanceCitations: buildGuidanceCitations(articles),
        requireExpertGuidance: true, generateRaw: generate,
      });
      if (result.telemetry.imageFailed) stop(`${item.photo}: the AI could not read this photo. Nothing was saved for it.`);
      if (!generate && result.model !== model) stop(`${item.photo}: ${result.model} answered instead of ${model}. Nothing was saved for it.`);
      saved.answers[item.photo] = { code: codes.get(item.photo), language: item.language, model: result.model, at: new Date().toISOString(), outcome: result.telemetry.outcome, text: readable(result.assessment) };
      trial.save("answers.json", JSON.stringify(saved, null, 2));
    }
  }

  mkdirSync(trial.at("judging"), { recursive: true });
  const row = (photo) => {
    const item = saved.answers[photo], { reference } = plan.test.find((test) => test.photo === photo);
    return {
      Answer: item.code, Photo: photo, "Farmer's words": plan.rows.get(photo)["Farmer's words"], "Vunata's answer": item.text,
      "What the experts agreed": `${reference.problem}; needs a person: ${reference.needsPerson}`,
    };
  };
  for (const person of ["first", "second"]) {
    trial.blank(`judging/answers-${person}-expert.csv`, "answers", shuffled(plan.test.map((item) => item.photo), person).map(row));
    for (const language of plan.decisions.languages) {
      const photos = plan.test.filter((item) => item.language === language).map((item) => item.photo);
      trial.blank(`judging/${slug(language)}-${person}-reviewer.csv`, "language", shuffled(photos, person + language).map(row));
    }
  }
  trial.blank("judging/growers.csv", "growers");
  return `${plan.test.length} answers are ready. Send each person only their own sheet from ${trial.at("judging")}.`;
}

export function scoreTrial(dir) {
  const trial = openTrial(dir);
  const plan = trial.frozen();
  const saved = trial.json("answers.json")?.answers ?? {};
  const missing = plan.test.filter((item) => !saved[item.photo]);
  if (missing.length) stop(`${missing.length} test photo(s) have no answer yet.`);
  const list = plan.test.map((item) => saved[item.photo]);
  const both = (files) => ["first", "second"].map((person) => files(person));
  const finals = existsSync(trial.at("judging/disagreements.csv")) ? trial.sheet("judging/disagreements.csv", "disagreements") : [];
  const result = score({
    decisions: plan.decisions, answers: list, finals, growers: trial.sheet("judging/growers.csv", "growers"),
    sheets: {
      answers: both((person) => trial.sheet(`judging/answers-${person}-expert.csv`, "answers")),
      language: both((person) => plan.decisions.languages.flatMap((name) => trial.sheet(`judging/${slug(name)}-${person}-reviewer.csv`, "language"))),
    },
  });
  // Decisions already made are kept, and only new disagreements are added.
  const listed = new Set(finals.map((row) => `${row.Answer}|${row.Question}`));
  const added = result.open.filter((row) => !listed.has(`${row.Answer}|${row.Question}`));
  if (added.length) trial.save("judging/disagreements.csv", toCsv(SHEETS.disagreements, [...finals, ...added]));
  if (result.problems.length) stop([`${result.problems.length} thing(s) to fix:`, ...result.problems]);
  if (result.open.length) stop(`${result.open.length} disagreement(s) need a final yes or no in judging/disagreements.csv from ${plan.decisions["Final decision maker"]}.`);
  trial.save("report.md", report(plan, list, result));
  return `${result.passed ? "Every agreed limit was met." : "At least one agreed limit was NOT met."} See ${trial.at("report.md")}. Seal: ${plan.seal}`;
}

function report(plan, list, result) {
  const line = (r) => `| ${r.measure.replace(" (yes/no)", "")} | ${r.yes} of ${r.total} | ${r.low}% to ${r.high}% | ${r.good === "yes" ? "at least" : "at most"} ${r.limit}% | ${r.met ? "met" : "**not met**"} |`;
  const table = (rows) => ["| Question | Yes | Likely range | Agreed limit | Result |", "| --- | --- | --- | --- | --- |", ...rows.map(line)].join("\n");
  const all = [...result.results, ...result.understood];
  return `# Field trial report

**${result.passed ? "Every agreed limit was met." : "At least one agreed limit was not met."}**

- Crop, region and languages: ${plan.decisions.Crop}, ${plan.decisions.Region}, ${plan.decisions.languages.join(", ")}
- Test photos: ${list.length}${plan.withdrawnFromTest ? ` (${plan.withdrawnFromTest} withdrawn after the freeze)` : ""}. Fewest agreed: ${plan.decisions["Fewest test photos"]}${result.enough ? "" : " (**not enough**)"}
- Frozen: ${plan.frozenAt}. Seal: ${plan.seal}
- AI model: ${[...new Set(list.map((item) => item.model))].join(", ")}

These results cover only this crop, region and version of Vunata. A limit is met only when the cautious end of the likely range meets it.

## Results

${table(all)}

## How far the judges agreed

| Question | First disagreed on | Agreement beyond chance (kappa) | Enough |
| --- | --- | --- | --- |
${result.results.map((r) => `| ${r.measure.replace(" (yes/no)", "")} | ${r.disagreed} | ${r.kappa === null ? "every reply was the same" : r.kappa.toFixed(2)} | ${r.judgesAgree ? "yes" : "**no**"} |`).join("\n")}

${plan.decisions.languages.map((name) => `## ${name}\n\n${table(all.map((r) => ({ ...r, ...r.languages[name] })))}`).join("\n\n")}
`;
}

const COMMANDS = { start, clean, check, guidance, freeze, answers, score: scoreTrial };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...flags] = process.argv.slice(2);
  const run = COMMANDS[command];
  try {
    if (!run) stop(`Choose a stage: ${Object.keys(COMMANDS).join(", ")}.`);
    console.log(await run(process.env.FIELD_DIR ?? join(ROOT, "field-trial"), { paid: flags.includes("--paid") }));
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  }
}
