import type { EstimateLine } from '@/components/bid/types';
import { normalizeSectionTitle } from '@/lib/commercial/boq-sections';

export interface BoqSourceFileInput {
  id: string;
  original_name: string;
  superseded_by?: string | null;
  parse_status?: string;
  extracted_pages_json?: string | null;
}

export interface BoqRequirementInput {
  id: string;
  stable_code: string;
  text: string;
  category: string;
  mandatory: number | boolean;
  source_file_id: string;
  location_page: number;
  location_section: string;
}

export interface NormalizedBoqDraftItem {
  itemNumber: string;
  section: string;
  description: string;
  specification: string;
  unit: string;
  originalQuantity: string;
  unitRate: string;
  totalAmount: string;
  sourcePage: number;
  sourceSheet: string | null;
  sourceFileId: string;
}

export interface ExtractedObligationItem {
  obligationType:
    | 'contractual_obligation'
    | 'technical_requirement'
    | 'deliverable'
    | 'manpower_requirement'
    | 'equipment_requirement'
    | 'commercial_condition'
    | 'risk_allowance';
  title: string;
  description: string;
  sourceFileId: string;
  sourceLocation: string;
  citationQuote: string;
  mandatory: boolean;
}

export interface BoqExtractionResult {
  lineItems: EstimateLine[];
  boqItems: NormalizedBoqDraftItem[];
  obligations: ExtractedObligationItem[];
  totalExtracted: number;
  fromTables: number;
  fromPackages: number;
  fromMandatoryReqs: number;
}

function normalizeUnit(raw: string | undefined): EstimateLine['unit'] {
  const u = (raw ?? '').trim().toLowerCase();
  if (/^(day|days|man-?day|manday|يوم|أيام)$/.test(u)) return 'day';
  if (/^(hour|hours|hr|hrs|man-?hour|ساعة|ساعات)$/.test(u)) return 'hour';
  if (/^(milestone|milestones|lump\s*sum|ls|package|pkg|phase|دفعة|مرحلة|حزمة)$/.test(u)) return 'milestone';
  return 'unit';
}

/**
 * Reads a quantity or price cell. Arabic-Indic digits and thousands separators are accepted.
 * A negative value (a minus sign or accounting brackets) is left blank instead of being read as
 * positive, so the line shows as unpriced for a person to check; it used to lose its sign.
 * Up to 4 decimals are kept as written (the estimate's limit); a value with more is left blank to
 * check rather than rounded, so a client's rate is never changed here.
 */
export function parseNumericInput(raw: string | undefined): string {
  if (!raw) return '';
  const western = raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/٫/g, '.')
    .replace(/[,٬\s]/g, '');
  if (/^-|^\(.*\)$|^[^\d]*-\s*\d/.test(western)) return '';
  const cleaned = western.replace(/[^\d.]/g, '');
  return /^\d+(\.\d{1,4})?$/.test(cleaned) ? cleaned : '';
}

function isSummaryOrNoiseRow(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t || t.length < 3) return true;
  return /^(total|sub-?total|grand\s*total|vat|tax|discount|net\s*total|summary|notes?|إجمالي|المجموع|ضريبة)/i.test(t);
}

