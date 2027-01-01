# Service alerts

What to do when Vunata says something is wrong with the service itself. For harmful advice or a privacy problem, use [When something goes wrong](incident-procedure.md).

## Who gets them

An administrator chooses the **operator** and the **backup** on the dashboard, under **Service alerts go to…**. Both need a manager or administrator account.

1. Vunata checks itself every hour, and once more each day at about 5 am Nigeria time.
2. The operator gets an email. Anyone in `ALERT_EMAIL_TO` gets it too, and so does the webhook if one is set.
3. Open the dashboard and press **I'm on it**.
4. If the alert is urgent and nobody presses it within 2 hours, the backup gets an email at the next hourly check.
5. If an email cannot be sent, it is tried again every hour. The dashboard shows **Not sent to anyone**.
6. The alert closes by itself once a check finds the problem is gone. Until then it is sent again each day.

Email needs `RESEND_API_KEY` and `EMAIL_FROM` in Vercel. Until they are set, alerts appear only on the dashboard.

## Ask something outside to watch too

If the whole site or its schedule stops, Vunata cannot email anyone. Set up a free outside monitor to open `https://www.vunata.com.ng/api/status` **once an hour** and email you when the result is not 200. Checking more often keeps the database awake and may cost money.

The address says only `{"ok":true}` or `{"ok":false}`. It is false when the database is down, or when the hourly job failed or has not run for 3 hours.

## What each alert means

| Alert | What to do |
| --- | --- |
| The hourly job or daily check has not run | In Vercel, open **Settings → Cron Jobs**. Check they are on, then read the logs. Check that `CRON_SECRET` is set |
| The daily cleanup has not finished | Read the Vercel logs for `/api/cron/retention`. Data may be kept longer than the privacy policy says, so fix it the same day |
| Photo files could not be deleted | Check that the Cloudinary account is active and its key is right |
| Google refused because of the set-up | Check the Gemini key, billing and model names |
| Quota or rate limit | Check the limits in Google AI Studio. Questions wait and are tried again |
| Many failures, or answers are slow | Check Google's status page. If answers are wrong as well as slow, pause them |
| Questions are waiting, late or out of tries | Look at the hourly job first. People whose question ran out of tries have no answer and must ask again |
| Server errors | Read the Vercel logs for the time shown |
| Safety reviews are overdue | Open the review queue. Overdue urgent cases come first |
| Answers are paused | Expected after a pause. Resume when the cause is fixed |

## How long answers take

The dashboard shows the time from pressing Send to the answer on screen for the last 7 days, and how long each step takes. The browser reports the time only when the page is still open, so people who leave are counted as answered but not seen.

## Rehearse it

Do this once the email settings are in place.

| Step | Expect |
| --- | --- |
| 1. Put a wrong `RESEND_API_KEY` in a **test** deployment, pause answers there and wait for the next hour | The dashboard shows the alert as not sent |
| 2. Put the right key back | The operator gets the email within about an hour |
| 3. Nobody presses **I'm on it** | The backup gets an email after 2 to 3 hours |
| 4. Press it, then resume answers | The alert closes at the next check |

An automated test does the same with made-up addresses. It passed on 1 January 2027.
