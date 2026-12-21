import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFRawStream, PDFString, StandardFonts } from 'pdf-lib';
import { POST as uploadFile } from '@/app/api/bids/[id]/files/route';
import { POST as processFile } from '@/app/api/bids/[id]/files/[fileId]/process/route';
import { getConfig } from '@/server/config';
import { inspectUploadedFile } from '@/server/security/file-guard';
import { readImageInfo } from '@/server/security/image-info';
import { sanitizePdf } from '@/server/security/pdf-sanitizer';
import { cleanMText, readDxf } from '@/server/services/cad-dxf';
import { DwgConversionError, dwgReaderAvailable, resetDwgConverterCache } from '@/server/services/cad-dwg';
import { parseDocumentBuffer } from '@/server/services/parser';
import { makeTr } from '@/lib/i18n/translate';
import { buildAuthedRequest, setupIsolatedTestEnv } from '../helpers/test-harness';

const FIXTURE_DXF = path.resolve(__dirname, '../fixtures/cad/synthetic-warehouse-r2018.dxf');
const NOTE = 'GENERAL NOTE: THE CONTRACTOR SHALL VERIFY ALL DIMENSIONS ON SITE';

/** A one-page drawing PDF with the kinds of active content CAD and form tools add. */
async function pdfWithActiveContent(opts: { encryptMarker?: boolean } = {}): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([842, 595]);
  page.drawText(NOTE, { x: 30, y: 500, size: 11, font });
  page.drawText('DRAWING NO. BF-TEST-ARC-0001  REV C', { x: 30, y: 40, size: 9, font });
  const ctx = doc.context;
  const script = ctx.register(ctx.obj({ Type: 'Action', S: 'JavaScript', JS: PDFString.of('app.alert("hi")') }));
  doc.catalog.set(PDFName.of('OpenAction'), script);
  doc.catalog.set(PDFName.of('Names'), ctx.obj({ JavaScript: ctx.obj({ Names: [PDFString.of('init'), script] }) }));
  page.node.set(PDFName.of('AA'), ctx.obj({ O: script }));
  const launch = ctx.register(ctx.obj({ S: 'Launch', F: PDFString.of('calc.exe') }));
  const attached = ctx.register(ctx.flateStream('attached payload', { Type: 'EmbeddedFile' }));
  const annots = [
    ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], A: launch })),
    ctx.register(
      ctx.obj({
        Type: 'Annot',
        Subtype: 'FileAttachment',
        Rect: [20, 0, 30, 10],
        FS: ctx.obj({ Type: 'Filespec', F: PDFString.of('notes.bin'), EF: ctx.obj({ F: attached }) }),
      })
    ),
    ctx.register(
      ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [40, 0, 50, 10], A: ctx.obj({ S: 'URI', URI: PDFString.of('https://example.com/spec') }) })
    ),
  ];
  page.node.set(PDFName.of('Annots'), ctx.obj(annots));
  if (opts.encryptMarker) {
    // Marks the file as encrypted (the structure stays readable), which is all the check looks at.
    ctx.trailerInfo.Encrypt = ctx.register(ctx.obj({ Filter: 'Standard', V: 1, R: 2 }));
  }
  // Object streams hide dictionaries inside compressed data, where a byte search cannot see them.
  return Buffer.from(await doc.save({ useObjectStreams: true }));
}

/** A clean drawing PDF whose compressed data happens to contain the letters "/jS" and "/Launch". */
async function pdfWithLookalikeBytes(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([842, 595]).drawText(NOTE, { x: 30, y: 500, size: 11, font });
  const bytes = Buffer.from([0x9d, 0xd5, 0x2f, 0x6a, 0x53, 0x3d, 0x41, 0xaa, 0x2f, 0x4c, 0x61, 0x75, 0x6e, 0x63, 0x68, 0x20, 0xfe]);
  doc.context.register(PDFRawStream.of(doc.context.obj({ Filter: 'FlateDecode' }), new Uint8Array(bytes)));
  return Buffer.from(await doc.save());
}

