'use client';

import React, { useRef } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, ChevronLeft, CircleAlert, Eye, Lock, LockOpen, PartyPopper } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { StatusPill } from '../ui/Badge';
import { Button } from '../ui/Button';
import { cx, daysUntil, formatDate } from '../ui/cx';
import type { DocType, StepKey } from './types';
import { DOC_LABEL } from './types';
import type { BidWorkspace } from './useBidWorkspace';
import type { StepInfo } from './workflow';

const LANGUAGE_LABEL: Record<string, string> = { en: 'English', ar: 'Arabic', bilingual: 'Bilingual' };

function GateChip({ ws, docType }: { ws: BidWorkspace; docType: DocType }) {
  const { tr } = useI18n();
  const gate = ws.gate(docType);
  const total = gate.requiredStages.length;
  const done = gate.approvedStages.length;
  const open = gate.canExportFinal;
  return (
    <button
      type="button"
      onClick={() => {
        ws.setDocType(docType);
        ws.setStep('review');
      }}
      className={cx(
        'group flex items-center gap-2.5 rounded-lg border px-3 py-2 text-start transition-colors',
        open ? 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100/70' : 'border-line bg-surface hover:bg-slate-50'
      )}
    >
      {open ? (
        <LockOpen className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
      ) : (
        <Lock className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
      )}
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-slate-900">{tr(DOC_LABEL[docType])}</span>
        <span className={cx('block text-xs nums', open ? 'text-emerald-800' : 'text-slate-500')}>
          {open ? tr('Approved for final export') : total > 0 ? tr('{0} of {1} approvals', done, total) : tr('Not ready for approval')}
        </span>
      </span>
    </button>
  );
}

export function WorkspaceHeader({ ws }: { ws: BidWorkspace }) {
  const { tr, lang } = useI18n();
  const { t } = useI18n();
  const { bid } = ws;
  const days = daysUntil(bid.deadline);
  const closed = bid.status === 'exported' || bid.status === 'archived';
  return (
    <header className="space-y-4">
      <Link
        href="/dashboard"
        className="inline-flex items-center gap-1 text-[13px] font-medium text-slate-600 hover:text-brand-800 rounded"
      >
        <ChevronLeft className="w-4 h-4 rtl:-scale-x-100" aria-hidden="true" />
        {t.nav.dashboard}
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <div className="min-w-0 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 dir="auto" className="text-2xl sm:text-3xl font-semibold tracking-tight text-sheen">
              {bid.title}
            </h1>
            <StatusPill status={bid.status} />
          </div>
          <dl className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-slate-600">
            <div className="flex gap-1.5">
              <dt className="sr-only">{tr('Customer')}</dt>
              <dd dir="auto" className="font-medium text-slate-800">
                {bid.customer_name}
              </dd>
            </div>
            <div className="flex gap-1.5">
              <dt>{tr('Reference')}</dt>
              <dd className="font-mono text-xs text-slate-800 self-center">{bid.opportunity_code}</dd>
            </div>
            <div className="flex gap-1.5">
              <dt>{tr('Deadline')}</dt>
              <dd className="nums">
                <span className="font-medium text-slate-800">{formatDate(bid.deadline, lang)}</span>
                {!closed && days !== null && (
                  <span className={cx('ms-1.5', days <= 7 ? 'text-amber-800 font-medium' : 'text-slate-500')}>
                    {days < 0 ? tr('(passed {0} d ago)', Math.abs(days)) : days === 0 ? tr('(today)') : tr('({0} d left)', days)}
                  </span>
                )}
              </dd>
            </div>
            <div className="flex gap-1.5">
              <dt>{tr('Language')}</dt>
              <dd className="text-slate-800">{tr(LANGUAGE_LABEL[bid.response_language] ?? bid.response_language)}</dd>
            </div>
            <div className="flex gap-1.5">
              <dt>{tr('Currency')}</dt>
              <dd className="text-slate-800">{bid.currency}</dd>
            </div>
          </dl>
        </div>

        <div className="flex flex-wrap items-stretch gap-2">
          <GateChip ws={ws} docType="technical" />
          <GateChip ws={ws} docType="commercial" />
          <Button
            className="self-center"
            onClick={() => ws.loadPreview(ws.docType)}
            loading={ws.pending === `preview-${ws.docType}`}
            disabled={ws.busy}
            icon={<Eye className="w-4 h-4" aria-hidden="true" />}
          >
            {tr('Preview')}
          </Button>
        </div>
      </div>
    </header>
  );
}

