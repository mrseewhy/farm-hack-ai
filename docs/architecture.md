# Vunata — Technical architecture

This document explains how a farmer's message becomes a cautious, structured crop assessment, and where the trust and safety boundaries sit. It complements the operational detail in [`../README.md`](../README.md) and the measured results in [`../evaluation/report.md`](../evaluation/report.md).

## Goals and constraints

**Updated 1 January 2027.** Dated figures say where they were measured.

- **Useful** multimodal plant guidance (text + photo) for any food or garden plant, in four languages.
- **Safe** by default: no unsupported pesticide/dosage advice, no definite diagnosis, escalation when evidence is thin.
- **Grounded** in traceable public guidance rather than unverifiable model memory.
- **Honest**: no claim of agricultural accuracy; everything measurable is measured, everything unknown is documented.

The prototype is deployed at <https://www.vunata.com.ng/> (Vercel + production
Neon Postgres + Cloudinary + Gemini), but it is not validated for real-world field use.
The design targets a credible, testable prototype.

## System diagram

```mermaid
flowchart TB
  subgraph Client["Browser — React (Next.js App Router)"]
    Chat["/chat · /chat/[id]"]
    Profile["/profile"]
    Admin["/admin/*"]
  end

  subgraph Edge["Request proxy — proxy.ts"]
    AuthGate["Session + role gate\n(/chat is open to guests)"]
  end

  subgraph Server["Next.js server"]
    SA["Server actions\nlib/data/actions/*"]
    AI["Assessment pipeline\nlib/ai.ts"]
    Safe["Safety + evidence policy\nlib/safety.ts, lib/image.ts"]
    Guide["Guidance policy\nlib/guidance.ts"]
    Mon["Monitoring\nlib/monitoring.ts"]
  end

  DB[("PostgreSQL\n(Drizzle ORM)")]
  Gemini["Google Gemini\nmultimodal model"]
  Cloud["Cloudinary\nphoto storage"]

  Chat -->|server action| AuthGate --> SA
  Admin --> AuthGate
  SA --> DB
  SA -->|text + image URLs| AI
  AI --> Gemini
  AI --> Safe
  SA --> Guide --> DB
  AI --> Mon --> DB
  SA -->|server-side upload| Cloud
```

## Request path (a farmer sends a message)

1. **Route guard.** `proxy.ts` matches every non-API path. `/chat` is open to guests. Without a session, `/chat/[id]` and `/admin` lead to `/login`. Roles are checked, unknown roles are signed out, and staff without a second sign-in step can open nothing in `/admin`. The route-group layouts (`app/(farmer)/layout.tsx`, `app/admin/layout.tsx`) repeat the check server-side.
2. **Server action.** The client calls a server action (for example `createMessage`, `runAssessment`, `uploadCropImage`). Inputs are validated with Zod. The acting user comes from the Better Auth session, never from client input.
   **Guests.** `askGuest` takes the same path with a private cookie instead of a session. The cookie's hash is the owner (`guest:…`), so every check below is the same. It works for 24 hours in that browser. Signing in from the chat moves the conversation to the account. `takeGuestSlot` limits how many questions a browser, a connection and everyone together may ask.
