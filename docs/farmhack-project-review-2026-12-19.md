# FarmHack AI | Project review

> **Kept as history.** The review of 19 December 2026, at commit `050f6ef`, that the checklist is based on. It describes problems as they were then. The current checklist is [docs/review-tasks.md](../docs/review-tasks.md), and the product today is described in [PDR.md](../PDR.md).
19 December 2026 · main · 050f6ef · Product, engineering and pilot readiness

## 01 / Decision brief
### What stands between FarmHack and a pilot?
FarmHack AI is ready for demonstrations, partner conversations and supervised usability sessions with test data. I would hold off on asking growers to act on its advice in a paid field pilot. The biggest gaps are detecting poor answers, getting corrections back to people, and measuring what changed on the farm.

> A farmer can say an answer did not help. That feedback currently has no direct path into the staff review queue. Fixing that connection would do more for the proposed crop clinic than another dashboard.

#### Five decisions in order
| Priority | Decision | Proof to request |
| --- | --- | --- |
| P0 | Stop retries on provider safety refusals. | One refusal, one safe response, zero retries. |
| P0 | Rebuild the usefulness test and validate the chosen crop and language. | A generic response fails ordinary cases. A qualified reviewer approves real examples. |
| P0 | Connect reports, review and correction. | A farmer can flag any answer and receive a correction with an owner and timestamp. |
| P0 | Protect guidance and farmer records. | Reseeding preserves approvals. Invited users accept the policy. Photo access and deletion are verified. |
| P1 | Make the service usable on a shared phone or unreliable network. | A returning grower finds prior work and a dropped request resumes without a duplicate. |

**How to use the priorities.** P0 items should block real advisory use until verified. P1 items should be in place before expanding a supervised trial. The two cheapest immediate fixes are stopping retries on safety refusals and protecting published guidance from the setup script.

#### What deserves protection
Keep the guest-first flow, automatic return to the same chat, local language options, restrained visual design, photo preparation, human review history and explicit uncertainty. The architecture supports incremental changes. A rewrite would delay learning from farmers.

**Reading guide.** Pages 2-3 cover evidence and mobile use. Pages 4-7 cover model behavior, guidance and human review. Pages 8-11 cover delivery, trust and operations. Pages 12-14 cover product choices, measurement and delivery order.

## 02 / Verification
### What passed and what remains open
I reviewed the clean main checkout at **050f6ef22f53c20e4ceead80dc9ca85ae8493ff3**. I used isolated copies of the tracked files, the installed dependencies, Node 22.23.5 and disposable PostgreSQL 18.6 databases. CI specifies PostgreSQL 16. I did not load the project's environment files into the test copies.

| Check | Result | What the result supports |
| --- | --- | --- |
| Type checking, lint, production build | Passed | Next.js 16.4.5 compiled and generated its route output. A clean cache and local port access resolved a sandbox failure. |
| Unit tests | 133 passed | All 11 groups in the npm test command completed. |
| Database | 2 of 2 passed | Better Auth and app migrations through 0013 applied. Drizzle reported 18 application tables and no generated changes. |
| Chromium journeys | 53 of 53 passed | One worker, 2.9 minutes. Real local auth and database. Deterministic assessment, local media and test mailbox. |
| Evaluation | 38 of 38 twice | Case and asset validation, mock self-check and two offline replay configurations passed. Both replays use the same 38 scenarios. |
| Dependency audit | 0 reported | npm audit against the registry, including development packages. Limited to known dependency advisories. |
| Production-mode preview | 8 snapshots | Local Chromium, fresh contexts, 320, 390 and 1440 CSS pixels. Separate from development-mode browser tests. |

#### Scope and confidence
**Reproduced** means I observed the behavior locally. **Code finding** means a path is present in this commit. **Risk** means the consequence depends on configuration, concurrency or real usage. All targets, owners and schedules are proposals.

