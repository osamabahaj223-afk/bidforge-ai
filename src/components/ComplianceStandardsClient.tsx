'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Scale } from 'lucide-react';
import { Alert } from './ui/Alert';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { Card, CardHeader } from './ui/Card';
import { PageHeader } from './ui/PageHeader';
import { controlClass } from './ui/FormField';
import { useI18n } from '@/lib/i18n';

interface StandardRow {
  standardCode?: string;
  standard_code?: string;
  title: string;
  jurisdiction: string;
  applicabilityStatus?: string;
  applicability_status?: string;
  evidenceNotes?: string;
  evidence_notes?: string;
}

interface IndustryPack {
  packKey?: string;
  pack_key?: string;
  name: string;
  defaultCurrency?: string;
  default_currency?: string;
  defaultTaxPct?: string;
  default_tax_pct?: string;
}

export function ComplianceStandardsClient({ isAdmin }: { isAdmin: boolean }) {
  const { tr, t } = useI18n();
  const [standards, setStandards] = useState<StandardRow[]>([]);
  const [packs, setPacks] = useState<IndustryPack[]>([]);
  const [disclaimer, setDisclaimer] = useState('');
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState('requires_authorized_review');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [stdRes, packRes] = await Promise.all([
      fetch('/api/compliance/standards'),
      fetch('/api/admin/industry-packs'),
    ]);
    if (stdRes.ok) {
      const sj = await stdRes.json();
      setStandards(sj.standards ?? []);
      setDisclaimer(sj.disclaimer ?? '');
    }
    if (packRes.ok) {
      const pj = await packRes.json();
      setPacks(pj.packs ?? []);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveStandard(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim() || !title.trim()) return;
    setBusy(true);
    try {
      const res = await fetch('/api/compliance/standards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          standardCode: code.trim(),
          title: title.trim(),
          applicabilityStatus: status,
        }),
      });
      if (res.ok) {
        setCode('');
        setTitle('');
        await load();
      }
    } finally {
      setBusy(false);
    }
  }

  const statusLabel = (st: string) =>
    st === 'applicable'
      ? tr('Applicable')
      : st === 'conditional'
        ? tr('Conditional')
        : st === 'not_applicable'
          ? tr('Not Applicable')
          : tr('Requires Authorized Review');

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Scale className="w-6 h-6" aria-hidden="true" />}
        eyebrow={tr('Library')}
        title={t.nav.compliance}
        description={tr('Which Saudi and international standards apply to this workspace, with the evidence for each. Nothing here is a certification.')}
      />
      {disclaimer && <Alert tone="warning">{disclaimer}</Alert>}

      <Card>
        <CardHeader
          icon={<Scale className="w-4 h-4" aria-hidden="true" />}
          title={tr('Regulatory Standards & Applicability Matrix')}
          description={tr('Track PDPL, NCA, GTPL, and ISO applicability per tenant. Nothing here is automatic certification.')}
        />

        {isAdmin && (
          <form onSubmit={saveStandard} className="flex flex-wrap items-end gap-2 mb-5 pb-4 border-b border-line">
            <div className="w-40">
              <label className="block text-xs font-medium text-slate-600 mb-1">{tr('Standard Code')}</label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder={tr('NCA-CCC')}
                className={`${controlClass} h-9 text-xs`}
              />
            </div>
            <div className="flex-1 min-w-[200px]">
              <label className="block text-xs font-medium text-slate-600 mb-1">{tr('Title')}</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={tr('NCA Cloud Cybersecurity Controls')}
                className={`${controlClass} h-9 text-xs`}
              />
            </div>
            <div className="w-52">
              <label className="block text-xs font-medium text-slate-600 mb-1">{tr('Applicability')}</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className={`${controlClass} h-9 text-xs`}
              >
                <option value="requires_authorized_review">{tr('Requires Authorized Review')}</option>
                <option value="applicable">{tr('Applicable')}</option>
                <option value="conditional">{tr('Conditional')}</option>
                <option value="not_applicable">{tr('Not Applicable')}</option>
              </select>
            </div>
            <Button type="submit" size="sm" loading={busy} disabled={!code.trim() || !title.trim()}>
              {tr('Save Standard')}
            </Button>
          </form>
        )}

        <ul className="sm:hidden mt-4 divide-y divide-line rounded-lg border border-line">
          {standards.map((s, idx) => {
            const st = s.applicabilityStatus ?? s.applicability_status ?? 'requires_authorized_review';
            return (
              <li key={`${s.standardCode ?? s.standard_code ?? idx}`} className="space-y-1.5 p-3">
                <p className="text-sm font-medium text-slate-900">{s.title}</p>
                <p className="text-xs text-slate-500">
                  <span className="font-mono">{s.standardCode ?? s.standard_code}</span> · {s.jurisdiction}
                </p>
                <Badge tone={st === 'applicable' ? 'success' : st === 'requires_authorized_review' ? 'warning' : 'neutral'}>{statusLabel(st)}</Badge>
                {(s.evidenceNotes ?? s.evidence_notes) && <p className="text-xs text-slate-600">{s.evidenceNotes ?? s.evidence_notes}</p>}
              </li>
            );
          })}
        </ul>
        <div className="max-sm:hidden overflow-x-auto border border-line rounded-lg">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-slate-50 border-b border-line text-slate-600">
              <tr>
                <th className="py-2 px-3 text-start">{tr('Code')}</th>
                <th className="py-2 px-3 text-start">{tr('Standard')}</th>
                <th className="py-2 px-3 text-start">{tr('Jurisdiction')}</th>
                <th className="py-2 px-3 text-start">{tr('Status')}</th>
                <th className="py-2 px-3 text-start">{tr('Notes')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {standards.map((s, idx) => {
                const st = s.applicabilityStatus ?? s.applicability_status ?? 'requires_authorized_review';
                return (
                  <tr key={`${s.standardCode ?? s.standard_code ?? idx}`}>
                    <td className="py-2 px-3 font-mono text-[11px]">{s.standardCode ?? s.standard_code}</td>
                    <td className="py-2 px-3 font-medium">{s.title}</td>
                    <td className="py-2 px-3">{s.jurisdiction}</td>
                    <td className="py-2 px-3">
                      <Badge tone={st === 'applicable' ? 'success' : st === 'requires_authorized_review' ? 'warning' : 'neutral'}>
                        {statusLabel(st)}
                      </Badge>
                    </td>
                    <td className="py-2 px-3 text-slate-600">{s.evidenceNotes ?? s.evidence_notes}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <CardHeader
          title={tr('Configurable Industry Packs')}
          description={tr('Shared platform packs for IT/SI, EPC & Construction, Consulting, and Facilities Management.')}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {packs.map((p, idx) => (
            <div key={p.packKey ?? p.pack_key ?? idx} className="rounded-lg border border-line p-3">
              <p className="font-semibold text-slate-900">{p.name}</p>
              <p className="text-slate-500 mt-1">
                {tr('Default Currency:')} {p.defaultCurrency ?? p.default_currency} {tr('· VAT:')} {p.defaultTaxPct ?? p.default_tax_pct}%
              </p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
