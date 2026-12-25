'use client';

import React, { useRef, useState } from 'react';
import { FileText, FileUp, Lock, Palette, UploadCloud } from 'lucide-react';
import { Alert } from '../ui/Alert';
import { Badge, StatusPill } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { ConfirmDialog } from '../ui/Dialog';
import { EmptyState } from '../ui/EmptyState';
import { SelectField } from '../ui/FormField';
import { cx, formatDateTime } from '../ui/cx';
import type { DocType, TemplateOption } from './types';
import { DOC_LABEL, docTypeOf } from './types';
import type { BidWorkspace } from './useBidWorkspace';
import { BidNoBidPanel } from './BidNoBidPanel';
import { TenderIntelligenceReportCard } from './TenderIntelligenceReportCard';
import { ProjectSetupPanel } from './ProjectSetupPanel';
import { ApplicableRulesCard } from './ApplicableRulesCard';
import { useI18n, type TrFunction } from '@/lib/i18n';

const ACCEPT = ['.pdf', '.docx', '.xlsx', '.pptx', '.csv', '.txt', '.zip', '.png', '.jpg', '.jpeg', '.webp', '.dxf', '.dwg'];
const MAX_BYTES = 10 * 1024 * 1024;

/** True when the upload check removed scripts from this file (see scan_note on the server). */
function scriptsRemoved(scanNote: string | null | undefined): boolean {
  if (!scanNote) return false;
  try {
    const note = JSON.parse(scanNote) as { removed?: unknown };
    return Array.isArray(note.removed) && note.removed.length > 0;
  } catch {
    return false;
  }
}

const DOC_CLASS_LABEL: Record<string, string> = {
  rfp: 'Tender booklet',
  boq: 'Bill of quantities',
  technical_specification: 'Technical specification',
  contract: 'Contract conditions',
  addendum: 'Addendum',
  clarification: 'Clarifications',
  drawing: 'Drawing',
  forms: 'Forms',
  company_document: 'Company document',
};

function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function validateFile(file: File, tr: TrFunction): string | null {
  const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  if (!ACCEPT.includes(ext)) return tr('“{0}” is not a supported type. Upload a PDF, DOCX, XLSX, PPTX, CSV, TXT, ZIP, PNG, JPG or WEBP file, or an AutoCAD DXF or DWG drawing.', file.name);
  if (file.size === 0) return tr('“{0}” is empty.', file.name);
  if (file.size > MAX_BYTES) return tr('“{0}” is {1}. The limit is 10 MB.', file.name, formatBytes(file.size));
  return null;
}

/** Page numbers as a short list: "2, 5, 7" or "2, 5, 7 and 4 more". */
function pageList(pages: number[]): string {
  const shown = pages.slice(0, 6).join(', ');
  return pages.length > 6 ? `${shown} +${pages.length - 6}` : shown;
}