describe('drawing PDFs with built-in scripts', () => {
  it('accepts a clean PDF whose compressed data only looks like a script marker', async () => {
    const pdf = await pdfWithLookalikeBytes();
    expect(/\/(JavaScript|JS|Launch)\b/i.test(pdf.toString('latin1'))).toBe(true); // the old false alarm
    const guard = await inspectUploadedFile('SITE PLAN.pdf', pdf);
    expect(guard.ok).toBe(true);
    expect(guard.scanStatus).toBe('clean');
    expect(guard.sanitizedBuffer).toBeUndefined();
  });

  it('finds scripts inside object streams and removes them, keeping the drawing text and plain links', async () => {
    const pdf = await pdfWithActiveContent();
    // The old byte search would have let this file through untouched.
    expect(/\/(JavaScript|JS|Launch)\b/i.test(pdf.toString('latin1'))).toBe(false);

    const guard = await inspectUploadedFile('drawing.pdf', pdf);
    expect(guard.ok).toBe(true);
    expect(guard.scanStatus).toBe('clean');
    expect(guard.removedActiveContent).toEqual(['javascript', 'launch', 'open-action', 'auto-action', 'embedded-file']);
    const cleaned = guard.sanitizedBuffer!;
    const latin = cleaned.toString('latin1');
    expect(latin).not.toContain('app.alert');
    expect(latin).not.toContain('calc.exe');
    expect(latin).not.toContain('attached payload');
    expect(latin).toContain('example.com/spec');

    const again = await sanitizePdf(cleaned);
    expect(again.status).toBe('clean');

    const parsed = await parseDocumentBuffer('.pdf', cleaned);
    expect(parsed.pages).toHaveLength(1);
    expect(parsed.pages[0]?.text).toContain('CONTRACTOR SHALL VERIFY');
  });

  it('refuses a password-protected PDF with scripts, and a broken one with script markers', async () => {
    const encrypted = await inspectUploadedFile('locked.pdf', await pdfWithActiveContent({ encryptMarker: true }));
    expect(encrypted.ok).toBe(false);
    expect(encrypted.scanStatus).toBe('quarantined');
    expect(encrypted.code).toBe('pdf_encrypted_active_content');

    const broken = await inspectUploadedFile('broken.pdf', Buffer.from('%PDF-1.7\n1 0 obj << /JS (app.alert(1)) >> endobj'));
    expect(broken.ok).toBe(false);
    expect(broken.scanStatus).toBe('quarantined');
    expect(['pdf_clean_failed', 'pdf_unreadable_active_content']).toContain(broken.code);
  });
});

