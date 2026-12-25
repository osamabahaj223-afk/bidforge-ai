'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Calculator, Plus, Trash2 } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { SelectField, TextField } from '../ui/FormField';
import { apiErrorText, readJson } from '../ui/cx';
import { useToast } from '../ui/Toast';

interface Role {
  id: string;
  title: string;
  headcount: number;
  months: string;
  basicSalaryMonthly: string;
  housingPct?: string;
  transportMonthly?: string;
  gosiEmployerPct?: string;
  medicalAnnual?: string;
  overheadPct?: string;
  marginPct?: string;
  sourceRef: string;
}
interface Milestone {
  id: string;
  label: string;
  pct: string;
  trigger: string;
  sourceRef: string;
  origin: 'user' | 'detected' | 'confirmed';
}
interface Model {
  manpower: Role[];
  paymentTerms: { milestones: Milestone[]; advancePct: string | null; retentionPct: string | null; paymentDays: number | null };
  contractValueSource: 'manpower' | 'estimate' | 'manual';
  manualContractValue: string | null;
}
interface Line {
  id: string;
  title: string;
  headcount: number;
  months: string;
  monthlyCost?: string;
  monthlySellRate?: string;
  totalCost?: string;
  totalSell?: string;
  marginPct?: string;
  defaultsUsed?: string[];
}
interface ViewData {
  currency: string;
  canSeePrices: boolean;
  version: number | null;
  model: Model;
  manpower: { lines: Line[]; totalCost?: string; totalSell?: string; marginPct?: string; issues?: Array<{ roleId: string; code: string }> };
  contractValue: string | null;
  schedule: { milestones: Array<Milestone & { gross?: string; retention?: string; advanceRecovery?: string; net?: string }>; advance?: string; issues?: Array<{ code: string; args?: string[] }> } | null;
  detected: Array<{ kind: 'advance' | 'retention' | 'milestone' | 'payment_days'; value: string; excerpt: string; clauseRef: string }>;
}

const ROLE_FIELDS: Array<{ key: keyof Role; label: string; optional?: boolean }> = [
  { key: 'title', label: 'Role' },
  { key: 'headcount', label: 'Headcount' },
  { key: 'months', label: 'Months' },
  { key: 'basicSalaryMonthly', label: 'Basic salary / month' },
  { key: 'housingPct', label: 'Housing %', optional: true },
  { key: 'transportMonthly', label: 'Transport / month', optional: true },
  { key: 'gosiEmployerPct', label: 'GOSI employer %', optional: true },
  { key: 'medicalAnnual', label: 'Medical / year', optional: true },
  { key: 'overheadPct', label: 'Overhead %', optional: true },
  { key: 'marginPct', label: 'Margin %', optional: true },
  { key: 'sourceRef', label: 'Requirement or clause' },
];

const ISSUE_TEXT: Record<string, string> = {
  pct_not_100: 'The milestones add up to {0}%, not 100%.',
  pct_over_100: 'The milestones add up to {0}%, more than 100%.',
  no_milestones: 'No payment milestones yet.',
  unconfirmed_detected: 'Confirm the milestones read from the tender: {0}',
  margin_too_high: 'A margin of 100% or more cannot be priced.',
  zero_salary: 'A role has no salary.',
};

let seq = 0;
const newId = (p: string) => `${p}${Date.now().toString(36)}${(seq += 1)}`;

/**
 * Manpower costing and the payment schedule. Every figure comes from the server (decimal.js); the
 * screen only edits the inputs. Roles that may not see prices see roles and percentages only.
 */