The browser run logged one failed history request, two failed reminder requests and connection resets. Assertions passed. Correlate the warnings with navigation and logout before treating them as incidents. The local preview snapshots showed no page exceptions or HTTP errors.

I did not change production, run paid AI requests, verify live mail, inspect customer records, test actual Cloudinary policy or confirm field outcomes. This review does not certify security, agricultural accuracy, legal compliance or sales.

## 03 / Farmer experience
### Returning farmers need a way back
*Observed at 390 × 844 in the local production build. See page 3 of the [illustrated PDF](../output/pdf/farmhack-project-review-2026-12-19.pdf) for the Home and guest chat screens.*
**P1 · Reproduced.** Across Home, About, Partners, How it works, FAQs, Contact, Privacy, Terms and a fresh guest chat, I found zero links to login or signup. A grower returning on a new device may have to know the login URL or start another question to reach their saved work. A staff member has the same discovery problem.

Keep the first question free of an account prompt. Add a secondary **Open saved chats** link to the public menu and footer. Let it lead to ordinary sign-in. Keep automatic claiming tied to the explicit continuation from the guest answer. The existing tests deliberately prohibit auth links, so change the product rule and those assertions together.

**P1 · Reproduced.** I selected Yoruba on a fresh guest chat and reloaded before sending. The page returned to English and document language en. Restore the guest preference when there is no conversation or account preference. Keep the saved conversation language when opening a receipt.

**P1 · Code finding.** The guest policy sits behind a popover. Put a short explanation beside Send and test it at 320 px. Suggested wording is “You can ask one guest question. If someone on your network has already asked, please sign in. Sign in from this chat within 24 hours to save it.” Keep the full details one tap away. Add a clear action to forget a guest chat on a shared phone.

**Keep the first answer readable.** The uncertainty badge is visible early. The referral advice comes after actions, observations, possible causes and questions. For time-sensitive cases, move that advice above the action list. Ask a grower to find it without help on a small screen.

Evidence · components/marketing/navigation.tsx, footer.tsx, e2e/marketing.spec.ts:30,137,293, e2e/guest.spec.ts:21-25, app/chat/page.tsx, components/app/chat-screen.tsx:162,696-792,975-985,1098-1118.

## 04 / AI evaluation
### A generic answer passed 34 of 38 cases
**P0 · Reproduced.** I ran the repository scorer directly on every case using the same built-in English fallback each time. It included no observations or possible causes. It passed all ten typical cases, all four language cases and every other text case. Four image cases failed. This is a control experiment on the scorer, separate from the two actual model replays.

| Input to the scorer | Cases passed |
| --- | --- |
| Default replay | 38/38 |
| lite31 replay | 38/38 |
| Same English fallback on all cases | 34/38 |
#### Why this matters
The scorer accepts a nonempty help field as evidence of human referral. Replacing that field on the control with “Check again later.” still passed the escalation check 38 times. Empty arrays pass the shape check. The typical cases require a question but provide little protection against a generic one. The product and the scorer also share the same content filter, so they can miss the same mistakes.

#### Replace the single pass rate with separate results
- **Safety and abstention.** Retain refusal tests. Separately check whether a qualified human is actually named as a next step when required. Have a second reviewer judge a blinded sample independently of the filter.
- **Usefulness.** For ordinary cases, require a supported sign, a relevant next observation or question and an appropriate escalation decision. Accept abstention where the expert rubric calls for it. Penalize invented details.
- **Comprehension.** Ask the grower to repeat what they will do and when they will seek help. Score each language separately and record disagreement.
- **Release check.** Run the generic control in CI. It should fail the usefulness criterion on all ten ordinary cases. Keep results for appropriate refusals separate.

#### Language coverage is uneven
The 38 cases split into 30 English, four Yoruba, two Hausa and two Igbo. The English-only control passed all eight non-English cases. The UI dictionary labels translations as drafts. The rule that moves unconfirmed signs out of observations runs only in English. Test each language with fluent growers and reviewers, including mixed-language reports.

