# Subscriptions and billing

BidForge AI is sold as a subscription per company (deck, December 2026, slides 15 and 16). This page
says how plans, limits and invoices work in the app, what is still an example, and what a real
payment setup needs.

## Plans

One file holds the plans: `src/lib/subscriptions/plans.ts`. Change names, prices and limits there
only; the Subscription page, the platform owner's view, the limit checks and the website's pricing
section all use the same numbers.

| | Starter | Professional | Enterprise |
|---|---|---|---|
| Launch price, yearly (excl. 15% VAT), charged now | SAR 9,000 (USD 2,400) | SAR 24,000 (USD 6,400) | From SAR 60,000 (USD 16,000) |
| Launch price, monthly | SAR 900 | yearly only | yearly only |
| Standard price, yearly (deck) | SAR 18,000 (USD 4,800) | SAR 45,000 (USD 12,000) | From SAR 120,000 (USD 32,000) |
| Standard price, monthly (deck) | SAR 1,500 | yearly only | yearly only |
| Users | 3 | 10 | No limit |
| New bids a month | 5 | No limit | No limit |
| AI runs a month | 60 (example) | 600 (example) | No limit (example) |
| File storage | 5 GB (example) | 50 GB (example) | 500 GB (example) |
| Chosen by | the company | the company | the platform owner, under a contract |

Launch prices are about half the deck's prices: the owner chose lower prices at launch so that the
first companies sign up, and plans to raise them after about a year (2026-12-29). Screens and the
website show the standard price struck through beside the launch price. To end launch pricing, copy
the standard prices into the charged prices in `plans.ts` and set `LAUNCH_PRICING` to false. To keep
an early customer on the launch price after that, set their contract price from All companies.

Standard prices, users and bids come from the deck. **AI runs and storage are example values** that the deck
does not give: they are marked `example: true` in `plans.ts`, and the platform owner sees them with a
star on the Subscription page. Set the real values before launch. Other example values in `plans.ts`:
the 14-day grace period after a renewal date and the 14 days an invoice stays open.

Launch pricing replaces the deck's founding offer of 40% off the first year, so the two are not added
together. The free pilot of 30 to 60 days stays: the platform owner sets the trial length when
starting a trial. The discount field remains for negotiated discounts.

## What each person sees

- **Company admin** (`/subscription`): plan, status, trial and renewal dates, usage against each
  limit with warnings at 80% and 100%, plan cards with upgrade and downgrade, cancel or keep at
  renewal, and the billing history.
- **Everyone in the company**: a one-line notice at the top of each page when the trial ends within a
  week, a renewal is due, work is paused, or a limit is nearly used. No prices.
- **Platform owner** (`/platform`, "All companies"): every company with its plan, status, next date,
  users, bids this month and open invoices, plus totals; for each company, set the plan, status,
  billing cycle, dates, discount, contract price and contract limits, start a trial, renew for the
  next period, and mark invoices paid or void. Each change is written to that company's audit trail.

The platform owner is a workspace admin whose email address is listed in `PLATFORM_OWNER_EMAILS`
(comma-separated) in `.env`. Nobody has this view until an address is added. Use your own admin
account, never a demo account: demo accounts share a published password.

## Rules

- A company with no plan assigned has no limits (existing workspaces stay as they were). New
  companies made with `scripts/create-tenant.ts` start a 30-day free trial of Professional unless
  `--plan`, `--trial-days` or `--no-plan` say otherwise.
- Users: adding or reactivating a user beyond the limit is refused.
- New bids and AI runs count per calendar month, Riyadh time. AI runs are draft and extraction runs
  (`ai_runs`), three-agent reviews and bid agent runs. Small "Suggest with AI" field suggestions are
  not counted.
- Storage counts uploaded tender files and brand assets.
- The six-step bid agent needs Professional or Enterprise. The other plan features (Gulf buyers,
  knowledge approvals, SSO, private deployment) are listed on the plans but not switched off in the
  app yet.
- When a trial ends, or a subscription is cancelled or expired, new bids, AI runs, uploads and users
  are refused. Reading, editing and exporting keep working, so no company loses access to its bids.
- Upgrades apply at once; the invoice covers the difference for the rest of the period. Downgrades
  start at renewal and are refused while the company has more users or files than the smaller plan
  allows. Enterprise is set by the platform owner only.
- Money is computed on the server with decimal.js. Invoices add 15% VAT after any discount.

## Payments today: manual, test mode

No payment company is connected and no card details pass through the app. Invoices are records in
BidForge; the company pays by bank transfer as agreed, and the platform owner marks the invoice paid
with the transfer reference. These invoices are billing records, **not ZATCA e-invoices**.

## Connecting a real payment provider later

The code is ready for one behind `src/server/services/billing/provider.ts` (`BillingProvider`):
implement `requestPayment`, register it in `billingProviderFor`, put its keys in the environment
(never in the repository), and add a webhook route that checks the provider's signature before
marking an invoice paid. Plans, limits and screens do not change.

Decisions for the owner before real payments (nothing has been signed up for):

1. **A registered company.** Payment providers and ZATCA need a commercial registration (CR) and a
   bank account in the company's name.
2. **VAT and e-invoicing.** VAT registration with ZATCA is required above SAR 375,000 a year of
   taxable supplies (voluntary from SAR 187,500), and ZATCA e-invoicing (Fatoora) phase 2 means
   invoices must be produced and reported by a compliant solution. Decide whether invoices come from
   an accounting system that already does this, or from BidForge integrated with ZATCA.
3. **A payment provider.** Options often used for Saudi subscriptions, to compare on fees, recurring
   billing, mada support and onboarding (check current terms and licensing with each):
   Moyasar, HyperPay, Tap Payments, PayTabs, Checkout.com and Amazon Payment Services. Check whether
   Stripe serves Saudi-registered businesses at the time you decide.
4. **Payment methods.** mada cards are expected in Saudi Arabia; also Visa and Mastercard, Apple Pay,
   STC Pay, SADAD for bill payment, and bank transfer, which many B2B buyers prefer for yearly plans.
5. **Prices.** Confirm the deck's prices with design partners, and set the real AI run and storage
   limits.
