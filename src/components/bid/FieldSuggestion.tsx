'use client';

import React from 'react';
import { WandSparkles } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';

/**
 * One suggestion shown under the field it is for. It is never saved by itself: "Use" saves it through the
 * field's normal update, "Edit first" puts it in the field for the person to change, "Dismiss" drops it.
 */
export function FieldSuggestion({
  text,
  generator,
  replaces,
  busy,
  onUse,
  onEdit,
  onDismiss,
  useLabel,
  className,
}: {
  text: string;
  /** Overrides the "Use" button label, for example when the text is added after what is there. */
  useLabel?: string;
  generator: 'model' | 'rules';
  /** The field already has the person's text; using the suggestion replaces it. */
  replaces?: boolean;
  busy?: boolean;
  onUse: () => void;
  onEdit?: () => void;
  onDismiss: () => void;
  className?: string;
}) {
  const { tr } = useI18n();
  return (
    <div
      role="status"
      className={cx('mt-1.5 rounded-md border border-dashed border-brand-300 bg-brand-50/60 px-2.5 py-2 text-[13px] space-y-1.5', className)}
    >
      <p className="flex items-center gap-1.5 text-xs font-medium text-brand-900">
        <WandSparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        {generator === 'model' ? tr('AI suggestion, not saved') : tr('Suggestion from the tender, not saved')}
      </p>
      <p dir="auto" className="text-slate-800 leading-relaxed break-words whitespace-pre-line">
        {text}
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant="secondary" disabled={busy} onClick={onUse}>
          {useLabel ?? (replaces ? tr('Replace with this') : tr('Use'))}
        </Button>
        {onEdit && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={onEdit}>
            {tr('Edit first')}
          </Button>
        )}
        <Button size="sm" variant="ghost" disabled={busy} onClick={onDismiss}>
          {tr('Dismiss')}
        </Button>
      </div>
    </div>
  );
}

/** What the suggestion could not fill, and where it came from, in plain words. */
export function SuggestionFootnote({
  missing,
  sources,
  className,
}: {
  missing: string[];
  sources: Array<{ label: string }>;
  className?: string;
}) {
  const { tr } = useI18n();
  if (missing.length === 0 && sources.length === 0) return null;
  return (
    <div className={cx('rounded-md border border-line bg-slate-50 px-2.5 py-2 text-xs text-slate-700 space-y-1', className)}>
      {sources.length > 0 && <p dir="auto">{tr('Sources: {0}', sources.map((s) => s.label).join(' · '))}</p>}
      {missing.length > 0 && (
        <div>
          <p className="font-semibold text-slate-800">{tr('Still needed from you')}</p>
          <ul className="list-disc ps-4">
            {missing.map((m) => (
              <li key={m} dir="auto">
                {m}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
