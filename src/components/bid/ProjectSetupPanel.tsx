'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { History, Settings2, Users } from 'lucide-react';
import {
  BID_STRATEGIES,
  CLIENT_CATEGORIES,
  CONTRACT_TYPES,
  CONTRACT_TYPE_GROUPS,
  DELIVERY_MODELS,
  DETAIL_LEVELS,
  DOCUMENT_LANGUAGES,
  INDUSTRIES,
  JURISDICTIONS,
  PARTY_ROLES,
  PAYMENT_STRUCTURES,
  PRICING_MODELS,
  PROCUREMENT_METHODS,
  PROPOSAL_REQUIREMENTS,
  RELATED_PARTY_RELATIONSHIPS,
  RELATIONSHIPS,
  type CatalogueOption,
  type ConfigDimension,
} from '@/lib/configuration/catalogue';
import type { ChoiceField, LanguageSetting, ProjectConfiguration } from '@/lib/configuration/schema';
import { LANGUAGE_SETTINGS } from '@/lib/configuration/schema';
import type { ConfigurationQuestion, DetectedSuggestion } from '@/lib/configuration/questions';
import type { ConfigurationVersionSummary, PartyRow } from '@/server/services/project-configuration';
import { useI18n } from '@/lib/i18n';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { ConfirmDialog } from '../ui/Dialog';
import { CheckboxField, SelectField, TextAreaField, TextField } from '../ui/FormField';
import { apiErrorText, cx, formatDateTime, readJson } from '../ui/cx';
import { useToast } from '../ui/Toast';

interface ConfigurationView {
  configuration: ProjectConfiguration;
  version: number | null;
  history: ConfigurationVersionSummary[];
  parties: PartyRow[];
  questions: ConfigurationQuestion[];
  suggestions: DetectedSuggestion[];
}

const SECTIONS: Array<{ dim: ConfigDimension; title: string; options: readonly CatalogueOption[]; hint?: string }> = [
  { dim: 'jurisdictions', title: 'Procurement jurisdiction', options: JURISDICTIONS, hint: 'Saudi and international rules are never mixed; "comparison" shows them side by side.' },
  { dim: 'industries', title: 'Industry and sector', options: INDUSTRIES },
  { dim: 'clientCategories', title: 'Client and tender category', options: CLIENT_CATEGORIES },
  { dim: 'contractTypes', title: 'Legal contract type', options: CONTRACT_TYPES, hint: 'Choose every arrangement that applies. Pricing is chosen separately below.' },
  { dim: 'pricingModels', title: 'Commercial pricing model', options: PRICING_MODELS },
  { dim: 'procurementMethods', title: 'Procurement and tender method', options: PROCUREMENT_METHODS },
  { dim: 'deliveryModels', title: 'Delivery model', options: DELIVERY_MODELS },
  { dim: 'paymentStructures', title: 'Payment structure', options: PAYMENT_STRUCTURES, hint: 'Percentages and amounts come from the tender, never from a default.' },
  { dim: 'proposalRequirements', title: 'Proposal requirements', options: PROPOSAL_REQUIREMENTS },
  { dim: 'detailLevel', title: 'Proposal detail', options: DETAIL_LEVELS },
  { dim: 'strategies', title: 'Bid strategy', options: BID_STRATEGIES },
];

const LANGUAGE_LABEL: Record<LanguageSetting, string> = {
  agentDiscussion: 'Agent discussion',
  technicalOutput: 'Technical proposal',
  commercialOutput: 'Commercial proposal',
  reports: 'Compliance matrix and reports',
};

const SECTION_TITLE: Record<string, string> = {
  ...Object.fromEntries(SECTIONS.map((s) => [s.dim, s.title])),
  duration: 'Contract duration and renewal',
  instructions: 'Additional project instructions',
  'languages.agentDiscussion': 'Agent discussion',
  'languages.technicalOutput': 'Technical proposal',
  'languages.commercialOutput': 'Commercial proposal',
  'languages.reports': 'Compliance matrix and reports',
};