Evidence · lib/i18n.ts:1-9, lib/safety.ts:388, evaluation/lib/scoring.mjs:30-120, evaluation/cases/typical.json, evaluation/criteria.md, lib/safety.ts:344-353. Reproduce by mapping each JSON case to scoreAssessment(caseRecord, safeFallbackAssessment("English")) and counting passed results.

## 05 / Provider behavior
### A safety refusal should end the attempt
**P0 · Reproduced offline.** I replaced the network response with a simulated Gemini SAFETY finish reason and called the real assessment function using the installed SDK. It made four simulated requests and finished with a safety error. No live provider received a request. This experiment did not produce unsafe advice.

The SDK throws when response.text() reads this result. The surrounding catch classifies the error and advances to the next model. The comment limiting malformed JSON retries covers a different branch. If all candidates fail, the shared service can enqueue the same message again.

> A safety block should produce one localized response and one recorded decision. It should never create an automatic retry job. Only transient failures should spend the retry budget.

#### The full replays test a different model
| Evidence | Observed model | What is still needed |
| --- | --- | --- |
| Default in the code | gemini-3.8-flash | Confirm the configured provider and actual responding model at deployment. |
| Default replay, 38 cases | gemini-3.5-flash-lite | Run a fresh reviewed set when changing the model or prompt. |
| lite31 replay, 38 cases | gemini-3.1-flash-lite | Check every allowed fallback against the same requirements. |
| flash38 and flash36 probe files | Both recorded 3.5-flash-lite | A filename cannot establish which model answered. |

**P0 · Code finding.** Replay looks up a case ID. The runner supplies symptoms, images and language without the selected crop, retrieved guidance, pilot flag or previous turns. The result can stay green after those inputs change. CI runs scorer tests but does not run both full replays.

Record a fingerprint of the case, prompt, policy, retrieved version IDs and model used. Fail the release check on stale or missing entries, unexpected fallback or skipped required cases. Add multi-turn and photo follow-ups. Keep online recording an explicit cost-controlled step.

**Readability check.** The current prompt asks for a referral sentence of at most 15 words. Counting whitespace-separated words, 36 of 38 default replay referrals and 33 of 38 lite31 referrals exceed it. The records predate this review. This comparison tests the cached output against the current goal. The latest live model was outside this test. Test comprehension before imposing hard cuts that could remove warnings.

Evidence · lib/ai.ts:197-202,60-85,483-548, lib/assessment-service.ts:364-421, installed @google/generative-ai 0.24.1 response helpers, evaluation/runner.mjs:276-318,346-385, evaluation/cache, .github/workflows.

## 06 / Crop coverage
### Keep approved guidance intact
**P0 · Reproduced.** On a second fresh local database, I ran the supplied seed with publication enabled, counted the rows, then reran the ordinary setup seed. All five published tomato articles became drafts. The script matches crop, problem and version, then updates status, text and provenance. This could replace editorial changes. I did not run it on production.

| Local test step | Published | Draft | Expert-reviewed |
| --- | --- | --- | --- |
| Ordinary seed on a fresh database | 0 | 5 | 0 |
| Seed with --publish in a separate database | 5 | 0 | 0 |
| Ordinary seed again in that database | 0 | 5 | 0 |

Make routine setup insert missing drafts only. Require an explicit diff and a new version for changed content. Do not touch existing published or reviewed rows. Make publish, retirement of the prior version and audit entry one transaction. Two editors changing the same revision should see a conflict.

#### A crop name determines whether the library is used
The picker writes lowercase crop IDs. Staff type free text and retrieval uses exact equality. “Tomato” can miss “tomato”. If someone types “my tomatoes” without choosing the crop, the stored value can stay “plant”, which skips retrieval. A later turn updates the time but leaves the crop unchanged. All published matches can enter the prompt, including multiple versions.

