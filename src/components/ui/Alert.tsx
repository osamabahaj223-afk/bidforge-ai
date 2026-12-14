import React from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { cx } from './cx';

export type AlertTone = 'info' | 'success' | 'warning' | 'danger';

const STYLES: Record<
  AlertTone,
  { box: string; icon: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  info: { box: 'bg-brand-50 border-brand-200 text-brand-950', icon: 'text-brand-600', Icon: Info },
  success: { box: 'bg-emerald-50 border-emerald-200 text-emerald-950', icon: 'text-emerald-600', Icon: CheckCircle2 },
  warning: { box: 'bg-amber-50 border-amber-200 text-amber-950', icon: 'text-amber-600', Icon: AlertTriangle },
  danger: { box: 'bg-red-50 border-red-200 text-red-950', icon: 'text-red-600', Icon: XCircle },
};

/** Inline message. Errors are announced immediately (role="alert"); the rest politely. */
export function Alert({
  tone = 'info',
  title,
  children,
  action,
  className,
}: {
  tone?: AlertTone;
  title?: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  const { box, icon, Icon } = STYLES[tone];
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cx('flex items-start gap-3 rounded-lg border px-3.5 py-3 text-sm', box, className)}
    >
      <Icon className={cx('w-4 h-4 mt-0.5 shrink-0', icon)} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className={cx(title ? 'mt-0.5' : '', 'text-[13px] leading-relaxed')}>{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
