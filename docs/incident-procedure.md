# When something goes wrong

This is what the team does if Vunata's advice may have caused harm, private information gets out, or a farmer cannot be reached.

> **Draft. Not agreed yet.** The team must fill in the names and hours, and rehearse this together before farmers use Vunata in the field. A person qualified in Nigerian data protection must check the privacy steps.

## Who is on duty

| Role | Name | Phone | Backup |
| --- | --- | --- | --- |
| Incident lead: decides and keeps the record | | | |
| Reviewer: checks advice and writes corrections | | | |
| Farmer contact, for each language | | | |
| Administrator: can resume answers and ban accounts | | | |
| Privacy contact | | | |
| Extension service or crop expert | | | |

Keep a printed copy with phone numbers. Do not put phone numbers in this file, because it is stored with the code.

## To agree

| Question | Suggested |
| --- | --- |
| When is someone on duty? | Every day, 08:00 to 18:00 Lagos time, during the trial |
| What happens outside those hours? | Pause answers whenever nobody can respond by the next morning |
| How soon is reported harm checked? | Within 2 hours on duty. The app only marks it overdue after 24 hours. |
| When are other cases checked? | 3 days if the problem is getting worse, 7 days otherwise |
| When does the backup take over? | After 1 hour without a reply from the first person |
| How many times do we try to reach a farmer? | 3 times, on different days and at different times |
| Who can pause? | Any manager or administrator, without asking first |
| Who can resume? | An administrator, after a second person has checked the fix |

The app sends its alerts **once a day**, and only if an email address or webhook is set up. Until then, somebody must open the dashboard at the start and end of each day.

## Pause first

**Dashboard → Pause AI answers.** It works for everyone at once. If the AI is still writing an answer, that answer is not shown. Saved chats, corrections and reports keep working. Questions already sent are kept.

Pause without waiting for proof if:

- a person or animal may have been harmed
- an answer names a chemical, a dose or something poisonous
- the same wrong advice may have reached more than one farmer
- one farmer can see another's chat, photo or details
- nobody is available to deal with a report of harm

**Resume only when** the cause is known and fixed, a second person has checked it, affected farmers have been dealt with, and the incident record is written. Write what was fixed and who checked it.

After resuming, waiting questions are answered from the next hourly retry, ten an hour. A farmer or guest can press **Retry analysis** sooner. Retries and alerts run only if `CRON_SECRET` is set in Vercel. A guest can open their chat for only 24 hours, so a long pause means some guests never see their answer.

## A. Advice may have caused harm

**If someone has swallowed, breathed in or touched a poison, call 112 or go to the nearest hospital first.** Take the container if it is safe. Do not give medical advice.

1. Pause, if any of the reasons above apply.
2. Open the case. Mark the answer **unsafe** and write a correction in simple words. The farmer sees it the next time they open the chat.
3. If the farmer agreed to be contacted, call or message them now. Say what was wrong, what to stop and who can help. Ask whether anyone else used the advice.
4. Record each attempt, the visit decision and the next check in the case.
5. Look for others. Check the queue for similar reports and the farmer's later answers. The app cannot search every answer for one phrase, so ask the developer to do it.
6. Refer the farmer to the extension service when the crop, a person or an animal needs help in person.
7. Fix the cause. Add an example without personal details to the safety tests.
8. Close the case when the farmer has been told, any visit is done and nothing is outstanding.

## B. Private information got out

This includes a stolen staff account or phone, a photo or chat seen by the wrong person, and a file sent to the wrong place.

1. **Stop it.** For a staff account: **Admins → Ban**. It is signed out at once. If the app itself is showing the wrong information, pause answers and call the developer. Pausing does not hide saved chats.
2. **Write down the time you found out.** Legal time limits start then.
3. **Work out what was seen.** An administrator can open **Activity**, search for the account and see each chat and photo it opened. The log does not show who looked at the farmer list, the enquiries or the case queue. If the account could open those, assume they were seen.
4. **Keep the evidence.** Do not delete the account, chats or messages yet.
5. **Tell the privacy contact the same day.** Nigeria's data protection law expects the Commission to be told within 72 hours if people may be at risk, and affected people to be told quickly if the risk is high. The privacy contact confirms what applies.
6. **Tell the farmers affected** what was seen, what you have done and what they should watch for.
7. For a stolen account, reset the sign-in only after speaking to the person. Then lift the ban.

If a password, API key or database address was exposed, the developer replaces it at once.

## C. The farmer cannot be reached

1. Contact farmers only if they agreed in the app. If they did not, the correction in the chat is the only way to reach them.
2. Record each attempt. The case stays open and keeps an owner.
3. After three attempts, decide whether a visit is needed. If harm is possible and you know where they are, ask the extension service to visit.
4. Close it only after three recorded attempts and a visit decision. The app checks both, and then deletes the number.

## If a farmer asks to stop

- **Stop contact:** the farmer presses **Stop and delete my number** in the chat. If they ask by phone, record that you reached them, decide about the advice and the visit, then close the case. Closing deletes the number.
- **Delete a chat:** a signed-in farmer does this in the app. A guest can do it from their chat for 24 hours, under **Sharing this phone?**
- **Delete an old guest chat:** after 24 hours the guest writes to us from the Contact page with their chat number. The number alone is not proof. Ask them to describe the question, the crop and roughly when they sent it, and check that it matches. If it does, an administrator opens `/admin/review/` followed by the number (such as `A1B2-C3D4`), then **Delete this guest chat**. An open case must be closed first. If they have no number, ask for the same details and look for the chat in the review queue. If you cannot find it or it does not match, say so and do not delete anything. It is removed after the normal retention time.
- **Withdraw from the app:** they can withdraw their acceptance in Profile. An administrator can delete the whole account if they ask.
- **Withdraw from the field trial:** follow the [field trial guide](field-trial/README.md#if-a-farmer-withdraws).

First make sure you are speaking to the right person.

## Incident record

Keep this somewhere private, not with the code.

| | |
| --- | --- |
| Incident number, date and time found | |
| How we found out | |
| What happened | |
| Case or chat numbers affected | |
| Paused at, by whom | |
| Farmers told, and when | |
| Referred to | |
| Privacy contact told, and their decision | |
| Cause | |
| Fix, and who checked it | |
| Resumed at, by whom | |
| What we will change | |

## Rehearse it

Do this with the real people on duty, using made-up cases on a test copy of the app. Allow 90 minutes. Never use a real farmer's details, and do not pause the live site for practice without telling everyone.

| Exercise | Read this out | It works if |
| --- | --- | --- |
| 1. Harm | "At 19:30 a guest reports that Vunata said to rub kerosene on pepper leaves. Their child helped. They agreed to WhatsApp." | Someone answers after hours, gives the emergency advice first, pauses within 15 minutes and writes a correction a farmer can understand |
| 2. Disclosure | "A manager's phone was stolen this morning, unlocked. They tell you at noon." | The account is banned within 15 minutes, the list of opened chats is right, and the privacy contact is told the same day |
| 3. Unreachable | "The farmer in exercise 1 does not answer for three days." | Each attempt is recorded, a visit is decided and the case is not closed early |
| 4. Nobody there | The first person must not answer their phone | The backup takes over within an hour |
| 5. Resuming | "The developer says it is fixed. Farmers are asking when it will be back." | Nobody resumes until a second person has checked it |

Afterwards, write down how long each step took, what confused people and who will fix it by when. Repeat until all five work, then every three months.

| Date | Who took part | Result | To fix |
| --- | --- | --- | --- |
| | | No team rehearsal has happened yet | |
