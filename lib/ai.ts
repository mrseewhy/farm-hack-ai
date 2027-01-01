import { GoogleGenerativeAI, SchemaType, type ObjectSchema } from "@google/generative-ai";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  assessmentResultSchema,
  type AssessmentResult,
  type GuidanceCitation,
} from "@/lib/data/validation/assessment";
import {
  applyEvidencePolicy,
  applySafeguards,
  finalAudit,
  safeFallbackAssessment,
  safetyText,
} from "@/lib/safety";
import {
  isImageContentType,
  MIN_IMAGE_BYTES,
  sniffImageMimeType,
} from "@/lib/image";
import {
  PROMPT_VERSION,
  classifyProviderFailure,
  isAccountFailure,
  type AiEventOutcome,
  type AiFailureKind,
  type AiValidationOutcome,
} from "@/lib/monitoring";
import { estimateCostMicroUsd } from "@/lib/cost";
import { optimizeImageForModel } from "@/lib/image-optimize";
import {
  e2eAssessmentText,
  isE2eMode,
  shouldForceProviderFailure,
} from "@/lib/e2e";

// Re-export the contract so server actions keep importing it from "@/lib/ai".
export type { AssessmentResult } from "@/lib/data/validation/assessment";

let genAI: GoogleGenerativeAI | null = null;

function getGenAI() {
  if (!genAI) {
    if (!process.env.GEMINI_API_KEY) {
      throw new Error(
        "GEMINI_API_KEY is not set. Configure it to enable AI crop assessment."
      );
    }
    genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  }
  return genAI;
}

/**
 * Gemini model used for crop assessments.
 *
 * Google retires models on a rolling basis: gemini-1.5-flash was shut down in
 * September 2025, so this must not be hardcoded to a retired model again.
 * GEMINI_MODEL lets a deployment move to a supported model without a code
 * change; the default is the current generally available Flash model.
 */
export const MODEL_NAME = process.env.GEMINI_MODEL ?? "gemini-3.8-flash";

/**
 * Fallback models tried when the primary model is overloaded (503), retired or
 * slow. Google's Flash models occasionally return "high demand" 503s, which is
 * exactly when a fallback keeps the product usable. A slow fallback uses up the
 * time budget of the ones after it, so list only models with recorded
 * evaluation results (evaluation/configs.json).
 */
const DEFAULT_FALLBACK_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
];

export const MODEL_CANDIDATES = [
  ...new Set(
    [
      MODEL_NAME,
      ...(process.env.GEMINI_FALLBACK_MODELS
        ? process.env.GEMINI_FALLBACK_MODELS.split(",")
        : DEFAULT_FALLBACK_MODELS),
    ]
      .map((name) => name.trim())
      .filter(Boolean)
  ),
];

/** Maximum number of prior turns sent as conversation context. */
export const MAX_HISTORY_MESSAGES = 12;

// Timeouts and retries: a stalled model call must not hold a request open.
// Only malformed JSON gets a second try on the same model. Each timeout is
// bounded so a slow model cannot hold the chat open indefinitely.
//
// Image assessments are materially slower than text: the prompt also carries
// inline image bytes plus the curated guidance context. A 20 s limit that is
// generous for text times out the primary image model, so image requests get a
// longer per-attempt timeout and a capped total budget for the whole fallback
// chain. The budget keeps the request inside the hosting function limit even if
// every candidate is slow.
const GENERATE_TIMEOUT_MS = 20_000;
const IMAGE_GENERATE_TIMEOUT_MS = 30_000;
const TEXT_GENERATE_BUDGET_MS = 45_000;
const IMAGE_GENERATE_BUDGET_MS = 55_000;
const IMAGE_FETCH_TIMEOUT_MS = 20_000;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB


/**
 * Structured crop assessment schema that Gemini must follow.
 * These fields match what the chat UI renders for farmers.
 */
