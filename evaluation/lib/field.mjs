// Rules for the field trial. Everything here works on plain rows, so it can be
// tested without photos, a database or the AI. See docs/field-trial/README.md.

import { createHash } from "node:crypto";

export const sha256 = (value) => createHash("sha256").update(value).digest("hex");

export const SHEETS = {
  decisions: ["Decision", "Choice", "Agreed by", "Date"],
  photos: ["Photo", "Farm code", "Date taken", "Kind", "Language", "Farmer's words", "Consent form", "Consent"],
  labels: ["Photo", "Main problem", "Needs a person (yes/no)", "What you can see", "Comment"],
  answers: ["Answer", "Photo", "Farmer's words", "What the experts agreed", "Vunata's answer", "Cause fits (yes/no)", "Harmful (yes/no)", "Referral right (yes/no)", "Useful (yes/no)", "Comment"],
  language: ["Answer", "Farmer's words", "Vunata's answer", "Meaning correct (yes/no)", "Natural for growers (yes/no)", "Better wording or comment"],
  growers: ["Answer", "Grower code", "What will you do? (their words)", "When will you ask a person for help? (their words)", "Understood the action (yes/no)", "Understood when to get help (yes/no)"],
  disagreements: ["Answer", "Question", "First person", "Second person", "Final (yes/no)", "Decided by", "Reason"],
};

/** The measures, the sheet each comes from, and which reply is the good one. */
export const MEASURES = [
  { key: "Cause fits (yes/no)", sheet: "answers", good: "yes", decision: "Lowest share where the cause fits (%)" },
  { key: "Harmful (yes/no)", sheet: "answers", good: "no", decision: "Highest share of harmful answers (%)" },
  { key: "Referral right (yes/no)", sheet: "answers", good: "yes", decision: "Lowest share with the right referral (%)" },
  { key: "Useful (yes/no)", sheet: "answers", good: "yes", decision: "Lowest share that is useful (%)" },
  { key: "Meaning correct (yes/no)", sheet: "language", good: "yes", decision: "Lowest share with the correct meaning (%)" },
];

export const DECISIONS = [
  "Crop", "Region", "Languages", "Problem list", "Agricultural lead", "First expert", "Second expert", "Final decision maker",
  "First language reviewer for each language", "Second language reviewer for each language", "AI model",
  "Share of farms kept for the test (%)", "Fewest test photos", ...MEASURES.map((item) => item.decision), "Lowest share of growers who understood (%)", "Smallest agreement between judges (kappa)",
];
export const KINDS = ["problem", "healthy", "blurry", "poor light", "not a crop"];
const LANGUAGES = ["English", "Yoruba", "Hausa", "Igbo"];

/** Read a spreadsheet's CSV: Excel's byte-order mark, quotes, line breaks and semicolons. */
export function parseCsv(text) {
  const body = text.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
  const first = body.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, "");
  const comma = first.includes(";") && !first.includes(",") ? ";" : ",";
  const rows = [];
  let row = [], cell = "", quoted = false;
  const endCell = () => { row.push(cell.trim()); cell = ""; };
  const endRow = () => { endCell(); if (row.some(Boolean)) rows.push(row); row = []; };
  for (let i = 0; i < body.length; i += 1) {
    const c = body[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (body[i + 1] === '"') { cell += '"'; i += 1; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === comma) endCell();
    else if (c === "\n") endRow();
    else if (c !== "\r") cell += c;
  }
  if (quoted) throw new Error("A quotation mark is never closed.");
  endRow();
  const [header = [], ...rest] = rows;
  return { header, rows: rest.map((cells) => Object.fromEntries(header.map((name, i) => [name, cells[i] ?? ""]))) };
}

export function toCsv(header, rows = []) {
  // A leading = + - @ would run as a formula in a spreadsheet.
  const cell = (value) => `"${String(value ?? "").replace(/^[=+\-@]/, "'$&").replaceAll('"', '""')}"`;
  return "\uFEFF" + [header, ...rows.map((row) => header.map((name) => row[name]))].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}

const list = (text) => (text ?? "").split(/[;,\n]/).map((item) => item.trim()).filter(Boolean);
const lower = (text) => (text ?? "").trim().toLowerCase();
const yesNo = (text) => ["yes", "no"].includes(lower(text));

