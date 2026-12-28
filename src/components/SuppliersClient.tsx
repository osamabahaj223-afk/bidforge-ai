'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Building2, Plus } from 'lucide-react';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { Card, CardHeader } from './ui/Card';
import { PageHeader } from './ui/PageHeader';
import { controlClass } from './ui/FormField';
import { useI18n } from '@/lib/i18n';

interface Supplier {
  id: string;
  name: string;
  category: string;
  country: string;
  cr_number: string;
  vat_number: string;
  rating: number;
  approved_vendor: number | boolean;
}

export function SuppliersClient({ canEdit }: { canEdit: boolean }) {
  const { tr, t } = useI18n();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('IT & Networking');
  const [country, setCountry] = useState('KSA');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/suppliers');
    if (res.ok) {
      const json = (await res.json()) as { suppliers: Supplier[] };
      setSuppliers(json.suppliers ?? []);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const res = await fetch('/api/suppliers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), category, country }),
      });
      if (res.ok) {
        setName('');
        await load();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Building2 className="w-6 h-6" aria-hidden="true" />}
        eyebrow={tr('Library')}
        title={t.nav.suppliers}
        description={tr('Suppliers and subcontractors you price with, kept for this workspace only.')}
      />
      <Card>
        <CardHeader
          icon={<Building2 className="w-4 h-4" aria-hidden="true" />}
          title={tr('Supplier & Subcontractor Registry')}
          description={tr('Tenant-scoped vendor directory for BOQ quotation comparison and subcontractor costing.')}
        />

        {canEdit && (
          <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-3 mb-5 pb-4 border-b border-line">
            <div className="flex-1 min-w-[200px]">
              <label className="block text-xs font-medium text-slate-600 mb-1">{tr('Supplier Name')}</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={tr('e.g. Najd Electrical Contracting')}
                className={`${controlClass} h-9 text-xs`}
              />
            </div>
            <div className="w-44">
              <label className="block text-xs font-medium text-slate-600 mb-1">{tr('Category')}</label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className={`${controlClass} h-9 text-xs`}
              />
            </div>
            <div className="w-28">
              <label className="block text-xs font-medium text-slate-600 mb-1">{tr('Country')}</label>
              <input
                type="text"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className={`${controlClass} h-9 text-xs`}
              />
            </div>
            <Button type="submit" size="sm" loading={busy} disabled={!name.trim()}>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{tr('Add Supplier')}</span>
            </Button>
          </form>
        )}

        {suppliers.length > 0 ? (
          <div className="overflow-x-auto border border-line rounded-lg">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-slate-50 border-b border-line text-slate-600">
                <tr>
                  <th className="py-2 px-3 text-start">{tr('Name')}</th>
                  <th className="py-2 px-3 text-start">{tr('Category')}</th>
                  <th className="py-2 px-3 text-start">{tr('Country')}</th>
                  <th className="py-2 px-3 text-start">{tr('Status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {suppliers.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2 px-3 font-medium">{s.name}</td>
                    <td className="py-2 px-3 text-slate-600">{s.category}</td>
                    <td className="py-2 px-3">{s.country}</td>
                    <td className="py-2 px-3">
                      <Badge tone={Boolean(s.approved_vendor) ? 'success' : 'neutral'}>
                        {Boolean(s.approved_vendor) ? tr('Approved Vendor') : tr('Pending')}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-slate-500">{tr('No suppliers registered yet for this tenant.')}</p>
        )}
      </Card>
    </div>
  );
}