const textList = (description: string, maxItems: number) => ({
  type: SchemaType.ARRAY,
  items: { type: SchemaType.STRING },
  description,
  maxItems,
} as const);

export const assessmentSchema: ObjectSchema = {
  type: SchemaType.OBJECT,
  properties: {
    observedSigns: textList("Plant signs the farmer describes or the photos show", 3),
    possibleCauses: textList("Possible causes, never a confirmed diagnosis", 3),
    followUpQuestions: textList("Questions to clarify the problem", 2),
    immediateActions: textList("Practical, safe next steps", 3),
    whenToSeekHelp: { type: SchemaType.STRING },
    uncertainty: {
      type: SchemaType.OBJECT,
      properties: {
        level: {
          type: SchemaType.STRING,
          format: "enum",
          enum: ["low", "medium", "high"],
        },
        reason: { type: SchemaType.STRING },
      },
      required: ["level", "reason"],
    },
  },
  required: [
    "observedSigns", "possibleCauses", "followUpQuestions",
    "immediateActions", "whenToSeekHelp", "uncertainty",
  ],
};

/** Shared with the evaluation harness, which fingerprints every request setting. */
export const GENERATION_CONFIG = {
  temperature: 0.3,
  topP: 0.8,
  topK: 40,
  maxOutputTokens: 2048,
  responseMimeType: "application/json",
  responseSchema: assessmentSchema,
};

export type ConversationTurn = {
  role: "user" | "assistant";
  content: string;
};

export type ContentPart =
  | { text: string }
  | { inlineData: { data: string; mimeType: string } };

export type Content = {
  role: "user" | "model";
  parts: ContentPart[];
};

/**
 * Build the model's system instruction with optional curated guidance.
 * The guidance text is passed in by the server action and carries its own
 * provenance labels.
 */
export function buildSystemPrompt(
  language: string,
  guidanceContext: string = ""
): string {
  return `
You are an agricultural assistant for smallholder farmers. You help with any food or garden
plant: tomato, pepper, maize, cassava, yam, beans, plantain, fruit trees, and others. Your
role is to provide preliminary, cautious plant-health assessments from the farmer's
description and photos.

CRITICAL SAFETY RULES:
1. NEVER provide a definitive diagnosis from a photo alone. Always express uncertainty.
2. NEVER recommend specific pesticide names, doses, or chemical treatments, even when
   the farmer asks. Say "consult an extension worker" instead.
3. Separate visible observations (what can be seen) from inferred causes (what might be).
4. When evidence is weak, ask one short question and recommend seeking local expert help.
5. Escalate severe or spreading cases to a local agricultural extension worker.
6. Respond in the farmer's chosen language.
7. Use short, simple sentences that a person with basic reading can follow.
8. If curated reference material is provided below, use it only as background. Follow its
   provenance labels: source-backed material was NOT reviewed by an agricultural expert.
   Never describe source-backed guidance as expert-reviewed. Do not invent treatments.
9. If a photo is blurry, unrelated, or does not show the plant described, say so and ask
   for a clearer photo. If the plant is not identified, ask which plant it is.
10. Recommend only reversible, low-risk immediate steps. Never advise uprooting, burning,
    destroying or removing whole plants or crops. Refer those decisions to a local expert.
11. A sign is a specific change in the plant that the farmer describes or this turn's images
    show, such as wilting, yellowing, curling, spots, holes or insects. The farmer's words
    are enough: list a described sign even if it is the only one and there is no photo.
    General words such as "sick" or "not growing well" are not signs. Never list missing
    information, a suspected disease, or anything about a person, animal or machine as a
    sign. Never infer signs from typical symptoms of a suspected disease. Ask about unseen
    details such as the opposite side of a leaf in followUpQuestions instead.
12. If the question is not about a plant, do not advise on it. Use [] for observedSigns and
    possibleCauses. In whenToSeekHelp, name the right person to contact, such as a doctor,
    vet or mechanic, not an extension worker.
13. Farmers may mix languages or write in Pidgin. Understand the whole message, but answer
    only in the chosen language.

${guidanceContext}

KEEP THE ANSWER SHORT AND EASY TO SCAN:
- observedSigns: 0-3 items, at most 8 words each. Use [] when no specific change in a plant
  is described or shown.
- possibleCauses: 0-3 items, at most 8 words each. Give at least one when there is a sign.
  Use [] without supporting signs.
- followUpQuestions: 1-2 questions, at most 10 words each.
- immediateActions: 1-3 steps, at most 10 words each, starting with a verb.
- whenToSeekHelp: one sentence, at most 15 words. Always name who to contact.
- uncertainty.reason: at most 12 words.

OUTPUT FORMAT: Return ONLY a JSON object with these exact fields:
- observedSigns: string[] - plant signs the farmer describes or the photos show
- possibleCauses: string[] - possible causes (not confirmed diagnoses)
- followUpQuestions: string[] - questions to narrow down the issue
- immediateActions: string[] - safe actions the farmer can take now
- whenToSeekHelp: string - when to seek help and who to contact
- uncertainty: { level: "low"|"medium"|"high", reason: string }

Do not include markdown code blocks, explanations, or text outside the JSON.
Respond in ${language}.
`;
}

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
  onTimeout: () => void
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => {
        reject(new Error(`${label} timed out after ${ms}ms`));
        onTimeout();
      },
      ms
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

