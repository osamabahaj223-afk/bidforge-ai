import React from 'react';
import { cx } from './cx';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'link';
type Size = 'sm' | 'md';

const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-brand-600 text-white shadow-card hover:bg-brand-700 active:bg-brand-800 disabled:bg-slate-300 disabled:text-white disabled:shadow-none',
  secondary:
    'bg-surface text-slate-800 border border-line-strong shadow-card hover:bg-slate-50 hover:border-slate-400 active:bg-slate-100 disabled:text-slate-400 disabled:bg-slate-50 disabled:border-line disabled:shadow-none',
  ghost:
    'text-slate-700 hover:bg-slate-200/60 active:bg-slate-200 disabled:text-slate-400 disabled:hover:bg-transparent',
  danger:
    'bg-red-700 text-white shadow-card hover:bg-red-800 active:bg-red-900 disabled:bg-slate-300 disabled:text-white disabled:shadow-none',
  success:
    'bg-emerald-700 text-white shadow-card hover:bg-emerald-800 active:bg-emerald-900 disabled:bg-slate-300 disabled:text-white disabled:shadow-none',
  link: 'text-brand-700 underline underline-offset-2 hover:text-brand-900 disabled:text-slate-400 disabled:no-underline',
};

const SIZES: Record<Size, string> = {
  sm: 'h-8 px-3 text-[13px] gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
};

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cx('animate-spin', className ?? 'w-4 h-4')} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  /** Shows a spinner, sets aria-busy and blocks further clicks. */
  loading?: boolean;
  icon?: React.ReactNode;
  /** Square button with only an icon; always pass an aria-label. */
  iconOnly?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    loading = false,
    icon,
    iconOnly = false,
    className,
    children,
    disabled,
    type,
    ...rest
  },
  ref
) {
  const isLink = variant === 'link';
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        'inline-flex items-center justify-center font-semibold whitespace-nowrap select-none',
        'transition-[background-color,border-color,color,transform,box-shadow] duration-150',
        isLink
          ? 'gap-1 text-[13px]'
          : cx(
              'rounded-control active:translate-y-px',
              SIZES[size],
              iconOnly && (size === 'sm' ? 'w-8 !px-0' : 'w-10 !px-0')
            ),
        VARIANTS[variant],
        className
      )}
      {...rest}
    >
      {loading ? (
        <Spinner className="w-4 h-4 shrink-0" />
      ) : icon ? (
        <span className="shrink-0 inline-flex">{icon}</span>
      ) : null}
      {children}
    </button>
  );
});