describe('AutoCAD DXF drawings', () => {
  it('reads format, units, layers, title block, notes, Arabic labels and dimensions', () => {
    const read = readDxf(fs.readFileSync(FIXTURE_DXF));
    expect(read.summary).toMatchObject({ format: 'dxf', version: 'AutoCAD 2018', units: 'millimetres', attributes: 3, truncated: false });
    expect(read.summary.layers).toBeGreaterThanOrEqual(4);
    const all = read.pages.map((p) => p.text).join('\n');
    expect(all).toContain('DWG_NO: BF-TEST-ARC-0001');
    expect(all).toContain('TITLE: WAREHOUSE GROUND FLOOR PLAN');
    expect(all).toContain('A-ANNO-NOTE');
    expect(all).toContain('1. THE CONTRACTOR SHALL VERIFY ALL DIMENSIONS ON SITE.');
    expect(all).toContain('2. FIRE RATED DOORS SHALL BE 1/2 HOUR MINIMUM.');
    expect(all).toContain('⌀150 PVC DRAIN');
    expect(all).toContain('90° BEND');
    expect(all).toContain('مستودع رقم ٣');
    expect(all).toContain('6000');
    expect(all).toContain('2500 CLEAR');
    // Formatting codes never reach the text.
    expect(all).not.toMatch(/\\[fPS]/);
  });

  it('decodes pre-2007 drawings saved in the Arabic Windows code page', () => {
    const head = Buffer.from(
      '  0\nSECTION\n  2\nHEADER\n  9\n$ACADVER\n  1\nAC1015\n  9\n$DWGCODEPAGE\n  3\nANSI_1256\n  0\nENDSEC\n  0\nSECTION\n  2\nENTITIES\n  0\nTEXT\n  8\nNOTES\n  1\n',
      'latin1'
    );
    const arabic = Buffer.from([227, 211, 202, 230, 207, 218, 32, 51]); // "مستودع 3" in Windows-1256
    const tail = Buffer.from('\n  0\nENDSEC\n  0\nEOF\n', 'latin1');
    const read = readDxf(Buffer.concat([head, arabic, tail]));
    expect(read.summary.version).toBe('AutoCAD 2000');
    expect(read.pages.map((p) => p.text).join('\n')).toContain('مستودع 3');
  });

  it('strips MTEXT formatting', () => {
    expect(cleanMText('{\\fArial|b1;TITLE}\\PLINE \\S3/4; IN\\~X')).toBe('TITLE\nLINE 3/4 IN X');
    expect(cleanMText('\\U+0645\\U+0628\\U+0646\\U+0649')).toBe('مبنى');
  });

  it('checks DXF uploads and refuses binary or fake ones with a reason code', async () => {
    const ok = await inspectUploadedFile('plan.dxf', fs.readFileSync(FIXTURE_DXF));
    expect(ok).toMatchObject({ ok: true, extension: '.dxf', scanStatus: 'clean' });

    const binary = await inspectUploadedFile('plan.dxf', Buffer.from('AutoCAD Binary DXF\r\n\u001a\u0000\u0000\u0001', 'latin1'));
    expect(binary).toMatchObject({ ok: false, code: 'dxf_binary' });

    const fake = await inspectUploadedFile('plan.dxf', Buffer.from('hello, not a drawing'));
    expect(fake).toMatchObject({ ok: false, code: 'dxf_invalid' });
  });
});

describe('AutoCAD DWG drawings', () => {
  it('recognises DWG files and reads them through the converter', async () => {
    const dwg = Buffer.concat([Buffer.from('AC1032', 'latin1'), Buffer.alloc(64)]);
    expect(await inspectUploadedFile('site.dwg', dwg)).toMatchObject({ ok: true, extension: '.dwg' });
    expect(await inspectUploadedFile('site.dwg', Buffer.from('%PDF-1.7 renamed'))).toMatchObject({ ok: false, code: 'dwg_invalid' });

    const parsed = await parseDocumentBuffer('.dwg', dwg, undefined, { dwgConverter: async () => fs.readFileSync(FIXTURE_DXF) });
    expect(parsed.cad?.format).toBe('dwg');
    expect(parsed.pages.map((p) => p.text).join('\n')).toContain('WAREHOUSE GROUND FLOOR PLAN');
  });
});

/** Stands in for the dwg-converter container: answers each DWG dropped in the spool folder. */
function fakeConverter(spool: string, answer: 'dxf' | 'err'): () => void {
  fs.mkdirSync(path.join(spool, 'out'), { recursive: true });
  fs.writeFileSync(path.join(spool, 'heartbeat'), '');
  const timer = setInterval(() => {
    fs.writeFileSync(path.join(spool, 'heartbeat'), '');
    const inDir = path.join(spool, 'in');
    if (!fs.existsSync(inDir)) return;
    for (const name of fs.readdirSync(inDir).filter((n) => n.endsWith('.dwg'))) {
      const id = name.slice(0, -4);
      fs.rmSync(path.join(inDir, name));
      if (answer === 'dxf') fs.copyFileSync(FIXTURE_DXF, path.join(spool, 'out', `${id}.dxf`));
      else fs.writeFileSync(path.join(spool, 'out', `${id}.err`), '');
    }
  }, 50);
  return () => clearInterval(timer);
}