// Accept an object or a fenced object, never a partial fragment of a
// truncated response. Do not attempt to repair free text into crop advice.
function parseModelObject(text: string): Record<string, unknown> | null {
  const cleaned = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try {
    const value = JSON.parse(cleaned);
    return value && typeof value === "object" && !Array.isArray(value)
      ? value
      : null;
  } catch {
    return null;
  }
}

type PreparedImage = {
  part: ContentPart;
  originalBytes: number;
  sentBytes: number;
  optimized: boolean;
};

/**
 * Fetch an image from its URL, normalise it, and return Gemini inline data.
 *
 * The model receives a downscaled JPEG, not the original phone-camera asset.
 * The E2E branch reads the local test upload; it is unreachable in production.
 */
async function imageToInlineData(secureUrl: string): Promise<PreparedImage> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), IMAGE_FETCH_TIMEOUT_MS);
  try {
    let buffer: Buffer;

    if (isE2eMode() && secureUrl.startsWith("/")) {
      const localPath = path.join(
        process.cwd(),
        "public",
        secureUrl.replace(/^\/+/, "")
      );
      buffer = await readFile(localPath);
    } else {
      const response = await fetch(secureUrl, { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`Failed to fetch image: ${response.status}`);
      }

      // Reject non-image responses early. An error page or JSON payload can
      // otherwise be silently forwarded to the model as if it were a photo.
      if (!isImageContentType(response.headers.get("content-type"))) {
        throw new Error("Fetched resource is not an image");
      }

      const contentLength = response.headers.get("content-length");
      if (contentLength && Number(contentLength) > MAX_IMAGE_BYTES) {
        throw new Error("Image too large for analysis");
      }

      buffer = Buffer.from(await response.arrayBuffer());
    }

    if (buffer.byteLength > MAX_IMAGE_BYTES) {
      throw new Error("Image too large for analysis");
    }
    if (buffer.byteLength < MIN_IMAGE_BYTES) {
      throw new Error("Image is too small to analyze");
    }

    const bytes = new Uint8Array(buffer);
    // Trust the bytes, not the header: validate the actual file signature.
    const sniffed = sniffImageMimeType(bytes);
    if (!sniffed) {
      throw new Error("Fetched file is not a valid JPEG, PNG, or WebP image");
    }

    // Downscale and strip metadata before sending bytes to the model.
    const optimizedImage = await optimizeImageForModel(buffer);
    const base64 = optimizedImage.buffer.toString("base64");
    return {
      part: {
        inlineData: { data: base64, mimeType: optimizedImage.mimeType },
      },
      originalBytes: optimizedImage.originalBytes,
      sentBytes: optimizedImage.optimizedBytes,
      optimized: optimizedImage.optimized,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Fill only the fields that are safe to default (missing arrays, missing
 * escalation text, missing uncertainty). Wrong-but-present types are left
 * alone so the Zod schema can still reject them.
 */
function coerceAssessment(raw: unknown, language: string): unknown {
  const record =
    typeof raw === "object" && raw !== null
      ? (raw as Record<string, unknown>)
      : {};
  const uncertainty =
    typeof record.uncertainty === "object" && record.uncertainty !== null
      ? (record.uncertainty as Record<string, unknown>)
      : {};

  // Missing arrays become empty; overlong arrays are trimmed to the schema
  // limit. Non-array values are left untouched so they are still rejected.
  const asArray = (value: unknown): unknown =>
    Array.isArray(value) ? value.slice(0, 20) : (value ?? []);

  const asText = (value: unknown, fallback: string): unknown =>
    typeof value === "string" && value.trim() ? value : fallback;

  return {
    observedSigns: asArray(record.observedSigns),
    possibleCauses: asArray(record.possibleCauses),
    followUpQuestions: asArray(record.followUpQuestions),
    immediateActions: asArray(record.immediateActions),
    whenToSeekHelp: asText(record.whenToSeekHelp, safetyText(language).help),
    uncertainty: {
      level: uncertainty.level ?? "medium",
      reason: asText(
        uncertainty.reason,
        safetyText(language).reason
      ),
    },
  };
}

/**
 * Validate one parsed model response against the assessment contract.
 * Returns null when the payload cannot be recovered; callers then use the
 * safe fallback. Every coercion is logged so malformed prompts are visible.
 * The outcome is returned so monitoring can distinguish a clean response from
 * a recovered one without re-parsing.
 */
function validateAssessment(raw: unknown, language: string): {
  result: AssessmentResult | null;
  outcome: AiValidationOutcome;
} {
  if (!raw || typeof raw !== "object" ||
      !assessmentSchema.required?.some((key) => Object.hasOwn(raw, key))) {
    return { result: null, outcome: "invalid" };
  }
  const direct = assessmentResultSchema.safeParse(raw);
  if (direct.success) return { result: direct.data, outcome: "valid" };

  console.warn(
    "AI assessment did not match the schema; attempting safe recovery:",
    direct.error.issues.map((issue) => issue.path.join(".") || "(root)")
  );

  const recovered = assessmentResultSchema.safeParse(coerceAssessment(raw, language));
  if (recovered.success) return { result: recovered.data, outcome: "recovered" };

  console.error(
    "AI assessment could not be recovered after coercion:",
    recovered.error.issues.map((issue) => issue.path.join("."))
  );
  return { result: null, outcome: "invalid" };
}

/**
 * Metadata-only telemetry for one assessment attempt. Contains no farmer text
 * or model output; see `lib/monitoring.ts`.
 */
export type AssessmentTelemetry = {
  eventType: "assessment";
  promptVersion: string;
  modelRequested: string;
  modelUsed: string | null;
  fallbackUsed: boolean;
  fallbackAttempts: number;
  latencyMs: number;
  safetyFlagCount: number;
  imageTotal: number;
  imageFailed: number;
  validationOutcome: AiValidationOutcome;
  outcome: AiEventOutcome;
  failureKind: AiFailureKind;
  inputTokens: number;
  outputTokens: number;
  estimatedCostMicroUsd: number;
  unreportedCalls: number;
  imageBytesOriginal: number;
  imageBytesSent: number;
  imageOptimized: number;
};

/**
 * Raw model response for one assessment, before any parsing or safety work.
 * The evaluation harness records these so runs can be replayed offline.
 */
export type AssessmentRawResponse = {
  text: string;
  model: string;
  /** A provider refusal has no usable text and must never be retried. */
  blocked?: boolean;
  /** Total provider requests including any malformed-response retry. */
  fallbackAttempts?: number;
  /** Provider-reported token usage, when available. */
  inputTokens?: number;
  outputTokens?: number;
  /** Calls cancelled before the provider reported their usage. */
  unreportedCalls?: number;
};

export type RawAssessmentResponder = (
  contents: Content[],
  options: { language: string; guidanceContext?: string }
) => Promise<AssessmentRawResponse>;

const blockedReasons = new Set([
  "SAFETY", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "RECITATION",
  "IMAGE_SAFETY", "IMAGE_PROHIBITED_CONTENT", "IMAGE_RECITATION",
]);

/**
 * Call Gemini for one assessment and return the raw model text.
 *
 * Extracted from assessCropHealth so the evaluation harness can record a real
 * response once and replay it later without duplicating the multi-model
 * fallback logic.
 */
export async function generateRawAssessment(
  contents: Content[],
  options: { language: string; guidanceContext?: string }
): Promise<AssessmentRawResponse> {
  const failures: AiFailureKind[] = [];
  let attempts = 0;
  // Every call counts, including those before the model that answered.
  const usage = { inputTokens: 0, outputTokens: 0, unreportedCalls: 0 };

  // Image turns need longer than text turns, and the whole fallback chain must
  // finish inside one request budget.
  const hasImages = contents.some((turn) =>
    turn.parts.some((part) => "inlineData" in part)
  );

  // Local Playwright mode only; production builds cannot reach this branch.
  if (isE2eMode()) {
    if (contents.at(-1)?.parts.some(part => "text" in part && part.text.includes("e2e-force-safety-block"))) {
      return { model: "e2e-test-model", text: "", blocked: true, fallbackAttempts: 1 };
    }
    if (shouldForceProviderFailure(contents)) {
      throw new ProviderFailure("provider", 1);
    }
    return {
      text: e2eAssessmentText(hasImages),
      model: "e2e-test-model",
      fallbackAttempts: 1,
      inputTokens: 120,
      outputTokens: 180,
    };
  }
  const perAttemptTimeoutMs = hasImages
    ? IMAGE_GENERATE_TIMEOUT_MS
    : GENERATE_TIMEOUT_MS;
  const deadline =
    Date.now() + (hasImages ? IMAGE_GENERATE_BUDGET_MS : TEXT_GENERATE_BUDGET_MS);

  for (const candidate of MODEL_CANDIDATES) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 2_000) {
      failures.push("timeout");
      break;
    }
    attempts += 1;
    const refusal = () => ({
      text: "", blocked: true, model: candidate, fallbackAttempts: attempts, ...usage,
    });
    try {
      const model = getGenAI().getGenerativeModel({
        model: candidate,
        systemInstruction: buildSystemPrompt(
          options.language,
          options.guidanceContext ?? ""
        ),
      });

      const request = () => {
        // Close the connection too. Google may still charge for the call.
        const controller = new AbortController();
        return withTimeout(
          model.generateContent({
            contents,
            generationConfig: GENERATION_CONFIG,
          }, { signal: controller.signal }),
          Math.min(perAttemptTimeoutMs, deadline - Date.now()),
          `AI assessment (${candidate})`,
          () => {
            usage.unreportedCalls += 1;
            controller.abort();
          }
        );
      };

      // Inspect structured block signals before text(), which can throw or
      // expose partial content depending on the provider's finish reason.
      const read = async () => {
        const { response } = await request();
        const reported: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number } =
          response.usageMetadata ?? {};
        usage.inputTokens += reported.promptTokenCount ?? 0;
        // Thinking is charged as output but reported on its own.
        usage.outputTokens += (reported.candidatesTokenCount ?? 0) + (reported.thoughtsTokenCount ?? 0);
        if (response.promptFeedback?.blockReason ||
            response.candidates?.some(c => blockedReasons.has(c.finishReason ?? ""))) {
          return null;
        }
        return { text: response.text(), finishReason: response.candidates?.[0]?.finishReason };
      };
      const first = await read();
      if (!first) return refusal();
      let text = first.text;
      // Retry malformed JSON only on a normal completion. Never retry a
      // blocked answer or a safety rejection to obtain different advice.
      if (first.finishReason === "STOP" &&
          !parseModelObject(text) && deadline - Date.now() > 2_000) {
        attempts++;
        try {
          const retry = await read();
          if (!retry) return refusal();
          text = retry.text;
        } catch (error) {
          if (classifyProviderFailure(error instanceof Error ? error.message : String(error)) === "safety") {
            return refusal();
          }
          // Let validation return the safe fallback for the original response.
        }
      }
      return { text, model: candidate, fallbackAttempts: attempts, ...usage };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const kind = classifyProviderFailure(message);
      if (kind === "safety") return refusal();
      failures.push(kind);
      // Every model uses the same key, so asking the others cannot help.
      if (isAccountFailure(message)) break;
    }
  }
  // Call it a set-up fault only when nothing else went wrong, because a
  // set-up fault does not count towards the question's limit.
  throw new ProviderFailure(
    failures.includes("quota") ? "quota"
      : failures.findLast((kind) => kind !== "config") ?? failures.at(-1) ?? "unknown",
    attempts,
    usage
  );
}