export function NextActionBar({ ws }: { ws: BidWorkspace }) {
  const { tr } = useI18n();
  const { next } = ws.workflow;
  const onHere = ws.step === next.step && (!next.docType || next.docType === ws.docType);
  return (
    <section
      aria-label={tr('Next step')}
      className={cx(
        'flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-card border px-4 sm:px-5 py-3.5',
        next.done ? 'border-emerald-200 bg-emerald-50' : 'border-brand-200 bg-brand-50'
      )}
    >
      <div className="flex items-start gap-3 min-w-0">
        <span
          className={cx(
            'mt-0.5 shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-full',
            next.done ? 'bg-success text-on-success' : 'accent-fill shadow-glow'
          )}
        >
          {next.done ? (
            <PartyPopper className="w-4 h-4" aria-hidden="true" />
          ) : (
            <ArrowRight className="w-4 h-4 rtl:-scale-x-100" aria-hidden="true" />
          )}
        </span>
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-600">{next.done ? tr('Ready') : tr('Next step')}</p>
          <p className="text-[15px] font-semibold text-slate-900">{next.title}</p>
          <p className="text-[13px] text-slate-700">{next.detail}</p>
        </div>
      </div>
      {!onHere && (
        <Button
          variant="primary"
          onClick={() => {
            if (next.docType) ws.setDocType(next.docType);
            ws.setStep(next.step);
          }}
        >
          {next.cta}
        </Button>
      )}
    </section>
  );
}

