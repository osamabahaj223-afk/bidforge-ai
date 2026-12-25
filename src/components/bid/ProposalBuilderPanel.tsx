'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookMarked,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileSearch,
  ListTree,
  Lock,
  LockOpen,
  MapPin,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { Alert } from '../ui/Alert';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { controlClass } from '../ui/FormField';
import { apiErrorText, cx, readJson } from '../ui/cx';
import type { BidWorkspace } from './useBidWorkspace';

interface TocSectionItem {
  id: string;
  document_type: 'technical' | 'commercial';
  section_key: string;
  title: string;
  section_number: string;
  sort_order: number;
  classification: 'mandatory' | 'optional' | 'conditional';
  is_locked: number | boolean;
  owner_user_id: string | null;
  evidence_required: string;
  requirement_source: string;
  source_doc_name: string;
  source_ref: string;
  generation_status: string;
  current_version_id: string | null;
}

interface RequirementItem {
  id: string;
  stable_code: string;
  text: string;
  category: string;
  mandatory: number | boolean;
  review_status: string;
  mapped_document_type: 'technical' | 'commercial' | 'both';
  mapped_section_key: string | null;
  unmapped_review_required: number | boolean;
  owner_id: string | null;
  source_file_name: string | null;
  location_page: number;
  location_section: string;
}

interface MemberItem {
  id: string;
  name: string;
  email: string;
  role: string;
}

interface IndustryPackItem {
  packKey: string;
  name: string;
  description: string;
}

interface MasterDefItem {
  key: string;
  masterOrder: number;
  group: string;
  title: string;
  description: string;
  defaultClassification: 'mandatory' | 'optional' | 'conditional';
  evidenceRequired: string;
}

interface TenderAnalysisView {
  clientName: string;
  projectTitle: string;
  tenderReference: string;
  submissionDeadline: string | null;
  prescribedFormat: string;
  industryPackKey: string;
  evaluationCriteria: Array<{ criterion: string; weight: string; source: string }>;
  requiredCertificates: Array<{ name: string; status: string; source: string }>;
  requiredPersonnel: Array<{ role: string; source: string }>;
  bondsAndTerms: {
    bidBondMentioned: boolean;
    performanceBondMentioned: boolean;
    validityDays: number | null;
    vatMentioned: boolean;
    liquidatedDamagesMentioned: boolean;
    advancePaymentMentioned: boolean;
    retentionMentioned: boolean;
  };
  addendaSummary: Array<{ fileName: string; uploadedAt: string }>;
  conflictsAndGaps: Array<{ kind: 'gap' | 'conflict'; message: string }>;
  analyzedAt: string;
}

type BuilderStep = 'analysis' | 'toc' | 'mapping' | 'generate' | 'review' | 'export';

const STEPS: Array<{ key: BuilderStep; num: number; label: string }> = [
  { key: 'analysis', num: 1, label: 'Tender Analysis' },
  { key: 'toc', num: 2, label: 'TOC Generation' },
  { key: 'mapping', num: 3, label: 'Requirement Mapping' },
  { key: 'generate', num: 4, label: 'Content Generation' },
  { key: 'review', num: 5, label: 'Review & Approval' },
  { key: 'export', num: 6, label: 'Final Export' },
];

