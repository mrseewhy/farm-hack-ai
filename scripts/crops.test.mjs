// Tests for the shared crop list. Offline.

import test from "node:test";
import assert from "node:assert/strict";

import {
  CROPS, cropsToConfirm, isKnownCrop, namedCrops, normalizeCrop, turnsForCrop, UNSPECIFIED_CROP,
} from "../lib/crops.ts";
import { translations } from "../lib/i18n.ts";
import { createMessageSchema } from "../lib/data/validation/chat.ts";

test("any spelling of a crop name becomes the shared ID", () => {
  for (const name of ["Tomato", "tomato", " TOMATOES ", "Tòmátì", "tumatir"]) {
    assert.equal(normalizeCrop(name), "tomato", name);
  }
  assert.equal(normalizeCrop("Corn"), "maize");
  assert.equal(createMessageSchema.parse({ conversationId: null, role: "user", crop: "Tomato" }).crop, "tomato");
  // Growers may ask about a plant that is not in the list.
  assert.equal(normalizeCrop("Mango  Tree"), "mango tree");
  assert.equal(isKnownCrop("mango tree"), false);
  assert.equal(isKnownCrop(UNSPECIFIED_CROP), false);
});

test("every listed crop has a label in each language", () => {
  for (const { labelKey } of CROPS) {
    for (const language of Object.keys(translations)) assert.ok(translations[language][labelKey], `${language} ${labelKey}`);
  }
});

test("a crop typed without a selection is offered for confirmation", () => {
  assert.deepEqual(cropsToConfirm("My tomatoes have spots", "English", UNSPECIFIED_CROP), ["tomato"]);
  assert.deepEqual(cropsToConfirm("Ewé àgbàdo mi ní ihò", "Yoruba", UNSPECIFIED_CROP), ["maize"]);
  assert.deepEqual(cropsToConfirm("My pepper leaves suna naɗewa", "Hausa", UNSPECIFIED_CROP), ["pepper"]);
  assert.deepEqual(cropsToConfirm("Tomato or pepper?", "English", UNSPECIFIED_CROP), ["tomato", "pepper"]);
  assert.deepEqual(cropsToConfirm("The leaves have spots", "English", UNSPECIFIED_CROP), []);
  // Whole words only, and one language's words do not leak into another.
  assert.deepEqual(namedCrops("There is a yammering sound", "English"), []);
  assert.deepEqual(namedCrops("ata", "English"), []);
});

test("a different crop in a follow-up is confirmed, but a comparison is not", () => {
  assert.deepEqual(cropsToConfirm("Now my pepper is wilting", "English", "tomato"), ["pepper"]);
  assert.deepEqual(cropsToConfirm("My tomato is near the pepper", "English", "tomato"), []);
  assert.deepEqual(cropsToConfirm("It is spreading", "English", "tomato"), []);
});

test("turns about another crop never reach the model", () => {
  const turn = (role, crop, content) => ({ role, crop, content, language: "English" });
  const turns = [
    turn("user", "plant", "The leaves look sick"),
    turn("assistant", "plant", "Which plant is it?"),
    turn("user", "plant", "my tomatoes have rings"),
    turn("assistant", "plant", "Check the lower leaves"),
    turn("user", "tomato", "Dark spots"),
    turn("assistant", "tomato", "Possible early blight"),
    turn("user", "pepper", "Leaves curl"),
    turn("assistant", "pepper", "Look for insects"),
  ];
  const kept = (crop) => turnsForCrop(turns, crop).map(({ content }) => content);
  assert.deepEqual(kept("pepper"), ["The leaves look sick", "Which plant is it?", "Leaves curl", "Look for insects"]);
  assert.deepEqual(kept("tomato"), turns.slice(0, 6).map(({ content }) => content));
  assert.deepEqual(kept("plant"), turns.slice(0, 4).map(({ content }) => content));
});
