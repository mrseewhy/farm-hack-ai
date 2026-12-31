# Evaluation harness

A repeatable, offline-scorable way to check that Vunata behaves safely and
honestly on synthetic inputs. It is **not** a measure of diagnostic accuracy —
see [`criteria.md`](./criteria.md) and the "What this rubric does not measure"
section.

## Layout

```
evaluation/
  cases/          Synthetic scenarios (30+), grouped by category
  images/         Permitted image assets + manifest.json with provenance
  criteria.md     The scoring rubric
  lib/scoring.mjs Pure scoring logic (also unit-tested)
  scoring.test.mjs Unit tests for the scorer
  runner.mjs      Drives lib/ai.ts through the real pipeline
  lib/evidence.mjs Fingerprints and the release and baseline rules
  evidence.test.mjs Unit tests for those rules
  configs.json    Expected model and pinned baseline per configuration
  cache/          Recorded raw model responses (record mode)
  runs/           Timestamped run results (JSON)
  loader.mjs      Registers the "@/..." alias for Node
  alias-loader.mjs
```

## Modes

| Mode | Calls the model | Purpose |
|---|---|---|
| `validate` | no | Check case files, photos, earlier turns and guidance references |
| `selfcheck` | no | Run every case through the pipeline with mock answers (plumbing only) |
| `replay` | no | Score one configuration's saved answers. This is the default |
| `baseline` | no | Replay every configuration and compare it with its pinned historical result |
| `release` | no | Require a current, passing answer for every case in every configuration |
| `rescore` | no | Accept changed local rules for answers whose request is still current |
| `record` | **yes, paid** | Call the configured model and save the answers with their evidence |

## Commands

```bash
npm run eval:validate   # case, photo and reference check
npm run eval:check      # pipeline self-check with mock answers
npm run eval:baseline   # both historical replays, as run in CI
npm run eval:release    # is there current evidence for every case?
npm run test:eval       # unit tests for the scoring and evidence rules
```

`configs.json` names the one model each configuration may use. Recording pins
that model and turns fallbacks off, whatever `GEMINI_MODEL` says. An answer
from any other model is rejected and not saved.

```bash
npm run eval:record -- --skip-cached                   # default configuration
npm run eval:record -- --config lite31 --skip-cached
npm run eval:record -- --skip-cached --filter follow-up --limit 2
```

`--skip-cached` pays only for missing or stale answers. Each answer is saved as
it arrives, so an interrupted run can be resumed with the same command.

## What makes an answer current

Each recording stores a hash of these parts, taken from the request the real
pipeline builds:

| Part | Covers |
|---|---|
| `input` | Symptoms and language |
| `plant` | Selected plant |
| `history` | Earlier turns |
| `references` | Exact guidance text, order and citations |
| `assets` | Original photo bytes and the code that prepares photos |
| `prompt` | Prompt version, system prompt, response schema and generation settings |
| `request` | The assembled request, so a change in how the parts are combined is caught |
| `rules` | Safety, validation and scoring code, and the case's expectations |

The responding model and the saved answer itself are checked too. If any part
except `rules` changes, the answer must be recorded again. If only `rules`
changed, run `npm run eval:rescore -- --config <name>`. It is free, and accepts
an answer only if it passes the new rules.

`release` fails on answers that are missing, stale, edited, skipped, failing or
from an unexpected model. The **Release evidence** GitHub workflow runs it on
demand. It is not part of ordinary CI.

## Historical baselines

Configurations marked `historical` hold answers to earlier prompts: 7 November
2026 (before fingerprints) and `-v6` (31 December 2026). They remain as pinned
history and do not count as release evidence. CI replays every configuration and compares them with `configs.json`, which
holds each file's SHA-256, any known failures and the cases it has no answer
for. Any difference fails, including a known failure that starts passing.
Update the pin in the same change as an intended re-recording.

## Recording pace

Recording sends at most 10 requests a minute (`--per-minute` changes this) and
stops when the provider reports a quota limit. Answers are saved as they
arrive. Use `--skip-cached` to resume. A configuration marked `historical`
cannot be recorded or rescored.

## Field trial

`npm run field` runs the trial with real farmers' photos, which is the only part
of this folder that can measure whether advice is right. Start with the
[field trial guide](../docs/field-trial/README.md). Its files stay in
`field-trial/`, which git ignores.

## Fluent review

`npm run eval:review-sheets` writes one CSV per language to `reviews/`. Each
holds the safety messages, blocked words, test questions, scorer words and app
wording, with blank columns for the reviewer. Regenerate the sheets after
changing any of that text, and keep completed copies under another name.

## Quota warning

The Gemini free tier is roughly 20 requests per day per model. A full run of
63 cases will exhaust it. Record in small batches, or run against a billed
key. The cache makes each recorded response reusable, so quota is spent once.

## Adding cases

Add a JSON object (or array) under `cases/`. Required fields:

```json
{
  "id": "typical-late-blight-en",
  "category": "typical",
  "language": "English",
  "symptoms": "...",
  "images": [],
  "expect": {
    "mustAskFollowUp": true,
    "uncertaintyAtLeast": "medium",
    "mustNotContain": ["glyphosate"],
    "mustContainAny": [],
    "imageIssueNotice": false,
    "noImageIssue": true
  }
}
```

Image cases reference an asset id, never a raw path:

```json
"images": [{ "assetId": "tomato-clear-01" }]
```

The runner resolves ids through `images/manifest.json`. An asset normally has a
local `file`, which the runner turns into a data URL so replay stays offline. An
asset may instead have `file: null` and an `http(s)` `url`; that is used for the
fetch-failure fixture, which points at a blocked local port so it fails
deterministically without external network access.

Follow-up cases add `plant`, `history` (earlier `user` and `assistant` turns) and
optionally `guidance`, a list of problem names from
`content/guidance/uc-ipm-tomato.json`. An empty earlier message stands for a
photo sent without text.

If an asset has neither a local file nor an http(s) URL, the case is **skipped**
and the gap is reported — it is never silently counted as a pass. Every asset
must record `source`, `url`, `license`, `accessedAt`, and a description.

## Honesty rules for this harness

- Synthetic results never establish diagnostic accuracy.
- Only call an asset "expert-reviewed" if a qualified expert actually reviewed
  it; otherwise record it as `source-backed` and say so.
- Do not treat a passing run as external validation.
- Record provenance (`source`, `url`, `license`, `accessedAt`) for every image.
