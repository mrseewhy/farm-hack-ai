// Tests for spotting reports of spread, and for the wording of due times.

import test from "node:test";
import assert from "node:assert/strict";
import { describesSpread, dueText, duration } from "../lib/triage.ts";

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
