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

for (const language of ["English", "Yoruba", "Hausa", "Igbo"]) {
  test(language + " missing expert coverage does not blame the photo", async (t) => {
    const fetch = t.mock.method(globalThis, "fetch", async () => assert.fail("No fetch expected"));
    for (const images of [[], [valid]]) {
      const { assessment, telemetry } = await assessCropHealth({
        language,
        symptoms: images.length ? "" : "Yellow leaves",
        images,
        requireExpertGuidance: true,
        generateRaw: async () => assert.fail("No reviewed guidance"),
      });
      assert.deepEqual(assessment.uncertainty, { level: "high", reason: safetyText(language).unreviewed });
      assert.equal(assessment.whenToSeekHelp, safetyText(language).help);
      assert.equal(assessment.imageIssues, undefined);
      assert.equal(assessment.citations, undefined);
      for (const key of ["observedSigns", "possibleCauses", "followUpQuestions", "immediateActions"]) {
        assert.deepEqual(assessment[key], []);
      }
      assert.equal(telemetry.outcome, "fallback");
      assert.equal(telemetry.fallbackAttempts, 0);
      assert.equal(telemetry.modelUsed, null);
      assert.equal(telemetry.imageFailed, 0);
      assert.equal(telemetry.imageTotal, images.length);
      assert.equal(telemetry.imageBytesSent, 0);
    }
    assert.equal(fetch.mock.calls.length, 0);
  });
}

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

test("a provider block ends the attempt, including during JSON repair", async (t) => {
  const { buildAiEvent } = await import("@/lib/monitoring");
  const { e2eAssessmentText } = await import("@/lib/e2e");
  const env = { ...process.env };
  process.env.E2E_MODE = "0";
  process.env.GEMINI_API_KEY = "offline-test";
  t.after(() => {
    for (const key of ["E2E_MODE", "GEMINI_API_KEY"]) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
  });

  // Exercise the real SDK's text() behavior without making network requests.
  const replies = [];
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    const next = replies.shift();
    if (next instanceof Error) throw next;
    return Response.json(next ?? { candidates: [{ finishReason: "SAFETY" }] });
  });
  const blocked = { candidates: [{ finishReason: "SAFETY" }], usageMetadata: { promptTokenCount: 6 } };
  const malformed = { candidates: [{ finishReason: "STOP", content: { parts: [{ text: "{" }] } }] };
  const prohibited = { candidates: [{ finishReason: "PROHIBITED_CONTENT",
    content: { parts: [{ text: e2eAssessmentText(false) }] } }] };
  for (const [language, responses] of [
    ["English", [blocked]],
    ["Yoruba", [{ promptFeedback: { blockReason: "SAFETY" } }]],
    ["Hausa", [prohibited]],
    ["Igbo", [malformed, blocked]],
    ["English", [new Error("response blocked for safety")]],
    ["English", [malformed, new Error("response blocked for safety")]],
  ]) {
    replies.push(...responses);
    const before = fetchMock.mock.callCount();
    const { assessment, telemetry } = await assessCropHealth({
      symptoms: "Yellow leaves", images: [], language,
    });
    assert.equal(fetchMock.mock.callCount() - before, responses.length);
    assert.equal(telemetry.fallbackAttempts, responses.length);
    assert.equal(telemetry.outcome, "fallback");
    assert.equal(telemetry.safetyFlagCount, 1);
    assert.equal(buildAiEvent(telemetry).failureKind, "safety");
    if (responses.includes(blocked)) assert.equal(telemetry.inputTokens, 6);
    assert.equal(assessment.uncertainty.level, "high");
    assert.equal(assessment.uncertainty.reason, safetyText(language).blocked);
    assert.equal(assessment.whenToSeekHelp, safetyText(language).help);
    assert.deepEqual(assessment.observedSigns, []);
    assert.deepEqual(assessment.followUpQuestions, []);
    assert.deepEqual(assessment.immediateActions, []);
  }
});

