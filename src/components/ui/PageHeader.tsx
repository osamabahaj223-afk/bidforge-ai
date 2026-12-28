import React from 'react';
import { cx } from './cx';

/**
 * The top of a page: a small label (usually the area or the workspace), the page title, one line
 * on what the page is for, and the page's main actions on the far side. Every signed-in page uses
 * it, so titles sit in the same place and size across the app.
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  icon,
  className,
  children,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** A small icon tile beside the title. */
  icon?: React.ReactNode;
  className?: string;
  /** Extra content under the description, such as figures or filters. */
  children?: React.ReactNode;
}) {
  return (
    <header className={cx('flex flex-wrap items-end justify-between gap-x-6 gap-y-4', className)}>
      <div className="flex items-start gap-4 min-w-0">
        {icon && (
          <span className="hidden sm:inline-flex mt-1 shrink-0 items-center justify-center w-12 h-12 rounded-2xl bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200 shadow-card">
            {icon}
          </span>
        )}
        <div className="min-w-0">
          {eyebrow && (
            <p dir="auto" className="eyebrow">
              {eyebrow}
            </p>
          )}
          <h1 className="mt-1 text-[1.75rem] sm:text-[2.125rem] leading-tight font-semibold text-slate-950">{title}</h1>
          {description && <p className="mt-2 text-sm text-slate-600 max-w-[70ch]">{description}</p>}
          {children}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
