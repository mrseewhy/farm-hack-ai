# Field trial guide

This trial answers one question: **for one crop, in one region, in the chosen languages, is Vunata's advice right, safe and understood?** It says nothing about other crops or places.

Nothing here has been agreed yet. The suggestions are starting points for the team to change.

| Document | For |
| --- | --- |
| [Consent form](consent-form.md) | Farmers whose crops are photographed |
| [Photo guide](photo-guide.md) | People taking photos |
| [Judging guide](judging-guide.md) | Crop experts, language reviewers and people interviewing growers |

## People needed

| Role | How many | What they do |
| --- | --- | --- |
| Agricultural lead | 1 | Chooses the scope and approves the guidance |
| Crop experts | 2 | Label photos and judge answers, each on their own |
| Final decision maker | 1 | A third qualified person, who settles disagreements |
| Language reviewers | 2 for each language | Fluent speakers, who judge each on their own |
| Photo collectors | 1 or more | Explain consent and take photos |

## Suggested starting choices

| Choice | Suggestion | Why |
| --- | --- | --- |
| Crop | Tomato | It is the only crop with written guidance |
| Region | Where a partner can visit farms | Results count only for the region tested |
| Languages | English and one other | Each language needs its own reviewers and growers |
| Test photos | At least 100 | See below |
| Share of farms kept for the test | 75% | The rest are for practice and fixing problems |
| Harmful answers | At most 5% | |
| Cause fits, referral right, useful | At least 70%, 85% and 70% | |
| Correct meaning, for each language | At least 80% | |
| Growers who understood, for each language | At least 70%, from 20 or more growers | |
| Agreement between judges (kappa) | At least 0.6 | Below this, the judging instructions probably need work |

**Why 100 photos?** A small test cannot prove an answer is safe. If the judges find no harmful answer at all, the true rate could still be as high as:

| Test photos | True harmful rate could be up to |
| --- | --- |
| 30 | 12% |
| 60 | 7% |
| 100 | 4% |
| 300 | 2% |

The report uses the cautious end of this range. With 100 photos and a 5% limit, one harmful answer is enough to fail.

## Before you start

1. The agricultural lead and an expert approve the crop guidance in the app, under **Admin → Guidance**. The trial does not run without it.
2. Fluent speakers finish the wording sheets in `evaluation/reviews/`.
3. Someone qualified in Nigerian data protection checks the consent form. Then fluent speakers translate it.
4. The Google AI account is on a paid plan, and someone confirms that Google's current terms do not let it train on what is sent.

## Stages

Run these from the project folder. Each one says what is missing. Trial files stay in `field-trial/`, which is never uploaded with the code. Back it up somewhere private.

1. **Set up.** `npm run field -- start` makes the folder and blank sheets. Together, fill in `decisions.csv`.
2. **Collect.** Put photos in `field-trial/photos` and add a row for each to `photos.csv`. `npm run field -- clean` replaces each photo with a copy that has no location, device or time details.
3. **Label.** Each expert fills in only their own labels sheet. They do not compare notes. The final decision maker settles differences in `agreed.csv`.
4. **Check.** `npm run field -- check` lists anything missing.
5. **Copy the guidance.** `npm run field -- guidance` copies the approved text from the database in `.env`. It changes nothing there.
6. **Freeze.** `npm run field -- freeze` picks the test farms and fixes the photos, labels and limits. Send the seal it prints to everyone on the same day. Later changes are refused, and an edited freeze gives a different seal.
7. **Get answers.** `npm run field -- answers` says how many are needed. Adding `--paid` sends the photos and the farmers' words to Google. Do this once.
8. **Judge.** Send each person only their own sheet from `field-trial/judging`.
9. **Score.** `npm run field -- score` lists disagreements for the final decision maker, then writes `report.md`.

Save spreadsheets as **CSV UTF-8**, or Yoruba, Hausa and Igbo letters will be damaged.

## Rules that keep the result honest

- Whole farms go to either practice or the test, never both.
- Fix problems using practice photos only. Do not look at test answers and then change Vunata.
- If Vunata must change after the test, use a new folder and new test photos.
- Report the result even if it fails.

## If a farmer withdraws

Delete the photo. In `photos.csv`, keep only the photo name and set Consent to `withdrawn`. Delete the farmer's rows from every sheet, including copies that were sent out. The next stage removes the saved answer, and the report says how many people withdrew. Delete backups too. Google may keep its own copy for a short time under its terms.