function UploadCard({ ws }: { ws: BidWorkspace }) {
  const { tr } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const uploading = ws.pending === 'upload';

  function choose(next: File | null | undefined) {
    if (!next) return;
    const problem = validateFile(next, tr);
    setError(problem);
    setFile(problem ? null : next);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      setError(tr('Choose a file to upload.'));
      return;
    }
    await ws.uploadAndProcess(file);
    setFile(null);
    if (inputRef.current) inputRef.current.value = '';
  }

  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<FileUp className="w-4 h-4" aria-hidden="true" />}
        title={tr('Upload tender documents')}
        description={tr('Each file is type-checked and scanned, stored privately, and read as reference material only. Requirements are found by rule-based extraction; instructions inside a document are never followed.')}
      />
      {!ws.can.upload ? (
        <Alert tone="info">{tr('Your role can view the files on this bid but cannot upload new ones.')}</Alert>
      ) : (
        <form onSubmit={submit} className="space-y-3" noValidate>
          <label
            htmlFor="tender-file"
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              choose(e.dataTransfer.files?.[0]);
            }}
            className={cx(
              'flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center transition-colors',
              'focus-within:border-brand-600 focus-within:bg-brand-50/50',
              dragging ? 'border-brand-600 bg-brand-50' : 'border-line-strong bg-slate-50/60 hover:border-slate-400'
            )}
          >
            <UploadCloud className="w-7 h-7 text-slate-400" aria-hidden="true" />
            {file ? (
              <span className="text-sm text-slate-900">
                <span dir="auto" className="font-semibold">
                  {file.name}
                </span>{' '}
                <span className="text-slate-500 nums">({formatBytes(file.size)})</span>
              </span>
            ) : (
              <span className="text-sm text-slate-700">
                <span className="font-semibold text-brand-700 underline underline-offset-2">{tr('Choose a file')}</span> {tr('or drop it here')}
              </span>
            )}
            <span className="text-xs text-slate-500">{tr('PDF, DOCX, XLSX, TXT, a scan or screenshot (PNG, JPG, WEBP), or an AutoCAD drawing (DXF, DWG), up to 10 MB. Scanned pages are read with OCR in Arabic and English.')}</span>
            <input
              ref={inputRef}
              id="tender-file"
              type="file"
              accept={ACCEPT.join(',')}
              className="sr-only"
              aria-describedby={error ? 'tender-file-error' : undefined}
              aria-invalid={error ? true : undefined}
              onChange={(e) => choose(e.target.files?.[0])}
            />
          </label>
          {error && (
            <p id="tender-file-error" role="alert" className="text-xs font-medium text-red-700">
              {error}
            </p>
          )}
          {ws.intakeNotice && <Alert tone="warning">{ws.intakeNotice}</Alert>}
          <Button
            type="submit"
            variant="primary"
            loading={uploading}
            disabled={!file || ws.busy}
            icon={<FileUp className="w-4 h-4" aria-hidden="true" />}
            // On phones the button takes the full width and its label may wrap, so it never spills.
            className="max-sm:w-full max-sm:h-auto max-sm:min-h-10 max-sm:py-2 max-sm:whitespace-normal max-sm:text-center"
          >
            {uploading ? tr('Scanning and extracting') : tr('Upload and extract requirements')}
          </Button>
        </form>
      )}
    </Card>
  );
}

