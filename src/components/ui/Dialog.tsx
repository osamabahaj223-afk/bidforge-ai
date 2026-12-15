'use client';

import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { Button } from './Button';
import { cx } from './cx';
import { useI18n } from '@/lib/i18n';

const SIZES = {
  sm: 'max-w-md',
  md: 'max-w-xl',
  lg: 'max-w-3xl',
  xl: 'max-w-5xl',
} as const;

/**
 * Modal built on the native <dialog> element: the browser supplies the focus trap,
 * Escape handling, inert background and focus restoration to the trigger.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  headerExtra,
  bodyClassName,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  size?: keyof typeof SIZES;
  headerExtra?: React.ReactNode;
  bodyClassName?: string;
}) {
  const { tr } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (open) onClose();
      }}
      onClick={(e) => {
        // A click that lands on the <dialog> itself is a click on the backdrop.
        if (e.target === ref.current) onClose();
      }}
      className={cx(
        'm-auto w-[calc(100vw-2rem)] p-0 rounded-card bg-surface text-slate-900 shadow-pop',
        'max-h-[calc(100dvh-2rem)] overflow-hidden open:flex open:flex-col open:animate-fade-in',
        SIZES[size]
      )}
    >
      {open && (
        <>
          <header className="flex items-start justify-between gap-4 px-5 sm:px-6 pt-5 pb-4 border-b border-line">
            <div className="min-w-0">
              <h2 id={titleId} className="text-base font-semibold tracking-tight text-slate-900">
                {title}
              </h2>
              {description && (
                <p id={descId} className="mt-1 text-sm text-slate-600">
                  {description}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {headerExtra}
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                aria-label={tr('Close dialog')}
                onClick={onClose}
                icon={<X className="w-4 h-4" aria-hidden="true" />}
              />
            </div>
          </header>
          <div className={cx('overflow-y-auto px-5 sm:px-6 py-5', bodyClassName)}>{children}</div>
          {footer && (
            <footer className="flex flex-wrap items-center justify-end gap-2 px-5 sm:px-6 py-4 border-t border-line bg-slate-50/70">
              {footer}
            </footer>
          )}
        </>
      )}
    </dialog>
  );
}

/** Confirmation step for destructive or hard-to-undo actions. */
export function ConfirmDialog({
  open,
  onCancel,
  onConfirm,
  title,
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'primary',
  busy = false,
}: {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  title: string;
  children?: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger' | 'success';
  busy?: boolean;
}) {
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button variant={tone} onClick={onConfirm} loading={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm text-slate-700 leading-relaxed space-y-3">{children}</div>
    </Dialog>
  );
}
