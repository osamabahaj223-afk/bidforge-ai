# Saudi tender submission readiness

The **Saudi submission readiness** panel (review step of a bid) helps a bidder get the documents for a
Saudi tender ready before submission. It is guidance, not legal or tax advice: the tender booklet
(كراسة الشروط والمواصفات) and its addenda always prevail, and the bidder's legal, finance and tax owners
must confirm each item before submission.

Code: `src/lib/saudi-tender/` (catalogue, dates, evaluation), `src/server/services/saudi-submission.ts`,
`src/app/api/bids/[id]/submission-readiness/route.ts`, `src/components/bid/SubmissionReadinessPanel.tsx`,
migration `0010_saudi_submission_readiness`.

## What it does

- **Tender profile.** Buyer (government entity on Etimad, or private company), the law the booklet cites
  (1440H or 1448H), announcement and opening dates, offer value, initial guarantee percentage, and the facts
  that decide which items apply (local SME, foreign investment licence, classification, contracting works,
  engineering services, local content, supplied products). Until saved, the opening date defaults to the
  bid deadline (Riyadh date) and the law follows the bid's creation date.
- **Checklist.** Each item has a status, reference number, issue and expiry dates and notes. Items are
  "Required", "Usually requested" (private buyers, or not mandated by law) or "Not usually needed".
- **Validity checks against the bid opening date.**
  - Company certificates must be valid on the opening date (Implementing Regulations Art. 13(2)).
  - The Saudization certificate is valid 3 months from issue (MHRSD), so it is checked as issue date + 90 days.
  - The initial guarantee must run at least 90 days after opening (Implementing Regulations Art. 70(2)).
  - Anything already expired, or expiring before it must, is a blocker; less than 14 days of margin after
    opening is a warning.
- **Guarantee amounts** with `decimal.js`, rounded up to the halala: initial guarantee at the booklet's
  percentage (warning outside 1% to 2%; none for local SMEs), final guarantee at 5%, and whether the offer is
  at or below the final guarantee exemption threshold.
- **Key dates** in Gregorian and Umm al-Qura Hijri: opening date, offer validity end (90 calendar days under
  1440H; 90 working days under 1448H, counting only Friday and Saturday as weekend, so official holidays must
  be added by hand), minimum initial guarantee expiry.
- **Tender pack mentions.** Each item shows the first pages of the uploaded (non-superseded) tender files
  whose extracted text mentions it, in English or Arabic.
- **Standard terms** of the applicable law, each with its source.
- Readiness counts only required items marked ready that pass their date checks. It is separate from the
  existing export gate, which is unchanged.

Changes are audited as `bid.submission_profile_updated` and `bid.submission_item_updated`. Reading needs
`bid:read`; changing needs `bid:write`. Both tables are tenant-scoped with Row-Level Security on PostgreSQL.

## Sources read

| Topic | Source |
|---|---|
| Guarantees, offer validity, prices, standstill, delay penalties, Arabic | Government Tenders and Procurement Law, Royal Decree M/128 (1440H), Ministry of Finance English text: Arts. 37, 39, 41, 42, 53, 55, 61, 65, 66, 72 |
| Required company documents and their validity, bid bond, two-file submission, advance payment | Implementing Regulations, Minister of Finance decision 1242 (1441H): Arts. 13, 60, 61, 67, 70, 102, 105, 108 |
| New law | Royal Decree M/76 dated 27/02/1448H, Umm Al-Qura (Official Gazette), published 22/03/1448H (4 Sep 2026); Ministry of Finance summary of key amendments |
| Local content and SME preferences | Regulations on Preference for Local Content, Local SMEs and Listed Companies (Ministry of Finance): Arts. 4, 5, 9, 10, 15, 16, 17 |
| Saudization certificate | MHRSD service "Issue Saudization Certificate" (Qiwa, valid 3 months) |
| Chamber membership | Chambers of Commerce Law M/37, Art. 29(1) |
| Commercial registration | Ministry of Commerce: annual confirmation; registration suspended if not confirmed within 90 days |
| VAT | ZATCA: standard rate 15% since 1 July 2020 |
| Etimad steps | Etimad supplier user manual: buy the booklet, attach technical and financial files, fill the BOQ |

## Not confirmed (marked "Requires authorized review")

- The exact date the 1448H law takes effect. Article 111 of the law (official text, Umm Al-Qura) says 120 days
  after publication in the Official Gazette; counted from 4 September 2026 that is 2 January 2027 (our count); the app uses that only to suggest which law to select. The decree confirms that
  tenders announced under the 1440H law stay under it (the Minister may apply some new provisions).
- The new law's implementing regulations, which were not available; every 1448H term is marked for review.
- Fixed validity periods for the GOSI and Zakat certificates (the app checks the expiry date the user enters).
- Whether a VAT registration certificate is a required document (listed as "usually requested").
- The foreign investment licence as a listed document in the 1441H regulations.
- Local Content and Government Procurement Authority (LCGPA) pages and Etimad service pages could not be
  read; local content items rely on the Ministry of Finance regulations text.
- Private-sector buyers (for example programme-specific local content schemes) set their own rules; the
  checklist shows what Saudi buyers commonly ask for and marks it as "Usually requested".
