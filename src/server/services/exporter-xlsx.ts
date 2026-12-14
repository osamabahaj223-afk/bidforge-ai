import ExcelJS from 'exceljs';
import type { BoqItemRecord } from './boq';

export async function generateBoqWorkbookBuffer(params: {
  bidTitle: string;
  customerName: string;
  opportunityCode: string;
  currency: string;
  vatPct: number;
  items: BoqItemRecord[];
  includeInternalCosting: boolean;
  rtl?: boolean;
}): Promise<Buffer> {
  const { bidTitle, customerName, opportunityCode, currency, vatPct, items, includeInternalCosting, rtl = false } = params;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'AI BidForge';
  workbook.created = new Date();

  const summarySheet = workbook.addWorksheet(rtl ? 'الملخص' : 'Summary', {
    views: [{ rightToLeft: rtl }],
  });
  summarySheet.columns = [
    { width: 32 },
    { width: 42 },
  ];
  summarySheet.addRow([rtl ? 'المناقصة' : 'Tender', bidTitle]);
  summarySheet.addRow([rtl ? 'العميل' : 'Customer', customerName]);
  summarySheet.addRow([rtl ? 'المرجع' : 'Opportunity Code', opportunityCode]);
  summarySheet.addRow([rtl ? 'العملة' : 'Currency', currency]);
  summarySheet.addRow([rtl ? 'عدد البنود' : 'BOQ Line Count', items.length]);

  const clientSheetName = rtl ? 'تسعير_العميل' : 'Client Pricing BOQ';
  const clientSheet = workbook.addWorksheet(clientSheetName, {
    views: [{ rightToLeft: rtl }],
  });

  clientSheet.columns = [
    { header: rtl ? 'رقم البند' : 'Item #', key: 'itemNumber', width: 14 },
    { header: rtl ? 'القسم' : 'Section', key: 'section', width: 22 },
    { header: rtl ? 'الوصف' : 'Description', key: 'description', width: 44 },
    { header: rtl ? 'الوحدة' : 'Unit', key: 'unit', width: 12 },
    { header: rtl ? 'الكمية' : 'Quantity', key: 'qty', width: 14 },
    { header: rtl ? 'سعر الوحدة' : `Unit Rate (${currency})`, key: 'rate', width: 16 },
    { header: rtl ? 'الإجمالي' : `Line Total (${currency})`, key: 'total', width: 18 },
  ];

  clientSheet.getRow(1).font = { bold: true };

  const startRow = 2;
  items.forEach((item, idx) => {
    const rowNum = startRow + idx;
    const qty = Number(item.revisedQuantity || item.originalQuantity || 0);
    const rate = Number(item.unitRate || 0);
    const row = clientSheet.addRow([
      item.itemNumber,
      item.section,
      item.description,
      item.unit,
      qty,
      rate,
      { formula: `E${rowNum}*F${rowNum}` },
    ]);
    row.getCell(5).numFmt = '#,##0.00';
    row.getCell(6).numFmt = '#,##0.00';
    row.getCell(7).numFmt = '#,##0.00';
  });

  const lastDataRow = Math.max(startRow, startRow + items.length - 1);
  const subtotalRowIdx = lastDataRow + 1;
  const vatRowIdx = subtotalRowIdx + 1;
  const grandTotalRowIdx = vatRowIdx + 1;

  clientSheet.addRow(['', '', '', '', '', rtl ? 'المجموع الفرعي' : 'Subtotal', items.length > 0 ? { formula: `SUM(G${startRow}:G${lastDataRow})` } : 0]);
  clientSheet.addRow(['', '', '', '', '', `${rtl ? 'ضريبة القيمة المضافة' : 'VAT'} (${vatPct}%)`, { formula: `G${subtotalRowIdx}*${vatPct / 100}` }]);
  clientSheet.addRow(['', '', '', '', '', rtl ? 'الإجمالي النهائي' : 'Grand Total', { formula: `G${subtotalRowIdx}+G${vatRowIdx}` }]);

  [subtotalRowIdx, vatRowIdx, grandTotalRowIdx].forEach((r) => {
    clientSheet.getRow(r).font = { bold: true };
    clientSheet.getCell(`G${r}`).numFmt = '#,##0.00';
  });

  // Link Summary sheet totals to Client Pricing BOQ sheet using live formulas
  summarySheet.addRow([
    rtl ? 'المجموع الفرعي' : 'Subtotal',
    { formula: `'${clientSheetName}'!G${subtotalRowIdx}` },
  ]);
  summarySheet.addRow([
    `${rtl ? 'ضريبة القيمة المضافة' : 'VAT'} (${vatPct}%)`,
    { formula: `'${clientSheetName}'!G${vatRowIdx}` },
  ]);
  summarySheet.addRow([
    rtl ? 'الإجمالي شامل الضريبة' : 'Grand Total (incl. VAT)',
    { formula: `'${clientSheetName}'!G${grandTotalRowIdx}` },
  ]);

  // Internal Costing sheet is strictly excluded unless authorized internal caller requests it
  if (includeInternalCosting) {
    const costSheet = workbook.addWorksheet(rtl ? 'التكلفة_الداخلية' : 'Internal Costing', {
      views: [{ rightToLeft: rtl }],
    });
    costSheet.columns = [
      { header: 'Item #', width: 14 },
      { header: 'Description', width: 38 },
      { header: 'Materials', width: 14 },
      { header: 'Labour', width: 14 },
      { header: 'Equipment', width: 14 },
      { header: 'Subcontractors', width: 15 },
      { header: 'Logistics', width: 14 },
      { header: 'Direct Cost', width: 16 },
      { header: 'Overheads + Risk', width: 16 },
      { header: 'Total Cost', width: 16 },
      { header: 'Client Total', width: 16 },
      { header: 'Gross Margin %', width: 16 },
    ];
    costSheet.getRow(1).font = { bold: true };

    items.forEach((item, idx) => {
      const r = idx + 2;
      const overheadRisk = Number(item.overheads || 0) + Number(item.contingency || 0) + Number(item.riskAllowance || 0);
      const row = costSheet.addRow([
        item.itemNumber,
        item.description,
        Number(item.materialCost || 0),
        Number(item.labourCost || 0),
        Number(item.equipmentCost || 0),
        Number(item.subcontractorCost || 0),
        Number(item.logisticsCost || 0),
        { formula: `SUM(C${r}:G${r})` },
        overheadRisk,
        { formula: `H${r}+I${r}` },
        { formula: `'${clientSheetName}'!G${r}` },
        { formula: `IF(K${r}>0,(K${r}-J${r})/K${r},0)` },
      ]);
      for (let c = 3; c <= 11; c++) row.getCell(c).numFmt = '#,##0.00';
      row.getCell(12).numFmt = '0.00%';
    });
  }

  const out = await workbook.xlsx.writeBuffer();
  return Buffer.from(out);
}
