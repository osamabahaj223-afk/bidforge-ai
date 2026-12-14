export interface PriceLeakageFinding {
  category:
    | 'currency_amount'
    | 'unit_rate_or_total'
    | 'salary_or_cost'
    | 'margin_or_markup'
    | 'pricing_table';
  excerpt: string;
  reason: string;
}

export interface PriceLeakageReport {
  hasLeakage: boolean;
  findings: PriceLeakageFinding[];
}

const LEAKAGE_PATTERNS: Array<{
  category: PriceLeakageFinding['category'];
  regex: RegExp;
  reason: string;
}> = [
  {
    category: 'currency_amount',
    regex: /\b(?:SAR|USD|EUR|AED|GBP|ر\.?\s*س|ريال)\s*[\d,]+(?:\.\d{1,2})?|\b[\d,]+(?:\.\d{1,2})?\s*(?:SAR|USD|EUR|AED|GBP|ريال)\b|(?:\$|€|£)\s*[\d,]+(?:\.\d{1,2})?/gi,
    reason: 'Monetary currency figure detected in Technical Proposal content.',
  },
  {
    category: 'unit_rate_or_total',
    regex: /\b(?:unit\s*rate|unit\s*price|selling\s*price|grand\s*total|sub-?total|total\s*price|commercial\s*total|سعر\s*الوحدة|السعر\s*الإجمالي|الإجمالي\s*النهائي)\s*[:=]?\s*[\d,]+/gi,
    reason: 'Unit rate or commercial total detected in Technical Proposal content.',
  },
  {
    category: 'salary_or_cost',
    regex: /\b(?:internal\s*cost|unit\s*cost|manpower\s*cost|monthly\s*salary|basic\s*salary|supplier\s*quote|التكلفة\s*الداخلية|الراتب\s*الأساسي)\b[^\n]{0,40}\d+/gi,
    reason: 'Confidential internal cost, salary, or supplier quotation figure detected.',
  },
  {
    category: 'margin_or_markup',
    regex: /\b(?:gross\s*margin|profit\s*margin|markup|هامش\s*الربح|نسبة\s*الربح)\s*[:=]?\s*\d+(?:\.\d+)?\s*%/gi,
    reason: 'Profit margin or markup percentage detected in Technical Proposal content.',
  },
  {
    category: 'pricing_table',
    regex: /\|\s*(?:unit\s*rate|unit\s*price|total\s*price|selling\s*price|سعر\s*الوحدة|الإجمالي)\s*\|/gi,
    reason: 'Pricing table column detected in Technical Proposal content.',
  },
];

export function inspectTechnicalPriceLeakage(
  text: string,
  metadata?: { documentTitle?: string; templateName?: string; headers?: string[] }
): PriceLeakageReport {
  const findings: PriceLeakageFinding[] = [];
  const seen = new Set<string>();
  const combined = [
    metadata?.documentTitle ?? '',
    metadata?.templateName ?? '',
    ...(metadata?.headers ?? []),
    text,
  ]
    .filter(Boolean)
    .join('\n');

  for (const rule of LEAKAGE_PATTERNS) {
    const matches = combined.match(rule.regex) ?? [];
    for (const m of matches) {
      const clean = m.trim().slice(0, 120);
      const key = `${rule.category}:${clean.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        category: rule.category,
        excerpt: clean,
        reason: rule.reason,
      });
    }
  }

  return {
    hasLeakage: findings.length > 0,
    findings,
  };
}
