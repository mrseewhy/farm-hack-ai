import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assessCropHealth } from "@/lib/ai";
import { safetyText } from "@/lib/safety";

function photo(file) {
  return {
    secureUrl: "data:image/png;base64," + readFileSync(file).toString("base64"),
  };
}
const tiny = photo("evaluation/images/tiny-real.png");
const valid = photo("e2e/fixtures/leaf.png");
for (const language of ["English", "Yoruba", "Hausa", "Igbo"]) {
  test(
    language + " photo-only failure skips the provider and preserves the notice",
    async () => {
      const { assessment, telemetry } = await assessCropHealth({
        symptoms: " ",
        images: [tiny],
        language,
        generateRaw: async () => assert.fail("No usable evidence"),
        guidanceCitations: [
          { index: 1, problem: "example", provenance: "source_backed" },
        ],
      });
      assert.deepEqual(assessment.imageIssues, { total: 1, failed: 1 });
      assert.equal(assessment.uncertainty.level, "high");
      assert.equal(assessment.whenToSeekHelp, safetyText(language).help);
      assert.equal(assessment.citations, undefined);
      assert.deepEqual(assessment.observedSigns, []);
      assert.equal(telemetry.outcome, "fallback");
      assert.equal(telemetry.modelUsed, null);
      assert.equal(telemetry.fallbackAttempts, 0);
    }
  );
}
for (const [symptoms, images, sent] of [
  ["Yellow leaves", [tiny], 0],
  ["", [tiny, valid], 1],
]) {
  test(
    "usable evidence still reaches provider with " + sent + " valid images",
    async () => {
      let calls = 0;
      const { assessment } = await assessCropHealth({
        symptoms,
        images,
        language: "English",
        generateRaw: async (contents) => {
          calls++;
          assert.equal(
            contents.at(-1).parts.filter((p) => p.inlineData).length,
            sent
          );
          return {
            model: "fixture",
            text: JSON.stringify({ observedSigns: ["Yellow leaves"] }),
          };
        },
      });
      assert.equal(calls, 1);
      assert.equal(assessment.imageIssues.failed, 1);
      assert.deepEqual(assessment.observedSigns, ["Yellow leaves"]);
    }
  );
}

test("provider failure preserves quota, attempts and timeout without logging raw errors", async (t) => {
  const { GoogleGenerativeAI } = await import("@google/generative-ai");
  const { generateRawAssessment, MODEL_CANDIDATES, ProviderFailure } = await import(
    "@/lib/ai"
  );
  const originalEnv = { ...process.env };
  process.env.E2E_MODE = "0";
  process.env.GEMINI_API_KEY = "test-only";
  t.after(() => {
    for (const key of ["E2E_MODE", "GEMINI_API_KEY"]) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
  });
  const warn = t.mock.method(console, "warn", () => {});
  const error = t.mock.method(console, "error", () => {});
  let failure = "429 quota private-detail";
  t.mock.method(GoogleGenerativeAI.prototype, "getGenerativeModel", () => ({
    generateContent: async () => {
      throw new Error(failure);
    },
  }));
  const run = () =>
    generateRawAssessment([{ role: "user", parts: [{ text: "test" }] }], {
      language: "English",
    });
  await assert.rejects(
    run,
    (err) =>
      err instanceof ProviderFailure &&
      err.kind === "quota" &&
      err.attempts === MODEL_CANDIDATES.length &&
      !err.message.includes("private-detail")
  );
  failure = "request timed out private-detail";
  await assert.rejects(run, (err) => err.kind === "timeout");
  let now = Date.now();
  t.mock.method(Date, "now", () => {
    now += 16000;
    return now;
  });
  await assert.rejects(run, (err) => err.kind === "timeout" && err.attempts === 1);
  assert.equal(warn.mock.calls.length + error.mock.calls.length, 0);
});

test("expert-only pilot declines unsupported crops before calling the model", async () => {
  const { assessment, telemetry } = await assessCropHealth({
    language: "English",
    symptoms: "Yellow leaves",
    images: [],
    requireExpertGuidance: true,
    generateRaw: async () => assert.fail("No reviewed guidance"),
  });
  assert.match(assessment.uncertainty.reason, /Expert-reviewed guidance/);
  assert.equal(telemetry.outcome, "fallback");
  assert.equal(telemetry.fallbackAttempts, 0);
});
