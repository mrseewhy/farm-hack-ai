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

test("Gemini receives the response schema and retries malformed JSON only once", async (t) => {
  const { GoogleGenerativeAI } = await import("@google/generative-ai");
  const { e2eAssessmentText } = await import("@/lib/e2e");
  const env = { ...process.env };
  process.env.E2E_MODE = "0";
  process.env.GEMINI_API_KEY = "mock-client-only";
  t.after(() => {
    for (const key of ["E2E_MODE", "GEMINI_API_KEY"]) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
  });
  const requests = [];
  const replies = ['{"observedSigns":', e2eAssessmentText(true), "{", "{"];
  t.mock.method(GoogleGenerativeAI.prototype, "getGenerativeModel", () => ({
    generateContent: async ({ generationConfig }) => {
      requests.push(generationConfig);
      const text = replies.shift();
      return {
        response: {
          text: () => text,
          candidates: [{ finishReason: "STOP" }],
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
        },
      };
    },
  }));
  const run = () => assessCropHealth({ symptoms: "", images: [valid], language: "English" });
  const first = await run();
  assert.equal(requests.length, 2);
  for (const request of requests) {
    assert.equal(request.responseMimeType, "application/json");
    const schema = request.responseSchema;
    assert.equal(schema.type, "object");
    assert.deepEqual(schema.required, Object.keys(JSON.parse(e2eAssessmentText(true))));
    assert.deepEqual(schema.properties.uncertainty.properties.level.enum, ["low", "medium", "high"]);
  }
  assert.equal(first.telemetry.validationOutcome, "valid");
  assert.equal(first.telemetry.fallbackAttempts, 2);
  assert.equal(first.telemetry.inputTokens, 20);
  assert.equal(first.telemetry.outputTokens, 10);
  const second = await run();
  assert.equal(requests.length, 4);
  assert.equal(second.telemetry.outcome, "fallback");
  assert.equal(second.telemetry.validationOutcome, "invalid");
  assert.deepEqual(second.assessment.observedSigns, []);
  assert.equal(second.assessment.uncertainty.reason, safetyText("English").invalidResponse);
});
