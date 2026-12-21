/**
 * Suggestions from the tender documents, and the questions the project still needs answered.
 *
 * Suggestions come only from the tender intelligence report (rules, with the file and page). They
 * are offered as "detected" values for the person to confirm; nothing is saved by detection alone.
 * Questions appear only when an answer is missing or two sources disagree, and follow-up questions
 * only when an earlier answer makes them relevant. Nothing is guessed.
 */
import type { TenderIntelligenceReport } from '@/lib/tender-intelligence/report';
import { CONTRACT_TYPES, RELATED_PARTY_RELATIONSHIPS } from './catalogue';
import type { ProjectConfiguration } from './schema';

export interface PartyView {
  id: string;
  name: string;
  roles: string[];
  relationship: string | null;
  relationshipStatus: 'unconfirmed' | 'stated' | 'evidenced';
}

export interface ConfigurationQuestion {
  key: string;
  /** critical: a decision the work depends on; normal: helps but can wait. */
  severity: 'critical' | 'normal';
  /** English text, also the key into the Arabic catalogue. {0}, {1} are filled from args. */
  text: string;
  args?: string[];
  /** Section of the setup screen the answer goes into. */
  section: string;
}

export interface DetectedSuggestion {
  section: 'jurisdictions' | 'industries' | 'procurementMethods' | 'duration' | 'technicalOutput' | 'commercialOutput';
  values: string[];
  months?: number;
  confidence: 'high' | 'medium' | 'low';
  evidence: Array<{ fileName: string; page: number; excerpt: string }>;
}

const INDUSTRY_FROM_REPORT: Record<string, string> = {
  it: 'it',
  cybersecurity: 'cybersecurity',
  manpower: 'manpower',
  epc_construction: 'engineering_epc',
  managed_services: 'it',
  software: 'it',
  consulting: 'consulting',
  engineering: 'engineering_epc',
};

const METHOD_FROM_REPORT: Record<string, string> = {
  framework_agreement: 'framework_procurement',
  two_stage: 'two_stage',
  limited: 'limited_tender',
  direct_purchase: 'direct_award',
  reverse_auction: 'reverse_auction',
  rfq: 'rfq',
  open: 'open_tender',
};

function evidenceOf(sources: Array<{ fileName: string; page: number; excerpt: string }>) {
  return sources.slice(0, 2).map((s) => ({ fileName: s.fileName, page: s.page, excerpt: s.excerpt.slice(0, 600) }));
}

/** What the tender files suggest, section by section. Contract type and contracting entity are never inferred. */
export function suggestionsFromReport(report: TenderIntelligenceReport | null): DetectedSuggestion[] {
  if (!report) return [];
  const out: DetectedSuggestion[] = [];
  const f = report.fields;
  if (report.jurisdiction.framework !== 'unknown' && f.jurisdiction.status === 'found') {
    out.push({
      section: 'jurisdictions',
      values: [report.jurisdiction.framework],
      confidence: report.jurisdiction.needsConfirmation ? 'low' : report.jurisdiction.confidence,
      evidence: evidenceOf(f.jurisdiction.sources),
    });
  }
  if (f.industry.status === 'found' && f.industry.value && INDUSTRY_FROM_REPORT[f.industry.value]) {
    out.push({ section: 'industries', values: [INDUSTRY_FROM_REPORT[f.industry.value]!], confidence: f.industry.confidence ?? 'low', evidence: evidenceOf(f.industry.sources) });
  }
  const methods: string[] = [];
  const methodSources = [];
  if (f.procurementType.status === 'found' && f.procurementType.value && METHOD_FROM_REPORT[f.procurementType.value]) {
    methods.push(METHOD_FROM_REPORT[f.procurementType.value]!);
    methodSources.push(...f.procurementType.sources);
  }
  if (f.submissionStructure.status === 'found' && f.submissionStructure.value) {
    methods.push(f.submissionStructure.value === 'two_envelope' ? 'two_envelope' : 'single_envelope');
    methodSources.push(...f.submissionStructure.sources);
  }
  if (methods.length > 0) out.push({ section: 'procurementMethods', values: methods, confidence: 'medium', evidence: evidenceOf(methodSources) });
  if (f.contractDuration.status === 'found' && f.contractDuration.value) {
    const m = /^(\d+)\s+(month|year|week|day)/.exec(f.contractDuration.value);
    if (m) {
      const n = Number(m[1]);
      const months = m[2] === 'year' ? n * 12 : m[2] === 'month' ? n : null;
      if (months) out.push({ section: 'duration', values: [], months, confidence: f.contractDuration.confidence ?? 'medium', evidence: evidenceOf(f.contractDuration.sources) });
    }
  }
  if (f.language.status === 'found' && f.language.value) {
    const v = /arab|العربية/i.test(f.language.value) ? 'ar' : /bilingual/i.test(f.language.value) ? 'bilingual' : /english|الإنجليزية/i.test(f.language.value) ? 'en' : null;
    if (v) {
      for (const section of ['technicalOutput', 'commercialOutput'] as const) {
        out.push({ section, values: [v], confidence: f.language.confidence ?? 'low', evidence: evidenceOf(f.language.sources) });
      }
    }
  }
  return out;
}

