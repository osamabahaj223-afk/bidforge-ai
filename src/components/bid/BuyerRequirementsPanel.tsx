'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Building2 } from 'lucide-react';
import type { SectorRequirementView } from '@/lib/bid-sector/requirements';
import type { BuyerChoice } from '@/lib/bid-sector/sectors';
import { Badge } from '../ui/Badge';
import { Card, CardHeader } from '../ui/Card';
import { readJson } from '../ui/cx';
import { useI18n } from '@/lib/i18n';

interface Payload {
  buyer: BuyerChoice;
  labelEn: string;
  labelAr: string;
  descriptionEn: string;
  descriptionAr: string;
  channelEn: string | null;
  channelAr: string | null;
  items: SectorRequirementView[];
  disclaimer: string;
}

const LEVEL_TEXT: Record<SectorRequirementView['level'], string> = {
  required: 'Buyer rule',
  usually: 'Usually asked',
  if_asked: 'If the tender asks',
};

/**
 * What a private or oil and gas buyer usually asks for, on top of the tender's own list, with where
 * the tender mentions each item. Government bids show nothing here: their list is the submission
 * checklist. `buyerKey` changes when the buyer type is saved, so the list reloads.
 */
export function BuyerRequirementsPanel({ bidId, buyerKey }: { bidId: string; buyerKey: string }) {
  const { tr, lang } = useI18n();
  const [data, setData] = useState<Payload | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/bids/${bidId}/buyer-requirements`);
      if (!res.ok) return;
      setData((await readJson(res)) as unknown as Payload);
    } catch {
      // A helper panel; the page works without it.
    }
  }, [bidId]);

  useEffect(() => {
    void load();
  }, [load, buyerKey]);

  if (!data || data.buyer.sector === 'government' || data.items.length === 0) return null;
  const ar = lang === 'ar';
  const mentioned = data.items.filter((i) => i.mention).length;

  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<Building2 className="w-4 h-4" aria-hidden="true" />}
        title={tr('What {0} usually asks for', ar ? data.labelAr : data.labelEn)}
        description={ar ? data.descriptionAr : data.descriptionEn}
      />
      {(data.channelEn || mentioned > 0) && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          {data.channelEn && <span>{tr('Offers go through: {0}', ar ? (data.channelAr ?? data.channelEn) : data.channelEn)}</span>}
          {mentioned > 0 && <Badge tone="warning">{tr('{0, plural, one {# item is} other {# items are}} mentioned in the tender', mentioned)}</Badge>}
        </div>
      )}
      <ul className="space-y-3">
        {data.items.map((item) => (
          <li key={item.key} className="rounded-md border border-line px-3 py-2.5 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span dir="auto" className="text-[13px] font-medium text-slate-800">
                {ar ? item.titleAr : item.titleEn}
              </span>
              <Badge tone={item.level === 'required' ? 'brand' : 'neutral'}>{tr(LEVEL_TEXT[item.level])}</Badge>
              {item.verification === 'requires_authorized_review' && <Badge tone="warning">{tr('Requires authorized review')}</Badge>}
            </div>
            <p dir="auto" className="text-xs text-slate-600">
              {ar ? item.guidanceAr : item.guidanceEn}
            </p>
            {item.mention && (
              <p dir="auto" className="text-xs text-amber-800">
                {tr('The tender mentions it: {0}, page {1}', item.mention.fileName, item.mention.page)} · “{item.mention.excerpt}”
              </p>
            )}
            {item.sources.length > 0 && (
              <p className="text-[11px] text-slate-500">
                {tr('Source:')}{' '}
                {item.sources.map((s, i) => (
                  <React.Fragment key={s.citation}>
                    {i > 0 && '; '}
                    {s.url ? (
                      <a href={s.url} target="_blank" rel="noopener noreferrer" className="underline">
                        {s.publisher}
                      </a>
                    ) : (
                      s.publisher
                    )}
                  </React.Fragment>
                ))}
              </p>
            )}
            {item.sources.length === 0 && <p className="text-[11px] text-slate-500">{tr('Source: common practice; check the tender documents.')}</p>}
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-slate-500">{tr(data.disclaimer)}</p>
    </Card>
  );
}
