import type { DocType, ExportGate, StepKey, WorkspaceData } from './types';
import { docTypeOf } from './types';
import { makeTr, type TrFunction } from '@/lib/i18n/translate';

export type StepState = 'todo' | 'attention' | 'done';

export interface StepInfo {
  key: StepKey;
  label: string;
  state: StepState;
  /** One short line under the step label, e.g. "3 to review". */
  summary: string;
}

export interface NextAction {
  step: StepKey;
  docType?: DocType;
  title: string;
  detail: string;
  cta: string;
  done?: boolean;
}

export interface Blocker {
  docType: DocType;
  text: string;
  step: StepKey;
}

export interface WorkflowSummary {
  steps: StepInfo[];
  next: NextAction;
  blockers: Blocker[];
  counts: {
    files: number;
    requirements: number;
    unreviewedMandatory: number;
    unmapped: number;
    stale: number;
    sections: number;
    emptySections: number;
    emptyByDoc: Record<DocType, number>;
    needsConfirmation: number;
  };
}

const EMPTY_GATE: ExportGate = {
  documentType: 'technical',
  canExportFinal: false,
  reasons: [],
  requiredStages: [],
  approvedStages: [],
  missingStages: [],
  belowFloor: false,
  hasSignedMarginException: false,
  currentBidVersionId: null,
  currentVersionHash: null,
};

export function gateFor(data: WorkspaceData, docType: DocType): ExportGate {
  const gate = docType === 'commercial' ? data.commercialExportGate : data.technicalExportGate;
  return gate ?? data.exportGate ?? { ...EMPTY_GATE, documentType: docType };
}

/** Send a server-written blocker sentence to the place where the person can fix it. */
export function stepForReason(reason: string): StepKey {
  const r = reason.toLowerCase();
  if (/(margin|estimate|pricing|price|rate card|commercial estimate)/.test(r)) return 'estimate';
  if (/(requirement|unreviewed|stale|unmapped|source drift)/.test(r)) return 'requirements';
  if (/(section|draft|confirmation|evidence|citation|empty)/.test(r)) return 'technical';
  return 'review';
}

export function stepForFindingCategory(category: string): StepKey | null {
  switch (category) {
    case 'Requirement Completeness':
    case 'Source Drift':
      return 'requirements';
    case 'Proposal Completeness':
    case 'Evidence Grounding':
      return 'technical';
    case 'Commercial Estimate':
    case 'Margin Guardrail':
      return 'estimate';
    default:
      return null;
  }
}

const STAGE_NAMES: Record<string, string> = {
  bid_owner: 'bid owner',
  technical_reviewer: 'technical reviewer',
  commercial_reviewer: 'commercial reviewer',
  executive_approver: 'executive approver',
};

/** Tidy a server-written gate reason for display: drop log-style prefixes, name roles in words. */
export function prettyReason(reason: string): string {
  return reason
    .replace(/^Blocker\s*\[([^\]]+)\]:\s*/i, '$1: ')
    .replace(/\[(Technical|Commercial) Proposal\]\s*/gi, '')
    .replace(/\b(bid_owner|technical_reviewer|commercial_reviewer|executive_approver)\b/g, (m) => STAGE_NAMES[m] ?? m)
    .replace(/\((s|es)\)/g, '$1')
    .trim();
}

/** True for gate reasons that are about missing sign-offs rather than content problems. */
export function isApprovalReason(reason: string): boolean {
  return /approval/i.test(reason) && !/^Blocker/i.test(reason);
}

/** English unless the caller passes the screen's tr(), so the step list follows the chosen language. */
const EN_TR: TrFunction = makeTr('en');

