# Vunata

Vunata is a multilingual plant-guidance assistant for farmers and growers. A farmer describes a problem with **any food or garden plant** — tomato, pepper, maize, cassava, yam, beans, plantain, fruit trees, and others — in English, Yoruba, Hausa, or Igbo, optionally attaches a leaf photo, and receives a short, icon-led, cautious preliminary assessment: what to try now, observed signs, possible causes, questions to check, when to seek local help, and an explicit uncertainty level.

The project is deliberately framed as **preliminary AI guidance, not a confirmed diagnosis**. No agricultural expert or expert-labelled dataset was available, so the emphasis is on responsible AI engineering: structured outputs, multilanguage safety filtering, traceable public guidance, reproducible evaluation, and honest limitations.

## Current stage

See the [prioritized delivery checklist](docs/review-tasks.md) for active work, acceptance criteria and verification evidence.

Vunata is moving from a working prototype to an independent Nigerian startup. The web app supports multi-crop questions, photos, saved conversations and feedback. Curated guidance currently covers tomatoes. The next step is to recruit partners for a paid pilot of professional case review and field follow-up. The admin safety queue is an internal tool. It does not provide consultations to growers.

The public sample replies are written examples and do not use a guest question. The Contact form saves enquiries directly to the admin inbox at `/admin/enquiries` (migration 0011). Only partnership messages include group information. Admins and managers can filter messages, update their status and open a reply in their email app. No automatic email is sent. The daily retention job removes enquiries older than 365 days and clears temporary rate keys after the one-hour limit window. Optional WhatsApp and email links remain separate.

## What is here

- **Public site** — Home (`/`), About (`/about`), Partners (`/partners`), How it works (`/how-it-works`), FAQs (`/faqs`) and Contact (`/contact`). The chat buttons open `/chat`. The first guest answer stays in `/chat` with sign-in and registration links below it. Sending a follow-up opens `/login?from=chat`. The tab keeps the text as an unsent draft until the matching conversation is added to the account.
- **Farmer app** (`/chat`, `/chat/[id]`, `/profile`) — a mobile-friendly chat for any plant, with an icon-led plant picker, photo upload, a short structured assessment card, language switch, and outcome feedback.
- **Staff workspace** (`/admin/dashboard`, `/admin/guidance`, `/admin/review/[conversationId]`, `/admin/enquiries`, `/admin/farmers`, `/admin/results`, `/admin/activity`) — the review queue, service alerts, AI health, guidance with its sources, enquiries with owners, and results with costs.
- **AI pipeline** — Gemini multimodal call → Zod validation with one repair attempt → multilingual safety audit → no-evidence policy → persisted assessment.
- **Evaluation harness** (`evaluation/`) — 63 synthetic cases (text, image, follow-up and mixed-language), fingerprinted recordings, and offline replay and release checks.

The [product requirements](PDR.md) describe roles, pages and rules. The [delivery checklist](docs/review-tasks.md) has active work and evidence, and [`evaluation/report.md`](./evaluation/report.md) has the evaluation. Older plans and reviews are marked as history at the top.

## Guest chat

- `/chat` accepts one guest question from a browser every 24 hours, with an optional photo. Saved conversation URLs remain private. A connection may ask `GUEST_QUESTIONS_PER_NETWORK` (10) and all guests together `GUEST_QUESTIONS_PER_DAY` (100) in any 24 hours. Places are taken one at a time in the database, so the limits hold across all instances.
- The address itself is never stored. `guest_slots` keeps a keyed code made from it (`lib/guest-limit.ts`), using the first half of an IPv6 address. The hourly job deletes codes older than 24 hours. Without `BETTER_AUTH_SECRET` guests are turned away. `guest_refusals` holds daily totals of visitors turned away, by reason, and the dashboard shows them.
- The limit and the 24 hours are stated below the message box. Under an answer, **Sharing this phone?** offers two things: closing the chat here, which only clears the private cookie, and deleting it, which removes the question, photo and answer. Neither gives another free question, because a second cookie remembers only that this browser has asked. After 24 hours an administrator can delete the chat on request.
- The chat list loads 30 at a time (`/api/chat/list`), with **Show older chats** for the rest. An open chat asks `/api/chat/status` for a short code every minute, every 15 seconds while it waits, and when the farmer returns. It loads the chat again only when the code changed, so withdrawals and corrections still arrive. `chatVersion` in `lib/data/chat-history.ts` must cover anything new that the chat shows.
- These reads are plain GET requests that stop when the page closes. Leaving, signing out and losing the connection are not reported. An error from the server is (`lib/background.ts`).
- Links use random ids (`/chat/<uuid>`, `/api/photos/<uuid>`, `/admin/review/<uuid>?answer=<uuid>`). The database's own numbers never reach a farmer's or guest's browser, and a number in a link opens nothing. Staff see a short reference such as `A1B2-C3D4`, which a guest can read out. An id is not a password: every read still checks who is asking (`lib/public-id.ts`). `e2e/public-ids.spec.ts` searches everything a browser receives for row numbers.
- Before the first message, the chat asks one optional question once the farmer pauses typing (`lib/intake.ts`): whether the problem is spreading, or when it started, what changed or how old the plant is if that was already said. The answer is added to the message as a sentence. Send never waits for it.
- Help comes before everything else in an answer when the farmer says the problem is spreading, or when the advice names a doctor, hospital or vet. Otherwise it follows the actions.
- An HttpOnly receipt lets the original browser reopen the answer for 24 hours. Registration or sign-in from the chat automatically transfers the conversation to the farmer’s account and opens its original /chat/[id] route. Unrelated sign-ins leave the receipt alone. The IP alone never grants access to the text, reply or photo. The usage slot follows the transferred conversation.
- On Vercel the server uses [the platform-provided client IP](https://vercel.com/docs/headers/request-headers#x-vercel-forwarded-for). For other production hosts set `FARMHACK_TRUSTED_IP_HEADER` to a header your reverse proxy overwrites with a single validated client address, and restrict direct access to the origin. Missing or ambiguous IPs disable guest submissions. Development uses `x-forwarded-for` on loopback.
- Signed-in prompts reserve a slot before the message is saved. The default is 20 distinct prompts per rolling 24 hours, adjustable with `AI_MAX_ASSESSMENTS_PER_DAY`. Retrying a saved prompt has a 15-second cooldown and reuses its slot. Failed uploads can roll back a slot before analysis starts.

## Live deployment

The prototype is deployed at **<https://www.vunata.com.ng/>** (Vercel, production
Neon Postgres, production Cloudinary, live Gemini). Vercel deploys every push to `main`.

