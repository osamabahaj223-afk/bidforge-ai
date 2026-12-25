'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Building2, TrendingUp } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { controlClass } from '../ui/FormField';

interface ScenarioRow {
  targetGrossMarginPct: string;
  equivalentMarkupPct: string;
  sellingPriceExclVat: string;
  grossProfit: string;
  vatAmount: string;
  sellingPriceInclVat: string;
}

interface ScenariosPayload {
  currency: string;
  breakdown: {
    materials: string;
    labour: string;
    equipment: string;
    subcontractors: string;
    logistics: string;
    directCost: string;
    overheads: string;
    contingency: string;
    riskAllowance: string;
    totalCost: string;
  };
  scenarios: ScenarioRow[];
}

interface Supplier {
  id: string;
  name: string;
  category: string;
}

interface Quote {
  id: string;
  supplier_name: string;
  quote_reference: string;
  currency: string;
  quantity: string;
  unit_price: string;
  total_price: string;
  lead_time_days: number;
  selected_for_pricing: number | boolean;
}

export function CommercialScenariosPanel({
  bidId,
  currency,
  disabled,
}: {
  bidId: string;
  currency: string;
  disabled: boolean;
}) {
  const { tr } = useI18n();
  const { t } = useI18n();
  const [scenarios, setScenarios] = useState<ScenariosPayload | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [supName, setSupName] = useState('');
  const [selectedSupId, setSelectedSupId] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [qty, setQty] = useState('1');
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [scRes, supRes, qRes] = await Promise.all([
        fetch(`/api/bids/${bidId}/scenarios`),
        fetch('/api/suppliers'),
        fetch(`/api/bids/${bidId}/quotes`),
      ]);
      if (scRes.ok) setScenarios(await scRes.json());
      if (supRes.ok) {
        const sj = (await supRes.json()) as { suppliers: Supplier[] };
        setSuppliers(sj.suppliers ?? []);
        if (!selectedSupId && sj.suppliers?.[0]) setSelectedSupId(sj.suppliers[0].id);
      }
      if (qRes.ok) {
        const qj = (await qRes.json()) as { quotes: Quote[] };
        setQuotes(qj.quotes ?? []);
      }
    } catch {
      // ignore
    }
  }, [bidId, selectedSupId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleAddSupplier(e: React.FormEvent) {
    e.preventDefault();
    if (!supName.trim()) return;
    setBusy(true);
    try {
      const res = await fetch('/api/suppliers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: supName.trim() }),
      });
      if (res.ok) {
        setSupName('');
        await loadAll();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleAddQuote(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSupId || !unitPrice.trim()) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/quotes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          supplierId: selectedSupId,
          quantity: qty || '1',
          unitPrice: unitPrice.trim(),
          currency,
        }),
      });
      if (res.ok) {
        setUnitPrice('');
        await loadAll();
      }
    } finally {
      setBusy(false);
    }
  }

  async function selectQuote(quoteId: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/quotes`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quoteId, applyToBoqItem: true }),
      });
      if (res.ok) await loadAll();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card className="space-y-4">
        <CardHeader
          icon={<TrendingUp className="w-4 h-4" aria-hidden="true" />}
          title={t.phase2.scenariosTitle}
          description={t.phase2.scenariosSubtitle}
        />

        {scenarios && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
              <div className="rounded-md border border-line p-2.5">
                <span className="text-slate-500 block">{tr('Direct Cost')}</span>
                <span className="font-semibold nums">{scenarios.breakdown.directCost} {currency}</span>
              </div>
              <div className="rounded-md border border-line p-2.5">
                <span className="text-slate-500 block">{tr('Materials')}</span>
                <span className="font-semibold nums">{scenarios.breakdown.materials}</span>
              </div>
              <div className="rounded-md border border-line p-2.5">
                <span className="text-slate-500 block">{tr('Labour')}</span>
                <span className="font-semibold nums">{scenarios.breakdown.labour}</span>
              </div>
              <div className="rounded-md border border-line p-2.5">
                <span className="text-slate-500 block">{tr('Subcontractors')}</span>
                <span className="font-semibold nums">{scenarios.breakdown.subcontractors}</span>
              </div>
              <div className="rounded-md border border-line p-2.5 bg-slate-50">
                <span className="text-slate-600 block">{tr('Total Cost')}</span>
                <span className="font-semibold nums">{scenarios.breakdown.totalCost} {currency}</span>
              </div>
            </div>

            <div className="overflow-x-auto border border-line rounded-lg">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-slate-50 border-b border-line text-slate-600">
                  <tr>
                    <th className="py-2 px-3 text-start">{tr('Target Margin %')}</th>
                    <th className="py-2 px-3 text-end">{tr('Markup %')}</th>
                    <th className="py-2 px-3 text-end">{tr('Selling Excl. VAT')}</th>
                    <th className="py-2 px-3 text-end">{tr('Gross Profit')}</th>
                    <th className="py-2 px-3 text-end">{tr('VAT (15%)')}</th>
                    <th className="py-2 px-3 text-end">{tr('Total Incl. VAT')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {scenarios.scenarios.map((s) => (
                    <tr key={s.targetGrossMarginPct}>
                      <td className="py-2 px-3 font-semibold nums">{s.targetGrossMarginPct}%</td>
                      <td className="py-2 px-3 text-end nums">{s.equivalentMarkupPct}%</td>
                      <td className="py-2 px-3 text-end nums">{s.sellingPriceExclVat}</td>
                      <td className="py-2 px-3 text-end nums">{s.grossProfit}</td>
                      <td className="py-2 px-3 text-end nums">{s.vatAmount}</td>
                      <td className="py-2 px-3 text-end font-semibold nums">{s.sellingPriceInclVat}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      <Card className="space-y-4">
        <CardHeader
          icon={<Building2 className="w-4 h-4" aria-hidden="true" />}
          title={t.phase2.suppliersTitle}
          description={t.phase2.suppliersSubtitle}
        />

        {!disabled && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-3 border-b border-line">
            <form onSubmit={handleAddSupplier} className="flex items-end gap-2">
              <div className="flex-1">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">{t.phase2.addSupplier}</label>
                <input
                  type="text"
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  placeholder={tr('Vendor name')}
                  className={`${controlClass} h-8 text-xs`}
                />
              </div>
              <Button type="submit" size="sm" variant="secondary" disabled={busy || !supName.trim()}>
                {t.phase2.addSupplier}
              </Button>
            </form>

            <form onSubmit={handleAddQuote} className="flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-[120px]">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">{tr('Supplier')}</label>
                <select
                  value={selectedSupId}
                  onChange={(e) => setSelectedSupId(e.target.value)}
                  className={`${controlClass} h-8 text-xs`}
                >
                  <option value="">{tr('Select…')}</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div className="w-16">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">{tr('Qty')}</label>
                <input
                  type="text"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  className={`${controlClass} h-8 text-xs nums`}
                />
              </div>
              <div className="w-24">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">{tr('Unit Price')}</label>
                <input
                  type="text"
                  value={unitPrice}
                  onChange={(e) => setUnitPrice(e.target.value)}
                  placeholder="0.00"
                  className={`${controlClass} h-8 text-xs nums`}
                />
              </div>
              <Button type="submit" size="sm" variant="secondary" disabled={busy || !selectedSupId || !unitPrice.trim()}>
                {t.phase2.addQuote}
              </Button>
            </form>
          </div>
        )}

        {quotes.length > 0 ? (
          <ul className="divide-y divide-line text-xs">
            {quotes.map((q) => (
              <li key={q.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-medium text-slate-900">{q.supplier_name}</span>
                  <span className="text-slate-500 ms-2">
                    {q.quantity} × {q.unit_price} = <strong>{q.total_price} {q.currency}</strong> ({q.lead_time_days}{tr('d)')}
                  </span>
                </div>
                {Boolean(q.selected_for_pricing) ? (
                  <Badge tone="success">{t.phase2.selected}</Badge>
                ) : !disabled ? (
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => void selectQuote(q.id)}>
                    {t.phase2.selectQuote}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-slate-500">{tr('No supplier quotations recorded for this tender yet.')}</p>
        )}
      </Card>
    </div>
  );
}