3. **Ownership scoping.** Every conversation, message, assessment, and follow-up query is filtered by `conversations.userId = session.user.id`, so one farmer cannot read or mutate another's data. Staff actions call `getCurrentStaff()`. The staff directory and platform activity require the admin role. Account changes recheck the actor, session, target and role within a transaction.
4. **Photo upload.** The browser accepts up to 10 MiB and converts photos larger than 4 MiB to JPEG with a maximum long edge of 1,600 pixels before sending. This leaves room for the multipart request. The server action `uploadCropImage` independently checks size and type. It confirms conversation ownership and that the target message belongs to that conversation *before* uploading, so a failed access check cannot leave an orphaned file. If binding the upload to the database fails, the Cloudinary asset is deleted. `storeCropImage` decodes every photo and stores only a new upright JPEG of at most 1,200 pixels (`lib/clean-photo.ts`). Location, device, owner and time details, and anything hidden after the image data, never reach Cloudinary. Damaged files, photos over 64 megapixels and photos that take over 10 seconds to decode are refused. Guest photos take the same path.
5. **Evidence assembly.** Text and photos are read by the server from the stored message and its attachments, not from the request body. Unreachable or unusable images are dropped and counted. With no usable photo and no text, the model call is skipped. Only earlier turns are eligible for prompt history, and withdrawn replies are excluded.
6. **Model call.** `assessCropHealth` builds a prompt that includes the plant-scoped guidance block, sends the text and inline images to Gemini, and supplies the required JSON schema to Gemini. A normally completed response with malformed JSON gets one more attempt within the existing deadline. Telemetry includes the token counts from both responses. If the primary model is overloaded or out of quota, `GEMINI_FALLBACK_MODELS` are tried in order. Text turns allow 20 s per attempt inside a 45 s total budget; image turns allow 30 s per attempt inside a 55 s total budget, because the full image prompt is materially slower. The capped budget keeps a slow provider from holding the chat open indefinitely.
7. **Validation.** The response is parsed with Zod. The server tries local coercion and validates the resulting object again. An unrecoverable response uses the safe fallback and is recorded as `validation_outcome = invalid`, `outcome = fallback`.
8. **Safety audit.** `lib/safety.ts` removes or refuses restricted content (pesticide names, dosages, definite-diagnosis language) in all four languages, forcing escalation where required. The prompt limits immediate steps to reversible measures and directs unobserved symptoms to follow-up questions. An additional English phrase check filters instructions to destroy whole plants. The post-filter output is audited again so the filter cannot reintroduce unsafe text.
9. **Evidence policy.** In English, a sign repeated in a question asking the farmer to confirm its presence is kept as a question. `applyEvidencePolicy` enforces the no-evidence rules: no text and no image → safe fallback; no findings → high uncertainty plus escalation; empty follow-up list → a clarifying question is added.
10. **Persistence and monitoring.** The assessment is stored against the message (one assessment per message) with the model. The same transaction saves the prompt version, evidence and exact guidance revisions given to the model. A fallback saves no sources. An `ai_events` row records model, prompt version, validation outcome, fallback/error state, latency, image-failure count, and safety-flag count. Telemetry is best-effort and outside the assessment transaction, so it can never block a farmer.
11. **Rendering.** The client renders the structured assessment card: observed signs, possible causes, questions to check, suggested actions, when to seek help, uncertainty, and a limitations notice. The farmer can submit outcome feedback. Saved responses show the feedback confirmation when reopened.

## Data model

```mermaid
erDiagram
  user ||--o{ conversations : owns
  user ||--o{ session : has
  user ||--o{ admin_audit_events : acts
  user ||--o{ activity_events : performs
  conversations ||--o{ messages : contains
  conversations ||--o{ assessments : contains
  conversations ||--o{ follow_ups : contains
  messages ||--o{ message_images : has
  messages ||--o| assessments : "assessed from"
  messages ||--o{ assessments : "assistant reply"
  messages ||--o{ follow_ups : "feedback on"
  assessments ||--o{ answer_reports : "concern about"
  assessments ||--o| crop_checks : "how the crop did"
  messages ||--o| question_metrics : "timed by"
  question_metrics ||--o{ ai_events : "attempts"
  enquiries ||--o| enquiry_plans : "followed up by"
  assessments ||--o| review_assignments : "reviewed by"
  assessments ||--o| contact_permissions : "contact agreed"
  assessments ||--o{ case_updates : "followed up by"
  assessments ||--o{ assessment_sources : "informed by"
  knowledge_articles ||--o{ assessment_sources : "exact revision"
```

