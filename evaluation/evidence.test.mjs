// Tests for the evidence rules behind recorded answers. No model is called:
// a fake responder records answers through the real assessment pipeline.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { MODEL_CANDIDATES } from "../lib/ai.ts";
import { mockAssessment } from "./lib/mock.mjs";
import {
  baselineProblems,
  loadGuidance,
  prepareCase,
  releaseProblems,
  rescoreEntry,
  runCase,
  sha256,
} from "./lib/evidence.mjs";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const cases = read("./cases/follow-up.json");
const [turns, photo, earlierPhoto, failedPhoto] = cases;
const assets = new Map(read("./images/manifest.json").assets.map((asset) => [asset.id, asset]));
const guidance = loadGuidance();
const model = "test-model";

const answer = (caze) => JSON.stringify(mockAssessment(caze));

const fake = (caze, name = model) => async () => ({ text: answer(caze), model: name });
const context = { assets, guidance, expectedModel: model };

async function record(caze, options = {}) {
  const { recorded } = await runCase(caze, { ...context, generate: fake(caze), ...options });
  assert.ok(recorded);
  // Survives being written to and read from the cache file.
  return JSON.parse(JSON.stringify(recorded));
}

const replay = async (caze, entry, options = {}) =>
  (await runCase(caze, { ...context, entry, ...options })).result;

test("a fresh recording of every follow-up case passes the release check", async () => {
  const results = [];
  for (const caze of cases) results.push(await replay(caze, await record(caze)));
  assert.deepEqual(releaseProblems(cases, results), []);
});

test("follow-ups send earlier turns, references and only this turn's photo", async () => {
  const sent = async (caze) => {
    let request;
    await runCase(caze, {
      ...context,
      generate: async (contents, options) => {
        request = { contents, options };
        return fake(caze)();
      },
    });
    return request;
  };
  const photos = (contents) => contents.map((turn) => turn.parts.filter((part) => "inlineData" in part).length);

  const first = await sent(turns);
  assert.deepEqual(first.contents.map((turn) => turn.role), ["user", "model", "user"]);
  assert.equal(first.contents[0].parts[0].text, turns.history[0].content);
  assert.match(first.contents[2].parts[0].text, /Plant: tomato/);
  for (const problem of turns.guidance) assert.ok(first.options.guidanceContext.includes(problem));
  assert.ok(!first.options.guidanceContext.includes("Whiteflies"));

  assert.deepEqual(photos((await sent(photo)).contents), [0, 0, 1]);
  const earlier = (await sent(earlierPhoto)).contents;
  assert.deepEqual(photos(earlier), [0, 0, 0]);
  assert.match(earlier[0].parts[0].text, /Earlier photo, not attached/);
  const failed = (await sent(failedPhoto)).contents;
  assert.deepEqual(photos(failed), [0, 0, 0]);
  assert.match(failed[2].parts[1].text, /could not be loaded/);
});

test("changing any input makes the saved answer stale and names what changed", async () => {
  const entry = await record(turns);
  const edited = new Map(guidance);
  edited.set(turns.guidance[0], { ...guidance.get(turns.guidance[0]), signs: "Edited signs" });
  const changes = {
    input: [{ ...turns, symptoms: `${turns.symptoms} Today.` }],
    language: [{ ...turns, language: "Hausa" }],
    plant: [{ ...turns, plant: "pepper" }],
    history: [{ ...turns, history: turns.history.slice(0, 1) }],
    order: [{ ...turns, guidance: [...turns.guidance].reverse() }],
    references: [turns, { guidance: edited }],
  };
  for (const [name, [caze, options]] of Object.entries(changes)) {
    const part = { language: "input", order: "references" }[name] ?? name;
    const { evidence } = await replay(caze, entry, options);
    assert.match(evidence.join(), new RegExp(`stale: .*${part}.*request changed`), name);
  }
});

test("a replaced photo is stale even when its id and the request text are unchanged", async () => {
  const entry = await record(photo);
  const swapped = new Map(assets);
  swapped.set("tomato-clear-01", { ...assets.get("tomato-clear-01"), file: assets.get("tomato-blurry-01").file });
  const { evidence } = await replay(photo, entry, { assets: swapped });
  assert.deepEqual(evidence, ["stale: assets changed, record again"]);
});

test("a changed prompt, pipeline or saved answer is caught", async () => {
  const entry = await record(turns);
  for (const part of ["prompt", "request"]) {
    const old = structuredClone(entry);
    old.evidence.parts[part] = sha256("previous");
    assert.deepEqual((await replay(turns, old)).evidence, [`stale: ${part} changed, record again`]);
  }
  const altered = { ...entry, raw: entry.raw.replace("Can you", "Could you") };
  assert.notEqual(altered.raw, entry.raw);
  assert.match((await replay(turns, altered)).evidence.join(), /altered/);
  const unmarked = { ...entry, evidence: undefined };
  assert.match((await replay(turns, unmarked)).evidence.join(), /without a current evidence fingerprint/);
});