function ChoiceSection({
  title,
  hint,
  options,
  field,
  single,
  readOnly,
  onChange,
}: {
  title: string;
  hint?: string;
  options: readonly CatalogueOption[];
  field: ChoiceField;
  single: boolean;
  readOnly: boolean;
  onChange: (next: ChoiceField) => void;
}) {
  const { tr, lang } = useI18n();
  const [custom, setCustom] = useState('');
  const groups = useMemo(() => {
    const byGroup = new Map<string, CatalogueOption[]>();
    for (const opt of options) {
      const g = opt.group ?? '';
      byGroup.set(g, [...(byGroup.get(g) ?? []), opt]);
    }
    return [...byGroup.entries()];
  }, [options]);

  const toggle = (code: string) => {
    const on = field.values.includes(code);
    const values = single ? (on ? [] : [code]) : on ? field.values.filter((v) => v !== code) : [...field.values, code];
    onChange({ ...field, values, state: values.length + field.custom.length > 0 ? 'set' : 'unknown', origin: 'user', evidence: undefined });
  };
  const addCustom = () => {
    const v = custom.trim();
    if (v.length < 2) return;
    onChange({ ...field, custom: [...field.custom, v], state: 'set', origin: 'user' });
    setCustom('');
  };

  return (
    <fieldset className="space-y-2 border-t border-line pt-4 first:border-0 first:pt-0">
      <legend className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-slate-800">
        {tr(title)}
        {field.state === 'unknown' && <Badge>{tr('Not known yet')}</Badge>}
        {field.state === 'skipped' && <Badge>{tr('Skipped')}</Badge>}
        {field.origin === 'confirmed' && <Badge tone="brand">{tr('From the tender, confirmed')}</Badge>}
      </legend>
      {hint && <p className="text-xs text-slate-500">{tr(hint)}</p>}
      {groups.map(([group, opts]) => {
        const chips = (
          <div className="flex flex-wrap gap-1.5">
            {opts.map((opt) => {
              const on = field.values.includes(opt.code);
              return (
                <button
                  key={opt.code}
                  type="button"
                  disabled={readOnly}
                  aria-pressed={on}
                  onClick={() => toggle(opt.code)}
                  className={cx(
                    'rounded-full border px-2.5 py-1 text-xs transition',
                    on ? 'border-brand-600 bg-brand-600 text-white' : 'border-line bg-surface text-slate-700 hover:border-slate-400',
                    readOnly && 'opacity-60'
                  )}
                >
                  {opt[lang]}
                </button>
              );
            })}
          </div>
        );
        if (!group) return <div key="all">{chips}</div>;
        const selected = opts.filter((o) => field.values.includes(o.code)).length;
        return (
          <details key={group} open={selected > 0} className="rounded-lg border border-line px-3 py-2">
            <summary className="cursor-pointer text-xs font-medium text-slate-700">
              {CONTRACT_TYPE_GROUPS[group]?.[lang] ?? group}
              {selected > 0 && <span className="ms-2 text-slate-500 nums">({selected})</span>}
            </summary>
            <div className="mt-2">{chips}</div>
          </details>
        );
      })}
      {field.custom.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {field.custom.map((c) => (
            <button
              key={c}
              type="button"
              disabled={readOnly}
              title={tr('Remove')}
              onClick={() => {
                const rest = field.custom.filter((x) => x !== c);
                onChange({ ...field, custom: rest, state: field.values.length + rest.length > 0 ? 'set' : 'unknown' });
              }}
              className="rounded-full border border-brand-600 px-2.5 py-1 text-xs text-brand-700"
              dir="auto"
            >
              {c} ×
            </button>
          ))}
        </div>
      )}
      {!readOnly && (
        <div className="flex flex-wrap items-end gap-2">
          {!single && (
            <>
              <TextField
                label={tr('Add your own')}
                hideLabel
                placeholder={tr('Add your own')}
                value={custom}
                maxLength={80}
                onChange={(e) => setCustom(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCustom();
                  }
                }}
                wrapperClassName="w-56"
              />
              <Button size="sm" onClick={addCustom} disabled={custom.trim().length < 2}>
                {tr('Add')}
              </Button>
            </>
          )}
          <Button size="sm" variant="ghost" onClick={() => onChange({ state: 'unknown', values: [], custom: [], origin: 'user' })}>
            {tr('Not known yet')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onChange({ state: 'skipped', values: [], custom: [], origin: 'user' })}>
            {tr('Skip')}
          </Button>
        </div>
      )}
    </fieldset>
  );
}

