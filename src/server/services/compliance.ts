import type { ProposalDocumentType } from '@/lib/types';
import type { DatabaseAdapter } from '../db/adapter';
import { randomId } from '../security/crypto';

export interface ComplianceSummary {
  documentType: ProposalDocumentType;
  findings: Array<{
    id: string;
    documentType: ProposalDocumentType;
    severity: 'blocker' | 'warning' | 'info';
    category: string;
    title: string;
    rationale: string;
    sourceRef: string;
    status: string;
  }>;
  blockerCount: number;
  warningCount: number;
  readinessPct: number;
}

export async function runComplianceEvaluation(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  documentType?: ProposalDocumentType;
}): Promise<ComplianceSummary> {
  const { db, tenantId, bidId, documentType = 'technical' } = params;
  const now = new Date().toISOString();

  const ruleVer = await db.queryOne<{
    id: string;
    version_number: number;
    review_status: string;
    source_reference: string;
    tax_profile_json: string;
  }>(
    `SELECT id, version_number, review_status, source_reference, tax_profile_json
     FROM rule_versions WHERE tenant_id = ? ORDER BY version_number DESC LIMIT 1`,
    [tenantId]
  );

  const allReqs = await db.query<{
    stable_code: string;
    category: string;
    mandatory: number | boolean;
    review_status: string;
    stale: number | boolean;
    mapped_document_type: string | null;
  }>(
    `SELECT stable_code, category, mandatory, review_status, stale, mapped_document_type
     FROM extracted_requirements WHERE tenant_id = ? AND bid_id = ?`,
    [tenantId, bidId]
  );

  const reqs = allReqs.filter((r) => {
    const docMap = r.mapped_document_type ?? (r.category === 'Commercial' ? 'commercial' : 'technical');
    return docMap === 'both' || docMap === documentType;
  });

  const sections = await db.query<{
    section_key: string;
    title: string;
    current_version_id: string | null;
    needs_confirmation_count: number | null;
  }>(
    `SELECT ds.section_key, ds.title, ds.current_version_id, dv.needs_confirmation_count
     FROM draft_sections ds
     LEFT JOIN draft_versions dv ON dv.id = ds.current_version_id
     WHERE ds.tenant_id = ? AND ds.bid_id = ? AND ds.document_type = ?`,
    [tenantId, bidId, documentType]
  );

  const estimate =
    documentType === 'commercial'
      ? await db.queryOne<{
          below_floor: number | boolean;
          gross_margin_pct: string;
          margin_floor_pct: string;
          requires_confirmation: number | boolean;
        }>(
          `SELECT below_floor, gross_margin_pct, margin_floor_pct, requires_confirmation
           FROM estimates WHERE tenant_id = ? AND bid_id = ? ORDER BY updated_at DESC LIMIT 1`,
          [tenantId, bidId]
        )
      : null;

  // Clear previous auto-generated open findings for this document before re-evaluating
  await db.execute(
    `DELETE FROM findings WHERE tenant_id = ? AND bid_id = ? AND document_type = ? AND status = 'open'`,
    [tenantId, bidId, documentType]
  );

  const docLabel = documentType === 'commercial' ? 'Commercial Proposal' : 'Technical Proposal';
  const newFindings: Array<{
    severity: 'blocker' | 'warning' | 'info';
    category: string;
    title: string;
    rationale: string;
    sourceRef: string;
  }> = [];

  const unreviewedMandatory = reqs.filter((r) => Boolean(r.mandatory) && r.review_status === 'unreviewed');
  if (unreviewedMandatory.length > 0) {
    newFindings.push({
      severity: 'blocker',
      category: 'Requirement Completeness',
      title: `[${docLabel}] ${unreviewedMandatory.length} mandatory requirement(s) remain unreviewed`,
      rationale: `Mandatory items (${unreviewedMandatory.map((r) => r.stable_code).join(', ')}) mapped to ${docLabel} must be reviewed before final approval.`,
      sourceRef: `RuleSet v${ruleVer?.version_number ?? 1}`,
    });
  }

  const staleReqs = reqs.filter((r) => Boolean(r.stale));
  if (staleReqs.length > 0) {
    newFindings.push({
      severity: 'warning',
      category: 'Source Drift',
      title: `[${docLabel}] ${staleReqs.length} requirement(s) marked stale after source re-upload`,
      rationale: 'Re-verify stale requirements against the latest uploaded tender revision.',
      sourceRef: 'Intake Version Guard',
    });
  }

  const emptySections = sections.filter((s) => !s.current_version_id);
  if (emptySections.length > 0) {
    newFindings.push({
      severity: 'blocker',
      category: 'Proposal Completeness',
      title: `[${docLabel}] ${emptySections.length} section(s) have no drafted content`,
      rationale: `Missing ${docLabel} sections: ${emptySections.map((s) => s.title).join(', ')}`,
      sourceRef: 'Proposal Structure Gate',
    });
  }

  const unconfirmedTotal = sections.reduce((acc, s) => acc + (s.needs_confirmation_count ?? 0), 0);
  if (unconfirmedTotal > 0) {
    newFindings.push({
      severity: 'warning',
      category: 'Evidence Grounding',
      title: `[${docLabel}] ${unconfirmedTotal} [NEEDS CONFIRMATION] marker(s) remain in draft sections`,
      rationale: 'Unsupported statements or placeholder claims require human verification and cited evidence before customer submission.',
      sourceRef: 'AI Grounding Guardrail',
    });
  }

  if (documentType === 'commercial') {
    if (!estimate) {
      newFindings.push({
        severity: 'blocker',
        category: 'Commercial Estimate',
        title: '[Commercial Proposal] Commercial estimate has not been saved for this bid',
        rationale: 'A deterministic rate-card estimate with assumptions and exclusions is required prior to Commercial Proposal approval.',
        sourceRef: 'Commercial Control Gate',
      });
    } else {
      if (Boolean(estimate.below_floor)) {
        newFindings.push({
          severity: 'blocker',
          category: 'Margin Guardrail',
          title: `[Commercial Proposal] Gross margin (${estimate.gross_margin_pct}%) is below configured floor (${estimate.margin_floor_pct}%)`,
          rationale: 'Final Commercial export is blocked unless an authorized executive/commercial exception is explicitly recorded and approved.',
          sourceRef: 'Approval Policy Margin Guardrail',
        });
      }
      if (Boolean(estimate.requires_confirmation) || ruleVer?.review_status === 'pending_review') {
        newFindings.push({
          severity: 'warning',
          category: 'Tax & Regulatory Advisory',
          title: '[Commercial Proposal] Tax / procurement ruleset is marked Pending Authorized Review',
          rationale:
            'Configured VAT/GTPL profile requires finance/legal confirmation for this specific tender. BidForge does not provide legal or tax advice.',
          sourceRef: ruleVer?.source_reference ?? 'Configurable Tax Profile',
        });
      }
    }
  }

  const storedFindings: ComplianceSummary['findings'] = [];
  for (const f of newFindings) {
    const id = randomId('fnd');
    await db.execute(
      `INSERT INTO findings (id, tenant_id, bid_id, document_type, rule_version_id, severity, category, title, rationale, source_ref, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, tenantId, bidId, documentType, ruleVer?.id ?? null, f.severity, f.category, f.title, f.rationale, f.sourceRef, 'open', now]
    );
    storedFindings.push({ id, documentType, ...f, status: 'open' });
  }

  const blockerCount = storedFindings.filter((f) => f.severity === 'blocker').length;
  const warningCount = storedFindings.filter((f) => f.severity === 'warning').length;

  const totalChecks = documentType === 'commercial' ? 5 : 4;
  const passedChecks = Math.max(0, totalChecks - blockerCount - Math.floor(warningCount / 2));
  const readinessPct = Math.round((passedChecks / totalChecks) * 100);

  return {
    documentType,
    findings: storedFindings,
    blockerCount,
    warningCount,
    readinessPct,
  };
}