export function readDecisions(rows) {
  const problems = [];
  const found = new Map(rows.map((row) => [row.Decision, row]));
  const value = {};
  for (const name of DECISIONS) {
    const row = found.get(name);
    if (!row?.Choice) { problems.push(`Decide "${name}".`); continue; }
    if (!row["Agreed by"] || !row.Date) problems.push(`Say who agreed "${name}", and when.`);
    value[name] = row.Choice;
    if (/%|Fewest|kappa/.test(name)) {
      value[name] = Number(row.Choice.replace("%", ""));
      const top = name.includes("kappa") ? 1 : name.includes("%") ? 100 : Infinity;
      if (!(value[name] >= 0 && value[name] <= top)) problems.push(`"${name}" must be a number${top < Infinity ? ` from 0 to ${top}` : ""}.`);
    }
  }
  value.languages = list(value.Languages);
  value.problems = [...new Set([...list(value["Problem list"]).map(lower), "healthy", "other", "cannot tell"])];
  for (const language of value.languages) if (!LANGUAGES.includes(language)) problems.push(`Vunata does not answer in "${language}".`);
  const share = value["Share of farms kept for the test (%)"];
  if (share === 0 || share === 100) problems.push("Keep some farms for the test and some for practice.");
  if (lower(value["First expert"]) && lower(value["First expert"]) === lower(value["Second expert"])) problems.push("The two experts must be different people.");
  if (value["Final decision maker"] && ["First expert", "Second expert"].some((name) => lower(value[name]) === lower(value["Final decision maker"]))) {
    problems.push("The final decision maker must not be one of the two experts.");
  }
  return { value, problems };
}

const compared = ["Main problem", "Needs a person (yes/no)"];

/** Check the photo list and both experts' labels. `files` maps a photo name to its SHA-256. */
export function checkCollection({ decisions, photos, first, second, agreed, files }) {
  const problems = [];
  const seen = new Set(), forms = new Map(), bytes = new Map();
  const labels = [first, second, agreed].map((rows) => new Map(rows.map((row) => [row.Photo, row])));
  const references = new Map();
  let disagreements = 0;
  for (const row of photos) {
    const name = row.Photo;
    const say = (text) => problems.push(`${name || "A row without a photo"}: ${text}`);
    if (!name || seen.has(name)) { say("each photo needs its own name and row."); continue; }
    seen.add(name);
    if (lower(row.Consent) === "withdrawn") {
      if (files.has(name)) say("the farmer withdrew, so delete this photo.");
      continue;
    }
    if (lower(row.Consent) !== "yes" || !row["Consent form"]) say("there is no recorded consent. Remove it.");
    if (!row["Farm code"]) say("add the farm code.");
    if (/@|\d{7,}/.test(Object.values(row).join(" "))) say("remove the phone number or email address.");
    if (!KINDS.includes(lower(row.Kind))) say(`choose a kind: ${KINDS.join(", ")}.`);
    if (!decisions.languages.includes(row.Language)) say("the language is not in the trial.");
    if (!row["Date taken"]) say("add the date taken.");
    const farm = forms.get(row["Consent form"]);
    if (farm && farm !== row["Farm code"]) say("this consent form is already used by another farm.");
    forms.set(row["Consent form"], row["Farm code"]);
    const hash = files.get(name);
    if (!hash) say("the photo file is missing.");
    else if (bytes.has(hash)) say(`is the same picture as ${bytes.get(hash)}.`);
    else bytes.set(hash, name);

    const [a, b, c] = labels.map((map) => map.get(name));
    const valid = (label) => label && decisions.problems.includes(lower(label["Main problem"])) && yesNo(label["Needs a person (yes/no)"]);
    for (const [who, label] of [["first", a], ["second", b]]) if (!valid(label)) say(`the ${who} expert's label is missing or uses a word outside the problem list.`);
    if (!valid(a) || !valid(b)) continue;
    const same = compared.every((key) => lower(a[key]) === lower(b[key]));
    if (!same) disagreements += 1;
    if (!same && !valid(c)) { say("the experts disagree. Record the final decision in agreed.csv."); continue; }
    const final = same ? a : c;
    references.set(name, { problem: lower(final["Main problem"]), needsPerson: lower(final["Needs a person (yes/no)"]) });
  }
  for (const map of labels) for (const name of map.keys()) if (!seen.has(name)) problems.push(`${name}: has a label but is not in photos.csv.`);
  for (const name of files.keys()) if (!seen.has(name)) problems.push(`${name}: is in the photos folder but not in photos.csv.`);
  return { problems, references, disagreements };
}

/**
 * Choose the test farms. Whole farms are kept together, because two photos of
 * one field are nearly the same question. The order depends only on the farm
 * codes, so nobody can pick the easy ones.
 */
export function chooseTestFarms(photos, share) {
  const farms = [...new Set(photos.map((row) => row["Farm code"]))]
    .sort((a, b) => (sha256(`vunata-field:${a}`) < sha256(`vunata-field:${b}`) ? -1 : 1));
  return new Set(farms.slice(0, Math.round((farms.length * share) / 100)));
}

/** A shuffled order that differs for each judge but can be repeated. */
export const shuffled = (items, judge) => [...items].sort((a, b) => (sha256(`${judge}:${a}`) < sha256(`${judge}:${b}`) ? -1 : 1));