function parseTableBoqRows(
  fileId: string,
  pages: Array<{ page: number; text: string }>
): { estimateLines: EstimateLine[]; normalizedItems: NormalizedBoqDraftItem[] } {
  const estimateLines: EstimateLine[] = [];
  const normalizedItems: NormalizedBoqDraftItem[] = [];

  for (const p of pages) {
    const lines = (p.text || '').split('\n').map((l) => l.trim()).filter(Boolean);
    let currentSheet = '';
    let currentSection = '';
    let colMap: {
      codeIdx: number;
      descIdx: number;
      specIdx: number;
      unitIdx: number;
      qtyIdx: number;
      sellIdx: number;
      costIdx: number;
      totalIdx: number;
    } | null = null;

    for (const line of lines) {
      if (/^Sheet:\s*/i.test(line)) {
        currentSheet = line.replace(/^Sheet:\s*/i, '').trim();
        currentSection = '';
        colMap = null;
        continue;
      }
      if (/^#{1,4}\s+/.test(line)) {
        currentSection = normalizeSectionTitle(line.replace(/^#{1,4}\s+/, ''));
        continue;
      }

      const rowMatch = line.match(/^Row\s+\d+:\s*(.+)$/i);
      const rawContent = rowMatch ? rowMatch[1]! : line;
      if (!rawContent.includes('|')) continue;

      const cells = rawContent.split('|').map((c) => c.trim());
      if (cells.length < 2) continue;
      if (cells.every((c) => /^[-:]+$/.test(c) || c === '')) continue;

      const joinedLower = cells.join(' ').toLowerCase();
      const looksLikeHeader =
        /(description|item|deliverable|service|scope|role|boq|بند|وصف|بيان)/i.test(joinedLower) &&
        /(qty|quantity|unit|uom|rate|price|total|amount|الكمية|الوحدة|سعر|الإجمالي)/i.test(joinedLower);

      if (looksLikeHeader) {
        const findCol = (re: RegExp) => cells.findIndex((c) => re.test(c.toLowerCase()));
        colMap = {
          codeIdx: findCol(/^(#|no\.?|code|item\s*(no|#|id)?|ref|رقم|البند)$/),
          descIdx: findCol(/(description|deliverable|service|scope|item\s*name|role|البيان|الوصف|اسم البند)/),
          specIdx: findCol(/(spec|specification|technical|المواصفات)/),
          unitIdx: findCol(/(unit|uom|الوحدة)/),
          qtyIdx: findCol(/(qty|quantity|hours|days|الكمية|العدد)/),
          sellIdx: findCol(/(sell|unit\s*rate|unit\s*price|price|rate|سعر الوحدة|السعر)/),
          costIdx: findCol(/(cost|internal\s*cost|التكلفة)/),
          totalIdx: findCol(/(total|amount|ext|الإجمالي|المبلغ)/),
        };
        if (colMap.descIdx === -1) {
          colMap.descIdx = colMap.codeIdx === 0 ? 1 : 0;
        }
        continue;
      }

      if (!colMap) continue;
      const rawDesc = (cells[colMap.descIdx] ?? '').trim();
      if (isSummaryOrNoiseRow(rawDesc)) continue;

      const rawCode = colMap.codeIdx >= 0 ? (cells[colMap.codeIdx] ?? '').trim() : '';
      const rawSpec = colMap.specIdx >= 0 ? (cells[colMap.specIdx] ?? '').trim() : '';
      const rawUnit = colMap.unitIdx >= 0 ? (cells[colMap.unitIdx] ?? '').trim() : '';
      const rawQty = colMap.qtyIdx >= 0 ? parseNumericInput(cells[colMap.qtyIdx]) : '';
      const rawSell = colMap.sellIdx >= 0 ? parseNumericInput(cells[colMap.sellIdx]) : '';
      const rawCost = colMap.costIdx >= 0 ? parseNumericInput(cells[colMap.costIdx]) : '';
      const rawTotal = colMap.totalIdx >= 0 ? parseNumericInput(cells[colMap.totalIdx]) : '';

      // A row with a name and no unit, quantity or price is a section heading ("A | FIREWALLS | | |"),
      // not an item: the lines under it are grouped under that heading (D-047).
      if (!rawUnit && !rawQty && !rawSell && !rawCost && !rawTotal && /[\p{L}]/u.test(rawDesc)) {
        currentSection = normalizeSectionTitle(rawDesc);
        continue;
      }

      const idx = estimateLines.length + 1;
      const itemCode = rawCode || `BOQ-${String(idx).padStart(3, '0')}`;

      estimateLines.push({
        id: `boq_${idx}_${fileId.slice(-6)}`,
        roleCode: itemCode,
        roleName: rawDesc.slice(0, 180),
        quantity: rawQty,
        unit: normalizeUnit(rawUnit),
        unitSellRate: rawSell,
        unitCostRate: rawCost,
        discountPct: '0',
        sourceRef: `[Source: ${fileId}${currentSheet ? `, Sheet: ${currentSheet}` : `, p.${p.page}`}]`,
        ...(currentSection ? { section: currentSection } : {}),
      });

      normalizedItems.push({
        itemNumber: itemCode,
        section: currentSection || currentSheet || 'General',
        description: rawDesc.slice(0, 500),
        specification: rawSpec.slice(0, 1000),
        unit: rawUnit || 'unit',
        originalQuantity: rawQty || '0',
        unitRate: rawSell || '0',
        totalAmount: rawTotal || '0',
        sourcePage: p.page,
        sourceSheet: currentSheet || null,
        sourceFileId: fileId,
      });
    }
  }

  return { estimateLines, normalizedItems };
}

function classifyObligationType(category: string, text: string): ExtractedObligationItem['obligationType'] {
  const lower = `${category} ${text}`.toLowerCase();
  if (/manpower|staff|engineer|architect|personnel|cv|كادر|مهندس/.test(lower)) return 'manpower_requirement';
  if (/equipment|machinery|hardware|server|device|معدات|أجهزة/.test(lower)) return 'equipment_requirement';
  if (/deliverable|handover|report|submission|مخرجات|تسليم/.test(lower)) return 'deliverable';
  if (/penalty|liquidated|bond|warranty|payment|retention|insurance|غرامة|ضمان|دفع/.test(lower)) return 'commercial_condition';
  if (/risk|contingency|mitigation|مخاطر/.test(lower)) return 'risk_allowance';
  if (/technical|architecture|integration|security|فني|أمن/.test(lower)) return 'technical_requirement';
  return 'contractual_obligation';
}

export function extractBoqItemsFromBidSources(
  sourceFiles: BoqSourceFileInput[],
  requirements: BoqRequirementInput[] = []
): BoqExtractionResult {
  const active = sourceFiles.filter((f) => !f.superseded_by && f.parse_status !== 'failed');
  const fromTablesList: EstimateLine[] = [];
  const normalizedBoqList: NormalizedBoqDraftItem[] = [];

  for (const f of active) {
    if (!f.extracted_pages_json) continue;
    let pages: Array<{ page: number; text: string }> = [];
    try {
      pages = JSON.parse(f.extracted_pages_json) as Array<{ page: number; text: string }>;
    } catch {
      continue;
    }
    const parsed = parseTableBoqRows(f.id, pages);
    fromTablesList.push(...parsed.estimateLines);
    normalizedBoqList.push(...parsed.normalizedItems);
  }

  // Contractual, technical, deliverable, manpower & commercial requirements are kept in the
  // separate Obligations Register rather than polluting priced BOQ lines.
  const obligations: ExtractedObligationItem[] = requirements.map((req) => ({
    obligationType: classifyObligationType(req.category, req.text),
    title: `${req.stable_code}: ${req.text.slice(0, 120)}`,
    description: req.text,
    sourceFileId: req.source_file_id,
    sourceLocation: `p.${req.location_page}, ${req.location_section}`,
    citationQuote: req.text.slice(0, 300),
    mandatory: Boolean(req.mandatory),
  }));

  const lineItems = fromTablesList.map((item, idx) => ({
    ...item,
    id: item.id || `boq_${idx + 1}`,
  }));

  return {
    lineItems,
    boqItems: normalizedBoqList,
    obligations,
    totalExtracted: lineItems.length,
    fromTables: fromTablesList.length,
    fromPackages: 0,
    fromMandatoryReqs: 0,
  };
}
