'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { LayoutList } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';
import { apiErrorText, readJson } from '../ui/cx';
import type { BidWorkspace } from './useBidWorkspace';
import { useI18n } from '@/lib/i18n';
import { BUYER_SECTORS, SECTOR_INFO, type BuyerSector, type OilGasBuyer } from '@/lib/bid-sector/sectors';

type StructureKey = 'government' | 'aramco' | 'private' | 'oil_gas';
const STRUCTURES: readonly StructureKey[] = ['government', 'aramco', 'private', 'oil_gas'];

interface Entry {
  key: string;
  titleEn: string;
  titleAr: string;
  level: 'required' | 'if_applicable' | 'generated';
  present: boolean;
}

interface StructureResponse {
  structure: StructureKey;
  suggested: StructureKey;
  entries: Entry[];
  extraEmpty: number;
  extraWritten: number;
  buyer: { sector: BuyerSector; oilGasBuyer: OilGasBuyer | null };
  buyerStructure: StructureKey;
}

/**
 * Offers the Saudi government, Saudi Aramco, private company or oil and gas format for the open document. A person picks missing sections
 * to add, or makes the whole document follow the format. Written text is never removed. For the
 * technical document it also writes the six-step responses to the requirements.
 */
export function ProposalStructurePanel({ ws, sectionCount }: { ws: BidWorkspace; sectionCount: number }) {
  const { tr, lang } = useI18n();
  const toast = useToast();
  const [structure, setStructure] = useState<StructureKey | null>(null);
  const [data, setData] = useState<StructureResponse | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState<'add' | 'apply' | 'responses' | 'type' | null>(null);
  const [pendingType, setPendingType] = useState<BuyerSector | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const q = new URLSearchParams({ documentType: ws.docType });
      if (structure) q.set('structure', structure);
      const res = await fetch(`/api/bids/${ws.bidId}/sections/structure?${q.toString()}`);
      if (!res.ok) return;
      const out = (await readJson(res)) as unknown as StructureResponse;
      setData(out);
    } catch {
      // A helper panel; the page works without it.
    }
  }, [ws.bidId, ws.docType, structure]);

  useEffect(() => {
    void load();
  }, [load, sectionCount]);

  const missing = data ? data.entries.filter((e) => !e.present) : [];
  useEffect(() => {
    // Required sections start ticked; "if it applies" ones wait for a person to pick them.
    setPicked(new Set(missing.filter((e) => e.level === 'required').map((e) => e.key)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  if (!data || !ws.can.draftEdit) return null;

  const toggle = (key: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const add = async () => {
    if (picked.size === 0) return;
    setSaving('add');
    try {
      const res = await fetch(`/api/bids/${ws.bidId}/sections/structure`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentType: ws.docType, structure: data.structure, keys: [...picked] }),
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
      setSaving(null);
    }
  };

  const apply = async () => {
    setSaving('apply');
    try {
      const res = await fetch(`/api/bids/${ws.bidId}/sections/structure`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentType: ws.docType, structure: data.structure }),
      });
      const out = await readJson(res);
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t apply the format.')));
        return;
      }
      toast.success(tr('The document now follows the {0} format.', structureName(data.structure)));
      await ws.refresh();
      await load();
    } catch {
      toast.error(tr('We couldn’t apply the format.'));
    } finally {
      setSaving(null);
    }
  };

  const writeResponses = async () => {
    setSaving('responses');
    try {
      const res = await fetch(`/api/bids/${ws.bidId}/sections/requirement-responses`, { method: 'POST' });
      const out = await readJson(res);
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t write the requirement responses.')));
        return;
      }
      const markers = typeof out.openMarkers === 'number' ? out.openMarkers : 0;
      toast.success(tr('Requirement responses written. {0} points need confirmation or evidence.', markers));
      await ws.refresh();
      await load();
    } catch {
      toast.error(tr('We couldn’t write the requirement responses.'));
    } finally {
      setSaving(null);
    }
  };

  /**
   * Changes the bid's buyer type (the same field as Buyer type in Tender details). With `switchSections`,
   * both proposals then follow the format for that buyer: missing sections are added, empty ones outside
   * the format are removed, and written sections are kept at the end.
   */
  const changeType = async (sector: BuyerSector, switchSections: boolean) => {
    setSaving('type');
    try {
      const res = await fetch(`/api/bids/${ws.bidId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          buyerSector: sector,
          oilGasBuyer: sector === 'oil_gas' ? (data.buyer.oilGasBuyer ?? 'saudi_aramco') : null,
        }),
      });
      if (!res.ok) {
        toast.error(apiErrorText(await readJson(res), tr('We couldn’t change the bid type.')));
        return;
      }
      const typeName = lang === 'ar' ? SECTOR_INFO[sector].titleAr : SECTOR_INFO[sector].titleEn;
      if (switchSections) {
        const view = await fetch(`/api/bids/${ws.bidId}/sections/structure?documentType=${ws.docType}`);
        const next = view.ok ? ((await readJson(view)) as unknown as StructureResponse).buyerStructure : null;
        if (next) {
          for (const documentType of ['technical', 'commercial'] as const) {
            const put = await fetch(`/api/bids/${ws.bidId}/sections/structure`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ documentType, structure: next }),
            });
            if (!put.ok) {
              toast.error(apiErrorText(await readJson(put), tr('We couldn’t apply the format.')));
              break;
            }
          }
          setStructure(next);
          toast.success(tr('Bid type changed to {0}. Both proposals now follow the {1} format.', typeName, structureName(next)));
        }
      } else {
        setStructure(null);
        toast.success(tr('Bid type changed to {0}. Your sections stay as they are.', typeName));
      }
      setPendingType(null);
      setOpen(true);
      await ws.refresh();
      await load();
    } catch {
      toast.error(tr('We couldn’t change the bid type.'));
    } finally {
      setSaving(null);
    }
  };

  const structureName = (s: StructureKey) =>
    s === 'aramco' ? tr('Saudi Aramco') : s === 'private' ? tr('Private company') : s === 'oil_gas' ? tr('Other oil and gas') : tr('Saudi government');

  const sectorName = (k: BuyerSector) => (lang === 'ar' ? SECTOR_INFO[k].titleAr : SECTOR_INFO[k].titleEn);

  return (
    <>
    <div className="border-t border-line px-4 py-2.5 space-y-2">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={tr('Bid type')}>
        <span className="text-[13px] font-medium text-slate-800">{tr('Bid type')}</span>
        {BUYER_SECTORS.map((k) => (
          <Button
            key={k}
            size="sm"
            variant={data.buyer.sector === k ? 'primary' : 'secondary'}
            aria-pressed={data.buyer.sector === k}
            disabled={!ws.can.editBid || saving !== null || ws.busy}
            onClick={() => (data.buyer.sector === k ? setPendingType(null) : setPendingType(k))}
          >
            {sectorName(k)}
          </Button>
        ))}
      </div>
      {!ws.can.editBid && (
        <p className="text-[11px] text-slate-500">{tr('Only a bid owner or an admin can change the bid type.')}</p>
      )}
      {pendingType && (
        <div role="alertdialog" aria-label={tr('Change the bid type')} className="rounded-md border border-line bg-slate-50 px-2.5 py-2 space-y-2">
          <p className="text-xs text-slate-700">
            {tr('Change this bid to {0}? The checks, the suggested sections and what the AI writer is told follow the new type. You can also switch both proposals to its format now: missing sections are added, empty sections outside it are removed, and written sections stay at the end.', sectorName(pendingType))}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void changeType(pendingType, true)} loading={saving === 'type'} disabled={saving !== null}>
              {tr('Change and switch sections')}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void changeType(pendingType, false)} disabled={saving !== null}>
              {tr('Change the type only')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPendingType(null)} disabled={saving !== null}>
              {tr('Cancel')}
            </Button>
          </div>
        </div>
      )}
    </div>
    <details className="group border-t border-line" open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary className="flex items-center justify-between gap-2 px-4 py-2.5 list-none [&::-webkit-details-marker]:hidden hover:bg-slate-50 cursor-pointer">
        <span className="flex items-center gap-2 text-[13px] font-medium text-slate-800">
          <LayoutList className="w-4 h-4 text-slate-500" aria-hidden="true" />
          {tr('Proposal structure: {0}', structureName(data.structure))}
        </span>
        <span className="text-xs text-slate-500 nums whitespace-nowrap">{tr('{0} not added', missing.length)}</span>
      </summary>
      <div className="px-3 pb-3 space-y-2">
        <div className="flex flex-wrap items-center gap-2 px-1" role="group" aria-label={tr('Structure')}>
          {STRUCTURES.map((s) => (
            <Button
              key={s}
              size="sm"
              variant={data.structure === s ? 'primary' : 'secondary'}
              aria-pressed={data.structure === s}
              onClick={() => setStructure(s)}
            >
              {structureName(s)}
            </Button>
          ))}
          <span className="text-[11px] text-slate-500">{tr('Suggested for this buyer: {0}', structureName(data.suggested))}</span>
        </div>
        <div className="rounded-md border border-line px-2.5 py-2 space-y-1.5">
          <p className="text-xs text-slate-600">
            {tr('Use this format for the whole document: its sections come first, in its order and with its headings. Empty sections outside it are removed ({0}); written ones stay at the end ({1}).', data.extraEmpty, data.extraWritten)}
          </p>
          <Button size="sm" variant="secondary" onClick={() => void apply()} disabled={saving !== null || ws.busy} loading={saving === 'apply'}>
            {tr('Use this format')}
          </Button>
        </div>
        {missing.length > 0 ? (
          <>
            <p className="text-xs text-slate-600 px-1">
              {tr('Pick the sections to add. Sections you already have, and their text, stay as they are.')}
            </p>
            <ul className="space-y-1 max-h-72 overflow-y-auto">
              {missing.map((m) => {
                const id = `struct-sec-${m.key}`;
                return (
                  <li key={m.key} className="flex items-start gap-2 rounded-md px-1.5 py-1.5 hover:bg-slate-50">
                    <input id={id} type="checkbox" className="mt-1 shrink-0" checked={picked.has(m.key)} onChange={() => toggle(m.key)} />
                    <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
                      <span dir="auto" className="block text-[13px] font-medium text-slate-800">
                        {lang === 'ar' ? m.titleAr : m.titleEn}
                      </span>
                      <span dir="auto" className="block text-xs text-slate-500">
                        {lang === 'ar' ? m.titleEn : m.titleAr}
                      </span>
                      <span className="flex flex-wrap items-center gap-1 mt-0.5">
                        <Badge tone={m.level === 'required' ? 'brand' : 'neutral'}>
                          {m.level === 'required' ? tr('Standard') : tr('If it applies')}
                        </Badge>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            <p className="text-[11px] text-slate-500 px-1">
              {tr('The cover page, document control and table of contents are made with the document. The tender’s own instructions decide the final structure.')}
            </p>
            <Button size="sm" onClick={() => void add()} disabled={saving !== null || ws.busy || picked.size === 0} loading={saving === 'add'}>
              {tr('Add {0, plural, one {# section} other {# sections}}', picked.size)}
            </Button>
          </>
        ) : (
          <p className="text-xs text-slate-600 px-1">{tr('This document has every section of the structure.')}</p>
        )}
        {ws.docType === 'technical' && (
          <div className="border-t border-line pt-2 px-1 space-y-1.5">
            <p className="text-xs text-slate-600">
              {tr('Write a response to each technical requirement in six steps: requirement, understanding, proposed solution, implementation, evidence and acceptance. Anything we can’t confirm is marked for you to fill in.')}
            </p>
            <Button size="sm" variant="secondary" onClick={() => void writeResponses()} disabled={saving !== null || ws.busy} loading={saving === 'responses'}>
              {tr('Write requirement responses')}
            </Button>
          </div>
        )}
      </div>
    </details>
    </>
  );
}
