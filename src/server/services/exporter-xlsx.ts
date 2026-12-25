import ExcelJS from 'exceljs';
import Decimal from 'decimal.js';
import type { BoqItemRecord } from './boq';
import type { ManpowerResult } from '@/lib/commercial/manpower';
import type { PaymentScheduleResult } from '@/lib/commercial/payment-schedule';

/** Decimal string to a spreadsheet number, rounded on the decimal first so no float noise is written. */
function num(value: string | number | null | undefined, places = 4): number {
  try {
    return new Decimal(String(value ?? '0').replace(/,/g, '') || '0').toDecimalPlaces(places, Decimal.ROUND_HALF_UP).toNumber();
  } catch {
    return 0;
  }
}

/** Locks every cell so formulas and figures cannot be edited by mistake; no password, so the owner can lift it. */
async function lockSheet(sheet: ExcelJS.Worksheet): Promise<void> {
  await sheet.protect('', { selectLockedCells: true, selectUnlockedCells: true, formatColumns: true, formatRows: true });
}

export async function generateBoqWorkbookBuffer(params: {
  bidTitle: string;
  customerName: string;
  opportunityCode: string;
  currency: string;
  /** From the tax profile; null when none is set, in which case no VAT is added and the sheet says so. */
  vatPct: string | null;
  vatConfirmed?: boolean;
  items: BoqItemRecord[];
  includeInternalCosting: boolean;
  rtl?: boolean;
  manpower?: ManpowerResult | null;
  schedule?: PaymentScheduleResult | null;
}): Promise<Buffer> {
  const { bidTitle, customerName, opportunityCode, currency, items, includeInternalCosting, rtl = false } = params;
  const vatPct = params.vatPct === null ? null : num(params.vatPct, 4);
  const vatLabel = vatPct === null ? '' : `${rtl ? 'ضريبة القيمة المضافة' : 'VAT'} (${vatPct}%${params.vatConfirmed === false ? (rtl ? '، غير مؤكدة' : ', not confirmed') : ''})`;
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
    const qty = num(item.revisedQuantity || item.originalQuantity || 0);
    const rate = num(item.unitRate || 0);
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
  clientSheet.addRow(
    vatPct === null
      ? ['', '', '', '', '', rtl ? 'الضريبة غير محددة في ملف الضرائب' : 'VAT not set in the tax profile', 0]
      : ['', '', '', '', '', vatLabel, { formula: `ROUND(G${subtotalRowIdx}*${vatPct}/100,2)` }]
  );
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
    vatPct === null ? (rtl ? 'الضريبة غير محددة' : 'VAT not set') : vatLabel,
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
      const overheadRisk = num(new Decimal(item.overheads || 0).plus(item.contingency || 0).plus(item.riskAllowance || 0).toString());
      const row = costSheet.addRow([
        item.itemNumber,
        item.description,
        num(item.materialCost || 0),
        num(item.labourCost || 0),
        num(item.equipmentCost || 0),
        num(item.subcontractorCost || 0),
        num(item.logisticsCost || 0),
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

  if (params.manpower && params.manpower.lines.length > 0) {
    const sheet = workbook.addWorksheet(rtl ? 'القوى_العاملة' : 'Manpower', { views: [{ rightToLeft: rtl }] });
    sheet.columns = [
      { header: rtl ? 'الوظيفة' : 'Role', width: 34 },
      { header: rtl ? 'العدد' : 'Headcount', width: 12 },
      { header: rtl ? 'الأشهر' : 'Months', width: 10 },
      { header: rtl ? 'السعر الشهري للفرد' : `Monthly rate per person (${currency})`, width: 22 },
      { header: rtl ? 'الإجمالي' : `Total (${currency})`, width: 18 },
      ...(includeInternalCosting
        ? [
            { header: 'Monthly gross pay', width: 18 },
            { header: 'Employer costs / month', width: 20 },
            { header: 'Overhead / month', width: 16 },
            { header: 'Cost / month', width: 16 },
            { header: 'Total cost', width: 16 },
            { header: 'Margin %', width: 12 },
          ]
        : []),
    ];
    sheet.getRow(1).font = { bold: true };
    for (const l of params.manpower.lines) {
      const row = sheet.addRow([
        l.title,
        l.headcount,
        num(l.months),
        num(l.monthlySellRate, 2),
        num(l.totalSell, 2),
        ...(includeInternalCosting
          ? [num(l.monthlyGross, 2), num(l.monthlyEmployerCosts, 2), num(l.monthlyOverhead, 2), num(l.monthlyCost, 2), num(l.totalCost, 2), num(l.marginPct, 2) / 100]
          : []),
      ]);
      for (let c = 4; c <= (includeInternalCosting ? 10 : 5); c++) row.getCell(c).numFmt = '#,##0.00';
      if (includeInternalCosting) row.getCell(11).numFmt = '0.00%';
    }
    const total = sheet.addRow([rtl ? 'الإجمالي' : 'Total', '', '', '', num(params.manpower.totalSell, 2), ...(includeInternalCosting ? ['', '', '', '', num(params.manpower.totalCost, 2), num(params.manpower.marginPct, 2) / 100] : [])]);
    total.font = { bold: true };
    total.getCell(5).numFmt = '#,##0.00';
    if (includeInternalCosting) {
      total.getCell(10).numFmt = '#,##0.00';
      total.getCell(11).numFmt = '0.00%';
    }
    await lockSheet(sheet);
  }

  if (params.schedule && params.schedule.milestones.length > 0) {
    const sheet = workbook.addWorksheet(rtl ? 'جدول_الدفعات' : 'Payment Schedule', { views: [{ rightToLeft: rtl }] });
    sheet.columns = [
      { header: rtl ? 'الدفعة' : 'Milestone', width: 34 },
      { header: rtl ? 'موعد الاستحقاق' : 'When', width: 28 },
      { header: '%', width: 8 },
      { header: rtl ? 'المبلغ' : `Amount (${currency})`, width: 18 },
      { header: rtl ? 'المحتجز' : 'Retention', width: 14 },
      { header: rtl ? 'استرداد الدفعة المقدمة' : 'Advance recovery', width: 18 },
      { header: rtl ? 'الصافي' : 'Net', width: 16 },
      { header: rtl ? 'المصدر' : 'Source', width: 24 },
    ];
    sheet.getRow(1).font = { bold: true };
    for (const m of params.schedule.milestones) {
      const row = sheet.addRow([m.label, m.trigger, num(m.pct) / 100, num(m.gross, 2), num(m.retention, 2), num(m.advanceRecovery, 2), num(m.net, 2), m.sourceRef]);
      row.getCell(3).numFmt = '0.00%';
      for (let c = 4; c <= 7; c++) row.getCell(c).numFmt = '#,##0.00';
    }
    await lockSheet(sheet);
  }

  await lockSheet(clientSheet);
  const out = await workbook.xlsx.writeBuffer();
  return Buffer.from(out);
}
