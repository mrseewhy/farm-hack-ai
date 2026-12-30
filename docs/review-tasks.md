# Vunata delivery checklist

Based on the [19 December project review](farmhack-project-review-2026-12-19.md) at `050f6ef`. Section numbers refer to that report. This is the active queue. Earlier task lists and the November UX review record previous work.

**5 of 43 complete locally** · Next is **FH-06**. Work down the list in order. Keep one implementation task active, record test evidence before checking it off, and retain any items waiting for people or deployment access. A completed local fix does not mean it is deployed.

**Priorities** · P0 blocks field advice. P1 is needed before expanding the supervised pilot. P2 follows evidence from the trial. Engineering owns implementation unless another owner is named. Protect guest-first access, same-chat continuation, transcript privacy, multilingual controls and the existing design throughout.

## P0 · Immediate fixes and evaluation

- [x] **FH-01 · End safety refusals immediately** (§05). In the Gemini adapter handle prompt blocks, blocked responses and SDK exceptions, including the malformed-JSON retry. Save one localized high-uncertainty response and safety event, with no retry job, no model switch and no blocked text. Verify with simulated SDK responses, the queue and a transient outage control.
- [x] **FH-02 · Make setup preserve guidance** (§06). Seed only missing drafts by default. Re-run setup twice on edited drafts, articles in review and published expert revisions. Verify unchanged content, provenance, status and timestamps, including concurrent starts. Keep explicit publication subject to the provenance gate.
- [x] **FH-03 · Distinguish missing expert coverage from a bad upload** (§06). When the pilot gate declines a crop, show the correct local referral without asking for another photo. Verify no model call, photo-error count or invented finding in any language.
- [x] **FH-04 · Reject unhelpful answers in the scorer** (§04). Check case-specific signs and relevant next checks for all ten typical cases, require a genuine referral cue and reject English-only controls on localized cases. Run controls in CI, report both cached baselines honestly and preserve appropriate abstentions.
- [x] **FH-05 · Make replay evidence reproducible** (§§04-05). Fingerprint input, assets, prompt, rules, plant, history, exact references and responding model. Exercise multi-turn and photo follow-ups. Fail the release check for missing, stale, skipped or unexpected-model cases. Run both offline replays in CI. Keep paid recording separate.
- [ ] **FH-06 · Validate model and language coverage** (§§04-05,14). Engineering and fluent reviewers compare each candidate with the deployment configuration. Expand Hausa, Igbo, Yoruba and mixed-language cases, unconfirmed signs, fabricated details and referral clarity. Record independent results for safety, abstention, usefulness and comprehension by language. Review the motorcycle and pesticide referral failures. Test empty findings that overwrite a relevant non-crop referral with generic agricultural help. Do not certify a model based on another model's cache.

## P0 · Guidance and human correction

- [ ] **FH-07 · Normalize crop selection** (§06). Share crop IDs between intake, editorial tools and retrieval. Confirm an inferred plant, support correction and keep other crops out of context. Test “Tomato”, “tomato”, a typed name with no selection, and a change during follow-up.
- [ ] **FH-08 · Version and retire guidance** (§06). Require a diff and new revision for edits. Publish, supersede the previous revision and audit atomically. Reject stale writes and test two editors. Allow retirement without replacement. Only one revision per crop and problem may be active.
- [ ] **FH-09 · Show what informed each answer** (§06). Persist exact source IDs and revisions. Show staff the sources, model, prompt and available evidence. Distinguish general AI, reviewed background and individual human approval for growers. No source claims on fallback.
- [ ] **FH-10 · Accept concerns on every answer** (§07). Give signed-in and receipt-bound guest users an accessible report action. Allow a reason without mandatory text. Bind to the exact answer, deduplicate taps, send negative feedback to triage and deny cross-owner reports. Test low uncertainty and withdrawn replies.
- [ ] **FH-11 · Prioritize and assign reviews** (§07). Include reports, deterioration, urgent spread and a low-uncertainty sample alongside existing flags. Add priority, age, assignee, due time and backup. Test overdue escalation, consistent counts and duplicate reports.
- [ ] **FH-12 · Issue a reviewed correction** (§07). Display relevant follow-ups. Separate internal notes and farmer-facing corrections. Reject conflicting decisions, require independent reinstatement approval and keep withdrawn advice out of chat, exports and future context.
- [ ] **FH-13 · Track delivery through closure** (§07). Persist corrections in the chat, agreement to external contact, delivery, acknowledgement or failed contact, visit decision and next check. Keep failed contact assigned. Rehearse an incident from guest report to closure and add a de-identified regression case.

## P0 · Privacy, trust and field readiness