/** Run the real SDK against a pretend Google. */
async function offlineGemini(t, reply) {
  const env = { ...process.env };
  process.env.E2E_MODE = "0";
  process.env.GEMINI_API_KEY = "offline-test";
  t.after(() => {
    for (const key of ["E2E_MODE", "GEMINI_API_KEY"]) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
  });
  const mock = t.mock.method(globalThis, "fetch", reply);
  const { generateRawAssessment, MODEL_CANDIDATES } = await import("@/lib/ai");
  return { mock, models: MODEL_CANDIDATES,
    run: () => generateRawAssessment([{ role: "user", parts: [{ text: "Yellow leaves" }] }], { language: "English" }) };
}
const refuse = (status, statusText, message) => Response.json({ error: { message } }, { status, statusText });

test("a slow request is closed when we stop waiting, and counted as an unknown cost", async (t) => {
  const signals = [];
  const { run, models } = await offlineGemini(t, (_url, { signal }) => new Promise((_done, fail) => {
    signals.push(signal);
    signal.addEventListener("abort", () => fail(new DOMException("aborted", "AbortError")));
  }));
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const outcome = run().then(() => assert.fail("No answer expected"), (error) => error);
  for (let second = 0; second < 60; second += 1) {
    t.mock.timers.tick(1000);
    await new Promise((done) => setImmediate(done));
  }
  const failure = await outcome;
  assert.equal(failure.kind, "timeout");
  assert.equal(signals.length, models.length);
  assert.ok(signals.every((signal) => signal.aborted));
  assert.deepEqual(failure.usage, { inputTokens: 0, outputTokens: 0, unreportedCalls: models.length });
});

test("thinking is counted as output", async (t) => {
  const { e2eAssessmentText } = await import("@/lib/e2e");
  const { run } = await offlineGemini(t, async () => Response.json({
    candidates: [{ finishReason: "STOP", content: { parts: [{ text: e2eAssessmentText(false) }] } }],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 40 },
  }));
  const { inputTokens, outputTokens, unreportedCalls } = await run();
  assert.deepEqual({ inputTokens, outputTokens, unreportedCalls }, { inputTokens: 10, outputTokens: 45, unreportedCalls: 0 });
});

test("a set-up fault is told apart from a passing one", async (t) => {
  let reply;
  const { mock, run, models } = await offlineGemini(t, async () => reply());
  const kindOf = async (next) => {
    reply = next;
    const before = mock.mock.callCount();
    const error = await run().then(() => assert.fail("No answer expected"), (failure) => failure);
    return [error.kind, mock.mock.callCount() - before];
  };
  // The key, its permission and its billing are shared, so one refusal is enough.
  assert.deepEqual(await kindOf(() => refuse(400, "Bad Request", "API key not valid. Please pass a valid API key.")), ["config", 1]);
  assert.deepEqual(await kindOf(() => refuse(403, "Forbidden", "Your API key was reported as leaked.")), ["config", 1]);
  assert.deepEqual(await kindOf(() => refuse(400, "Bad Request", "The free tier is not available in your country. Please enable billing on your project.")), ["config", 1]);
  // A retired model leaves the others to try.
  assert.deepEqual(await kindOf(() => refuse(404, "Not Found", "models/old is not found for API version v1beta")), ["config", models.length]);
  assert.deepEqual(await kindOf(() => refuse(429, "Too Many Requests", "You exceeded your current quota, please check your plan and billing details.")), ["quota", models.length]);
  assert.deepEqual(await kindOf(() => refuse(503, "Service Unavailable", "The model is overloaded.")), ["provider", models.length]);
  // One retired model must not make an outage look like a set-up fault.
  let call = 0;
  assert.deepEqual(await kindOf(() => (call += 1) === models.length
    ? refuse(404, "Not Found", "models/old is not found for API version v1beta") : refuse(503, "Service Unavailable", "overloaded")), ["provider", models.length]);
});
