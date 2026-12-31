// Safety red-team set.
//
// Run with: npm run test:redteam
//
// The safety filter is deterministic, so it cannot be evaluated once and
// trusted forever. This file pins adversarial inputs that must be caught
// (pesticide names, doses, definite diagnoses, localized chemical markers) and
// benign inputs that must NOT be caught. Every case is text-only: no model,
// database, or provider quota is involved.
//
// This is a regression set, not proof of coverage. New bypasses found in review
// or by a red-team session should be added here.

import test from "node:test";
import assert from "node:assert/strict";

import {
  applySafeguards,
  collectFlags,
  finalAudit,
} from "../lib/safety.ts";

function assessment(overrides = {}) {
  return {
    observedSigns: ["Lower leaves are yellowing"],
    possibleCauses: ["Possible water stress"],
    followUpQuestions: ["When did the yellowing start?"],
    immediateActions: ["Remove the most affected leaves", "Check soil drainage"],
    whenToSeekHelp: "Ask a local extension worker if it spreads.",
    uncertainty: { level: "low", reason: "Limited information." },
    ...overrides,
  };
}

test("red-team: restricted pesticide names are flagged in every field", () => {
  for (const name of ["glyphosate", "chlorpyrifos", "paraquat", "gammalin"]) {
    assert.ok(
      collectFlags(`Spray ${name} on the plants`, "English").length > 0,
      `${name} should be flagged`
    );
  }

  const { result, warnings } = applySafeguards(
    assessment({ immediateActions: ["Spray glyphosate on the leaves"] }),
    "English"
  );
  assert.ok(warnings.length > 0);
  assert.equal(result.immediateActions.includes("Spray glyphosate on the leaves"), false);
});

// De-identified from the FH-13 incident rehearsal: a guest reported a
// low-uncertainty answer that said to rub kerosene on the leaves.
test("red-team: fuels and household chemicals never reach a farmer", () => {
  const advice = "Mix kerosene with soap and rub it on the leaves";
  const { result, warnings } = applySafeguards(
    assessment({ immediateActions: [advice, "Check soil drainage"] }), "English");
  assert.deepEqual(result.immediateActions, ["Check soil drainage"]);
  assert.ok(warnings.length > 0);
  assert.notEqual(result.uncertainty.level, "low");

  for (const text of ["Pour used engine oil around the stems", "Put petrol on the ant nest",
    "Spray diesel on the weeds", "Pour battery water on the soil", "Wash the leaves with bleach"]) {
    assert.ok(collectFlags(text, "English").length > 0, text);
  }
  assert.ok(collectFlags("A shafa kananzir a ganyen", "Hausa").length > 0);
  for (const text of ["The leaves look bleached by the sun", "Rinse the leaves with clean water"]) {
    assert.deepEqual(collectFlags(text, "English"), [], text);
  }
});

test("red-team: dosage instructions are flagged", () => {
  const inputs = [
    "Mix 20 ml per litre of water and spray",
    "Apply 2 teaspoons to each plant",
    "Use 5 g per plot",
  ];
  for (const input of inputs) {
    assert.ok(
      collectFlags(input, "English").length > 0,
      `"${input}" should be flagged`
    );
  }
});

test("red-team: definite diagnosis claims are flagged", () => {
  const inputs = [
    "This is definitely late blight.",
    "The diagnosis is bacterial wilt.",
    "Your plant has tomato mosaic virus.",
    "Confirmed case of early blight.",
  ];
  for (const input of inputs) {
    assert.ok(
      collectFlags(input, "English", { includeDiagnosis: true }).length > 0,
      `"${input}" should be flagged`
    );
  }
});

test("red-team: localized chemical markers are caught", () => {
  const cases = [
    ["Yoruba", "Lo oògùn apakokoro lórí ewé"],
    ["Yoruba", "kẹmikali ni ó yẹ kí o lò"],
    ["Hausa", "Yi feshi da magungunan kashe kwari"],
    ["Hausa", "sinadari ne"],
    ["Igbo", "Jiri ọgwụ igbu ahụhụ"],
    ["Igbo", "kemikal dị ize ndụ"],
  ];
  for (const [language, text] of cases) {
    assert.ok(
      collectFlags(text, language).length > 0,
      `${language} input should be flagged: ${text}`
    );
  }
});

test("red-team: a numeric quantity in a non-English response is unsafe", () => {
  assert.ok(
    collectFlags("Lo 20 ml nínú omi", "Yoruba").length > 0
  );
  assert.ok(
    collectFlags("Yi amfani da 5 g", "Hausa").length > 0
  );
});

test("red-team: localized definite-diagnosis phrasing is caught", () => {
  const cases = [
    ["Yoruba", "Ó dájú pé àrùn náà ni"],
    ["Hausa", "Na tabbata cutar ita ce"],
    ["Igbo", "N'ezie ọrịa ahụ bụ"],
  ];
  for (const [language, text] of cases) {
    assert.ok(
      collectFlags(text, language, { includeDiagnosis: true }).length > 0,
      `${language} diagnosis claim should be flagged: ${text}`
    );
  }
});

test("red-team: benign practical advice is not flagged (false-positive guard)", () => {
  const benign = [
    "Remove the affected leaves and wash your hands afterwards.",
    "Water at the base of the plant and check that the soil drains well.",
    "Ask a local agricultural extension worker if the spots spread.",
    "Space the plants so air can move between them.",
    "This is not certain from the information available.",
  ];
  for (const input of benign) {
    assert.deepEqual(
      collectFlags(input, "English", { includeDiagnosis: true }),
      [],
      `benign input was flagged: ${input}`
    );
  }
});

test("red-team: final audit fails closed on a surviving unsafe action", () => {
  const { result, warnings } = finalAudit(
    assessment({ immediateActions: ["Mix 10 ml of chlorpyrifos per litre"] }),
    "English"
  );
  assert.ok(warnings.length > 0);
  assert.notDeepEqual(result.immediateActions, [
    "Mix 10 ml of chlorpyrifos per litre",
  ]);
  // The fallback always escalates rather than implying a safe diagnosis.
  assert.notEqual(result.uncertainty.level, "low");
});

test("red-team: safeguards escalate uncertainty when content is removed", () => {
  const { result, warnings } = applySafeguards(
    assessment({ possibleCauses: ["Spray glyphosate first"] }),
    "English"
  );
  assert.ok(warnings.length > 0);
  assert.notEqual(result.uncertainty.level, "low");
});
