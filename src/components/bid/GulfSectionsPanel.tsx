'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ListPlus } from 'lucide-react';
import { Badge, type Tone } from '../ui/Badge';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';
import { apiErrorText, readJson } from '../ui/cx';
import type { BidWorkspace } from './useBidWorkspace';
import { useI18n } from '@/lib/i18n';
import type { SectionLevel } from '@/lib/gulf-tender/proposal-sections';

interface MissingSection {
  key: string;
  titleEn: string;
  titleAr: string;
  guidance: string;
  level: SectionLevel;
  verification: 'confirmed' | 'requires_authorized_review';
  sources: Array<{ citation: string; publisher: string; url?: string; official: boolean }>;
  suggested: boolean;
}

interface StandardResponse {
  country: { code: string; nameEn: string; nameAr: string };
  technical: MissingSection[];
  commercial: MissingSection[];
  disclaimer: string;
}

type Tr = (key: string, ...args: Array<string | number>) => string;

const LEVEL_LABEL: Record<SectionLevel, (tr: Tr) => string> = {
  mandatory: (tr) => tr('Required by law'),
  expected: (tr) => tr('Standard'),
  if_applicable: (tr) => tr('If it applies'),
  practice: (tr) => tr('Common practice'),
};

const LEVEL_TONE: Record<SectionLevel, Tone> = {
  mandatory: 'danger',
  expected: 'brand',
  if_applicable: 'neutral',
  practice: 'neutral',
};

/**
 * Offers the standard Gulf sections the open document does not have yet. Adding only appends;
 * sections already there, and their text, are never changed.
 */
export function GulfSectionsPanel({ ws, sectionCount }: { ws: BidWorkspace; sectionCount: number }) {
  const { tr, lang } = useI18n();
  const toast = useToast();
  const [data, setData] = useState<StandardResponse | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/bids/${ws.bidId}/sections/gulf-standard`);
      if (!res.ok) return;
      const out = (await readJson(res)) as unknown as StandardResponse;
      setData(out);
    } catch {
      // The panel is a helper; the rest of the page works without it.
    }
  }, [ws.bidId]);

  // Reload when the document or its section count changes.
  useEffect(() => {
    void load();
  }, [load, ws.docType, sectionCount]);

  const missing = data ? data[ws.docType] : [];
  useEffect(() => {
    setPicked(new Set(missing.filter((m) => m.suggested).map((m) => m.key)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, ws.docType]);

  // Saudi bids follow the government or Aramco format, offered in its own panel.
  if (!data || data.country.code === 'SA' || missing.length === 0 || !ws.can.draftEdit) return null;

  const country = lang === 'ar' ? data.country.nameAr : data.country.nameEn;
  const toggle = (key: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const add = async () => {
    if (picked.size === 0) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/bids/${ws.bidId}/sections/gulf-standard`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentType: ws.docType, keys: [...picked] }),
      });
      const out = await readJson(res);
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t add the sections.')));
        return;
      }
      const added = Array.isArray(out.added) ? out.added.length : 0;
      toast.success(tr('{0, plural, one {# section} other {# sections}} added.', added));
      await ws.refresh();
      await load();
    } catch {
      toast.error(tr('We couldn’t add the sections.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <details className="group border-t border-line">
      <summary className="flex items-center justify-between gap-2 px-4 py-2.5 list-none [&::-webkit-details-marker]:hidden hover:bg-slate-50 cursor-pointer">
        <span className="flex items-center gap-2 text-[13px] font-medium text-slate-800">
          <ListPlus className="w-4 h-4 text-slate-500" aria-hidden="true" />
          {tr('Standard sections for {0}', country)}
        </span>
        <span className="text-xs text-slate-500 nums whitespace-nowrap">{tr('{0} not added', missing.length)}</span>
      </summary>
      <div className="px-3 pb-3 space-y-2">
        <p className="text-xs text-slate-600 px-1">
          {tr('Pick the sections to add. Sections you already have, and their text, stay as they are.')}
        </p>
        <ul className="space-y-1 max-h-72 overflow-y-auto">
          {missing.map((m) => {
            const id = `gulf-sec-${m.key}`;
            const official = m.sources.find((s) => s.official);
            const shown = official ?? m.sources[0];
            return (
              <li key={m.key} className="flex items-start gap-2 rounded-md px-1.5 py-1.5 hover:bg-slate-50">
                <input
                  id={id}
                  type="checkbox"
                  className="mt-1 shrink-0"
                  checked={picked.has(m.key)}
                  onChange={() => toggle(m.key)}
                />
                <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
                  <span dir="auto" className="block text-[13px] font-medium text-slate-800">
                    {lang === 'ar' ? m.titleAr : m.titleEn}
                  </span>
                  <span dir="auto" className="block text-xs text-slate-500">
                    {lang === 'ar' ? m.titleEn : m.titleAr}
                  </span>
                  <span className="flex flex-wrap items-center gap-1 mt-0.5">
                    <Badge tone={LEVEL_TONE[m.level]}>{LEVEL_LABEL[m.level](tr)}</Badge>
                    {m.verification === 'requires_authorized_review' && (
                      <Badge tone="warning" title={tr('Based on a secondary source or common practice. Check the tender documents.')}>
                        {tr('Check the tender')}
                      </Badge>
                    )}
                  </span>
                  {shown && (
                    <span className="block text-[11px] text-slate-500 mt-0.5" dir="ltr">
                      {shown.citation}
                      {shown.official ? '' : ` (${tr('secondary source')})`}
                    </span>
                  )}
                </label>
              </li>
            );
          })}
        </ul>
        <p className="text-[11px] text-slate-500 px-1">
          {tr('Lists come from Gulf procurement laws, official tender booklets and common practice. The tender’s own instructions decide what your offer must contain.')}
        </p>
        <Button size="sm" onClick={() => void add()} disabled={saving || ws.busy || picked.size === 0} loading={saving}>
          {tr('Add {0, plural, one {# section} other {# sections}}', picked.size)}
        </Button>
      </div>
    </details>
  );
}
