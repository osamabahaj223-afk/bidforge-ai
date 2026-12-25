'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { HardHat, Plus, RefreshCw, ShieldAlert } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { controlClass } from '../ui/FormField';
import { useI18n } from '@/lib/i18n';

interface ContractRisk {
  id: string;
  clause_ref: string;
  category: string;
  source_location: string;
  evidence_excerpt: string;
  risk_level: 'low' | 'medium' | 'high' | 'critical';
  recommended_mitigation: string;
  review_status: string;
}

interface EpcItem {
  id: string;
  register_type: string;
  code: string;
  title: string;
  discipline: string;
  contract_model: string;
  status: string;
}

export function ContractRiskAndEpcPanel({ bidId, canEdit }: { bidId: string; canEdit: boolean }) {
  const { tr } = useI18n();
  const [risks, setRisks] = useState<ContractRisk[]>([]);
  const [epcItems, setEpcItems] = useState<EpcItem[]>([]);
  const [epcType, setEpcType] = useState('wbs');
  const [epcTitle, setEpcTitle] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [rRes, eRes] = await Promise.all([
      fetch(`/api/bids/${bidId}/contract-risks`),
      fetch(`/api/bids/${bidId}/epc`),
    ]);
    if (rRes.ok) setRisks(((await rRes.json()) as { findings: ContractRisk[] }).findings ?? []);
    if (eRes.ok) setEpcItems(((await eRes.json()) as { items: EpcItem[] }).items ?? []);
  }, [bidId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function analyzeRisks() {
    setBusy(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/contract-risks`, { method: 'POST' });
      if (res.ok) setRisks(((await res.json()) as { findings: ContractRisk[] }).findings ?? []);
    } finally {
      setBusy(false);
    }
  }

  async function addEpcItem(e: React.FormEvent) {
    e.preventDefault();
    if (!epcTitle.trim()) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/epc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ registerType: epcType, title: epcTitle.trim() }),
      });
      if (res.ok) {
        setEpcTitle('');
        await load();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
      <Card className="space-y-4">
        <CardHeader
          icon={<ShieldAlert className="w-4 h-4" aria-hidden="true" />}
          title={tr('Contract & Commercial Risk Analysis')}
          description={tr('Advisory clause extraction (LDs, bonds, indemnities, payment terms) for legal/commercial review.')}
          actions={
            canEdit && (
              <Button size="sm" variant="secondary" loading={busy} onClick={() => void analyzeRisks()}>
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tr('Analyze Contract Clauses')}</span>
              </Button>
            )
          }
        />

        {risks.length > 0 ? (
          <ul className="divide-y divide-line text-xs">
            {risks.map((r) => (
              <li key={r.id} className="py-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    {r.clause_ref} · {r.category.replace(/_/g, ' ')}
                  </span>
                  <Badge tone={r.risk_level === 'critical' || r.risk_level === 'high' ? 'danger' : 'warning'}>
                    {r.risk_level}
                  </Badge>
                </div>
                <p className="text-slate-600">{r.evidence_excerpt}</p>
                <p className="text-slate-500">
                  <strong>{tr('Advisory:')}</strong> {r.recommended_mitigation} ({r.source_location})
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-slate-500">{tr('No contract risk findings analyzed yet.')}</p>
        )}
      </Card>

      <Card className="space-y-4">
        <CardHeader
          icon={<HardHat className="w-4 h-4" aria-hidden="true" />}
          title={tr('EPC & Engineering Registers')}
          description={tr('Track WBS, deliverables, procurement packages, equipment, milestones, and interfaces.')}
        />

        {canEdit && (
          <form onSubmit={addEpcItem} className="flex flex-wrap items-end gap-2 pb-3 border-b border-line">
            <select
              value={epcType}
              onChange={(e) => setEpcType(e.target.value)}
              className={`${controlClass} h-8 w-40 text-xs`}
            >
              <option value="wbs">{tr('WBS')}</option>
              <option value="deliverable">{tr('Deliverable')}</option>
              <option value="procurement_package">{tr('Procurement Pkg')}</option>
              <option value="equipment">{tr('Equipment')}</option>
              <option value="milestone">{tr('Milestone')}</option>
              <option value="interface">{tr('Interface')}</option>
              <option value="epc_risk">{tr('EPC Risk')}</option>
            </select>
            <input
              type="text"
              value={epcTitle}
              onChange={(e) => setEpcTitle(e.target.value)}
              placeholder={tr('Register item title…')}
              className={`${controlClass} h-8 flex-1 min-w-[160px] text-xs`}
            />
            <Button type="submit" size="sm" variant="secondary" disabled={busy || !epcTitle.trim()}>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{tr('Add')}</span>
            </Button>
          </form>
        )}

        {epcItems.length > 0 ? (
          <ul className="divide-y divide-line text-xs">
            {epcItems.map((item) => (
              <li key={item.id} className="py-2 flex items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-[11px] text-slate-500 me-2">{item.code}</span>
                  <span className="font-medium text-slate-900">{item.title}</span>
                </div>
                <Badge tone="neutral">{item.register_type.replace(/_/g, ' ')}</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-slate-500">{tr('No EPC register items recorded yet.')}</p>
        )}
      </Card>
    </div>
  );
}
