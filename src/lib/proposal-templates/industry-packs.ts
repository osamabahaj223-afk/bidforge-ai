export interface IndustryTemplatePack {
  packKey: string;
  name: string;
  description: string;
  defaultCurrency: string;
  defaultTaxPct: string;
  technicalSectionKeys: string[];
  commercialSectionKeys: string[];
  matchKeywords: string[];
}

const BUILTIN_PACKS: IndustryTemplatePack[] = [
  {
    packKey: 'it_si',
    name: 'IT and Technology',
    description: 'Software implementation, cloud/on-prem architecture, cybersecurity, integration, UAT, SLA, and licensing.',
    defaultCurrency: 'SAR',
    defaultTaxPct: '15',
    technicalSectionKeys: [
      'tech_cover_page',
      'tech_submission_letter',
      'tech_toc',
      'executive_summary',
      'bidder_profile',
      'infosec_cybersecurity',
      'relevant_experience',
      'key_personnel_cvs',
      'objectives_understanding',
      'sow_understanding',
      'compliance_matrix',
      'deliverables_matrix',
      'technical_assumptions_risks',
      'technical_risks',
      'technical_architecture',
      'delivery_methodology',
      'project_schedule',
      'testing_commissioning',
      'training_transfer',
      'sla_governance',
      'kpis_performance',
    ],
    commercialSectionKeys: [
      'comm_cover_page',
      'comm_submission_letter',
      'comm_toc',
      'commercial_pricing_schedule',
      'comm_bidder_ref',
      'comm_offer_summary',
      'comm_price_schedule',
      'commercial_rate_breakdown',
      'comm_materials_equipment',
      'comm_currency_basis',
      'comm_vat_taxes',
      'commercial_payment_milestones',
      'comm_validity_period',
      'comm_delivery_period',
      'commercial_assumptions',
      'comm_exclusions',
      'comm_authorized_signature',
    ],
    matchKeywords: ['software', 'cloud', 'portal', 'oidc', 'api', 'integration', 'cybersecurity', 'uat', 'sla', 'saas', 'it ', 'digital'],
  },
  {
    packKey: 'manpower',
    name: 'Manpower and Staff Augmentation',
    description: 'Resource deployment strategy, job descriptions, CV compliance, Saudization/Nitaqat, mobilization, payroll, and backfill.',
    defaultCurrency: 'SAR',
    defaultTaxPct: '15',
    technicalSectionKeys: [
      'tech_cover_page',
      'tech_submission_letter',
      'tech_toc',
      'executive_summary',
      'bidder_profile',
      'saudi_presence',
      'saudization_nitaqat',
      'relevant_experience',
      'key_personnel_cvs',
      'sow_understanding',
      'compliance_matrix',
      'technical_assumptions_risks',
      'delivery_methodology',
      'mobilization_plan',
      'org_chart',
      'manpower_plan',
      'kpis_performance',
      'app_personnel_docs',
    ],
    commercialSectionKeys: [
      'comm_cover_page',
      'comm_submission_letter',
      'comm_toc',
      'commercial_pricing_schedule',
      'comm_bidder_ref',
      'comm_offer_summary',
      'comm_price_schedule',
      'commercial_rate_breakdown',
      'comm_manpower_pricing',
      'comm_mobilization',
      'comm_currency_basis',
      'comm_vat_taxes',
      'commercial_payment_milestones',
      'comm_validity_period',
      'commercial_assumptions',
      'comm_exclusions',
      'comm_authorized_signature',
    ],
    matchKeywords: ['manpower', 'staff augmentation', 'outsourcing', 'iqama', 'nitaqat', 'saudization', 'gosi', 'backfill', 'payroll', 'mobilization', 'secondment'],
  },
  {
    packKey: 'epc_construction',
    name: 'EPC and Construction',
    description: 'Engineering, procurement, construction, WBS, BOQ, long-lead items, QA/QC, HSE, commissioning, handover, and DLP.',
    defaultCurrency: 'SAR',
    defaultTaxPct: '15',
    technicalSectionKeys: [
      'tech_cover_page',
      'tech_submission_letter',
      'tech_toc',
      'executive_summary',
      'bidder_profile',
      'saudi_presence',
      'licenses_certifications',
      'local_content',
      'qms_system',
      'hse_system',
      'relevant_experience',
      'key_personnel_cvs',
      'partners_oem',
      'objectives_understanding',
      'sow_understanding',
      'compliance_matrix',
      'deliverables_matrix',
      'technical_assumptions_risks',
      'technical_risks',
      'technical_architecture',
      'delivery_methodology',
      'wbs',
      'mobilization_plan',
      'project_schedule',
      'org_chart',
      'manpower_plan',
      'equipment_materials',
      'procurement_supply_chain',
      'qa_qc_plan',
      'hse_execution_plan',
      'testing_commissioning',
      'handover_documentation',
      'warranty_maintenance',
      'app_method_statements',
      'app_drawings_diagrams',
    ],
    commercialSectionKeys: [
      'comm_cover_page',
      'comm_submission_letter',
      'comm_toc',
      'commercial_pricing_schedule',
      'comm_bidder_ref',
      'comm_offer_summary',
      'comm_price_schedule',
      'comm_priced_boq',
      'commercial_rate_breakdown',
      'comm_materials_equipment',
      'comm_mobilization',
      'comm_provisional_sums',
      'comm_currency_basis',
      'comm_vat_taxes',
      'commercial_payment_milestones',
      'comm_validity_period',
      'comm_delivery_period',
      'comm_advance_payment',
      'comm_bonds_guarantees',
      'comm_retention_deductions',
      'comm_liquidated_damages',
      'commercial_assumptions',
      'comm_exclusions',
      'comm_authorized_signature',
      'comm_app_detailed_boq',
    ],
    matchKeywords: ['epc', 'epcm', 'construction', 'civil', 'mechanical', 'electrical', 'substation', 'pipeline', 'boq', 'hse', 'qa/qc', 'commissioning', 'dlp', 'sbc'],
  },
  {
    packKey: 'consulting',
    name: 'Professional Services',
    description: 'Consulting methodology, workstreams, deliverables, resource plan, governance, QA, and knowledge transfer.',
    defaultCurrency: 'SAR',
    defaultTaxPct: '15',
    technicalSectionKeys: [
      'tech_cover_page',
      'tech_submission_letter',
      'tech_toc',
      'executive_summary',
      'bidder_profile',
      'relevant_experience',
      'case_studies',
      'key_personnel_cvs',
      'objectives_understanding',
      'sow_understanding',
      'compliance_matrix',
      'deliverables_matrix',
      'technical_assumptions_risks',
      'delivery_methodology',
      'project_schedule',
      'org_chart',
      'qa_qc_plan',
      'training_transfer',
    ],
    commercialSectionKeys: [
      'comm_cover_page',
      'comm_submission_letter',
      'comm_toc',
      'commercial_pricing_schedule',
      'comm_bidder_ref',
      'comm_offer_summary',
      'comm_price_schedule',
      'commercial_rate_breakdown',
      'comm_currency_basis',
      'comm_vat_taxes',
      'commercial_payment_milestones',
      'comm_validity_period',
      'comm_delivery_period',
      'commercial_assumptions',
      'comm_exclusions',
      'comm_authorized_signature',
    ],
    matchKeywords: ['advisory', 'consulting', 'assessment', 'strategy', 'study', 'workstream', 'audit', 'governance'],
  },
];

const registry = new Map<string, IndustryTemplatePack>(
  BUILTIN_PACKS.map((pack) => [pack.packKey, pack])
);

export function registerIndustryPack(pack: IndustryTemplatePack): void {
  registry.set(pack.packKey, pack);
}

export function getIndustryPack(packKey: string): IndustryTemplatePack {
  return registry.get(packKey) ?? BUILTIN_PACKS[0]!;
}

export function listIndustryPacks(): IndustryTemplatePack[] {
  return Array.from(registry.values());
}

export function inferIndustryPackKey(corpus: string, explicitKey?: string | null): string {
  if (explicitKey && registry.has(explicitKey)) return explicitKey;
  const lower = corpus.toLowerCase();
  let bestKey = 'it_si';
  let bestScore = -1;
  for (const pack of registry.values()) {
    let score = 0;
    for (const kw of pack.matchKeywords) {
      if (lower.includes(kw)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestKey = pack.packKey;
    }
  }
  return bestScore > 0 ? bestKey : 'it_si';
}