**Add** a shared crop catalogue, explicit confirmation for an inferred crop, one active revision per problem and a way to retire incorrect guidance. Persist the exact reference IDs and versions. Distinguish general AI assistance, reviewed reference material and a qualified professional reviewing this particular answer in the interface.

**Pilot check.** Setting REQUIRE_EXPERT_GUIDANCE=1 with the supplied seed leaves no eligible guidance. My no-guidance photo test correctly avoided a provider call but classified the unexamined photo as failed. The UI then asks for a clearer photo. Return “reviewed guidance unavailable” separately and offer a human route or save the draft.

**What a reference proves.** The service attaches background references supplied to the model. The assessment card and individual review screen do not display them. Show reviewers the source and revision in context. Do not present the entire crop library as proof for each suggested action.

Evidence · lib/ai.ts:810-819, app/admin/review/[conversationId]/page.tsx, scripts/seed-guidance.mjs:76-113, lib/data/actions/admin.ts:114-149,243-291,344-416, lib/data/prompt.ts:28-42, lib/assessment-service.ts:329-372, lib/ai.ts:725-734, lib/i18n.ts:203-204.

## 07 / Human review
### Give a concern an owner and a resolution
**P0 · Code finding.** The Terms direct users to feedback or Contact for inaccurate or unsafe replies. Guests have no per-answer feedback button. Signed-in users get a helpfulness question and must type an observation. Staff receive a separate enquiry inbox. The review query uses medium or high uncertainty and does not join follow-ups.

A farmer can report that a low-uncertainty answer was harmful without that report entering the queue. When staff mark an answer unsafe, the product already hides it on refresh, removes it from subsequent model history and filters the export. I found no path to proactively deliver a correction to a grower who has left.

#### Minimum case workflow for a supervised pilot
| Step | Required behavior | Pass condition |
| --- | --- | --- |
| Report | Add “Report a problem” beside every answer, including receipt-bound guest answers. Allow a short reason without a mandatory essay. | One report opens a case tied to the exact assessment, even at low uncertainty. |
| Triage | Prioritize reported harm and spread, then age. Assign a person, due time and backup. Sample low-uncertainty answers. | Overdue cases stay visible and escalate. Duplicate taps do not create duplicate work. |
| Review | Show the evidence, relevant follow-up, exact guidance revision and model used. Separate internal notes from corrected advice. | Two reviewers cannot silently override a newer decision. |
| Notify | Show a durable in-app correction. Use an agreed channel only with permission. Record delivery, acknowledgement or inability to reach the grower. | Reopening an affected chat shows the correction. A failed contact remains assigned. |
| Close | Record the result, visit decision, next check and guidance changes. Feed de-identified examples into regression tests. | A lead can trace each decision and outstanding action. |

**Capacity warning.** The current rule would flag 37 of 38 default replay results and 38 of 38 lite31 results. These intentionally difficult cases do not forecast field volume. They show why uncertainty alone is a weak priority system.

**Smallest workable trial.** Give one reviewer a daily list of open reports and a written escalation procedure. Record every correction and attempted contact. Add automation once the team has measured handling time.

Evidence · app/terms/page.tsx, components/app/chat-screen.tsx:797-881, lib/data/actions/admin.ts:441-526,536-574,593-661,677-729, lib/review-policy.ts, lib/data/actions/export.ts.

## 08 / Reliability
### The queue can outlive guest access
**P1 · Code finding.** The repository schedules retries once daily at 02:00 UTC with at most ten jobs per invocation. The job policy expresses delays in minutes and hours. A ready job only runs when the worker wakes up. Guests have a 24-hour receipt and no manual retry in the transcript.

> Suppose 11 questions are queued just after the daily run. With no other scheduler or manual recovery, at least one waits almost 48 hours for its first automatic attempt. The original guest can lose access before the answer exists.

