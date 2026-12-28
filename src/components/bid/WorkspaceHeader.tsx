'use client';

import React, { useRef } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, ChevronLeft, CircleAlert, Eye, Lock, LockOpen, PartyPopper } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { StatusPill } from '../ui/Badge';
import { Button } from '../ui/Button';
import { cx, daysUntil, formatDate } from '../ui/cx';
import { formatHijri } from '@/lib/saudi-tender/dates';
import { formatCount } from '@/lib/i18n/translate';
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
        'group flex min-w-0 items-center gap-2.5 rounded-lg border px-3 py-2 text-start transition-colors',
        open ? 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100/70' : 'border-line bg-surface hover:bg-slate-50'
      )}
    >
      {open ? (
        <LockOpen className="w-4 h-4 text-emerald-700 shrink-0 max-sm:hidden" aria-hidden="true" />
      ) : (
        <Lock className="w-4 h-4 text-slate-400 shrink-0 max-sm:hidden" aria-hidden="true" />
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

/** The deadline's calendar day in Riyadh, as YYYY-MM-DD, for the Hijri date under the seal. */
function riyadhDay(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/**
 * Deadline seal: the bid's submission deadline as a framed stamp, with the days left in large
 * figures and the Gregorian and Umm al-Qura dates under it.
 */
function DeadlineSeal({ deadline, closed }: { deadline: string; closed: boolean }) {
  const { tr, lang } = useI18n();
  const days = daysUntil(deadline);
  const hijri = formatHijri(riyadhDay(deadline), lang);
  const tone = closed
    ? 'text-slate-500'
    : days === null
      ? 'text-slate-600'
      : days < 0
        ? 'text-red-600'
        : days <= 7
          ? 'text-amber-600'
          : 'text-brand-600';
  const big = closed || days === null ? '—' : days < 0 ? formatCount(Math.abs(days), lang) : days === 0 ? tr('Today') : formatCount(days, lang);
  const caption = closed
    ? tr('Bid closed')
    : days === null
      ? tr('No deadline')
      : days < 0
        ? tr('{0, plural, one {day} other {days}} past the deadline', Math.abs(days))
        : days === 0
          ? tr('Submission closes today')
          : tr('{0, plural, one {day} other {days}} to submit', days);
  return (
    <div className={cx('deadline-seal shrink-0 w-full sm:w-60 bg-surface/60 px-4 py-2.5 sm:py-3 max-sm:flex max-sm:items-center max-sm:justify-between max-sm:gap-3', tone)} role="group" aria-label={tr('Submission deadline')}>
      <div className="min-w-0">
      <p className="text-xs font-medium text-slate-600">{tr('Submission deadline')}</p>
      <p className="mt-1 flex items-baseline gap-2">
        <span className="text-3xl sm:text-4xl font-semibold leading-none nums tracking-tight">{big}</span>
        {caption && days !== 0 && <span className="text-[13px] font-medium text-slate-700">{caption}</span>}
      </p>
      </div>
      <div className="shrink-0 max-sm:text-end sm:mt-2">
        <p className="text-[13px] text-slate-800 nums">{formatDate(deadline, lang)}</p>
        {hijri && <p className="text-xs text-slate-500 nums">{hijri}</p>}
      </div>
    </div>
  );
}

export function WorkspaceHeader({ ws }: { ws: BidWorkspace }) {
  const { tr } = useI18n();
  const { t } = useI18n();
  const { bid } = ws;
  const closed = bid.status === 'exported' || bid.status === 'archived';
  return (
    <header className="space-y-3">
      <Link
        href="/tenders"
        className="inline-flex min-h-8 items-center gap-1 text-[13px] font-medium text-slate-600 hover:text-brand-700 rounded"
      >
        <ChevronLeft className="w-4 h-4 rtl:-scale-x-100" aria-hidden="true" />
        {t.nav.tenders}
      </Link>

      <div className="edge-lit surface-grad relative overflow-hidden rounded-card border border-line bg-surface shadow-card">
        <span aria-hidden="true" className="pointer-events-none absolute -top-24 -end-24 w-72 h-72 rounded-full bg-brand-300/15 blur-3xl" />
      <div className="relative flex flex-col gap-4 sm:gap-6 sm:flex-row sm:items-start sm:justify-between p-4 sm:p-6">
        <div className="min-w-0 max-w-3xl space-y-2 sm:space-y-3">
          <p dir="auto" className="text-sm font-medium text-slate-700">
            {bid.customer_name}
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 dir="auto" className="text-xl sm:text-[2rem] sm:leading-tight font-semibold text-slate-950">
              {bid.title}
            </h1>
            <StatusPill status={bid.status} />
          </div>
          <dl className="flex flex-wrap gap-2 text-[13px]">
            <div className="rounded-lg border border-line bg-surface-sunken px-2.5 py-1.5">
              <dt className="text-[11px] text-slate-500">{tr('Reference')}</dt>
              <dd className="font-mono text-xs text-slate-900 mt-0.5">{bid.opportunity_code}</dd>
            </div>
            <div className="rounded-lg border border-line bg-surface-sunken px-2.5 py-1.5">
              <dt className="text-[11px] text-slate-500">{tr('Language')}</dt>
              <dd className="text-slate-900">{tr(LANGUAGE_LABEL[bid.response_language] ?? bid.response_language)}</dd>
            </div>
            <div className="rounded-lg border border-line bg-surface-sunken px-2.5 py-1.5">
              <dt className="text-[11px] text-slate-500">{tr('Currency')}</dt>
              <dd className="text-slate-900">{bid.currency}</dd>
            </div>
          </dl>
        </div>
        <DeadlineSeal deadline={bid.deadline} closed={closed} />
      </div>

      <div className="relative grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:flex sm:flex-wrap items-stretch gap-2 border-t border-line bg-surface-sunken/50 px-4 sm:px-6 py-3">
        <GateChip ws={ws} docType="technical" />
        <GateChip ws={ws} docType="commercial" />
        <Button
          className="self-center"
          onClick={() => ws.loadPreview(ws.docType)}
          loading={ws.pending === `preview-${ws.docType}`}
          disabled={ws.busy || (ws.docType === 'commercial' && !ws.can.seePrices)}
          icon={<Eye className="w-4 h-4" aria-hidden="true" />}
        >
          <span className="max-sm:sr-only">{tr('Preview')}</span>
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
        'flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-card border border-s-4 px-4 sm:px-5 py-3 sm:py-4',
        next.done ? 'border-emerald-200 border-s-emerald-500 bg-emerald-50' : 'border-line border-s-brand-500 bg-surface'
      )}
    >
      <div className="flex items-start gap-3 min-w-0">
        <span
          className={cx(
            'mt-0.5 shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-full',
            next.done ? 'bg-success text-on-success' : 'bg-brand-100 text-brand-700 ring-1 ring-inset ring-brand-300'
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
          <p className="text-[13px] text-slate-700 max-sm:hidden">{next.detail}</p>
        </div>
      </div>
      {!onHere && (
        <Button
          variant="primary"
          className="max-sm:w-full"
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
  const { lang } = useI18n();
  if (state === 'done') {
    return (
      <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 ring-1 ring-inset ring-emerald-300 shrink-0">
        <Check className="w-3.5 h-3.5" aria-hidden="true" strokeWidth={3} />
      </span>
    );
  }
  if (state === 'attention') {
    return (
      <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-100 text-amber-700 ring-1 ring-inset ring-amber-300 shrink-0">
        <CircleAlert className="w-3.5 h-3.5" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span
      className={cx(
        'inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-semibold nums shrink-0 ring-1 ring-inset',
        active ? 'bg-brand-100 text-brand-700 ring-brand-400' : 'bg-surface text-slate-500 ring-line-strong'
      )}
    >
      {formatCount(index + 1, lang)}
    </span>
  );
}

const STATE_TEXT: Record<StepInfo['state'], string> = {
  done: 'complete',
  attention: 'needs attention',
  todo: 'not started',
};

/**
 * Small screens: the steps as a row of chips that scrolls sideways. Each chip shows the full step
 * name and a status dot; the open step's summary is written out under the row.
 */
export function WorkflowStepper({ ws }: { ws: BidWorkspace }) {
  const { tr } = useI18n();
  const { t } = useI18n();
  const refs = useRef(new Map<StepKey, HTMLButtonElement>());
  const steps = ws.workflow.steps;
  const current = steps.find((s) => s.key === ws.step);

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
    <div className="space-y-2">
      <div role="tablist" aria-label={tr('Bid workflow')} className="relative -mx-4 px-4 flex gap-2 overflow-x-auto pb-1 snap-x">
        {steps.map((s, i) => {
          const active = ws.step === s.key;
          return (
            <button
              key={s.key}
              ref={(el) => {
                if (el) {
                  refs.current.set(s.key, el);
                  if (active) el.scrollIntoView?.({ block: 'nearest', inline: 'center' });
                } else refs.current.delete(s.key);
              }}
              role="tab"
              type="button"
              id={`bid-chip-${s.key}`}
              aria-selected={active}
              aria-controls={`bid-panel-${s.key}`}
              tabIndex={active ? 0 : -1}
              onClick={() => ws.setStep(s.key)}
              onKeyDown={onKeyDown}
              className={cx(
                'snap-start shrink-0 inline-flex items-center gap-2 h-10 ps-2 pe-3.5 rounded-full border text-[13px] font-medium transition-colors',
                active ? 'border-brand-500 bg-brand-50 text-brand-800' : 'border-line bg-surface text-slate-700 hover:border-line-strong'
              )}
            >
              <StepGlyph index={i} state={s.state} active={active} />
              <span className="whitespace-nowrap">{t.tabs[s.key] ?? s.label}</span>
              <span className="sr-only">, {tr(STATE_TEXT[s.state] ?? '')}</span>
            </button>
          );
        })}
      </div>
      {current && (
        <p
          className={cx(
            'text-xs nums',
            current.state === 'attention' ? 'text-amber-700' : current.state === 'done' ? 'text-emerald-700' : 'text-slate-500'
          )}
        >
          {current.summary}
        </p>
      )}
    </div>
  );
}

const PHASES: Array<{ key: 'setup' | 'agents' | 'analyse' | 'respond'; steps: StepKey[] }> = [
  { key: 'setup', steps: ['overview', 'intake'] },
  { key: 'agents', steps: ['agents'] },
  { key: 'analyse', steps: ['analysis', 'requirements', 'compliance', 'clarifications', 'epc'] },
  { key: 'respond', steps: ['technical', 'estimate', 'commercial', 'review'] },
];

/**
 * Large screens: the bid's steps in a rail, grouped by phase and numbered in order. A thin line
 * joins the numbers so the rail reads as one sequence; each step shows its status and a summary.
 */
export function WorkflowSidebar({ ws }: { ws: BidWorkspace }) {
  const { tr } = useI18n();
  const { t } = useI18n();
  const steps = ws.workflow.steps;
  const byKey = new Map(steps.map((s, i) => [s.key, { s, i }]));
  return (
    <nav aria-label={tr('Bid sections')} className="rounded-card border border-line bg-surface surface-grad p-2 shadow-card">
      {PHASES.map((phase) => (
        <div key={phase.key} className="py-1.5">
          <p className="px-2.5 pb-1.5 pt-1 text-xs font-medium text-slate-500">{t.phases[phase.key]}</p>
          <ul>
            {phase.steps.map((key) => {
              const entry = byKey.get(key);
              if (!entry) return null;
              const { s, i } = entry;
              const active = ws.step === key;
              return (
                <li key={key}>
                  <button
                    type="button"
                    id={`bid-tab-${key}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => ws.setStep(key)}
                    className={cx(
                      'relative w-full flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-start transition-colors',
                      active ? 'bg-brand-50 text-slate-950' : 'text-slate-700 hover:bg-slate-50'
                    )}
                  >
                    {active && <span aria-hidden="true" className="absolute inset-y-1.5 start-0 w-0.5 rounded-full bg-brand-500" />}
                    <StepGlyph index={i} state={s.state} active={active} />
                    <span className="min-w-0 flex-1">
                      <span className={cx('block text-[13px] leading-5', active ? 'font-semibold' : 'font-medium')}>{t.tabs[key] ?? s.label}</span>
                      <span
                        className={cx(
                          'block text-xs nums',
                          s.state === 'attention' ? 'text-amber-700' : s.state === 'done' ? 'text-emerald-700' : 'text-slate-500'
                        )}
                      >
                        {s.summary}
                        <span className="sr-only">, {tr(STATE_TEXT[s.state] ?? '')}</span>
                      </span>
                    </span>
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
