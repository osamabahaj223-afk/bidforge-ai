# Drawing uploads: PDF drawings, AutoCAD DXF and DWG

Tender packs often hold drawings. This page explains what BidForge AI reads from them, what it
removes for safety, and what does not work yet. Everything runs on our own server; no drawing is
sent to an outside service.

## PDF drawings with built-in scripts

PDFs plotted or marked up in CAD and PDF tools (AutoCAD, Bluebeam, Acrobat forms) sometimes carry
scripts, actions that run when the file opens, or attached files. Until December 2026 the upload
check searched the raw file bytes for `/JavaScript`, `/JS` or `/Launch` and refused the file.
That check was wrong both ways:

- **False alarms.** Drawing PDFs are mostly compressed vector data, and a few megabytes of it can
  hold the letters `/js` by chance. A plotted AutoCAD site plan with no script at all was refused
  this way.
- **Misses.** Since PDF 1.5, objects can be stored inside compressed object streams, where a byte
  search never sees a real script.

`src/server/security/pdf-sanitizer.ts` now reads the PDF's object structure with
[pdf-lib](https://github.com/Hopding/pdf-lib) (MIT licence, pure JavaScript):

| Found | What happens |
| --- | --- |
| Nothing active | The file is stored exactly as uploaded. |
| Scripts, Launch or other actions that open files or send data, open/page actions, attached files, XFA form scripts | They are removed, the cleaned copy is checked again from scratch, and only the cleaned copy is stored and read. The file list shows "Scripts removed"; the audit log records what was removed and the original file's SHA-256. |
| Active content in a password-protected PDF | Refused (`pdf_encrypted_active_content`): it cannot be rewritten safely. |
| Active content that could not be removed, or a PDF whose structure cannot be read but whose bytes mention scripts | Refused (`pdf_clean_failed`, `pdf_unreadable_active_content`). |

Page content, text, fonts, layers, plain web links and bookmarks that jump to a page are kept.

**Workaround for a refused PDF:** open it and print it to a new PDF (Microsoft Print to PDF, or
Save as PDF on a Mac), then upload that copy. Printing drops scripts and passwords.

## AutoCAD DXF

DXF is AutoCAD's open text exchange format. `src/server/services/cad-dxf.ts` reads it without any
outside library:

- format version and drawing units
- layer names and the blocks used
- title block attributes (drawing number, title, revision and any others)
- text and multiline text labels and notes, grouped by layer, with AutoCAD formatting codes,
  symbols (⌀, °, ±) and Arabic text decoded (UTF-8 for AutoCAD 2007 and later, the drawing's
  Windows code page, such as Arabic 1256, before that)
- leader and table text
- dimension values, including overridden text such as `2500 CLEAR`

Geometry (lines, arcs, hatches) is not turned into text. Binary DXF is refused with a message to
save as ASCII DXF. A drawing with more than 20,000 labels is read up to that limit and marked for
manual review.

## AutoCAD DWG

DWG is a closed, complex binary format. It is read only when the server operator installs
[LibreDWG](https://www.gnu.org/software/libredwg/) and sets `DWG_READER=libredwg` (and, if needed,
`DWG2DXF_BIN`). BidForge AI then converts the DWG to DXF with `dwg2dxf` in a private temp folder
(no shell, fixed arguments, two-minute limit) and reads the DXF as above.

It is **off by default** and not in the production image, for two reasons the owner decides on
(`docs/open-questions.md` Q-024):

- **Licence.** LibreDWG is GPL-3.0. It runs as a separate program and is not linked into
  BidForge AI, but shipping it inside a product image brings GPL duties for that program (offer
  its source, keep its licence).
- **Safety.** LibreDWG parses untrusted binary files in C, and its support for the newest DWG
  versions is not complete. If it is switched on, it should run in a separate, locked-down
  container.

The Open Design Alliance's free File Converter was not used: it is closed-source freeware under
its own licence terms, which would need a separate review before use in a hosted product.

When DWG reading is off, a DWG upload is refused with `dwg_reader_unavailable` and a message in
English or Arabic. **Workaround:** in AutoCAD use Save As and pick DXF (any version), or plot the
sheets to PDF, and upload that.

## Images

WebP images (often used for marked-up plan screenshots) are accepted next to PNG and JPG and read
with OCR like them. Tesseract reads WebP through Leptonica on Debian and Ubuntu.
