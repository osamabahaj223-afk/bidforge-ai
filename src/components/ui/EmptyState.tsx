import React from 'react';
import { cx } from './cx';

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
  compact = false,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={cx(
        'flex flex-col items-center text-center rounded-card border border-dashed border-line-strong bg-surface-sunken/60',
        compact ? 'px-4 py-6' : 'px-6 py-10',
        className
      )}
    >
      {icon && (
        <span className="mb-3 inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-brand-50 ring-1 ring-inset ring-brand-200 text-brand-700 shadow-card">
          {icon}
        </span>
      )}
      <p className="text-sm font-semibold text-slate-900">{title}</p>
      {description && <p className="mt-1 text-[13px] text-slate-600 max-w-[52ch]">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
