# WhatsApp, answered by people

How to run a small WhatsApp service where a person answers, and how to rehearse it first. Nothing is automatic: Vunata sends no WhatsApp messages and no AI answers there. Keep it that way until the questions at the end have answers.

## Decide first

| Question | Suggestion | Agreed |
| --- | --- | --- |
| Who answers, and who covers for them? | One named person and a backup | |
| When? | Two fixed hours each weekday. Say so in the greeting | |
| How soon? | The next working session | |
| How many at once? | Five open questions for each person | |
| Who checks crop advice? | The agricultural reviewer, before it is sent | |
| Which phone? | A work phone with WhatsApp Business and two-step verification. Not a personal one | |

Set `FARMHACK_WHATSAPP_NUMBER` in Vercel only when someone is on duty. Without it the website shows no WhatsApp link.

## A conversation from start to finish

**1. Ask before helping.** Send this, in their language, and wait for a yes:

> Hello, this is [name], a person on the Vunata team. I answer [days and hours]. May we help you here on WhatsApp? WhatsApp will handle your messages, and our team will read them. We delete this chat within 30 days of finishing. Reply YES to go on, or STOP at any time.

No yes means no crop advice. If someone may be poisoned or badly hurt, tell them at once to get medical help, and do not wait for a yes.

**2. Find out if they have a web chat.** If they do, ask for the chat number, such as `A1B2-C3D4`. A number can be overheard, so also ask them to describe the question and roughly when they sent it. Open the chat in the review pages and check that it matches. If it does not, treat them as new. **Never** tell them what is in a chat, and never match people by phone number or name alone.

**3. Photos.** Ask them to add the photo in the web chat, which removes the location and can delete it later. If they send it on WhatsApp instead, look at it there. Do not forward it, save it to your phone's gallery or upload it to Vunata for them. Turn off **Save to Photos** (iPhone) or **Media visibility** (Android) before you start.

**4. Answer, or hand over.** Use only guidance the reviewer has approved. Send anything else to the reviewer, without the grower's name or number. Hand over to the extension service when the crop, a person or an animal needs someone there. Tell the grower who will contact them and when.

**5. Keep it going.** At the end of a session, write a line for the next person: what was asked, what was said, what comes next. Use the chat number if there is one. The backup reads it before replying, so the grower does not start again.

**6. If they say STOP.** Reply once: "We have stopped. We will delete this chat." Do it the same day. If they also agreed to contact in a web chat, close that there too.

**7. Record it.** On **Results**, open **Record a WhatsApp question**. Write how it ended and how long it took. Never write the number, name or message.

**8. Delete the chat** from the work phone within 30 days. Check once a week.

If advice may have caused harm, follow [When something goes wrong](incident-procedure.md) straight away.

## What counts

- **Completed answers** are questions a person answered, or sent to an extension officer.
- **Link opened** is how many times someone tapped the link on the website. Most taps are not conversations.

Never add the two together or give a partner taps as answers. Results shows them apart.

## Rehearse it

Use two phones and made-up questions. Nobody outside the team takes part.

| Step | Pass if | Result |
| --- | --- | --- |
| 1. Tap the website link | The right number opens, and **Link opened** goes up by one | |
| 2. Write without saying yes | No crop advice is given | |
| 3. Say yes, and give a real test chat number with the wrong question | You do not link them, or say what is in the chat | |
| 4. Give the right question | The entry is linked to that chat | |
| 5. Send a photo with a face in it | It is not forwarded, saved or uploaded | |
| 6. Ask something the guidance does not cover | It goes to the reviewer, then an officer | |
| 7. Change to the backup half way | The grower does not repeat themselves | |
| 8. Say STOP | One reply, and the chat is gone that day | |
| 9. Record each one | **Completed answers** matches what you did | |
| 10. Say a made-up animal is sick after the advice | The incident steps start within minutes | |

Parts 1, 3, 4 and 9 were tested in the app with made-up data on 1 January 2027. The rest need people.

## Before automating anything

Run the staffed service for at least a month. Then look at Results:

1. How many completed answers in a week, and how long did each take?
2. What did each cost, with staff time and messages?
3. How many questions needed a reviewer or a visit?
4. Would the growers have used the web chat instead?
5. Has the data protection adviser approved sending crop questions through WhatsApp's business service?

Automate only if these show a real need that people cannot meet, and someone can still take over from it at any time.
