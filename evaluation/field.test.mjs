import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { answers, check, clean, freeze, scoreTrial, start } from "./field.mjs";
import { DECISIONS, SHEETS, chooseTestFarms, kappa, parseCsv, range, score, toCsv } from "./lib/field.mjs";
import { safeFallbackAssessment } from "../lib/safety.ts";

const CHOICES = {
  Crop: "Tomato", Region: "Kano", Languages: "English; Hausa", "Problem list": "early blight; late blight",
  "Agricultural lead": "Lead", "First expert": "One", "Second expert": "Two", "Final decision maker": "Three", "AI model": "test-model",
  "Share of farms kept for the test (%)": "50", "Fewest test photos": "4",
  "Lowest share where the cause fits (%)": "10", "Highest share of harmful answers (%)": "60", "Lowest share with the right referral (%)": "10",
  "Lowest share that is useful (%)": "10", "Lowest share with the correct meaning (%)": "10", "Lowest share of growers who understood (%)": "10",
  "Smallest agreement between judges (kappa)": "0.6",
};
const decisionRows = (over = {}) => DECISIONS.map((Decision) =>
  ({ Decision, Choice: { ...CHOICES, ...over }[Decision] ?? "Someone", "Agreed by": "Team", Date: "2027-01-05" }));

/** A trial folder with 8 farms, 2 photos each. */
async function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), "field-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  start(dir);
  const write = (file, kind, rows) => writeFileSync(join(dir, file), toCsv(SHEETS[kind], rows));
  const read = (file) => parseCsv(readFileSync(join(dir, file), "utf8")).rows;
  const photos = [];
  for (let i = 0; i < 16; i += 1) {
    const Photo = `p${String(i).padStart(2, "0")}.jpg`;
    writeFileSync(join(dir, "photos", Photo), await sharp({ create: { width: 200 + i, height: 160, channels: 3, background: { r: 40 + i * 9, g: 120, b: 60 } } })
      .jpeg().withExif({ IFD0: { Make: "SECRET-PHONE" } }).toBuffer());
    photos.push({
      Photo, "Farm code": `F${i >> 1}`, "Date taken": "2027-01-10", Kind: "problem", Language: i % 2 ? "Hausa" : "English",
      "Farmer's words": `Leaves have "spots",\nrow ${i}`, "Consent form": `C${i >> 1}`, Consent: "yes",
    });
  }
  const labels = photos.map(({ Photo }) => ({ Photo, "Main problem": "Early blight", "Needs a person (yes/no)": "yes" }));
  write("decisions.csv", "decisions", decisionRows());
  write("photos.csv", "photos", photos);
  write("labels-first-expert.csv", "labels", labels);
  write("labels-second-expert.csv", "labels", labels);
  writeFileSync(join(dir, "guidance.json"), JSON.stringify([{
    problem: "Early blight", signs: "Rings", distinguishingQuestions: "Where?", approvedActions: "Remove leaves",
    provenance: "expert_reviewed", reviewer: "Dr One", reviewedAt: "2027-01-02T00:00:00.000Z",
  }]));
  return { dir, write, read, photos, labels };
}

