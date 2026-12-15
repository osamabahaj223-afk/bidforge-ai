# OCR: reading scanned pages and images

BidForge AI reads text from scanned PDF pages and from images (`.png`, `.jpg`, `.jpeg`) so that
tender documents that are only pictures of text still reach the analysis.

## How it works

1. **PDFs.** Each page's own text layer is read first and checked (`text-quality.ts`): too little
   text, broken characters, font codes (`(cid:12)`) or mostly symbols mean the layer is not usable.
   Only pages that fail that check are read with OCR, up to `MAX_OCR_PAGES` per file.
2. **Images.** The upload guard checks that the file really is PNG or JPEG, matches its extension
   and is no bigger than `MAX_IMAGE_PIXELS`. The image is then read with OCR as page 1.
3. **OCR engine.** By default this is [Tesseract](https://github.com/tesseract-ocr/tesseract) with the
   Arabic and English models, running on the same server (`ocr-local.ts`). Pages are rendered with
   `pdftoppm` (Poppler). Nothing leaves the server. The programs run without a shell, one thread each,
   with a time limit per page, in a temporary folder that is removed afterwards.
4. **Confidence.** Every OCR page gets a confidence from Tesseract's per-word scores, weighted by word
   length. Pages below `OCR_MIN_CONFIDENCE` are marked "low": the analysis still uses them, but caps the
   confidence of anything taken from them, and the intake screen lists them for checking.
5. **Pages that can't be read.** A page whose OCR text is still empty or garbled is replaced with a
   marker (`[MANUAL_REVIEW_REQUIRED page=N] reason`). The agents skip such pages, and the bid gets a
   warning that names them, so the model never works from empty or garbled text without anyone knowing.
6. **Page numbers** are kept for every page, so requirements found on a scanned page still cite it.

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `OCR_PROVIDER` | `auto` | `auto`: an allowed OCR endpoint if set, otherwise local Tesseract, otherwise mark pages for manual review. `local`, `endpoint`, `gemini`, or `off`. |
| `OCR_ALLOW_EXTERNAL` | `false` | Must be `true` before any page goes to Gemini or to an OCR endpoint on another host. |
| `OCR_ENDPOINT_URL` / `OCR_API_KEY` | none | Optional OCR service. A `localhost` / `127.0.0.1` endpoint counts as local. |
| `MAX_OCR_PAGES` | `50` | Most pages read with OCR in one file; later pages are marked for manual review. |
| `MAX_IMAGE_PIXELS` | `40000000` | Largest image accepted (width × height). |
| `OCR_PAGE_TIMEOUT_MS` | `90000` | Time limit for one page. |
| `OCR_MIN_CONFIDENCE` | `0.6` | Pages below this are marked "low confidence". |
| `OCR_TESSERACT_MATH` | `generic` | `generic` runs the same maths on every processor, so a page reads the same on a laptop, in CI and in production. `auto` is about 1.7× faster but results can differ slightly between processors. |
| `TESSERACT_BIN` / `PDFTOPPM_BIN` | on `PATH` | Paths to the programs if they are not on `PATH`. |

## Confidential documents and Saudi hosting

Tender documents are confidential and may fall under the PDPL. The default reads them only on the
server that runs BidForge AI, so hosting that server in Saudi Arabia keeps the documents there.
Sending pages to Gemini or another outside service needs both `OCR_PROVIDER` and
`OCR_ALLOW_EXTERNAL=true`; it is off by default.

## Installing

The production image (`deploy/Dockerfile`) installs `tesseract-ocr`, `tesseract-ocr-ara`,
`tesseract-ocr-eng` and `poppler-utils`. On Debian or Ubuntu:

```sh
sudo apt-get install -y tesseract-ocr tesseract-ocr-ara tesseract-ocr-eng poppler-utils
```

If the programs are missing, uploads still work: scanned pages are marked for manual review.

## Limits

- Handwriting, stamps, signatures and low-resolution photos read poorly.
- Tables come out as lines of text; columns are not rebuilt.
- Tesseract's Arabic model is good on clean printed text and weaker on decorative fonts.
- With `OCR_TESSERACT_MATH=auto`, results can differ a little from one processor to another: on a faint scan
  a whole line can be read on one machine and missed on another. The default, `generic`, avoids that.
- On a faint or blurred scan a line can still be missed, so a requirement taken from a scanned page should be
  checked against the original before the bid is submitted.

## Tests

`tests/integration/ocr-mode.test.ts` runs the real engine on self-made samples in
`tests/fixtures/ocr/` (a scanned Arabic tender page, and a PDF with a text page, a scanned page and a
blank scan). Rebuild them with `npx tsx scripts/make-ocr-fixtures.ts`. In CI the test fails if the
engine is missing, so the OCR path is always exercised.
