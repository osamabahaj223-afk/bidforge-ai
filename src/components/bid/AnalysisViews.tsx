'use client';

import React, { useMemo, useState } from 'react';
import { Check, Copy, FileSearch, HelpCircle, ListChecks, ShieldAlert, Sparkles } from 'lucide-react';
import { formatDualDate } from '@/lib/saudi-tender/dates';
import { classifyRequirement, type MatrixKind, type PipelineAgentKey } from '@/lib/bid-agent/pipeline';
import { Badge, type Tone } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { Segmented } from '../ui/Tabs';
import { cx } from '../ui/cx';
import type { BidWorkspace } from './useBidWorkspace';
import type { PipelineState } from './usePipeline';

function NotRunYet({ ws, agent }: { ws: BidWorkspace; agent: PipelineAgentKey }) {
  const name = agent === 'tender_analyst' ? 'Tender Analyst' : agent === 'proposal_writer' ? 'Proposal Writer' : 'Compliance Reviewer';
  return (
    <div className="rounded-lg border border-dashed border-line p-4 text-sm text-slate-600 flex flex-wrap items-center justify-between gap-3">
      <span>The {name} has not run yet in this bid.</span>
      <Button size="sm" variant="secondary" onClick={() => ws.setStep('agents')} icon={<Sparkles className="w-3.5 h-3.5" aria-hidden="true" />}>
        Open the agent pipeline
      </Button>
    </div>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-label={label}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
    </Button>
  );
}

