'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Bot, Check, Copy } from 'lucide-react';
import { formatDualDate } from '@/lib/saudi-tender/dates';
import type { AgentFinding, AgentRunView, AgentStepKey, AgentStepView, FactKey } from '@/lib/bid-agent/steps';
import { Alert } from '../ui/Alert';
import { Badge, type Tone } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { CheckboxField, TextAreaField } from '../ui/FormField';
import { useI18n } from '@/lib/i18n';
import { ArabicTitle } from '@/components/ui/ArabicTitle';

const FINDING_TONES: Record<AgentFinding['severity'], string> = {
  blocker: 'text-red-700',
  warning: 'text-amber-700',
  info: 'text-slate-700',
  ok: 'text-emerald-700',
};

const STEP_TONES: Record<AgentStepView['status'], Tone> = {
  proposed: 'brand',
  accepted: 'success',
  skipped: 'neutral',
};

const STEP_LABELS: Record<AgentStepView['status'], string> = {
  proposed: 'Waiting for you',
  accepted: 'Accepted',
  skipped: 'Skipped',
};


function Findings({ findings }: { findings: AgentFinding[] }) {
  const { tr } = useI18n();
  if (findings.length === 0) return null;
  return (
    <ul className="mt-2 space-y-1.5 text-[13px]">
      {findings.map((f, idx) => (
        <li key={idx} className={FINDING_TONES[f.severity]}>
          {tr(f.text)}
          {f.evidence && (
            <span className="block text-xs text-slate-500">
              {f.evidence.fileName}{tr(', page')} {f.evidence.page}:{' '}
              <span dir="auto" className="italic">
                {f.evidence.excerpt}
              </span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function CopyButton({ text }: { text: string }) {
  const { tr } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-label={tr('Copy question')}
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

function StepCard({
  step,
  isCurrent,
  canRun,
  busy,
  onDecide,
}: {
  step: AgentStepView;
  isCurrent: boolean;
  canRun: boolean;
  busy: boolean;
  onDecide: (key: AgentStepKey, action: 'accept' | 'skip', note: string, applyFacts: FactKey[]) => void;
}) {
  const { tr, bi, lang } = useI18n();
  const facts = step.output.facts ?? [];
  const [selected, setSelected] = useState<Set<FactKey>>(() => new Set(facts.map((f) => f.key)));
  const [note, setNote] = useState('');
  const [open, setOpen] = useState(isCurrent);

  useEffect(() => setOpen(isCurrent), [isCurrent]);

  return (
    <li className="rounded-lg border border-line p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 text-start">
          <div className="text-sm font-medium text-slate-900">
            {step.index + 1}. {bi(step.titleEn, step.titleAr)}
          </div>
          <ArabicTitle>{step.titleAr}</ArabicTitle>
        </div>
        <div className="flex items-center gap-1.5">
          {step.output.wording === 'model' && <Badge tone="brand">{tr('Worded by the AI model')}</Badge>}
          <Badge tone={STEP_TONES[step.status]} dot>
            {tr(STEP_LABELS[step.status])}
          </Badge>
          {!isCurrent && (
            <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
              {open ? tr('Hide') : tr('Show')}
            </Button>
          )}
        </div>
      </div>
      <p className="mt-1.5 text-[13px] text-slate-800">{tr(step.output.summary)}</p>
      {open && (
        <>
          {facts.length > 0 && isCurrent && canRun ? (
            <fieldset className="mt-2 space-y-2">
              <legend className="text-[13px] font-medium text-slate-800">{tr('Save these to the tender details')}</legend>
              {facts.map((f) => (
                <CheckboxField
                  key={f.key}
                  label={`${tr(f.label)}: ${f.display}${f.current && f.current !== f.display ? tr(' (now {0})', f.current) : ''}`}
                  hint={tr('{0}, page {1}: {2}', f.evidence.fileName, f.evidence.page, f.evidence.excerpt)}
                  checked={selected.has(f.key)}
                  onChange={(e) => {
                    const next = new Set(selected);
                    if (e.target.checked) next.add(f.key);
                    else next.delete(f.key);
                    setSelected(next);
                  }}
                />
              ))}
            </fieldset>
          ) : (
            <Findings findings={step.output.findings} />
          )}
          {step.output.questions && step.output.questions.length > 0 && (
            <ol className="mt-3 space-y-2 list-decimal ps-5 text-[13px] text-slate-800">
              {step.output.questions.map((q) => (
                <li key={q.requirementCode}>
                  <div className="flex items-start justify-between gap-2">
                    <span dir="auto">{q.question}</span>
                    <CopyButton text={q.question} />
                  </div>
                </li>
              ))}
            </ol>
          )}
          {step.output.plan && step.output.plan.length > 0 && (
            <ol className="mt-3 space-y-1.5 list-decimal ps-5 text-[13px] text-slate-800">
              {step.output.plan.map((a, idx) => (
                <li key={idx}>
                  {tr(a.text)}
                  <span className="block text-xs text-slate-500">
                    {a.envelope === 'both' ? tr('Both envelopes') : a.envelope === 'technical' ? tr('Technical envelope') : tr('Commercial envelope')}
                    {a.due ? tr(' · before {0}', formatDualDate(a.due, lang)) : ''}
                  </span>
                </li>
              ))}
            </ol>
          )}
          {step.note && <p className="mt-2 text-xs text-slate-500">{tr('Your note:')} {step.note}</p>}
        </>
      )}
      {isCurrent && canRun && (
        <div className="mt-3 space-y-2">
          <TextAreaField
            label={tr('Note (optional)')}
            rows={2}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => onDecide(step.key, 'skip', note, [])}>
              {tr('Skip this step')}
            </Button>
            <Button size="sm" variant="primary" loading={busy} onClick={() => onDecide(step.key, 'accept', note, [...selected])}>
              {facts.length > 0 && selected.size > 0 ? tr('Save {0} and continue', selected.size) : tr('Accept and continue')}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * The bid agent: reads the tender and checks the bid one step at a time. Every step waits for a
 * person to accept or skip it. The agent never edits drafts, prices or exports, and sends nothing.
 */
export function BidAgentPanel({ bidId, canRun }: { bidId: string; canRun: boolean }) {
  const { tr, bi } = useI18n();
  const [run, setRun] = useState<AgentRunView | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/bids/${bidId}/agent`);
      if (!res.ok) {
        setError(tr('The bid agent could not be loaded.'));
        return;
      }
      setRun(((await res.json()) as { run: AgentRunView | null }).run);
      setError(null);
    } catch {
      setError(tr('The bid agent could not be loaded.'));
    } finally {
      setLoaded(true);
    }
  }, [bidId, tr]);

  useEffect(() => {
    void load();
  }, [load]);

  async function call(url: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      });
      const json = (await res.json().catch(() => null)) as { run?: AgentRunView; error?: string } | null;
      if (!res.ok || !json?.run) {
        setError(json?.error ?? tr('The agent could not continue. Try again.'));
        if (res.status === 409) void load();
        return;
      }
      setRun(json.run);
    } catch {
      setError(tr('The agent could not continue. Check your connection and try again.'));
    } finally {
      setBusy(false);
    }
  }

  const inProgress = run?.status === 'in_progress';
  const current = inProgress ? run?.steps.find((s) => s.index === run.currentStep && s.status === 'proposed') : undefined;

  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<Bot className="w-4 h-4" aria-hidden="true" />}
        title={
          <>
            {tr('Bid agent')}
            <ArabicTitle>الوكيل الذكي للعطاء</ArabicTitle>
          </>
        }
        description={tr('Reads the tender and checks both envelopes, one step at a time. You accept or skip each step. It never edits your drafts or prices, and sends nothing.')}
        actions={
          canRun && (
            <Button
              size="sm"
              variant={inProgress ? 'secondary' : 'primary'}
              loading={busy && !run}
              disabled={busy}
              onClick={() => void call(`/api/bids/${bidId}/agent`)}
            >
              {run ? tr('Start again') : tr('Start the agent')}
            </Button>
          )
        }
      />

      {error && <Alert tone="danger">{error}</Alert>}
      {!loaded && <p className="text-sm text-slate-500">{tr('Loading…')}</p>}
      {loaded && !run && (
        <p className="text-sm text-slate-600 text-start">
          {canRun ? tr('Start the agent after you upload the tender pack.') : tr('No agent run yet. A bid owner can start one.')}
        </p>
      )}

      {run && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <Badge tone={run.status === 'completed' ? 'success' : run.status === 'cancelled' ? 'neutral' : 'brand'}>
              {run.status === 'completed' ? tr('Finished') : run.status === 'cancelled' ? tr('Stopped') : tr('Step {0} of {1}', run.currentStep + 1, run.steps.length + run.upcoming.length)}
            </Badge>
            {inProgress && canRun && current && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void call(`/api/bids/${bidId}/agent/${run.id}`, { stepKey: current.key, action: 'cancel' })}>
                {tr('Stop the agent')}
              </Button>
            )}
          </div>
          <ol className="space-y-3">
            {run.steps.map((s) => (
              <StepCard
                key={`${run.id}-${s.key}`}
                step={s}
                isCurrent={current?.key === s.key}
                canRun={canRun}
                busy={busy}
                onDecide={(key, action, note, applyFacts) =>
                  void call(`/api/bids/${bidId}/agent/${run.id}`, { stepKey: key, action, note, applyFacts })
                }
              />
            ))}
            {run.upcoming.map((u) => (
              <li key={u.key} className="rounded-lg border border-dashed border-line p-3 text-start opacity-70">
                <div className="text-sm font-medium text-slate-700">{bi(u.titleEn, u.titleAr)}</div>
                <ArabicTitle>{u.titleAr}</ArabicTitle>
                <p className="text-xs text-slate-500">{u.purpose}</p>
              </li>
            ))}
          </ol>
        </>
      )}
    </Card>
  );
}