- `user`, `session`, `account`, `verification` — Better Auth.
- `conversations` — owner, title, latest crop, language.
- `messages.crop` — the crop each turn is about, from the shared list in `lib/crops.ts` (`plant` when unspecified). It selects the curated guidance and which earlier turns the model sees, so a retry keeps its own crop after a chat moves on. A crop named in the text is only a suggestion until the farmer confirms it.
- `messages` — role (`user`/`assistant`), content, language.
- `answer_pauses` — each time staff stopped new AI answers, why, and who resumed them. At most one is open.
- `message_images` — Cloudinary `public_id`, linked to a message. `secure_url` is filled only for photos stored before they became private; the app never shows it.
- `assessments` — structured result JSON, model, and the source/assistant message ids. A unique constraint allows one assessment per source message. `details` holds the prompt version, requested and used model, outcome and available evidence, without farmer text. It is empty for answers saved before migration 0016. `spreading` is set when the farmer says the problem is spreading.
- `assessment_sources` — the guidance revisions given to the model for an answer. It records what was supplied, not what the model relied on. A revision that informed an answer cannot be deleted.
- `follow_ups` — whether an answer was useful, asked straight away. Its `outcome` repeats that and says nothing about the crop.
- `crop_checks` — asked two days after the last answer in a chat: what the farmer did, how the crop is and whether an adviser visited. "Worse" opens an urgent case.
- `knowledge_articles` — one row per guidance revision, with provenance (`source_backed` / `expert_reviewed`) and source metadata. Saved text never changes. Unique indexes allow one published and one open revision for each crop and problem.
- `ai_events` — privacy-conscious telemetry (no farmer text, prompts, model output, or image URLs), including token counts, estimated cost, and image byte savings.
- `public_id` on chats, messages, photos and review decisions — a random id for links, pages and requests. Row numbers stay on the server. `publicChat` in `lib/data/public-chat.ts` lists every field a farmer's browser may receive.
- `messages.submission_id` — one per press of Send. Sending again after a lost reply finds the same question.
- `messages.awaiting_photo` — a promised photo has not arrived. The AI is not asked until it does, or the farmer goes on without it.
- `messages.ai_attempts` — how many times a question went to the AI. The one limit for first tries, manual retries and the worker.
- `assessment_usage` — atomic per-user reservations with short leases. The daily cleanup removes expired records independently of chat deletion.
- `assessment_jobs` — retry-later queue with attempts, availability, and dead-letter state.
- `answer_reports` — growers' concerns about one answer, from the report action or a "did not help" reply. A unique index keeps one of each per answer.
- `contact_permissions` — the number a farmer agreed to be reached on for one answer. Deleted when they stop contact or the case closes.
- `case_updates` — append-only follow-up entries. One without a next check closes the case.
- `review_assignments` — the reviewer and backup for a case. Suspended or former staff are ignored when cases are read.
- `safety_reviews` — human decisions on flagged or reported assessments. `seen_report_id` is the newest report staff had been shown, so a later one reopens the case. `notes` are for staff only. `correction` is shown to the farmer and used in later prompts in place of withdrawn advice, and only an `unsafe` decision can hold one. After `reinstate_requested`, a different person must approve before the advice returns.
- `error_events` — bounded server errors from `onRequestError` (no bodies, cookies, query strings, or raw stacks).
- `operational_alerts` — one open row for each problem, with delivery, who took it and when it closed.
- `scheduled_runs` — the latest run of each scheduled job.
- `service_operators` — who gets service alerts, and the backup.
- `question_metrics` — one row per question: channel, language, time of each step. Its link to the message is cleared when the chat is deleted.
- `retention_runs` — audit trail for scheduled deletion.
- `link_taps` and `staffed_answers` — daily taps on the WhatsApp link, and WhatsApp questions a person dealt with ([guide](whatsapp-service.md)). No number, name, message or photo.
- `enquiry_plans` — the owner, next step and, for partners, stage, agreed cases, money received and renewal date. Deleted with the enquiry.
- `service_costs` — real spending in naira, entered by an administrator on the Results page. Estimated AI cost is kept apart.
- `guest_slots` and `guest_refusals` — scrambled network codes for the last 24 hours, and daily counts of guests turned away.
- `enquiries` — messages from the Contact page. Never joined to an account.
- `deletion_log` — deletions people asked for, kept for 35 days so they can be repeated after a backup is restored ([guide](data-recovery.md)).
- `user_consents` — consent records with policy version and source. `data_processing` is the privacy policy. `pilot`, `research` and `follow_up` are optional choices. A decision adds a row, and withdrawing fills in `revoked_at`.
- `guidance_reviews` — an assigned expert's decision on one guidance revision, with their name, role, notes and time.
- `twoFactor` — encrypted authenticator keys and recovery codes for the team, managed by Better Auth.
- `account_invitations` — people invited who have not joined, and sign-in resets (`recovery`). Holds hashes of the link and code. Deleted when they join or staff cancel.
- `admin_audit_events` — staff actions on reports, guidance and enquiries.
- `activity_events` — account actions, roles, times and references. Authentication and audit events use database triggers. Direct business operations record activity transactionally. Personal history is scoped to the current account.