function StepGlyph({ index, state, active }: { index: number; state: StepInfo['state']; active: boolean }) {
  if (state === 'done') {
    return (
      <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-success text-on-success shrink-0">
        <Check className="w-4 h-4" aria-hidden="true" strokeWidth={3} />
      </span>
    );
  }
  if (state === 'attention') {
    return (
      <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-amber-100 text-amber-800 ring-1 ring-inset ring-amber-300 shrink-0">
        <CircleAlert className="w-4 h-4" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span
      className={cx(
        'inline-flex items-center justify-center w-7 h-7 rounded-full text-[13px] font-semibold nums shrink-0 ring-1 ring-inset',
        active ? 'accent-fill ring-transparent shadow-glow' : 'bg-surface text-slate-600 ring-line-strong'
      )}
    >
      {index + 1}
    </span>
  );
}

const STATE_TEXT: Record<StepInfo['state'], string> = {
  done: 'complete',
  attention: 'needs attention',
  todo: 'not started',
};

/** The workflow doubles as the tab list: each step is a tab with its own status. */
export function WorkflowStepper({ ws }: { ws: BidWorkspace }) {
  const { tr } = useI18n();
  const { t } = useI18n();
  const refs = useRef(new Map<StepKey, HTMLButtonElement>());
  const steps = ws.workflow.steps;

  function onKeyDown(e: React.KeyboardEvent) {
    const idx = steps.findIndex((s) => s.key === ws.step);
    const rtl = document.documentElement.dir === 'rtl';
    let nextIdx = -1;
    if (e.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) nextIdx = (idx + 1) % steps.length;
    else if (e.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) nextIdx = (idx - 1 + steps.length) % steps.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = steps.length - 1;
    const target = steps[nextIdx];
    if (!target) return;
    e.preventDefault();
    ws.setStep(target.key);
    refs.current.get(target.key)?.focus();
  }

  return (
    <div
      role="tablist"
      aria-label={tr('Bid workflow')}
      className="flex overflow-x-auto rounded-card border border-line bg-surface shadow-card divide-x divide-line rtl:divide-x-reverse"
    >
      {steps.map((s, i) => {
        const active = ws.step === s.key;
        return (
          <button
            key={s.key}
            ref={(el) => {
              if (el) refs.current.set(s.key, el);
              else refs.current.delete(s.key);
            }}
            role="tab"
            type="button"
            id={`bid-tab-${s.key}`}
            aria-selected={active}
            aria-controls={`bid-panel-${s.key}`}
            tabIndex={active ? 0 : -1}
            onClick={() => ws.setStep(s.key)}
            onKeyDown={onKeyDown}
            className={cx(
              'relative flex-1 min-w-[9.5rem] flex items-center gap-3 px-4 py-3 text-start transition-colors focus-visible:-outline-offset-2',
              active ? 'bg-brand-50/70' : 'hover:bg-slate-50'
            )}
          >
            <StepGlyph index={i} state={s.state} active={active} />
            <span className="min-w-0">
              <span className={cx('block text-sm font-semibold', active ? 'text-brand-900' : 'text-slate-800')}>
                {t.tabs[s.key] ?? s.label}
              </span>
              <span
                className={cx(
                  'block text-xs truncate nums',
                  s.state === 'attention' ? 'text-amber-800' : s.state === 'done' ? 'text-emerald-700' : 'text-slate-500'
                )}
              >
                {s.summary}
                <span className="sr-only">, {tr(STATE_TEXT[s.state] ?? '')}</span>
              </span>
            </span>
            {active && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 bg-linear-to-r from-accent to-accent-2 shadow-glow" />}
          </button>
        );
      })}
    </div>
  );
}

const PHASES: Array<{ key: 'setup' | 'agents' | 'analyse' | 'respond'; steps: StepKey[] }> = [
  { key: 'setup', steps: ['overview', 'intake'] },
  { key: 'agents', steps: ['agents'] },
  { key: 'analyse', steps: ['analysis', 'requirements', 'compliance', 'clarifications', 'epc'] },
  { key: 'respond', steps: ['technical', 'estimate', 'commercial', 'review'] },
];

/** The bid's sections, grouped by phase. Each entry opens its page in the workspace. */
export function WorkflowSidebar({ ws }: { ws: BidWorkspace }) {
  const { tr } = useI18n();
  const { t } = useI18n();
  const byKey = new Map(ws.workflow.steps.map((s) => [s.key, s]));
  return (
    <nav aria-label={tr('Bid sections')} className="edge-lit rounded-card border border-line bg-surface p-2 shadow-card">
      {PHASES.map((phase) => (
        <div key={phase.key} className="py-1.5">
          <p className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t.phases[phase.key]}</p>
          <ul>
            {phase.steps.map((key) => {
              const s = byKey.get(key);
              if (!s) return null;
              const active = ws.step === key;
              return (
                <li key={key}>
                  <button
                    type="button"
                    id={`bid-tab-${key}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => ws.setStep(key)}
                    className={cx(
                      'w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-start transition-colors',
                      active ? 'bg-brand-50 text-brand-900' : 'text-slate-700 hover:bg-slate-50'
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cx(
                        'w-2 h-2 rounded-full shrink-0',
                        s.state === 'done' ? 'bg-emerald-500' : s.state === 'attention' ? 'bg-amber-500' : 'bg-slate-300'
                      )}
                    />
                    <span className="min-w-0 flex-1">
                      <span className={cx('block text-[13px]', active ? 'font-semibold' : 'font-medium')}>{t.tabs[key] ?? s.label}</span>
                      <span className="block text-[11px] text-slate-500 truncate nums">
                        {s.summary}
                        <span className="sr-only">, {tr(STATE_TEXT[s.state] ?? '')}</span>
                      </span>
                    </span>
                    {active && <span aria-hidden="true" className="w-0.5 self-stretch rounded-full bg-linear-to-b from-accent to-accent-2" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function StepPanel({
  ws,
  stepKey,
  children,
}: {
  ws: BidWorkspace;
  stepKey: StepKey;
  children: React.ReactNode;
}) {
  if (ws.step !== stepKey) return null;
  return (
    <div role="region" id={`bid-panel-${stepKey}`} aria-labelledby={`bid-tab-${stepKey}`} className="animate-fade-in">
      {children}
    </div>
  );
}
