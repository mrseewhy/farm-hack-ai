# Product requirements

**Updated 1 January 2027.** This describes Vunata as it works now. Active work is in the [delivery checklist](docs/review-tasks.md). How it is built is in the [architecture notes](docs/architecture.md).

## What it is

Vunata helps a grower in Nigeria describe a crop problem, with or without a photo, and get a careful first answer in English, Yoruba, Hausa or Igbo. The answer separates what was seen, what might cause it, what to check, what is safe to try and when to get help. It is not a diagnosis.

Any food or garden plant is accepted. Written guidance exists only for tomato, and no agricultural expert has reviewed it yet. Vunata is a working prototype and is **not approved for field advice**. What must come first is in the [validation plan](docs/validation-plan.md).

## Goals

- A first answer without an account, on a small or slow phone.
- Never give pesticide names, doses or a certain diagnosis. Say what is not known.
- Put urgent help before anything else.
- Let a person check, correct or withdraw an answer, and make sure the grower finds out.
- Keep as little personal data as possible, and delete it when asked.
- Count honestly what helped, what failed and what it cost.

## Not now

Each of these waits for evidence from a supervised trial ([FH-43](docs/review-tasks.md)): more crops with written guidance, automatic WhatsApp or SMS answers, full offline records, a native app, public prices, voice and outbreak warnings.

## Who uses it

| Role | How they join | Lands on | Can open |
| --- | --- | --- | --- |
| Guest | No account | `/chat` | Their own one question, from the same browser, for 24 hours |
| Farmer | Signs up, or is invited | `/chat` | Their own chats, photos and profile |
| Outside reviewer | Invited by an administrator | `/admin/dashboard` | Only open cases and guidance assigned to them, without names or numbers |
| Manager | Invited by an administrator | `/admin/dashboard` | Cases, guidance, farmers, enquiries, results. Can pause answers |
| Administrator | Invited, or set up on the command line | `/admin/dashboard` | Everything above, staff accounts, the activity log, costs, deletions and resuming answers |

Public sign-up only ever makes a farmer. The server decides the role on every request. Reviewers, managers and administrators need a code from an authenticator app each time they sign in.

## Main journeys

**A first question.** Someone opens `/chat` and asks, with an optional photo. If the crop is unclear the app asks which one. It may ask one more short question, which can be skipped. The answer stays open in that browser for 24 hours. Signing up or signing in from there moves the chat into the account.

**Coming back.** **Open saved chats** is on every public page. A farmer continues a chat, downloads their data or deletes a chat. Two days after the last answer the app asks how the crop is, apart from whether the answer was useful.

**If the AI fails.** The question is saved and tried again every hour, up to six times in all. The page shows when to expect the next try.

**A concern.** Anyone can report any answer. Urgent reports go to the top of the queue, with a reviewer, a backup and a due time. Staff can withdraw advice and write a correction. The grower sees it in the chat and confirms reading it. With permission, staff can call or message about that answer. The case stays open until the grower knows and any visit is settled.

**Something goes wrong.** Any manager can stop new answers at once. Only an administrator can start them again. See the [incident procedure](docs/incident-procedure.md) and [service alerts](docs/service-alerts.md).

**A partner.** They write through **Contact**. Staff give the enquiry an owner, a next step and a stage.

## Pages

| Page | Who | For |
| --- | --- | --- |
| `/`, `/about`, `/partners`, `/how-it-works`, `/faqs`, `/contact`, `/privacy`, `/terms` | Everyone | Public site |
| `/whatsapp` | Everyone | Counts a tap, then opens WhatsApp, where a person answers |
| `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/join`, `/two-step`, `/redirect` | Everyone | Accounts and invitations |
| `/chat` | Guests and farmers | A new question, or a guest's answer |
| `/chat/[id]` | The farmer who owns it | A saved chat. The address holds a random ID |
| `/profile`, `/profile/activity` | Signed in | Language, password, privacy choices, download, own activity |
| `/admin/dashboard` | The team | Review queue, pause, service alerts, AI health |
| `/admin/review/[conversationId]` | The team, if the case is theirs to see | One case |
| `/admin/guidance`, `/admin/farmers`, `/admin/enquiries`, `/admin/results` | Managers and administrators | Guidance, people, messages, results and costs |
| `/admin/admins`, `/admin/activity` | Administrators. Managers see only their own activity | Staff accounts and the platform log |

## Rules that must not change

1. A guest can ask before making an account, and a shared phone or network never opens someone else's chat.
2. Every read and change checks who is asking, on the server.
3. Row numbers never leave the server.
4. Withdrawn advice stays out of the chat, the download and later AI requests.
5. Photos lose their location and device details before they are stored, and open only through Vunata.
6. An answer never claims an expert checked it unless one did, from their own account.
7. Fixed wording in Yoruba, Hausa and Igbo is a draft until a fluent speaker approves it.
8. Every control works by keyboard, at 320 px wide, and is off until the page can use it.
9. People who do not reply are counted as not replying.

## Decided

| Question | Decision |
| --- | --- |
| Hosting | Vercel, with PostgreSQL on Neon and photos on Cloudinary |
| AI | Google Gemini. The model and fallbacks are settings |
| How long chats are kept | 365 days after last use, unless the setting says otherwise |
| Guest limits | One question for each browser, 10 for each connection and 100 in all, every 24 hours |

## Still open

Who reviews guidance and wording, the trial crop, region and languages, who is on duty and when, the trial's price and case limit, and which plan to host on. These need people and are in the [checklist](docs/review-tasks.md).