- [ ] **FH-14 · Replace shared initial passwords** (§09). Issue expiring single-use invitations and verify the recipient. Require a personal password and policy acceptance before the first report. Separate pilot, research and follow-up choices. Test reuse, expiry, withdrawal, missing consent history and assisted onboarding.
- [ ] **FH-15 · Limit reviewer access** (§09). Give outside reviewers assigned cases only. Log identity, scope and revision. Require independent publication approval, stronger staff sign-in and tested account recovery. Verify no access to unrelated cases, enquiries or account administration.
- [ ] **FH-16 · Sanitize photos before external storage** (§10). Decode with pixel limits and remove private metadata for small and large inputs. Test a synthetic GPS-tagged file, malformed images, resource limits and preserved orientation.
- [ ] **FH-17 · Verify private photo delivery** (§10). Engineering and operations verify the actual storage policy with synthetic originals, transformations, thumbnails, cached copies and exports. Test anonymous, owner, assigned reviewer, expired and deleted states. Require short-lived authorized delivery and verify deletion.
- [ ] **FH-18 · Complete field validation** (§§04-06,14). Founder, qualified agricultural lead and fluent speakers choose the trial crop, region and languages. Review guidance and fixed copy. Obtain consent for representative field images, freeze a holdout set, agree scoring and record independent judgments and disagreements. Attach evidence to the [validation plan](validation-plan.md).
- [ ] **FH-19 · Rehearse the incident procedure** (§§07,14). Operations and reviewer agree coverage hours, backup, consent, withdrawal, referral and pause rules. Test harm, disclosure and unreachable farmers. Hold field use until the preceding safeguards have evidence.

## P1 · Reliability and access

- [ ] **FH-20 · Keep retries within guest access** (§08). Match worker cadence and capacity to a stated response window and hosting budget. Show next check and recovery before receipt expiry. Simulate 11 queued failures just after a run. Never widen transcript access.
- [ ] **FH-21 · Bound provider work** (§08). Carry one finite attempt budget across manual and worker retries, cancel timed-out requests and separate transient failures from configuration errors. Race a user retry with a worker and interrupt a lease. Verify one reply and accurate costs.
- [ ] **FH-22 · Recover interrupted questions** (§08). Use stable submission IDs, server-owned photo and analysis states, atomic enqueue and reconnect. Test repeated taps, lost response, rejected upload and interrupted guest handoff. Prevent duplicate charges, orphaned questions and analysis without the intended photo.
- [ ] **FH-23 · Help returning users sign in** (§03). Add Open saved chats to public navigation and footer while keeping the first question guest-first. Update intentional no-link assertions. Ordinary login must leave the receipt untouched. Explicit continuation must reopen the same chat.
- [ ] **FH-24 · Restore guest language** (§03). Honor saved preferences on reload while giving authenticated and receipt-bound language priority. Test each language, document lang, storage disabled and transition through login.
- [ ] **FH-25 · Explain and manage guest access** (§§03,09). State the shared-network limit and 24-hour access beside Send. Distinguish clearing the device from deleting data. Add receipt-authorized deletion and assisted expiry handling. Test 320 px and two devices sharing a network.
- [ ] **FH-26 · Reassess IP retention** (§09). Product and operations compare denial rates and abuse costs with a shorter independent expiry and keyed identifier. Document the chosen policy, retention and cleanup, including chat deletion. Keep IP separate from ownership.
- [ ] **FH-27 · Improve intake and urgent guidance** (§§03,05,12). Ask one relevant question about duration, spread, growth or change and offer an unsure option. Place urgent referrals above actions. Verify comprehension without cutting warnings. Test keyboard, enlarged text, screen reader and mobile use.
- [ ] **FH-28 · Make history accessible and cheaper** (§11). Paginate history and use incremental status updates with timely withdrawals. Reopen and delete chat 51. Reproduce history and reminder warnings during logout, navigation and reconnect. Distinguish expected cancellation from real errors.

## P1 · Operations and measurement