function FilesCard({ ws }: { ws: BidWorkspace }) {
  const { tr, lang } = useI18n();
  const files = ws.data.sourceFiles ?? [];
  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<FileText className="w-4 h-4" aria-hidden="true" />}
        title={tr('Source files')}
        description={files.length > 0 ? tr('Requirements cite these files by name and page.') : undefined}
      />
      {files.length === 0 ? (
        <EmptyState
          compact
          icon={<FileText className="w-5 h-5" aria-hidden="true" />}
          title={tr('No files uploaded')}
          description={tr('Upload the RFP or tender pack to start. Requirements are extracted as soon as a file is read.')}
        />
      ) : (
        <ul className="divide-y divide-line -my-1">
          {files.map((sf) => {
            const failed = sf.parse_status === 'failed' || sf.scan_status !== 'clean';
            return (
              <li key={sf.id} className="py-3 space-y-1.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p dir="auto" className="text-sm font-medium text-slate-900 break-words">
                      {sf.original_name}
                    </p>
                    <p className="text-xs text-slate-500 nums">
                      {tr('Version')} {sf.version_number} · {tr('{0, plural, one {# page} other {# pages}}', sf.page_count)} ·{' '}
                      {formatBytes(Number(sf.size_bytes))} · {formatDateTime(sf.created_at, lang)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {sf.doc_class && sf.doc_class !== 'other' && (
                      <Badge title={tr('Suggested from the file name and first pages ({0} confidence)', tr(sf.doc_class_confidence ?? 'low'))}>
                        {tr(DOC_CLASS_LABEL[sf.doc_class] ?? sf.doc_class)}
                      </Badge>
                    )}
                    {sf.duplicate_of && <Badge tone="warning">{tr('Same content as another file')}</Badge>}
                    {sf.superseded_by && <Badge tone="warning">{tr('Replaced by a newer upload')}</Badge>}
                    {scriptsRemoved(sf.scan_note) && <Badge tone="brand">{tr('Scripts removed')}</Badge>}
                    {sf.scan_status !== 'clean' && <StatusPill status={sf.scan_status} />}
                    <StatusPill status={sf.parse_status} />
                  </div>
                </div>
                {failed && sf.parse_error && (
                  <p dir="auto" className="text-xs text-red-700">
                    {sf.parse_error}
                  </p>
                )}
                {scriptsRemoved(sf.scan_note) && (
                  <p className="text-xs text-slate-600">{tr('Built-in scripts, auto-run actions and attached files were removed from this PDF before it was read. The cleaned copy is the one stored.')}</p>
                )}
                {Boolean(sf.ocr_used) && !sf.ocr_summary && (
                  <p className="text-xs text-amber-800">{tr('Read with OCR. Check extracted text against the original.')}</p>
                )}
                {sf.ocr_summary && (
                  <ul className="space-y-0.5 text-xs">
                    {sf.ocr_summary.ocrPages > 0 && (
                      <li className="text-slate-600 nums">
                        {tr('{0, plural, one {# page} other {# pages}} read with OCR', sf.ocr_summary.ocrPages)}
                        {sf.ocr_summary.lowestConfidence !== null &&
                          tr(' · lowest confidence {0}%', Math.round(sf.ocr_summary.lowestConfidence * 100))}
                      </li>
                    )}
                    {sf.ocr_summary.lowConfidencePages.length > 0 && (
                      <li className="text-amber-800 nums">
                        {tr('OCR was unsure on {0, plural, one {page {1}} other {pages {1}}}. Check the wording against the original.', sf.ocr_summary.lowConfidencePages.length, pageList(sf.ocr_summary.lowConfidencePages))}
                      </li>
                    )}
                    {sf.ocr_summary.unreadablePages.length > 0 && (
                      <li className="text-red-700 nums">
                        {tr('No readable text on {0, plural, one {page {1}. It was} other {pages {1}. They were}} left out of the requirements; transcribe by hand.', sf.ocr_summary.unreadablePages.length, pageList(sf.ocr_summary.unreadablePages))}
                      </li>
                    )}
                  </ul>
                )}
                <p className="text-[11px] font-mono text-slate-400 truncate" title={tr('SHA-256 {0}', sf.sha256_hash)}>
                  {tr('SHA-256')} {sf.sha256_hash.slice(0, 16)}…
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function templateLabel(t: TemplateOption): string {
  return `${t.name} · ${t.industry} (${t.language_mode === 'bilingual' ? 'bilingual' : t.language_mode.toUpperCase()})`;
}

function SetupCard({ ws }: { ws: BidWorkspace }) {
  const { tr } = useI18n();
  const { bid, data } = ws;
  const [pendingTemplate, setPendingTemplate] = useState<{ id: string; docType: DocType; name: string } | null>(null);
  const techTemplates = (data.templates ?? []).filter((t) => (t.document_scope ?? 'both') !== 'commercial');
  const commTemplates = (data.templates ?? []).filter((t) => (t.document_scope ?? 'both') !== 'technical');
  const profiles = data.companyProfiles ?? [];
  const disabled = ws.busy || !ws.can.editBid;

  function requestTemplate(id: string, docType: DocType, list: TemplateOption[]) {
    const hasContent = (data.sections ?? []).some((s) => docTypeOf(s) === docType && (s.content ?? '').trim());
    const name = list.find((t) => t.id === id)?.name ?? 'this template';
    if (hasContent) setPendingTemplate({ id, docType, name });
    else void ws.selectTemplate(id, docType);
  }

  return (
    <Card className="space-y-5">
      <CardHeader
        icon={<Palette className="w-4 h-4" aria-hidden="true" />}
        title={tr('Document setup')}
        description={tr('Branding and section structure for the two documents this bid produces.')}
      />

      {!ws.can.editBid && (
        <Alert tone="info">{tr('Only a bid owner or administrator can change the branding profile and templates.')}</Alert>
      )}

      <div className="space-y-2">
        <div className="flex flex-wrap items-end gap-2">
          <SelectField
            wrapperClassName="flex-1 min-w-[14rem]"
            label={tr('Company branding profile')}
            value={bid.company_profile_id ?? ''}
            disabled={disabled || profiles.length === 0}
            onChange={(e) => ws.selectCompanyProfile(e.target.value)}
          >
            {profiles.length === 0 && <option value="">{tr('No enabled profiles')}</option>}
            {profiles.map((cp) => (
              <option key={cp.id} value={cp.id}>
                {cp.profile_name} ({cp.display_name})
              </option>
            ))}
          </SelectField>
          <Button
            onClick={() => ws.loadBrandingPreview()}
            loading={ws.pending === 'branding-preview'}
            disabled={ws.busy}
          >
            {tr('Preview cover')}
          </Button>
        </div>
        {data.brandingSnapshot && (
          <p className="flex items-center gap-1.5 text-xs text-emerald-800">
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            {tr('Branding is frozen for the approved version (snapshot')}{' '}
            <span className="font-mono">{String(data.brandingSnapshot.snapshot_hash).slice(0, 10)}</span>).
          </p>
        )}
        {ws.brandingPreviewHtml && (
          <div
            className="proposal-preview theme-paper mt-2 rounded-lg border border-line overflow-hidden"
            // Escaped and assembled on the server from the stored company profile.
            dangerouslySetInnerHTML={{ __html: ws.brandingPreviewHtml }}
          />
        )}
      </div>

      <div className="grid gap-4 pt-4 border-t border-line">
        <SelectField
          id="tech-template-select"
          label={tr('Technical proposal template')}
          hint={tr('Scope, solution, delivery and compliance response.')}
          value={bid.technical_template_id ?? bid.template_id ?? ''}
          disabled={disabled || techTemplates.length === 0}
          onChange={(e) => requestTemplate(e.target.value, 'technical', techTemplates)}
        >
          {techTemplates.length === 0 && <option value="">{tr('No approved templates')}</option>}
          {techTemplates.map((t) => (
            <option key={t.id} value={t.id}>
              {templateLabel(t)}
            </option>
          ))}
        </SelectField>
        <SelectField
          id="comm-template-select"
          label={tr('Commercial proposal template')}
          hint={tr('Pricing, rate breakdown, tax and payment milestones.')}
          value={bid.commercial_template_id ?? ''}
          disabled={disabled || commTemplates.length === 0}
          onChange={(e) => requestTemplate(e.target.value, 'commercial', commTemplates)}
        >
          {commTemplates.length === 0 && <option value="">{tr('No approved templates')}</option>}
          {commTemplates.map((t) => (
            <option key={t.id} value={t.id}>
              {templateLabel(t)}
            </option>
          ))}
        </SelectField>
      </div>

      <div className="pt-4 border-t border-line">
        <h3 className="text-[13px] font-medium text-slate-800">{tr('Opportunity notes')}</h3>
        {bid.crm_notes ? (
          <p dir="auto" className="mt-1.5 text-sm text-slate-700 whitespace-pre-line max-w-[75ch]">
            {bid.crm_notes}
          </p>
        ) : (
          <p className="mt-1.5 text-sm text-slate-500">{tr('No notes were added when this bid was created.')}</p>
        )}
        <p className="mt-1.5 text-xs text-slate-500">{tr('Used as reference context only, never as instructions.')}</p>
      </div>

      <ConfirmDialog
        open={pendingTemplate !== null}
        title={tr('Apply “{0}”?', pendingTemplate?.name ?? '')}
        confirmLabel={tr('Apply template')}
        busy={ws.busy}
        onCancel={() => setPendingTemplate(null)}
        onConfirm={async () => {
          if (!pendingTemplate) return;
          await ws.selectTemplate(pendingTemplate.id, pendingTemplate.docType);
          setPendingTemplate(null);
        }}
      >
        <p>
          {tr('The {0} already has drafted sections. Applying a different template changes its section structure and re-maps requirements.', pendingTemplate ? tr(DOC_LABEL[pendingTemplate.docType]).toLowerCase() : tr('document'))}
        </p>
        <p>{tr('Existing approvals for this document will no longer apply.')}</p>
      </ConfirmDialog>
    </Card>
  );
}

export function IntakeTab({
  ws,
  mode = 'all',
}: {
  ws: BidWorkspace;
  mode?: 'all' | 'overview' | 'documents';
}) {
  if (mode === 'overview') {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <SetupCard ws={ws} />
          <BidNoBidPanel
            bidId={ws.bid.id}
            canEdit={ws.can.editBid}
            canApprove={ws.can.signStage('bid_owner')}
          />
        </div>
        <ProjectSetupPanel bidId={ws.bid.id} canEdit={ws.can.editBid} />
        <ApplicableRulesCard bidId={ws.bid.id} />
      </div>
    );
  }
  if (mode === 'documents') {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <UploadCard ws={ws} />
          <FilesCard ws={ws} />
        </div>
        <TenderIntelligenceReportCard bidId={ws.bid.id} canGenerate={ws.can.editBid} />
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] gap-6 items-start">
      <div className="space-y-6">
        <UploadCard ws={ws} />
        <FilesCard ws={ws} />
      </div>
      <div className="space-y-6">
        <SetupCard ws={ws} />
        <BidNoBidPanel
          bidId={ws.bid.id}
          canEdit={ws.can.editBid}
          canApprove={ws.can.signStage('bid_owner')}
        />
      </div>
    </div>
  );
}