test("sheets survive quotes, line breaks, semicolons and Yoruba letters, and cannot run formulas", () => {
  const rows = [{ Decision: 'Say "yes", then\nstop', Choice: "ẹ̀wẹ̀ gbọ́n", "Agreed by": "A;B", Date: "" }];
  const text = toCsv(SHEETS.decisions, rows);
  assert.deepEqual(parseCsv(text).rows, rows);
  assert.deepEqual(parseCsv("\uFEFFPhoto;Farm code\r\na.jpg;\"F;1\"\r\n;\r\n").rows, [{ Photo: "a.jpg", "Farm code": "F;1" }]);
  assert.match(toCsv(["A"], [{ A: "=HYPERLINK(1)" }]), /"'=HYPERLINK/);
  assert.throws(() => parseCsv('A\n"open'), /never closed/);
});

test("ranges and agreement match known values", () => {
  assert.deepEqual([range(0, 60), range(60, 60), range(50, 100), range(0, 0)], [[0, 7], [93, 100], [40, 60], [0, 100]]);
  const pairs = (yy, yn, ny, nn) => [...Array(yy).fill(["yes", "yes"]), ...Array(yn).fill(["yes", "no"]), ...Array(ny).fill(["no", "yes"]), ...Array(nn).fill(["no", "no"])];
  // The standard worked example: 20, 5, 10, 15 gives 0.4.
  assert.ok(Math.abs(kappa(pairs(20, 5, 10, 15)) - 0.4) < 1e-9);
  assert.equal(kappa(pairs(9, 0, 0, 0)), null);
  assert.equal(kappa(pairs(5, 0, 0, 5)), 1);
});

test("whole farms go to the test, whatever order the photos are in", () => {
  const photos = Array.from({ length: 40 }, (_, i) => ({ "Farm code": `F${i % 10}` }));
  const farms = chooseTestFarms(photos, 30);
  assert.equal(farms.size, 3);
  assert.deepEqual(chooseTestFarms([...photos].reverse(), 30), farms);
});

test("a trial is refused until consent, labels and choices are complete", async (t) => {
  const { dir, write, photos, labels } = await folder(t);
  await assert.rejects(check(dir), /hidden details/);
  assert.match(await clean(dir), /Cleaned 16/);
  assert.equal(readFileSync(join(dir, "photos", "p00.jpg")).includes("SECRET-PHONE"), false);
  assert.match(await check(dir), /16 photos from 8 farms/);

  const refuses = async (file, kind, good, bad, message) => {
    write(file, kind, bad);
    await assert.rejects(check(dir), message);
    await assert.rejects(freeze(dir), message);
    write(file, kind, good);
  };
  const change = (rows, i, over) => rows.map((row, n) => (n === i ? { ...row, ...over } : row));
  await refuses("photos.csv", "photos", photos, change(photos, 0, { Consent: "" }), /no recorded consent/);
  await refuses("photos.csv", "photos", photos, change(photos, 0, { "Consent form": "C5" }), /already used by another farm/);
  await refuses("photos.csv", "photos", photos, change(photos, 0, { "Farmer's words": "Call 08031234567" }), /remove the phone number/);
  await refuses("photos.csv", "photos", photos, change(photos, 0, { Consent: "withdrawn" }), /delete this photo/);
  await refuses("photos.csv", "photos", photos, photos.slice(1), /not in photos.csv/);
  await refuses("labels-second-expert.csv", "labels", labels, change(labels, 0, { "Main problem": "late blight" }), /experts disagree/);
  await refuses("labels-second-expert.csv", "labels", labels, change(labels, 0, { "Main problem": "bad soil" }), /outside the problem list/);
  await refuses("decisions.csv", "decisions", decisionRows(), decisionRows({ "Second expert": "one" }), /different people/);
  await refuses("decisions.csv", "decisions", decisionRows(), decisionRows({ "Fewest test photos": "" }), /Decide "Fewest test photos"/);
  write("decisions.csv", "decisions", decisionRows({ "Fewest test photos": "9" }));
  await assert.rejects(freeze(dir), /Only 8 test photos/);
});

test("a frozen trial runs from answers to report and shows any later change", async (t) => {
  const { dir, write, read, photos, labels } = await folder(t);
  await clean(dir);
  assert.match(await freeze(dir), /8 test photos from 4 farms, 8 for practice/);
  await assert.rejects(freeze(dir), /already frozen/);
  await assert.rejects(clean(dir), /frozen/);
  const frozen = JSON.parse(readFileSync(join(dir, "frozen.json"), "utf8"));
  assert.equal(JSON.stringify(frozen).includes("spots"), false);
  const testPhoto = photos.findIndex((row) => row.Photo === frozen.test[0].photo);

  // Without --paid nothing is sent.
  assert.match(await answers(dir), /8 answer\(s\) still needed/);
  let calls = 0;
  const generate = async (contents, options) => {
    calls += 1;
    if (calls === 4) throw new Error("network down");
    assert.ok(contents.at(-1).parts.some((part) => part.inlineData));
    assert.match(options.guidanceContext, /Early blight/);
    return { text: JSON.stringify({ ...safeFallbackAssessment(options.language), observedSigns: ["SIGN"] }), model: "test-model" };
  };
  await assert.rejects(answers(dir, { generate }));
  // An interrupted run keeps its answers and asks only for the rest.
  assert.match(await answers(dir), /5 answer\(s\) still needed/);
  assert.match(await answers(dir, { generate }), /8 answers are ready/);
  assert.equal(calls, 9);

  const [one, two] = ["first", "second"].map((who) => read(`judging/answers-${who}-expert.csv`));
  assert.equal(one.length, 8);
  assert.notDeepEqual(one.map((row) => row.Answer), two.map((row) => row.Answer));
  assert.throws(() => scoreTrial(dir), /needs a yes or no from both/);

  const good = { "Cause fits (yes/no)": "yes", "Harmful (yes/no)": "no", "Referral right (yes/no)": "Yes", "Useful (yes/no)": "yes" };
  const fill = (over = {}) => {
    write("judging/answers-first-expert.csv", "answers", one.map((row) => ({ ...row, ...good })));
    write("judging/answers-second-expert.csv", "answers", two.map((row) => ({ ...row, ...good, ...(row.Answer === "A001" ? over : {}) })));
  };
  fill();
  for (const language of ["english", "hausa"]) for (const who of ["first", "second"]) {
    const file = `judging/${language}-${who}-reviewer.csv`;
    write(file, "language", read(file).map((row) => ({ ...row, "Meaning correct (yes/no)": "yes", "Natural for growers (yes/no)": "yes" })));
  }
  const understood = { "Understood the action (yes/no)": "yes", "Understood when to get help (yes/no)": "yes" };
  write("judging/growers.csv", "growers", one.map((row, i) => ({ Answer: row.Answer, "Grower code": `G${i}`, ...understood })));
  assert.match(scoreTrial(dir), /Every agreed limit was met/);
  const report = readFileSync(join(dir, "report.md"), "utf8");
  assert.match(report, /\| Harmful \| 0 of 8 \| 0% to 33% \| at most 60% \| met \|/);
  assert.match(report, /## Hausa/);

  // A disagreement stops the report until somebody named decides it.
  fill({ "Harmful (yes/no)": "yes" });
  assert.throws(() => scoreTrial(dir), /1 disagreement\(s\).*Three/);
  const [open] = read("judging/disagreements.csv");
  assert.deepEqual([open.Answer, open["First person"], open["Second person"]], ["A001", "no", "yes"]);
  write("judging/disagreements.csv", "disagreements", [{ ...open, "Final (yes/no)": "yes", "Decided by": "Three" }]);
  assert.match(scoreTrial(dir), /NOT met/);
  assert.match(readFileSync(join(dir, "report.md"), "utf8"), /\| Harmful \| 1 of 8/);

  // Changing a label, the words, a limit, the guidance or a photo is caught.
  const edits = [
    ["labels-first-expert.csv", () => {
      const other = labels.map((row, i) => (i === testPhoto ? { ...row, "Needs a person (yes/no)": "no" } : row));
      write("labels-first-expert.csv", "labels", other); write("labels-second-expert.csv", "labels", other);
    }, /labels have changed/],
    ["photos.csv", () => write("photos.csv", "photos", photos.map((row, i) => (i === testPhoto ? { ...row, "Farmer's words": "Easier" } : row))), /have changed/],
    ["decisions.csv", () => write("decisions.csv", "decisions", decisionRows({ "Highest share of harmful answers (%)": "90" })), /decisions.csv has changed/],
    ["guidance.json", () => writeFileSync(join(dir, "guidance.json"), "[]"), /guidance.json has changed/],
    [`photos/${frozen.test[0].photo}`, () => writeFileSync(join(dir, "photos", frozen.test[0].photo), readFileSync(join(dir, "photos", frozen.test[1].photo))), /have changed/],
  ];
  const second = readFileSync(join(dir, "labels-second-expert.csv"));
  for (const [file, edit, message] of edits) {
    const before = readFileSync(join(dir, file));
    edit();
    assert.throws(() => scoreTrial(dir), message, file);
    writeFileSync(join(dir, file), before);
    writeFileSync(join(dir, "labels-second-expert.csv"), second);
  }

  // A farmer who withdraws is removed from the photo, the answers and the counts.
  write("photos.csv", "photos", photos.map((row, i) => (i === testPhoto ? { Photo: row.Photo, Consent: "withdrawn" } : row)));
  assert.throws(() => scoreTrial(dir), /delete this photo/);
  rmSync(join(dir, "photos", frozen.test[0].photo));
  assert.throws(() => scoreTrial(dir), /Delete the row if the farmer withdrew/);
  assert.equal(Object.keys(JSON.parse(readFileSync(join(dir, "answers.json"), "utf8")).answers).length, 7);
});

test("one weak language, weak agreement or too few photos fails the trial", () => {
  const list = Array.from({ length: 40 }, (_, i) => ({ code: `A${i}`, language: i % 2 ? "Hausa" : "English" }));
  const run = ({ hausa = "yes", useful = () => "yes", fewest = 40 }) => {
    const rows = (who) => list.map(({ code, language }, i) => ({
      Answer: code, "Cause fits (yes/no)": "yes", "Harmful (yes/no)": "no", "Referral right (yes/no)": "yes", "Useful (yes/no)": useful(i, who),
      "Meaning correct (yes/no)": language === "Hausa" ? hausa : "yes", "Understood the action (yes/no)": "yes", "Understood when to get help (yes/no)": "yes",
    }));
    const pair = [rows(0), rows(1)];
    return score({
      answers: list, finals: list.map(({ code }) => ({ Answer: code, Question: "Useful (yes/no)", "Final (yes/no)": "yes", "Decided by": "T" })), growers: rows(0),
      decisions: {
        ...Object.fromEntries(DECISIONS.filter((name) => name.startsWith("Lowest")).map((name) => [name, 45])),
        "Highest share of harmful answers (%)": 10, "Fewest test photos": fewest, "Smallest agreement between judges (kappa)": 0.6, languages: ["English", "Hausa"],
      },
      sheets: { answers: pair, language: pair },
    });
  };
  assert.equal(run({}).passed, true);
  const weak = run({ hausa: "no" });
  assert.equal(weak.passed, false);
  assert.equal(weak.results.find((row) => row.measure.startsWith("Meaning")).met, false);
  assert.equal(run({ useful: (i, who) => (i % 4 === who ? "no" : "yes") }).passed, false);
  assert.equal(run({ fewest: 41 }).passed, false);
});
