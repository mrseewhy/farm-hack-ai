// Tests for the label that tells a grower what kind of answer they received.

import test from "node:test";
import assert from "node:assert/strict";
import { answerBasis, BASIS_LABEL } from "../lib/answer-basis.ts";
import { translations } from "../lib/i18n.ts";

const source = { provenance: "source_backed" };
const expert = { provenance: "expert_reviewed" };
const ok = { outcome: "ok" };

test("the label claims no more than the record supports", () => {
  assert.equal(answerBasis({}, ok, false), "general");
  assert.equal(answerBasis({ citations: [source] }, { outcome: "filtered" }, false), "source");
  assert.equal(answerBasis({ citations: [expert] }, ok, false), "reviewed");
  // One unreviewed reference is enough to lose the expert claim.
  assert.equal(answerBasis({ citations: [expert, source] }, ok, false), "source");
  assert.equal(answerBasis({ citations: [source] }, ok, true), "approved");
});

test("a standard message claims nothing, whatever else was recorded", () => {
  assert.equal(answerBasis({ citations: [expert] }, { outcome: "fallback" }, true), null);
});

test("older answers are labelled only from what they saved", () => {
  assert.equal(answerBasis({}, null, false), null);
  assert.equal(answerBasis({ citations: [source] }, null, false), "source");
  assert.equal(answerBasis({}, null, true), "approved");
});

test("every label exists in all four languages", () => {
  for (const language of ["English", "Yoruba", "Hausa", "Igbo"]) {
    const labels = Object.values(BASIS_LABEL).map((key) => translations[language][key]);
    assert.ok(labels.every(Boolean), language);
    assert.equal(new Set(labels).size, 4);
  }
});
