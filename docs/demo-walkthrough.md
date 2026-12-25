# Demo walkthrough

About ten minutes. Everything shown is fictional demo data.

## Before the demo

Get the three demo tenders ready. This works through the app's own API, and it is safe to run again: tenders that
already exist are left as they are, and the first tender's deadline moves only when it is less than a week away.

```powershell
docker compose run --rm --no-deps -e DEMO_APP_URL=http://app:3000 tools npx tsx scripts/prepare-demo.ts
```

Sign in from the demo buttons on the sign-in page. Bid owner is the best place to start.

## Suggested order

| # | Show | Where |
|---|---|---|
| 1 | Next deadlines, priced value and what needs review | Dashboard |
| 2 | A tender that just arrived, and the addendum that moved its deadline | Citizen Services Portal: Documents, then Tender analysis |
| 3 | Requirements read from the tender, each with its source | Hospital Network Upgrade: Requirements, then Compliance matrix |
| 4 | An Arabic offer in the government format, with each blank marked for a person to fill | Hospital Network Upgrade: Technical proposal |
| 5 | Pricing with VAT, checked against the approved rate card | Hospital Network Upgrade: BOQ & pricing |
| 6 | An offer in the Aramco format, approved by four different people | Maintenance Request Portal: Review & gaps |
| 7 | The final PDF without a draft mark | Maintenance Request Portal: export as the executive approver |
| 8 | The same screens on a phone | Any tender |

## Good to know

- Editing the approved tender withdraws its approvals. That is a good thing to show, but show it last.
- The Aramco sample is a format example. It is not a real Aramco tender, and the app does not connect to Aramco's portal.
- The app makes no compliance claims. Checklists are advice, and the tender booklet prevails.
