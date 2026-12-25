'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, FileSpreadsheet, Plus, RefreshCw, ShieldAlert } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { Alert } from '../ui/Alert';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { controlClass } from '../ui/FormField';

interface BoqItem {
  id: string;
  itemNumber: string;
  section: string;
  description: string;
  unit: string;
  originalQuantity: string;
  revisedQuantity: string;
  unitRate: string;
  totalAmount: string;
  reviewStatus: string;
}

interface BoqValidation {
  id: string;
  boqItemId: string | null;
  issueType: string;
  severity: 'info' | 'warning' | 'error';
  message: string;
}

interface Obligation {
  id: string;
  obligationType: string;
  title: string;
  description: string;
  sourceLocation: string;
  mandatory: boolean;
  convertedToBoqItemId: string | null;
}

interface BoqPayload {
  revision: { id: string; versionNumber: number; title: string; currency: string } | null;
  items: BoqItem[];
  validations: BoqValidation[];
  obligations: Obligation[];
}

export function NormalizedBoqPanel({
  bidId,
  currency,
  disabled,
  showPrices = true,
}: {
  bidId: string;
  currency: string;
  disabled: boolean;
  showPrices?: boolean;
}) {
  const { tr } = useI18n();
  const { lang, t } = useI18n();
  const [data, setData] = useState<BoqPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newDesc, setNewDesc] = useState('');
  const [newQty, setNewQty] = useState('1');
  const [newRate, setNewRate] = useState('0');

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/bids/${bidId}/boq`);
      if (!res.ok) return;
      const json = (await res.json()) as BoqPayload;
      setData(json);
    } catch {
      // ignore transient load error
    }
  }, [bidId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function extractBoq() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/bids/${bidId}/boq`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? tr('BOQ extraction failed'));
      } else if (json.normalized) {
        setData(json.normalized);
      } else {
        await load();
      }
    } catch {
      setError(tr('Network error while extracting BOQ'));
    } finally {
      setBusy(false);
    }
  }

  async function patchBoq(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/bids/${bidId}/boq`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? tr('Failed to update BOQ'));
      } else {
        setData(json);
      }
    } catch {
      setError(tr('Network error while updating BOQ'));
    } finally {
      setBusy(false);
    }
  }

  async function handleAddItem(e: React.FormEvent) {
    e.preventDefault();
    if (!newDesc.trim()) return;
    await patchBoq({
      action: 'add_item',
      description: newDesc.trim(),
      revisedQuantity: newQty || '1',
      unitRate: newRate || '0',
    });
    setNewDesc('');
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title={t.boq.title}
          description={
            data?.revision
              ? tr('{0} · {1} items · {2}', data.revision.title, data.items.length, data.revision.currency)
              : undefined
          }
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {!disabled && (
                <Button variant="secondary" size="sm" onClick={() => void extractBoq()} loading={busy}>
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t.boq.extractBoq}</span>
                </Button>
              )}
              {!disabled && data?.revision && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void patchBoq({ action: 'validate', revisionId: data.revision!.id })}
                  disabled={busy}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t.boq.validateBoq}</span>
                </Button>
              )}
              {showPrices && <a
                href={`/api/bids/${bidId}/boq/export-xlsx?lang=${lang}&internal=true`}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-line-strong bg-surface text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                <span>{t.boq.exportXlsx}</span>
              </a>}
            </div>
          }
        />

        {error && (
          <Alert tone="danger" className="mb-4">
            {error}
          </Alert>
        )}

        {data?.validations && data.validations.length > 0 ? (
          <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50/70 p-3 space-y-1.5">
            <p className="text-xs font-semibold text-amber-900 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t.boq.validationFindings} ({data.validations.length})</span>
            </p>
            <ul className="space-y-1 text-xs text-amber-900">
              {data.validations.slice(0, 8).map((v) => (
                <li key={v.id}>
                  <span className="font-medium uppercase me-1">[{v.severity}]</span>
                  {v.message}
                </li>
              ))}
            </ul>
          </div>
        ) : data?.revision ? (
          <p className="text-xs text-emerald-700 mb-3">{t.boq.noValidationIssues}</p>
        ) : null}

        {data?.items && data.items.length > 0 ? (
          <div className="overflow-x-auto border border-line rounded-lg">
            <table className="w-full text-xs text-start border-collapse">
              <thead className="bg-slate-50 border-b border-line text-slate-600">
                <tr>
                  <th className="py-2 px-3 text-start">{t.boq.itemNumber}</th>
                  <th className="py-2 px-3 text-start">{t.boq.section}</th>
                  <th className="py-2 px-3 text-start">{t.boq.description}</th>
                  <th className="py-2 px-3 text-start">{t.boq.unit}</th>
                  <th className="py-2 px-3 text-end">{t.boq.revisedQty}</th>
                  <th className="py-2 px-3 text-end">{t.boq.unitRate} ({currency})</th>
                  <th className="py-2 px-3 text-end">{t.boq.totalAmount}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/60">
                    <td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap">{item.itemNumber}</td>
                    <td className="py-2 px-3 text-slate-600">{item.section}</td>
                    <td className="py-2 px-3 max-w-xs">{item.description}</td>
                    <td className="py-2 px-3 whitespace-nowrap">{item.unit}</td>
                    <td className="py-2 px-3 text-end nums">
                      {disabled ? (
                        item.revisedQuantity
                      ) : (
                        <input
                          type="text"
                          defaultValue={item.revisedQuantity}
                          aria-label={`${t.boq.revisedQty} ${item.itemNumber}`}
                          onBlur={(e) => {
                            if (e.target.value !== item.revisedQuantity) {
                              void patchBoq({
                                action: 'update_item',
                                itemId: item.id,
                                revisedQuantity: e.target.value,
                              });
                            }
                          }}
                          className={`${controlClass} h-7 w-20 text-end text-xs nums`}
                        />
                      )}
                    </td>
                    <td className="py-2 px-3 text-end nums">
                      {disabled ? (
                        showPrices ? item.unitRate : '—'
                      ) : (
                        <input
                          type="text"
                          defaultValue={item.unitRate}
                          aria-label={`${t.boq.unitRate} ${item.itemNumber}`}
                          onBlur={(e) => {
                            if (e.target.value !== item.unitRate) {
                              void patchBoq({
                                action: 'update_item',
                                itemId: item.id,
                                unitRate: e.target.value,
                              });
                            }
                          }}
                          className={`${controlClass} h-7 w-24 text-end text-xs nums`}
                        />
                      )}
                    </td>
                    <td className="py-2 px-3 text-end font-semibold nums">{showPrices ? item.totalAmount : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-slate-500">{t.boq.noBoqItems}</p>
        )}

        {!disabled && (
          <form onSubmit={handleAddItem} className="mt-4 flex flex-wrap items-end gap-2 pt-3 border-t border-line">
            <div className="flex-1 min-w-[200px]">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">{t.boq.description}</label>
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder={t.boq.addBoqItem}
                className={`${controlClass} h-8 text-xs`}
              />
            </div>
            <div className="w-24">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">{t.boq.revisedQty}</label>
              <input
                type="text"
                value={newQty}
                onChange={(e) => setNewQty(e.target.value)}
                className={`${controlClass} h-8 text-xs nums`}
              />
            </div>
            <div className="w-28">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">{t.boq.unitRate}</label>
              <input
                type="text"
                value={newRate}
                onChange={(e) => setNewRate(e.target.value)}
                className={`${controlClass} h-8 text-xs nums`}
              />
            </div>
            <Button type="submit" size="sm" variant="secondary" disabled={busy || !newDesc.trim()}>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t.boq.addBoqItem}</span>
            </Button>
          </form>
        )}
      </Card>

      <Card>
        <CardHeader title={t.boq.obligationsTitle} description={t.boq.obligationsHint} />
        {data?.obligations && data.obligations.length > 0 ? (
          <ul className="divide-y divide-line">
            {data.obligations.map((ob) => (
              <li key={ob.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 mb-0.5">
                    <Badge tone="neutral">{ob.obligationType.replace(/_/g, ' ')}</Badge>
                    <span className="font-medium text-slate-900 truncate">{ob.title}</span>
                  </div>
                  <p className="text-slate-500 truncate">{ob.sourceLocation}</p>
                </div>
                {ob.convertedToBoqItemId ? (
                  <Badge tone="success">{t.boq.converted}</Badge>
                ) : !disabled ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void patchBoq({ action: 'convert_obligation', obligationId: ob.id })}
                  >
                    {t.boq.convertToCostItem}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-slate-500">{t.boq.noObligations}</p>
        )}
      </Card>
    </div>
  );
}
