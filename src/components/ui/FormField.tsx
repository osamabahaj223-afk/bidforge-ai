'use client';

import React, { useId } from 'react';
import { cx } from './cx';

export const controlClass =
  'block w-full rounded-control border border-line-strong bg-slate-50 px-3 text-sm text-slate-900 shadow-card ' +
  'placeholder:text-slate-400 transition-[border-color,box-shadow] duration-150 ' +
  'hover:border-brand-400 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/20 ' +
  'disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed ' +
  'aria-[invalid=true]:border-red-600 aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-red-600/20';

interface FieldChrome {
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: string | null;
  /** Visually hide the label (still read by screen readers), e.g. inside dense table rows. */
  hideLabel?: boolean;
  wrapperClassName?: string;
}

function FieldShell({
  id,
  label,
  hint,
  error,
  hideLabel,
  required,
  wrapperClassName,
  children,
}: FieldChrome & { id: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div className={cx('min-w-0', wrapperClassName)}>
      <label
        htmlFor={id}
        className={cx('block text-[13px] font-medium text-slate-800 mb-1.5', hideLabel && 'sr-only')}
      >
        {label}
        {required && (
          <span className="text-red-700 ms-0.5" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-slate-500">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-xs font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

function describedBy(id: string, hint: React.ReactNode, error?: string | null): string | undefined {
  if (error) return `${id}-error`;
  if (hint) return `${id}-hint`;
  return undefined;
}

export type TextFieldProps = FieldChrome & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'className'> & {
  inputClassName?: string;
};

export const TextField = React.forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { label, hint, error, hideLabel, wrapperClassName, inputClassName, id, ...rest },
  ref
) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  return (
    <FieldShell
      id={fieldId}
      label={label}
      hint={hint}
      error={error}
      hideLabel={hideLabel}
      required={rest.required}
      wrapperClassName={wrapperClassName}
    >
      <input
        ref={ref}
        id={fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fieldId, hint, error)}
        className={cx(controlClass, 'h-10', inputClassName)}
        {...rest}
      />
    </FieldShell>
  );
});

export type SelectFieldProps = FieldChrome & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'className'> & {
  inputClassName?: string;
};

export function SelectField({
  label,
  hint,
  error,
  hideLabel,
  wrapperClassName,
  inputClassName,
  id,
  children,
  ...rest
}: SelectFieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  return (
    <FieldShell
      id={fieldId}
      label={label}
      hint={hint}
      error={error}
      hideLabel={hideLabel}
      required={rest.required}
      wrapperClassName={wrapperClassName}
    >
      <select
        id={fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fieldId, hint, error)}
        className={cx(controlClass, 'h-10 pe-8', inputClassName)}
        {...rest}
      >
        {children}
      </select>
    </FieldShell>
  );
}

export type TextAreaFieldProps = FieldChrome & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'className'> & {
  inputClassName?: string;
};

export function TextAreaField({
  label,
  hint,
  error,
  hideLabel,
  wrapperClassName,
  inputClassName,
  id,
  ...rest
}: TextAreaFieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  return (
    <FieldShell
      id={fieldId}
      label={label}
      hint={hint}
      error={error}
      hideLabel={hideLabel}
      required={rest.required}
      wrapperClassName={wrapperClassName}
    >
      <textarea
        id={fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fieldId, hint, error)}
        className={cx(controlClass, 'py-2 leading-relaxed', inputClassName)}
        {...rest}
      />
    </FieldShell>
  );
}

export function CheckboxField({
  label,
  hint,
  id,
  className,
  ...rest
}: {
  label: React.ReactNode;
  hint?: React.ReactNode;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  return (
    <div className={cx('flex items-start gap-2.5', className)}>
      <input
        id={fieldId}
        type="checkbox"
        aria-describedby={hint ? `${fieldId}-hint` : undefined}
        className="mt-0.5 h-4 w-4 shrink-0 rounded border-line-strong accent-brand-600"
        {...rest}
      />
      <div className="min-w-0">
        <label htmlFor={fieldId} className="text-sm font-medium text-slate-800">
          {label}
        </label>
        {hint && (
          <p id={`${fieldId}-hint`} className="text-xs text-slate-500 mt-0.5">
            {hint}
          </p>
        )}
      </div>
    </div>
  );
}