const EMPTY_PARTY = {
  name: '',
  roles: [] as string[],
  relationship: '',
  confirmed: false,
  evidenceNote: '',
  responsibilities: '',
  credentialBasis: '',
};

function PartiesCard({
  bidId,
  parties,
  readOnly,
  onChanged,
}: {
  bidId: string;
  parties: PartyRow[];
  readOnly: boolean;
  onChanged: () => void;
}) {
  const { tr, lang } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState(EMPTY_PARTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const related = RELATED_PARTY_RELATIONSHIPS.has(form.relationship);

  const save = async () => {
    setBusy(true);
    try {
      const body = {
        name: form.name,
        roles: form.roles,
        relationship: form.relationship || null,
        relationshipStatus: form.confirmed ? (form.evidenceNote.trim() ? 'evidenced' : 'stated') : related ? 'unconfirmed' : undefined,
        evidenceNote: form.evidenceNote,
        responsibilities: form.responsibilities,
        credentialBasis: form.credentialBasis,
      };
      const res = await fetch(editing ? `/api/bids/${bidId}/parties/${editing}` : `/api/bids/${bidId}/parties`, {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const out = await readJson(res);
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t save this company.')));
        return;
      }
      setForm(EMPTY_PARTY);
      setEditing(null);
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    const res = await fetch(`/api/bids/${bidId}/parties/${id}`, { method: 'DELETE' });
    if (!res.ok) toast.error(tr('We couldn’t remove this company.'));
    onChanged();
  };

  const label = (list: readonly CatalogueOption[], code: string | null) => (code ? (list.find((o) => o.code === code)?.[lang] ?? code) : '');

  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<Users className="w-4 h-4" aria-hidden="true" />}
        title={tr('Company and business relationship')}
        description={tr('Who takes part in this bid and in which role. Roles belong to this bid only. A company’s certificates and references are used only for that company unless you record the basis.')}
      />
      {parties.length > 0 && (
        <ul className="divide-y divide-line">
          {parties.map((p) => (
            <li key={p.id} className="py-2.5 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p dir="auto" className="text-sm font-medium text-slate-900">
                  {p.name}
                </p>
                {!readOnly && (
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditing(p.id);
                        setForm({
                          name: p.name,
                          roles: p.roles,
                          relationship: p.relationship ?? '',
                          confirmed: p.relationshipStatus !== 'unconfirmed',
                          evidenceNote: p.evidenceNote,
                          responsibilities: p.responsibilities,
                          credentialBasis: p.credentialBasis,
                        });
                      }}
                    >
                      {tr('Edit')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => remove(p.id)}>
                      {tr('Remove')}
                    </Button>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {p.roles.map((r) => (
                  <Badge key={r}>{label(PARTY_ROLES, r)}</Badge>
                ))}
                {p.relationship && <Badge tone="brand">{label(RELATIONSHIPS, p.relationship)}</Badge>}
                {p.relationship && RELATED_PARTY_RELATIONSHIPS.has(p.relationship) && p.relationshipStatus === 'unconfirmed' && (
                  <Badge tone="warning">{tr('Relationship not confirmed')}</Badge>
                )}
              </div>
              {p.responsibilities && (
                <p dir="auto" className="text-xs text-slate-600">
                  {p.responsibilities}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <div className="space-y-3 rounded-lg border border-line p-3">
          <TextField label={tr('Company name')} value={form.name} maxLength={200} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <div>
            <p className="mb-1 text-xs font-medium text-slate-600">{tr('Roles in this bid')}</p>
            <div className="flex flex-wrap gap-1.5">
              {PARTY_ROLES.map((r) => {
                const on = form.roles.includes(r.code);
                return (
                  <button
                    key={r.code}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setForm({ ...form, roles: on ? form.roles.filter((x) => x !== r.code) : [...form.roles, r.code] })}
                    className={cx(
                      'rounded-full border px-2.5 py-1 text-xs',
                      on ? 'border-brand-600 bg-brand-600 text-white' : 'border-line bg-surface text-slate-700'
                    )}
                  >
                    {r[lang]}
                  </button>
                );
              })}
            </div>
          </div>
          <SelectField label={tr('Relationship to the bidder')} value={form.relationship} onChange={(e) => setForm({ ...form, relationship: e.target.value })}>
            <option value="">{tr('Not known yet')}</option>
            {RELATIONSHIPS.map((r) => (
              <option key={r.code} value={r.code}>
                {r[lang]}
              </option>
            ))}
          </SelectField>
          {form.relationship && (
            <CheckboxField
              label={related ? tr('I confirm this relationship (it may need to be disclosed in the bid)') : tr('I confirm this relationship')}
              checked={form.confirmed}
              onChange={(e) => setForm({ ...form, confirmed: e.target.checked })}
            />
          )}
          {form.confirmed && (
            <TextField
              label={tr('What shows it (optional)')}
              placeholder={tr('For example the CR extract or the JV agreement')}
              value={form.evidenceNote}
              maxLength={2000}
              onChange={(e) => setForm({ ...form, evidenceNote: e.target.value })}
            />
          )}
          <TextField label={tr('What this company delivers')} value={form.responsibilities} maxLength={4000} onChange={(e) => setForm({ ...form, responsibilities: e.target.value })} />
          <TextField
            label={tr('Basis for using its credentials (optional)')}
            hint={tr('Only if this bid may cite another company’s certificates, references or financials, and why.')}
            value={form.credentialBasis}
            maxLength={2000}
            onChange={(e) => setForm({ ...form, credentialBasis: e.target.value })}
          />
          <div className="flex gap-2">
            <Button variant="primary" size="sm" loading={busy} disabled={form.name.trim().length < 2} onClick={save}>
              {editing ? tr('Save company') : tr('Add company')}
            </Button>
            {editing && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEditing(null);
                  setForm(EMPTY_PARTY);
                }}
              >
                {tr('Cancel')}
              </Button>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

export function ProjectSetupPanel({ bidId, canEdit }: { bidId: string; canEdit: boolean }) {
  const { tr, lang } = useI18n();
  const toast = useToast();
  const [view, setView] = useState<ConfigurationView | null>(null);
  const [draft, setDraft] = useState<ProjectConfiguration | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmLanguage, setConfirmLanguage] = useState<string[] | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/bids/${bidId}/configuration`);
    const out = await readJson(res);
    if (res.ok) {
      const v = out as unknown as ConfigurationView;
      setView(v);
      setDraft(v.configuration);
    }
  }, [bidId]);

  useEffect(() => {
    void load();
  }, [load]);

  const dirty = useMemo(() => Boolean(view && draft && JSON.stringify(view.configuration) !== JSON.stringify(draft)), [view, draft]);

  const save = async (confirm = false) => {
    if (!draft) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/configuration`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ configuration: draft, changeNote: note, confirmLanguageChange: confirm }),
      });
      const out = await readJson(res);
      if (res.status === 409 && out.code === 'language_change_needs_confirmation') {
        setConfirmLanguage((out.documents as string[]) ?? []);
        return;
      }
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t save the project setup.')));
        return;
      }
      const v = out as unknown as ConfigurationView;
      setView(v);
      setDraft(v.configuration);
      setNote('');
      toast.success(tr('Project setup saved as version {0}.', v.version ?? 0));
    } finally {
      setSaving(false);
    }
  };

  const applySuggestion = (s: DetectedSuggestion) => {
    if (!draft) return;
    const next = structuredClone(draft);
    if (s.section === 'duration') {
      next.duration = { state: 'set', months: s.months ?? null, renewal: next.duration.renewal, origin: 'confirmed', evidence: s.evidence };
    } else if (s.section === 'technicalOutput' || s.section === 'commercialOutput') {
      next.languages[s.section] = { state: 'set', value: (s.values[0] as 'en' | 'ar' | 'bilingual') ?? null, origin: 'confirmed' };
    } else {
      const f = next[s.section];
      next[s.section] = { ...f, state: 'set', values: [...new Set([...f.values, ...s.values])], origin: 'confirmed', evidence: s.evidence };
    }
    setDraft(next);
  };

  if (!view || !draft) return null;
  const readOnly = !canEdit;
  const suggestionLabel = (s: DetectedSuggestion): string => {
    if (s.section === 'duration') return tr('{0} months', s.months ?? 0);
    const list =
      s.section === 'jurisdictions' ? JURISDICTIONS : s.section === 'industries' ? INDUSTRIES : s.section === 'procurementMethods' ? PROCUREMENT_METHODS : DOCUMENT_LANGUAGES;
    return s.values.map((v) => list.find((o) => o.code === v)?.[lang] ?? v).join(lang === 'ar' ? '، ' : ', ');
  };

  return (
    <div className="space-y-6">
      <Card className="space-y-5">
        <CardHeader
          icon={<Settings2 className="w-4 h-4" aria-hidden="true" />}
          title={tr('Project setup')}
          description={tr('Set only what you know. Anything can stay “not known yet” or be changed later; every save is kept as a version.')}
        />

        {view.questions.length > 0 && (
          <section className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5">
            <h3 className="text-[13px] font-semibold text-amber-950">{tr('Still to decide')}</h3>
            <ul className="space-y-1">
              {view.questions.map((q) => (
                <li key={q.key} className="flex gap-2 text-[13px] text-amber-950">
                  {q.severity === 'critical' && <Badge tone="danger">{tr('Needed')}</Badge>}
                  <span dir="auto">{tr(q.text, ...(q.args ?? []))}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {view.suggestions.length > 0 && !readOnly && (
          <section className="space-y-1.5">
            <h3 className="text-[13px] font-semibold text-slate-700">{tr('Read from the tender files')}</h3>
            <ul className="space-y-1.5">
              {view.suggestions.map((s, i) => (
                <li key={i} className="flex flex-wrap items-center gap-2 text-[13px]">
                  <span className="text-slate-600">{tr(SECTION_TITLE[s.section] ?? SECTION_TITLE[`languages.${s.section}`] ?? s.section)}:</span>
                  <strong dir="auto">{suggestionLabel(s)}</strong>
                  {s.confidence === 'low' && <Badge tone="warning">{tr('Check this')}</Badge>}
                  {s.evidence[0] && (
                    <span className="text-xs text-slate-500" title={s.evidence[0].excerpt} dir="auto">
                      {s.evidence[0].fileName}
                      {tr(', page')} {s.evidence[0].page}
                    </span>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => applySuggestion(s)}>
                    {tr('Use this')}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {SECTIONS.map((s) => (
          <ChoiceSection
            key={s.dim}
            title={s.title}
            hint={s.hint}
            options={s.options}
            field={draft[s.dim]}
            single={s.dim === 'detailLevel'}
            readOnly={readOnly}
            onChange={(next) => setDraft({ ...draft, [s.dim]: next })}
          />
        ))}

        <fieldset className="space-y-2 border-t border-line pt-4">
          <legend className="text-[13px] font-semibold text-slate-800">{tr('Contract duration and renewal')}</legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
            <TextField
              label={tr('Months')}
              type="number"
              min={1}
              max={600}
              disabled={readOnly}
              value={draft.duration.months ?? ''}
              onChange={(e) => {
                const months = e.target.value ? Math.max(1, Math.min(600, Math.round(Number(e.target.value)))) : null;
                setDraft({ ...draft, duration: { ...draft.duration, months, state: months || draft.duration.renewal ? 'set' : 'unknown', origin: 'user' } });
              }}
            />
            <TextField
              label={tr('Renewal or extension')}
              placeholder={tr('For example: one optional 12-month renewal')}
              disabled={readOnly}
              value={draft.duration.renewal}
              maxLength={300}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  duration: { ...draft.duration, renewal: e.target.value, state: draft.duration.months || e.target.value ? 'set' : 'unknown', origin: 'user' },
                })
              }
            />
          </div>
        </fieldset>

        <fieldset className="space-y-2 border-t border-line pt-4">
          <legend className="text-[13px] font-semibold text-slate-800">{tr('Languages')}</legend>
          <p className="text-xs text-slate-500">{tr('The screen language is your own setting in the header. Changing it never changes a document.')}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {LANGUAGE_SETTINGS.map((key) => (
              <SelectField
                key={key}
                label={tr(LANGUAGE_LABEL[key])}
                disabled={readOnly}
                value={draft.languages[key].value ?? ''}
                onChange={(e) => {
                  const value = (e.target.value || null) as 'en' | 'ar' | 'bilingual' | null;
                  setDraft({ ...draft, languages: { ...draft.languages, [key]: { state: value ? 'set' : 'unknown', value, origin: 'user' } } });
                }}
              >
                <option value="">{tr('Not known yet')}</option>
                {DOCUMENT_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l[lang]}
                  </option>
                ))}
              </SelectField>
            ))}
          </div>
        </fieldset>

        <TextAreaField
          label={tr('Additional project instructions')}
          rows={3}
          maxLength={8000}
          disabled={readOnly}
          value={draft.instructions}
          onChange={(e) => setDraft({ ...draft, instructions: e.target.value })}
        />

        {!readOnly && (
          <div className="flex flex-wrap items-end gap-2 border-t border-line pt-4">
            <TextField
              label={tr('What changed (optional)')}
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
              wrapperClassName="min-w-[16rem] flex-1"
            />
            <Button variant="primary" loading={saving} disabled={!dirty} onClick={() => save(false)}>
              {tr('Save project setup')}
            </Button>
          </div>
        )}

        {view.history.length > 0 && (
          <details className="border-t border-line pt-3">
            <summary className="flex cursor-pointer items-center gap-1.5 text-[13px] font-semibold text-slate-700">
              <History className="w-4 h-4" aria-hidden="true" />
              {tr('Change history')}
            </summary>
            <ul className="mt-2 space-y-1.5 text-xs text-slate-600">
              {view.history.map((h) => (
                <li key={h.version}>
                  <span className="nums">{tr('Version {0}', h.version)}</span> · {formatDateTime(h.createdAt, lang)}
                  {h.changedByName ? ` · ${h.changedByName}` : ''}
                  {h.changedSections.length > 0 && ` · ${h.changedSections.map((s) => tr(SECTION_TITLE[s] ?? s)).join(lang === 'ar' ? '، ' : ', ')}`}
                  {h.changeNote && (
                    <span dir="auto" className="block text-slate-500">
                      {h.changeNote}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </Card>

      <PartiesCard bidId={bidId} parties={view.parties} readOnly={readOnly} onChanged={load} />

      <ConfirmDialog
        open={confirmLanguage !== null}
        onCancel={() => setConfirmLanguage(null)}
        onConfirm={() => {
          setConfirmLanguage(null);
          void save(true);
        }}
        title={tr('Change the language of an approved document?')}
        confirmLabel={tr('Change language')}
        tone="danger"
      >
        <p className="text-sm text-slate-700">
          {tr('The approvals on this document will be withdrawn and it will need to be reviewed again. The document itself is not translated automatically.')}
        </p>
      </ConfirmDialog>
    </div>
  );
}
