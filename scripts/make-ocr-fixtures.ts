/**
 * Makes the self-made "scanned" tender samples used by the OCR tests (no real tender content).
 *
 *   npx tsx scripts/make-ocr-fixtures.ts
 *
 * Needs pdftoppm (Poppler) and sharp (installed with Next.js). Writes tests/fixtures/ocr/:
 *   scanned-arabic-page.png   one page of Arabic and English tender wording, as a picture
 *   scanned-tender.pdf        page 1 has a normal text layer, page 2 is the picture only (a scan),
 *                             page 3 is a blank scan with no text at all
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';

const OUT = path.resolve(__dirname, '../tests/fixtures/ocr');
const FONT = path.resolve(__dirname, '../assets/fonts/DejaVuSans.ttf');

export const ARABIC_LINES = [
  'كراسة الشروط والمواصفات',
  'منافسة رقم 2026-14',
  'يجب على المتنافس تقديم الضمان الابتدائي',
  'يلتزم المورد بتسليم الأجهزة خلال 30 يوما',
];
export const ENGLISH_LINES = ['Supply of network equipment', 'The supplier shall provide on-site training.'];

function pdfToBuffer(build: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'A4', margin: 60, autoFirstPage: false });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    build(doc);
    doc.end();
  });
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-fixture-'));

  // 1. Lay the wording out as a normal PDF, then render it to a picture, as a scanner would.
  const textPdf = await pdfToBuffer((doc) => {
    doc.addPage();
    doc.registerFont('ar', FONT);
    doc.font('ar').fontSize(22);
    let y = 90;
    for (const line of ARABIC_LINES) {
      // pdfkit joins the Arabic letters but lays words out left to right, so give it the words
      // in visual order.
      doc.text(line.split(' ').reverse().join('  '), 60, y, { width: 475, align: 'right' });
      y += 48;
    }
    doc.fontSize(18);
    for (const line of ENGLISH_LINES) {
      doc.text(line, 60, y, { width: 475, align: 'left' });
      y += 40;
    }
  });
  fs.writeFileSync(path.join(tmp, 'layout.pdf'), textPdf);
  execFileSync('pdftoppm', ['-r', '200', '-gray', '-png', '-singlefile', path.join(tmp, 'layout.pdf'), path.join(tmp, 'scan')]);
  // A little blur, like a real office scanner.
  const png = await sharp(path.join(tmp, 'scan.png')).blur(0.6).png({ compressionLevel: 9 }).toBuffer();
  fs.writeFileSync(path.join(OUT, 'scanned-arabic-page.png'), png);

  const blank = await sharp({ create: { width: 1654, height: 2339, channels: 3, background: '#ffffff' } }).grayscale().png().toBuffer();

  // 2. A three-page tender: text page, scanned page, blank scanned page.
  const tender = await pdfToBuffer((doc) => {
    doc.addPage();
    doc.font('Helvetica').fontSize(14);
    doc.text('Request for Proposal: Supply of network equipment (sample)', 60, 80);
    doc.moveDown();
    doc.text('The supplier shall deliver all equipment within 8 weeks of the purchase order.');
    doc.text('The supplier must provide a 24 month warranty for every device.');
    for (const img of [png, blank]) {
      doc.addPage();
      doc.image(img, 0, 0, { width: doc.page.width, height: doc.page.height });
    }
  });
  fs.writeFileSync(path.join(OUT, 'scanned-tender.pdf'), tender);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('Wrote', fs.readdirSync(OUT).join(', '));
}

void main();
