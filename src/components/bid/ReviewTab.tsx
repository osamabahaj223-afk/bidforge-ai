'use client';

import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  CircleDashed,
  Download,
  FileDown,
  Lock,
  LockOpen,
  RefreshCw,
  ShieldCheck,
  Stamp,
} from 'lucide-react';
import { Alert } from '../ui/Alert';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { Dialog } from '../ui/Dialog';
import { CheckboxField, TextAreaField } from '../ui/FormField';
import { Segmented } from '../ui/Tabs';
import { cx, formatDateTime, humanize } from '../ui/cx';
import { extractPendingConfirmations } from '@/lib/confirmations';
import type { ApprovalRow, DocType, StepKey } from './types';
import { DOC_LABEL, STAGE_LABEL, docTypeOf } from './types';
import type { BidWorkspace } from './useBidWorkspace';
import { isApprovalReason, prettyReason, stepForFindingCategory, stepForReason } from './workflow';
import { ContractRiskAndEpcPanel } from './ContractRiskAndEpcPanel';
import { TenderAssistantPanel } from './TenderAssistantPanel';
import { ReadinessDashboard } from './ReadinessDashboard';
import { useI18n } from '@/lib/i18n';

const STEP_LINK: Record<StepKey, string> = {
  overview: 'Open overview',
  intake: 'Open documents',
  agents: 'Open the agent pipeline',
  analysis: 'Open tender analysis',
  requirements: 'Fix in requirements',
  compliance: 'Open the compliance matrix',
  clarifications: 'Open clarifications',
  estimate: 'Fix in the estimate',
  technical: 'Fix in technical bid',
  commercial: 'Fix in commercial bid',
  epc: 'Open the risk register',
  review: 'See approvals below',
};

