import React from 'react';
import { cx, humanize } from './cx';
import { T } from './Translated';

export type Tone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';

const TONES: Record<Tone, string> = {
  neutral: 'bg-slate-100 text-slate-700 ring-slate-200',
  brand: 'bg-brand-50 text-brand-800 ring-brand-200',
  success: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  warning: 'bg-amber-50 text-amber-900 ring-amber-200',
  danger: 'bg-red-50 text-red-800 ring-red-200',
};

const DOTS: Record<Tone, string> = {
  neutral: 'bg-slate-400',
  brand: 'bg-brand-500',
  success: 'bg-emerald-500',
  warning: 'bg-amber-500',
  danger: 'bg-red-500',
};

export function Badge({
  tone = 'neutral',
  dot = false,
  className,
  children,
  title,
}: {
  tone?: Tone;
  dot?: boolean;
  className?: string;
  children: React.ReactNode;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap',
        TONES[tone],
        className
      )}
    >
      {dot && <span className={cx('w-1.5 h-1.5 rounded-full shrink-0', DOTS[tone])} aria-hidden="true" />}
      {children}
    </span>
  );
}

const STATUS_TONES: Record<string, Tone> = {
  // bids
  draft: 'neutral',
  intake: 'neutral',
  in_progress: 'brand',
  drafting: 'brand',
  in_review: 'brand',
  review: 'brand',
  approved: 'success',
  exported: 'success',
  rejected: 'danger',
  changes_requested: 'warning',
  // knowledge / templates / profiles
  enabled: 'success',
  retired: 'neutral',
  pending: 'warning',
  open: 'warning',
  closed: 'neutral',
  completed: 'success',
  blocked_legal_hold: 'danger',
  archived: 'neutral',
  processing: 'brand',
  uploaded: 'neutral',
  // requirements
  unreviewed: 'warning',
  compliant: 'success',
  partial: 'warning',
  exception: 'danger',
  clarification: 'brand',
  not_applicable: 'neutral',
  // files
  clean: 'success',
  parsed: 'success',
  failed: 'danger',
  infected: 'danger',
  quarantined: 'danger',
};

/** A status value from the API rendered as a readable, colour-coded pill (never colour alone: the label carries it). */
export function StatusPill({ status, className }: { status: string | null | undefined; className?: string }) {
  const key = String(status ?? '').toLowerCase();
  return (
    <Badge tone={STATUS_TONES[key] ?? 'neutral'} dot className={className}>
      <T contextKey={`status.${key}`}>{humanize(key) || 'Unknown'}</T>
    </Badge>
  );
}
