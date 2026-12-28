import React from 'react';
import { cx } from './cx';

export function Card({
  as: Tag = 'section',
  className,
  children,
  padded = true,
  ...rest
}: {
  as?: 'section' | 'div' | 'article' | 'aside';
  className?: string;
  children: React.ReactNode;
  padded?: boolean;
} & Omit<React.HTMLAttributes<HTMLElement>, 'className' | 'children'>) {
  const Component = Tag as React.ElementType;
  return (
    <Component
      className={cx('edge-lit bg-surface surface-grad rounded-card border border-line shadow-card', padded && 'p-5 sm:p-6', className)}
      {...rest}
    >
      {children}
    </Component>
  );
}

export function CardHeader({
  title,
  description,
  actions,
  icon,
  as: Heading = 'h2',
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  icon?: React.ReactNode;
  as?: 'h2' | 'h3';
  className?: string;
}) {
  return (
    <div className={cx('flex flex-wrap items-start justify-between gap-x-4 gap-y-3', className)}>
      <div className="flex items-start gap-3 min-w-0">
        {icon && (
          <span className="mt-0.5 shrink-0 inline-flex items-center justify-center w-9 h-9 rounded-xl bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200">
            {icon}
          </span>
        )}
        <div className="min-w-0">
          <Heading className="text-base font-semibold text-slate-900 tracking-tight">{title}</Heading>
          {description && <p className="mt-1 text-sm text-slate-600 max-w-[70ch]">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
