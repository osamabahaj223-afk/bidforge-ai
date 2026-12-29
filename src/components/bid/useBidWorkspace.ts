'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { SessionContext } from '@/lib/types';
import { useToast } from '../ui/Toast';
import { apiErrorText, formatAmount, readJson } from '../ui/cx';
import type {
  DocType,
  EstimateLine,
  KnowledgeAsset,
  RateRole,
  SectionRow,
  StepKey,
  WorkspaceData,
} from './types';
import { DOC_LABEL, STAGE_LABEL, docTypeOf, parseJsonArray } from './types';
import { gateFor, summarizeWorkflow, type PipelineSignals } from './workflow';
import { useI18n, type TrFunction } from '@/lib/i18n';
import { mergeQuotedLines, type QuotedEstimateLine } from '@/lib/commercial/quote-pricing';

/** Upload refusals the server marks with a code, in the user's language. */
function uploadRejectionText(code: unknown, name: string, tr: TrFunction): string | null {
  switch (code) {
    case 'pdf_encrypted_active_content':
      return tr('“{0}” is password-protected and has built-in scripts, so it can’t be cleaned safely. Open it, print it to a new PDF (Microsoft Print to PDF or Save as PDF), and upload that copy.', name);
    case 'pdf_unreadable_active_content':
    case 'pdf_clean_failed':
      return tr('“{0}” has built-in scripts that couldn’t be removed safely, so it wasn’t accepted. Print it to a new PDF (Microsoft Print to PDF or Save as PDF) and upload that copy.', name);
    case 'dxf_binary':
      return tr('“{0}” is a binary DXF. In AutoCAD, save it again as an ASCII DXF and upload that copy.', name);
    case 'dxf_invalid':
      return tr('“{0}” is named .dxf but isn’t an AutoCAD DXF drawing.', name);
    case 'dwg_invalid':
      return tr('“{0}” is named .dwg but isn’t an AutoCAD DWG drawing.', name);
    case 'dwg_reader_unavailable':
      return tr('“{0}” is an AutoCAD DWG file, and this server can’t read DWG right now. In AutoCAD, use Save As and pick DXF, or plot the sheets to PDF, then upload that copy.', name);
    case 'duplicate_file':
      return tr('“{0}” is identical to a file already uploaded under the same name, so nothing changed.', name);
    case 'zip_member_needs_cleaning':
      return tr('A PDF inside “{0}” has built-in scripts. Upload that PDF on its own so it can be cleaned.', name);
    case 'antivirus_infected':
      return tr('The virus scanner found malware in “{0}”, so it was not accepted. Don’t open the file; ask the sender for a clean copy.', name);
    case 'antivirus_unavailable':
      return tr('“{0}” couldn’t be checked for viruses right now, so it was not accepted. Try again in a few minutes; if it keeps happening, ask your administrator to check System health.', name);
    case 'dwg_convert_failed':
      return tr('“{0}” couldn’t be converted on this server. In AutoCAD, use Save As and pick DXF, or plot the sheets to PDF, then upload that copy.', name);
    default:
      return null;
  }
}

const STEP_KEYS: StepKey[] = [
  'overview',
  'intake',
  'agents',
  'analysis',
  'requirements',
  'compliance',
  'clarifications',
  'epc',
  'technical',
  'estimate',
  'commercial',
  'review',
];
const OFFLINE = 'We couldn’t reach the server. Check your connection and try again.';

const FALLBACK_ROLE: RateRole = {
  roleCode: 'SOL_ARCH',
  roleName: 'Principal Solution Architect',
  unit: 'day',
  unitSellRate: '4800.00',
  unitCostRate: '2900.00',
};

function stepFromHash(): StepKey | null {
  if (typeof window === 'undefined') return null;
  const h = window.location.hash.replace('#', '');
  return (STEP_KEYS as string[]).includes(h) ? (h as StepKey) : null;
}

