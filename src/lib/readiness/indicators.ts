/**
 * The proposal readiness dashboard (master prompt Part 15). Ten indicators and the final human approval,
 * each worked out from facts the server reads, never from a model.
 *
 * Rules from Part 15:
 * - The targets are targets, not claims: an indicator passes only when its facts show it.
 * - Missing, unverified or not-applicable requirements never count as passed.
 * - A failed critical check stops the bid from reaching the "ready" status.
 *
 * Pure (no I/O), so every rule can be pinned by a test. Messages are English keys with arguments; the
 * screen translates them.
 */
import Decimal from 'decimal.js';

export type IndicatorKey =
  | 'requirement_coverage'
  | 'evidence_traceability'
  | 'mandatory_compliance'
  | 'boq_reconciliation'
  | 'pricing_validation'
  | 'technical_commercial_consistency'
  | 'legal_risk'
  | 'document_quality'
  | 'language_consistency'
  | 'submission_completeness'
  | 'human_approval';

/** pass: shown by the facts. fail: a gap. attention: a gap that does not block, or something only a person can check. */
export type IndicatorStatus = 'pass' | 'fail' | 'attention' | 'not_applicable';

/** Where in the bid workspace a person fixes it. */
export type FixStep = 'requirements' | 'compliance' | 'estimate' | 'technical' | 'commercial' | 'agents' | 'epc' | 'review' | 'overview';

export interface IndicatorMessage {
  key: string;
  args?: Array<string | number>;
}

export interface Indicator {
  key: IndicatorKey;
  status: IndicatorStatus;
  /** A failure blocks the ready status. */
  critical: boolean;
  /** Done out of total, where the indicator counts something. */
  done: number | null;
  total: number | null;
  messages: IndicatorMessage[];
  /** Requirement codes or section titles behind a gap, at most 10. */
  items: string[];
  fixStep: FixStep;
}

export type OverallStatus = 'ready' | 'not_ready' | 'needs_attention';

export interface ReadinessReport {
  overall: OverallStatus;
  indicators: Indicator[];
  /** Critical indicators that failed. */
  blocking: IndicatorKey[];
  /** Percent of indicators that pass, counting only those that apply. */
  score: number;
}

export interface RequirementFact {
  code: string;
  mandatory: boolean;
  /** unreviewed, compliant, partial, exception, clarification, not_applicable */
  status: string;
  hasResponse: boolean;
  hasEvidence: boolean;
}

export interface SectionFact {
  documentType: 'technical' | 'commercial';
  title: string;
  /** Null when the section has no written version yet. */
  content: string | null;
}

export interface ReadinessFacts {
  requirements: RequirementFact[];
  staleRequirements: number;
  sections: SectionFact[];
  /** Null when no BOQ has been loaded. */
  boq: { items: Array<{ ref: string; quantity: string; rate: string; total: string }> } | null;
  pricing: {
    hasEstimate: boolean;
    estimateNeedsConfirmation: boolean;
    belowFloorWithoutException: boolean;
    manpowerLines: number;
    manpowerLinesOnDefaults: number;
    manpowerIssues: number;
    scheduleIssues: number;
  };
  collaboration: { openCritical: number; reviewed: { technical: 'never' | 'outdated' | 'current'; commercial: 'never' | 'outdated' | 'current' } };
  legal: { analysed: boolean; openHigh: number; open: number; sourcesToConfirm: number };
  technicalPriceLeakage: number;
  languages: { technical: 'en' | 'ar' | 'bilingual'; commercial: 'en' | 'ar' | 'bilingual' };
  submission: { checklist: 'gulf' | 'none'; mandatory: number; readyMandatory: number; blockers: number };
  approvals: {
    technical: { missingStages: string[]; contentChanged: boolean };
    commercial: { missingStages: string[]; contentChanged: boolean };
  };
}

const CONFIRM_MARKER = '[NEEDS CONFIRMATION]';
const EVIDENCE_MARKER = '[REQUIRED – COMPANY TO PROVIDE VERIFIED EVIDENCE]';
const HANDLED = new Set(['compliant', 'exception']);
const ARABIC = /[\u0600-\u06FF]/;
const LATIN_WORD = /[A-Za-z]{3,}/;

const countOf = (text: string, marker: string) => text.split(marker).length - 1;
const first = <T>(xs: T[]) => xs.slice(0, 10);

/** Money is compared with decimal.js (D-004), never floating point. Null when the value is not a number. */
function dec(v: string): Decimal | null {
  try {
    const d = new Decimal(String(v ?? '').replace(/,/g, '').trim() || 'x');
    return d.isFinite() ? d : null;
  } catch {
    return null;
  }
}