describe('DWG through the isolated converter (spool)', () => {
  let spool: string;
  const dwg = Buffer.concat([Buffer.from('AC1032', 'latin1'), Buffer.alloc(64)]);
  beforeEach(() => {
    spool = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-dwg-spool-'));
    process.env.DWG_READER = 'spool';
    process.env.DWG_SPOOL_DIR = spool;
  });
  afterEach(() => {
    delete process.env.DWG_READER;
    delete process.env.DWG_SPOOL_DIR;
    delete process.env.DWG_SPOOL_TIMEOUT_MS;
    fs.rmSync(spool, { recursive: true, force: true });
  });

  it('is available only while the converter keeps its heartbeat fresh', async () => {
    expect(await dwgReaderAvailable()).toBe(false);
    fs.writeFileSync(path.join(spool, 'heartbeat'), '');
    expect(await dwgReaderAvailable()).toBe(true);
    const old = new Date(Date.now() - 120_000);
    fs.utimesSync(path.join(spool, 'heartbeat'), old, old);
    expect(await dwgReaderAvailable()).toBe(false);
  });

  it('hands the drawing to the converter, reads the DXF back and leaves nothing behind', async () => {
    const stop = fakeConverter(spool, 'dxf');
    try {
      const parsed = await parseDocumentBuffer('.dwg', dwg);
      expect(parsed.cad?.format).toBe('dwg');
      expect(parsed.pages.map((p) => p.text).join('\n')).toContain('BF-TEST-ARC-0001');
    } finally {
      stop();
    }
    expect(fs.readdirSync(path.join(spool, 'in'))).toEqual([]);
    expect(fs.readdirSync(path.join(spool, 'out'))).toEqual([]);
  });

  it('reports a drawing the converter could not read, and gives up after the time limit', async () => {
    const stop = fakeConverter(spool, 'err');
    try {
      await expect(parseDocumentBuffer('.dwg', dwg)).rejects.toThrow(/could not be converted/);
      await expect(parseDocumentBuffer('.dwg', dwg)).rejects.toBeInstanceOf(DwgConversionError);
    } finally {
      stop();
    }
    process.env.DWG_SPOOL_TIMEOUT_MS = '500';
    fs.writeFileSync(path.join(spool, 'heartbeat'), '');
    await expect(parseDocumentBuffer('.dwg', dwg)).rejects.toThrow(/took too long/);
    expect(fs.readdirSync(path.join(spool, 'in'))).toEqual([]);
  });
});

describe('WebP plans and screenshots', () => {
  it('reads the size of lossless, lossy and extended WebP images', () => {
    const samples = [
      'UklGRh4AAABXRUJQVlA4TBEAAAAvJAAFAAfQ//73v/+BiOh/AAA=',
      'UklGRjQAAABXRUJQVlA4ICgAAADwAgCdASolABUAPm02l0ikIyIhJWgAgA2JaQAAKUNt8AD++yGAAAAA',
      'UklGRkIAAABXRUJQVlA4WAoAAAAIAAAAJAAAFAAAVlA4TBEAAAAvJAAFAAfQ//73v/+BiOh/AABFWElGCgAAAElJKgAIAAAAAAA=',
    ];
    for (const b64 of samples) {
      expect(readImageInfo(Buffer.from(b64, 'base64'))).toEqual({ format: 'webp', width: 37, height: 21 });
    }
  });
});