/** Questions the project still needs answered, critical first. */
export function configurationQuestions(
  config: ProjectConfiguration,
  parties: PartyView[],
  report: TenderIntelligenceReport | null
): ConfigurationQuestion[] {
  const q: ConfigurationQuestion[] = [];
  const has = (dim: keyof ProjectConfiguration, code: string) => {
    const f = config[dim] as { values?: string[] };
    return Array.isArray(f.values) && f.values.includes(code);
  };

  if (config.jurisdictions.state === 'unknown') {
    q.push({ key: 'jurisdiction', severity: 'critical', section: 'jurisdictions', text: 'Which procurement rules apply: Saudi Arabia, international, or both?' });
  } else if (config.jurisdictions.origin === 'detected') {
    q.push({ key: 'jurisdiction_confirm', severity: 'critical', section: 'jurisdictions', text: 'The jurisdiction was read from the tender files. Confirm it before any rules are applied.' });
  }
  if (report?.jurisdiction.needsConfirmation && report.jurisdiction.internationalSignals.length > 0 && has('jurisdictions', 'saudi') && !has('jurisdictions', 'international')) {
    q.push({
      key: 'jurisdiction_conflict',
      severity: 'critical',
      section: 'jurisdictions',
      text: 'The tender mentions {0}, but only Saudi rules are selected. Do international rules also apply?',
      args: [report.jurisdiction.internationalSignals.join(', ')],
    });
  }

  if (config.contractTypes.state === 'unknown') {
    q.push({ key: 'contract_type', severity: 'critical', section: 'contractTypes', text: 'Which contract type or types apply? The tender files do not say it clearly.' });
  }
  if (config.pricingModels.state === 'unknown') {
    q.push({ key: 'pricing_model', severity: 'normal', section: 'pricingModels', text: 'How will the price be structured (for example fixed price, unit rates or time and materials)?' });
  }

  const roles = new Set(parties.flatMap((p) => p.roles));
  if (!roles.has('bidding_company')) {
    q.push({ key: 'bidding_company', severity: 'critical', section: 'parties', text: 'Which company submits this bid?' });
  }
  if (!roles.has('contracting_entity')) {
    q.push({ key: 'contracting_entity', severity: 'critical', section: 'parties', text: 'Which entity signs the contract with the client? The tender files do not say it clearly.' });
  }

  const jvChosen = has('contractTypes', 'joint_venture') || has('deliveryModels', 'jv_consortium');
  const consortiumChosen = has('contractTypes', 'consortium');
  if ((jvChosen || consortiumChosen) && !parties.some((p) => p.roles.includes('jv_member') || p.roles.includes('consortium_member'))) {
    q.push({ key: 'jv_members', severity: 'critical', section: 'parties', text: 'Who are the joint venture or consortium members, and what does each one deliver?' });
  }
  if ((has('deliveryModels', 'subcontracted') || has('contractTypes', 'subcontracting_arrangement')) && !roles.has('subcontractor')) {
    q.push({ key: 'subcontractors', severity: 'normal', section: 'parties', text: 'Which subcontractors take part, and for which work?' });
  }
  const constructionChosen = config.contractTypes.values.some((c) => CONTRACT_TYPES.find((t) => t.code === c)?.group === 'construction');
  if (constructionChosen && !has('contractTypes', 'fidic_based')) {
    q.push({ key: 'fidic', severity: 'normal', section: 'contractTypes', text: 'Does the tender adopt a FIDIC form of contract? Choose it only if the tender says so.' });
  }
  const manpowerChosen = ['staff_augmentation', 'manpower_supply', 'labour_supply'].some((c) => has('contractTypes', c));
  if (manpowerChosen && config.duration.state === 'unknown') {
    q.push({ key: 'manpower_duration', severity: 'critical', section: 'duration', text: 'How long is the manpower contract? Monthly costs and the contract price depend on it.' });
  }

  for (const p of parties) {
    if (p.relationship && RELATED_PARTY_RELATIONSHIPS.has(p.relationship) && p.relationshipStatus === 'unconfirmed') {
      q.push({
        key: `related_${p.id}`,
        severity: 'critical',
        section: 'parties',
        text: 'Confirm how {0} is related to the bidder. Related parties may need to be disclosed.',
        args: [p.name],
      });
    }
  }

  for (const key of ['technicalOutput', 'commercialOutput'] as const) {
    if (config.languages[key].state === 'unknown') {
      q.push({
        key: `language_${key}`,
        severity: 'normal',
        section: 'languages',
        text: key === 'technicalOutput' ? 'Which language is the technical proposal written in?' : 'Which language is the commercial proposal written in?',
      });
    }
  }

  return q.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'critical' ? -1 : 1));
}