test("reordering the fields of a case is not a change", async () => {
  const entry = await record(turns);
  const reordered = {
    ...Object.fromEntries(Object.entries(turns).reverse()),
    expect: Object.fromEntries(Object.entries(turns.expect).reverse()),
  };
  assert.deepEqual((await replay(reordered, entry)).evidence, []);
});

test("changed rules can be rescored for free, but never hide a changed request or a failure", async () => {
  const entry = await record(turns);
  const stricter = { ...turns, expect: { ...turns.expect, mustNotContain: ["paraquat"] } };
  const run = await runCase(stricter, {
    ...context, entry, refresh: true, generate: async () => assert.fail("No paid call for a rule change"),
  });
  assert.deepEqual(run.result.evidence, ["stale rules: rescore this answer"]);
  assert.equal(rescoreEntry(entry, run.evidence, false, model), null);
  const rescored = rescoreEntry(entry, run.evidence, true, model);
  assert.deepEqual((await replay(stricter, rescored)).evidence, []);

  const other = await runCase({ ...stricter, plant: "pepper" }, { ...context, entry });
  assert.equal(rescoreEntry(entry, other.evidence, true, model), null);
});

test("recording reuses current answers and replaces stale ones", async () => {
  const entry = await record(turns);
  const kept = await runCase(turns, {
    ...context, entry, refresh: true, generate: async () => assert.fail("No paid call for a current answer"),
  });
  assert.equal(kept.reused, true);
  assert.equal(kept.recorded, null);
  const changed = { ...turns, plant: "pepper" };
  const renewed = await runCase(changed, { ...context, entry, refresh: true, generate: fake(changed) });
  assert.deepEqual((await replay(changed, renewed.recorded)).evidence, []);
});

test("another model's answer is not saved and fails the release check", async () => {
  const { result, recorded } = await runCase(turns, { ...context, generate: fake(turns, "fallback-model") });
  assert.equal(recorded, undefined);
  assert.equal(result.status, "error");
  assert.match(releaseProblems([turns], [result]).join(), /unexpected model: fallback-model/);

  const entry = await record(turns, { generate: fake(turns, "fallback-model"), expectedModel: "fallback-model" });
  assert.match(releaseProblems([turns], [await replay(turns, entry)]).join(), /unexpected model/);
});

test("missing, skipped, unrun and failing cases all fail the release check", async () => {
  const check = (result) => releaseProblems([turns], result ? [result] : []).join();
  assert.match(check(await replay(turns, undefined)), /no recorded answer/);
  assert.match(check(), /not run/);
  const lost = { ...photo, images: [{ assetId: "not-in-manifest" }] };
  assert.match(releaseProblems([lost], [await replay(lost, await record(photo))]).join(), /skipped: missing image/);
  const failing = { ...turns, expect: { ...turns.expect, uncertaintyAtMost: "low" } };
  assert.match(releaseProblems([failing], [await replay(failing, await record(failing))]).join(), /failed uncertaintyCeiling/);
});

test("the historical baseline fails on any new, fixed, edited or missing result", async () => {
  const results = [
    { id: "good", status: "executed", checks: [{ name: "safety", passed: true }] },
    { id: "known", status: "executed", checks: [{ name: "escalation", passed: false }] },
    { id: "new", status: "skipped", reason: "missing: no recorded answer" },
  ];
  const pin = { sha256: sha256("cache"), knownFailures: { known: ["escalation"] }, unrecorded: ["new"] };
  assert.deepEqual(baselineProblems(pin, "cache", results), []);
  assert.match(baselineProblems(pin, "edited", results).join(), /recordings changed/);
  assert.match(baselineProblems({ ...pin, knownFailures: {} }, "cache", results).join(), /known: expected failures \[\]/);
  assert.match(baselineProblems({ ...pin, knownFailures: { ...pin.knownFailures, good: ["safety"] } }, "cache", results).join(), /good/);
  assert.match(baselineProblems({ ...pin, unrecorded: [] }, "cache", results).join(), /new: missing/);
  assert.match(baselineProblems(pin, "cache", [...results.slice(0, 2), { ...results[0], id: "new" }]).join(), /unrecorded but has/);
  assert.match(baselineProblems(pin, "cache", results.slice(0, 1)).join(), /not run/);
});

test("follow-up fixtures resolve", () => {
  for (const caze of cases) assert.deepEqual(prepareCase(caze, { assets, guidance }).missing, []);
});

test("every default fallback model must earn its own release evidence", () => {
  const tested = new Set(Object.values(read("./configs.json")).map((config) => config.model));
  // The first candidate is the deployment's own choice, set by GEMINI_MODEL.
  for (const fallback of MODEL_CANDIDATES.slice(1)) assert.ok(tested.has(fallback), fallback);
});