describe('upload route for drawings', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
    delete process.env.DWG_READER;
    resetDwgConverterCache();
  });
  afterEach(async () => {
    resetDwgConverterCache();
    await ctx.cleanup();
  });

  async function upload(name: string, bytes: Buffer) {
    const fd = new FormData();
    fd.append('file', new File([new Uint8Array(bytes)], name));
    return uploadFile(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/files',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        formData: fd,
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
  }

  it('stores only the cleaned copy of a PDF with scripts, notes what was removed, and reads it', async () => {
    const res = await upload('ARC-PLAN.pdf', await pdfWithActiveContent());
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.sanitized.removed).toContain('javascript');
    expect(JSON.parse(data.file.scan_note).removed).toContain('launch');

    const row = await ctx.db.queryOne<{ storage_key: string }>(`SELECT storage_key FROM source_files WHERE id = ?`, [data.file.id]);
    const stored = fs.readFileSync(path.join(getConfig().storageRoot, row!.storage_key));
    expect(stored.toString('latin1')).not.toContain('app.alert');
    expect((await sanitizePdf(stored)).status).toBe('clean');

    const processed = await processFile(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/bid_demo_riyadh_01/files/${data.file.id}/process`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01', fileId: data.file.id }) }
    );
    expect(processed.status).toBe(200);

    const audit = await ctx.db.queryOne<{ metadata_json: string }>(
      `SELECT metadata_json FROM audit_events WHERE event_type = 'file.uploaded' AND resource_id = ?`,
      [data.file.id]
    );
    expect(audit?.metadata_json).toContain('removedActiveContent');
  });

  it('reads a DXF upload into pages and a drawing summary', async () => {
    const res = await upload('WAREHOUSE.dxf', fs.readFileSync(FIXTURE_DXF));
    expect(res.status).toBe(201);
    const { file } = await res.json();
    const processed = await processFile(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/bid_demo_riyadh_01/files/${file.id}/process`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01', fileId: file.id }) }
    );
    expect(processed.status).toBe(200);
    const out = await processed.json();
    expect(out.cad).toMatchObject({ format: 'dxf', attributes: 3 });
    expect(out.pages).toBeGreaterThanOrEqual(2);
  });

  it('accepts and reads a DWG when the isolated converter is running', async () => {
    const spool = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-dwg-route-'));
    process.env.DWG_READER = 'spool';
    process.env.DWG_SPOOL_DIR = spool;
    const stop = fakeConverter(spool, 'dxf');
    try {
      fs.writeFileSync(path.join(spool, 'heartbeat'), '');
      const res = await upload('SITE MASTER PLAN.dwg', Buffer.concat([Buffer.from('AC1032', 'latin1'), Buffer.alloc(64)]));
      expect(res.status).toBe(201);
      const { file } = await res.json();
      const processed = await processFile(
        buildAuthedRequest({
          url: `http://localhost:3000/api/bids/bid_demo_riyadh_01/files/${file.id}/process`,
          userId: 'usr_owner_a',
          tenantId: 'ten_demo_riyadh',
        }),
        { params: Promise.resolve({ id: 'bid_demo_riyadh_01', fileId: file.id }) }
      );
      expect(processed.status).toBe(200);
      expect((await processed.json()).cad).toMatchObject({ format: 'dwg' });
    } finally {
      stop();
      delete process.env.DWG_READER;
      delete process.env.DWG_SPOOL_DIR;
      fs.rmSync(spool, { recursive: true, force: true });
    }
  });

  it('refuses a DWG with a clear reason when the server has no DWG reader', async () => {
    const res = await upload('SITE MASTER PLAN.dwg', Buffer.concat([Buffer.from('AC1032', 'latin1'), Buffer.alloc(64)]));
    expect(res.status).toBe(415);
    expect((await res.json()).code).toBe('dwg_reader_unavailable');
  });
});

describe('messages for drawings in Arabic', () => {
  it('uses Arabic plural forms in the drawing summary', () => {
    const ar = makeTr('ar');
    const key =
      'Drawing read: {0, plural, one {# layer} other {# layers}}, {1, plural, one {# text label} other {# text labels}} and {2, plural, one {# dimension} other {# dimensions}}.';
    expect(ar(key, 2, 1, 11)).toBe('قُرئ الرسم: طبقتان، ونص واحد، و١١ بُعداً.');
    expect(makeTr('en')(key, 1, 3, 0)).toBe('Drawing read: 1 layer, 3 text labels and 0 dimensions.');
  });
});
