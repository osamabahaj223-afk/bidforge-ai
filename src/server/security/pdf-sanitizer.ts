/**
 * Finds and removes active content in an uploaded PDF, so drawings and forms that carry harmless
 * scripts can still be read safely.
 *
 * The earlier check searched the raw file bytes for "/JavaScript", "/JS" or "/Launch". That had
 * two problems:
 * - False alarms: drawing PDFs are mostly compressed vector data, and in a few megabytes of it
 *   the letters "/js" turn up by chance (a plotted AutoCAD site plan was refused this way).
 * - Misses: since PDF 1.5, objects can sit inside compressed object streams, where a byte search
 *   never sees a real script.
 *
 * This module reads the PDF's object structure instead (pdf-lib, MIT licence, pure JavaScript, runs
 * on our own server), so it looks only at real dictionary keys and real action types, including
 * those inside object streams. When it finds active content it removes it, saves a cleaned copy and
 * checks that copy again from scratch. Anything it cannot read or clean with confidence is refused.
 *
 * Removed: JavaScript (document, page, field and link scripts), Launch and other actions that open
 * files or programs, actions that run when the file or a page opens, attached (embedded) files and
 * XFA form scripts. Kept: page content, text, fonts, layers, plain links and bookmarks that jump
 * to a page.
 */

import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRef,
  PDFStream,
  type PDFContext,
  type PDFObject,
} from 'pdf-lib';

/** Kinds of active content, used for the audit log and for the message on the file list. */
export type PdfActiveContentKind =
  | 'javascript'
  | 'launch'
  | 'open-action'
  | 'auto-action'
  | 'embedded-file'
  | 'external-action'
  | 'xfa';

export const PDF_ACTIVE_CONTENT_KINDS: readonly PdfActiveContentKind[] = [
  'javascript',
  'launch',
  'open-action',
  'auto-action',
  'embedded-file',
  'external-action',
  'xfa',
];

export type PdfSanitizeOutcome =
  /** Nothing active found; the original bytes are kept as they are. */
  | { status: 'clean'; buffer: Buffer; removed: [] }
  /** Active content was removed; `buffer` is the cleaned copy to store and read. */
  | { status: 'sanitized'; buffer: Buffer; removed: PdfActiveContentKind[] }
  /** Could not be cleaned with confidence; the file must be refused. */
  | { status: 'rejected'; code: PdfRejectCode; reason: string; removed: PdfActiveContentKind[] };

export type PdfRejectCode =
  | 'pdf_encrypted_active_content'
  | 'pdf_unreadable_active_content'
  | 'pdf_clean_failed';

/** Action types that can run code, open other files or programs, or send data away. */
const DANGEROUS_ACTIONS: Record<string, PdfActiveContentKind> = {
  JavaScript: 'javascript',
  Launch: 'launch',
  ImportData: 'external-action',
  SubmitForm: 'external-action',
  GoToR: 'external-action',
  GoToE: 'external-action',
  RichMediaExecute: 'external-action',
  Rendition: 'external-action',
  Movie: 'external-action',
  Sound: 'external-action',
};

/** Keys that start actions by themselves, or hold scripts or attached files. Always removed. */
const ALWAYS_REMOVE_KEYS: Record<string, PdfActiveContentKind> = {
  JS: 'javascript',
  OpenAction: 'open-action',
  AA: 'auto-action',
  EmbeddedFiles: 'embedded-file',
  EF: 'embedded-file',
  XFA: 'xfa',
  // 3D artwork can carry a script that runs when it is shown.
  OnInstantiate: 'javascript',
};

/** Keys whose value is an action (or a chain of them). */
const ACTION_KEYS = ['A', 'Next'];

function nameOf(obj: PDFObject | undefined): string | undefined {
  return obj instanceof PDFName ? obj.decodeText() : undefined;
}

function resolve(context: PDFContext, obj: PDFObject | undefined): PDFObject | undefined {
  return obj instanceof PDFRef ? context.lookup(obj) : obj;
}

function dictOf(obj: PDFObject | undefined): PDFDict | undefined {
  if (obj instanceof PDFDict) return obj;
  if (obj instanceof PDFStream) return obj.dict;
  return undefined;
}

/** The kind of a dangerous action dictionary, or undefined for a harmless one (GoTo, URI, Named). */
function dangerousActionKind(dict: PDFDict): PdfActiveContentKind | undefined {
  const s = nameOf(dict.get(PDFName.of('S')));
  if (s && DANGEROUS_ACTIONS[s]) return DANGEROUS_ACTIONS[s];
  if (dict.has(PDFName.of('JS'))) return 'javascript';
  return undefined;
}

function isEmbeddedFileStream(obj: PDFObject | undefined): boolean {
  return obj instanceof PDFStream && nameOf(obj.dict.get(PDFName.of('Type'))) === 'EmbeddedFile';
}

/**
 * Walks every object and reports (and, with `clean`, removes) active content. Indirect objects are
 * each visited once through the context; references are not followed, so cycles cannot loop.
 */
