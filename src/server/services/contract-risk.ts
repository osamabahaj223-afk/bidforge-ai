export type ContractRiskCategory =
  | 'payment_terms'
  | 'liquidated_damages'
  | 'performance_bond'
  | 'warranty_dlp'
  | 'liability_indemnity'
  | 'termination_suspension'
  | 'governing_law'
  | 'tax_escalation'
  | 'scope_variation'
  | 'general';

export interface ExtractedContractRisk {
  clauseRef: string;
  category: ContractRiskCategory;
  sourceFileId: string;
  sourceLocation: string;
  evidenceExcerpt: string;
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
  financialExposure: string;
  recommendedMitigation: string;
}

const CONTRACT_RULES: Array<{
  category: ContractRiskCategory;
  regex: RegExp;
  riskLevel: ExtractedContractRisk['riskLevel'];
  exposure: string;
  mitigation: string;
}> = [
  {
    category: 'liquidated_damages',
    regex: /\b(?:liquidated\s+damages|delay\s+penalt(?:y|ies)|LD\s+cap)\b|غرامة\s+تأخير|غرامات\s+التأخير/i,
    riskLevel: 'high',
    exposure: 'Potential cap/rate exposure on schedule delays',
    mitigation: 'Verify LD cap (e.g., max 10%) and force majeure / client-delay exclusions with legal counsel.',
  },
  {
    category: 'liability_indemnity',
    regex: /\b(?:unlimited\s+liability|indemnif(?:y|ication)|hold\s+harmless|consequential\s+damages)\b|مسؤولية\s+غير\s+محدودة|تعويض\s+شامل/i,
    riskLevel: 'critical',
    exposure: 'Uncapped or broad indemnification liability',
    mitigation: 'Propose liability cap tied to contract value and exclude indirect/consequential damages (requires legal review).',
  },
  {
    category: 'performance_bond',
    regex: /\b(?:performance\s+bond|advance\s+payment\s+guarantee|bid\s+bond|bank\s+guarantee)\b|خطاب\s+ضمان|ضمان\s+بنكي|الضمان\s+النهائي/i,
    riskLevel: 'medium',
    exposure: 'Bank facility & cash-flow collateral cost',
    mitigation: 'Include bank guarantee charges in commercial costing and confirm release milestones.',
  },
  {
    category: 'payment_terms',
    regex: /\b(?:payment\s+terms|net\s+\d+\s+days|retention|milestone\s+billing|invoic(?:e|ing))\b|شروط\s+الدفع|المستخلصات|استبقاء/i,
    riskLevel: 'medium',
    exposure: 'Working capital & financing cost',
    mitigation: 'Model DSO financing cost in cash-flow forecast and verify retention release triggers.',
  },
  {
    category: 'warranty_dlp',
    regex: /\b(?:defects\s+liability|warranty\s+period|DLP|maintenance\s+obligation)\b|فترة\s+الضمان|ضمان\s+العيوب/i,
    riskLevel: 'medium',
    exposure: 'Post-handover support & spare parts cost',
    mitigation: 'Confirm DLP duration, exclusions for misuse, and include post-handover support allowance.',
  },
  {
    category: 'termination_suspension',
    regex: /\b(?:termination\s+for\s+convenience|right\s+to\s+suspend|immediate\s+termination)\b|إنهاء\s+العقد|إيقاف\s+الأعمال/i,
    riskLevel: 'high',
    exposure: 'Unrecovered mobilization & committed vendor costs',
    mitigation: 'Clarify reimbursement for work completed and committed third-party orders on termination for convenience.',
  },
  {
    category: 'governing_law',
    regex: /\b(?:governing\s+law|jurisdiction|arbitration|SCCA|board\s+of\s+grievances)\b|النظام\s+الواجب\s+التطبيق|التحكيم|ديوان\s+المظالم/i,
    riskLevel: 'low',
    exposure: 'Dispute forum & procedural governance',
    mitigation: 'Confirm dispute resolution forum and local Saudi counsel sign-off.',
  },
  {
    category: 'tax_escalation',
    regex: /\b(?:VAT|withholding\s+tax|ZATCA|price\s+escalation|customs\s+duties)\b|ضريبة\s+القيمة\s+المضافة|الزكاة\s+والضريبة|تعديل\s+الأسعار/i,
    riskLevel: 'medium',
    exposure: 'Tax incidence & material price escalation',
    mitigation: 'State prices exclude/include VAT explicitly per validated tax profile and define escalation/change-in-law terms.',
  },
];

export function analyzeContractRisksFromPages(
  sourceFileId: string,
  pages: Array<{ page: number; text: string }>
): ExtractedContractRisk[] {
  const findings: ExtractedContractRisk[] = [];
  const seen = new Set<string>();

  for (const p of pages) {
    const lines = (p.text || '').split('\n').map((l) => l.trim()).filter((l) => l.length >= 12);
    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx]!;
      for (const rule of CONTRACT_RULES) {
        if (!rule.regex.test(line)) continue;
        const key = `${rule.category}:p${p.page}:${line.slice(0, 60).toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const clauseMatch = line.match(/^(\d+(?:\.\d+){0,3})\b/);
        findings.push({
          clauseRef: clauseMatch ? `Clause ${clauseMatch[1]}` : `Page ${p.page} Line ${idx + 1}`,
          category: rule.category,
          sourceFileId,
          sourceLocation: `p.${p.page}`,
          evidenceExcerpt: line.slice(0, 400),
          riskLevel: rule.riskLevel,
          financialExposure: rule.exposure,
          recommendedMitigation: rule.mitigation,
        });
      }
    }
  }

  return findings;
}