export function evaluateReadiness(f: ReadinessFacts): ReadinessReport {
  const ind: Indicator[] = [];
  const applicable = f.requirements.filter((r) => r.status !== 'not_applicable');
  const notApplicable = f.requirements.length - applicable.length;

  // 1. Requirement coverage: every applicable requirement has a response or a settled status.
  {
    const unmapped = applicable.filter((r) => !(r.hasResponse || HANDLED.has(r.status)));
    const messages: IndicatorMessage[] = [];
    if (f.requirements.length === 0) messages.push({ key: 'No requirements have been read from the tender yet.' });
    else if (unmapped.length) messages.push({ key: '{0} applicable requirements have no response yet.', args: [unmapped.length] });
    if (notApplicable) messages.push({ key: '{0} requirements are marked not applicable and are not counted as covered.', args: [notApplicable] });
    if (f.staleRequirements) messages.push({ key: '{0} requirements changed with a newer tender file and need checking again.', args: [f.staleRequirements] });
    ind.push({
      key: 'requirement_coverage',
      status: f.requirements.length === 0 || unmapped.length > 0 || f.staleRequirements > 0 ? 'fail' : 'pass',
      critical: true,
      done: applicable.length - unmapped.length,
      total: applicable.length,
      messages,
      items: first(unmapped.map((r) => r.code)),
      fixStep: 'requirements',
    });
  }

  // 2. Evidence traceability: claims of compliance carry evidence, and no evidence marker is left in the text.
  {
    const claimed = applicable.filter((r) => r.status === 'compliant');
    const unsupported = claimed.filter((r) => !r.hasEvidence);
    const markers = f.sections.reduce((n, s) => n + (s.content ? countOf(s.content, EVIDENCE_MARKER) : 0), 0);
    const messages: IndicatorMessage[] = [];
    if (unsupported.length) messages.push({ key: '{0} requirements are marked compliant without evidence.', args: [unsupported.length] });
    if (markers) messages.push({ key: '{0} places in the proposal still ask for company evidence.', args: [markers] });
    ind.push({
      key: 'evidence_traceability',
      status: unsupported.length || markers ? 'fail' : claimed.length === 0 ? 'attention' : 'pass',
      critical: true,
      done: claimed.length - unsupported.length,
      total: claimed.length,
      messages: claimed.length === 0 && !markers ? [{ key: 'No requirement is marked compliant yet, so there is no evidence to check.' }] : messages,
      items: first(unsupported.map((r) => r.code)),
      fixStep: 'compliance',
    });
  }

  // 3. Mandatory compliance: every applicable mandatory requirement is compliant or an accepted exception.
  {
    const mandatory = applicable.filter((r) => r.mandatory);
    const open = mandatory.filter((r) => !HANDLED.has(r.status));
    ind.push({
      key: 'mandatory_compliance',
      status: open.length ? 'fail' : mandatory.length === 0 ? 'attention' : 'pass',
      critical: true,
      done: mandatory.length - open.length,
      total: mandatory.length,
      messages: open.length
        ? [{ key: '{0} mandatory requirements are not yet compliant or accepted as an exception.', args: [open.length] }]
        : mandatory.length === 0
          ? [{ key: 'No requirement is marked mandatory. Check the tender’s mandatory conditions.' }]
          : [],
      items: first(open.map((r) => r.code)),
      fixStep: 'compliance',
    });
  }

  // 4. BOQ reconciliation: every line has a quantity and a rate, and its total is quantity times rate.
  {
    if (!f.boq) {
      const priced = f.pricing.manpowerLines > 0;
      ind.push({
        key: 'boq_reconciliation',
        status: priced ? 'not_applicable' : 'fail',
        critical: true,
        done: null,
        total: null,
        messages: [{ key: priced ? 'No BOQ is loaded; the offer is priced from the manpower model.' : 'No BOQ is loaded and no manpower model is saved.' }],
        items: [],
        fixStep: 'estimate',
      });
    } else {
      const bad = f.boq.items.filter((i) => {
        const q = dec(i.quantity);
        const r = dec(i.rate);
        const t = dec(i.total);
        if (!q || !r || q.lte(0) || r.lte(0)) return true;
        return t !== null && t.gt(0) && q.times(r).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).minus(t).abs().gt('0.05');
      });
      ind.push({
        key: 'boq_reconciliation',
        status: f.boq.items.length === 0 || bad.length ? 'fail' : 'pass',
        critical: true,
        done: f.boq.items.length - bad.length,
        total: f.boq.items.length,
        messages: f.boq.items.length === 0 ? [{ key: 'The BOQ has no lines.' }] : bad.length ? [{ key: '{0} BOQ lines are unpriced, have no quantity, or do not add up.', args: [bad.length] }] : [],
        items: first(bad.map((i) => i.ref)),
        fixStep: 'estimate',
      });
    }
  }

  // 5. Pricing validation.
  {
    const p = f.pricing;
    const messages: IndicatorMessage[] = [];
    let status: IndicatorStatus = 'pass';
    if (!p.hasEstimate && p.manpowerLines === 0) {
      status = 'fail';
      messages.push({ key: 'No estimate or manpower model is saved.' });
    }
    if (p.estimateNeedsConfirmation) {
      status = 'fail';
      messages.push({ key: 'The estimate has figures waiting for confirmation.' });
    }
    if (p.belowFloorWithoutException) {
      status = 'fail';
      messages.push({ key: 'The margin is below the floor and has no signed exception.' });
    }
    if (p.manpowerIssues) {
      status = 'fail';
      messages.push({ key: '{0} manpower lines have a zero salary or an unusual margin.', args: [p.manpowerIssues] });
    }
    if (p.scheduleIssues) {
      status = 'fail';
      messages.push({ key: 'The payment schedule does not add up to 100% or has terms to confirm.' });
    }
    if (status === 'pass' && p.manpowerLinesOnDefaults) {
      status = 'attention';
      messages.push({ key: '{0} manpower lines use the app’s default rates. Confirm them.', args: [p.manpowerLinesOnDefaults] });
    }
    ind.push({ key: 'pricing_validation', status, critical: true, done: null, total: null, messages, items: [], fixStep: 'estimate' });
  }

  // 6. Technical-commercial consistency: the agents' review saw both documents and no critical topic is open.
  {
    const c = f.collaboration;
    const messages: IndicatorMessage[] = [];
    if (c.openCritical) messages.push({ key: '{0} critical topics between the agents are still open.', args: [c.openCritical] });
    for (const doc of ['technical', 'commercial'] as const) {
      if (c.reviewed[doc] === 'never') messages.push({ key: doc === 'technical' ? 'The agents have not reviewed the technical proposal.' : 'The agents have not reviewed the commercial proposal.' });
      if (c.reviewed[doc] === 'outdated') messages.push({ key: doc === 'technical' ? 'The technical proposal changed after the agents’ last review.' : 'The commercial proposal changed after the agents’ last review.' });
    }
    ind.push({ key: 'technical_commercial_consistency', status: messages.length ? 'fail' : 'pass', critical: true, done: null, total: null, messages, items: [], fixStep: 'agents' });
  }

  // 7. Legal risk: risks are read and each is settled or flagged. Uncertainty is shown, never hidden.
  {
    const l = f.legal;
    const messages: IndicatorMessage[] = [];
    if (!l.analysed) messages.push({ key: 'The contract clauses have not been checked for risks yet.' });
    if (l.openHigh) messages.push({ key: '{0} high or critical contract risks are still open.', args: [l.openHigh] });
    else if (l.open) messages.push({ key: '{0} contract risks still need a decision.', args: [l.open] });
    if (l.sourcesToConfirm) messages.push({ key: '{0} legal sources for this bid need confirming against the official text or by a qualified adviser.', args: [l.sourcesToConfirm] });
    const status: IndicatorStatus = !l.analysed || l.openHigh ? 'fail' : l.open || l.sourcesToConfirm ? 'attention' : 'pass';
    ind.push({ key: 'legal_risk', status, critical: true, done: null, total: null, messages, items: [], fixStep: 'epc' });
  }

  // 8. Document quality: every section is written, no confirmation marker is left and no price is in the technical proposal.
  {
    const empty = f.sections.filter((s) => !s.content || !s.content.trim());
    const markers = f.sections.reduce((n, s) => n + (s.content ? countOf(s.content, CONFIRM_MARKER) : 0), 0);
    const messages: IndicatorMessage[] = [];
    if (f.sections.length === 0) messages.push({ key: 'The proposals have no sections yet.' });
    if (empty.length) messages.push({ key: '{0} sections have no text yet.', args: [empty.length] });
    if (markers) messages.push({ key: '{0} statements are still marked for confirmation.', args: [markers] });
    if (f.technicalPriceLeakage) messages.push({ key: 'The technical proposal contains prices.' });
    ind.push({
      key: 'document_quality',
      status: messages.length ? 'fail' : 'pass',
      critical: true,
      done: f.sections.length - empty.length,
      total: f.sections.length,
      messages,
      items: first(empty.map((s) => s.title)),
      fixStep: empty.some((s) => s.documentType === 'commercial') && !empty.some((s) => s.documentType === 'technical') ? 'commercial' : 'technical',
    });
  }

  // 9. Arabic-English consistency: a document in Arabic has Arabic text in every section; a bilingual one has both.
  {
    const docs = (['technical', 'commercial'] as const).filter((d) => f.languages[d] !== 'en');
    if (docs.length === 0) {
      ind.push({ key: 'language_consistency', status: 'not_applicable', critical: true, done: null, total: null, messages: [{ key: 'Both proposals are in English only.' }], items: [], fixStep: 'technical' });
    } else {
      const written = f.sections.filter((s) => docs.includes(s.documentType) && s.content && s.content.trim());
      const off = written.filter((s) => {
        const lang = f.languages[s.documentType];
        const text = s.content!.replaceAll(CONFIRM_MARKER, '').replaceAll(EVIDENCE_MARKER, '');
        return lang === 'ar' ? !ARABIC.test(text) : !(ARABIC.test(text) && LATIN_WORD.test(text));
      });
      const messages: IndicatorMessage[] = off.length ? [{ key: '{0} sections are not in the language set for their document.', args: [off.length] }] : [];
      // Machine checks cannot judge wording: Arabic text still needs a native reviewer.
      messages.push({ key: 'A native Arabic reviewer should read the Arabic text before submission.' });
      ind.push({
        key: 'language_consistency',
        status: off.length ? 'fail' : 'attention',
        critical: true,
        done: written.length - off.length,
        total: written.length,
        messages,
        items: first(off.map((s) => s.title)),
        fixStep: off.some((s) => s.documentType === 'commercial') && !off.some((s) => s.documentType === 'technical') ? 'commercial' : 'technical',
      });
    }
  }

  // 10. Submission completeness: every mandatory submission document is ready and valid.
  {
    const s = f.submission;
    if (s.checklist === 'none') {
      ind.push({
        key: 'submission_completeness',
        status: 'attention',
        critical: true,
        done: null,
        total: null,
        messages: [{ key: 'There is no built-in document checklist for this tender’s country. Check the tender’s own list.' }],
        items: [],
        fixStep: 'review',
      });
    } else {
      const messages: IndicatorMessage[] = [];
      if (s.mandatory - s.readyMandatory > 0) messages.push({ key: '{0} required submission documents are not ready.', args: [s.mandatory - s.readyMandatory] });
      if (s.blockers) messages.push({ key: '{0} submission problems block the offer, such as expired documents.', args: [s.blockers] });
      ind.push({
        key: 'submission_completeness',
        status: messages.length ? 'fail' : 'pass',
        critical: true,
        done: s.readyMandatory,
        total: s.mandatory,
        messages,
        items: [],
        fixStep: 'review',
      });
    }
  }

  // Final human approval, recorded on the current content of both documents.
  {
    const messages: IndicatorMessage[] = [];
    const stages = [
      ...f.approvals.technical.missingStages.map((s) => `technical:${s}`),
      ...f.approvals.commercial.missingStages.map((s) => `commercial:${s}`),
    ];
    for (const doc of ['technical', 'commercial'] as const) {
      const a = f.approvals[doc];
      if (a.contentChanged) messages.push({ key: doc === 'technical' ? 'The technical proposal changed after it was approved.' : 'The commercial proposal changed after it was approved.' });
      if (a.missingStages.length) messages.push({ key: doc === 'technical' ? '{0} technical approvals still needed.' : '{0} commercial approvals still needed.', args: [a.missingStages.length] });
    }
    ind.push({
      key: 'human_approval',
      status: messages.length ? 'fail' : 'pass',
      critical: true,
      done: null,
      total: null,
      messages,
      // "document:stage" pairs, so the screen can name each approval in the reader's language.
      items: stages,
      fixStep: 'review',
    });
  }

  const blocking = ind.filter((i) => i.critical && i.status === 'fail').map((i) => i.key);
  const counted = ind.filter((i) => i.status !== 'not_applicable');
  const score = counted.length ? Math.round((counted.filter((i) => i.status === 'pass').length / counted.length) * 100) : 0;
  const overall: OverallStatus = blocking.length ? 'not_ready' : ind.some((i) => i.status === 'attention') ? 'needs_attention' : 'ready';
  return { overall, indicators: ind, blocking, score };
}
