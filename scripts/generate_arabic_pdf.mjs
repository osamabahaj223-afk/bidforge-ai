import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';

const candidates = [
  '/app/assets/fonts/DejaVuSans.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  path.resolve(process.cwd(), 'assets/fonts/DejaVuSans.ttf'),
  path.resolve(process.cwd(), 'BidForge AI Investor/assets/fonts/DejaVuSans.ttf'),
];
const fontPath = candidates.find((p) => fs.existsSync(p));
if (!fontPath) {
  console.error('DejaVuSans.ttf not found in:', candidates);
  process.exit(1);
}

const outPath = process.env.ARABIC_PDF_OUT || '/tmp/arabic_smoke.pdf';

const doc = new PDFDocument({ size: 'A4', margin: 50 });
const chunks = [];
doc.on('data', (chunk) => chunks.push(chunk));
doc.on('end', () => {
  const buf = Buffer.concat(chunks);
  const header = buf.subarray(0, 5).toString('ascii');
  if (!header.startsWith('%PDF-') || buf.length < 1500) {
    console.error(`Invalid Arabic PDF output: header=${header}, bytes=${buf.length}`);
    process.exit(1);
  }
  fs.writeFileSync(outPath, buf);
  console.log(`ARABIC_PDF_OK bytes=${buf.length} path=${outPath}`);
});

doc.font(fontPath).fontSize(18).text('شركة نجد للأنظمة التقنية والاستشارات', { align: 'right' });
doc.moveDown(0.5);
doc.fontSize(13).text('العميل: أمانة منطقة الرياض — العرض الفني والمالي', { align: 'right' });
doc.moveDown(0.5);
doc.fontSize(11).text('تلتزم الشركة بتسليم المشروع وفقاً للشروط والمواصفات الفنية المعتمدة.', { align: 'right' });
doc.end();
