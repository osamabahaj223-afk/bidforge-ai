'use client';

import React, { useState } from 'react';
import { ShieldCheck, AlertTriangle, CheckCircle2, Building2, Upload, FileText } from 'lucide-react';
import type { SessionContext, TemplateConfig } from '@/lib/types';

export interface AuditRow {
  id: string;
  event_type: string;
  actor_id: string | null;
  actor_email?: string | null;
  resource_type: string;
  resource_id: string;
  event_hash: string;
  created_at: string;
}

export interface ProviderConfigRow {
  provider_type: string;
  model_name: string;
  data_region: string;
  endpoint_url: string | null;
  allow_external_inference: number | boolean;
  training_opt_out: number | boolean;
  max_tokens_per_run: number;
  kill_switch: number | boolean;
}

export interface ApprovalPolicyRow {
  margin_floor_pct: string;
  allow_exception: number | boolean;
}

export interface RetentionPolicyRow {
  source_days: number;
  derived_days: number;
  export_days: number;
  legal_hold: number | boolean;
}

export interface DsrRow {
  id: string;
  record_type: string;
  subject_ref: string;
  status: string;
}

export interface CompanyProfileRow {
  id: string;
  profile_name: string;
  legal_name: string;
  display_name: string;
  registration_id: string;
  tax_id: string;
  address: string;
  contact_email: string;
  contact_phone: string;
  brand_color: string;
  header_text: string;
  footer_text: string;
  cover_subtitle: string;
  show_registration_id: number | boolean;
  show_tax_id: number | boolean;
  show_address: number | boolean;
  show_contact: number | boolean;
  status: string;
  is_default: number | boolean;
  version_number?: number;
  logo_name?: string | null;
}

export interface TemplateRow {
  id: string;
  name: string;
  client_segment: string;
  industry: string;
  proposal_type: string;
  document_scope?: 'technical' | 'commercial' | 'both';
  language_mode: string;
  status: string;
  is_default: number | boolean;
  source_docx_name: string | null;
  version_number?: number;
  layout_config_json?: string;
}

export interface AdminSettingsBundle {
  providerConfig: ProviderConfigRow | null;
  approvalPolicy: ApprovalPolicyRow | null;
  retentionPolicy: RetentionPolicyRow | null;
}

