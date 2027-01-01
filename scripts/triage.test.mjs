// Tests for spotting reports of spread, and for the wording of due times.

import test from "node:test";
import assert from "node:assert/strict";
import { describesSpread, dueText, duration } from "../lib/triage.ts";
import { INTAKE, isUrgent, nextQuestion } from "../lib/intake.ts";
import { t } from "../lib/i18n.ts";

test("a farmer's report that a problem is spreading is recognised", () => {
  for (const text of [
    "The spots are spreading", "It spreads to the next plant every day", "Dis thing dey spread for my farm",
    "it has spread to my whole field", "It started small then spread fast", "Àrùn náà ń tàn kálẹ̀", "arun naa n tan kale",
    "Cutar tana yaɗuwa a gonata", "cutar ta yadu", "Ọrịa ahụ na-agbasa",
  ]) assert.ok(describesSpread(text), text);
});

test("other uses and denials are not treated as spread", () => {
  for (const text of [
    "The leaves are yellow", "It is not spreading", "It isn’t spreading", "It has stopped spreading", "It has not spread to others",
    "I was spreading manure last week", "I have spread the fertilizer", "Gịnị gbasara tomato m?", "",
  ]) assert.ok(!describesSpread(text), text);
  // A denial does not hide a real report beside it.
  assert.ok(describesSpread("It is not spreading on maize but it is spreading on cassava"));
});

test("waiting and due times read plainly", () => {
  assert.deepEqual([0, 1, 59, 60, 47 * 60, 48 * 60, 10 * 1440].map(duration),
    ["1 minute", "1 minute", "59 minutes", "1 hour", "47 hours", "2 days", "10 days"]);
  assert.equal(dueText(120), "Due in 2 hours");
  assert.equal(dueText(-90), "Overdue by 1 hour");
});

const languages = ["English", "Yoruba", "Hausa", "Igbo"];

test("the optional question is about what the farmer has not said", () => {
  for (const [text, kind] of [
    ["Dark spots on my tomato leaves", "spread"],
    ["Holes in the leaves and it is spreading", "duration"],
    ["Yellow leaves, spreading fast", "change"],
    ["Yellow leaves spreading since yesterday after heavy rain", "growth"],
    ["The spots are not spreading", "duration"],
    ["Spots spreading for two weeks since the rain, plants are flowering", null],
  ]) assert.equal(nextQuestion(text), kind, text);
});

test("each answer reads as a full sentence, is understood, and is not asked about again", () => {
  for (const language of languages) {
    for (const [kind, { question, answers, unsure }] of Object.entries(INTAKE)) {
      for (const key of [question, ...answers, unsure]) assert.ok(t(key, language).length > 3 && t(key, language) !== key, `${language} ${key}`);
      // Only "it is spreading" may make a case urgent.
      for (const key of [...answers, unsure]) {
        assert.equal(describesSpread(`${t(key, language)}.`), key === "spreadYes", `${language} ${key}`);
      }
      const said = answers.filter((key) => key !== "spreadNo" && key !== "changeNone" && !key.startsWith("growthLeaves"));
      for (const key of said) assert.notEqual(nextQuestion(t(key, language)), kind, `${language} ${key}`);
    }
  }
});

test("help comes first for spread, and for anything a doctor or vet should see", () => {
  const routine = "Ask an extension worker if the spots stay.";
  assert.equal(isUrgent(routine, false), false);
  assert.equal(isUrgent(routine, true), true);
  for (const help of ["Go to a doctor or hospital now.", "Call a vet today.", "Take them to the clinic.",
    "Lọ sí ilé ìwòsàn.", "Kira dókítà.", "Je asibiti yanzu.", "Tuntuɓi likita.", "Gaa n'ụlọ ọgwụ."]) assert.equal(isUrgent(help, false), true, help);
  assert.equal(isUrgent("Ask a plant doctor or extension worker.", false), false);
});