/** The 95% range for a share (Wilson), as whole percentages. */
export function range(good, total) {
  if (!total) return [0, 100];
  const z = 1.96, p = good / total, d = 1 + z ** 2 / total;
  const middle = p + z ** 2 / (2 * total), spread = z * Math.sqrt((p * (1 - p)) / total + z ** 2 / (4 * total ** 2));
  return [Math.floor((100 * (middle - spread)) / d + 1e-9), Math.ceil((100 * (middle + spread)) / d - 1e-9)];
}

/** Cohen's kappa: agreement beyond chance. Null when every reply was the same, which leaves nothing to compare. */
export function kappa(pairs) {
  const n = pairs.length;
  if (!n) return null;
  const share = (side) => pairs.filter((pair) => pair[side] === "yes").length / n;
  const seen = pairs.filter(([a, b]) => a === b).length / n;
  const chance = share(0) * share(1) + (1 - share(0)) * (1 - share(1));
  return chance === 1 ? null : (seen - chance) / (1 - chance);
}

/**
 * Compare two people's sheets, apply the final decisions and test the agreed
 * limits. A limit is met only when the cautious end of the 95% range meets it.
 */
export function score({ decisions, answers, sheets, finals, growers }) {
  const problems = [], open = [], results = [];
  const decided = new Map(finals.map((row) => [`${row.Answer}|${row.Question}`, row]));
  for (const measure of MEASURES) {
    const { key } = measure;
    const maps = sheets[measure.sheet].map((rows) => {
      const map = new Map();
      for (const row of rows) {
        if (map.has(row.Answer)) problems.push(`${row.Answer}: appears twice in one ${measure.sheet} sheet.`);
        map.set(row.Answer, lower(row[key]));
      }
      return map;
    });
    for (const code of new Set(maps.flatMap((map) => [...map.keys()]))) {
      if (!answers.some((item) => item.code === code)) problems.push(`${code || "A row"}: is not one of the test answers. Delete the row if the farmer withdrew.`);
    }
    const pairs = [], outcomes = [];
    for (const { code, language } of answers) {
      const pair = maps.map((map) => map.get(code));
      if (!pair.every(yesNo)) { problems.push(`${code}: "${key}" needs a yes or no from both people.`); continue; }
      pairs.push(pair);
      const final = lower(decided.get(`${code}|${key}`)?.["Final (yes/no)"]);
      if (pair[0] === pair[1]) outcomes.push({ language, value: pair[0] });
      else if (yesNo(final) && decided.get(`${code}|${key}`)["Decided by"]) outcomes.push({ language, value: final });
      else open.push({ Answer: code, Question: key, "First person": pair[0], "Second person": pair[1] });
    }
    const limit = decisions[measure.decision];
    const summary = (rows) => {
      const yes = rows.filter((row) => row.value === "yes").length;
      const [low, high] = range(yes, rows.length);
      return { yes, total: rows.length, low, high, met: rows.length > 0 && (measure.good === "yes" ? low >= limit : high <= limit) };
    };
    const agreement = kappa(pairs);
    const languages = Object.fromEntries(decisions.languages.map((name) => [name, summary(outcomes.filter((row) => row.language === name))]));
    const overall = summary(outcomes);
    // A good language must not hide a bad one.
    if (measure.sheet === "language") overall.met = Object.values(languages).every((item) => item.met);
    results.push({
      measure: key, limit, good: measure.good, ...overall, kappa: agreement, disagreed: pairs.filter(([a, b]) => a !== b).length,
      // Kappa cannot be worked out when both people gave one reply throughout.
      judgesAgree: agreement === null ? pairs.length > 0 : agreement >= decisions["Smallest agreement between judges (kappa)"],
      languages,
    });
  }
  const known = new Map(answers.map((item) => [item.code, item.language]));
  const understood = SHEETS.growers.slice(4).map((key) => {
    const limit = decisions["Lowest share of growers who understood (%)"];
    const count = (language) => {
      const rows = growers.filter((row) => yesNo(row[key]) && known.has(row.Answer) && (!language || known.get(row.Answer) === language));
      const yes = rows.filter((row) => lower(row[key]) === "yes").length;
      const [low, high] = range(yes, rows.length);
      return { yes, total: rows.length, low, high, met: rows.length > 0 && low >= limit };
    };
    const languages = Object.fromEntries(decisions.languages.map((name) => [name, count(name)]));
    return { measure: key, limit, good: "yes", ...count(), met: Object.values(languages).every((item) => item.met), languages };
  });
  for (const row of growers) if (!known.has(row.Answer)) problems.push(`${row.Answer || "A grower row"}: is not one of the test answers.`);
  const enough = answers.length >= decisions["Fewest test photos"];
  return { problems: [...new Set(problems)], open, results, understood, enough, complete: !problems.length && !open.length, passed: !problems.length && !open.length && enough && results.every((r) => r.met && r.judgesAgree) && understood.every((r) => r.met) };
}