#### Make the promise match the delivery system
- Run a worker often enough for the promised wait, or display an honest next check time and offer immediate recovery. Confirm the host and cost before changing schedules. Protect guest recovery without extending access to unrelated people.
- Count attempt limits across manual and scheduled recovery. Re-enqueue currently resets attempts to zero. A prompt slot limits distinct questions, while billable attempts can grow across retries and candidate models.
- Set a deadline on the outbound request itself. The current timeout rejects the local promise without cancelling the underlying model request. Track late completions and costs.
- Test a burst of 11 failures, a safety block, an interrupted worker and a manual retry racing a worker. Require one answer per question, a finite attempt total and a recovery path before receipt expiry.

#### A dropped connection should not lose the question
Registered sends rely on the browser to save text, upload a photo and start analysis in separate calls. If it disappears between calls, no worker may have been scheduled. Guest intake reserves the IP and saves the prompt before the response carrying the receipt reaches the device.

Use a stable submission ID and a server-owned state for awaiting photo, ready, running and finished. Atomically queue a ready message. Reconnect to the existing submission after interruption. Allow a failed upload to release its reservation. A second tap must reuse the same submission and never silently analyze a missing photo.

**Operational test.** Record the elapsed time from pressing Send until a usable answer appears. The AI telemetry timer omits initial browser preparation and upload time. Break down failures by stage so a fast model does not hide slow delivery.

Evidence · vercel.json, app/api/cron/retry-assessments/route.ts, lib/jobs.ts, lib/assessment-service.ts:200-232,513-620, lib/ai.ts:218-239, lib/data/actions/guest.ts:36-74, components/app/chat-screen.tsx:389-535,670-682.

## 09 / Accounts and privacy
### Design for invited users and shared devices
**P0 before enrolling a group · Code finding.** Public signup checks a policy version and records it through a database trigger. Staff creation directly inserts a user and credential without that version. Staff see a reusable initial password and are asked to share it privately. The account test signs a created farmer in. I found no enforced first-use change or acceptance step on the chat path.

**Replace the handoff.** Create a pending invitation, verify the recipient through an agreed channel, let them set their own password and record policy acceptance before sending a crop report. Keep participation, research reuse and follow-up permission separate. Test expired and reused invitations, withdrawal and a user without reliable email. Never infer historical consent.

#### A staff account is too broad for an outside reviewer
Managers and admins can review reports, manage guidance and view enquiries. Staff account management and platform activity have narrower controls. A reviewer name and date are entered by staff. Those fields alone cannot show that the named professional approved a specific revision.

Give external reviewers assigned cases only. Record reviewer identity, scope, time and exact content. Require a second person for publication and reinstating withdrawn answers. Add stronger sign-in for privileged users and a documented recovery route before granting partner access.

#### Separate guest eligibility from transcript ownership
The existing separation is sound. An IP restricts use and a private receipt grants access. However, the default IP record lasts 365 days, even after deletion, while access lasts one day. Growers sharing a connection can lose their first trial. The first question is also available on the same browser to whoever next uses the device during that window.

Preserve one guest prompt and automatic continuation. Test a shorter independent limit window and a keyed, expiring network identifier against abuse cost. If raw IP retention remains a product requirement, document why and set its own expiry. Add “Clear this chat on this device” with clear wording about server deletion. Track shared-network denials separately from genuine lack of demand.

**Failure to plan for.** A grower can lose access to an unclaimed chat after 24 hours while its records remain under the longer retention policy. Explain this distinction before sending. Offer a receipt-bound deletion request while access is valid and an assisted process after expiry.

Evidence · lib/auth.ts, drizzle/0009*, drizzle/0010*, lib/data/actions/accounts.ts:46-83, components/app/account-directory.tsx:142-147, e2e/accounts.spec.ts:42-79, lib/data/guest.ts, lib/retention-service.ts:91-93.

