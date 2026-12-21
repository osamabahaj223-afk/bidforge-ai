import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import { extractBoqItemsFromBidSources } from '@/lib/boq-parser';
import { DICTIONARY } from '@/lib/i18n/dictionary';
import { parseDocumentBuffer } from '@/server/services/parser';
import { generateBoqWorkbookBuffer } from '@/server/services/exporter-xlsx';
import { computeBoqItemTotals } from '@/server/services/boq';

describe('Phase 1: Structural Document Intelligence, Normalized BOQ, XLSX Export & i18n', () => {
  it('extracts structured tables and headings from DOCX without flattening', async () => {
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      `<w:document><w:body>
        <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Scope of Supply</w:t></w:r></w:p>
        <w:tbl>
          <w:tr>
            <w:tc><w:p><w:r><w:t>Item</w:t></w:r></w:p></w:tc>
            <w:tc><w:p><w:r><w:t>Description</w:t></w:r></w:p></w:tc>
            <w:tc><w:p><w:r><w:t>Unit</w:t></w:r></w:p></w:tc>
            <w:tc><w:p><w:r><w:t>Qty</w:t></w:r></w:p></w:tc>
          </w:tr>
          <w:tr>
            <w:tc><w:p><w:r><w:t>1.1</w:t></w:r></w:p></w:tc>
            <w:tc><w:p><w:r><w:t>Core Switch Installation</w:t></w:r></w:p></w:tc>
            <w:tc><w:p><w:r><w:t>unit</w:t></w:r></w:p></w:tc>
            <w:tc><w:p><w:r><w:t>4</w:t></w:r></w:p></w:tc>
          </w:tr>
        </w:tbl>
      </w:body></w:document>`
    );
    const buf = await zip.generateAsync({ type: 'nodebuffer' });
    const res = await parseDocumentBuffer('.docx', buf);

    expect(res.tables).toHaveLength(1);
    expect(res.tables?.[0]?.headers).toEqual(['Item', 'Description', 'Unit', 'Qty']);
    expect(res.tables?.[0]?.rows[0]).toEqual(['1.1', 'Core Switch Installation', 'unit', '4']);
    expect(res.pages[0]?.text).toContain('# Scope of Supply');
  });

  it('extracts XLSX cell coordinates, formulas, and merges cleanly', async () => {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('BOQ');
    sheet.addRow(['Item', 'Description', 'Unit', 'Qty', 'Rate', 'Total']);
    sheet.addRow(['A-01', 'Fiber Cabling', 'm', 100, 25, { formula: 'D2*E2', result: 2500 }]);
    sheet.mergeCells('A3:B3');
    const buf = Buffer.from(await wb.xlsx.writeBuffer());

    const res = await parseDocumentBuffer('.xlsx', buf);
    expect(res.sheets).toHaveLength(1);
    expect(res.sheets?.[0]?.merges).toContain('A3:B3');
    const totalCell = res.sheets?.[0]?.rows[1]?.cells.find((c) => c.address === 'F2');
    expect(totalCell?.formula).toBe('D2*E2');
    expect(totalCell?.text).toBe('2500');
  });

  it('unpacks supported files from ZIP tender packages and skips unsupported entries', async () => {
    const zip = new JSZip();
    zip.file('tender/boq.txt', 'Item | Description | Unit | Qty\n1 | Firewall | unit | 2');
    zip.file('tender/script.exe', 'malicious');
    const raw = await zip.generateAsync({ type: 'nodebuffer' });

    const res = await parseDocumentBuffer('.zip', raw);
    expect(res.archiveEntries).toHaveLength(1);
    expect(res.archiveEntries?.[0]?.name).toBe('tender/boq.txt');
  });

  it('flags image/scanned content for manual review when no OCR endpoint is configured', async () => {
    const res = await parseDocumentBuffer('.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    expect(res.ocrUsed).toBe(true);
    expect(res.requiresManualReview).toBe(true);
    expect(res.pages[0]?.text).toContain('MANUAL_REVIEW_REQUIRED');
  });

  it('separates BOQ items from contractual obligations instead of converting requirements into priced lines', () => {
    const result = extractBoqItemsFromBidSources(
      [
        {
          id: 'sf_1',
          original_name: 'BOQ.xlsx',
          extracted_pages_json: JSON.stringify([
            {
              page: 1,
              text: 'Sheet: BOQ\nRow 1: Item # | Description | Unit | Qty | Unit Rate\nRow 2: 1.1 | Redundant Core Router | unit | 2 | 15000',
            },
          ]),
        },
      ],
      [
        {
          id: 'req_1',
          stable_code: 'REQ-001',
          text: 'Contractor shall provide 5% performance bond within 10 days.',
          category: 'Commercial',
          mandatory: true,
          source_file_id: 'sf_2',
          location_page: 4,
          location_section: '4.2 Bonds',
        },
      ]
    );

    expect(result.boqItems).toHaveLength(1);
    expect(result.boqItems[0]?.itemNumber).toBe('1.1');
    expect(result.fromMandatoryReqs).toBe(0);
    expect(result.fromPackages).toBe(0);
    expect(result.obligations).toHaveLength(1);
    expect(result.obligations[0]?.obligationType).toBe('commercial_condition');
  });

  it('computes BOQ totals with Decimal.js and exports multi-sheet XLSX with live formulas', async () => {
    const totals = computeBoqItemTotals({ revisedQuantity: '3.5', unitRate: '1200.50' });
    expect(totals.totalAmount).toBe('4201.75');

    const clientOnlyBuf = await generateBoqWorkbookBuffer({
      bidTitle: 'Riyadh Fiber Expansion',
      customerName: 'Saudi Telecom Co',
      opportunityCode: 'OPP-2026-01',
      currency: 'SAR',
      vatPct: '15',
      includeInternalCosting: false,
      items: [
        {
          id: '1',
          revisionId: 'rev1',
          itemNumber: '1.1',
          section: 'Civil',
          subsection: '',
          description: 'Trenching',
          specification: '',
          unit: 'm',
          originalQuantity: '100',
          revisedQuantity: '100',
          unitRate: '50',
          totalAmount: '5000.00',
          currency: 'SAR',
          materialCost: '1000',
          labourCost: '2000',
          equipmentCost: '500',
          subcontractorCost: '0',
          logisticsCost: '0',
          overheads: '200',
          contingency: '100',
          riskAllowance: '0',
          profit: '1200',
          sellingPrice: '5000.00',
          assumptions: '',
          exclusions: '',
          sourcePage: 1,
          sourceSheet: 'BOQ',
          sourceCell: null,
          reviewStatus: 'confirmed',
          sortOrder: 1,
        },
      ],
    });

    const wb = new ExcelJS.Workbook();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await wb.xlsx.load(clientOnlyBuf as any);
    expect(wb.worksheets.map((s) => s.name)).toEqual(['Summary', 'Client Pricing BOQ']);
    const pricingSheet = wb.getWorksheet('Client Pricing BOQ')!;
    expect((pricingSheet.getCell('G2').value as { formula?: string })?.formula).toBe('E2*F2');
  });

  it('maintains identical EN and AR dictionary key structures', () => {
    expect(Object.keys(DICTIONARY.en)).toEqual(Object.keys(DICTIONARY.ar));
    expect(Object.keys(DICTIONARY.en.nav)).toEqual(Object.keys(DICTIONARY.ar.nav));
    expect(Object.keys(DICTIONARY.en.tabs)).toEqual(Object.keys(DICTIONARY.ar.tabs));
    expect(Object.keys(DICTIONARY.en.boq)).toEqual(Object.keys(DICTIONARY.ar.boq));
    expect(Object.keys(DICTIONARY.en.common)).toEqual(Object.keys(DICTIONARY.ar.common));
  });
});
