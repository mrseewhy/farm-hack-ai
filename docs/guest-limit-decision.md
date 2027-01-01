# Guest questions: how much to remember about a network

> **Decided on 1 January 2027: option E and the sign-in record cleanup, as recommended.** "What happens today" below describes the rules before this change. Review the limits after a month, using the refusal counts on the dashboard.

## The question

A guest can ask one question without an account. To enforce that, Vunata stores the guest's IP address, the public address of their internet connection, for **365 days**. Should it?

## What happens today

- The first guest on a connection gets an answer. Everyone else on it is refused for a year, even if the first guest deletes their chat.
- Many phones can share one address. This is common on mobile networks worldwide. We have no figures for Nigerian networks.
- On newer (IPv6) connections, one phone can have a practically endless supply of addresses. The limit hardly stops anyone there.
- The address never opens a chat. Only the private cookie does. That must stay true whatever is chosen.
- We do not count refusals, so we cannot say how many farmers have been turned away. Only two guests have asked a question on the live site.

## What the limit protects

| | Estimate |
| --- | --- |
| Cost of one answer, from 22 live answers | $0.0011 on average, $0.0016 at most |
| One address asking once a day for a year | $0.57 |
| One address asking 10 times a day for a year | $5.66 |

These use the default prices in our settings, and were recorded before "thinking" was counted. Check them against the Google bill. Even at ten times the cost, remembering addresses for a year protects very little money.

The larger cost is **staff time**, because some answers need a human review. A limit on the total number of guest answers a day protects that. Remembering addresses does not: someone with many addresses gets past it.

## The options

The last three columns estimate how many new guests would get an answer if they arrive evenly through the month and share one address.

| Option | Address kept | 5 a month | 20 a month | 100 a month |
| --- | --- | --- | --- | --- |
| A. Today: 1 each year | 365 days, readable | 2% | under 1% | under 1% |
| B. 1 each 30 days | 30 days | 17% | 5% | 1% |
| C. 1 each 7 days | 7 days | 46% | 18% | 4% |
| D. 1 each 24 hours | 24 hours | 86% | 60% | 23% |
| **E. 10 each 24 hours, 1 for each browser** | **24 hours, scrambled** | **100%** | **100%** | **100%** |

With 1,000 new guests a month on one address, E answers about 29% and D about 3%. Real visits come in bursts, such as a group trying Vunata together at a meeting, so real figures will be lower. That favours E, which can answer ten people at once.

## Recommended: E, with a daily total

1. **One question for each browser every 24 hours.** The private cookie already does this. Someone who clears their cookies can ask again, up to the limits below.
2. **Ten questions for each connection every 24 hours.** Count an IPv6 connection by its network (/64), not by each address.
3. **100 guest questions a day in total.** That is at most about $0.16 a day, or $5 a month. After that, guests are asked to sign in or come back tomorrow. Raise it when reviewers can handle more.
4. **Store a scrambled code instead of the address.** It is made with a secret key, so the database alone does not reveal the address. It is still personal data, because we could match it again with the key.
5. **Delete the code after 24 hours**, in the hourly job. The chat keeps its own, separate retention time.
6. **Count refusals by reason, without addresses**, so the limits can be reviewed with real numbers after a month.

**What we give up.** A determined person can get up to ten free answers a day from one connection. Some farmers may use the free question every day instead of creating an account.

**Deleting a chat** would remove the chat at once, as now. The code would stay for the rest of its 24 hours, so deleting does not give another question.

## A related gap: sign-in records

Each sign-in also stores the person's IP address and browser details. Expired records are never deleted, and the privacy policy does not mention them. On the live site 10 of 11 sign-in records have expired, and 5 of the 11 hold an address.

**Recommended:** delete expired sign-in records in the daily cleanup and describe them in the policy. This applies to farmers with accounts, so they would need to accept the updated policy.

## The law

Nigeria's Data Protection Act covers anything that can identify a person, including an "online identifier". It is safest to treat IP addresses as personal data and keep them only as long as they are needed. This is not legal advice. Your data protection adviser should confirm the choice and the new policy text.

## To decide

| | Recommended | Decision |
| --- | --- | --- |
| Questions for each connection | 10 every 24 hours | Agreed |
| Total guest questions a day | 100 | Agreed |
| How long the scrambled code is kept | 24 hours | Agreed |
| Delete expired sign-in records | Yes, daily | Agreed |

## Sources

- [Cloudflare: many people behind one address](https://blog.cloudflare.com/detecting-cgn-to-reduce-collateral-damage/)
- [Study of shared addresses on mobile networks, 2016](https://arxiv.org/pdf/1605.05606v2)
- [Nigeria's Data Protection Act explained, Future of Privacy Forum](https://fpf.org/blog/nigerias-new-data-protection-act-explained/)
- Live costs and counts were read on 1 January 2027. No addresses were viewed.
