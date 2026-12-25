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

const CURRENCY_CODES = 'SAR|AED|QAR|KWD|OMR|BHD|USD|EUR|GBP';
// Arabic names and abbreviations: ريال / ر.س / ر.ق / ر.ع, درهم / د.إ, دينار / د.ك / د.ب.
// The abbreviations need their dot, so words such as رسالة are not read as currency.
const ARABIC_CURRENCY = '(?:ريال|درهم|دينار|ر\\.\\s*[سقع]|د\\.\\s*[إاكب])';
const AMOUNT = '[\\d٠-٩,٬]+(?:[.٫][\\d٠-٩]{1,3})?';

const LEAKAGE_PATTERNS: Array<{
  category: PriceLeakageFinding['category'];
  regex: RegExp;
  reason: string;
}> = [
  {
    category: 'currency_amount',
    // Gulf currencies (SAR, AED, QAR, KWD, OMR, BHD) by code, Arabic name and Arabic abbreviation,
    // plus the major currencies. Kuwaiti, Omani and Bahraini amounts use three decimals.
    regex: new RegExp(
      [
        `(?:\\b(?:${CURRENCY_CODES})|${ARABIC_CURRENCY})\\s*${AMOUNT}`,
        `(?<![\\w٠-٩.])${AMOUNT}\\s*(?:(?:${CURRENCY_CODES})\\b|${ARABIC_CURRENCY})`,
        `(?:\\$|€|£)\\s*${AMOUNT}`,
      ].join('|'),
      'gi'
    ),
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

/**
 * Strips legitimate technical model codes (e.g. "SAR-400", "USD-100") so hardware/spec
 * identifiers are not misread as monetary currency figures.
 */
function maskTechnicalModelIdentifiers(input: string): string {
  return (
    input
      .replace(/\b(?:SAR|AED|QAR|KWD|OMR|BHD|USD|EUR|GBP)-\d+[A-Za-z0-9-]*/gi, '[MODEL_ID]')
      // Content fingerprints and version hashes (lowercase hex, 12 characters or more) are not money,
      // even when one starts with "aed" and a digit. Case-sensitive, so "AED15000" is still read as a price.
      .replace(/\b(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{12,}\b/g, '[HASH]')
  );
}

export function inspectTechnicalPriceLeakage(
  text: string,
  metadata?: { documentTitle?: string; templateName?: string; headers?: string[] }
): PriceLeakageReport {
  const findings: PriceLeakageFinding[] = [];
  const seen = new Set<string>();
  const combined = maskTechnicalModelIdentifiers(
    [
      metadata?.documentTitle ?? '',
      metadata?.templateName ?? '',
      ...(metadata?.headers ?? []),
      text,
    ]
      .filter(Boolean)
      .join('\n')
  );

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

/** "Margin 25%" with no "gross" or "profit" before it. Commercial only: technical text has safety margins. */
const BARE_MARGIN: (typeof LEAKAGE_PATTERNS)[number] = {
  category: 'margin_or_markup',
  regex: /(?<!\b(?:safety|error|design)\s)\bmargin\s*[:=]?\s*\d+(?:\.\d+)?\s*%/gi,
  reason: 'Margin percentage detected in Commercial Proposal content.',
};

/**
 * Scans client-facing Commercial Proposal content for confidential internal costing,
 * raw salary breakdowns, or internal profit/markup figures that must never be shared with clients.
 */
export function inspectCommercialConfidentiality(text: string): PriceLeakageReport {
  const findings: PriceLeakageFinding[] = [];
  const seen = new Set<string>();
  const confidentialRules = [
    ...LEAKAGE_PATTERNS.filter((r) => r.category === 'salary_or_cost' || r.category === 'margin_or_markup'),
    BARE_MARGIN,
  ];

  for (const rule of confidentialRules) {
    const matches = text.match(rule.regex) ?? [];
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