/** Start a browser download without opening a tab that pop-up blockers would stop. */
function triggerDownload(url: string) {
  const a = document.createElement('a');
  a.href = url;
  a.rel = 'noopener';
  a.download = '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function useBidWorkspace({
  session,
  bidId,
  initialData,
  initialKnowledge,
  pipelineSignals = null,
}: {
  session: SessionContext;
  bidId: string;
  initialData: WorkspaceData;
  initialKnowledge: KnowledgeAsset[];
  /** Counts from the latest agent pipeline run; null while it loads. */
  pipelineSignals?: PipelineSignals | null;
}) {
  const { tr } = useI18n();
  const toast = useToast();
  const [data, setData] = useState<WorkspaceData>(initialData);
  const [knowledge, setKnowledge] = useState<KnowledgeAsset[]>(initialKnowledge);
  const [step, setStepState] = useState<StepKey>('intake');
  const [docType, setDocTypeState] = useState<DocType>('technical');
  /** Key of the action in flight; every mutating control is disabled while one runs. */
  const [pending, setPending] = useState<string | null>(null);
  const busy = pending !== null;

  // ----- Section editor -----
  const firstTech = (initialData.sections ?? []).find((s) => docTypeOf(s) === 'technical');
  const firstSection = firstTech ?? initialData.sections?.[0];
  const [activeSectionId, setActiveSectionId] = useState<string>(firstSection?.id ?? '');
  const [sectionText, setSectionTextState] = useState<string>(firstSection?.content ?? '');
  const [sectionDirty, setSectionDirty] = useState(false);
  const [viewMode, setViewMode] = useState<'read' | 'edit'>('read');
  const [diff, setDiff] = useState<{ prev: string; next: string } | null>(null);
  const [pendingDocSwitch, setPendingDocSwitch] = useState<DocType | null>(null);
  const activeSectionRef = useRef(activeSectionId);
  const dirtyRef = useRef(false);
  activeSectionRef.current = activeSectionId;
  dirtyRef.current = sectionDirty;

  // ----- Estimator -----
  const rateRoles = useMemo<RateRole[]>(
    () => parseJsonArray<RateRole>(initialData.rateVersions?.[0]?.roles_json),
    [initialData.rateVersions]
  );
  const [lineItems, setLineItemsState] = useState<EstimateLine[]>(() => {
    const saved = parseJsonArray<EstimateLine>(initialData.estimate?.line_items_json);
    if (saved.length > 0) return saved;
    if (initialData.derivedBoqItems && initialData.derivedBoqItems.length > 0) {
      return initialData.derivedBoqItems;
    }
    const role = rateRoles[0] ?? FALLBACK_ROLE;
    return [
      {
        id: 'line_1',
        roleCode: role.roleCode,
        roleName: role.roleName,
        quantity: '20',
        unit: role.unit || 'day',
        unitSellRate: role.unitSellRate,
        unitCostRate: role.unitCostRate,
        discountPct: '0',
        sourceRef: '',
      },
    ];
  });
  const [overallDiscountPct, setOverallDiscountState] = useState<string>(
    initialData.estimate?.overall_discount_pct ?? '0'
  );
  const [assumptions, setAssumptionsState] = useState<string>(initialData.estimate?.assumptions ?? '');
  const [exclusions, setExclusionsState] = useState<string>(initialData.estimate?.exclusions ?? '');
  const [estimateDirty, setEstimateDirty] = useState(false);

  // ----- Previews / downloads -----
  const [brandingPreviewHtml, setBrandingPreviewHtml] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ docType: DocType; html: string } | null>(null);
  const [intakeNotice, setIntakeNotice] = useState<string | null>(null);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [withholdingTaxAmount, setWithholdingTaxAmount] = useState<string | null>(null);
  const [lastExport, setLastExport] = useState<{ fileName: string; url: string; docType: DocType } | null>(null);

  // Keep the step in the URL hash so a reload or a shared link lands on the same step. Read before
  // the first paint, so the Documents step does not flash up first.
  useLayoutEffect(() => {
    const fromHash = stepFromHash();
    if (fromHash) setStepState(fromHash);
    const onHash = () => {
      const next = stepFromHash();
      if (next) setStepState(next);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Warn before leaving the page with unsaved section edits.
  useEffect(() => {
    if (!sectionDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [sectionDirty]);

  const setStep = useCallback((next: StepKey) => {
    setStepState(next);
    if (next === 'technical' || next === 'commercial') {
      setDocTypeState(next);
    }
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#${next}`);
    }
  }, []);

  const sectionsFor = useCallback(
    (dt: DocType, source: WorkspaceData = data): SectionRow[] =>
      (source.sections ?? []).filter((s) => docTypeOf(s) === dt),
    [data]
  );

  const loadSection = useCallback((section: SectionRow | undefined | null) => {
    setActiveSectionId(section?.id ?? '');
    setSectionTextState(section?.content ?? '');
    setSectionDirty(false);
    setDiff(null);
  }, []);

  /**
   * Reload the workspace from the server. Unsaved text in the section editor is kept
   * unless the caller says the editor should follow the server (after save/regenerate).
   */
  const refresh = useCallback(
    async (opts: { resetEditor?: boolean; selectSectionId?: string } = {}) => {
      try {
        const [res, kRes] = await Promise.all([fetch(`/api/bids/${bidId}`), fetch('/api/knowledge')]);
        if (!res.ok) {
          toast.error(tr('The change was saved, but the page could not be refreshed. Reload to see the latest state.'));
          return null;
        }
        const next = (await readJson(res)) as unknown as WorkspaceData;
        setData(next);
        const targetId = opts.selectSectionId ?? activeSectionRef.current;
        const current = (next.sections ?? []).find((s) => s.id === targetId);
        if (opts.selectSectionId && current) {
          loadSection(current);
        } else if (!current) {
          // The active section no longer exists (deleted, or a template was applied).
          const fallback = (next.sections ?? []).find((s) => docTypeOf(s) === docType) ?? next.sections?.[0];
          loadSection(fallback);
        } else if (opts.resetEditor || !dirtyRef.current) {
          setSectionTextState(current.content ?? '');
          setSectionDirty(false);
        }
        if (kRes.ok) {
          const kData = await readJson(kRes);
          setKnowledge((kData.assets as KnowledgeAsset[] | undefined) ?? []);
        }
        return next;
      } catch {
        toast.error(tr('The change was saved, but the page could not be refreshed. Reload to see the latest state.'));
        return null;
      }
    },
    [bidId, docType, loadSection, toast, tr]
  );

  /** Run one server action: mark it pending, surface any failure, never throw. */
  const run = useCallback(
    async (key: string, fn: () => Promise<void>) => {
      setPending(key);
      try {
        await fn();
      } catch {
        toast.error(OFFLINE);
      } finally {
        setPending(null);
      }
    },
    [toast]
  );

  const sendJson = useCallback(async (url: string, method: string, body?: unknown) => {
    const res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { res, out: await readJson(res) };
  }, []);

  // ---------------------------------------------------------------- navigation

  /**
   * Switch between the technical and commercial document. With unsaved section edits the
   * switch is parked until the person confirms (see `pendingDocSwitch`), unless forced.
   */
  const setDocType = useCallback(
    (dt: DocType, opts: { force?: boolean } = {}) => {
      if (dt === docType) return;
      if (dirtyRef.current && !opts.force) {
        setPendingDocSwitch(dt);
        return;
      }
      setPendingDocSwitch(null);
      setDocTypeState(dt);
      loadSection(sectionsFor(dt)[0]);
    },
    [docType, loadSection, sectionsFor]
  );

  const selectSection = useCallback(
    (id: string) => {
      loadSection((data.sections ?? []).find((s) => s.id === id));
    },
    [data.sections, loadSection]
  );

  const setSectionText = useCallback((text: string) => {
    setSectionTextState(text);
    setSectionDirty(true);
  }, []);

  const discardSectionEdits = useCallback(() => {
    const current = (data.sections ?? []).find((s) => s.id === activeSectionRef.current);
    setSectionTextState(current?.content ?? '');
    setSectionDirty(false);
  }, [data.sections]);

  // -------------------------------------------------------------------- intake

  const uploadAndProcess = (file: File) =>
    run('upload', async () => {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('sourceType', 'rfp');
      fd.append('classification', 'confidential');
      const upRes = await fetch(`/api/bids/${bidId}/files`, { method: 'POST', body: fd });
      const upData = await readJson(upRes);
      if (!upRes.ok) {
        toast.error(
          upRes.status === 413
            ? tr('“{0}” is larger than the server accepts. Split it or upload a smaller file.', file.name)
            : (uploadRejectionText(upData?.code, file.name, tr) ??
                apiErrorText(upData, tr('“{0}” was rejected. Check the file type and size.', file.name)))
        );
        return;
      }
      const uploaded = upData.file as { id: string };
      const sanitized = upData.sanitized as { removed?: string[] } | null | undefined;
      const { res, out } = await sendJson(`/api/bids/${bidId}/files/${uploaded.id}/process`, 'POST');
      if (!res.ok) {
        toast.error(
          uploadRejectionText(out?.code, file.name, tr) ?? apiErrorText(out, tr('“{0}” was uploaded but could not be read.', file.name))
        );
        await refresh();
        return;
      }
      const pages = Number(out.pages ?? 0);
      const inserted = Number(out.insertedCount ?? 0);
      const duplicateOf = upData.duplicateOf as { name?: string } | null | undefined;
      const dropped = Number(out.droppedCount ?? 0);
      const notes: string[] = [];
      if (duplicateOf?.name) {
        notes.push(tr('“{0}” has the same content as “{1}”. It was kept, but its requirements were not added again.', file.name, duplicateOf.name));
      }
      if (sanitized?.removed?.length) {
        notes.push(tr('Built-in scripts were removed from “{0}” before it was read. Only the cleaned copy is stored.', file.name));
      }
      const cad = out.cad as { layers?: number; textItems?: number; attributes?: number; dimensions?: number; truncated?: boolean } | null | undefined;
      if (cad) {
        notes.push(
          tr(
            'Drawing read: {0, plural, one {# layer} other {# layers}}, {1, plural, one {# text label} other {# text labels}} and {2, plural, one {# dimension} other {# dimensions}}.',
            Number(cad.layers ?? 0),
            Number(cad.textItems ?? 0) + Number(cad.attributes ?? 0),
            Number(cad.dimensions ?? 0)
          )
        );
        if (cad.truncated) notes.push(tr('This drawing has more text than one upload reads, so some labels were left out.'));
      }
      if (dropped > 0) {
        notes.push(
          tr('{0, plural, one {# more candidate requirement was} other {# more candidate requirements were}} left out because one file can add at most 200. Split the document to capture them.', dropped)
        );
      }
      const ocr = out.ocr as { ocrPages?: number; lowConfidencePages?: number[]; unreadablePages?: number[]; pagesOverLimit?: number } | null | undefined;
      if (ocr) {
        if (ocr.ocrPages) notes.push(tr('{0, plural, one {# scanned page was} other {# scanned pages were}} read with OCR on this server.', ocr.ocrPages));
        if (ocr.lowConfidencePages?.length) {
          notes.push(tr('Check {0, plural, one {page {1}} other {pages {1}}} against the original: OCR was unsure of the text.', ocr.lowConfidencePages.length, ocr.lowConfidencePages.join(', ')));
        }
        if (ocr.unreadablePages?.length) {
          notes.push(tr('{0, plural, one {Page {1} had} other {Pages {1} had}} no readable text and {0, plural, one {was} other {were}} left out of the requirements.', ocr.unreadablePages.length, ocr.unreadablePages.join(', ')));
        }
        if (ocr.pagesOverLimit) notes.push(tr('{0, plural, one {# scanned page was} other {# scanned pages were}} over the OCR limit for one file. Split the file to read them.', ocr.pagesOverLimit));
      } else if (typeof out.ocrNote === 'string' && out.ocrNote) {
        notes.push(tr(out.ocrNote));
      }
      setIntakeNotice(notes.length > 0 ? notes.join(' ') : null);
      if (out.alreadyProcessed === true) {
        toast.success(tr('“{0}” was already processed. No requirements were added.', file.name));
      } else {
        toast.success(
          tr('“{0}” read: {1, plural, one {# page} other {# pages}}, {2, plural, one {# requirement} other {# requirements}} found by rule-based extraction.', file.name, pages, inserted)
        );
      }
      await refresh();
    });

  const selectCompanyProfile = (profileId: string) =>
    run('profile', async () => {
      const { res, out } = await sendJson(`/api/bids/${bidId}`, 'PATCH', { companyProfileId: profileId });
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t change the branding profile.')));
        return;
      }
      setBrandingPreviewHtml(null);
      toast.success(tr('Branding profile updated for this bid.'));
      await refresh();
    });

  const loadBrandingPreview = () =>
    run('branding-preview', async () => {
      const res = await fetch(`/api/bids/${bidId}/branding-preview`);
      const out = await readJson(res);
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t load the branding preview.')));
        return;
      }
      setBrandingPreviewHtml(typeof out.previewHtml === 'string' ? out.previewHtml : null);
    });

  const selectTemplate = (templateId: string, dt: DocType) =>
    run(`template-${dt}`, async () => {
      const { res, out } = await sendJson(`/api/bids/${bidId}`, 'PATCH', { templateId, documentType: dt });
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t apply the template.')));
        return;
      }
      toast.success(tr('{0} template applied. Sections and requirement mappings were updated.', tr(DOC_LABEL[dt])));
      await refresh({ resetEditor: true });
    });

  // -------------------------------------------------------------- requirements

  const updateRequirement = (
    reqId: string,
    patch: {
      reviewStatus?: string;
      responseText?: string;
      mappedSectionKey?: string | null;
      mappedDocumentType?: DocType | 'both';
      interpretation?: string | null;
      evidenceText?: string | null;
      clauseRef?: string | null;
      responsibleAgent?: 'technical' | 'commercial' | 'compliance';
    },
    code?: string
  ) =>
    run(`req-${reqId}`, async () => {
      const { res, out } = await sendJson(`/api/bids/${bidId}/requirements/${reqId}`, 'PATCH', patch);
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t update {0}.', code ?? 'the requirement')));
        return;
      }
      toast.success(tr('{0} updated.', code ?? 'Requirement'));
      await refresh();
    });

  /**
   * Saves several requirement rows at once, for "Use all suggested text": one update per row, then one
   * refresh. Each row goes through the same server checks as a single edit.
   */
  const updateRequirements = (items: Array<{ reqId: string; patch: { interpretation?: string; evidenceText?: string; responseText?: string } }>) =>
    run('req-bulk', async () => {
      let saved = 0;
      for (const item of items) {
        const { res } = await sendJson(`/api/bids/${bidId}/requirements/${item.reqId}`, 'PATCH', item.patch);
        if (res.ok) saved += 1;
      }
      if (saved < items.length) {
        toast.error(tr('{0} of {1} requirements were updated. Try the rest again.', saved, items.length));
      } else {
        toast.success(tr('{0, plural, one {# requirement} other {# requirements}} updated.', saved));
      }
      await refresh();
    });

  const autoMapRequirements = () =>
    run('automap', async () => {
      const { res, out } = await sendJson(`/api/bids/${bidId}/requirements/map`, 'POST');
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t map the requirements.')));
        return;
      }
      const mapped = Number(out.mappedCount ?? 0);
      const unmapped = Number(out.unmappedCount ?? 0);
      toast.success(
        unmapped > 0
          ? tr('{0} mapped to sections. {1} need a section chosen by hand.', mapped, unmapped)
          : tr('{0, plural, one {# requirement} other {# requirements}} mapped to sections.', mapped)
      );
      await refresh();
    });

  // ------------------------------------------------------------------ drafting

  const addSection = (title: string, opts: { mapReqId?: string; docType?: DocType } = {}) =>
    run('add-section', async () => {
      const dt = opts.docType ?? docType;
      const clean = title.trim();
      if (!clean) return;
      const { res, out } = await sendJson(`/api/bids/${bidId}/sections`, 'POST', {
        documentType: dt,
        title: clean,
        isOptional: true,
      });
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t add the section.')));
        return;
      }
      if (opts.mapReqId && typeof out.sectionKey === 'string') {
        const mapped = await sendJson(`/api/bids/${bidId}/requirements/${opts.mapReqId}`, 'PATCH', {
          mappedSectionKey: out.sectionKey,
          mappedDocumentType: dt,
        });
        if (!mapped.res.ok) {
          toast.error(apiErrorText(mapped.out, tr('Section “{0}” was added, but the requirement could not be mapped to it.', clean)));
          await refresh();
          return;
        }
      }
      toast.success(tr('Section “{0}” added to the {1} proposal.', clean, dt));
      await refresh({
        selectSectionId: !opts.mapReqId && typeof out.sectionId === 'string' ? out.sectionId : undefined,
      });
    });

  const patchSection = (
    sectionId: string,
    patch: { title?: string; isOptional?: boolean; moveDirection?: 'up' | 'down' },
    okText: string
  ) =>
    run(`section-meta-${Object.keys(patch)[0] ?? 'x'}`, async () => {
      const { res, out } = await sendJson(`/api/bids/${bidId}/sections`, 'PATCH', { sectionId, ...patch });
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t update the section.')));
        return;
      }
      toast.success(okText);
      await refresh();
    });

  const deleteSection = (sectionId: string, title: string) =>
    run('delete-section', async () => {
      const { res, out } = await sendJson(`/api/bids/${bidId}/sections`, 'DELETE', { sectionId });
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t remove “{0}”.', title)));
        return;
      }
      toast.success(tr('Section “{0}” removed.', title));
      await refresh({ resetEditor: true });
    });

  const draftAll = (dt: DocType) =>
    run('draft-all', async () => {
      const { res, out } = await sendJson(`/api/bids/${bidId}/draft-runs`, 'POST', { documentType: dt });
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('The draft run failed. Nothing was changed.')));
        return;
      }
      const runs = (Array.isArray(out.runs) ? out.runs : []) as Array<{ modelFallbackReason?: string | null }>;
      const n = runs.length;
      const fallbacks = runs.map((r) => r.modelFallbackReason).filter((r): r is string => Boolean(r));
      setDraftNotice(
        fallbacks.length > 0
          ? tr('{0} of {1, plural, one {# section was} other {# sections were}} written by the template engine because the configured model could not be used. {2}', fallbacks.length, n, fallbacks[0])
          : null
      );
      toast.success(tr('{0, plural, one {# section} other {# sections}} of the {1} proposal drafted from approved sources.', n, dt));
      setDiff(null);
      await refresh({ resetEditor: true });
    });

  const saveSection = (rtlDirection?: 'ltr' | 'rtl', overrideContent?: string) =>
    run(rtlDirection ? 'section-direction' : 'save-section', async () => {
      const id = activeSectionRef.current;
      if (!id) return;
      const { res, out } = await sendJson(`/api/bids/${bidId}/sections/${id}`, 'PATCH', {
        content: overrideContent ?? sectionText,
        rtlDirection,
      });
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t save the section. Your text is still in the editor.')));
        return;
      }
      const snapshot = out.snapshot as { versionNumber?: number } | undefined;
      toast.success(
        rtlDirection
          ? tr('Text direction set to {0}.', rtlDirection === 'rtl' ? 'right-to-left' : 'left-to-right')
          : tr('Section saved{0}. Approvals on the previous version no longer apply.', snapshot?.versionNumber ? ` (document version ${snapshot.versionNumber})` : '')
      );
      await refresh({ resetEditor: true });
    });

  const regenerateSection = () =>
    run('regenerate', async () => {
      const id = activeSectionRef.current;
      if (!id) return;
      const { res, out } = await sendJson(`/api/bids/${bidId}/sections/${id}/regenerate`, 'POST');
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t regenerate the section. The current text is unchanged.')));
        return;
      }
      const prev = typeof out.previousContent === 'string' ? out.previousContent : '';
      const next = typeof out.newContent === 'string' ? out.newContent : '';
      setDiff(prev.trim() ? { prev, next } : null);
      setDraftNotice(
        typeof out.modelFallbackReason === 'string' && out.modelFallbackReason
          ? tr('This section was written by the template engine because the configured model could not be used. {0}', out.modelFallbackReason)
          : null
      );
      toast.success(tr('Section regenerated from approved sources.'));
      await refresh({ resetEditor: true });
    });

  const toggleAsset = (assetId: string, currentlyDisabled: boolean, title: string) =>
    run(`asset-${assetId}`, async () => {
      const { res, out } = await sendJson(`/api/bids/${bidId}/knowledge-toggle`, 'POST', {
        assetId,
        disabled: !currentlyDisabled,
      });
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t change “{0}” for this bid.', title)));
        return;
      }
      toast.success(
        currentlyDisabled ? tr('“{0}” can be cited in this bid again.', title) : tr('“{0}” is excluded from this bid.', title)
      );
      await refresh();
    });

  // ------------------------------------------------------------------ estimate

  const setLineItems = useCallback((next: EstimateLine[]) => {
    setLineItemsState(next);
    setEstimateDirty(true);
  }, []);
  const setOverallDiscountPct = useCallback((v: string) => {
    setOverallDiscountState(v);
    setEstimateDirty(true);
  }, []);
  const setAssumptions = useCallback((v: string) => {
    setAssumptionsState(v);
    setEstimateDirty(true);
  }, []);
  const setExclusions = useCallback((v: string) => {
    setExclusionsState(v);
    setEstimateDirty(true);
  }, []);

  const loadBoqFromDocuments = () =>
    run('boq', async () => {
      const { res, out } = await sendJson(`/api/bids/${bidId}/boq`, 'POST', {});
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('Could not extract BOQ items from uploaded documents.')));
        return;
      }
      const extracted = Array.isArray(out.lineItems) ? (out.lineItems as EstimateLine[]) : [];
      if (extracted.length === 0) {
        toast.error(tr('No BOQ items, packages, or mandatory deliverables were found in the uploaded documents.'));
        return;
      }
      setLineItemsState(extracted);
      setEstimateDirty(true);
      toast.success(
        tr('Loaded {0} BOQ line items from uploaded documents. Enter quantities/rates and save.', extracted.length)
      );
    });

  const saveEstimate = (linesOverride?: EstimateLine[]) =>
    run('estimate', async () => {
      const lines = linesOverride ?? lineItems;
      const { res, out } = await sendJson(`/api/bids/${bidId}/estimates`, 'POST', {
        rateCardVersionId: data.rateVersions?.[0]?.id ?? null,
        taxProfileId: data.ruleVersions?.[0]?.id ?? null,
        overallDiscountPct,
        assumptions,
        exclusions,
        lineItems: lines.map((l) => ({ ...l, sourceRef: l.sourceRef || 'Manual scope input' })),
      });
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t calculate the estimate. Check the quantities, rates and discounts.')));
        return;
      }
      const computed = out.computed as
        | { totalPrice?: string; grossMarginPct?: string; withholdingTaxAmount?: string }
        | undefined;
      const manual = Number(out.manualCostLineCount ?? 0);
      setWithholdingTaxAmount(computed?.withholdingTaxAmount ?? null);
      toast.success(
        tr('Estimate saved: total {0} {1}, gross margin {2}%.', data.bid.currency, formatAmount(computed?.totalPrice), computed?.grossMarginPct ?? '—') +
          (manual > 0
            ? ' ' + tr('{0, plural, one {# line uses} other {# lines use}} a manual cost and will need an executive exception.', manual)
            : '')
      );
      const next = await refresh();
      // Show what the server stored: costs of rate-card roles are taken from the approved rate card.
      const saved = parseJsonArray<EstimateLine>(next?.estimate?.line_items_json);
      if (saved.length > 0) setLineItemsState(saved);
      setEstimateDirty(false);
    });

  /**
   * Puts the priced lines of an uploaded supplier quotation into the estimate and saves it, so the
   * totals, VAT and margin are recalculated on the server straight away.
   */
  const applyQuotedLines = (quoted: QuotedEstimateLine[]) => {
    // A bid with no saved estimate starts with one example line; quote lines replace it.
    const onlyExample = !data.estimate && !estimateDirty && lineItems.length === 1 && lineItems[0]?.id === 'line_1';
    const next = mergeQuotedLines(onlyExample ? [] : lineItems, quoted, String(Date.now()));
    setLineItemsState(next);
    setEstimateDirty(true);
    return saveEstimate(next);
  };

  // -------------------------------------------------------- review and export

  const runCompliance = () =>
    run('compliance', async () => {
      const { res, out } = await sendJson(`/api/bids/${bidId}/compliance`, 'POST');
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('The checks could not be run.')));
        return;
      }
      const blockers = Number(out.blockerCount ?? 0);
      const warnings = Number(out.warningCount ?? 0);
      toast.success(
        tr('Checks complete: {0, plural, one {# blocker} other {# blockers}}, {1, plural, one {# warning} other {# warnings}}.', blockers, warnings)
      );
      await refresh();
    });

  /** Returns true when the decision was recorded, so the caller can close its dialog. */
  const decideApproval = async (args: {
    stage: string;
    decision: 'approved' | 'changes_requested';
    reason: string;
    isExceptionApproval: boolean;
    docType: DocType;
  }): Promise<boolean> => {
    const version = (data.versions ?? []).find((v) => docTypeOf(v) === args.docType);
    if (!version) {
      toast.error(tr('The {0} proposal has no saved version to approve yet.', args.docType));
      return false;
    }
    let ok = false;
    await run('approval', async () => {
      const { res, out } = await sendJson(`/api/bids/${bidId}/approvals`, 'POST', {
        documentType: args.docType,
        stage: args.stage,
        decision: args.decision,
        reason: args.reason,
        isExceptionApproval: args.isExceptionApproval,
        bidVersionId: version.id,
        versionHash: version.content_hash,
      });
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('The decision was not recorded.')));
        if (res.status === 409) await refresh();
        return;
      }
      ok = true;
      toast.success(
        args.decision === 'approved'
          ? tr('{0} approved at the {1} stage.', tr(DOC_LABEL[args.docType]), tr(STAGE_LABEL[args.stage] ?? args.stage.replace(/_/g, ' ')))
          : tr('Changes requested on the {0} proposal.', args.docType)
      );
      await refresh();
    });
    return ok;
  };

  const loadPreview = (dt: DocType) =>
    run(`preview-${dt}`, async () => {
      const res = await fetch(`/api/bids/${bidId}/preview?documentType=${dt}`);
      const out = await readJson(res);
      if (!res.ok || typeof out.html !== 'string') {
        toast.error(apiErrorText(out, tr('We couldn’t build the {0} proposal preview.', dt)));
        return;
      }
      setPreview({ docType: dt, html: out.html });
    });

  const exportDocument = (format: 'pdf' | 'docx', mode: 'final' | 'draft_preview', dt: DocType) =>
    run(`export-${mode}-${format}`, async () => {
      const { res, out } = await sendJson(`/api/bids/${bidId}/exports`, 'POST', {
        documentType: dt,
        format,
        mode,
      });
      if (!res.ok) {
        toast.error(tr('Export blocked. {0}', apiErrorText(out, tr('The server refused the export.'))));
        await refresh();
        return;
      }
      const fileName = typeof out.fileName === 'string' ? out.fileName : `${dt}-proposal.${format}`;
      const url = typeof out.downloadUrl === 'string' ? out.downloadUrl : '';
      if (url) {
        setLastExport({ fileName, url, docType: dt });
        triggerDownload(url);
      }
      toast.success(tr('{0} is ready. Your download should start now.', fileName));
      await refresh();
    });

  // ------------------------------------------------------------------ derived

  const workflow = useMemo(() => summarizeWorkflow(data, tr, pipelineSignals), [data, tr, pipelineSignals]);
  const docSections = sectionsFor(docType);
  const activeSection = docSections.find((s) => s.id === activeSectionId) ?? docSections[0] ?? null;
  const sourceLookup = useMemo(() => {
    const map = new Map<string, string>();
    for (const sf of data.sourceFiles ?? []) map.set(sf.id, sf.original_name);
    for (const ka of knowledge ?? []) map.set(ka.id, ka.title);
    return map;
  }, [data.sourceFiles, knowledge]);

  const role = session.role;
  const can = {
    upload: role === 'admin' || role === 'bid_owner' || role === 'contributor',
    editBid: role === 'admin' || role === 'bid_owner',
    draftRun: role === 'admin' || role === 'bid_owner' || role === 'contributor',
    draftEdit: role === 'admin' || role === 'bid_owner' || role === 'contributor' || role === 'technical_reviewer',
    estimate: role === 'admin' || role === 'bid_owner' || role === 'commercial_reviewer',
    /** Mirrors canSeePrices on the server, which decides; this only hides controls that would be refused. */
    seePrices:
      role === 'admin' || role === 'bid_owner' || role === 'commercial_reviewer' || role === 'executive_approver',
    exportDraft: role !== 'auditor',
    exportFinal:
      role === 'admin' || role === 'bid_owner' || role === 'commercial_reviewer' || role === 'executive_approver',
    signException: role === 'admin' || role === 'executive_approver',
    signStage: (stage: string) => role === 'admin' || role === stage,
  };

  return {
    session,
    bidId,
    refresh,
    data,
    bid: data.bid,
    knowledge,
    workflow,
    can,
    pending,
    busy,
    // navigation
    step,
    setStep,
    docType,
    setDocType,
    pendingDocSwitch,
    cancelDocSwitch: () => setPendingDocSwitch(null),
    gate: (dt: DocType) => gateFor(data, dt),
    versionFor: (dt: DocType) => (data.versions ?? []).find((v) => docTypeOf(v) === dt) ?? null,
    // intake
    uploadAndProcess,
    intakeNotice,
    draftNotice,
    dismissDraftNotice: () => setDraftNotice(null),
    withholdingTaxAmount,
    selectCompanyProfile,
    loadBrandingPreview,
    brandingPreviewHtml,
    selectTemplate,
    // requirements
    updateRequirement,
    updateRequirements,
    autoMapRequirements,
    // drafting
    docSections,
    activeSection,
    selectSection,
    sectionText,
    setSectionText,
    sectionDirty,
    discardSectionEdits,
    viewMode,
    setViewMode,
    diff,
    clearDiff: () => setDiff(null),
    addSection,
    patchSection,
    deleteSection,
    draftAll,
    saveSection,
    regenerateSection,
    toggleAsset,
    disabledAssetIds: new Set<string>(data.disabledAssetIds ?? []),
    sourceLookup,
    // estimate
    rateRoles,
    lineItems,
    setLineItems,
    overallDiscountPct,
    setOverallDiscountPct,
    assumptions,
    setAssumptions,
    exclusions,
    setExclusions,
    estimateDirty,
    loadBoqFromDocuments,
    saveEstimate,
    applyQuotedLines,
    // review & export
    runCompliance,
    decideApproval,
    preview,
    loadPreview,
    closePreview: () => setPreview(null),
    exportDocument,
    lastExport,
  };
}

export type BidWorkspace = ReturnType<typeof useBidWorkspace>;