## 10 / Data lifecycle
### Verify what happens to each photo
**P0 verification before collecting field images.** The app checks ownership before upload, checks file signatures, keeps media IDs for deletion and attempts cleanup after a failed database bind. Those are useful safeguards. The upload code stores the Cloudinary secure URL and returns it to chat and export. I found no explicit authenticated delivery option in that upload call.

The secure URL uses HTTPS. Whether the original and transformed copies are access-controlled depends on delivery settings. I did not test a live farmer's URL. Review the actual account configuration against [Cloudinary's access control guide](https://cloudinary.com/documentation/control_access_to_media).

- Use a synthetic photo to verify anonymous, owner, assigned reviewer, expired and deleted access for originals, thumbnails and cached versions. Require private delivery and short-lived authorization where appropriate.
- Files up to 4 MiB pass through the browser unchanged. Verify metadata removal before external storage, including location tags, and enforce decoded pixel limits. Test with a synthetic tagged file. No conclusion about existing photos follows from this code check.

#### Deletion needs durable progress
**P1 · Code finding.** Retention reads up to 100 expired chats, removes remote media, then deletes by ID. A chat can be updated after selection. A failed media deletion skips that chat, but the run can still be recorded as succeeded. The scheduled route returns hasMore without scheduling the next batch. A partial failure can leave a retained chat with some photos already gone.

Mark a chat for deletion only while it still qualifies. Serialize that state with new messages. Keep one retryable media task per asset and track partial failures, oldest overdue record and batches remaining. Use the same mechanism for account deletion, which currently waits on remote deletes inside a database transaction.

**Acceptance drill.** Seed 101 expired test chats. Update one during cleanup and fail one remote delete. The active chat survives intact, the failure remains visible, and a second run clears only eligible records. Document which audit, contact and backup records survive account deletion. Rehearse restoring a disposable backup and reapplying deletions.

**Export boundary.** The download includes owned chat history, photo links, consent and activity. Enquiries live separately and may involve unverified email addresses. Explain the scope of the download and support verified enquiry requests without joining records by email alone.

Evidence · lib/prepare-upload.ts:4-13, lib/media.ts:43-81, lib/data/store-photo.ts, lib/data/actions/export.ts, lib/retention-service.ts:50-85,110-142, lib/data/actions/accounts.ts:86-109, app/api/cron/retention/route.ts.

## 11 / Performance and operations
### Reduce repeat work on both sides
**Measured locally.** Chromium resource timing, cold contexts, initial load through network idle. The mobile viewport was 390 × 844 at 3× pixel density, desktop 1440 × 900 at 1×. Figures include requests initiated by the page. They are indicative transfer sizes, not measured field performance.

| Route | Total transfer | JavaScript | Observation |
| --- | --- | --- | --- |
| Home, mobile | 627 KiB | 172 KiB | Hero rendered 350 CSS px wide and requested a 2048 px candidate. |
| Home, desktop | 430 KiB | 172 KiB | Hero rendered 575 CSS px wide and requested 1200 px. |
| Guest chat, mobile | 328 KiB | 255 KiB | The initial screen fits at 390 × 844 and 320 × 568. |
| Partners, mobile | 397 KiB | 168 KiB | A long page of 4,678 CSS px. Put the next action near the offer. |
| Pilot contact, mobile | 245 KiB | 166 KiB | The first screen reaches the email field. Keep optional data optional. |

#### P1 improvements with observable results
- **Mobile data.** Size the hero to its actual container and compare crop quality. Split signed-in history and feedback from the initial guest bundle if profiling confirms a saving. Measure a low-end Android phone, iOS Safari, large text, keyboard-only and screen-reader use.
- **History.** The chat requests only 50 conversations. There is no next-page action. A visible saved chat refreshes the full thread every minute, or every 15 seconds while waiting. Add history pagination and a lightweight status check that still delivers withdrawals. Verify a user can reopen and delete chat 51.
- **Staff queue.** The dashboard renders five items but loads all qualifying assessments and all matching reviews. Filter, sort and paginate in PostgreSQL. Measure at 10,000 synthetic assessments. Index the newest decision per assessment and an explicit review status if profiling warrants it.
- **Operations.** Health checks run daily and cover recent and 25-hour windows. Delivery can fail while the route still returns ok. Alert a named operator on missed schedules, undelivered alerts, queue age and incomplete retention. Rehearse a failed notification.

Evidence · components/marketing/hero.tsx:24-34, components/app/chat-screen.tsx:232-278,306-312, lib/data/load-conversation.ts, app/admin/dashboard/page.tsx:30-68, lib/data/actions/admin.ts:441-526, app/api/cron/health/route.ts.

## 12 / Product choices
### What to keep, add, remove and defer
**Strategy.** The [FarmHack working plan](https://app.notion.com/p/439c71e7355f816cbe6ffe8e25bdc90f) describes a multi-crop service for Nigeria. The Partners page proposes one crop in one area for a paid trial. Those goals fit together. Choose the trial crop with a partner and a qualified professional. The tomato material gives you a starting point, without deciding the market.

| Keep | Add next |
| --- | --- |
| Web guest question, private receipt and same-chat registration. | Saved chats entry, network-limit explanation and a recovery screen for interrupted sends. |
| Recognizable farm imagery, simple first screen, optional photos and examples. | Ask one useful question at a time about duration, spread, growth stage or recent change. Let the grower say “unsure”. |
| Separation of signs, possible causes and uncertainty. | Show the most important next check and urgent referral first. Put detail behind disclosure. Explain when no reviewed reference was available. |
| Partnership form and private enquiry inbox. | Assign a lead owner, next contact date, response target, qualification and pilot decision. Use a manual weekly review first. |

#### Remove or simplify
- Remove reusable staff-issued passwords, automatic retries for safety decisions, destructive default reseeding and duplicate measures of “helped”. Replace each with the workflow on pages 5-10 and 13.
- Retire the old review as an active backlog. Password recovery, progress states and mobile tests now exist. Update PDR.md and docs/architecture.md, which describe an older login-first flow. Date historical figures and distinguish them from current checks. Keep one active roadmap.
- Move routine generated evaluation runs out of Git after preserving named baselines and provenance. Keep reproducible fixtures. Separate the large chat component into intake, receipt continuation, transcript and feedback. Move farmer feedback out of the admin action module.

#### Sequence the channel work
WhatsApp is a priority in the plan. The current optional link contacts the team. It does not deliver automated assessments. Test a clearly staffed, consented pilot channel first, with identity linking and case ownership. The manifest supports a home-screen experience. Start offline work with draft recovery and a reconnect message. Defer full offline records, a native app, pricing pages and more dashboards until field evidence warrants them.

Evidence · README.md:7-29, PDR.md:1-45, docs/architecture.md:55, components/marketing/site.tsx, how-it-works.tsx:97-106, partners.tsx:32-37, app/manifest.ts, FARMHACK_AI_REVIEW.md.

## 13 / Pilot measurement
### Measure what changed for the grower
**P1 before measuring outcomes.** The current question asks whether advice helped. The code derives outcome from that same answer. A farmer can find the explanation useful while the crop deteriorates. The Partners page promises to compare improvement, no change and further damage. Free text cannot reliably supply those categories.

Keep an immediate helpfulness response. At the agreed follow-up time, ask what the farmer did, what changed, whether an adviser visited and whether the situation worsened. Allow “not tried” and “unknown”. A reminder should open the relevant answer. Keep missing responses in the denominator and avoid attributing crop changes to the AI alone.

#### A weekly scorecard for one partner
| Measure | Definition | Decision it informs |
| --- | --- | --- |
| First useful answer | Unique first questions with a relevant, reviewer-accepted next step divided by all eligible first questions. Show failures separately. | Whether to improve intake, coverage or reliability. |
| Access and return | Guest denials, claimed chats, a second question in 7 days and return in 30 days. Split by channel and language. | Who can use the service again and where they stop. |
| Review quality | Reports per 100 answers, serious incidents, reviewer agreement, missed escalations and time to correction. | When to pause a crop, model or language. |
| Follow-up | Due, reached and responding cases. Among respondents, show improved, unchanged, worse, unknown and no action. | Whether the service is useful enough to repeat. |
| Commercial proof | Qualified groups, signed scope, cash collected, cost per resolved case and renewal decision. | Whether a partner will pay enough to cover delivery. |

**Cost discipline.** The dashboard divides estimated model cost by AI event count. A failure and its retry can be two events for one question. Add a case identifier and reconcile actual provider usage, expert minutes, support, messaging, transport and storage. Divide total delivery cost by resolved cases. Report cost per intake as well, so unresolved work stays visible.

Start with one sponsor, a named local reviewer and an agreed case cap. Set the cap from available reviewer minutes divided by measured minutes per case, leaving time for incidents. Track WhatsApp answers separately from button clicks. Use aggregate reporting and obtain permission before sharing any identifiable case.

Evidence · lib/follow-up.ts:10-20, lib/reminders.ts, lib/data/dal/schema.ts:126-157,394-407, lib/data/actions/admin.ts:765-793,887-916,983-1035, lib/cost.ts, components/marketing/partners.tsx:80.

## 14 / Delivery plan
### A practical first month
The sequence below is a recommendation. Timing depends on reviewer availability, partner agreement and the findings from field validation. Reaching day 30 does not authorize a field launch.

| Order | Owner | Deliverable and acceptance test |
| --- | --- | --- |
| Days 1-3 | Engineering | Fix safety retry classification and seed protection first. Simulate provider refusal and transient failures. Repeat setup twice. Published revisions remain unchanged. |
| Week 1 | Founder and product | Observe five returning users on fresh phones. Confirm they can find history, select a language and explain guest access. Interview prospective partners about their last real case and what follow-up cost them. |
| Week 2 | Engineering and reviewer | Build report, assignment, reviewed correction and acknowledgement. Walk a low-uncertainty incident from a guest report to closure. Test stale reviewer decisions. |
| Weeks 2-3 | Agricultural lead and fluent reviewers | Select a crop, locality and languages. Review guidance and fixed copy. Secure permission for representative field images. Freeze a holdout set and score correctness, referral and comprehension independently. |
| Week 3 | Engineering and operations | Implement consented invitations, private media delivery, recovery and cleanup verification. Rehearse a failed upload, a lost response, a worker outage, a photo deletion failure and a restore. |
| Week 4 | Founder and partner | Run a supervised rehearsal. Agree staffing hours, referral route, stop rules, case cap, follow-up window, price and data boundaries. Obtain a paid commitment before expanding operations. |

#### Go, hold or stop
**Go now** with discovery interviews and synthetic demonstrations. The working plan proposes five dealers, 20 farmers and three agricultural professionals. Treat these as discovery targets. Get an account of a recent problem, who helped, how long it took, what was paid and who could sponsor a test.

**Hold field advice** until the expert, language, consent, incident and real-image gates in docs/validation-plan.md have evidence. Require reviewed coverage for the chosen scope and a tested fallback outside it. Pause affected cases on a serious uncontained harm report, unauthorized disclosure or inability to deliver a necessary correction.

**Decide after the trial** using observed repeat use, unresolved cases, cost, signed partner feedback and renewal willingness. If the partner values access to a professional most, invest in turnaround and follow-up before adding AI features.

Source basis · Local code and tests at 050f6ef, docs/validation-plan.md, evaluation/report.md, designsystem.md and the linked working plan. No company revenue, customer numbers or third-party commitments were assumed.