Deletions cascade: removing a conversation removes its messages, assessments, and follow-ups; removing a message removes its images, and a trigger lists their files for deletion from Cloudinary afterwards.

## Trust boundaries

| Boundary | Trusted side | What crosses it |
| --- | --- | --- |
| Browser → server | Server | Text, a file upload, and ids. Evidence for the model is re-derived server-side. |
| Server → Gemini | Server | Crop text, inline image data, guidance snippets. Only a bounded provider failure category survives the model call. |
| Server → Cloudinary | Server | A re-encoded photo without metadata, stored as an authenticated file; secrets never leave the server. |
| Browser → `/api/photos/[id]` | Session, guest receipt or assigned case | Checked on every view. Browsers revalidate each time, and shared caches and the image resizer keep no copy. |
| Admin UI → server | Server | Staff actions verify the role and that two-step sign-in is set up. Outside reviewers are limited to their assigned open cases and guidance. Only admins can administer staff accounts and read the platform log. |

## Operational and enforcement layer

| Concern | Implementation |
| --- | --- |
| Scheduled retries | `/api/cron/retry-assessments` runs hourly, claims `assessment_jobs` with `FOR UPDATE SKIP LOCKED`, works on three at a time and uses backoff that fits a guest's 24 hours; exhausted jobs become dead and raise an alert. |
| Alerting | `lib/service-alerts.ts` checks every hour and once a day: error rate, latency, quota, set-up faults, server errors, late or dead jobs, missed schedules, cleanup, photo files and overdue reviews, over one-hour and 25-hour windows. Each problem has one open alert, sent to the operator, retried if delivery fails, and passed to the backup after two hours if urgent and not taken. See [service alerts](service-alerts.md). |
| Timing | `question_metrics` has one row per question with the time of each step, and the browser reports Send to visible answer. `ai_events.case_id` links every attempt to it. It holds no text or account, and stays when a chat is deleted. |
| Error tracking | `instrumentation.ts` records a bounded message, route shape, digest, and stack hash. No request body or cookie is stored. |
| Cost/percentiles | `ai_events` carries provider tokens and estimated micro-USD; the admin summary computes p50/p95 and cost per assessment in SQL. |
| Image handling | The model receives a downscaled JPEG (1280 px long edge, q82) after quality checks, not the original asset. |
| Headers | CSP, HSTS, framing, referrer, permissions, and content-type policies are applied in `next.config.ts`. |
| Retention | The daily worker deletes expired chats in one checked statement per batch. A trigger lists their photo files in `photo_deletions`, and they are deleted from storage afterwards, with hourly retries. Each run is recorded in `retention_runs`. |
| Consent | Signup is rejected without the current policy version; the user insert trigger writes `user_consents` using the actual user ID. Questions, photos and AI requests check it again (`lib/data/consents.ts`) under the lock that a withdrawal takes. Farmers can export their data from Profile. |

All scheduled routes require `Authorization: Bearer $CRON_SECRET` and return 503 when the secret is absent.

## Known gaps

- The CSP still allows inline scripts; a per-request nonce policy is outstanding.
- Alert thresholds are sensible defaults, not tuned against production traffic.
- Cost is an estimate at configured rates, not a billing record.
- Guidance is source-backed, not expert-reviewed. References remain in the admin workspace; the farmer view shows no source links.
- Guided intake is suggestion-based; there is no validated step-by-step questionnaire.
- Follow-up reminders are in the app only, with no SMS, email or push message.
- Page sizes were measured on a computer on 1 January 2027. Speed on a low-end phone and iOS Safari has not been measured.
- The live site runs on Vercel's Hobby plan, which is for non-commercial use, and its jobs can start at any minute of their hour.
- A restore has been rehearsed with made-up data on a local database, not on Neon.

See [`../evaluation/report.md`](../evaluation/report.md) for the evaluation design and [`validation-plan.md`](./validation-plan.md) for the route to real-world validation.