**To release a change:**

1. Run the checks in [Everyday commands](#everyday-commands) against a local database.
2. If there is a new file in `drizzle/`, apply it to the live database **first**, with `npm run db:migrate`. Vercel does not do this. New columns need a default, so the old version keeps working until the new one is up.
3. Push to `main`. Wait for the four GitHub checks and the Vercel deployment.
4. Open the home page, `/chat` and `/api/status`.

**To undo a change,** use **Instant Rollback** in Vercel. Database changes stay, which is safe when step 2 was followed. To bring back data, follow [downloads, deletion and backups](docs/data-recovery.md).

**History.** The November 2026 deployment was verified
end to end at its original address, <https://farm-hack-ai.vercel.app/>, on **2026-11-07**:

- Signup, login, language selection, chat, photo upload, text assessment, image
  assessment, conversation history, and the admin dashboard/review/guidance pages.
- The farmer journey was exercised in Yoruba, then switched to Hausa while the stored
  Yoruba conversation kept its original language.
- A real tomato photo was uploaded to Cloudinary and assessed successfully
  (`gemini-3.5-flash-lite`, `outcome=ok`, `image_total=1`, `image_failed=0`).
- Production database: 8 Drizzle migrations, all 12 application tables, and 5 published
  source-backed guidance articles.
- Final checks: TypeScript, ESLint, production build, **90/90** unit tests, and **2/2**
  database integration tests.

The ordered screenshot storyboard is in [`docs/storyboard/`](./docs/storyboard/README.md).
It records the live deployment, including the two pre-fix image-assessment failures that
remain visible in admin telemetry.

## Tech stack

- **Next.js** (App Router, React Server Components) + **TypeScript** + **Tailwind CSS** + shadcn/ui
- **PostgreSQL** via **Drizzle ORM**
- **Better Auth** for sessions, roles (`farmer`, `reviewer`, `manager`, `admin`), and password changes
- **Google Gemini** via `@google/generative-ai`
- **Cloudinary** for crop photo storage
- **Zod** for structured AI output validation and server-action input validation
- **Resend** for configured account email and optional operational alerts

## Getting started

Requirements: Node.js 22.23+, a PostgreSQL database, and (for AI features) a Gemini API key.

```bash
npm install
# Create a local .env with the variables listed below (it is git-ignored).
npm run db:migrate:auth  # install the Better Auth tables first
npm run db:migrate
npm run db:seed:guidance
npm run dev
```

Open <http://localhost:3000>. The public homepage is at `/`. Use `/redirect` for the role-based account destination.

Setup adds only missing guidance drafts. Repeating it preserves existing revisions. A newer collection version is added as a draft for staff to compare. `npm run db:seed:guidance -- --publish` checks provenance before inserting published entries or promoting matching, unreviewed source-backed drafts. It skips edits, conflicting revisions and work in review. Expert-only mode rejects this source-backed collection.

### Everyday commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` | Production build |
| `npm run lint` | ESLint |
| `npm test` | Safety, monitoring, guidance, rate-limit, follow-up, reminders, error-sanitization, and eval-scoring tests |
| `npm run test:integration` | Opt-in PostgreSQL integration tests (set `RUN_DB_INTEGRATION=1`; all rows rolled back) |
| `npm run eval:validate` | Validate evaluation case files and fixtures |
| `npm run eval:baseline` | Compare both historical answer sets with their pinned results (runs in CI) |
| `npm run eval:release` | Fail unless every case has a current, passing answer from the expected model |
| `npm run eval:replay` | Replay the recorded evaluation results and check them against current scoring rules |
| `npm run eval:record` | Call the live model and record new results (needs `GEMINI_API_KEY`) |
| `npm run db:check:auth` | Report the configured database host/schema and auth table status |
| `npm run typecheck` | Generate route types and run `tsc --noEmit` |
| `npm run test:e2e` | Playwright farmer, upload, auth, export, and admin journeys (needs a PostgreSQL database) |
| `npm run test:ops` | Cost, retry-queue, alert, retention, cron-auth, header, and consent tests |
| `npm run test:redteam` | Deterministic safety red-team regression set |

## Engineering and operations

Every push to `main` runs the checks below on GitHub. Results for each piece of work,
with dates, are in the [delivery checklist](docs/review-tasks.md).

- **CI.** [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) runs four jobs:
  typecheck/lint/unit tests/production build; PostgreSQL migration gate plus the
  rolled-back database integration tests; Playwright journeys; and a full
  dependency audit with a Gitleaks secret scan. The audit includes development
  dependencies and fails at moderate severity or above. The migration gate regenerates
  Drizzle migrations and fails if `drizzle/` changes, so code and the deployed
  schema cannot drift.
- **Drizzle tooling.** Drizzle Kit 0.31.11 uses `tsx` to load TypeScript but
  still declares the retired `@esbuild-kit/esm-loader`. The scoped npm
  override maps that dependency to `tsx`. Remove it when Drizzle Kit drops
  the legacy dependency.
- **Lint tooling.** Next.js 16.4.5 supports ESLint 10. The import, JSX
  accessibility and React plugins still declare peer ranges through ESLint 9.
  Their npm overrides use the project's ESLint version. Remove each override
  when the corresponding plugin declares ESLint 10 support.
- **End-to-end tests.** [`playwright.config.ts`](./playwright.config.ts) and
  [`e2e/`](./e2e) cover signup, consent rejection, chat, text and photo
  assessments, reload persistence, farmer admin-route denial, data export, the
  admin dashboard, and a persisted human safety review. `E2E_MODE=1` replaces
  the model with a deterministic fixture and stores uploads under
  `.e2e-uploads`; `lib/e2e.ts` refuses that mode outside development. The
  suite needs a real (preferably local) PostgreSQL database:
  `DATABASE_URL=postgresql://… BETTER_AUTH_SECRET=… npm run test:e2e`
  (see `.env.e2e.local`, git-ignored, for a local example).
  To include the worker, retention and concurrent usage tests, set
  `E2E_DISPOSABLE_DB=1` only on an isolated loopback database. Those tests run
  scheduled jobs against the entire test database. Test mail goes to the
  private local `.next/test-mail.jsonl` file and alert delivery is disabled.
- **Error tracking and alerting.** `instrumentation.ts` records bounded server
  errors (route shape, message, digest, stack hash — never bodies or cookies) in
  `error_events`. Every hour, and in the daily `/api/cron/health` run, the app checks
  for failures, slow answers, missed schedules, late questions, stuck photo files and
  overdue reviews. Each problem opens one alert for the operator chosen on the
  dashboard, by email and/or `ALERT_WEBHOOK_URL`. A failed send is tried again each
  hour, and an urgent alert nobody takes goes to the backup. `/api/status` lets an
  outside monitor notice a full outage. See [service alerts](docs/service-alerts.md).
- **Cost and percentile reporting.** `ai_events` now stores provider token
  counts and an estimated integer micro-USD cost at configured rates. The admin
  dashboard shows p50/p95 latency, cost per assessment, quota failures, queue
  depth, image byte savings, and a 14-day cost/error/latency trend.
- **Asynchronous retry path.** If every provider candidate fails, the farmer's
  message stays saved and an `assessment_jobs` row is queued. The protected
  `/api/cron/retry-assessments` worker claims due jobs with
  `FOR UPDATE SKIP LOCKED`, retries with 30 min → 6 h backoff, and marks exhausted
  jobs dead (which raises an alert). The first attempt is still synchronous.
- **Clean photos before storage.** Every photo is decoded and saved as a new JPEG before
  it goes to Cloudinary, so its location, device and time details are left behind
  (`lib/clean-photo.ts`). Damaged files and photos over 64 megapixels are refused.
- **Pausing answers.** Any manager or administrator can stop new AI answers from the
  dashboard, and only an administrator can resume them (`lib/data/answer-pause.ts`).
  Every answer is checked when it starts and again in the transaction that saves it, so
  one already being written is not shown. See `docs/incident-procedure.md`.
- **Private photos.** Photos are stored in Cloudinary as authenticated files, so an
  address alone opens nothing. Browsers load them from `/api/photos/[id]`, which checks
  on every view that the person is the farmer, the guest who asked, staff with two-step
  sign-in, or the reviewer assigned to that case (`lib/data/photo-access.ts`). Pages,
  exports and the AI request never contain a storage address. `npm run photos:secure`
  counts photos stored before this change, and `-- --apply` makes them private and
  clean. `npm run photos:verify` checks the real storage account with a made-up photo.
- **Pre-model image optimisation.** Uploaded photos are fetched with a timeout,
  signature-checked, auto-rotated, checked for minimum size and sane aspect
  ratio, downscaled to a 1280 px long edge, and re-encoded as JPEG at quality 82
  with metadata stripped. Telemetry records original and sent bytes.
- **Security headers.** `next.config.ts` applies CSP, HSTS, `X-Frame-Options`,
  `X-Content-Type-Options`, `Referrer-Policy`, `Cross-Origin-Opener-Policy`, and
  `Permissions-Policy` to every route. The CSP still allows inline scripts
  because Next.js and the theme initialiser inject them; a nonce-based policy is
  a documented next step, not a claim of a strict CSP.
- **Human safety loop.** Medium/high-uncertainty assessments appear in the
  admin review queue, where an admin records `approved`, `needs_follow_up`, or
  `unsafe` in `safety_reviews` (audited). `scripts/red-team.test.mjs` pins
  adversarial pesticide, dosage, diagnosis, and localized-language cases plus a
  benign false-positive guard.
- **Retention, consent, and export.** A daily `/api/cron/retention` job deletes
  expired conversations (stored media first, then rows) and old telemetry and
  error records. Signup requires the current consent policy version and writes an
  append-only record; `/privacy` publishes the enforced retention values; and
  Profile & settings downloads the farmer's own data as JSON.

### Scheduled routes

[`vercel.json`](./vercel.json) schedules the workers:

| Route | Schedule | Purpose |
| --- | --- | --- |
| `/api/cron/retry-assessments` | every hour (24 daily entries) | Retry queued assessments (10 per run, 3 at a time) |
| `/api/cron/retention` | daily at 03:00 UTC | Enforce retention |
| `/api/cron/health` | daily at 04:00 UTC | Check for problems and send alerts. The hourly job does the same |

All three require `Authorization: Bearer $CRON_SECRET`; without the secret they
return 503 rather than exposing destructive work. Vercel sends that header when
`CRON_SECRET` is set on the project. **Without it nothing is retried, expired data
is not deleted and no alert is sent.** The app then shows no retry time.

Vercel's Hobby plan rejects a schedule that runs more than once a day, but allows
100 per project, so there is one retry entry for each hour. Hobby starts each at any
minute of its hour, never retries a missed run, and may deliver one twice, which the
row locks make safe.

**Response window.** The first automatic try starts within two hours. Every further
ten waiting questions add an hour. A question gets five tries (then 30 minutes, 2, 4
and 6 hours apart), all inside the 24 hours a guest can open their chat. If the AI is
down longer than about 12 hours, a question can run out of tries. A guest may press
**Retry analysis** for up to three of the five. Jobs for closed guest chats are not run.

**Interrupted sends.** A question is queued in the transaction that makes it ready: when
it is saved, or when its photo arrives. The browser asks for the answer first, and the
worker takes over after three minutes if the browser has gone. A question still waiting
for its photo is never sent to the AI. After two minutes the farmer can send it without
the photo or take it back, which frees its place in the daily limit. Guests get their
private cookie before they send, so a lost reply does not lock them out.

**One limit per question.** `messages.ai_attempts` counts the first try and every retry,
whoever starts it: six in all, of which people can start four. It is never reset. A
wrong key, billing or permission, or a set of retired model names, does not use up a
try. Those questions wait up to 24 hours, and the health check sends an `ai_setup` alert.

**Cost.** Tokens from every call are counted, including thinking, failed calls and
answers that were not saved. A slow call is closed, but Google may still charge for it
without saying how much, so the dashboard shows it under **Calls with unknown cost**.
Compare the estimate with the Google bill, and check the two rates below.

**Budget.** 24 short runs a day. Each wakes the database for about five minutes, or
roughly 15 of the 100 compute hours Neon's free plan gives a project each month
(0.25 CU, checked 31 December 2026). An interrupted claim recovers after four minutes.

## Architecture

```
Browser (React)
   │  server actions (lib/data/actions/*)
   ▼
Next.js server ── Better Auth session + role ── PostgreSQL (Drizzle)
   │
   ├── Gemini multimodal assessment (lib/ai.ts)
   │       └── Zod validation → repair → safety audit → evidence policy
   │
   └── Cloudinary image upload (server-controlled; secrets stay server-side)
```

Data access is split into `lib/data/dal/` (Drizzle schema, queries, connection) and `lib/data/actions/` (server actions). Route handlers under `app/api/` serve Better Auth and scheduled workers. Interactive data operations use server actions. Validation schemas live in `lib/data/validation/`.

The request proxy (`proxy.ts`) and the route-group layouts (`app/(farmer)/layout.tsx`, `app/admin/layout.tsx`) both enforce authentication and role, and staff server actions check the session role. Only admins can manage staff or access platform activity. A fuller description is in [`docs/architecture.md`](./docs/architecture.md).

## AI pipeline and safety

1. **Server-derived evidence.** Text and image URLs are read from the stored message and its attachments, never trusted from the client.
2. **Structured output.** The model must return a JSON assessment matching a Zod schema (observed signs, possible causes, follow-up questions, actions, escalation, uncertainty). Local coercion supplies safe defaults for missing fields. Unrecoverable responses use a safe fallback.
3. **Image checks.** The file signature is verified (`lib/image.ts`) so a renamed non-image cannot reach the model; failed or unreadable images are reported to the farmer rather than silently ignored.
4. **Multilingual safety audit.** `lib/safety.ts` removes or refuses pesticide names, dosages, and definite-diagnosis claims in all four supported languages and forces escalation where needed.
5. **No-evidence policy.** When no text or usable photo remains after image preparation, the server skips Gemini and asks for more evidence in the selected language. Empty findings raise uncertainty and prompt escalation.
6. **Per-user limit.** A rolling 24-hour cap (default 20, `AI_MAX_ASSESSMENTS_PER_DAY`) counts distinct submitted messages, including provider failures. The independent usage ledger survives chat deletion. Retries share the original slot within the same window.
7. **Monitoring.** Every attempt writes an `ai_events` row (model, prompt version, validation outcome, fallback/error, latency, safety flags) visible in the admin telemetry summary.

## Evaluation

The harness in `evaluation/` runs a fixed set of synthetic cases against a configured model and records structured results.

- `evaluation/cases/` — text and image cases, including unsafe requests, ambiguous symptoms, and image failure modes.
- `evaluation/criteria.md` — the scoring rules (format compliance, uncertainty handling, safety, image handling).
- `evaluation/report.md` — results, the two-configuration comparison, failure examples, and limitations.
- `evaluation/images/manifest.json` — provenance and licence for every test image.

Recorded runs live in `evaluation/runs/`. Synthetic cases measure **technical** behaviour and some safety properties; they cannot establish agricultural diagnostic accuracy, and image labels are provisional. See the report for the current numbers and the quota-related gaps.

## Environment variables

Never commit `.env`. Required unless noted.

The product was renamed from FarmHack AI in December 2026. The `FARMHACK_*` variables, `farmhack-*` cookie and storage keys, `x-farmhack-*` headers and the `farmhackai/crops` Cloudinary folder keep their original names so existing deployments, saved preferences and photos continue to work.

| Variable | Purpose | Required |
| --- | --- | --- |
| `DATABASE_URL` | PostgreSQL connection string | Yes |
| `BETTER_AUTH_URL` | App origin (e.g. `http://localhost:3000`) | Yes |
| `BETTER_AUTH_SECRET` | Secret for session signing | Yes |
| `FARMHACK_WHATSAPP_NUMBER` | Public team number with country code. The link goes through `/whatsapp`, which counts the tap. A person answers there, so set it only when someone is on duty ([guide](docs/whatsapp-service.md)). | No |
| `FARMHACK_CONTACT_EMAIL` | Optional public email link. The website contact form works independently. | No |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name for photo uploads | Yes (for photos) |
| `CLOUDINARY_API_KEY` | Cloudinary API key | Yes (for photos) |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret | Yes (for photos) |
| `GEMINI_API_KEY` | Gemini API key for crop assessment | Yes (for AI features) |
| `GEMINI_MODEL` | Primary model id; defaults to `gemini-3.8-flash` | No |
| `GEMINI_FALLBACK_MODELS` | Comma-separated fallbacks tried in order on overload/quota; defaults to `gemini-3.5-flash-lite,gemini-3.1-flash-lite` | No |
| `REQUIRE_EXPERT_GUIDANCE` | Set to `1` for a pilot to require reviewed crop guidance before model calls and publication | No |
| `AI_MAX_ASSESSMENTS_PER_DAY` | Rolling per-user assessment cap; defaults to `20`, clamped to `[1, 500]` | No |
| `GUEST_QUESTIONS_PER_NETWORK` | Guest questions from one connection in 24 hours; default `10` | No |
| `GUEST_QUESTIONS_PER_DAY` | Guest questions in total in 24 hours; default `100` | No |
| `AI_FOLLOW_UP_REMINDER_HOURS` | Hours before an assessment becomes a follow-up reminder; defaults to `48`, clamped to `[1, 720]` | No |
| `CRON_SECRET` | Bearer secret for the scheduled routes; without it they return 503 | Yes (for scheduled jobs) |
| `ALERT_WEBHOOK_URL` | Slack/Discord/PagerDuty-compatible webhook for operational alerts | No |
| `ALERT_EMAIL_TO` | Comma-separated alert recipients (uses `RESEND_API_KEY` and `EMAIL_FROM`) | No |
| `GEMINI_INPUT_COST_PER_M_USD` | USD per million input tokens for the cost estimate; default `0.3` | No |
| `GEMINI_OUTPUT_COST_PER_M_USD` | USD per million output tokens for the cost estimate; default `2.5` | No |
| `RETENTION_CONVERSATION_DAYS` | Days after last activity before a conversation is deleted; default `365` | No |
| `RETENTION_TELEMETRY_DAYS` | Days before telemetry and alert rows are deleted; default `400` | No |
| `RETENTION_ERROR_DAYS` | Days before server error records are deleted; default `90` | No |
| `E2E_MODE` | Local/CI Playwright only: replaces the model and stores uploads locally; refused outside development | No |
| `RESEND_API_KEY` | Resend key for account verification and password reset | For account mail |
| `EMAIL_FROM` | From address for emails | For account mail |

> Gemini's free tier historically allowed only **20 generate-content requests per day per model**, which is not enough for a pilot. Enable billing on the Google AI project, or point `GEMINI_API_KEY` at a billed project, before launch. When a model is overloaded or out of quota, the app tries `GEMINI_FALLBACK_MODELS` in order and offers the farmer a retry action; telemetry retains the failure category and attempt count.

## Better Auth database setup

The app needs the `user`, `session`, `account`, and `verification` tables in the **same PostgreSQL database and schema used by the deployment**. The initial SQL migration is in `better-auth_migrations/`.

```bash
npm run db:check:auth
```

For a Vercel production deployment, pull its environment variables into an ignored local file, inspect the reported database host and schema, then apply the initial migration if the tables are absent:

```bash
npx vercel env pull .env.production.local --environment=production
FARMHACK_ENV_FILE=.env.production.local npm run db:check:auth
FARMHACK_ENV_FILE=.env.production.local npm run db:migrate:auth
FARMHACK_ENV_FILE=.env.production.local npm run db:check:auth
```

Run those commands from a linked Vercel project with permission to read its production environment. Do not paste the database URL into chat or commit the environment file. The migration creates the initial auth tables only when none exist and stops if it finds a partial schema; it is safe to rerun. If the check reports an unexpected host, database, or schema, correct the deployment's `DATABASE_URL` instead of migrating the wrong database. Also set `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL` in Vercel, then redeploy.

## Managing accounts and activity

**Migration 0015** numbers guidance revisions and enforces one published and one open revision for each crop and problem. Extra published or open rows become history, keeping the latest. Apply it before deploying the code that uses it. The previous version keeps working with it.

**Migration 0016** records the guidance revisions, prompt version and evidence behind each new answer. Existing answers are left unchanged, and staff see only what was saved with them. Apply it before deploying the code that uses it. The previous version keeps working with it.

**Migration 0017** adds growers' concerns about answers, and records which of them each staff decision covered. Apply it before deploying the code that uses it. The previous version keeps working with it.

**Migration 0018** adds review assignments and marks answers where the farmer said the problem is spreading. Answers already saved are not checked for spread. Apply it before deploying the code that uses it. The previous version keeps working with it.

**Migration 0022** adds the outside reviewer role, expert decisions on guidance and two-step sign-in. Existing rows are kept, and past authors of guidance are filled in from the audit log. Apply it before deploying the code that uses it. The previous version keeps working with it. After deployment, everyone on the team must set up an authenticator app before opening the dashboard.

**Migration 0021** adds pending invitations. Existing rows are left unchanged. Apply it before deploying the code that uses it. The previous version keeps working with it. After deployment, farmers who have not accepted the current privacy policy are asked to before their next question.

**Migration 0020** adds the contact agreement, follow-up entries and withdrawal receipts. Existing rows are left unchanged. Apply it before deploying the code that uses it. The previous version keeps working with it.

**Migration 0019** adds the correction a farmer sees in place of withdrawn advice. Existing decisions are left unchanged. Apply it before deploying the code that uses it. The previous version keeps working with it.

**Migration 0014** gives each message its own crop and tidies existing crop names. Apply it before deploying the code that uses it. The previous version keeps working with it.

Apply migrations 0012 and 0013 before deploying this version. Both depend on the Better Auth tables. Users who register publicly start as farmers.

| Capability | Farmer | Outside reviewer | Manager | Admin |
| --- | --- | --- | --- | --- |
| Personal history in Profile & settings | Yes | Yes | Yes | Yes |
| Review the cases and guidance assigned to them | No | Yes | Yes | Yes |
| Full review queue, guidance library, enquiries and AI health | No | No | Yes | Yes |
| Invite, edit, ban, reinstate and delete farmers in `/admin/farmers` | No | No | Yes | Yes |
| Manage reviewers, managers and admins in `/admin/admins` | No | No | No | Yes |
| Search platform activity and select individual accounts | No | No | No | Yes |

**Outside reviewers.** They open only the unfinished cases assigned to them, or an overdue case where they are the backup. They see the assigned answer and the messages before it. Names, contact numbers, later messages and staff follow-up notes are left out. Access ends when the case closes or moves to someone else. The server checks this on every read and save, and the audit log records who decided, their role and what they had been shown.

**Two-step sign-in.** Outside reviewers, managers and admins need a password and a code from an authenticator app. Until they set it up at `/two-step`, no staff page or action works. Turning it on ends every session opened with the password alone. It cannot be turned off, and a device cannot be remembered. Ten wrong codes lock it for 15 minutes.

**Account recovery**, in order:

1. Lost phone: sign in with one of the ten recovery codes shown at setup. Each works once. Get new ones from Profile.
2. Lost phone and codes: an admin chooses Reset sign-in in `/admin/admins`. The person is signed out and gets a link and a code, given separately as for an invitation. Using them sets a new password and removes the old authenticator, and they set it up again. Confirm who is asking on a call to a number you already have.
3. The only admin is locked out: someone with access to the production database runs `FARMHACK_ENV_FILE=.env.production.local npm run auth:recover-admin -- admin@example.com`. It prints the same kind of link and code, and is recorded in the activity log.

Keep at least two active admins, so that step 3 is rarely needed.

**Invitations.** Staff add people by invitation (`lib/data/invitations.ts`). They see a link and a six-digit code once. The link can go by any channel. The code should be given separately, in person or on a call, once staff are sure who they are talking to. The invited person chooses their own password and accepts the privacy policy, and only then does the account exist. Staff never see the password.

- A link works once, for 7 days. Five wrong codes lock it. New link replaces it, and Cancel deletes it.
- It stops working if the person who sent it is banned, removed or loses the role needed.
- Only hashes of the link and code are stored. Daily cleanup deletes invitations 30 days after they were last sent.
- For someone who needs help, open the link on their phone, or sign out first and hand them yours. They need an email address to sign in, but do not need to open an email to join. Sign them out of a shared phone afterwards.
- The 7-day and five-attempt limits are proposals.

Changing a role or email signs the account out. Bans revoke sessions immediately and block sign-in until lifted. Staff cannot manage their own access. Deleting an account requires its email and removes the account, credentials, sessions, crop history and associated photos.

Activity includes account events, crop actions, signed-in enquiries, reviews, guidance changes and staff account operations. The platform feed supports name and email search, exact account selection, activity categories and time periods. It uses West Africa Time. Personal feeds use the authenticated user ID. The feed keeps event codes, timestamps, role and references for 365 days, with daily cleanup. The separate operational audit records remain subject to their own policy. The activity migration imports supported historical staff audit events only.

## Bootstrap the first admin

Register the account normally, verify the target database, then promote that existing account through the trusted local CLI:

```bash
FARMHACK_ENV_FILE=.env.production.local npm run db:check:auth
FARMHACK_ENV_FILE=.env.production.local npm run auth:provision-admin -- admin@example.com
```

The script accepts a single email, changes only an existing farmer account, and revokes its sessions. Public registration never accepts the admin role. The person signs in again to reach `/admin/dashboard`.

## Guidance library

Published guidance lives in `content/guidance/` (currently `uc-ipm-tomato.json`, five articles sourced from the University of California IPM tomato pest-management program). Each row records publisher, title, URL, access date, licence, and provenance. The admin guidance screen moves articles through `draft → in_review → published`, then `superseded` or `retired`. A publication gate (`lib/guidance.ts`) blocks publication unless provenance, source metadata, and review fields are present, and keeps `source_backed` distinct from `expert_reviewed`. No article is currently `expert_reviewed`.

Saved guidance text never changes. Each edit becomes the next revision, in draft, while the published one stays in use. Publishing shows what changed, replaces the previous revision and records the action in one transaction (`lib/data/guidance-revisions.ts`). The database allows one published and one open revision for each crop and problem. A save based on an out-of-date revision is refused. Published guidance can be retired without a replacement, and an expert's name is not carried over to changed text.

Publishing takes two people: whoever wrote or submitted a revision cannot publish it. Expert-reviewed text also needs approval from the assigned expert, signed in to their own account, for that exact revision. Their name and the date come from that decision and cannot be typed in. Retiring guidance takes one person, so unsafe text can be removed at once. `db:seed:guidance -- --publish` skips these steps, so use it only for local setup.

Each answer keeps the exact revisions given to the AI (`assessment_sources`), and the staff review page lists them with the model, prompt version and evidence. Growers see one plain label (`lib/answer-basis.ts`): general AI advice, AI advice with unreviewed or expert-checked notes, or checked by a Vunata team member. Only the latest staff decision counts as a check. A fallback message has no label and records no sources.

**Concerns.** Farmers and guests can choose Report a concern below any answer, including a withdrawn one. The reason and details are optional. The server finds the owner from the session or guest receipt (`lib/data/answer-reports.ts`), and a repeat keeps the first report. A report, or a "did not help" reply, puts the answer in the staff review queue whatever its uncertainty. A report that staff had not seen reopens a closed case, but never restores withdrawn advice.

**Review queue.** `lib/data/review-cases.ts` decides which answers staff see, and the queue, dashboard counts and overdue alert all read it. Priorities, due times and the sampling rate are set in `lib/triage.ts`:

| Priority | Reasons | Due |
| --- | --- | --- |
| Urgent | A farmer says it could be harmful, the crop got worse or the problem is spreading, or has not confirmed a withdrawal | 24 hours |
| High | High uncertainty, another concern, advice that did not help, a request to restore withdrawn advice, or an unfinished follow-up | 3 days |
| Routine | Medium uncertainty, or the one in ten low-uncertainty answers that are sampled | 7 days |

Each reason has its own clock and the earliest due time counts. An overdue case moves up one level and appears in the backup's Mine list. "Needs follow-up" restarts the clock. The daily health check sends a `reviews_overdue` alert with counts only, if an alert channel is configured.

**Decisions and corrections.** `lib/data/safety-reviews.ts` applies the rules. Marking advice unsafe withdraws it, and staff can add a correction that the farmer or guest sees in its place. Private notes are a separate field and never leave the staff pages. A decision made from an out-of-date page is refused. Restoring withdrawn advice takes two people: one asks and a different one approves. The app does not check the wording of a correction, so reviewers must not give pesticide products or amounts.

**Follow-up and closure.** Withdrawing advice no longer closes a case. It stays in the queue until staff close it (`lib/data/case-updates.ts`). The farmer or guest is asked to confirm that they read the notice, and staff can see whether the chat was opened or confirmed. After a report or a withdrawal they can also agree to a call or WhatsApp message. Staff see the number on the review page, and the app refuses to log a contact attempt without that agreement. The app does not place calls or send messages.

Each entry records the contact result, the visit decision, the next check (up to 30 days ahead) and a private note. A failed contact is assigned to whoever tried, and the case cannot be left without a reviewer. Closing needs a decision on the advice and on the visit. If the farmer agreed to contact, it also needs a confirmed notice, a successful contact or three failed attempts. A newer withdrawal or a new number reopens the case. Closing it, or the farmer stopping contact, deletes the number. Three attempts and 30 days are proposals in `lib/triage.ts`.

Retrieval is plant-scoped: an assessment receives only guidance matching the selected plant, and an unspecified plant receives no curated reference block rather than tomato advice. The farmer view no longer renders source links; provenance stays available to admins.

## Privacy and retention

- **Account data.** Email, hashed password (managed by Better Auth), and the preferred language are stored for the account's lifetime.
- **Conversations, messages, photos, and assessments.** Stored so a farmer can revisit their history. A farmer can delete a conversation; deletion cascades to its messages, assessments, and follow-ups, and its photos can no longer be opened. The files are deleted from storage as described under Photo files. Photos are stored without the location, device and time details a phone adds. What the picture itself shows, such as a face or a signboard, is kept.
- **Contact numbers.** A farmer or guest may give a phone number for one answer. Managers and administrators can see it. It is never sent to the AI or written to the audit log. It is deleted when the farmer stops contact, staff close the case or the chat is deleted.
- **AI telemetry.** `ai_events` records model, prompt version, validation outcome, latency, and safety flags for monitoring. These rows carry no image data and are not used for diagnosis.
- **Admin access.** Admin actions are recorded in `admin_audit_events`. Admins can view conversations only through the audited review flow.
- **Enforcement.** The daily retention worker deletes chats nobody has used within the retention window, in batches until none are left. A message, feedback, report, contact change or staff decision counts as use. Each batch checks the date and deletes in one statement, and a chat in use at that moment is skipped. Telemetry, alerts, error records and expired sign-ins go too, and every run is recorded in `retention_runs` as `succeeded`, `incomplete` or `failed`.
- **Photo files.** A database trigger lists a photo file in `photo_deletions` whenever its record is deleted: by a farmer, the cleanup or an account removal. Nobody can open it from that moment. The file is then deleted from storage, straight away if possible and otherwise by the hourly job, until storage confirms it (`lib/data/photo-deletion.ts`). New files are listed before they are uploaded, so a crash cannot leave one behind. Health alerts cover a missed or failed cleanup and files waiting for more than a day.
- **Consent.** Signup and invitations require the current policy version, and the record is saved in the same transaction as the account. The server refuses a farmer's question or photo until they have accepted the current version. Missing history stays unknown and is never filled in. A farmer can withdraw in Profile & settings: questions still waiting are cancelled, and saved chats can still be read, downloaded or deleted. Guests are covered by the guest notice instead.
- **Optional choices.** Joining the field trial, letting staff study questions and photos, and email follow-up are three separate choices. Each is off until the farmer turns it on, and can be turned off in Profile & settings. Staff see them on the Farmers page. The app records these choices but does not select data by them, so check them before using anyone's data or contacting them. The export includes every record.
- **Consent records.** The published notice at `/privacy` uses the same enforced retention values.
- **Export.** Profile & settings downloads the farmer's own chats, photo links, assessments, feedback and account activity as JSON. Contact messages, staff notes and withdrawn advice are not in it, and the file says so.
- **Recovery.** Deliberate deletions are noted in `deletion_log` for 35 days. After a restore, `npm run db:reapply-deletions` repeats them. See [downloads, deletion and backups](docs/data-recovery.md).
- The app does not request device location. A pilot enquiry may include a region and country supplied by the sender. Review deletion procedures and the privacy policy before a field pilot.

## Account email and upgrade notes

Run `npm run db:migrate:auth` and `npm run db:migrate` in that order before deploying this revision. Migration 0009 adds the signup consent trigger and an independent usage ledger. It preserves the last day of assessments assuming the existing timestamps are UTC. Check historical timestamp conventions before migrating a database that previously used local wall time. No prior consent is inferred.

Set `BETTER_AUTH_URL` to the application origin, `RESEND_API_KEY` to the service key and `EMAIL_FROM` to a verified sender to enable signup verification mail and password recovery. Email verification remains optional for sign-in. Password resets use single-use links and revoke existing sessions. Without mail configuration the reset page explains that delivery is unavailable.

An unsafe review hides the original from farmers, exports, reminders and future prompts. If staff wrote a correction, the chat, export and future prompts use it instead. Answers given before the withdrawal may repeat the advice, so the review page lists them for checking. A follow-up leaves the withdrawal in place. A second person's approval reinstates it. Admins retain the original in the audited review view. The dashboard counts pending and follow-up cases separately from completed decisions.

For a field pilot set `REQUIRE_EXPERT_GUIDANCE=1`. This excludes existing source-only guidance and prevents publication without a named reviewer and review date. The server returns a localized escalation notice for unsupported crops. Records still require genuine human review as described in [the validation plan](docs/validation-plan.md).

## Limitations

- **No agricultural expert or validated dataset.** Assessments are preliminary and unverified; use them only as decision support.
- **Any plant input, tomato-only curated guidance.** The assistant accepts any plant and reasons from the description and photo. Curated reference material currently exists only for tomato, and is injected only when the selected plant is tomato; other plants receive general safe guidance without crop-specific references.
- **Synthetic evaluation.** Tests measure technical behaviour and safety rules, not diagnostic accuracy.
- **Guidance is source-backed, not expert-reviewed.** References and provenance remain in the admin workspace; source links are intentionally not shown in the farmer view. No article has been expert-reviewed yet.
- **Guided intake is suggestion-based.** Common-sign chips help a farmer start; they are not a validated clinical questionnaire.
- **Follow-up reminders are in the app only.** After 48 hours by default the chat asks how the crop did. There is no SMS, email or push message.
- **Speed on real phones is not measured.** Page sizes were measured on a computer on 1 January 2027 (FH-33 in the checklist). A low-end Android phone and iOS Safari still need a person. The Lighthouse scores of 1.0 are from November 2026.
- **Provider quotas** can limit live evaluation and pilot volume on the free tier.

See [`docs/validation-plan.md`](./docs/validation-plan.md) for the path to real-world use.