export function CommercialModelPanel({ bidId, canEdit }: { bidId: string; canEdit: boolean }) {
  const { tr } = useI18n();
  const toast = useToast();
  const [data, setData] = useState<ViewData | null>(null);
  const [model, setModel] = useState<Model | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/bids/${bidId}/commercial-model`);
    const out = (await readJson(res)) as unknown as ViewData;
    if (res.ok) {
      setData(out);
      setModel(out.model);
    }
  }, [bidId]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!data || !model) return null;
  const editable = canEdit && data.canSeePrices;
  const setRole = (i: number, key: keyof Role, value: string) =>
    setModel({
      ...model,
      manpower: model.manpower.map((r, j) => {
        if (j !== i) return r;
        if (key === 'headcount') return { ...r, headcount: Math.max(1, Number(value) || 1) };
        const optional = ROLE_FIELDS.find((f) => f.key === key)?.optional;
        return { ...r, [key]: optional && value.trim() === '' ? undefined : value };
      }),
    });
  const setMilestone = (i: number, key: keyof Milestone, value: string) =>
    setModel({
      ...model,
      paymentTerms: {
        ...model.paymentTerms,
        milestones: model.paymentTerms.milestones.map((m, j) => (j === i ? { ...m, [key]: value, origin: m.origin === 'detected' ? 'confirmed' : m.origin } : m)),
      },
    });

  const save = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/commercial-model`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, changeNote: note }),
      });
      const out = await readJson(res);
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('The commercial model could not be saved. Check the highlighted figures.')));
        return;
      }
      setData(out as unknown as ViewData);
      setModel((out as unknown as ViewData).model);
      setNote('');
      toast.success(tr('Saved. Commercial approvals must be given again.'));
    } finally {
      setBusy(false);
    }
  };

  const applyDetected = (d: ViewData['detected'][number]) => {
    const pt = model.paymentTerms;
    if (d.kind === 'advance') setModel({ ...model, paymentTerms: { ...pt, advancePct: d.value } });
    else if (d.kind === 'retention') setModel({ ...model, paymentTerms: { ...pt, retentionPct: d.value } });
    else if (d.kind === 'payment_days') setModel({ ...model, paymentTerms: { ...pt, paymentDays: Number(d.value) } });
    else
      setModel({
        ...model,
        paymentTerms: { ...pt, milestones: [...pt.milestones, { id: newId('m'), label: d.excerpt.slice(0, 120), pct: d.value, trigger: '', sourceRef: d.clauseRef, origin: 'detected' }] },
      });
  };

  const lineOf = (id: string) => data.manpower.lines.find((l) => l.id === id);

  return (
    <Card className="space-y-5">
      <CardHeader
        icon={<Calculator className="w-4 h-4" aria-hidden="true" />}
        title={tr('Manpower costing and payment schedule')}
        description={tr('Figures are worked out on the server to the halala. Saving a change withdraws the commercial approvals.')}
        actions={data.version ? <Badge tone="neutral">{tr('Version {0}', data.version)}</Badge> : undefined}
      />

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-slate-900">{tr('Manpower')}</h3>
        {model.manpower.length === 0 && <p className="text-[13px] text-slate-500">{tr('No roles yet.')}</p>}
        {model.manpower.map((r, i) => {
          const l = lineOf(r.id);
          return (
            <div key={r.id} className="rounded-lg border border-line p-3 space-y-2">
              {editable ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                  {ROLE_FIELDS.map((f) => (
                    <TextField
                      key={f.key}
                      label={tr(f.label)}
                      value={String(r[f.key] ?? '')}
                      placeholder={f.optional ? tr('Default') : undefined}
                      inputMode={f.key === 'title' || f.key === 'sourceRef' ? undefined : 'decimal'}
                      onChange={(e) => setRole(i, f.key, e.target.value)}
                    />
                  ))}
                </div>
              ) : (
                <p className="text-[13px] text-slate-900">
                  {r.title} · {tr('{0} people for {1} months', r.headcount, r.months)}
                </p>
              )}
              {l && data.canSeePrices && (
                <p className="text-xs text-slate-600 nums">
                  {tr('Cost {0} a month, price {1} a month, total {2} ({3}% margin)', l.monthlyCost, l.monthlySellRate, l.totalSell, l.marginPct)} {data.currency}
                  {l.defaultsUsed && l.defaultsUsed.length > 0 ? ` · ${tr('Left at the default: {0}', l.defaultsUsed.join(', '))}` : ''}
                </p>
              )}
              {editable && (
                <Button size="sm" variant="ghost" icon={<Trash2 className="w-4 h-4" aria-hidden="true" />} onClick={() => setModel({ ...model, manpower: model.manpower.filter((_, j) => j !== i) })}>
                  {tr('Remove')}
                </Button>
              )}
            </div>
          );
        })}
        {editable && (
          <Button
            size="sm"
            icon={<Plus className="w-4 h-4" aria-hidden="true" />}
            onClick={() => setModel({ ...model, manpower: [...model.manpower, { id: newId('r'), title: '', headcount: 1, months: '12', basicSalaryMonthly: '0', sourceRef: '' }] })}
          >
            {tr('Add a role')}
          </Button>
        )}
        {data.canSeePrices && data.manpower.totalSell && model.manpower.length > 0 && (
          <p className="text-[13px] font-medium text-slate-900 nums">
            {tr('Manpower total {0} {1}, cost {2}, margin {3}%', data.manpower.totalSell, data.currency, data.manpower.totalCost, data.manpower.marginPct)}
          </p>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-slate-900">{tr('Payment schedule')}</h3>
        {data.detected.length > 0 && (
          <ul className="space-y-1">
            {data.detected.map((d, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-700">
                <span dir="auto">{`${d.clauseRef}: “${d.excerpt}”`}</span>
                {editable && (
                  <Button size="sm" onClick={() => applyDetected(d)}>
                    {tr('Use this')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {editable && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
            <TextField label={tr('Advance %')} value={model.paymentTerms.advancePct ?? ''} onChange={(e) => setModel({ ...model, paymentTerms: { ...model.paymentTerms, advancePct: e.target.value.trim() || null } })} />
            <TextField label={tr('Retention %')} value={model.paymentTerms.retentionPct ?? ''} onChange={(e) => setModel({ ...model, paymentTerms: { ...model.paymentTerms, retentionPct: e.target.value.trim() || null } })} />
            <TextField
              label={tr('Paid within (days)')}
              value={model.paymentTerms.paymentDays === null ? '' : String(model.paymentTerms.paymentDays)}
              onChange={(e) => setModel({ ...model, paymentTerms: { ...model.paymentTerms, paymentDays: e.target.value.trim() ? Number(e.target.value) : null } })}
            />
            <SelectField label={tr('Value to split')} value={model.contractValueSource} onChange={(e) => setModel({ ...model, contractValueSource: e.target.value as Model['contractValueSource'] })}>
              <option value="manpower">{tr('Manpower total')}</option>
              <option value="estimate">{tr('Latest estimate total')}</option>
              <option value="manual">{tr('A value I enter')}</option>
            </SelectField>
            {model.contractValueSource === 'manual' && (
              <TextField label={tr('Contract value')} value={model.manualContractValue ?? ''} onChange={(e) => setModel({ ...model, manualContractValue: e.target.value.trim() || null })} />
            )}
          </div>
        )}
        {model.paymentTerms.milestones.map((m, i) => {
          const s = data.schedule?.milestones.find((x) => x.id === m.id);
          return (
            <div key={m.id} className="rounded-lg border border-line p-3 space-y-1">
              {editable ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                  <TextField label={tr('Milestone')} value={m.label} onChange={(e) => setMilestone(i, 'label', e.target.value)} />
                  <TextField label="%" value={m.pct} inputMode="decimal" onChange={(e) => setMilestone(i, 'pct', e.target.value)} />
                  <TextField label={tr('When')} value={m.trigger} onChange={(e) => setMilestone(i, 'trigger', e.target.value)} />
                  <TextField label={tr('Requirement or clause')} value={m.sourceRef} onChange={(e) => setMilestone(i, 'sourceRef', e.target.value)} />
                </div>
              ) : (
                <p className="text-[13px] text-slate-900">
                  {m.label} · {m.pct}%
                </p>
              )}
              {m.origin === 'detected' && <Badge tone="warning">{tr('Read from the tender, not confirmed')}</Badge>}
              {s?.gross && (
                <p className="text-xs text-slate-600 nums">{tr('Amount {0}, retention {1}, advance recovery {2}, net {3}', s.gross, s.retention, s.advanceRecovery, s.net)}</p>
              )}
              {editable && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => setModel({ ...model, paymentTerms: { ...model.paymentTerms, milestones: model.paymentTerms.milestones.filter((_, j) => j !== i) } })}
                >
                  {tr('Remove')}
                </Button>
              )}
            </div>
          );
        })}
        {editable && (
          <Button
            size="sm"
            icon={<Plus className="w-4 h-4" aria-hidden="true" />}
            onClick={() =>
              setModel({
                ...model,
                paymentTerms: { ...model.paymentTerms, milestones: [...model.paymentTerms.milestones, { id: newId('m'), label: '', pct: '0', trigger: '', sourceRef: '', origin: 'user' }] },
              })
            }
          >
            {tr('Add a milestone')}
          </Button>
        )}
        {(data.schedule?.issues ?? []).map((iss, i) => (
          <p key={i} className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-950">
            {tr(ISSUE_TEXT[iss.code] ?? iss.code, (iss.args ?? []).join(', '))}
          </p>
        ))}
        {(data.manpower.issues ?? []).map((iss, i) => (
          <p key={`m${i}`} className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-950">
            {tr(ISSUE_TEXT[iss.code] ?? iss.code)}
          </p>
        ))}
      </section>

      {editable && (
        <div className="flex flex-wrap items-end gap-2">
          <TextField label={tr('What changed')} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          <Button variant="primary" loading={busy} onClick={save}>
            {tr('Save the commercial model')}
          </Button>
        </div>
      )}
    </Card>
  );
}
