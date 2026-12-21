'use client';

import React, { useEffect, useState } from 'react';
import { Scale } from 'lucide-react';
import type { RegulatorySource, Verification } from '@/lib/regulatory/registry';
import { sourceById } from '@/lib/regulatory/registry';
import { useI18n, type TrFunction } from '@/lib/i18n';
import { Badge } from '../ui/Badge';
import { Card, CardHeader } from '../ui/Card';
import { formatDate, readJson } from '../ui/cx';

type SourceView = Omit<RegulatorySource, 'citedBy'>;
interface ApplicableView {
  source: SourceView;
  reason: 'in_force_on_tender_dates' | 'cited_by_tender' | 'framework_default';
  citation: { fileName: string; page: number; excerpt: string } | null;
}
interface FrameworksView {
  frameworks: Array<'saudi' | 'international'>;
  dates: { announcedOn: string | null; submissionOn: string | null };
  saudi: ApplicableView[];
  international: ApplicableView[];
  warnings: Array<{ code: string; args?: string[] }>;
}

const VERIFICATION_LABEL: Record<Verification, string> = {
  official_text: 'Checked in the official text',
  official_listing: 'Checked on the issuer’s site',
  secondary_only: 'Secondary source only',
  not_checked: 'Not checked yet',
};
const VERIFICATION_TONE: Record<Verification, 'success' | 'brand' | 'warning' | 'neutral'> = {
  official_text: 'success',
  official_listing: 'brand',
  secondary_only: 'warning',
  not_checked: 'neutral',
};

function title(id: string | undefined, lang: 'en' | 'ar'): string {
  const s = id ? sourceById(id) : undefined;
  if (!s) return id ?? '';
  return lang === 'ar' ? s.titleAr : s.titleEn;
}

function warningText(w: { code: string; args?: string[] }, tr: TrFunction, lang: 'en' | 'ar'): string {
  const a = (w.args ?? []).map((id) => title(id, lang));
  switch (w.code) {
    case 'no_framework':
      return tr('Choose the jurisdiction in the project setup before any rules are applied.');
    case 'no_dates':
      return tr('The tender dates are not known, so the law in force today is shown.');
    case 'crosses_law_change':
      return tr('This tender was announced under {0} and closes after {1} takes effect. Check which version the booklet names.', a[0] ?? '', a[1] ?? '');
    case 'secondary_only':
      return tr('{0}: dates or figures come only from a secondary source. Have them reviewed before relying on them.', a[0] ?? '');
    case 'law_date_unconfirmed':
      return tr('The start date of {0} is counted from its publication date; confirm it with the Ministry of Finance.', a[0] ?? '');
    default:
      return '';
  }
}

function SourceList({ items, tr, lang }: { items: ApplicableView[]; tr: TrFunction; lang: 'en' | 'ar' }) {
  if (items.length === 0) return <p className="text-[13px] text-slate-500">{tr('Nothing applies yet.')}</p>;
  return (
    <ul className="divide-y divide-line">
      {items.map(({ source, reason, citation }) => (
        <li key={source.id} className="py-2 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-medium text-slate-900">{lang === 'ar' ? source.titleAr : source.titleEn}</span>
            <Badge tone={VERIFICATION_TONE[source.verification]}>{tr(VERIFICATION_LABEL[source.verification])}</Badge>
            {reason === 'cited_by_tender' && <Badge tone="brand">{tr('Cited by the tender')}</Badge>}
          </div>
          <p className="text-xs text-slate-600 nums">
            {source.reference ? <span dir="ltr">{source.reference}</span> : null}
            {source.effectiveFrom ? ` · ${tr('In force from {0}', formatDate(source.effectiveFrom, lang))}` : ''}
            {source.effectiveTo ? ` · ${tr('In force until {0}', formatDate(source.effectiveTo, lang))}` : ''}
          </p>
          {citation && (
            <p className="text-xs text-slate-500">
              {tr('{0}, page {1}', citation.fileName, citation.page)}: <span dir="auto">“{citation.excerpt}”</span>
            </p>
          )}
          {source.officialUrl && (
            <a className="text-xs text-brand-700 underline" href={source.officialUrl} target="_blank" rel="noopener noreferrer">
              {tr('Official source')}
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * The legal framework(s) for the bid, from the project setup and the tender dates. Saudi and
 * international rules are listed apart and never merged; each instrument says how far it was checked.
 */
export function ApplicableRulesCard({ bidId }: { bidId: string }) {
  const { tr, lang } = useI18n();
  const [data, setData] = useState<FrameworksView | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      const res = await fetch(`/api/bids/${bidId}/frameworks`);
      const out = await readJson(res);
      if (live && res.ok) setData(out as unknown as FrameworksView);
    })();
    return () => {
      live = false;
    };
  }, [bidId]);

  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<Scale className="w-4 h-4" aria-hidden="true" />}
        title={tr('Rules that apply')}
        description={tr('Picked from the jurisdiction in the project setup and the tender dates. Saudi and international rules are kept apart. This is not legal advice.')}
      />
      {data && (
        <div className="space-y-4">
          {data.warnings.length > 0 && (
            <ul className="space-y-1">
              {data.warnings.map((w, i) => (
                <li key={`${w.code}-${i}`} className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-950">
                  {warningText(w, tr, lang)}
                </li>
              ))}
            </ul>
          )}
          {data.frameworks.includes('saudi') && (
            <section className="space-y-1">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">{tr('Saudi Arabia')}</h3>
              <SourceList items={data.saudi} tr={tr} lang={lang} />
            </section>
          )}
          {data.frameworks.includes('international') && (
            <section className="space-y-1">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">{tr('International')}</h3>
              <SourceList items={data.international} tr={tr} lang={lang} />
            </section>
          )}
        </div>
      )}
    </Card>
  );
}