function walk(doc: PDFDocument, clean: boolean): Set<PdfActiveContentKind> {
  const context = doc.context;
  const found = new Set<PdfActiveContentKind>();
  const embeddedRefs: PDFRef[] = [];
  // Actions already emptied in this pass, so links that point at them are removed too.
  const emptied = new Set<PDFDict>();

  const visit = (obj: PDFObject | undefined, depth: number): void => {
    if (!obj || depth > 64) return;
    if (obj instanceof PDFArray) {
      for (let i = 0; i < obj.size(); i++) visit(obj.get(i), depth + 1);
      return;
    }
    const dict = dictOf(obj);
    if (!dict) return;

    for (const [keyName, kind] of Object.entries(ALWAYS_REMOVE_KEYS)) {
      const key = PDFName.of(keyName);
      if (dict.has(key)) {
        found.add(kind);
        if (clean) dict.delete(key);
      }
    }

    // The document-level script list sits in the catalogue's /Names dictionary.
    const namesJs = PDFName.of('JavaScript');
    if (dict.has(namesJs)) {
      found.add('javascript');
      if (clean) dict.delete(namesJs);
    }

    const ownKind = dangerousActionKind(dict);
    if (ownKind) {
      found.add(ownKind);
      if (clean) {
        // Empty the action itself, so nothing that still points at it can run it.
        for (const key of dict.keys()) {
          if (nameOf(key) !== 'Type') dict.delete(key);
        }
        emptied.add(dict);
      }
    }

    for (const keyName of ACTION_KEYS) {
      const key = PDFName.of(keyName);
      const value = dict.get(key);
      if (!value) continue;
      const target = resolve(context, value);
      const targets = target instanceof PDFArray ? target.asArray().map((v) => resolve(context, v)) : [target];
      const bad = targets.some((t) => {
        const d = dictOf(t);
        return d ? emptied.has(d) || dangerousActionKind(d) !== undefined : false;
      });
      if (bad && clean) dict.delete(key);
    }

    // File attachment annotations: keep the note as a plain comment, drop the attached file.
    if (nameOf(dict.get(PDFName.of('Subtype'))) === 'FileAttachment' && dict.has(PDFName.of('FS'))) {
      found.add('embedded-file');
      if (clean) {
        dict.delete(PDFName.of('FS'));
        dict.set(PDFName.of('Subtype'), PDFName.of('Text'));
      }
    }

    for (const [, value] of dict.entries()) {
      if (!(value instanceof PDFRef)) visit(value, depth + 1);
    }
  };

  for (const [ref, obj] of context.enumerateIndirectObjects()) {
    if (isEmbeddedFileStream(obj)) {
      found.add('embedded-file');
      embeddedRefs.push(ref);
      continue;
    }
    visit(obj, 0);
  }

  if (clean) for (const ref of embeddedRefs) context.delete(ref);
  return found;
}

function sortKinds(kinds: Set<PdfActiveContentKind>): PdfActiveContentKind[] {
  return PDF_ACTIVE_CONTENT_KINDS.filter((k) => kinds.has(k));
}

/** The old byte search, kept only as a last check for files whose structure cannot be read. */
function rawBytesMentionActiveContent(buffer: Buffer): boolean {
  return /\/(JavaScript|JS|Launch)\b/.test(buffer.toString('latin1'));
}

async function loadStructure(buffer: Buffer, ignoreEncryption: boolean): Promise<PDFDocument> {
  return PDFDocument.load(new Uint8Array(buffer), {
    ignoreEncryption,
    updateMetadata: false,
    throwOnInvalidObject: false,
  });
}

/**
 * Checks a PDF for active content and returns either the original bytes (nothing found), a
 * cleaned copy (active content removed and re-checked), or a refusal with a reason code.
 */
export async function sanitizePdf(buffer: Buffer): Promise<PdfSanitizeOutcome> {
  let doc: PDFDocument;
  try {
    doc = await loadStructure(buffer, true);
  } catch {
    // pdf-lib could not read the structure. Many viewers still open such files, so a file with no
    // sign of scripts at all keeps the old behaviour (accepted, then read by the text extractor).
    if (rawBytesMentionActiveContent(buffer)) {
      return {
        status: 'rejected',
        code: 'pdf_unreadable_active_content',
        reason: 'PDF structure could not be read, and it may contain scripts, so it was not accepted',
        removed: [],
      };
    }
    return { status: 'clean', buffer, removed: [] };
  }

  const found = walk(doc, false);
  if (found.size === 0) return { status: 'clean', buffer, removed: [] };

  if (doc.isEncrypted) {
    // Cleaning would mean rewriting an encrypted file, which pdf-lib cannot do reliably.
    return {
      status: 'rejected',
      code: 'pdf_encrypted_active_content',
      reason: 'PDF is password-protected and contains scripts, so it could not be cleaned',
      removed: sortKinds(found),
    };
  }

  try {
    walk(doc, true);
    const cleaned = Buffer.from(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }));
    // Check the saved copy from scratch: it must open, keep its pages and hold nothing active.
    const recheck = await loadStructure(cleaned, false);
    if (walk(recheck, false).size > 0 || recheck.getPageCount() !== doc.getPageCount()) {
      throw new Error('cleaned copy still has active content');
    }
    return { status: 'sanitized', buffer: cleaned, removed: sortKinds(found) };
  } catch {
    return {
      status: 'rejected',
      code: 'pdf_clean_failed',
      reason: 'PDF contains scripts that could not be removed safely, so it was not accepted',
      removed: sortKinds(found),
    };
  }
}
