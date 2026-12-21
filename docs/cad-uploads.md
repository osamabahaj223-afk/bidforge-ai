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

DWG is a closed, complex binary format. BidForge AI reads it by converting it to DXF with
[LibreDWG](https://www.gnu.org/software/libredwg/)'s `dwg2dxf` and then reading the DXF as above.
The owner chose on 2026-12-21 to switch this on (Q-024).

### How it runs

LibreDWG runs in its own container, `dwg-converter` (target `dwg-converter` in
`deploy/Dockerfile`), never inside the web app:

- **No network.** The container has `network_mode: none`: no interface but loopback, so a bug in
  the converter cannot reach the internet, the database or the app.
- **Locked down.** Read-only file system, all Linux capabilities dropped, `no-new-privileges`,
  non-root user 1001, 2 GB memory and 64 processes for the container.
- **Per-file limits** (`deploy/dwg-converter/convert-loop.sh`): 120 seconds, 1.5 GB of memory,
  200 MB of output, 64 open files and no core dumps for each drawing. A drawing that breaks a limit
  is reported as unreadable and the upload shows a message asking for a DXF or PDF export.
- **One shared folder.** The app and the converter share only the `dwgspool` volume. The app writes
  `in/<id>.dwg`, the converter writes `out/<id>.dxf` or `out/<id>.err`, and both delete the files
  as soon as the result is read (anything left over is removed after 10 minutes). Drawing content
  is never written to logs.
- The app accepts DWG uploads only while the converter's heartbeat is fresh, so a stopped
  converter gives a clear message instead of a stuck upload.

### Switching it on or off

```
DWG_READER=spool docker compose -f deploy/docker-compose.yml --profile dwg up -d --build
```

For local use, the same with `compose.yaml`. `DWG_READER=off` (the default) switches DWG uploads
off again; nothing else changes. `DWG_READER=libredwg` runs `dwg2dxf` inside the app container and
is for development only (no network or memory isolation).

### What the GPL means here

LibreDWG is licensed under the GNU General Public License version 3 or later.

- **BidForge AI's own code stays yours.** The converter is a separate program in a separate
  container. BidForge AI only writes a file and reads the converted file back; it does not link
  LibreDWG, import it or share memory with it. Under the FSF's own reading of the GPL, programs
  that communicate through files and run as separate processes are separate works, so the GPL
  does not extend to BidForge AI. This is our reading, not legal advice: get it confirmed by a
  lawyer before selling the product (`docs/open-questions.md` Q-025).
- **Running it as a hosted service** (customers use BidForge AI in a browser) is not
  "conveying" LibreDWG under GPL-3.0, so no source-sharing duty arises from that alone. (The GPL,
  unlike the AGPL, has no network-use clause.)
- **Giving the `dwg-converter` image to anyone else** (a customer who self-hosts, an on-premises
  install, a published image) is conveying it. Then you must: keep LibreDWG's licence with it
  (`/opt/libredwg/COPYING`, already in the image), provide its exact source code (the release
  archive is in the image at `/opt/libredwg/source/`), and not add restrictions on the recipient's
  GPL rights. Changes you make to LibreDWG itself would also have to be shared under the GPL.
- **Never** copy LibreDWG code into BidForge AI or load it as a library in the app process; that
  would make the combined program subject to the GPL.

### Limits

LibreDWG reads most DWG versions up to the AutoCAD 2018 format (AC1032); its support for the newest
versions is not complete, so some drawings may convert with missing items or fail. Proxy objects
from add-ons (Civil 3D, Plant 3D) are not read. When a drawing fails, export it to DXF or PDF from
AutoCAD.

The Open Design Alliance's free File Converter was not used: it is closed-source freeware under
its own licence terms, which would need a separate review before use in a hosted product.

The LibreDWG release archive is pinned by its SHA-256 in `deploy/Dockerfile` (`LIBREDWG_SHA256`).
The value (LibreDWG 0.13.3) was recorded from the first download over HTTPS from ftp.gnu.org; it can be checked
against the GNU signature file (`libredwg-<version>.tar.xz.sig`) with the GNU keyring.

## Images

WebP images (often used for marked-up plan screenshots) are accepted next to PNG and JPG and read
with OCR like them. Tesseract reads WebP through Leptonica on Debian and Ubuntu.