export function AdminClient({
  session,
  initialAudit,
  initialIntegrity,
  initialSettings,
  initialDsr,
  initialProfiles,
  initialTemplates,
}: {
  session: SessionContext;
  initialAudit: AuditRow[];
  initialIntegrity: { valid: boolean; totalEvents: number; reason?: string };
  initialSettings: AdminSettingsBundle;
  initialDsr: DsrRow[];
  initialProfiles: CompanyProfileRow[];
  initialTemplates: TemplateRow[];
}) {
  const [auditEvents, setAuditEvents] = useState<AuditRow[]>(initialAudit);
  const [integrity, setIntegrity] = useState(initialIntegrity);
  const [settings, setSettings] = useState<AdminSettingsBundle>(initialSettings);
  const [dsrList, setDsrList] = useState<DsrRow[]>(initialDsr);
  const [profiles, setProfiles] = useState<CompanyProfileRow[]>(initialProfiles);
  const [templates, setTemplates] = useState<TemplateRow[]>(initialTemplates);
  const [analyzedDraft, setAnalyzedDraft] = useState<{
    name: string;
    clientSegment: string;
    industry: string;
    proposalType: string;
    documentScope: 'technical' | 'commercial' | 'both';
    sourceDocxName: string | null;
    config: TemplateConfig;
  } | null>(null);
  const [marginFloor, setMarginFloor] = useState<string>(
    initialSettings.approvalPolicy?.margin_floor_pct ?? '22.00'
  );
  const [killSwitch, setKillSwitch] = useState<boolean>(
    Boolean(initialSettings.providerConfig?.kill_switch)
  );
  const [legalHold, setLegalHold] = useState<boolean>(
    Boolean(initialSettings.retentionPolicy?.legal_hold)
  );
  const [dsrSubject, setDsrSubject] = useState('');
  const [dsrType, setDsrType] = useState<'dsr_export' | 'dsr_delete' | 'incident'>('dsr_export');
  const [msg, setMsg] = useState<string | null>(null);

  // New Company Profile form state
  const [showNewProfile, setShowNewProfile] = useState(false);
  const [pName, setPName] = useState('');
  const [pLegal, setPLegal] = useState('');
  const [pDisplay, setPDisplay] = useState('');
  const [pRegId, setPRegId] = useState('');
  const [pTaxId, setPTaxId] = useState('');
  const [pColor, setPColor] = useState('#0f4c81');
  const [pShowReg, setPShowReg] = useState(false);
  const [pShowTax, setPShowTax] = useState(false);

  const isAdmin = session.role === 'admin';

  async function refreshAudit() {
    const res = await fetch('/api/audit');
    if (res.ok) {
      const d = await res.json();
      setAuditEvents(d.events ?? []);
      setIntegrity(d.integrity);
    }
  }

  async function refreshProfiles() {
    const res = await fetch('/api/admin/company-profiles');
    if (res.ok) {
      const d = await res.json();
      setProfiles(d.profiles ?? []);
    }
  }

  async function refreshTemplates() {
    const res = await fetch('/api/admin/templates');
    if (res.ok) {
      const d = await res.json();
      setTemplates(d.templates ?? []);
    }
  }

  async function handleAnalyzeDocx(file: File) {
    if (!isAdmin) return;
    setMsg(null);
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/admin/templates/analyze-docx', { method: 'POST', body: fd });
    const out = await res.json();
    if (!res.ok) {
      setMsg(`Template analysis failed: ${out.error}`);
      return;
    }
    setAnalyzedDraft({
      name: out.suggestedName,
      clientSegment: 'Enterprise & Public Sector',
      industry: 'IT & Consulting',
      proposalType:
        out.suggestedScope === 'commercial'
          ? 'Commercial Proposal'
          : out.suggestedScope === 'technical'
            ? 'Technical Proposal'
            : 'Reference Derived Proposal',
      documentScope: out.suggestedScope ?? 'both',
      sourceDocxName: out.sourceDocxName,
      config: out.config,
    });
    setMsg(
      `Analyzed "${out.sourceDocxName}": detected ${out.detectedHeadingsCount} section(s), ${out.detectedTablesCount} table(s), ${out.detectedAppendicesCount} appendix(ces). Review and save below.`
    );
  }

  async function handleSaveAnalyzedTemplate(approveImmediately: boolean) {
    if (!isAdmin || !analyzedDraft) return;
    const res = await fetch('/api/admin/templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: analyzedDraft.name,
        clientSegment: analyzedDraft.clientSegment,
        industry: analyzedDraft.industry,
        proposalType: analyzedDraft.proposalType,
        documentScope: analyzedDraft.documentScope,
        languageMode: analyzedDraft.config.languageMode,
        status: approveImmediately ? 'approved' : 'draft',
        sourceDocxName: analyzedDraft.sourceDocxName,
        layoutConfig: analyzedDraft.config,
      }),
    });
    if (res.ok) {
      setAnalyzedDraft(null);
      setMsg(`Saved reusable template "${analyzedDraft.name}" (${approveImmediately ? 'approved' : 'draft'}).`);
      await refreshTemplates();
      await refreshAudit();
    } else {
      const err = await res.json();
      setMsg(typeof err.error === 'string' ? err.error : 'Failed to save template');
    }
  }

  async function handleTemplateStatus(id: string, status: 'approved' | 'retired') {
    const res = await fetch('/api/admin/templates', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, status }),
    });
    if (res.ok) {
      setMsg(`Template updated to "${status}".`);
      await refreshTemplates();
      await refreshAudit();
    }
  }

  async function createProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    setMsg(null);
    const res = await fetch('/api/admin/company-profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileName: pName,
        legalName: pLegal,
        displayName: pDisplay,
        registrationId: pRegId,
        taxId: pTaxId,
        brandColor: pColor,
        showRegistrationId: pShowReg,
        showTaxId: pShowTax,
        status: 'draft',
      }),
    });
    if (res.ok) {
      setShowNewProfile(false);
      setPName('');
      setPLegal('');
      setPDisplay('');
      setPRegId('');
      setPTaxId('');
      setMsg('Company profile created in Draft status. Preview and enable when ready.');
      await refreshProfiles();
      await refreshAudit();
    } else {
      const err = await res.json();
      setMsg(typeof err.error === 'string' ? err.error : 'Profile creation failed');
    }
  }

  async function updateProfileStatusOrVisibility(
    id: string,
    patch: { status?: string; showRegistrationId?: boolean; showTaxId?: boolean }
  ) {
    if (!isAdmin) return;
    const res = await fetch('/api/admin/company-profiles', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...patch }),
    });
    if (res.ok) {
      setMsg('Company profile updated (new version recorded; historical approved bids unchanged).');
      await refreshProfiles();
      await refreshAudit();
    }
  }

  async function uploadLogo(profileId: string, file: File) {
    if (!isAdmin) return;
    const fd = new FormData();
    fd.append('logo', file);
    const res = await fetch(`/api/admin/company-profiles/${profileId}/logo`, {
      method: 'POST',
      body: fd,
    });
    const out = await res.json();
    if (res.ok) {
      setMsg(`Logo uploaded & validated (${out.mimeType}, v${out.versionNumber}).`);
      await refreshProfiles();
      await refreshAudit();
    } else {
      setMsg(`Logo rejected: ${out.error}`);
    }
  }

  async function saveGovernanceSettings() {
    if (!isAdmin || !settings.providerConfig || !settings.retentionPolicy) return;
    setMsg(null);
    const res = await fetch('/api/admin/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        approvalPolicy: {
          marginFloorPct: marginFloor,
          allowException: true,
        },
        providerConfig: {
          providerType: settings.providerConfig.provider_type,
          modelName: settings.providerConfig.model_name,
          dataRegion: settings.providerConfig.data_region,
          endpointUrl: settings.providerConfig.endpoint_url,
          allowExternalInference: Boolean(settings.providerConfig.allow_external_inference),
          trainingOptOut: Boolean(settings.providerConfig.training_opt_out),
          maxTokensPerRun: Number(settings.providerConfig.max_tokens_per_run),
          killSwitch,
        },
        retentionPolicy: {
          sourceDays: Number(settings.retentionPolicy.source_days),
          derivedDays: Number(settings.retentionPolicy.derived_days),
          exportDays: Number(settings.retentionPolicy.export_days),
          legalHold,
        },
      }),
    });
    if (res.ok) {
      setMsg('Tenant governance settings updated and logged to audit chain.');
      const sRes = await fetch('/api/admin/settings');
      if (sRes.ok) setSettings(await sRes.json());
      await refreshAudit();
    } else {
      const err = await res.json();
      setMsg(err.error || 'Settings update failed');
    }
  }

  async function createDsr(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    const res = await fetch('/api/admin/dsr', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recordType: dsrType, subjectRef: dsrSubject, notes: 'Logged via Admin Console' }),
    });
    if (res.ok) {
      setDsrSubject('');
      const dRes = await fetch('/api/admin/dsr');
      if (dRes.ok) setDsrList((await dRes.json()).records ?? []);
      await refreshAudit();
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Tenant Administration &amp; Tamper-Evident Audit</h1>
        <p className="text-sm text-slate-600">
          Manage company branding profiles, AI policies, margin guardrails, retention/legal holds, DSR requests, and audit chain verification.
        </p>
      </div>

      {msg && (
        <div role="status" className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
          {msg}
        </div>
      )}

      {/* Company Profiles & Document Branding */}
      {isAdmin && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Building2 className="w-5 h-5 text-sky-700" aria-hidden="true" />
              <div>
                <h2 className="text-base font-bold text-slate-900">Company Profiles &amp; Document Branding</h2>
                <p className="text-xs text-slate-500">
                  Sensitive identifiers (CR / Tax ID) are hidden from exported documents by default unless explicitly enabled. Profile edits never modify historical approved snapshots.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowNewProfile((v) => !v)}
              className="px-3 py-1.5 rounded-lg bg-sky-700 text-white text-xs font-semibold"
            >
              + New Company Profile
            </button>
          </div>

          {showNewProfile && (
            <form onSubmit={createProfile} className="grid md:grid-cols-3 gap-3 p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <input
                required
                placeholder="Profile Label (e.g. KSA Consulting Brand)"
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                className="px-2.5 py-1.5 rounded border border-slate-300 bg-white"
              />
              <input
                required
                placeholder="Legal Entity Name"
                value={pLegal}
                onChange={(e) => setPLegal(e.target.value)}
                className="px-2.5 py-1.5 rounded border border-slate-300 bg-white"
              />
              <input
                required
                placeholder="Display Brand Name"
                value={pDisplay}
                onChange={(e) => setPDisplay(e.target.value)}
                className="px-2.5 py-1.5 rounded border border-slate-300 bg-white"
              />
              <input
                placeholder="Registration / CR ID (hidden by default)"
                value={pRegId}
                onChange={(e) => setPRegId(e.target.value)}
                className="px-2.5 py-1.5 rounded border border-slate-300 bg-white"
              />
              <input
                placeholder="Tax / VAT ID (hidden by default)"
                value={pTaxId}
                onChange={(e) => setPTaxId(e.target.value)}
                className="px-2.5 py-1.5 rounded border border-slate-300 bg-white"
              />
              <input
                type="color"
                aria-label="Brand color"
                value={pColor}
                onChange={(e) => setPColor(e.target.value)}
                className="h-8 w-20 rounded border border-slate-300 bg-white"
              />
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={pShowReg} onChange={(e) => setPShowReg(e.target.checked)} />
                <span>Expose Registration ID on exports</span>
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={pShowTax} onChange={(e) => setPShowTax(e.target.checked)} />
                <span>Expose Tax ID on exports</span>
              </label>
              <div className="flex justify-end">
                <button type="submit" className="px-3 py-1.5 rounded bg-slate-900 text-white font-semibold">
                  Create Draft Profile
                </button>
              </div>
            </form>
          )}

          <div className="grid md:grid-cols-2 gap-4">
            {profiles.map((p) => (
              <div key={p.id} className="p-4 rounded-lg border border-slate-200 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-3 h-3 rounded-full inline-block"
                      style={{ backgroundColor: p.brand_color }}
                    />
                    <strong className="text-sm text-slate-900">{p.profile_name}</strong>
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">
                      v{p.version_number ?? 1}
                    </span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-semibold ${
                      p.status === 'enabled'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {p.status}
                  </span>
                </div>
                <div className="text-slate-600">
                  {p.legal_name} · Display: <strong>{p.display_name}</strong>
                </div>
                <div className="text-slate-500">
                  Logo: {p.logo_name ?? 'None uploaded'} · Show CR:{' '}
                  <strong>{Boolean(p.show_registration_id) ? 'Yes' : 'Hidden'}</strong> · Show Tax ID:{' '}
                  <strong>{Boolean(p.show_tax_id) ? 'Yes' : 'Hidden'}</strong>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <label className="px-2.5 py-1 rounded border border-slate-300 cursor-pointer inline-flex items-center gap-1 hover:bg-slate-50">
                    <Upload className="w-3 h-3" aria-hidden="true" />
                    <span>Upload Logo (PNG/JPG/SVG)</span>
                    <input
                      type="file"
                      accept=".png,.jpg,.jpeg,.svg"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) uploadLogo(p.id, f);
                      }}
                    />
                  </label>
                  {p.status !== 'enabled' && (
                    <button
                      type="button"
                      onClick={() => updateProfileStatusOrVisibility(p.id, { status: 'enabled' })}
                      className="px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold"
                    >
                      Enable Profile
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      updateProfileStatusOrVisibility(p.id, {
                        showRegistrationId: !Boolean(p.show_registration_id),
                      })
                    }
                    className="px-2.5 py-1 rounded border border-slate-300 font-medium"
                  >
                    {Boolean(p.show_registration_id) ? 'Hide CR ID' : 'Show CR ID'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Proposal Format Templates & Reference DOCX Analyzer */}
      {isAdmin && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileText className="w-5 h-5 text-sky-700" aria-hidden="true" />
              <div>
                <h2 className="text-base font-bold text-slate-900">Local Proposal Templates &amp; Reference DOCX Analyzer</h2>
                <p className="text-xs text-slate-500">
                  Upload an approved reference DOCX proposal to extract headings, numbering, tables, appendices, page size, and RTL layout as a reusable template.
                </p>
              </div>
            </div>
            <label className="px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Analyze Reference DOCX</span>
              <input
                type="file"
                accept=".docx"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleAnalyzeDocx(f);
                }}
              />
            </label>
          </div>

          {analyzedDraft && (
            <div className="p-4 rounded-lg bg-sky-50 border border-sky-200 space-y-3 text-xs">
              <div className="font-bold text-sky-950">Review Analyzed Template Structure ({analyzedDraft.sourceDocxName})</div>
              <div className="grid md:grid-cols-5 gap-3">
                <input
                  value={analyzedDraft.name}
                  onChange={(e) => setAnalyzedDraft({ ...analyzedDraft, name: e.target.value })}
                  placeholder="Template Name"
                  className="px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                />
                <select
                  aria-label="Template Document Scope"
                  value={analyzedDraft.documentScope}
                  onChange={(e) =>
                    setAnalyzedDraft({
                      ...analyzedDraft,
                      documentScope: e.target.value as 'technical' | 'commercial' | 'both',
                    })
                  }
                  className="px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                >
                  <option value="technical">Scope: Technical Proposal</option>
                  <option value="commercial">Scope: Commercial Proposal</option>
                  <option value="both">Scope: Technical &amp; Commercial</option>
                </select>
                <input
                  value={analyzedDraft.industry}
                  onChange={(e) => setAnalyzedDraft({ ...analyzedDraft, industry: e.target.value })}
                  placeholder="Industry"
                  className="px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                />
                <input
                  value={analyzedDraft.clientSegment}
                  onChange={(e) => setAnalyzedDraft({ ...analyzedDraft, clientSegment: e.target.value })}
                  placeholder="Client Segment"
                  className="px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                />
                <select
                  value={analyzedDraft.config.dateFormat}
                  onChange={(e) =>
                    setAnalyzedDraft({
                      ...analyzedDraft,
                      config: {
                        ...analyzedDraft.config,
                        dateFormat: e.target.value as TemplateConfig['dateFormat'],
                      },
                    })
                  }
                  className="px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                >
                  <option value="DD MMM YYYY">Date: DD MMM YYYY</option>
                  <option value="DD/MM/YYYY">Date: DD/MM/YYYY</option>
                  <option value="YYYY-MM-DD">Date: YYYY-MM-DD</option>
                </select>
              </div>
              <div className="text-slate-700">
                Page: <strong>{analyzedDraft.config.pageSize}</strong> · Margins: <strong>{analyzedDraft.config.marginsMm.top}mm</strong> · Font: <strong>{analyzedDraft.config.fontFamily}</strong> · Language: <strong>{analyzedDraft.config.languageMode}</strong>
              </div>
              <div className="space-y-1">
                <strong>Detected Sections ({analyzedDraft.config.sections.length}):</strong>
                <ul className="list-disc ps-5 text-slate-700">
                  {analyzedDraft.config.sections.map((s) => (
                    <li key={s.key}>
                      {s.numberPrefix} {s.title} ({s.rtlDirection.toUpperCase()})
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setAnalyzedDraft(null)}
                  className="px-3 py-1.5 rounded border border-slate-300 bg-white font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveAnalyzedTemplate(false)}
                  className="px-3 py-1.5 rounded border border-sky-300 bg-white text-sky-900 font-semibold"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveAnalyzedTemplate(true)}
                  className="px-3 py-1.5 rounded bg-emerald-700 text-white font-semibold"
                >
                  Save &amp; Approve Template
                </button>
              </div>
            </div>
          )}

          <div className="grid md:grid-cols-3 gap-4">
            {templates.map((t) => {
              const cfg =
                typeof t.layout_config_json === 'string'
                  ? (JSON.parse(t.layout_config_json) as TemplateConfig)
                  : null;
              return (
                <div key={t.id} className="p-4 rounded-lg border border-slate-200 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <strong className="text-slate-900">{t.name}</strong>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="px-2 py-0.5 rounded font-semibold bg-sky-100 text-sky-900 uppercase text-[10px]">
                        {t.document_scope ?? 'both'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded font-semibold ${
                          t.status === 'approved'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                      {t.status}
                    </span>
                    </div>
                  </div>
                  <div className="text-slate-600">
                    {t.industry} · {t.client_segment} · {t.language_mode.toUpperCase()}
                  </div>
                  {cfg && (
                    <div className="text-slate-500">
                      {cfg.pageSize} · {cfg.sections?.length ?? 0} sections · {cfg.dateFormat} · v{t.version_number ?? 1}
                    </div>
                  )}
                  <div className="flex gap-2 pt-1">
                    {t.status !== 'approved' && (
                      <button
                        type="button"
                        onClick={() => handleTemplateStatus(t.id, 'approved')}
                        className="px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold"
                      >
                        Approve
                      </button>
                    )}
                    {t.status !== 'retired' && (
                      <button
                        type="button"
                        onClick={() => handleTemplateStatus(t.id, 'retired')}
                        className="px-2.5 py-1 rounded border border-slate-300 text-slate-700"
                      >
                        Retire
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {isAdmin && (
        <div className="grid md:grid-cols-2 gap-6">
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">AI, Margin &amp; Retention Controls</h2>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Configurable Gross Margin Floor % (Demo default 22.00; not a statutory rule)
                </label>
                <input
                  value={marginFloor}
                  onChange={(e) => setMarginFloor(e.target.value)}
                  className="w-40 px-3 py-1.5 rounded border border-slate-300"
                />
              </div>

              <label className="flex items-center gap-2 font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={killSwitch}
                  onChange={(e) => setKillSwitch(e.target.checked)}
                />
                <span>AI Workflow Kill Switch (halts extraction &amp; drafting runs)</span>
              </label>

              <label className="flex items-center gap-2 font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={legalHold}
                  onChange={(e) => setLegalHold(e.target.checked)}
                />
                <span>Legal Hold Active (blocks DSR deletion requests)</span>
              </label>

              <div className="text-slate-500">
                Provider: <strong>{settings.providerConfig?.provider_type}</strong> · Region:{' '}
                <strong>{settings.providerConfig?.data_region}</strong> · Training Opt-Out:{' '}
                <strong>{Boolean(settings.providerConfig?.training_opt_out) ? 'Enabled' : 'Disabled'}</strong>
              </div>

              <button
                type="button"
                onClick={saveGovernanceSettings}
                className="px-4 py-2 rounded-lg bg-sky-700 text-white font-semibold"
              >
                Save Governance Settings
              </button>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">Privacy DSR &amp; Incident Register</h2>
            <form onSubmit={createDsr} className="flex flex-wrap gap-2 text-xs">
              <select
                value={dsrType}
                onChange={(e) => setDsrType(e.target.value as 'dsr_export' | 'dsr_delete' | 'incident')}
                className="px-2.5 py-1.5 rounded border border-slate-300"
              >
                <option value="dsr_export">PDPL DSR Export</option>
                <option value="dsr_delete">PDPL DSR Delete</option>
                <option value="incident">Security/Privacy Incident</option>
              </select>
              <input
                required
                value={dsrSubject}
                onChange={(e) => setDsrSubject(e.target.value)}
                placeholder="Subject email or incident reference..."
                className="flex-1 px-2.5 py-1.5 rounded border border-slate-300"
              />
              <button type="submit" className="px-3 py-1.5 rounded bg-slate-900 text-white font-semibold">
                Log Request
              </button>
            </form>

            <div className="space-y-1.5 max-h-40 overflow-y-auto text-xs">
              {dsrList.map((d) => (
                <div key={d.id} className="p-2 rounded border border-slate-200 flex justify-between">
                  <span>
                    <strong>{d.record_type}</strong> — {d.subject_ref}
                  </span>
                  <span className="font-mono text-[11px]">{d.status}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Audit Log & Hash Chain */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-sky-700" aria-hidden="true" />
            <h2 className="text-base font-bold text-slate-900">Append-Only Audit Trail</h2>
          </div>

          <div
            className={`px-3 py-1 rounded-full text-xs font-semibold flex items-center gap-1.5 ${
              integrity.valid
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-red-100 text-red-800'
            }`}
          >
            {integrity.valid ? (
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>
              {integrity.valid
                ? `Hash Chain Verified (${integrity.totalEvents} events)`
                : `Chain Tamper Alert: ${integrity.reason}`}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto max-h-96 overflow-y-auto border border-slate-200 rounded-lg">
          <table className="w-full text-xs text-start border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
              <tr>
                <th className="p-2.5 text-start">Timestamp</th>
                <th className="p-2.5 text-start">Event</th>
                <th className="p-2.5 text-start">Actor</th>
                <th className="p-2.5 text-start">Resource</th>
                <th className="p-2.5 text-start">SHA-256 Chain Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditEvents.map((ev) => (
                <tr key={ev.id}>
                  <td className="p-2.5 font-mono text-[11px] text-slate-500">
                    {String(ev.created_at).slice(0, 19)}
                  </td>
                  <td className="p-2.5 font-semibold text-slate-800">{ev.event_type}</td>
                  <td className="p-2.5 text-slate-600">{ev.actor_email ?? ev.actor_id ?? 'system'}</td>
                  <td className="p-2.5 text-slate-600">
                    {ev.resource_type}:{ev.resource_id}
                  </td>
                  <td className="p-2.5 font-mono text-[11px] text-slate-500">
                    {String(ev.event_hash).slice(0, 16)}…
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