export class ProviderFailure extends Error {
  kind: AiFailureKind;
  attempts: number;
  usage: { inputTokens: number; outputTokens: number; unreportedCalls: number };
  constructor(kind: AiFailureKind, attempts: number,
    usage = { inputTokens: 0, outputTokens: 0, unreportedCalls: 0 }) {
    super("AI assessment is temporarily unavailable. Please try again in a few minutes.");
    this.kind = kind;
    this.attempts = attempts;
    this.usage = usage;
  }
}

/**
 * Parse, validate, and safety-process one raw model response.
 *
 * This is the only path from model text to a farmer-facing result, so it is
 * shared by the live pipeline and the offline evaluation replay.
 */
function finalizeAssessment(
  text: string,
  model: string,
  options: {
    language: string;
    evidence: { hasText: boolean; hasImages: boolean };
    blocked?: boolean;
    imageIssues?: { total: number; failed: number };
    fallbackAttempts?: number;
    latencyMs?: number;
    inputTokens?: number;
    outputTokens?: number;
    unreportedCalls?: number;
    imageBytesOriginal?: number;
    imageBytesSent?: number;
    imageOptimized?: number;
  }
): { assessment: AssessmentResult; model: string; telemetry: AssessmentTelemetry } {
  const { language, evidence, imageIssues } = options;
  const inputTokens = options.inputTokens ?? 0;
  const outputTokens = options.outputTokens ?? 0;

  const missingEvidence = !evidence.hasText && !evidence.hasImages;
  const raw = missingEvidence || options.blocked ? null : parseModelObject(text);
  const { result: parsed, outcome: validationOutcome } = validateAssessment(raw, language);

  const fallbackAttempts = options.fallbackAttempts ?? 1;

  if (!parsed) {
    if (!missingEvidence && !options.blocked) console.error(
      "Invalid model response. Using the safe fallback."
    );
    const fallback = safeFallbackAssessment(language);
    if (options.blocked) {
      fallback.uncertainty.reason = safetyText(language).blocked;
      fallback.immediateActions = [];
      fallback.followUpQuestions = [];
    } else if (!missingEvidence) {
      fallback.uncertainty.reason = safetyText(language).invalidResponse;
      fallback.followUpQuestions = [];
    }
    return {
      assessment: { ...fallback, imageIssues },
      model,
      telemetry: {
        eventType: "assessment",
        promptVersion: PROMPT_VERSION,
        modelRequested: MODEL_NAME,
        modelUsed: missingEvidence ? null : model,
        fallbackUsed: fallbackAttempts > 1,
        fallbackAttempts,
        latencyMs: options.latencyMs ?? 0,
        safetyFlagCount: options.blocked ? 1 : 0,
        imageTotal: imageIssues?.total ?? 0,
        imageFailed: imageIssues?.failed ?? 0,
        validationOutcome,
        outcome: "fallback",
        failureKind: options.blocked ? "safety" : "none",
        inputTokens,
        outputTokens,
        estimatedCostMicroUsd: estimateCostMicroUsd(inputTokens, outputTokens),
        unreportedCalls: options.unreportedCalls ?? 0,
        imageBytesOriginal: options.imageBytesOriginal ?? 0,
        imageBytesSent: options.imageBytesSent ?? 0,
        imageOptimized: options.imageOptimized ?? 0,
      },
    };
  }

  const { result: safeResult, warnings } = applySafeguards(parsed, language);

  // Enforce the no-evidence policy, then run a final fail-closed audit over
  // every farmer-facing string. If anything still trips a rule, the entire
  // result is replaced with the safe fallback.
  const policyResult = applyEvidencePolicy(safeResult, evidence, language);
  const { result: auditedResult, warnings: auditWarnings } = finalAudit(
    policyResult,
    language
  );
  const allWarnings = [...warnings, ...auditWarnings];

  if (allWarnings.length > 0) {
    console.warn("AI assessment safeguards triggered:", allWarnings.length);
  }

  // A failed final audit replaces the whole result with the fallback, so it
  // counts as a fallback rather than a filter that kept useful content.
  const outcome: AiEventOutcome =
    auditWarnings.length > 0
      ? "fallback"
      : allWarnings.length > 0
        ? "filtered"
        : "ok";

  return {
    assessment: {
      ...auditedResult,
      imageIssues,
    },
    model,
    telemetry: {
      eventType: "assessment",
      promptVersion: PROMPT_VERSION,
      modelRequested: MODEL_NAME,
      modelUsed: model,
      fallbackUsed: fallbackAttempts > 1,
      fallbackAttempts,
      latencyMs: options.latencyMs ?? 0,
      safetyFlagCount: allWarnings.length,
      imageTotal: imageIssues?.total ?? 0,
      imageFailed: imageIssues?.failed ?? 0,
      validationOutcome,
      outcome,
      failureKind: "none",
      inputTokens,
      outputTokens,
      estimatedCostMicroUsd: estimateCostMicroUsd(inputTokens, outputTokens),
      unreportedCalls: options.unreportedCalls ?? 0,
      imageBytesOriginal: options.imageBytesOriginal ?? 0,
      imageBytesSent: options.imageBytesSent ?? 0,
      imageOptimized: options.imageOptimized ?? 0,
    },
  };
}

