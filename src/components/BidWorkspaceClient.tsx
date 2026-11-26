'use client';

import React, { useState, useCallback } from 'react';
import {
  FileUp,
  ListChecks,
  BookOpen,
  Calculator,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Download,
  RefreshCw,
  Sparkles,
  Lock,
  Eye,
  Edit3,
  Plus,
  ArrowUp,
  ArrowDown,
  Trash2,
} from 'lucide-react';
import type { SessionContext } from '@/lib/types';
import { RichSectionView } from './RichSectionView';

interface BidWorkspaceProps {
  session: SessionContext;
  bidId: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  initialData: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  initialKnowledge: any[];
}

type TabKey = 'files' | 'matrix' | 'drafting' | 'estimate' | 'governance';
type ProposalDocType = 'technical' | 'commercial';

export function BidWorkspaceClient({
  session,
  bidId,
  initialData,
  initialKnowledge,
}: BidWorkspaceProps) {
  const [data, setData] = useState(initialData);
  const [knowledge, setKnowledge] = useState(initialKnowledge);
  const [activeTab, setActiveTab] = useState<TabKey>('files');
  const [activeDocType, setActiveDocType] = useState<ProposalDocType>('technical');
  const [previewDocType, setPreviewDocType] = useState<ProposalDocType>('technical');
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Upload state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // Section editor state
  const initialTechSec = (initialData.sections ?? []).find(
    (s: { document_type?: string }) => (s.document_type ?? 'technical') === 'technical'
  );
  const [activeSectionId, setActiveSectionId] = useState<string>(
    initialTechSec?.id ?? initialData.sections?.[0]?.id ?? ''
  );
  const [sectionDraftText, setSectionDraftText] = useState<string>(
    initialTechSec?.content ?? initialData.sections?.[0]?.content ?? ''
  );
  const [diffView, setDiffView] = useState<{ prev: string; next: string } | null>(null);

  // Estimator state
  const defaultRateRoles = (() => {
    const firstCard = initialData.rateVersions?.[0];
    if (!firstCard) return [];
    return typeof firstCard.roles_json === 'string'
      ? JSON.parse(firstCard.roles_json)
      : firstCard.roles_json;
  })();

  const initialLines = (() => {
    if (initialData.estimate?.line_items_json) {
      return typeof initialData.estimate.line_items_json === 'string'
        ? JSON.parse(initialData.estimate.line_items_json)
        : initialData.estimate.line_items_json;
    }
    const role0 = defaultRateRoles[0] ?? {
      roleCode: 'SOL_ARCH',
      roleName: 'Principal Solution Architect',
      unit: 'day',
      unitSellRate: '4800.00',
      unitCostRate: '2900.00',
    };
    return [
      {
        id: 'line_1',
        roleCode: role0.roleCode,
        roleName: role0.roleName,
        quantity: '20',
        unit: role0.unit || 'day',
        unitSellRate: role0.unitSellRate,
        unitCostRate: role0.unitCostRate,
        discountPct: '0',
        sourceRef: 'Phase 1 Architecture & Integration',
      },
    ];
  })();

  const [lineItems, setLineItems] = useState(initialLines);
  const [overallDiscountPct, setOverallDiscountPct] = useState<string>(
    initialData.estimate?.overall_discount_pct ?? '0'
  );
  const [assumptions, setAssumptions] = useState<string>(
    initialData.estimate?.assumptions ?? 'Assumes client provides OIDC staging metadata and Arabic copy sign-off within 5 business days.'
  );
  const [exclusions, setExclusions] = useState<string>(
    initialData.estimate?.exclusions ?? 'Excludes third-party software licenses, hardware procurement, and on-site travel outside Riyadh.'
  );

  // Approval state
  const [approvalReason, setApprovalReason] = useState('');
  const [isExceptionApproval, setIsExceptionApproval] = useState(false);

  // Branding & full proposal preview state
  const [brandingPreviewHtml, setBrandingPreviewHtml] = useState<string | null>(null);
  const [fullPreviewHtml, setFullPreviewHtml] = useState<string | null>(null);
  const [draftViewMode, setDraftViewMode] = useState<'formatted' | 'edit'>('formatted');
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [renamingTitle, setRenamingTitle] = useState('');

  const refreshWorkspace = useCallback(async () => {
    const [res, kRes] = await Promise.all([
      fetch(`/api/bids/${bidId}`),
      fetch('/api/knowledge'),
    ]);
    if (res.ok) {
      const next = await res.json();
      setData(next);
      const currentSec = next.sections?.find((s: { id: string }) => s.id === activeSectionId);
      if (currentSec) {
        setSectionDraftText(currentSec.content ?? '');
      }
    }
    if (kRes.ok) {
      const kData = await kRes.json();
      setKnowledge(kData.assets ?? []);
    }
  }, [bidId, activeSectionId]);

  function handleSwitchDocumentType(docType: ProposalDocType) {
    setActiveDocType(docType);
    setDiffView(null);
    const matching = (data.sections ?? []).filter(
      (s: { document_type?: string }) => (s.document_type ?? 'technical') === docType
    );
    const first = matching[0];
    if (first) {
      setActiveSectionId(first.id);
      setSectionDraftText(first.content ?? '');
      setRenamingTitle(first.title ?? '');
    } else {
      setActiveSectionId('');
      setSectionDraftText('');
      setRenamingTitle('');
    }
  }

  async function handleUploadAndProcess(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedFile) return;
    setBusy(true);
    setBanner(null);
    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('sourceType', 'rfp');
      fd.append('classification', 'confidential');

      const upRes = await fetch(`/api/bids/${bidId}/files`, { method: 'POST', body: fd });
      const upData = await upRes.json();
      if (!upRes.ok) {
        setBanner({ type: 'err', text: upData.error || 'Upload rejected' });
        return;
      }

      const procRes = await fetch(`/api/bids/${bidId}/files/${upData.file.id}/process`, {
        method: 'POST',
      });
      const procData = await procRes.json();
      if (!procRes.ok) {
        setBanner({ type: 'err', text: procData.error || 'Parsing failed' });
        return;
      }

      setBanner({
        type: 'ok',
        text: `File uploaded & parsed (${procData.pages} page(s), ${procData.insertedCount} requirement(s) extracted).`,
      });
      setSelectedFile(null);
      await refreshWorkspace();
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateRequirement(
    reqId: string,
    patch: {
      reviewStatus?: string;
      responseText?: string;
      riskLevel?: string;
      mappedSectionKey?: string | null;
      mappedDocumentType?: 'technical' | 'commercial' | 'both';
    }
  ) {
    setBusy(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/requirements/${reqId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const d = await res.json();
        setBanner({ type: 'err', text: d.error || 'Failed to update requirement' });
        return;
      }
      setBanner({ type: 'ok', text: 'Requirement updated and document version snapshots refreshed.' });
      await refreshWorkspace();
    } finally {
      setBusy(false);
    }
  }

  async function handleAutoMapRequirements() {
    setBusy(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/requirements/map`, { method: 'POST' });
      const d = await res.json();
      if (res.ok) {
        setBanner({
          type: 'ok',
          text: `Mapped ${d.mappedCount} requirement(s); ${d.unmappedCount} flagged for section review.`,
        });
        await refreshWorkspace();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleAddSection(
    title: string,
    isOptional = true,
    mapReqId?: string,
    documentType: ProposalDocType = activeDocType
  ) {
    if (!title.trim()) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/sections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentType, title: title.trim(), isOptional }),
      });
      const d = await res.json();
      if (res.ok) {
        if (mapReqId && d.sectionKey) {
          await fetch(`/api/bids/${bidId}/requirements/${mapReqId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mappedSectionKey: d.sectionKey, mappedDocumentType: documentType }),
          });
        }
        setNewSectionTitle('');
        setActiveSectionId(d.sectionId);
        setBanner({ type: 'ok', text: `Added ${documentType} section "${title.trim()}".` });
        await refreshWorkspace();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handlePatchSectionMeta(
    sectionId: string,
    patch: { title?: string; isOptional?: boolean; moveDirection?: 'up' | 'down' }
  ) {
    setBusy(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/sections`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sectionId, ...patch }),
      });
      if (res.ok) {
        setRenamingTitle('');
        await refreshWorkspace();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteSection(sectionId: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/sections`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sectionId }),
      });
      if (res.ok) {
        setBanner({ type: 'ok', text: 'Section removed from proposal.' });
        await refreshWorkspace();
      } else {
        const d = await res.json();
        setBanner({ type: 'err', text: d.error || 'Cannot remove section' });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDraftAllSections(docType: ProposalDocType = activeDocType) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/bids/${bidId}/draft-runs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentType: docType }),
      });
      const out = await res.json();
      if (!res.ok) {
        setBanner({ type: 'err', text: out.error || 'Draft run failed' });
        return;
      }
      setBanner({
        type: 'ok',
        text: `Drafted ${out.runs?.length ?? 0} ${docType === 'commercial' ? 'Commercial' : 'Technical'} Proposal section(s) from tenant-approved sources.`,
      });
      await refreshWorkspace();
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSection(rtlDirection?: 'ltr' | 'rtl') {
    if (!activeSectionId) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/sections/${activeSectionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: sectionDraftText, rtlDirection }),
      });
      const out = await res.json();
      if (!res.ok) {
        setBanner({ type: 'err', text: out.error || 'Save failed' });
        return;
      }
      setBanner({
        type: 'ok',
        text: `Section saved (v${out.snapshot?.versionNumber ?? '?'}).`,
      });
      await refreshWorkspace();
    } finally {
      setBusy(false);
    }
  }

  async function handleRegenerateSection() {
    if (!activeSectionId) return;
    setBusy(true);
    setDiffView(null);
    try {
      const res = await fetch(`/api/bids/${bidId}/sections/${activeSectionId}/regenerate`, {
        method: 'POST',
      });
      const out = await res.json();
      if (!res.ok) {
        setBanner({ type: 'err', text: out.error || 'Regeneration failed' });
        return;
      }
      setDiffView({ prev: out.previousContent || '', next: out.newContent || '' });
      setSectionDraftText(out.newContent || '');
      setBanner({ type: 'ok', text: 'Section regenerated with scoped grounding.' });
      await refreshWorkspace();
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleAsset(assetId: string, currentlyDisabled: boolean) {
    setBusy(true);
    try {
      await fetch(`/api/bids/${bidId}/knowledge-toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetId, disabled: !currentlyDisabled }),
      });
      await refreshWorkspace();
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEstimate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/bids/${bidId}/estimates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rateCardVersionId: data.rateVersions?.[0]?.id ?? null,
          taxProfileId: data.ruleVersions?.[0]?.id ?? null,
          overallDiscountPct,
          assumptions,
          exclusions,
          lineItems,
        }),
      });
      const out = await res.json();
      if (!res.ok) {
        setBanner({ type: 'err', text: typeof out.error === 'string' ? out.error : 'Estimate error' });
        return;
      }
      setBanner({
        type: 'ok',
        text: `Estimate calculated deterministically: Total ${data.bid.currency} ${out.computed.totalPrice}, Margin ${out.computed.grossMarginPct}%.`,
      });
      await refreshWorkspace();
    } finally {
      setBusy(false);
    }
  }

  async function handleRunCompliance() {
    setBusy(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/compliance`, { method: 'POST' });
      const out = await res.json();
      if (res.ok) {
        setBanner({
          type: 'ok',
          text: `Compliance check complete: ${out.blockerCount} blocker(s), ${out.warningCount} warning(s).`,
        });
        await refreshWorkspace();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleApprovalDecision(
    stage: string,
    decision: 'approved' | 'rejected' | 'changes_requested',
    docType: ProposalDocType = activeDocType
  ) {
    const targetVer = (data.versions ?? []).find(
      (v: { document_type?: string }) => (v.document_type ?? 'technical') === docType
    );
    if (!targetVer) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/bids/${bidId}/approvals`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentType: docType,
          stage,
          decision,
          reason: approvalReason || `${decision} (${docType}) by ${session.name}`,
          isExceptionApproval,
          bidVersionId: targetVer.id,
          versionHash: targetVer.content_hash,
        }),
      });
      const out = await res.json();
      if (!res.ok) {
        setBanner({ type: 'err', text: out.error || 'Approval rejected' });
        return;
      }
      setApprovalReason('');
      setBanner({
        type: 'ok',
        text: `${docType === 'commercial' ? 'Commercial' : 'Technical'} Proposal stage "${stage}" marked ${decision}.`,
      });
      await refreshWorkspace();
    } finally {
      setBusy(false);
    }
  }

  async function handleSelectCompanyProfile(profileId: string) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/bids/${bidId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyProfileId: profileId }),
      });
      if (res.ok) {
        setBanner({ type: 'ok', text: 'Company branding profile updated for this bid.' });
        setBrandingPreviewHtml(null);
        await refreshWorkspace();
      } else {
        const d = await res.json();
        setBanner({ type: 'err', text: d.error || 'Failed to update profile' });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleLoadBrandingPreview() {
    setBusy(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/branding-preview`);
      if (res.ok) {
        const d = await res.json();
        setBrandingPreviewHtml(d.previewHtml ?? null);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleSelectTemplate(templateId: string, documentType: ProposalDocType = 'technical') {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/bids/${bidId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ templateId, documentType }),
      });
      if (res.ok) {
        setBanner({
          type: 'ok',
          text: `${documentType === 'commercial' ? 'Commercial' : 'Technical'} Proposal template applied; sections and requirement mappings updated.`,
        });
        await refreshWorkspace();
      } else {
        const d = await res.json();
        setBanner({ type: 'err', text: d.error || 'Failed to apply template' });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleLoadFullProposalPreview(docType: ProposalDocType = activeDocType) {
    setBusy(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/preview?documentType=${docType}`);
      if (res.ok) {
        const d = await res.json();
        setPreviewDocType(docType);
        setFullPreviewHtml(d.html ?? null);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleExport(
    format: 'pdf' | 'docx',
    mode: 'final' | 'draft_preview',
    docType: ProposalDocType = activeDocType
  ) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/bids/${bidId}/exports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentType: docType, format, mode }),
      });
      const out = await res.json();
      if (!res.ok) {
        setBanner({
          type: 'err',
          text: `Export blocked (${docType}): ${(out.reasons || [out.error]).join(' | ')}`,
        });
        return;
      }
      setBanner({
        type: 'ok',
        text: `${docType === 'commercial' ? 'Commercial' : 'Technical'} export generated (${out.fileName}). Starting download...`,
      });
      window.open(out.downloadUrl, '_blank', 'noopener,noreferrer');
      await refreshWorkspace();
    } finally {
      setBusy(false);
    }
  }

  const bid = data.bid;
  const techVersion = (data.versions ?? []).find(
    (v: { document_type?: string }) => (v.document_type ?? 'technical') === 'technical'
  );
  const commVersion = (data.versions ?? []).find(
    (v: { document_type?: string }) => v.document_type === 'commercial'
  );
  const activeVersion = activeDocType === 'commercial' ? commVersion : techVersion;
  const technicalGate = data.technicalExportGate ?? data.exportGate;
  const commercialGate = data.commercialExportGate ?? data.exportGate;
  const activeGate = activeDocType === 'commercial' ? commercialGate : technicalGate;
  const docSections = (data.sections ?? []).filter(
    (s: { document_type?: string }) => (s.document_type ?? 'technical') === activeDocType
  );
  const activeSection =
    docSections.find((s: { id: string }) => s.id === activeSectionId) ?? docSections[0] ?? null;
  const docFindings = (data.findings ?? []).filter(
    (f: { document_type?: string }) => !f.document_type || f.document_type === activeDocType
  );
  const techTemplates = (data.templates ?? []).filter(
    (t: { document_scope?: string }) => (t.document_scope ?? 'both') !== 'commercial'
  );
  const commTemplates = (data.templates ?? []).filter(
    (t: { document_scope?: string }) => (t.document_scope ?? 'both') !== 'technical'
  );
  const disabledSet = new Set<string>(data.disabledAssetIds ?? []);
  const sourceLookup = new Map<string, string>();
  for (const sf of data.sourceFiles ?? []) sourceLookup.set(sf.id, sf.original_name);
  for (const ka of knowledge ?? []) sourceLookup.set(ka.id, ka.title);

  const tabs: Array<{ key: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { key: 'files', label: '1. Overview & Intake', icon: FileUp },
    { key: 'matrix', label: `2. Requirement Matrix (${data.requirements?.length ?? 0})`, icon: ListChecks },
    { key: 'drafting', label: '3. Knowledge & Drafting', icon: BookOpen },
    { key: 'estimate', label: '4. SAR Estimator', icon: Calculator },
    { key: 'governance', label: '5. Compliance, Approvals & Export', icon: ShieldCheck },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">{bid.title}</h1>
            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-sky-100 text-sky-800">
              {bid.status}
            </span>
          </div>
          <p className="text-xs text-slate-600 mt-1">
            {bid.customer_name} · {bid.opportunity_code} · Currency: <strong>{bid.currency}</strong> · Deadline:{' '}
            <strong>{String(bid.deadline).slice(0, 10)}</strong>
          </p>
          {techVersion && (
            <p className="text-[11px] text-slate-500 mt-1 font-mono">
              Technical v{techVersion.version_number} ({techVersion.content_hash.slice(0, 10)}…) · Commercial v
              {commVersion?.version_number ?? 1} ({commVersion?.content_hash?.slice(0, 10) ?? 'init'}…)
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => handleLoadFullProposalPreview('technical')}
            className="px-3 py-1.5 rounded-lg border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-900 text-xs font-semibold flex items-center gap-1.5"
          >
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Preview Technical Proposal</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleLoadFullProposalPreview('commercial')}
            className="px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 text-xs font-semibold flex items-center gap-1.5"
          >
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Preview Commercial Proposal</span>
          </button>
          <span
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
              technicalGate?.canExportFinal
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-slate-100 text-slate-700 border-slate-200'
            }`}
          >
            Technical: {technicalGate?.canExportFinal ? 'Unlocked' : 'Gated'}
          </span>
          <span
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
              commercialGate?.canExportFinal
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-slate-100 text-slate-700 border-slate-200'
            }`}
          >
            Commercial: {commercialGate?.canExportFinal ? 'Unlocked' : 'Gated'}
          </span>
        </div>
      </div>

      {fullPreviewHtml && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Proposal Document Preview"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-xl shadow-xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-slate-900">
                  {previewDocType === 'commercial' ? 'Commercial Proposal' : 'Technical Proposal'} — Formatted Preview
                </span>
                <div className="inline-flex rounded border border-slate-300 overflow-hidden text-xs">
                  <button
                    type="button"
                    onClick={() => handleLoadFullProposalPreview('technical')}
                    className={`px-2.5 py-1 font-semibold ${
                      previewDocType === 'technical' ? 'bg-sky-700 text-white' : 'bg-white text-slate-700'
                    }`}
                  >
                    Technical
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLoadFullProposalPreview('commercial')}
                    className={`px-2.5 py-1 font-semibold ${
                      previewDocType === 'commercial' ? 'bg-amber-700 text-white' : 'bg-white text-slate-700'
                    }`}
                  >
                    Commercial
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFullPreviewHtml(null)}
                className="px-3 py-1 rounded border border-slate-300 bg-white text-xs font-semibold"
              >
                Close Preview
              </button>
            </div>
            <div
              className="p-5 overflow-y-auto bg-slate-100"
              dangerouslySetInnerHTML={{ __html: fullPreviewHtml }}
            />
          </div>
        </div>
      )}

      {banner && (
        <div
          role={banner.type === 'err' ? 'alert' : 'status'}
          className={`p-3 rounded-lg border text-sm flex items-start gap-2 ${
            banner.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {banner.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          ) : (
            <XCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Tabs */}
      <div role="tablist" aria-label="Bid workspace sections" className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              role="tab"
              aria-selected={active}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                active
                  ? 'bg-sky-700 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Files & Overview */}
      {activeTab === 'files' && (
        <div className="grid md:grid-cols-2 gap-6">
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">Upload Tender Document</h2>
            <p className="text-xs text-slate-600">
              Allowed: <code>.pdf</code>, <code>.docx</code>, <code>.xlsx</code>, <code>.txt</code>. Files are MIME/magic-byte inspected, malware-scanned, stored privately outside webroot, and treated as untrusted input.
            </p>
            <form onSubmit={handleUploadAndProcess} className="space-y-3">
              <input
                type="file"
                accept=".pdf,.docx,.xlsx,.txt"
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                className="block w-full text-xs text-slate-700 file:me-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-slate-300 file:bg-slate-50 file:font-semibold"
              />
              <button
                type="submit"
                disabled={!selectedFile || busy}
                className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2"
              >
                <FileUp className="w-4 h-4" aria-hidden="true" />
                <span>{busy ? 'Scanning & Extracting...' : 'Upload, Scan & Extract Requirements'}</span>
              </button>
            </form>

            <div className="border-t border-slate-100 pt-3 space-y-2">
              <h3 className="text-xs font-bold text-slate-700">Company Branding Profile</h3>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Select company branding profile"
                  value={bid.company_profile_id ?? ''}
                  disabled={busy}
                  onChange={(e) => handleSelectCompanyProfile(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 text-xs"
                >
                  {(data.companyProfiles ?? []).map(
                    (cp: { id: string; profile_name: string; display_name: string }) => (
                      <option key={cp.id} value={cp.id}>
                        {cp.profile_name} ({cp.display_name})
                      </option>
                    )
                  )}
                </select>
                <button
                  type="button"
                  onClick={handleLoadBrandingPreview}
                  className="px-3 py-1.5 rounded border border-sky-300 bg-sky-50 text-sky-800 text-xs font-semibold"
                >
                  Preview Cover &amp; Header
                </button>
              </div>
              {data.brandingSnapshot && (
                <div className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2.5 py-1.5">
                  Frozen branding snapshot locked for approved version ({String(data.brandingSnapshot.snapshot_hash).slice(0, 12)}…).
                </div>
              )}
              {brandingPreviewHtml && (
                <div
                  className="mt-2"
                  dangerouslySetInnerHTML={{ __html: brandingPreviewHtml }}
                />
              )}
            </div>

            <div className="border-t border-slate-100 pt-3 space-y-3">
              <h3 className="text-xs font-bold text-slate-700">Reference Templates per Document</h3>
              <div className="space-y-1.5">
                <label htmlFor="tech-template-select" className="block text-[11px] font-semibold text-sky-900">
                  1. Technical Proposal Template (Scope, Solution, Delivery &amp; Compliance)
                </label>
                <select
                  id="tech-template-select"
                  aria-label="Select technical proposal format template"
                  value={bid.technical_template_id ?? bid.template_id ?? ''}
                  disabled={busy}
                  onChange={(e) => handleSelectTemplate(e.target.value, 'technical')}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 text-xs"
                >
                  {techTemplates.map(
                    (t: { id: string; name: string; industry: string; language_mode: string }) => (
                      <option key={t.id} value={t.id}>
                        {t.name} — {t.industry} ({t.language_mode.toUpperCase()})
                      </option>
                    )
                  )}
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="comm-template-select" className="block text-[11px] font-semibold text-amber-900">
                  2. Commercial Proposal Template (Pricing, Rate Breakdown, Taxes &amp; Milestones)
                </label>
                <select
                  id="comm-template-select"
                  aria-label="Select commercial proposal format template"
                  value={bid.commercial_template_id ?? ''}
                  disabled={busy}
                  onChange={(e) => handleSelectTemplate(e.target.value, 'commercial')}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 text-xs"
                >
                  {commTemplates.map(
                    (t: { id: string; name: string; industry: string; language_mode: string }) => (
                      <option key={t.id} value={t.id}>
                        {t.name} — {t.industry} ({t.language_mode.toUpperCase()})
                      </option>
                    )
                  )}
                </select>
              </div>
              <p className="text-[11px] text-slate-500">
                Each document uses its own selected template and section structure while linking to the shared tender requirement matrix.
              </p>
            </div>

            <div className="border-t border-slate-100 pt-3">
              <h3 className="text-xs font-bold text-slate-700 mb-1">CRM / Opportunity Notes (Untrusted Context)</h3>
              <p className="text-xs text-slate-600 bg-slate-50 p-3 rounded border border-slate-200">
                {bid.crm_notes || 'No CRM notes entered.'}
              </p>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900">Uploaded Source Files</h2>
            <div className="space-y-2">
              {(data.sourceFiles ?? []).map(
                (sf: {
                  id: string;
                  original_name: string;
                  version_number: number;
                  scan_status: string;
                  parse_status: string;
                  page_count: number;
                  sha256_hash: string;
                  superseded_by: string | null;
                }) => (
                  <div key={sf.id} className="p-3 rounded-lg border border-slate-200 text-xs space-y-1">
                    <div className="flex items-center justify-between font-semibold text-slate-900">
                      <span>
                        {sf.original_name} (v{sf.version_number})
                      </span>
                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800">
                        {sf.scan_status} / {sf.parse_status}
                      </span>
                    </div>
                    <div className="text-slate-500 font-mono text-[11px]">
                      ID: {sf.id} · Pages: {sf.page_count} · SHA-256: {sf.sha256_hash.slice(0, 14)}…
                    </div>
                    {sf.superseded_by && (
                      <div className="text-amber-700 font-medium">Superseded by {sf.superseded_by}</div>
                    )}
                  </div>
                )
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: Requirement Matrix */}
      {activeTab === 'matrix' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">Requirement &amp; Response Matrix</h2>
              <p className="text-xs text-slate-600">
                Every extracted item links to its source file, page, and mapped proposal section. Unmapped requirements are flagged for review.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleAutoMapRequirements}
              className="px-3 py-1.5 rounded-lg border border-sky-300 bg-sky-50 text-sky-900 text-xs font-semibold"
            >
              Auto-Map to Template Sections
            </button>
          </div>

          <div className="divide-y divide-slate-200">
            {(data.requirements ?? []).map(
              (req: {
                id: string;
                stable_code: string;
                text: string;
                category: string;
                mandatory: number | boolean;
                origin_type: string;
                location_page: number;
                location_section: string;
                source_file_id: string;
                citation_quote: string;
                review_status: string;
                response_text: string;
                stale: number | boolean;
                mapped_section_key: string | null;
                mapped_document_type?: 'technical' | 'commercial' | 'both' | null;
                suggested_section_title: string | null;
                unmapped_review_required: number | boolean;
              }) => {
                const reqDocType: ProposalDocType =
                  req.mapped_document_type === 'commercial' || req.category === 'Commercial'
                    ? 'commercial'
                    : 'technical';
                return (
                <div key={req.id} className="p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-900 text-white">
                        {req.stable_code}
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                          reqDocType === 'commercial'
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-sky-100 text-sky-900'
                        }`}
                      >
                        {req.mapped_document_type === 'both'
                          ? 'Technical + Commercial'
                          : reqDocType === 'commercial'
                            ? 'Commercial Proposal'
                            : 'Technical Proposal'}
                      </span>
                      <span className="text-xs font-semibold text-sky-800 bg-sky-50 px-2 py-0.5 rounded">
                        {req.category}
                      </span>
                      {Boolean(req.mandatory) && (
                        <span className="text-xs font-semibold text-red-800 bg-red-50 px-2 py-0.5 rounded">
                          Mandatory
                        </span>
                      )}
                      <span className="text-[11px] text-slate-500 border border-slate-200 px-2 py-0.5 rounded">
                        {req.origin_type === 'source_extracted' ? 'Source Extracted' : 'Model Inferred'}
                      </span>
                      {Boolean(req.stale) && (
                        <span className="text-xs font-semibold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
                          STALE — Re-verify against new upload
                        </span>
                      )}
                      {Boolean(req.unmapped_review_required) && (
                        <span className="text-xs font-semibold text-amber-900 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded">
                          Unmapped — Suggested: {req.suggested_section_title || 'Review Section'}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={`Target proposal document for ${req.stable_code}`}
                        value={req.mapped_document_type ?? reqDocType}
                        disabled={busy}
                        onChange={(e) =>
                          handleUpdateRequirement(req.id, {
                            mappedDocumentType: e.target.value as 'technical' | 'commercial' | 'both',
                          })
                        }
                        className="px-2 py-1 rounded border border-slate-300 text-xs"
                      >
                        <option value="technical">Doc: Technical</option>
                        <option value="commercial">Doc: Commercial</option>
                        <option value="both">Doc: Both</option>
                      </select>

                      <select
                        aria-label={`Mapped section for ${req.stable_code}`}
                        value={req.mapped_section_key ?? ''}
                        disabled={busy}
                        onChange={(e) =>
                          handleUpdateRequirement(req.id, {
                            mappedSectionKey: e.target.value || null,
                          })
                        }
                        className="px-2 py-1 rounded border border-slate-300 text-xs"
                      >
                        <option value="">-- Unmapped (Review) --</option>
                        {(data.sections ?? []).map(
                          (sec: {
                            section_key: string;
                            title: string;
                            section_number?: string;
                            document_type?: string;
                          }) => (
                            <option
                              key={`${sec.document_type ?? 'technical'}:${sec.section_key}`}
                              value={sec.section_key}
                            >
                              [{(sec.document_type ?? 'technical') === 'commercial' ? 'Comm' : 'Tech'}]{' '}
                              {sec.section_number} {sec.title}
                            </option>
                          )
                        )}
                      </select>

                      <select
                        aria-label={`Status for ${req.stable_code}`}
                        value={req.review_status}
                        disabled={busy}
                        onChange={(e) =>
                          handleUpdateRequirement(req.id, { reviewStatus: e.target.value })
                        }
                        className="px-2.5 py-1 rounded border border-slate-300 text-xs font-semibold"
                      >
                        <option value="unreviewed">unreviewed</option>
                        <option value="compliant">compliant</option>
                        <option value="partial">partial</option>
                        <option value="exception">exception</option>
                        <option value="clarification">clarification</option>
                        <option value="not_applicable">not_applicable</option>
                      </select>
                    </div>
                  </div>

                  <p className="text-sm font-medium text-slate-900">{req.text}</p>

                  {Boolean(req.unmapped_review_required) && req.suggested_section_title && (
                    <div className="text-xs bg-amber-50 border border-amber-200 rounded p-2 flex flex-wrap items-center justify-between gap-2 text-amber-950">
                      <span>
                        No existing template section matched this requirement cleanly. Map it above or add optional section in{' '}
                        <strong>{reqDocType === 'commercial' ? 'Commercial Proposal' : 'Technical Proposal'}</strong>:{' '}
                        <strong>&ldquo;{req.suggested_section_title}&rdquo;</strong>.
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleAddSection(req.suggested_section_title!, true, req.id, reqDocType)}
                        className="px-2.5 py-1 rounded bg-amber-700 text-white font-semibold text-[11px]"
                      >
                        + Add Optional Section &amp; Map
                      </button>
                    </div>
                  )}

                  <blockquote className="text-xs text-slate-600 bg-slate-50 border-s-2 border-sky-400 ps-3 py-1.5">
                    <strong>Citation ({sourceLookup.get(req.source_file_id) ?? req.source_file_id}, p.{req.location_page}, {req.location_section}):</strong>{' '}
                    &ldquo;{req.citation_quote}&rdquo;
                  </blockquote>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      defaultValue={req.response_text}
                      placeholder="Enter response strategy / evidence note..."
                      aria-label={`Response note for ${req.stable_code}`}
                      onBlur={(e) => {
                        if (e.target.value !== req.response_text) {
                          handleUpdateRequirement(req.id, { responseText: e.target.value });
                        }
                      }}
                      className="flex-1 px-3 py-1.5 rounded border border-slate-300 text-xs"
                    />
                  </div>
                </div>
                );
              })}
          </div>
        </section>
      )}

      {/* TAB 3: Knowledge & Drafting */}
      {activeTab === 'drafting' && (
        <div className="space-y-4">
          {/* Document Editor Switcher */}
          <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-600 uppercase tracking-wide">Active Proposal Document:</span>
              <button
                type="button"
                onClick={() => handleSwitchDocumentType('technical')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border ${
                  activeDocType === 'technical'
                    ? 'bg-sky-700 text-white border-sky-700'
                    : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                }`}
              >
                1. Technical Proposal (Scope, Solution, Plan &amp; Compliance)
              </button>
              <button
                type="button"
                onClick={() => handleSwitchDocumentType('commercial')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border ${
                  activeDocType === 'commercial'
                    ? 'bg-amber-700 text-white border-amber-700'
                    : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                }`}
              >
                2. Commercial Proposal (Pricing, Rates, Taxes &amp; Terms)
              </button>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleLoadFullProposalPreview(activeDocType)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5"
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Preview {activeDocType === 'commercial' ? 'Commercial' : 'Technical'} Proposal</span>
            </button>
          </div>

        <div className="grid lg:grid-cols-3 gap-6">
          <aside className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">Permitted Tenant Library</h2>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleDraftAllSections(activeDocType)}
                className="px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold flex items-center gap-1"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Draft {activeDocType === 'commercial' ? 'Commercial' : 'Technical'}</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              {activeDocType === 'technical'
                ? 'Technical Proposal excludes pricing/rate totals unless required by your selected template.'
                : 'Commercial Proposal drafts pricing, taxes, milestones & terms from your SAR Estimator without repeating technical architecture detail.'}
            </p>
            <div className="space-y-2 max-h-[500px] overflow-y-auto">
              {knowledge.map(
                (ka: {
                  id: string;
                  title: string;
                  lifecycle_status: string;
                  expiry_date: string | null;
                  conflict_group: string | null;
                }) => {
                  const isDisabled = disabledSet.has(ka.id);
                  const isApproved = ka.lifecycle_status === 'approved';
                  return (
                    <div key={ka.id} className="p-2.5 rounded-lg border border-slate-200 text-xs space-y-1">
                      <div className="font-semibold text-slate-800">{ka.title}</div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span
                          className={`px-1.5 py-0.5 rounded font-semibold ${
                            isApproved ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {ka.lifecycle_status}
                        </span>
                        {isApproved && (
                          <button
                            type="button"
                            onClick={() => handleToggleAsset(ka.id, isDisabled)}
                            className="text-sky-700 underline font-medium"
                          >
                            {isDisabled ? 'Enable for bid' : 'Disable for bid'}
                          </button>
                        )}
                      </div>
                      {ka.expiry_date && (
                        <div className="text-[11px] text-slate-500">Expires: {ka.expiry_date}</div>
                      )}
                    </div>
                  );
                }
              )}
            </div>
          </aside>

          <section className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div className="flex flex-wrap gap-2">
                {docSections.map(
                  (sec: {
                    id: string;
                    title: string;
                    section_number?: string;
                    is_optional?: number | boolean;
                    needs_confirmation_count: number | null;
                  }) => (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => {
                        setActiveSectionId(sec.id);
                        const found = docSections.find((s: { id: string }) => s.id === sec.id);
                        setSectionDraftText(found?.content ?? '');
                        setRenamingTitle(found?.title ?? '');
                        setDiffView(null);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                        activeSection?.id === sec.id
                          ? 'bg-sky-50 border-sky-300 text-sky-900'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      {sec.section_number ? `${sec.section_number} ` : ''}
                      {sec.title}
                      {Boolean(sec.is_optional) && (
                        <span className="ms-1 text-[10px] text-slate-500">(Opt)</span>
                      )}
                      {(sec.needs_confirmation_count ?? 0) > 0 && (
                        <span className="ms-1.5 px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[10px]">
                          {sec.needs_confirmation_count} ?
                        </span>
                      )}
                    </button>
                  )
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAddSection(newSectionTitle, true, undefined, activeDocType);
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  value={newSectionTitle}
                  onChange={(e) => setNewSectionTitle(e.target.value)}
                  placeholder={`Add ${activeDocType} section...`}
                  className="px-2.5 py-1 rounded border border-slate-300 text-xs w-44"
                />
                <button
                  type="submit"
                  disabled={busy || !newSectionTitle.trim()}
                  className="px-2.5 py-1 rounded bg-slate-900 text-white text-xs font-semibold flex items-center gap-1 disabled:opacity-50"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" />
                  <span>Add</span>
                </button>
              </form>
            </div>

            {activeSection && (
              <div className="space-y-3" dir={activeSection.rtl_direction}>
                <div className="flex flex-wrap items-center justify-between gap-2" dir="ltr">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                    <button
                      type="button"
                      onClick={() => setDraftViewMode('formatted')}
                      className={`px-2.5 py-1 rounded font-semibold flex items-center gap-1 border ${
                        draftViewMode === 'formatted'
                          ? 'bg-sky-700 text-white border-sky-700'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Formatted View</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraftViewMode('edit')}
                      className={`px-2.5 py-1 rounded font-semibold flex items-center gap-1 border ${
                        draftViewMode === 'edit'
                          ? 'bg-sky-700 text-white border-sky-700'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Edit Content</span>
                    </button>
                    <span className="ms-1">
                      Dir: <strong>{activeSection.rtl_direction.toUpperCase()}</strong>
                    </span>
                    {Boolean(activeSection.is_demo_output) && (
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">
                        DEMO DETERMINISTIC
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      title="Move section up"
                      onClick={() => handlePatchSectionMeta(activeSection.id, { moveDirection: 'up' })}
                      className="p-1.5 rounded border border-slate-300 text-slate-700 hover:bg-slate-50"
                    >
                      <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      title="Move section down"
                      onClick={() => handlePatchSectionMeta(activeSection.id, { moveDirection: 'down' })}
                      className="p-1.5 rounded border border-slate-300 text-slate-700 hover:bg-slate-50"
                    >
                      <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        handlePatchSectionMeta(activeSection.id, {
                          isOptional: !Boolean(activeSection.is_optional),
                        })
                      }
                      className="px-2 py-1 rounded border border-slate-300 text-xs font-medium"
                    >
                      {Boolean(activeSection.is_optional) ? 'Optional ✓' : 'Required'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDeleteSection(activeSection.id)}
                      title="Remove section"
                      className="p-1.5 rounded border border-red-200 text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        handleSaveSection(activeSection.rtl_direction === 'rtl' ? 'ltr' : 'rtl')
                      }
                      className="px-2.5 py-1 rounded border border-slate-300 text-xs font-medium"
                    >
                      Toggle RTL
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleRegenerateSection}
                      className="px-3 py-1.5 rounded-lg border border-sky-300 bg-sky-50 text-sky-800 text-xs font-semibold flex items-center gap-1"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Regenerate</span>
                    </button>
                    {draftViewMode === 'edit' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleSaveSection()}
                        className="px-3 py-1.5 rounded-lg bg-sky-700 text-white text-xs font-semibold"
                      >
                        Save Edit
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline section rename bar */}
                <div dir="ltr" className="flex items-center gap-2 text-xs">
                  <span className="text-slate-500 font-medium">Section Title:</span>
                  <input
                    value={renamingTitle || activeSection.title}
                    onChange={(e) => setRenamingTitle(e.target.value)}
                    className="flex-1 px-2.5 py-1 rounded border border-slate-200 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy || !renamingTitle || renamingTitle === activeSection.title}
                    onClick={() => handlePatchSectionMeta(activeSection.id, { title: renamingTitle })}
                    className="px-2.5 py-1 rounded border border-slate-300 text-xs font-semibold disabled:opacity-40"
                  >
                    Rename
                  </button>
                </div>

                {draftViewMode === 'formatted' ? (
                  <RichSectionView content={sectionDraftText} sourceLookup={sourceLookup} />
                ) : (
                  <textarea
                    rows={14}
                    value={sectionDraftText}
                    onChange={(e) => setSectionDraftText(e.target.value)}
                    aria-label={`Draft content for ${activeSection.title}`}
                    className="w-full p-3 rounded-lg border border-slate-300 text-sm font-mono"
                  />
                )}

                {diffView && (
                  <div dir="ltr" className="grid md:grid-cols-2 gap-3 border-t border-slate-200 pt-3">
                    <div>
                      <div className="text-xs font-bold text-slate-600 mb-1">Previous Version (Formatted)</div>
                      <RichSectionView content={diffView.prev} sourceLookup={sourceLookup} />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-600 mb-1">Regenerated Version (Formatted)</div>
                      <RichSectionView content={diffView.next} sourceLookup={sourceLookup} />
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
        </div>
      )}

      {/* TAB 4: Estimator */}
      {activeTab === 'estimate' && (
        <form onSubmit={handleSaveEstimate} className="space-y-5">
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-950 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
            <div>
              <strong>Deterministic Pricing &amp; Configurable Tax Advisory:</strong> Monetary math runs server-side with <code>decimal.js</code>. Configured VAT/tax profiles and sample margin floors ({data.approvalPolicy?.margin_floor_pct ?? '22.00'}% demo default) require finance/legal confirmation and are not universal statutory rules.
            </div>
          </div>

          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Rate-Card Estimate ({bid.currency})</h2>
              <button
                type="button"
                onClick={() => {
                  const role = defaultRateRoles[lineItems.length % Math.max(1, defaultRateRoles.length)] ?? {
                    roleCode: 'FULL_DEV',
                    roleName: 'Senior Full-Stack Engineer',
                    unit: 'day',
                    unitSellRate: '3200.00',
                    unitCostRate: '1950.00',
                  };
                  setLineItems([
                    ...lineItems,
                    {
                      id: `line_${Date.now()}`,
                      roleCode: role.roleCode,
                      roleName: role.roleName,
                      quantity: '10',
                      unit: role.unit || 'day',
                      unitSellRate: role.unitSellRate,
                      unitCostRate: role.unitCostRate,
                      discountPct: '0',
                      sourceRef: 'Additional scope item',
                    },
                  ]);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold"
              >
                + Add Line Item
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="p-2 text-start">Role</th>
                    <th className="p-2 text-start">Qty</th>
                    <th className="p-2 text-start">Sell Rate ({bid.currency})</th>
                    <th className="p-2 text-start">Cost Rate ({bid.currency})</th>
                    <th className="p-2 text-start">Disc %</th>
                    <th className="p-2 text-start">Source Ref</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lineItems.map(
                    (
                      item: {
                        id: string;
                        roleCode: string;
                        roleName: string;
                        quantity: string;
                        unitSellRate: string;
                        unitCostRate: string;
                        discountPct: string;
                        sourceRef: string;
                      },
                      idx: number
                    ) => (
                      <tr key={item.id}>
                        <td className="p-2">
                          <input
                            value={item.roleName}
                            onChange={(e) => {
                              const next = [...lineItems];
                              next[idx] = { ...item, roleName: e.target.value };
                              setLineItems(next);
                            }}
                            className="w-48 px-2 py-1 border border-slate-300 rounded"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            value={item.quantity}
                            onChange={(e) => {
                              const next = [...lineItems];
                              next[idx] = { ...item, quantity: e.target.value };
                              setLineItems(next);
                            }}
                            className="w-16 px-2 py-1 border border-slate-300 rounded"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            value={item.unitSellRate}
                            onChange={(e) => {
                              const next = [...lineItems];
                              next[idx] = { ...item, unitSellRate: e.target.value };
                              setLineItems(next);
                            }}
                            className="w-24 px-2 py-1 border border-slate-300 rounded"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            value={item.unitCostRate}
                            onChange={(e) => {
                              const next = [...lineItems];
                              next[idx] = { ...item, unitCostRate: e.target.value };
                              setLineItems(next);
                            }}
                            className="w-24 px-2 py-1 border border-slate-300 rounded"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            value={item.discountPct}
                            onChange={(e) => {
                              const next = [...lineItems];
                              next[idx] = { ...item, discountPct: e.target.value };
                              setLineItems(next);
                            }}
                            className="w-16 px-2 py-1 border border-slate-300 rounded"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            value={item.sourceRef}
                            onChange={(e) => {
                              const next = [...lineItems];
                              next[idx] = { ...item, sourceRef: e.target.value };
                              setLineItems(next);
                            }}
                            className="w-44 px-2 py-1 border border-slate-300 rounded"
                          />
                        </td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>
            </div>

            <div className="grid md:grid-cols-3 gap-4 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Overall Discount %
                </label>
                <input
                  value={overallDiscountPct}
                  onChange={(e) => setOverallDiscountPct(e.target.value)}
                  className="w-full px-3 py-1.5 rounded border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Assumptions</label>
                <input
                  value={assumptions}
                  onChange={(e) => setAssumptions(e.target.value)}
                  className="w-full px-3 py-1.5 rounded border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Exclusions</label>
                <input
                  value={exclusions}
                  onChange={(e) => setExclusions(e.target.value)}
                  className="w-full px-3 py-1.5 rounded border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold"
              >
                Calculate &amp; Save Deterministic Estimate
              </button>
            </div>
          </section>

          {data.estimate && (
            <section className="bg-white border border-slate-200 rounded-xl p-5 grid sm:grid-cols-4 gap-4 text-xs">
              <div>
                <div className="text-slate-500">Taxable Net Sell</div>
                <div className="text-lg font-bold text-slate-900">
                  {bid.currency} {data.estimate.taxable_amount}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Configured VAT / Tax</div>
                <div className="text-lg font-bold text-slate-900">
                  {bid.currency} {data.estimate.tax_amount}
                </div>
                {Boolean(data.estimate.requires_confirmation) && (
                  <span className="text-[11px] text-amber-700 font-semibold">Requires Finance Confirmation</span>
                )}
              </div>
              <div>
                <div className="text-slate-500">Total Price (Incl. Tax)</div>
                <div className="text-lg font-bold text-sky-800">
                  {bid.currency} {data.estimate.total_price}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Gross Margin vs Markup</div>
                <div
                  className={`text-lg font-bold ${
                    Boolean(data.estimate.below_floor) ? 'text-red-700' : 'text-emerald-700'
                  }`}
                >
                  {data.estimate.gross_margin_pct}% Margin
                </div>
                <div className="text-[11px] text-slate-500">
                  Markup: {data.estimate.markup_pct}% · Floor: {data.estimate.margin_floor_pct}%
                </div>
              </div>
            </section>
          )}
        </form>
      )}

      {/* TAB 5: Compliance, Approvals & Export */}
      {activeTab === 'governance' && (
        <div className="space-y-5">
          {/* Document Selector for Review, Approval & Export */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-600 uppercase tracking-wide">
                Document Under Review / Download:
              </span>
              <button
                type="button"
                onClick={() => handleSwitchDocumentType('technical')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border ${
                  activeDocType === 'technical'
                    ? 'bg-sky-700 text-white border-sky-700'
                    : 'bg-slate-50 text-slate-700 border-slate-300'
                }`}
              >
                Technical Proposal ({technicalGate?.approvedStages?.length ?? 0}/{technicalGate?.requiredStages?.length ?? 4})
              </button>
              <button
                type="button"
                onClick={() => handleSwitchDocumentType('commercial')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border ${
                  activeDocType === 'commercial'
                    ? 'bg-amber-700 text-white border-amber-700'
                    : 'bg-slate-50 text-slate-700 border-slate-300'
                }`}
              >
                Commercial Proposal ({commercialGate?.approvedStages?.length ?? 0}/{commercialGate?.requiredStages?.length ?? 4})
              </button>
            </div>
            <div className="text-xs font-semibold text-slate-700">
              Currently Reviewing:{' '}
              <span className={activeDocType === 'commercial' ? 'text-amber-800' : 'text-sky-800'}>
                {activeDocType === 'commercial' ? 'Commercial Proposal' : 'Technical Proposal'}
              </span>
            </div>
          </div>

        <div className="grid lg:grid-cols-2 gap-6">
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                {activeDocType === 'commercial' ? 'Commercial' : 'Technical'} Readiness &amp; Compliance Checks
              </h2>
              <button
                type="button"
                disabled={busy}
                onClick={handleRunCompliance}
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold"
              >
                Re-run Ruleset
              </button>
            </div>

            <div className="space-y-2">
              {docFindings.map(
                (f: {
                  id: string;
                  severity: string;
                  category: string;
                  title: string;
                  rationale: string;
                  source_ref: string;
                }) => (
                  <div
                    key={f.id}
                    className={`p-3 rounded-lg border text-xs space-y-1 ${
                      f.severity === 'blocker'
                        ? 'bg-red-50 border-red-200 text-red-900'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    <div className="font-bold uppercase text-[11px]">
                      [{f.severity}] {f.category}
                    </div>
                    <div className="font-semibold">{f.title}</div>
                    <div>{f.rationale}</div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] opacity-80">Rule Source: {f.source_ref}</span>
                      {(f.category === 'Requirement Completeness' || f.category === 'Source Drift') && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('matrix')}
                          className="underline font-semibold text-[11px]"
                        >
                          Resolve in Requirement Matrix →
                        </button>
                      )}
                      {(f.category === 'Proposal Completeness' || f.category === 'Evidence Grounding') && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('drafting')}
                          className="underline font-semibold text-[11px]"
                        >
                          Review in Drafting →
                        </button>
                      )}
                      {(f.category === 'Commercial Estimate' || f.category === 'Margin Guardrail') && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('estimate')}
                          className="underline font-semibold text-[11px]"
                        >
                          Update in SAR Estimator →
                        </button>
                      )}
                    </div>
                  </div>
                )
              )}
              {docFindings.length === 0 && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                  No open compliance blockers or warnings for current {activeDocType === 'commercial' ? 'Commercial' : 'Technical'} Proposal snapshot.
                </div>
              )}
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">
              {activeDocType === 'commercial' ? 'Commercial Proposal' : 'Technical Proposal'} — Approvals &amp; Export Gate
            </h2>
            <p className="text-xs text-slate-600">
              Approvals bind to <strong>{activeDocType === 'commercial' ? 'Commercial' : 'Technical'}</strong> snapshot{' '}
              <code>{activeVersion?.content_hash?.slice(0, 12) ?? 'unversioned'}</code>. Editing this document invalidates only its approvals.
            </p>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                Reviewer Decision Reason / Notes
              </label>
              <input
                value={approvalReason}
                onChange={(e) => setApprovalReason(e.target.value)}
                placeholder={`Confirmed ${activeDocType} scope, evidence, and terms...`}
                className="w-full px-3 py-1.5 rounded border border-slate-300 text-xs"
              />
              {activeDocType === 'commercial' && (session.role === 'executive_approver' || session.role === 'admin') ? (
                <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={isExceptionApproval}
                    onChange={(e) => setIsExceptionApproval(e.target.checked)}
                  />
                  <span>Sign as authorized Commercial margin-floor exception approval</span>
                </label>
              ) : null}
            </div>

            <div className="space-y-2">
              {(activeGate?.requiredStages ?? []).map((stage: string) => {
                const approved = (activeGate?.approvedStages ?? []).includes(stage);
                return (
                  <div
                    key={stage}
                    className="p-3 rounded-lg border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-slate-900">{stage}</span>
                      <span
                        className={`ms-2 px-2 py-0.5 rounded font-semibold ${
                          approved ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {approved ? 'APPROVED (current version)' : 'Pending'}
                      </span>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleApprovalDecision(stage, 'approved', activeDocType)}
                        className="px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleApprovalDecision(stage, 'changes_requested', activeDocType)}
                        className="px-2.5 py-1 rounded border border-amber-300 text-amber-800 font-semibold"
                      >
                        Request Changes
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="border-t border-slate-200 pt-4 space-y-3">
              <h3 className="text-xs font-bold text-slate-800 uppercase">
                Export {activeDocType === 'commercial' ? 'Commercial Proposal' : 'Technical Proposal'} Artifact
              </h3>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleExport('pdf', 'draft_preview', activeDocType)}
                  className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{activeDocType === 'commercial' ? 'Commercial' : 'Technical'} Draft PDF</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleExport('docx', 'draft_preview', activeDocType)}
                  className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{activeDocType === 'commercial' ? 'Commercial' : 'Technical'} Draft DOCX</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleExport('pdf', 'final', activeDocType)}
                  className="px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Final {activeDocType === 'commercial' ? 'Commercial' : 'Technical'} PDF</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleExport('docx', 'final', activeDocType)}
                  className="px-3 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Final {activeDocType === 'commercial' ? 'Commercial' : 'Technical'} DOCX</span>
                </button>
              </div>
              {!activeGate?.canExportFinal && (
                <ul className="text-[11px] text-red-700 list-disc ps-4 space-y-0.5">
                  {(activeGate?.reasons ?? []).map((r: string, i: number) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              )}
              {(data.exports ?? []).length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-1">
                  <div className="text-[11px] font-bold text-slate-600">Recent Generated Exports</div>
                  {(data.exports ?? []).slice(0, 6).map(
                    (exp: {
                      id: string;
                      document_type?: string;
                      format: string;
                      is_draft_watermark: number | boolean;
                      created_at: string;
                    }) => (
                      <div key={exp.id} className="text-[11px] text-slate-600 flex items-center justify-between gap-2">
                        <span>
                          <strong className={exp.document_type === 'commercial' ? 'text-amber-800' : 'text-sky-800'}>
                            {(exp.document_type ?? 'technical').toUpperCase()}
                          </strong>{' '}
                          · {exp.format.toUpperCase()} ({Boolean(exp.is_draft_watermark) ? 'DRAFT' : 'FINAL APPROVED'})
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">{exp.id}</span>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
        </div>
      )}
    </div>
  );
}