/** Tender analysis: the facts the Tender Analyst found, each with its source page. */
export function TenderAnalysisView({ ws, pipeline }: { ws: BidWorkspace; pipeline: PipelineState }) {
  const out = pipeline.outputOf('tender_analyst');
  const analyst = pipeline.run?.agents.find((a) => a.key === 'tender_analyst');
  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<FileSearch className="w-4 h-4" aria-hidden="true" />}
        title="Tender analysis"
        description="Key facts the Tender Analyst found in your tender documents, with the page each one came from. Only the facts you accept are saved to the bid."
      />
      {!out ? (
        <NotRunYet ws={ws} agent="tender_analyst" />
      ) : (
        <>
          <p className="text-[13px] text-slate-800">{out.summary}</p>
          {analyst?.status === 'proposed' && (
            <p className="text-xs text-amber-800">These facts are waiting for you to accept them in the agent pipeline.</p>
          )}
          {(out.facts ?? []).length === 0 ? (
            <p className="text-sm text-slate-600">No key facts were found in the tender text.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <caption className="sr-only">Facts found in the tender</caption>
                <thead>
                  <tr className="text-start text-xs text-slate-500 border-b border-line">
                    <th scope="col" className="py-2 pe-3 text-start font-medium">Fact</th>
                    <th scope="col" className="py-2 pe-3 text-start font-medium">Found</th>
                    <th scope="col" className="py-2 pe-3 text-start font-medium">Saved on the bid</th>
                    <th scope="col" className="py-2 text-start font-medium">Source</th>
                  </tr>
                </thead>
                <tbody>
                  {(out.facts ?? []).map((f) => {
                    const dated = /^\d{4}-\d{2}-\d{2}$/.test(String(f.value)) ? formatDualDate(String(f.value)) : null;
                    return (
                      <tr key={f.key} className="border-b border-line/60 align-top">
                        <th scope="row" className="py-2 pe-3 text-start font-medium text-slate-800">{f.label}</th>
                        <td className="py-2 pe-3 nums">{dated ?? f.display}</td>
                        <td className="py-2 pe-3 nums text-slate-600">{f.current ?? 'Not saved'}</td>
                        <td className="py-2 text-xs text-slate-600">
                          {f.evidence.fileName}, page {f.evidence.page}
                          <span className="block italic" dir="auto">
                            {f.evidence.excerpt}
                          </span>
                          <Badge tone={f.confidence === 'high' ? 'success' : f.confidence === 'medium' ? 'warning' : 'neutral'}>{`${f.confidence} confidence`}</Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <ul className="space-y-1 text-[13px] text-slate-700">
            {out.findings.map((f, i) => (
              <li key={i} className={f.severity === 'warning' || f.severity === 'blocker' ? 'text-amber-800' : undefined}>
                {f.text}
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

const KIND_TONE: Record<MatrixKind, Tone> = { addressed: 'success', partial: 'warning', missing: 'danger' };
const KIND_TEXT: Record<MatrixKind, string> = { addressed: 'Addressed', partial: 'Partly', missing: 'Missing' };

/** Compliance matrix: every requirement, where it is answered and whether it is covered. */
export function ComplianceMatrixView({ ws }: { ws: BidWorkspace }) {
  const [filter, setFilter] = useState<'all' | 'gaps' | 'mandatory'>('gaps');
  const rows = useMemo(() => {
    const drafted = new Set((ws.data.sections ?? []).filter((s) => (s.content ?? '').trim()).map((s) => s.section_key));
    return (ws.data.requirements ?? []).map((r) => {
      const c = classifyRequirement({
        code: r.stable_code,
        mandatory: Boolean(r.mandatory),
        reviewStatus: r.review_status,
        responseText: r.response_text ?? '',
        mappedDocumentType: r.mapped_document_type ?? null,
        sectionDrafted: r.mapped_section_key ? drafted.has(r.mapped_section_key) : false,
      });
      return { r, ...c };
    });
  }, [ws.data.requirements, ws.data.sections]);
  const sectionTitle = useMemo(() => new Map((ws.data.sections ?? []).map((s) => [s.section_key, s.title])), [ws.data.sections]);
  const counts = { addressed: 0, partial: 0, missing: 0 } as Record<MatrixKind, number>;
  for (const row of rows) counts[row.kind] += 1;
  const shown = rows.filter((x) => (filter === 'all' ? true : filter === 'gaps' ? x.kind !== 'addressed' : Boolean(x.r.mandatory)));

  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<ListChecks className="w-4 h-4" aria-hidden="true" />}
        title="Compliance matrix"
        description="Every requirement, the section that answers it and whether it is covered. A requirement counts as addressed when it is marked compliant and has an answer."
        actions={
          <Segmented
            label="Show"
            value={filter}
            onChange={setFilter}
            options={[
              { key: 'gaps', label: 'Gaps' },
              { key: 'mandatory', label: 'Mandatory' },
              { key: 'all', label: 'All' },
            ]}
          />
        }
      />
      <dl className="grid grid-cols-3 gap-2 text-center max-w-md">
        {(['addressed', 'partial', 'missing'] as const).map((k) => (
          <div key={k} className="rounded-lg bg-slate-50 p-2">
            <dt className="text-xs text-slate-500">{KIND_TEXT[k]}</dt>
            <dd className="text-lg font-semibold nums text-slate-900">{counts[k]}</dd>
          </div>
        ))}
      </dl>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-600">No requirements yet. Upload the tender documents to extract them.</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-emerald-700">Nothing to show for this filter.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <caption className="sr-only">Compliance matrix</caption>
            <thead>
              <tr className="text-xs text-slate-500 border-b border-line">
                <th scope="col" className="py-2 pe-3 text-start font-medium">Code</th>
                <th scope="col" className="py-2 pe-3 text-start font-medium">Requirement</th>
                <th scope="col" className="py-2 pe-3 text-start font-medium">Answered in</th>
                <th scope="col" className="py-2 text-start font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(({ r, kind }) => (
                <tr key={r.id} className="border-b border-line/60 align-top">
                  <th scope="row" className="py-2 pe-3 text-start font-mono text-xs text-slate-800">
                    {r.stable_code}
                    {Boolean(r.mandatory) && <span className="block font-sans text-[11px] text-red-700">Mandatory</span>}
                  </th>
                  <td className="py-2 pe-3 text-slate-800" dir="auto">
                    {r.text.length > 220 ? `${r.text.slice(0, 220)}…` : r.text}
                    <span className="block text-xs text-slate-500">Page {r.location_page}</span>
                  </td>
                  <td className="py-2 pe-3 text-xs text-slate-600">
                    {r.mapped_section_key ? sectionTitle.get(r.mapped_section_key) ?? r.mapped_section_key : 'Not mapped'}
                  </td>
                  <td className="py-2">
                    <Badge tone={KIND_TONE[kind]} dot>
                      {KIND_TEXT[kind]}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex justify-end">
        <Button size="sm" variant="secondary" onClick={() => ws.setStep('requirements')}>
          Answer requirements
        </Button>
      </div>
    </Card>
  );
}

/** Clarification questions the Tender Analyst drafted for the buyer. Nothing is sent. */
export function ClarificationsView({ ws, pipeline }: { ws: BidWorkspace; pipeline: PipelineState }) {
  const out = pipeline.outputOf('tender_analyst');
  const questions = out?.questions ?? [];
  const all = questions.map((q, i) => `${i + 1}. ${q.question}`).join('\n');
  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<HelpCircle className="w-4 h-4" aria-hidden="true" />}
        title="Clarifications"
        description="Questions to raise with the buyer before the clarification deadline. BidForge never sends them; you copy them into the tender portal yourself."
        actions={questions.length > 0 && <CopyButton text={all} label="Copy all questions" />}
      />
      {!out ? (
        <NotRunYet ws={ws} agent="tender_analyst" />
      ) : questions.length === 0 ? (
        <p className="text-sm text-slate-600">No unclear requirements were found.</p>
      ) : (
        <ol className="space-y-3 list-decimal ps-5 text-[13px] text-slate-800">
          {questions.map((q) => (
            <li key={q.requirementCode}>
              <div className="flex items-start justify-between gap-2">
                <span dir="auto">{q.question}</span>
                <CopyButton text={q.question} label={`Copy question about ${q.requirementCode}`} />
              </div>
              <span className="block text-xs text-slate-500">
                {q.requirementCode} · {q.reason}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

const RISK_TONE: Record<string, Tone> = { critical: 'danger', high: 'danger', medium: 'warning', low: 'neutral' };

/** Risks the Tender Analyst flagged in the contract terms. The full register sits below it. */
export function AgentRiskList({ pipeline }: { pipeline: PipelineState }) {
  const risks = pipeline.outputOf('tender_analyst')?.risks ?? [];
  if (risks.length === 0) return null;
  return (
    <Card className="space-y-3">
      <CardHeader
        icon={<ShieldAlert className="w-4 h-4" aria-hidden="true" />}
        title="Risks the Tender Analyst flagged"
        description="Contract clauses worth a closer look, with the page each came from."
      />
      <ul className="space-y-2.5">
        {risks.map((r, i) => (
          <li key={i} className="rounded-lg border border-line p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={RISK_TONE[r.level] ?? 'neutral'} dot>
                {r.level}
              </Badge>
              <span className="text-[13px] font-medium text-slate-800 capitalize">{r.category}</span>
              <span className="text-xs text-slate-500">
                {r.evidence.fileName}, page {r.evidence.page}
              </span>
            </div>
            <p className="mt-1 text-xs italic text-slate-600" dir="auto">
              {r.evidence.excerpt}
            </p>
            <p className="mt-1 text-[13px] text-slate-700">{r.mitigation}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Review & gaps: what the Compliance Reviewer found missing and the fixes it suggests. */
export function ReviewGapsSummary({ ws, pipeline }: { ws: BidWorkspace; pipeline: PipelineState }) {
  const out = pipeline.outputOf('compliance_reviewer');
  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<ShieldAlert className="w-4 h-4" aria-hidden="true" />}
        title="Review & gaps"
        description="What the Compliance Reviewer found missing, and the fixes it suggests. A person still approves the bid below."
      />
      {!out ? (
        <NotRunYet ws={ws} agent="compliance_reviewer" />
      ) : (
        <>
          <p className="text-[13px] text-slate-800">{out.summary}</p>
          {(out.missing ?? []).length > 0 && (
            <ul className="space-y-1.5">
              {(out.missing ?? []).map((m, i) => (
                <li key={i} className={cx('text-[13px]', m.severity === 'blocker' ? 'text-red-700' : 'text-amber-800')}>
                  <span className="text-xs text-slate-500 me-1.5">
                    {m.envelope === 'both' ? 'Both' : m.envelope === 'technical' ? 'Technical' : 'Financial'}
                  </span>
                  {m.text}
                </li>
              ))}
            </ul>
          )}
          {(out.fixes ?? []).length > 0 && (
            <div>
              <p className="text-[13px] font-medium text-slate-800">Suggested fixes, in order</p>
              <ol className="mt-1 space-y-1 list-decimal ps-5 text-[13px] text-slate-700">
                {(out.fixes ?? []).map((f, i) => (
                  <li key={i}>
                    {f.text}
                    {f.due && <span className="block text-xs text-slate-500">Before {formatDualDate(f.due)}</span>}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