function FixLink({ ws, step, docType }: { ws: BidWorkspace; step: StepKey; docType: DocType }) {
  const { tr } = useI18n();
  return (
    <Button
      variant="link"
      className="shrink-0"
      onClick={() => {
        if (step === 'review') {
          document.getElementById('approvals-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }
        ws.setDocType(docType);
        ws.setStep(step);
      }}
    >
      {tr(STEP_LINK[step])}
      <ArrowRight className="w-3.5 h-3.5 rtl:-scale-x-100" aria-hidden="true" />
    </Button>
  );
}

function ChecksCard({ ws }: { ws: BidWorkspace }) {
  const { tr } = useI18n();
  const findings = (ws.data.findings ?? []).filter((f) => !f.document_type || f.document_type === ws.docType);
  const blockers = findings.filter((f) => f.severity === 'blocker');
  const others = findings.filter((f) => f.severity !== 'blocker');
  const gate = ws.gate(ws.docType);
  // The export gate is evaluated live; stored findings can lag behind it until checks are re-run.
  const gateContentReasons = gate.canExportFinal ? [] : (gate.reasons ?? []).filter((r) => !isApprovalReason(r));
  return (
    <Card id="approvals-card" className="space-y-4">
      <CardHeader
        icon={<ShieldCheck className="w-4 h-4" aria-hidden="true" />}
        title={tr('Readiness checks')}
        description={tr('Rules run against the current {0} proposal. Blockers stop final export; warnings are for the reviewer’s judgment.', ws.docType)}
        actions={
          ws.session.role !== 'auditor' && (
            <Button
              size="sm"
              onClick={() => ws.runCompliance()}
              loading={ws.pending === 'compliance'}
              disabled={ws.busy}
              icon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
            >
              {tr('Run checks again')}
            </Button>
          )
        }
      />

      {findings.length === 0 && gateContentReasons.length > 0 ? (
        <ul className="space-y-2.5">
          {gateContentReasons.map((reason, i) => (
            <li key={i} className="rounded-lg border border-red-200 bg-red-50/70 px-3.5 py-3 space-y-1.5">
              <Badge tone="danger">{tr('Blocker')}</Badge>
              <p dir="auto" className="text-sm font-medium text-slate-900">
                {tr(prettyReason(reason))}
              </p>
              <div className="flex justify-end">
                <FixLink ws={ws} step={stepForReason(reason, ws.docType)} docType={ws.docType} />
              </div>
            </li>
          ))}
        </ul>
      ) : findings.length === 0 ? (
        <Alert tone="success" title={tr('No open blockers or warnings')}>
          {tr('The current version of the')} {ws.docType} {tr('proposal passes every configured check.')}
        </Alert>
      ) : (
        <ul className="space-y-2.5">
          {[...blockers, ...others].map((f) => {
            const blocker = f.severity === 'blocker';
            const step = stepForFindingCategory(f.category, ws.docType);
            return (
              <li
                key={f.id}
                className={cx(
                  'rounded-lg border px-3.5 py-3 space-y-1.5',
                  blocker ? 'border-red-200 bg-red-50/70' : 'border-amber-200 bg-amber-50/60'
                )}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={blocker ? 'danger' : 'warning'}>{blocker ? tr('Blocker') : tr(humanize(f.severity))}</Badge>
                  <span className="text-xs font-medium text-slate-600">{f.category}</span>
                </div>
                <p dir="auto" className="text-sm font-semibold text-slate-900">
                  {tr(f.title)}
                </p>
                <p dir="auto" className="text-[13px] text-slate-700 leading-relaxed">
                  {f.rationale}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <span dir="auto" className="text-xs text-slate-500">
                    {tr('Rule:')} {f.source_ref}
                  </span>
                  <FixLink ws={ws} step={step} docType={ws.docType} />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {(() => {
        const sectionsWithPending = (ws.data.sections ?? [])
          .filter((s) => docTypeOf(s) === ws.docType)
          .map((s) => ({
            sec: s,
            items: extractPendingConfirmations(s.content ?? ''),
          }))
          .filter((entry) => entry.items.length > 0 || Number(entry.sec.needs_confirmation_count ?? 0) > 0);
        if (sectionsWithPending.length === 0) return null;
        return (
          <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3.5 space-y-2.5">
            <p className="text-xs font-semibold text-amber-950">
              Pending statements requiring confirmation ({ws.docType})
            </p>
            <ul className="space-y-2">
              {sectionsWithPending.map(({ sec, items }) => {
                const count = items.length || Number(sec.needs_confirmation_count ?? 0);
                const firstStmt = items[0]?.statement;
                return (
                  <li
                    key={sec.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-white px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="font-medium text-slate-900">
                        {sec.section_number ? `${sec.section_number} ` : ''}
                        {sec.title}{' '}
                        <Badge tone="warning">{count} pending</Badge>
                      </p>
                      {firstStmt && (
                        <p className="text-slate-600 truncate">{firstStmt}</p>
                      )}
                    </div>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        const targetDoc = docTypeOf(sec);
                        ws.setDocType(targetDoc);
                        ws.selectSection(sec.id);
                        ws.setStep(targetDoc === 'commercial' ? 'commercial' : 'technical');
                      }}
                    >
                      Go &amp; Confirm
                      <ArrowRight className="w-3.5 h-3.5 rtl:-scale-x-100" aria-hidden="true" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })()}
    </Card>
  );
}

interface DecisionDraft {
  stage: string;
  decision: 'approved' | 'changes_requested';
}

function ApprovalsCard({ ws }: { ws: BidWorkspace }) {
  const { tr, lang } = useI18n();
  const gate = ws.gate(ws.docType);
  const version = ws.versionFor(ws.docType);
  const [draft, setDraft] = useState<DecisionDraft | null>(null);
  const [reason, setReason] = useState('');
  const [exception, setException] = useState(false);
  const [delegateOverride, setDelegateOverride] = useState(false);
  const [reasonError, setReasonError] = useState<string | null>(null);

  const history: ApprovalRow[] = (ws.data.approvals ?? []).filter((a) => docTypeOf(a) === ws.docType);
  const latestFor = (stage: string): ApprovalRow | undefined => history.find((a) => a.stage === stage);
  const canException = ws.docType === 'commercial' && ws.can.signException && gate.belowFloor;

  const alreadySignedOtherStage = (stage: string) =>
    Boolean(
      version &&
        history.some(
          (a) =>
            a.bid_version_id === version.id &&
            a.version_hash === version.content_hash &&
            a.reviewer_id === ws.session.userId &&
            a.decision === 'approved' &&
            a.stage !== stage
        )
    );

  function open(next: DecisionDraft) {
    const needsDelegate =
      ws.session.role === 'admin' && next.decision === 'approved' && alreadySignedOtherStage(next.stage);
    setReason(needsDelegate ? 'Approved as Admin Out-of-Office / Leave Delegate.' : '');
    setException(false);
    setDelegateOverride(needsDelegate);
    setReasonError(null);
    setDraft(next);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const clean = reason.trim();
    if (clean.length < 3) {
      setReasonError(
        draft.decision === 'approved'
          ? tr('Say what you checked before approving (at least 3 characters).')
          : tr('Say what needs to change (at least 3 characters).')
      );
      return;
    }
    const ok = await ws.decideApproval({
      stage: draft.stage,
      decision: draft.decision,
      reason: clean,
      isExceptionApproval: draft.decision === 'approved' && exception,
      delegateOverride: draft.decision === 'approved' && delegateOverride,
      docType: ws.docType,
    });
    if (ok) setDraft(null);
  }

  return (
    <Card id="approvals-card" className="space-y-4">
      <CardHeader
        icon={<Stamp className="w-4 h-4" aria-hidden="true" />}
        title={tr('Approvals')}
        description={
          version ? (
            <>
              {tr('Sign-offs apply to version')} {version.version_number} {tr('of the')} {ws.docType} {tr('proposal (')}
              <span className="font-mono text-xs">{version.content_hash.slice(0, 10)}</span>{tr('). Any later edit to this document withdraws them.')}
            </>
          ) : (
            tr('The {0} proposal has no saved version yet. Draft or edit a section to create one.', ws.docType)
          )
        }
      />

      {gate.requiredStages.length === 0 ? (
        <Alert tone="info">{tr('Approvals open once this document has a saved version.')}</Alert>
      ) : (
        <ol className="space-y-2.5">
          {gate.requiredStages.map((stage) => {
            const approved = gate.approvedStages.includes(stage);
            const last = latestFor(stage);
            const lastIsCurrent = last && version && last.bid_version_id === version.id && last.version_hash === version.content_hash;
            const mine = ws.can.signStage(stage);
            const changesRequested = !approved && lastIsCurrent && last?.decision === 'changes_requested';
            return (
              <li
                key={stage}
                className={cx(
                  'flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-lg border px-3.5 py-3',
                  approved ? 'border-emerald-200 bg-emerald-50/60' : 'border-line bg-surface'
                )}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span
                    className={cx(
                      'mt-0.5 inline-flex items-center justify-center w-6 h-6 rounded-full shrink-0',
                      approved ? 'bg-success text-on-success' : 'bg-slate-100 text-slate-400'
                    )}
                  >
                    {approved ? (
                      <Check className="w-3.5 h-3.5" aria-hidden="true" strokeWidth={3} />
                    ) : (
                      <CircleDashed className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">{tr(STAGE_LABEL[stage] ?? humanize(stage))}</p>
                    {approved && last ? (
                      <p dir="auto" className="text-xs text-emerald-800">
                        {tr('Approved by')} {last.reviewer_name ?? tr('a reviewer')} · {formatDateTime(last.decided_at, lang)}
                        {Boolean(last.is_exception_approval) ? tr(' · margin exception signed') : ''}
                      </p>
                    ) : changesRequested && last ? (
                      <p dir="auto" className="text-xs text-amber-800">
                        {tr('Changes requested by')} {last.reviewer_name ?? tr('a reviewer')}: {last.reason}
                      </p>
                    ) : last && !lastIsCurrent ? (
                      <p className="text-xs text-slate-500">
                        {tr('An earlier decision no longer applies because the document changed.')}
                      </p>
                    ) : (
                      <p className="text-xs text-slate-500">{tr('Waiting for sign-off')}</p>
                    )}
                  </div>
                </div>
                {mine ? (
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      disabled={ws.busy || !version}
                      onClick={() => open({ stage, decision: 'changes_requested' })}
                    >
                      {tr('Request changes')}
                    </Button>
                    <Button
                      size="sm"
                      variant="success"
                      disabled={ws.busy || !version || approved}
                      onClick={() => open({ stage, decision: 'approved' })}
                    >
                      {approved ? tr('Approved') : tr('Approve')}
                    </Button>
                  </div>
                ) : (
                  !approved && (
                    <span className="text-xs text-slate-500">
                      {tr('Needs: {0}', tr(STAGE_LABEL[stage] ?? humanize(stage)).toLowerCase())}
                    </span>
                  )
                )}
              </li>
            );
          })}
        </ol>
      )}

      <Dialog
        open={draft !== null}
        onClose={() => ws.pending !== 'approval' && setDraft(null)}
        title={
          draft?.decision === 'approved'
            ? tr('Approve the {0} proposal', ws.docType)
            : tr('Request changes to the {0} proposal', ws.docType)
        }
        description={
          draft
            ? tr('You are signing as {0}. The decision is recorded in the audit trail with your name and cannot be edited.', tr(STAGE_LABEL[draft.stage] ?? humanize(draft.stage)))
            : undefined
        }
        footer={
          <>
            <Button onClick={() => setDraft(null)} disabled={ws.pending === 'approval'}>
              {tr('Cancel')}
            </Button>
            <Button
              type="submit"
              form="approval-form"
              variant={draft?.decision === 'approved' ? 'success' : 'primary'}
              loading={ws.pending === 'approval'}
            >
              {draft?.decision === 'approved' ? tr('Record approval') : tr('Request changes')}
            </Button>
          </>
        }
      >
        <form id="approval-form" onSubmit={submit} noValidate className="space-y-4">
          <TextAreaField
            label={draft?.decision === 'approved' ? tr('What did you check?') : tr('What needs to change?')}
            required
            rows={4}
            dir="auto"
            maxLength={2000}
            value={reason}
            error={reasonError}
            onChange={(e) => {
              setReason(e.target.value);
              if (reasonError) setReasonError(null);
            }}
            placeholder={
              draft?.decision === 'approved'
                ? tr('Scope, evidence and terms reviewed against the requirement matrix')
                : tr('Section 3.2 cites an expired reference; replace it')
            }
          />
          {draft?.decision === 'approved' && ws.session.role === 'admin' && alreadySignedOtherStage(draft.stage) && (
            <div className="rounded-lg border border-brand-200 bg-brand-50/60 p-3">
              <CheckboxField
                checked={delegateOverride}
                onChange={(e) => setDelegateOverride(e.target.checked)}
                label="Approve as Out-of-Office / Leave Delegate"
                hint="Records an audited Admin delegation because the designated reviewer is unavailable."
              />
            </div>
          )}
          {draft?.decision === 'approved' && canException && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
              <CheckboxField
                checked={exception}
                onChange={(e) => setException(e.target.checked)}
                label={tr('Also sign a margin-floor exception')}
                hint={tr('The estimate is below the configured margin floor. Ticking this records that you authorize issuing the commercial proposal at this margin.')}
              />
            </div>
          )}
        </form>
      </Dialog>
    </Card>
  );
}

function ExportCard({ ws }: { ws: BidWorkspace }) {
  const { tr, lang } = useI18n();
  const gate = ws.gate(ws.docType);
  const open = gate.canExportFinal;
  const exportsList = (ws.data.exports ?? []).filter((e) => docTypeOf(e) === ws.docType).slice(0, 5);
  const finalDisabled = ws.busy || !open || !ws.can.exportFinal;

  return (
    <Card className="space-y-5">
      <CardHeader
        icon={<FileDown className="w-4 h-4" aria-hidden="true" />}
        title={tr('Export')}
        description={tr('Draft copies are watermarked and can be shared for review. The final copy is released only when every check and approval below is satisfied.')}
      />

      {ws.lastExport && ws.lastExport.docType === ws.docType && (
        <Alert tone="success" title={tr('{0} is ready', ws.lastExport.fileName)}>
          {tr('If the download didn’t start,')}{' '}
          <a href={ws.lastExport.url} className="font-semibold underline underline-offset-2" download>
            {tr('download it again')}
          </a>
          {tr('. The link expires shortly.')}
        </Alert>
      )}

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="rounded-lg border border-line p-4 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">{tr('Draft copy')}</h3>
            <p className="mt-0.5 text-xs text-slate-500">{tr('Watermarked “draft”. Available at any time.')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={ws.busy || !ws.can.exportDraft}
              loading={ws.pending === 'export-draft_preview-pdf'}
              onClick={() => ws.exportDocument('pdf', 'draft_preview', ws.docType)}
              icon={<Download className="w-4 h-4" aria-hidden="true" />}
            >
              {tr('Draft PDF')}
            </Button>
            <Button
              size="sm"
              disabled={ws.busy || !ws.can.exportDraft}
              loading={ws.pending === 'export-draft_preview-docx'}
              onClick={() => ws.exportDocument('docx', 'draft_preview', ws.docType)}
              icon={<Download className="w-4 h-4" aria-hidden="true" />}
            >
              {tr('Draft DOCX')}
            </Button>
          </div>
        </div>

        <div className={cx('rounded-lg border p-4 space-y-3', open ? 'border-emerald-200 bg-emerald-50/50' : 'border-line bg-slate-50/60')}>
          <div className="flex items-start gap-2">
            {open ? (
              <LockOpen className="w-4 h-4 mt-0.5 text-emerald-700 shrink-0" aria-hidden="true" />
            ) : (
              <Lock className="w-4 h-4 mt-0.5 text-slate-400 shrink-0" aria-hidden="true" />
            )}
            <div>
              <h3 className="text-sm font-semibold text-slate-900">{tr('Final copy')}</h3>
              <p className={cx('mt-0.5 text-xs', open ? 'text-emerald-800' : 'text-slate-500')}>
                {open
                  ? tr('All approvals are in place for the current version.')
                  : tr('Locked until the items below are resolved.')}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="primary"
              disabled={finalDisabled}
              loading={ws.pending === 'export-final-pdf'}
              onClick={() => ws.exportDocument('pdf', 'final', ws.docType)}
              icon={<Download className="w-4 h-4" aria-hidden="true" />}
            >
              {tr('Final PDF')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={finalDisabled}
              loading={ws.pending === 'export-final-docx'}
              onClick={() => ws.exportDocument('docx', 'final', ws.docType)}
              icon={<Download className="w-4 h-4" aria-hidden="true" />}
            >
              {tr('Final DOCX')}
            </Button>
          </div>
          {open && !ws.can.exportFinal && (
            <p className="text-xs text-slate-600">{tr('Your role cannot export the final copy.')}</p>
          )}
        </div>
      </div>

      {!open && (gate.reasons ?? []).length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{tr('What is blocking the final copy')}</h3>
          <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
            {gate.reasons.map((reason, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3.5 py-2.5">
                <span dir="auto" className="text-[13px] text-slate-800 min-w-0">
                  {tr(prettyReason(reason))}
                </span>
                <FixLink ws={ws} step={stepForReason(reason, ws.docType)} docType={ws.docType} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {exportsList.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{tr('Recent exports')}</h3>
          <ul className="mt-2 divide-y divide-line text-[13px]">
            {exportsList.map((exp) => (
              <li key={exp.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="flex items-center gap-2">
                  <Badge tone={Boolean(exp.is_draft_watermark) ? 'neutral' : 'success'}>
                    {Boolean(exp.is_draft_watermark) ? tr('Draft') : tr('Final')}
                  </Badge>
                  <span className="text-slate-800">{exp.format.toUpperCase()}</span>
                </span>
                <span className="text-xs text-slate-500 nums">{formatDateTime(exp.created_at, lang)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

export function ReviewTab({ ws }: { ws: BidWorkspace }) {
  const { tr } = useI18n();
  const tech = ws.gate('technical');
  const comm = ws.gate('commercial');
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented<DocType>
          label={tr('Document under review')}
          value={ws.docType}
          onChange={ws.setDocType}
          options={[
            {
              key: 'technical',
              label: (
                <>
                  {tr(DOC_LABEL.technical)}
                  <span className="text-xs text-slate-500 nums">
                    {tech.approvedStages.length}/{tech.requiredStages.length}
                  </span>
                </>
              ),
            },
            {
              key: 'commercial',
              label: (
                <>
                  {tr(DOC_LABEL.commercial)}
                  <span className="text-xs text-slate-500 nums">
                    {comm.approvedStages.length}/{comm.requiredStages.length}
                  </span>
                </>
              ),
            },
          ]}
        />
        <p className="text-[13px] text-slate-600">{tr('Each document is checked, approved and exported on its own.')}</p>
      </div>

      <ReadinessDashboard ws={ws} />

      <div className="grid lg:grid-cols-2 gap-5 items-start">
        <ChecksCard ws={ws} />
        <ApprovalsCard ws={ws} />
      </div>
      <ExportCard ws={ws} />
      <ContractRiskAndEpcPanel bidId={ws.bid.id} canEdit={ws.can.editBid} />
      {ws.can.draftRun && <TenderAssistantPanel bidId={ws.bid.id} />}
    </div>
  );
}
