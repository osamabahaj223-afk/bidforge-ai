'use client';

import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { CheckCircle2, X, XCircle } from 'lucide-react';
import { cx } from './cx';
import { useI18n } from '@/lib/i18n';

interface ToastItem {
  id: number;
  tone: 'success' | 'error';
  text: string;
}

interface ToastApi {
  success: (text: string) => void;
  error: (text: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const SUCCESS_TIMEOUT_MS = 6000;

/**
 * Feedback for actions. Success messages dismiss themselves; errors stay until the
 * person closes them so a failure is never missed.
 */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const { tr } = useI18n();
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (tone: ToastItem['tone'], text: string) => {
      const id = nextId.current++;
      setItems((prev) => [...prev.slice(-3), { id, tone, text }]);
      if (tone === 'success') {
        window.setTimeout(() => dismiss(id), SUCCESS_TIMEOUT_MS);
      }
    },
    [dismiss]
  );

  const api = useMemo<ToastApi>(
    () => ({
      success: (text) => push('success', text),
      error: (text) => push('error', text),
    }),
    [push]
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        className="fixed z-50 bottom-[calc(5rem+env(safe-area-inset-bottom))] inset-x-4 sm:inset-x-auto sm:end-6 lg:bottom-6 sm:w-[26rem] flex flex-col gap-2 pointer-events-none"
        aria-live="polite"
        aria-relevant="additions"
      >
        {items.map((t) => (
          <div
            key={t.id}
            role={t.tone === 'error' ? 'alert' : 'status'}
            className={cx(
              'pointer-events-auto flex items-start gap-3 rounded-xl border bg-surface px-4 py-3 shadow-raised animate-toast-in',
              t.tone === 'error' ? 'border-red-200' : 'border-line'
            )}
          >
            {t.tone === 'error' ? (
              <XCircle className="w-5 h-5 shrink-0 text-red-600 mt-px" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600 mt-px" aria-hidden="true" />
            )}
            <p dir="auto" className="flex-1 min-w-0 text-sm text-slate-800 leading-snug break-words">
              {t.text}
            </p>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label={tr('Dismiss message')}
              className="shrink-0 -me-1 p-1 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used inside <ToastProvider>');
  }
  return ctx;
}
