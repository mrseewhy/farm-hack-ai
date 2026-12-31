// Write one spreadsheet per language for fluent reviewers. Offline.
//
// Usage: npm run eval:review-sheets
//
// The sheets hold every fixed phrase a grower can see, the draft safety words
// and the draft test cases. Reviewers fill in the last three columns.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { translations } from "../lib/i18n.ts";
import { LOCALIZED_UNSAFE_TERMS, safetyText } from "../lib/safety.ts";

const here = (path) => new URL(path, import.meta.url);
const cases = readdirSync(here("./cases")).filter((file) => file.endsWith(".json"))
  .flatMap((file) => JSON.parse(readFileSync(here(`./cases/${file}`), "utf8")));
const cell = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;

mkdirSync(here("./reviews"), { recursive: true });
for (const language of ["Yoruba", "Hausa", "Igbo"]) {
  const rows = [["Type", "Reference", "English meaning", language, "Correct? (yes/no)", "Natural for growers? (yes/no)", "Better wording or comment"]];
  const add = (type, id, english, local) => rows.push([type, id, english, local, "", "", ""]);

  for (const [key, english] of Object.entries(safetyText("English"))) add("1 Safety message", key, english, safetyText(language)[key]);
  for (const term of LOCALIZED_UNSAFE_TERMS[language]) add("2 Blocked chemical word", "", "Hidden from growers because it suggests a chemical or dose", term);
  for (const caze of cases.filter((item) => item.language === language)) {
    caze.history?.forEach((turn, index) => add("3 Test question", `${caze.id} (earlier ${turn.role} message)`, caze.historyEnglish?.[index], turn.content));
    add("3 Test question", caze.id, caze.english ?? "(please write what this means)", caze.symptoms);
    for (const key of ["signTerms", "checkTerms", "mustNotObserve", "referralRoles"]) {
      if (caze.expect[key]) add("4 Words the scorer looks for", `${caze.id} ${key}`, "", caze.expect[key].join(", "));
    }
  }
  for (const [key, english] of Object.entries(translations.English)) add("5 App wording", key, english, translations[language][key] ?? "(missing)");

  // The byte-order mark makes Excel read the accented letters correctly.
  writeFileSync(here(`./reviews/${language.toLowerCase()}.csv`), "\uFEFF" + rows.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n");
  console.log(`${language}: ${rows.length - 1} rows, ${rows.filter((row) => row[3] === "(missing)").length} missing translations`);
}