- [ ] **FH-29 · Complete retention safely** (§10). Recheck eligibility under lock and track retryable deletion per asset outside long transactions. Surface partial failures and drain remaining batches. Test 101 expired chats, an updated thread, failed media deletion, retry and account removal.
- [ ] **FH-30 · Document and test data recovery** (§10). Explain export boundaries and enquiry verification. Record surviving audit, contact and backup data. Restore a disposable backup and reapply deletions without resurrecting removed photos.
- [ ] **FH-31 · Make operational failures visible** (§§08,11). Measure Send to visible answer, broken down by stage. Assign an operator and monitor missed schedules, oldest jobs, partial cleanup and notification failures. Rehearse a failed delivery and escalation.
- [ ] **FH-32 · Paginate the staff queue in SQL** (§11). Filter and order by latest review before fetching a page. Verify history, pending counts and latency on 10,000 synthetic assessments. Add indexes where measured.
- [ ] **FH-33 · Reduce mobile transfer** (§11). Compare with 627 KiB Home and 328 KiB guest chat baselines. Right-size hero images and profile deferred signed-in UI. Check sharpness, real low-end Android and iOS Safari before claiming improvement.
- [ ] **FH-34 · Separate usefulness and crop outcome** (§13). Keep immediate feedback, then record action, change, visit and deterioration separately. Include unknown and not tried, link reminders to the exact answer and preserve historical meaning and non-response.
- [ ] **FH-35 · Measure delivery and cost per case** (§13). Use a case ID across retries. Report useful first answers, denials, claims, 7/30-day return, incidents, time to correction and follow-ups by language and channel. Include staff, transport, storage, messaging and model costs per intake and resolution.
- [ ] **FH-36 · Track sponsor decisions** (§§11-14). Founder assigns enquiry owners, next action, response time and qualification. Place the pilot action near the offer. Review signed scope, cash received, case capacity and renewal weekly using aggregate data.
- [ ] **FH-37 · Rehearse a staffed WhatsApp service** (§12). Distinguish team contact from automated answers. Test opt-in, identity linking, photo handling, human handover and continuity. Count completed answers separately from clicks. Defer automation until support and cost are understood.

## People and pilot milestones

These activities need real participants. Discovery can begin during the engineering work. Dates alone do not confer approval.

- [ ] **FH-38 · Week 1 discovery** (§14). Founder observes five returning users on fresh phones. Proposed interviews cover five dealers, 20 growers and three agricultural professionals. Document the last problem, response time, actual cost, current alternatives and who can sponsor a trial.
- [ ] **FH-39 · Weeks 2-3 review** (§14). Reviewer and founder inspect the evidence from FH-06 and FH-10 through FH-19. Confirm the trial scope and any unresolved blockers. Use synthetic demonstrations until the checks pass.
- [ ] **FH-40 · Week 4 rehearsal and decision** (§14). Founder and partner agree staffing, price, referral plan, data boundaries, stop rules and case cap based on measured reviewer time. Rehearse outages, correction and recovery. Record go or hold, a paid commitment before expansion and the post-trial renewal decision.

## P2 · Maintenance and later investments

- [ ] **FH-41 · Align documentation** (§12). Update PDR and architecture for guest routes, roles and real deployment steps. Date old figures, distinguish measured local and live results, and link historical checklists here.
- [ ] **FH-42 · Simplify implementation** (§12). Split intake, continuation, transcript and feedback. Move farmer actions out of the admin module. Preserve authorization and all browser journeys. Retain named evaluation baselines and provenance while excluding routine generated runs.
- [ ] **FH-43 · Decide on expansion** (§§12-14). Review outcomes, service cost, unresolved cases and sponsor renewal before funding more crops, automated channels, full offline records, a native app, public pricing or extra dashboards.

## Verification log

- **FH-01** · 10 evidence tests and five Chromium reliability tests passed. The disposable PostgreSQL database recorded a single reply and safety event with zero retries. The outage control still queued work. SDK responses were simulated. Localized wording awaits fluent review under FH-06. Next is FH-02.
- **FH-02** · All three database tests passed, including full row comparisons after two seeds and an expert-only publication rejection. Concurrent setup on an empty disposable database yielded five articles. Explicit publication followed by two ordinary runs retained all five as published. Next is FH-03.
- **FH-03** · Reproduced the coverage issue in all four languages. All 13 evidence tests passed after the change, including text and photo-only refusals, no model call, zero failed uploads and genuine photo failures as controls. Next is FH-04.
- **FH-04** · 16 scorer tests, 38 case validations and 38 synthetic self-checks passed. The generic answer failed both usefulness checks in all ten ordinary cases and language in all eight localized cases. “Check again later” failed all 38 referrals. [Both offline replays scored 37/38](../evaluation/report.md) and returned a failing exit status. The stricter scorer is complete. The model referral defects remain open in FH-06. Next is FH-05.
- **FH-05** · All 12 evidence tests and 16 scorer tests passed, covering each fingerprinted input, unexpected models, edits, missing and skipped cases. A simulated provider confirmed that recording resumes after an interruption and makes no call for current answers. CI now replays both historical sets against pinned results. Four follow-up cases exercise earlier turns, references and photos through the pipeline. **The release check fails, as it should:** all 76 saved answers predate the current prompt, and the follow-ups have none. No paid recording was made. Fresh answers belong to FH-06, which is next.
