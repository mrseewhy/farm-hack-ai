# Downloads, deletion and backups

What a person can take away, what stays after they leave, and how to restore a backup without bringing deleted data back. Written for the developer and the privacy contact. Have the data protection adviser check it before the field trial.

## What the download holds

A signed-in person downloads their own data in **Profile & settings**. The file says what it holds and what it leaves out.

| In the file | Not in the file |
| --- | --- |
| Account details and privacy choices | Messages sent from the Contact page |
| The last 365 days of account activity | Notes staff wrote while checking an answer |
| Saved chats, answers, feedback, reports and contact permissions | Advice withdrawn as unsafe. Its correction is included |
| Links to photos, which open only while they are signed in | The photo files themselves, and anything already deleted |

A guest has no download. They can read or delete their chat for 24 hours from the same phone.

## When someone asks about a Contact message

Anyone can type any email address into the Contact form. A matching address, or an account with that address, proves nothing, so the app never joins the two.

1. Find the message in **Enquiries**.
2. Write to the email address **saved on that message**. Do not reply to a new address, even if the person says the old one no longer works.
3. Wait for a reply from that address. Ask for a detail from the message if anything seems odd.
4. Send a copy of that message only, or open **Share or delete this enquiry** and delete it. Only administrators can delete.
5. If you cannot confirm it, say so and share nothing. Do not confirm that a message exists. It is removed after 365 days.

If someone asks about their account but cannot sign in, use password recovery. Do not email account data.

## What stays after an account is deleted

| Record | What it holds | How long |
| --- | --- | --- |
| Activity log | Account ID, action and time. No name or email | 365 days |
| Staff audit log | Which staff member did what, with chat, answer or enquiry numbers | No limit set yet |
| Deletion list | The account ID, chat number or enquiry number, and when | 35 days |
| AI usage records | Model, time taken and cost. No text, photo or link to the person | See the privacy policy |
| Question totals | Language, times and choices such as "Helped", with no link to the person | Same as AI usage records |
| Guest and daily limits | A scrambled network code, or an account ID | 24 hours |
| Contact messages | Kept apart from accounts | 365 days |
| Photo files | Only when storage refuses to delete them. Nobody can open them | Until storage confirms |
| Guidance sign-offs | An outside expert's name on guidance they checked | As long as the guidance |
| Database backups | Everything, as it was | See below |
| Emails and WhatsApp messages | Whatever was written there | Delete them by hand |

## Backups

The live database is on Neon, which keeps a history of changes. How far back it goes depends on the plan: check **Settings → Instant restore** in the Neon console and write it here.

| | |
| --- | --- |
| How far back we can restore | *To be confirmed by the owner* |
| Who can restore | *To be named* |

- Keep no backup, branch or download of the live database for more than **30 days**. The deletion list is kept for 35, so it always covers the oldest copy.
- Photo files are on Cloudinary and are **not** in the database backup. A deleted photo cannot be brought back, which is intended.
- Choose the latest time before the damage. The less you go back, the less is lost.

## Restore a backup

A backup brings back chats, accounts and phone numbers that people deleted, advice that staff withdrew, and access that was removed. So restore to a **copy**, clean the copy, and only then use it.

1. **Stop.** In the dashboard, pause new answers. Write down the time.
2. **Make a copy.** In Neon, create a **new branch** from the chosen time. Do not restore over the live branch: the current database holds the list of deletions.
3. **Update the copy's tables:**
   ```bash
   FARMHACK_ENV_FILE=/dev/null DATABASE_URL="<copy>" npm run db:migrate
   ```
4. **See what would be deleted.** This changes nothing:
   ```bash
   LAST_DATABASE_URL="<current>" RESTORED_DATABASE_URL="<copy>" npm run db:reapply-deletions
   ```
5. **Check the numbers.** It lists chats that are in the copy but that nobody asked to delete. These are what you are restoring, or old chats the cleanup will remove again.
6. **Apply it.** Run the same command with `-- --apply`. It asks for the database name first.
7. **Switch over.** Set `DATABASE_URL` in Vercel to the copy and redeploy. Everyone signs in again.
8. **Check.** Open a deleted chat's link, which must not work. Open a kept chat and its photo. Look at the dashboard, then resume answers.
9. **Tell people** whose chats or accounts were made after the chosen time. Those are not in the copy. Photos from those chats are deleted after 7 days, which leaves time to copy a chat across.
10. **Delete the old branch** within 30 days.

If the current database is completely lost, there is no list to apply. Keep answers paused, restore the latest copy available, and have the privacy contact decide before anyone can sign in. Deletions made since that copy must be worked out from emails and staff memory.

The tool repeats chat, account and enquiry deletions, bans and role changes, new passwords, withdrawn consent, deleted phone numbers and withdrawn advice. It signs everyone out and cancels unused invitations. It does not repeat changes to two-step sign-in, guidance or case notes, so check those by hand.

## Rehearsals

| Date | What was done | Result |
| --- | --- | --- |
| 1 January 2027 | Made-up data on the developer's computer: backup with `pg_dump`, deletions, restore with `pg_restore`, then the tool | See [the checklist](review-tasks.md) |
| *To do* | The same steps on a Neon branch, by the person who would do it | |