export function ProposalBuilderPanel({ ws }: { ws: BidWorkspace }) {
  const [expanded, setExpanded] = useState(false);
  const [step, setStep] = useState<BuilderStep>('analysis');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [analysis, setAnalysis] = useState<TenderAnalysisView | null>(null);
  const [techSections, setTechSections] = useState<TocSectionItem[]>([]);
  const [commSections, setCommSections] = useState<TocSectionItem[]>([]);
  const [requirements, setRequirements] = useState<RequirementItem[]>([]);
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [packs, setPacks] = useState<IndustryPackItem[]>([]);
  const [masterTech, setMasterTech] = useState<MasterDefItem[]>([]);
  const [masterComm, setMasterComm] = useState<MasterDefItem[]>([]);

  const [selectedPackKey, setSelectedPackKey] = useState('it_si');
  const [importOpen, setImportOpen] = useState(false);
  const [rawTocText, setRawTocText] = useState('');
  const [templateName, setTemplateName] = useState('');
  const [selectedMasterKey, setSelectedMasterKey] = useState('');

  const loadTocData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/bids/${ws.bid.id}/toc`);
      const data = (await readJson(res)) as {
        analysis?: TenderAnalysisView | null;
        technicalSections?: TocSectionItem[];
        commercialSections?: TocSectionItem[];
        requirements?: RequirementItem[];
        members?: MemberItem[];
        industryPacks?: IndustryPackItem[];
        masterLibrary?: { technical: MasterDefItem[]; commercial: MasterDefItem[] };
      } | null;
      if (res.ok && data) {
        setAnalysis(data.analysis ?? null);
        if (data.analysis?.industryPackKey) setSelectedPackKey(data.analysis.industryPackKey);
        setTechSections(data.technicalSections ?? []);
        setCommSections(data.commercialSections ?? []);
        setRequirements(data.requirements ?? []);
        setMembers(data.members ?? []);
        setPacks(data.industryPacks ?? []);
        setMasterTech(data.masterLibrary?.technical ?? []);
        setMasterComm(data.masterLibrary?.commercial ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [ws.bid.id]);

  useEffect(() => {
    if (expanded) {
      void loadTocData();
    }
  }, [expanded, loadTocData]);

  const activeSections = ws.docType === 'commercial' ? commSections : techSections;
  const activeMaster = ws.docType === 'commercial' ? masterComm : masterTech;
  const existingKeys = new Set(activeSections.map((s) => s.section_key));
  const availableMaster = activeMaster.filter((m) => !existingKeys.has(m.key));

  async function runPost(payload: Record<string, unknown>, busyKey: string, successMsg: string) {
    setBusy(busyKey);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/bids/${ws.bid.id}/toc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await readJson(res);
      if (!res.ok) {
        setError(apiErrorText(data, 'Operation failed'));
        return false;
      }
      await loadTocData();
      await ws.refresh();
      setNotice(successMsg);
      return true;
    } finally {
      setBusy(null);
    }
  }

  async function runPatch(payload: Record<string, unknown>, busyKey: string) {
    setBusy(busyKey);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/bids/${ws.bid.id}/toc`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await readJson(res);
      if (!res.ok) {
        setError(apiErrorText(data, 'TOC update failed'));
        return;
      }
      await loadTocData();
      await ws.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function mapSingleRequirement(reqId: string, sectionKey: string) {
    setBusy(`map-${reqId}`);
    setError(null);
    try {
      const res = await fetch(`/api/bids/${ws.bid.id}/requirements/${reqId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mappedDocumentType: ws.docType,
          mappedSectionKey: sectionKey || null,
          unmappedReviewRequired: !sectionKey,
        }),
      });
      if (!res.ok) {
        const data = await readJson(res);
        setError(apiErrorText(data, 'Could not update requirement mapping'));
        return;
      }
      await loadTocData();
      await ws.refresh();
    } finally {
      setBusy(null);
    }
  }

  const docRequirements = requirements.filter(
    (r) =>
      r.mapped_document_type === ws.docType ||
      r.mapped_document_type === 'both' ||
      (ws.docType === 'commercial' ? r.category === 'Commercial' : r.category !== 'Commercial')
  );

  return (
    <Card padded={false} className="overflow-hidden border-brand-200/80">
      <div className="px-4 py-3 bg-slate-50/80 border-b border-line flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ListTree className="w-4 h-4 text-brand-700" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Guided Proposal Builder ({ws.docType === 'commercial' ? 'Commercial' : 'Technical'})
            </h2>
            <p className="text-xs text-slate-600">
              Tender Analysis → Tender-Specific TOC → Requirement Mapping → Grounded Drafting → Review & Export
            </p>
          </div>
        </div>
        <Button size="sm" variant="secondary" onClick={() => setExpanded((v) => !v)}>
          {expanded ? 'Hide Builder' : 'Open Proposal Builder'}
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </Button>
      </div>

      {expanded && (
        <div className="p-4 space-y-4">
          <nav aria-label="Proposal builder steps" className="flex flex-wrap gap-1.5 border-b border-line pb-3">
            {STEPS.map((s) => (
              <button
                key={s.key}
                type="button"
                onClick={() => setStep(s.key)}
                className={cx(
                  'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                  step === s.key
                    ? 'bg-brand-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                )}
              >
                <span className="font-mono">{s.num}.</span>
                <span>{s.label}</span>
              </button>
            ))}
          </nav>

          {error && <Alert tone="danger">{error}</Alert>}
          {notice && <Alert tone="success">{notice}</Alert>}

          {loading && !analysis && techSections.length === 0 ? (
            <p className="text-xs text-slate-500">Loading proposal builder…</p>
          ) : null}

          {step === 'analysis' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Industry Template Pack</label>
                    <select
                      className={controlClass}
                      value={selectedPackKey}
                      onChange={(e) => setSelectedPackKey(e.target.value)}
                    >
                      {packs.map((p) => (
                        <option key={p.packKey} value={p.packKey}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Button
                    size="sm"
                    variant="primary"
                    loading={busy === 'analyze'}
                    onClick={() =>
                      void runPost(
                        { action: 'analyze', industryPackKey: selectedPackKey },
                        'analyze',
                        'Tender analysis refreshed from uploaded documents.'
                      )
                    }
                  >
                    <FileSearch className="w-4 h-4" />
                    Analyze Tender
                  </Button>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={busy === 'generate'}
                  onClick={async () => {
                    const ok = await runPost(
                      { action: 'generate', documentType: ws.docType, industryPackKey: selectedPackKey },
                      'generate',
                      `Generated tender-specific ${ws.docType} TOC.`
                    );
                    if (ok) setStep('toc');
                  }}
                >
                  <Sparkles className="w-4 h-4" />
                  Generate {ws.docType === 'commercial' ? 'Commercial' : 'Technical'} TOC
                </Button>
              </div>

              {analysis ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="rounded-lg border border-line p-3 space-y-1.5">
                    <p className="font-semibold text-slate-900">Tender Profile & Format</p>
                    <p><span className="text-slate-500">Client:</span> {analysis.clientName}</p>
                    <p><span className="text-slate-500">Reference:</span> {analysis.tenderReference}</p>
                    <p><span className="text-slate-500">Format:</span> {analysis.prescribedFormat}</p>
                    <p>
                      <span className="text-slate-500">Bonds/Terms:</span>{' '}
                      Bid Bond: {analysis.bondsAndTerms.bidBondMentioned ? 'Mentioned' : 'Not detected'} ·{' '}
                      Perf. Bond: {analysis.bondsAndTerms.performanceBondMentioned ? 'Mentioned' : 'Not detected'} ·{' '}
                      Validity: {analysis.bondsAndTerms.validityDays ? `${analysis.bondsAndTerms.validityDays} days` : 'Unspecified'}
                    </p>
                  </div>

                  <div className="rounded-lg border border-line p-3 space-y-1.5">
                    <p className="font-semibold text-slate-900">Evaluation, Certificates & Gaps</p>
                    <p>
                      <span className="text-slate-500">Evaluation weights:</span>{' '}
                      {analysis.evaluationCriteria.length > 0
                        ? analysis.evaluationCriteria.map((c) => `${c.criterion} (${c.weight})`).join(', ')
                        : 'None extracted'}
                    </p>
                    <p>
                      <span className="text-slate-500">Required certificates (verify):</span>{' '}
                      {analysis.requiredCertificates.length > 0
                        ? analysis.requiredCertificates.map((c) => c.name).join(', ')
                        : 'None detected'}
                    </p>
                    <p>
                      <span className="text-slate-500">Required personnel:</span>{' '}
                      {analysis.requiredPersonnel.length > 0
                        ? analysis.requiredPersonnel.map((p) => p.role).join(', ')
                        : 'None detected'}
                    </p>
                    {analysis.conflictsAndGaps.length > 0 && (
                      <ul className="list-disc ps-4 text-amber-800 space-y-0.5">
                        {analysis.conflictsAndGaps.map((g, i) => (
                          <li key={i}>{g.message}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-600">
                  Click <strong>Analyze Tender</strong> to extract submission format, evaluation criteria, certificates, CVs, bonds, and gaps before generating the TOC.
                </p>
              )}
            </div>
          )}

          {step === 'toc' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    loading={busy === 'generate'}
                    onClick={() =>
                      void runPost(
                        { action: 'generate', documentType: ws.docType, industryPackKey: selectedPackKey },
                        'generate',
                        `Generated ${ws.docType} TOC from tender analysis.`
                      )
                    }
                  >
                    <Sparkles className="w-4 h-4" />
                    Regenerate Tender TOC
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setImportOpen((v) => !v)}>
                    <Upload className="w-4 h-4" />
                    Import Client TOC
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    className={controlClass}
                    value={selectedMasterKey}
                    onChange={(e) => setSelectedMasterKey(e.target.value)}
                  >
                    <option value="">Add from master library ({availableMaster.length} available)…</option>
                    {availableMaster.map((m) => (
                      <option key={m.key} value={m.key}>
                        {m.group}: {m.title}
                      </option>
                    ))}
                  </select>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!selectedMasterKey || busy !== null}
                    onClick={async () => {
                      const def = activeMaster.find((m) => m.key === selectedMasterKey);
                      if (!def) return;
                      await runPatch(
                        {
                          operation: 'add',
                          documentType: ws.docType,
                          title: def.title,
                          classification: def.defaultClassification,
                          isLocked: def.defaultClassification === 'mandatory',
                          description: def.description,
                          evidenceRequired: def.evidenceRequired,
                          masterKey: def.key,
                        },
                        'add-master'
                      );
                      setSelectedMasterKey('');
                    }}
                  >
                    <Plus className="w-4 h-4" />
                    Add
                  </Button>
                </div>
              </div>

              {importOpen && (
                <div className="rounded-lg border border-line bg-slate-50 p-3 space-y-2">
                  <p className="text-xs font-medium text-slate-800">
                    Paste Client-Prescribed TOC (one heading per line; client order overrides BidForge defaults):
                  </p>
                  <textarea
                    rows={4}
                    className={cx(controlClass, 'w-full font-mono text-xs')}
                    placeholder={'1. Transmittal Letter\n2. Technical Architecture\n3. Saudization & Local Content'}
                    value={rawTocText}
                    onChange={(e) => setRawTocText(e.target.value)}
                  />
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="primary"
                      loading={busy === 'import'}
                      disabled={!rawTocText.trim()}
                      onClick={async () => {
                        const ok = await runPost(
                          { action: 'import_client_toc', documentType: ws.docType, rawTocText },
                          'import',
                          'Client-prescribed TOC imported.'
                        );
                        if (ok) {
                          setRawTocText('');
                          setImportOpen(false);
                        }
                      }}
                    >
                      Apply Client TOC
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setImportOpen(false)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto border border-line rounded-lg">
                <table className="w-full text-xs text-start">
                  <thead className="bg-slate-50 text-slate-600 border-b border-line">
                    <tr>
                      <th className="px-3 py-2 text-start">#</th>
                      <th className="px-3 py-2 text-start">Section Title</th>
                      <th className="px-3 py-2 text-start">Type</th>
                      <th className="px-3 py-2 text-start">Owner</th>
                      <th className="px-3 py-2 text-start">Source</th>
                      <th className="px-3 py-2 text-end">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {activeSections.map((sec) => {
                      const locked = Boolean(sec.is_locked);
                      return (
                        <tr key={sec.id} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2 font-mono">{sec.section_number}</td>
                          <td className="px-3 py-2 font-medium text-slate-900">
                            {sec.title}
                            {sec.evidence_required && (
                              <span className="block text-[11px] font-normal text-slate-500">
                                Evidence: {sec.evidence_required}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <select
                              className={controlClass}
                              value={sec.classification || 'mandatory'}
                              onChange={(e) =>
                                void runPatch(
                                  {
                                    operation: 'update',
                                    sectionId: sec.id,
                                    classification: e.target.value,
                                  },
                                  `cls-${sec.id}`
                                )
                              }
                            >
                              <option value="mandatory">Mandatory</option>
                              <option value="conditional">Conditional</option>
                              <option value="optional">Optional</option>
                            </select>
                          </td>
                          <td className="px-3 py-2">
                            <select
                              className={controlClass}
                              value={sec.owner_user_id ?? ''}
                              onChange={(e) =>
                                void runPatch(
                                  {
                                    operation: 'update',
                                    sectionId: sec.id,
                                    ownerUserId: e.target.value || null,
                                  },
                                  `own-${sec.id}`
                                )
                              }
                            >
                              <option value="">Unassigned</option>
                              {members.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-3 py-2 text-slate-500">
                            {sec.source_doc_name
                              ? `${sec.source_doc_name} ${sec.source_ref}`.trim()
                              : sec.requirement_source || 'template'}
                          </td>
                          <td className="px-3 py-2 text-end">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                title={locked ? 'Unlock section' : 'Lock mandatory section'}
                                className="p-1 rounded hover:bg-slate-200"
                                onClick={() =>
                                  void runPatch(
                                    { operation: 'update', sectionId: sec.id, isLocked: !locked },
                                    `lock-${sec.id}`
                                  )
                                }
                              >
                                {locked ? (
                                  <Lock className="w-3.5 h-3.5 text-amber-700" />
                                ) : (
                                  <LockOpen className="w-3.5 h-3.5 text-slate-400" />
                                )}
                              </button>
                              <button
                                type="button"
                                title="Move up"
                                className="p-1 rounded hover:bg-slate-200"
                                onClick={() =>
                                  void runPatch(
                                    { operation: 'update', sectionId: sec.id, moveDirection: 'up' },
                                    `up-${sec.id}`
                                  )
                                }
                              >
                                <ArrowUp className="w-3.5 h-3.5 text-slate-600" />
                              </button>
                              <button
                                type="button"
                                title="Move down"
                                className="p-1 rounded hover:bg-slate-200"
                                onClick={() =>
                                  void runPatch(
                                    { operation: 'update', sectionId: sec.id, moveDirection: 'down' },
                                    `dn-${sec.id}`
                                  )
                                }
                              >
                                <ArrowDown className="w-3.5 h-3.5 text-slate-600" />
                              </button>
                              <button
                                type="button"
                                title={locked ? 'Unlock to remove' : 'Remove section'}
                                disabled={locked}
                                className="p-1 rounded hover:bg-rose-100 disabled:opacity-40"
                                onClick={() =>
                                  void runPatch(
                                    { operation: 'remove', sectionId: sec.id },
                                    `rm-${sec.id}`
                                  )
                                }
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-700" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="text"
                  className={controlClass}
                  placeholder="Save TOC as reusable template name…"
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!templateName.trim()}
                  loading={busy === 'save_template'}
                  onClick={async () => {
                    const ok = await runPost(
                      {
                        action: 'save_template',
                        documentType: ws.docType,
                        templateName: templateName.trim(),
                      },
                      'save_template',
                      `Saved TOC as reusable template "${templateName.trim()}".`
                    );
                    if (ok) setTemplateName('');
                  }}
                >
                  <BookMarked className="w-4 h-4" />
                  Save as Template
                </Button>
              </div>
            </div>
          )}

          {step === 'mapping' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-slate-600">
                  Map every tender requirement to its assigned {ws.docType} TOC section with source citation and status.
                </p>
                <Button
                  size="sm"
                  variant="primary"
                  loading={busy === 'map_requirements'}
                  onClick={() =>
                    void runPost(
                      { action: 'map_requirements' },
                      'map_requirements',
                      'Requirements auto-mapped to generated TOC sections.'
                    )
                  }
                >
                  <MapPin className="w-4 h-4" />
                  Auto-Map to TOC
                </Button>
              </div>

              <div className="overflow-x-auto border border-line rounded-lg">
                <table className="w-full text-xs text-start">
                  <thead className="bg-slate-50 text-slate-600 border-b border-line">
                    <tr>
                      <th className="px-3 py-2 text-start">ID</th>
                      <th className="px-3 py-2 text-start">Requirement</th>
                      <th className="px-3 py-2 text-start">Source Citation</th>
                      <th className="px-3 py-2 text-start">Assigned Section</th>
                      <th className="px-3 py-2 text-start">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {docRequirements.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2 font-mono font-semibold">{r.stable_code}</td>
                        <td className="px-3 py-2 text-slate-800 max-w-md">{r.text}</td>
                        <td className="px-3 py-2 text-slate-500">
                          {r.source_file_name ?? 'Tender'} (p.{r.location_page}
                          {r.location_section ? `, ${r.location_section}` : ''})
                        </td>
                        <td className="px-3 py-2">
                          <select
                            className={controlClass}
                            value={r.mapped_section_key ?? ''}
                            onChange={(e) => void mapSingleRequirement(r.id, e.target.value)}
                          >
                            <option value="">Unmapped (Review Required)</option>
                            {activeSections.map((s) => (
                              <option key={s.id} value={s.section_key}>
                                {s.section_number} {s.title}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-3 py-2">
                          <Badge tone={r.review_status === 'compliant' ? 'success' : 'warning'}>
                            {r.review_status}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {step === 'generate' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-3 bg-slate-50/60">
              <div className="text-xs text-slate-700">
                <p className="font-semibold text-slate-900">
                  {activeSections.filter((s) => Boolean(s.current_version_id)).length} of {activeSections.length}{' '}
                  sections drafted
                </p>
                <p>
                  Drafts pull from approved Company Knowledge and mapped requirements, inserting placeholders when verified evidence is missing.
                </p>
              </div>
              <Button
                size="sm"
                variant="primary"
                loading={ws.pending === 'draft-all'}
                onClick={() => void ws.draftAll(ws.docType)}
              >
                <RefreshCw className="w-4 h-4" />
                Draft All {ws.docType === 'commercial' ? 'Commercial' : 'Technical'} Sections
              </Button>
            </div>
          )}

          {step === 'review' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-3 bg-slate-50/60">
              <div className="text-xs text-slate-700">
                <p className="font-semibold text-slate-900">Section-Level Review & Version-Bound Approvals</p>
                <p>Edit any section below, or open the Approval Gate to record Technical / Commercial / Executive sign-offs.</p>
              </div>
              <Button size="sm" variant="primary" onClick={() => ws.setStep('review')}>
                <ShieldCheck className="w-4 h-4" />
                Open Review & Approvals
              </Button>
            </div>
          )}

          {step === 'export' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-3 bg-slate-50/60">
              <div className="text-xs text-slate-700">
                <p className="font-semibold text-slate-900">Separate Technical & Commercial Export Package</p>
                <p>Exports include automatic TOC, branding, page numbering, two-envelope price leakage scanning, and DOCX/PDF/XLSX formats.</p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => ws.loadPreview(ws.docType)}>
                  <CheckCircle2 className="w-4 h-4" />
                  Preview {ws.docType === 'commercial' ? 'Commercial' : 'Technical'}
                </Button>
                <Button size="sm" variant="primary" onClick={() => ws.setStep('review')}>
                  Go to Export Gate
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
