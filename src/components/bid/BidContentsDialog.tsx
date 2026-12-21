'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ListTree } from 'lucide-react';
import { Alert } from '../ui/Alert';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { useI18n } from '@/lib/i18n';
import type { SectionLevel } from '@/lib/gulf-tender/proposal-sections';

interface Heading {
  num: string;
  titleEn: string;
  titleAr: string;
}

interface Entry extends Heading {
  key: string;
  children: Heading[];
  optional?: boolean;
  included?: boolean;
  level?: SectionLevel;
}

interface Payload {
  language: 'en' | 'ar' | 'bilingual';
  country: { code: string; nameEn: string; nameAr: string };
  bid: { technical: Entry[]; commercial: Entry[] };
  standard: { technical: Entry[]; commercial: Entry[] };
  note: string;
}

type Doc = 'technical' | 'commercial';
type View = 'bid' | 'standard';

const DOC_TITLES: Record<Doc, { en: string; ar: string }> = {
  technical: { en: 'Technical offer', ar: 'العرض الفني' },
  commercial: { en: 'Financial offer', ar: 'العرض المالي' },
};

function ContentsTable({ entries, view }: { entries: Entry[]; view: View }) {
  const { tr } = useI18n();
  if (entries.length === 0) return <p className="text-sm text-slate-500">{tr('This offer has no sections yet.')}</p>;
  return (
    <table className="w-full text-[13px] border-collapse">
      <caption className="sr-only">{tr('Table of contents in English and Arabic')}</caption>
      <thead>
        <tr className="text-xs text-slate-500">
          <th scope="col" className="w-12 py-1.5 text-start font-medium">#</th>
          <th scope="col" className="py-1.5 text-start font-medium">English</th>
          <th scope="col" className="py-1.5 text-end font-medium" lang="ar" dir="rtl">
            العربية
          </th>
        </tr>
      </thead>
      <tbody>
        {entries.map((e) => (
          <React.Fragment key={e.key}>
            <tr className="border-t border-line align-top">
              <td className="py-2 font-semibold text-slate-900 nums">{e.num}</td>
              <td className="py-2 pe-3 font-semibold text-slate-900">
                {e.titleEn}
                {view === 'standard' && e.included === false && (
                  <Badge tone="neutral" className="ms-2">
                    {tr('Add if the tender asks')}
                  </Badge>
                )}
                {view === 'bid' && e.optional && (
                  <Badge tone="neutral" className="ms-2">
                    {tr('Optional')}
                  </Badge>
                )}
              </td>
              <td className="py-2 font-semibold text-slate-900 text-end" lang="ar" dir="rtl">
                <span className="nums">{e.num}</span> {e.titleAr}
              </td>
            </tr>
            {e.children.map((c) => (
              <tr key={c.num} className="align-top">
                <td className="py-0.5 ps-3 text-slate-500 nums">{c.num}</td>
                <td className="py-0.5 pe-3 text-slate-700">{c.titleEn}</td>
                <td className="py-0.5 text-slate-700 text-end" lang="ar" dir="rtl">
                  <span className="nums">{c.num}</span> {c.titleAr}
                </td>
              </tr>
            ))}
          </React.Fragment>
        ))}
      </tbody>
    </table>
  );
}

/**
 * The offer's table of contents side by side in English and Arabic, for this bid and for the full
 * standard technical and financial offer of the bid's country.
 */
export function BidContentsDialog({ bidId }: { bidId: string }) {
  const { tr, bi } = useI18n();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [doc, setDoc] = useState<Doc>('technical');
  const [view, setView] = useState<View>('standard');

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/bids/${bidId}/table-of-contents`);
      if (!res.ok) {
        setError(tr('The table of contents could not be loaded.'));
        return;
      }
      setData((await res.json()) as Payload);
      setError(null);
    } catch {
      setError(tr('The table of contents could not be loaded.'));
    }
  }, [bidId, tr]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const entries = data ? data[view][doc] : [];

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => setOpen(true)}
        icon={<ListTree className="w-4 h-4" aria-hidden="true" />}
        data-testid="bid-contents-open"
      >
        {tr('Contents in Arabic and English')}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={tr('Table of contents')}
        description={tr('The sections of the offer and their sub-headings in English and Arabic, numbered as they are submitted.')}
        size="lg"
        footer={<Button onClick={() => setOpen(false)}>{tr('Close')}</Button>}
      >
        {error && <Alert tone="danger">{error}</Alert>}
        {!data ? (
          <p className="text-sm text-slate-500">{tr('Loading the table of contents…')}</p>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {(['technical', 'commercial'] as Doc[]).map((d) => (
                <Button key={d} size="sm" variant={doc === d ? 'primary' : 'secondary'} aria-pressed={doc === d} onClick={() => setDoc(d)}>
                  {bi(DOC_TITLES[d].en, DOC_TITLES[d].ar)}
                </Button>
              ))}
              <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
              <Button size="sm" variant={view === 'standard' ? 'primary' : 'secondary'} aria-pressed={view === 'standard'} onClick={() => setView('standard')}>
                {tr('Full standard contents')}
              </Button>
              <Button size="sm" variant={view === 'bid' ? 'primary' : 'secondary'} aria-pressed={view === 'bid'} onClick={() => setView('bid')}>
                {tr('This bid')}
              </Button>
            </div>
            <p className="text-xs text-slate-600">
              {view === 'standard'
                ? tr('Standard contents for {0}. Sections marked “Add if the tender asks” are added from the list of standard sections.', bi(data.country.nameEn, data.country.nameAr))
                : tr('The sections this bid has now, in export order.')}
            </p>
            <ContentsTable entries={entries} view={view} />
            <Alert tone="info">{tr(data.note)}</Alert>
          </div>
        )}
      </Dialog>
    </>
  );
}