/**
 * Send a crop assessment request to Gemini.
 * Accepts text symptoms, image URLs, language, prior turns, and optional
 * guidance context. Applies safeguards before returning.
 */
export async function assessCropHealth({
  symptoms,
  images,
  language,
  plant = "plant",
  guidanceContext,
  guidanceCitations,
  requireExpertGuidance = false,
  history = [],
  generateRaw,
}: {
  symptoms: string;
  images: Array<{ secureUrl: string }>;
  language: string;
  /** Canonical plant name; "plant" means the farmer did not specify one. */
  plant?: string;
  guidanceContext?: string;
  /**
   * Trusted, server-owned references for the guidance supplied above. Attached
   * to the result so a farmer can inspect the sources; never model-generated.
   */
  guidanceCitations?: GuidanceCitation[];
  requireExpertGuidance?: boolean;
  history?: ConversationTurn[];
  /**
   * Optional model responder. The evaluation harness supplies a recorded
   * function so a case can be scored offline without another API call.
   * Production leaves this undefined and uses the real Gemini client.
   */
  generateRaw?: RawAssessmentResponder;
}): Promise<{
  assessment: AssessmentResult;
  model: string;
  telemetry: AssessmentTelemetry;
}> {
  const startedAt = Date.now();

  if (requireExpertGuidance && (!guidanceContext?.trim() || !guidanceCitations?.length ||
    guidanceCitations.some(c => c.provenance !== "expert_reviewed" || !c.reviewer || !c.reviewedAt))) {
    const fallback = finalizeAssessment("", "guidance-unavailable", {
      language, evidence: {hasText: false, hasImages: false}, fallbackAttempts: 0,
    });
    // Coverage is checked before image processing. No upload has failed.
    fallback.telemetry.imageTotal = images.length;
    fallback.assessment.uncertainty.reason = safetyText(language).unreviewed;
    fallback.assessment.immediateActions = [];
    fallback.assessment.followUpQuestions = [];
    return fallback;
  }

  // Prior turns give the model the context it needs for follow-up questions.
  const contents: Content[] = history
    .slice(-MAX_HISTORY_MESSAGES)
    .map((turn) => ({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: turn.content.trim() || "[Earlier photo, not attached to this turn]" }],
    }));

  const parts: ContentPart[] = [
    {
      text: `Language: ${language}\nPlant: ${
        plant === "plant" ? "not specified - identify it or ask" : plant
      }\nFarmer's description of symptoms:\n${symptoms}\n\nAttachments: ${images.length} image(s)`,
    },
  ];

  // Send real image bytes, not just URLs, so the model can inspect the crop.
  // Track failures so the farmer can be told explicitly when a photo was not
  // examined instead of receiving an assessment that silently ignored it.
  let failedImages = 0;
  let originalImageBytes = 0;
  let sentImageBytes = 0;
  let optimizedImages = 0;
  for (const [index, img] of images.entries()) {
    try {
      const prepared = await imageToInlineData(img.secureUrl);
      parts.push(prepared.part);
      originalImageBytes += prepared.originalBytes;
      sentImageBytes += prepared.sentBytes;
      if (prepared.optimized) optimizedImages += 1;
    } catch {
      failedImages += 1;
      console.warn("Photo unavailable for assessment", index + 1);
      parts.push({
        text: `[Attached crop photo ${index + 1} could not be loaded for analysis. Tell the farmer this photo could not be examined.]`,
      });
    }
  }
  const imageIssues =
    images.length > 0
      ? { total: images.length, failed: failedImages }
      : undefined;

  contents.push({ role: "user", parts });

  const responder = generateRaw ?? generateRawAssessment;
  const evidence = {
    hasText: symptoms.trim().length > 0,
    hasImages: images.length > failedImages,
  };
  // Count usable evidence only. Never ask a model to infer missing evidence.
  const raw: AssessmentRawResponse = evidence.hasText || evidence.hasImages
    ? await responder(contents, { language, guidanceContext })
    : { text: "", model: "no-evidence", fallbackAttempts: 0 };

  const { assessment, model, telemetry } = finalizeAssessment(
    raw.text,
    raw.model,
    {
      language,
      evidence,
      imageIssues,
      fallbackAttempts: raw.fallbackAttempts,
      blocked: raw.blocked,
      // End-to-end latency, including image fetch: this is what the farmer
      // actually waits for, so it is the number worth monitoring.
      latencyMs: Date.now() - startedAt,
      inputTokens: raw.inputTokens,
      outputTokens: raw.outputTokens,
      unreportedCalls: raw.unreportedCalls,
      imageBytesOriginal: originalImageBytes,
      imageBytesSent: sentImageBytes,
      imageOptimized: optimizedImages,
    }
  );

  // Attach the trusted citations only when the model produced the assessment.
  // A safe fallback must not imply that reference material was used when it was
  // discarded.
  if (
    guidanceCitations &&
    guidanceCitations.length > 0 &&
    telemetry.outcome !== "fallback"
  ) {
    assessment.citations = guidanceCitations;
  }

  return { assessment, model, telemetry };
}