export function summarizeWorkflow(data: WorkspaceData, tr: TrFunction = EN_TR): WorkflowSummary {
  const bid = data.bid;
  const files = (data.sourceFiles ?? []).filter((f) => !f.superseded_by);
  const reqs = data.requirements ?? [];
  const sections = data.sections ?? [];
  const tech = gateFor(data, 'technical');
  const comm = gateFor(data, 'commercial');

  const unreviewedMandatory = reqs.filter((r) => Boolean(r.mandatory) && r.review_status === 'unreviewed').length;
  const unmapped = reqs.filter((r) => Boolean(r.unmapped_review_required) || !r.mapped_section_key).length;
  const stale = reqs.filter((r) => Boolean(r.stale)).length;
  const required = sections.filter((s) => !Boolean(s.is_optional));
  const isEmpty = (s: { content: string | null }) => !(s.content ?? '').trim();
  const emptyRequired = required.filter(isEmpty);
  const emptyByDoc: Record<DocType, number> = {
    technical: emptyRequired.filter((s) => docTypeOf(s) === 'technical').length,
    commercial: emptyRequired.filter((s) => docTypeOf(s) === 'commercial').length,
  };
  const needsConfirmation = sections.reduce((acc, s) => acc + Number(s.needs_confirmation_count ?? 0), 0);
  const estimate = data.estimate ?? null;
  const belowFloorOpen = Boolean(estimate?.below_floor) && !comm.hasSignedMarginException;

  const blockerFindings = (data.findings ?? []).filter((f) => f.severity === 'blocker');
  const blockers: Blocker[] = [];
  for (const docType of ['technical', 'commercial'] as const) {
    const gate = docType === 'commercial' ? comm : tech;
    if (gate.canExportFinal) continue;
    for (const reason of gate.reasons ?? []) {
      blockers.push({ docType, text: reason, step: stepForReason(reason) });
    }
  }

  const approvalsDone = tech.approvedStages.length + comm.approvedStages.length;
  const approvalsNeeded = tech.requiredStages.length + comm.requiredStages.length;
  const bothReady = tech.canExportFinal && comm.canExportFinal;

  const techSections = sections.filter((s) => docTypeOf(s) === 'technical');
  const commSections = sections.filter((s) => docTypeOf(s) === 'commercial');
  const techDrafted = techSections.filter((s) => !isEmpty(s)).length;
  const commDrafted = commSections.filter((s) => !isEmpty(s)).length;

  const answered = reqs.filter((r) => (r.response_text ?? '').trim().length > 0 || r.review_status === 'not_applicable').length;
  const steps: StepInfo[] = [
    {
      key: 'overview',
      label: tr('1. Overview & Bid/No-Bid'),
      state: bid.company_profile_id ? 'done' : 'todo',
      summary: bid.company_profile_id ? tr('Profile linked') : tr('Setup & score'),
    },
    {
      key: 'intake',
      label: tr('2. Documents & Addenda'),
      state: files.length > 0 ? 'done' : 'todo',
      summary: files.length > 0 ? tr('{0, plural, one {# file} other {# files}}', files.length) : tr('Upload tender'),
    },
    {
      key: 'agents',
      label: tr('AI agent pipeline'),
      state: 'todo',
      summary: tr('{0, plural, one {# agent} other {# agents}}', 3),
    },
    {
      key: 'analysis',
      label: tr('Tender analysis'),
      state: files.length === 0 ? 'todo' : 'attention',
      summary: files.length === 0 ? tr('Upload first') : tr('Key facts & dates'),
    },
    {
      key: 'requirements',
      label: tr('3. Requirements & Compliance'),
      state:
        reqs.length === 0 ? 'todo' : unreviewedMandatory + unmapped + stale > 0 ? 'attention' : 'done',
      summary:
        reqs.length === 0
          ? tr('None yet')
          : unreviewedMandatory > 0
            ? tr('{0} to review', unreviewedMandatory)
            : unmapped > 0
              ? tr('{0} unmapped', unmapped)
              : stale > 0
                ? tr('{0} to re-check', stale)
                : tr('{0} reviewed', reqs.length),
    },
    {
      key: 'compliance',
      label: tr('Compliance matrix'),
      state: reqs.length === 0 ? 'todo' : answered === reqs.length ? 'done' : 'attention',
      summary: reqs.length === 0 ? tr('None yet') : tr('{0} of {1} answered', answered, reqs.length),
    },
    {
      key: 'clarifications',
      label: tr('Clarifications'),
      state: 'todo',
      summary: tr('Questions to the buyer'),
    },
    {
      key: 'epc',
      label: tr('Risk register'),
      state: 'todo',
      summary: tr('Contract risks & EPC'),
    },
    {
      key: 'technical',
      label: tr('5. Technical Bid'),
      state:
        techDrafted === 0 ? 'todo' : emptyByDoc.technical > 0 ? 'attention' : 'done',
      summary:
        techSections.length === 0
          ? tr('No sections')
          : tr('{0} of {1} drafted', techDrafted, techSections.length),
    },
    {
      key: 'estimate',
      label: tr('4. BOQ & Estimation'),
      state: !estimate ? 'todo' : belowFloorOpen ? 'attention' : 'done',
      summary: !estimate ? tr('Not priced') : belowFloorOpen ? tr('Below margin floor') : tr('Calculated'),
    },
    {
      key: 'commercial',
      label: tr('6. Commercial Bid'),
      state:
        commDrafted === 0 ? 'todo' : emptyByDoc.commercial > 0 ? 'attention' : 'done',
      summary:
        commSections.length === 0
          ? tr('No sections')
          : tr('{0} of {1} drafted', commDrafted, commSections.length),
    },
    {
      key: 'review',
      label: tr('8. Review, Approvals & Export'),
      state: bothReady ? 'done' : blockerFindings.length > 0 || approvalsDone > 0 ? 'attention' : 'todo',
      summary: bothReady
        ? tr('Ready to export')
        : approvalsNeeded > 0
          ? tr('{0} of {1} approvals', approvalsDone, approvalsNeeded)
          : tr('Not started'),
    },
  ];

  let next: NextAction;
  if (files.length === 0) {
    next = {
      step: 'intake',
      title: tr('Upload the tender documents'),
      detail: tr('BidForge extracts the requirements from the RFP so every one can be tracked to a response.'),
      cta: tr('Go to intake'),
    };
  } else if (reqs.length === 0) {
    next = {
      step: 'intake',
      title: tr('No requirements were extracted yet'),
      detail: tr('Check that the uploaded file parsed correctly, or upload the document that lists the requirements.'),
      cta: tr('Check the files'),
    };
  } else if (unreviewedMandatory > 0) {
    next = {
      step: 'requirements',
      title: tr('Review {0, plural, one {# mandatory requirement} other {# mandatory requirements}}', unreviewedMandatory),
      detail: tr('Each mandatory requirement needs a compliance position before the proposal can be approved.'),
      cta: tr('Review requirements'),
    };
  } else if (stale > 0) {
    next = {
      step: 'requirements',
      title: tr('Re-check {0, plural, one {# requirement} other {# requirements}} against the new upload', stale),
      detail: tr('The source file was replaced after these requirements were extracted.'),
      cta: tr('Re-check requirements'),
    };
  } else if (emptyRequired.length > 0) {
    const docType: DocType = emptyByDoc.technical > 0 ? 'technical' : 'commercial';
    next = {
      step: docType === 'commercial' && !estimate ? 'estimate' : docType,
      docType,
      title:
        docType === 'commercial' && !estimate
          ? tr('Build the estimate')
          : tr('Draft the {0} proposal', docType === 'technical' ? tr('technical') : tr('commercial')),
      detail:
        docType === 'commercial' && !estimate
          ? tr('The commercial proposal is written from the saved estimate, so price the work first.')
          : tr('{0, plural, one {# required section has} other {# required sections have}} no content yet.', emptyRequired.length),
      cta: docType === 'commercial' && !estimate ? tr('Open the estimate') : tr('Open drafting'),
    };
  } else if (!estimate) {
    next = {
      step: 'estimate',
      title: tr('Build the estimate'),
      detail: tr('Prices, tax and margin are calculated on the server from your rate card.'),
      cta: tr('Open the estimate'),
    };
  } else if (needsConfirmation > 0) {
    next = {
      step: 'technical',
      title: tr('Resolve {0, plural, one {# statement} other {# statements}} that need confirmation', needsConfirmation),
      detail: tr('These statements have no approved source. Confirm, replace or remove them.'),
      cta: tr('Open drafting'),
    };
  } else if (belowFloorOpen) {
    next = {
      step: 'estimate',
      title: tr('The margin is below the floor'),
      detail: tr('Adjust the estimate, or ask an executive approver to sign a margin exception.'),
      cta: tr('Open the estimate'),
    };
  } else if (!bothReady) {
    const docType: DocType = tech.canExportFinal ? 'commercial' : 'technical';
    next = {
      step: 'review',
      docType,
      title: tr('Collect the remaining approvals'),
      detail: tr('Technical {0} of {1} signed · Commercial {2} of {3} signed.', tech.approvedStages.length, tech.requiredStages.length, comm.approvedStages.length, comm.requiredStages.length),
      cta: tr('Open approvals'),
    };
  } else {
    next = {
      step: 'review',
      title: tr('Both documents are approved'),
      detail: tr('Export the final technical and commercial proposals.'),
      cta: tr('Export final files'),
      done: true,
    };
  }

  return {
    steps,
    next,
    blockers,
    counts: {
      files: files.length,
      requirements: reqs.length,
      unreviewedMandatory,
      unmapped,
      stale,
      sections: sections.length,
      emptySections: emptyRequired.length,
      emptyByDoc,
      needsConfirmation,
    },
  };
}
