# FarmHack AI — Comprehensive UX Review

> **Kept as history.** A review of the first live version on 7 November 2026. Much of it has changed, including password recovery and guest questions. The current checklist is [docs/review-tasks.md](docs/review-tasks.md), and the product today is described in [PDR.md](PDR.md).
**Tested:** https://farm-hack-ai.vercel.app\
**Date:** Sat Nov 07 2026\
**Scope:** Login → Signup → Chat → Profile → Sign out → Login again\
**Constraint:** No code was touched — this is a black-box user journey review only.

---

## Test Account Created
- Test credentials redacted.
- Name: Test Farmer
- Language: English
- Consent: Checked

---

## GOOD — What Works Well

| # | Area | Observation |
|---|------|-------------|
| 1 | **Landing page** | Clean, professional design. Clear value proposition: "Understand your crops, one conversation at a time." Explicitly built for Nigerian farmers. |
| 2 | **Local relevance** | Language options include English, Yoruba, Hausa, and Igbo — major Nigerian languages. This is a strong differentiator for the target audience. |
| 3 | **Signup form** | Complete set of fields: Full name, Preferred language, Email, Password, and a required consent checkbox ("I agree to the privacy and data-processing notice"). Privacy consent is good practice. |
| 4 | **Account creation** | Works end-to-end. Submitting the form creates the account and automatically redirects to `/chat`. |
| 5 | **Sign out** | Works correctly, redirects back to `/login`. |
| 6 | **Login** | Works with the newly created credentials, redirects back to `/chat`. Session persists. |
| 7 | **No console errors** | Zero JavaScript errors observed during signup, login, chat, or profile navigation. |
| 8 | **Chat interface** | Intuitive layout: plant selection (Tomato, Pepper, Maize, Cassava, Yam, Other), common sign buttons (yellowing leaves, dark spots, etc.), photo upload, free-text description. |
| 9 | **AI analysis quality** | After a successful retry, the AI returned a detailed, well-structured assessment: suggested actions, observed signs, possible causes, things to check, when to seek help, and an uncertainty level ("high"). Appropriate for agricultural guidance. |
| 10 | **Safety disclaimer** | Clear disclaimer: "This is preliminary AI guidance, not a confirmed diagnosis. Confirm important decisions with a local agricultural extension worker." Important for liability and user safety. |
| 11 | **Retry mechanism** | When AI analysis failed initially, a "Retry analysis" button was offered and worked on the second attempt. |
| 12 | **Profile & settings** | Full settings page: language preference (saved to account), password change (current + new), data download ("Download my data"), and privacy/retention notice. |
| 13 | **Conversation management** | "Your conversations" list, "New chat" button, "Delete conversation" option. |
| 14 | **Theme toggle** | Light/dark mode switch available in header. |
| 15 | **UX guardrails** | Send button is disabled until a plant/sign is selected — prevents empty submissions. |

---

## OK — Works, But Has Quirks

| # | Area | Observation |
|---|------|-------------|
| 1 | **First AI analysis fails** | The initial analysis returned "Could not analyze the crop. Please try again." The retry succeeded. This may be a cold-start or service flakiness issue, but a first-time user might abandon after the first failure. |
| 2 | **Disabled send button not explained** | The "Send message" button starts disabled with no tooltip or hint explaining why. New users may wonder why they can't send. |
| 3 | **Empty conversations state** | "Your conversations will appear here" — expected for a brand-new account, but could be more welcoming with an onboarding tip. |
| 4 | **Language switch unverified** | Changed the profile language select to Yoruba, but could not visually confirm the UI actually switched (may be a controlled component issue or requires page reload). |
| 5 | **Message input disabled during processing** | After sending, the text input and send button are disabled while the AI processes. No loading indicator is shown, so users don't know if it's stuck or working. |

---

## CAN BE DONE BETTER — Recommendations

| # | Area | Issue | Suggestion |
|---|------|-------|------------|
| 1 | **AI reliability** | First analysis attempt failed; retry worked. | Investigate why the first call fails. Add automatic retry or a more graceful fallback. Show a loading spinner so users know processing is happening. |
| 2 | **Login page** | No "Forgot password?" link. | Add password reset flow — essential for any authentication system. |
| 3 | **Signup form** | No password strength indicator. | Add a strength meter to help users choose secure passwords. |
| 4 | **Onboarding** | No welcome message or guide for new users. | Add a short onboarding tooltip or first-screen guide explaining how to use the chat (select plant → describe signs → send). |
| 5 | **Error states** | When AI fails, the input area is disabled with no clear path forward except "Retry analysis." | Make the retry more prominent, keep input enabled so users can edit their description, and show the error in a clear alert banner. |
| 6 | **Accessibility** | Form inputs were not exposed in the accessibility tree snapshot (labels exist but input refs were missing). | Verify ARIA labels and semantic HTML so screen readers can navigate the form properly. |
| 7 | **Responsive/mobile** | Not tested on mobile. Nigerian farmers often primarily use phones. | Test and optimize for mobile view — buttons, text input, and photo upload should work well on small screens. |
| 8 | **Privacy notice link** | Signup has "Read the notice" link next to consent checkbox. Not tested if it opens a modal/page. | Ensure the privacy notice is easily accessible and readable before consent. |
| 9 | **Email verification** | No email verification step observed after signup (account works immediately). | Consider whether email verification is needed for security/trust, or explicitly state it's not required. |
| 10 | **Language persistence** | Language preference is saved to account, but switching didn't visibly take effect during testing. | Verify language changes apply immediately to the UI without requiring logout/login. |

---

## Summary

**FarmHack AI is a functional, well-designed MVP that delivers on its core promise:** helping Nigerian farmers understand crop issues through AI-guided conversations. The signup/login flow works flawlessly, the chat interface is intuitive, the AI analysis is detailed and safe (with appropriate disclaimers), and the multi-language support is a genuine strength for the target market.

The main areas for improvement are **AI reliability** (first attempt failed), **missing password reset** on login, **better error/loading states**, and **mobile responsiveness**. None of these are blockers — they are polish items that would take the app from "works" to "excellent."

**Verdict:** The account creation and authentication flow works properly. The core chat feature is functional and produces useful agricultural guidance. Recommended for use with the caveats above.
