# Arabic screens: what a native-speaker reviewer should check

The Arabic wording in BidForge AI was written by an AI assistant. It has **not** been checked by a
native Arabic speaker. While `ARABIC_REVIEW_STATUS` in `src/lib/i18n/ar-catalogue.ts` is `'machine'`,
the app shows a short notice at the top of every signed-in screen in Arabic mode.

## How the Arabic works

- Screens call `tr('English text')`. The Arabic for that text is in `AR_CATALOGUE`, keyed by the
  English. Text with values uses `{0}`, `{1}` (for example `tr('{0} of {1}', done, total)`).
- Counts use Arabic plural forms written ICU-style, for example
  `{0, plural, one {متطلب واحد} two {متطلبان} few {# متطلبات} many {# متطلباً} other {# متطلب}}`.
  `#` is the count, written in Arabic-Indic digits.
- Text the server builds (agent summaries, alerts, review checks) is matched against `AR_PATTERNS`.
  Anything that matches no pattern is shown as the server wrote it, never half translated.
- Text written by the language model (proposal drafts, summaries) and text from tender files is
  shown as written. It is not machine-translated on screen.
- Dates keep the Gregorian calendar with Arabic month names and digits. Where a screen already
  showed the Hijri date, Arabic mode writes it in words (Umm al-Qura calendar).
- The English/Arabic switch shows at the top of every screen, including sign-in. Build with
  `NEXT_PUBLIC_ENABLE_ARABIC=false` to hide it. Arabic and bilingual proposal documents work either way.

## What to check

1. Legal and procurement terms: كراسة الشروط, الضمان الابتدائي, الضمان النهائي, المظاريف, منصة اعتماد,
   نظام المنافسات والمشتريات الحكومية. These must match the wording buyers use.
2. Plural forms, especially counts of 3 to 10 and 11 to 99.
3. Tone: the English is plain and direct; the Arabic should be too (Modern Standard Arabic).
4. Screens that mix Arabic and English values (company names, file names, amounts) for direction
   problems.
5. Server messages in `AR_PATTERNS` that read awkwardly once a value is filled in.

When the review is done, set `ARABIC_REVIEW_STATUS` to `'reviewed'` to remove the notice.
`tests/unit/i18n-arabic.test.ts` fails if a screen text has no Arabic.

## Buyer type and buyer checklist (D-043)

New Arabic, all machine-made: `src/lib/i18n/ar-catalogue-sector.ts` (screen text), the buyer type and
buyer names in `src/lib/bid-sector/sectors.ts`, the checklist titles and guidance in
`src/lib/bid-sector/requirements.ts`, the private and oil and gas section titles in
`src/lib/proposal-templates/structures.ts`, the two new outlines in
`src/lib/gulf-tender/section-outline.ts` and the two new forms in `src/lib/bid-forms/forms.ts`. Points to
check: "اكتفاء" for IKTVA, "القيمة المحلية المضافة" for ICV, "التأهيل المسبق للسلامة" for safety
prequalification and "شهادة الالتزام بالأمن السيبراني" for Aramco's CCC.

