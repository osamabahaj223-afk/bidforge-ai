'use client';

import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  Eye,
  FilePlus2,
  PencilLine,
  Plus,
  RefreshCw,
  Trash2,
  TriangleAlert,
  WandSparkles,
} from 'lucide-react';
import {
  extractPendingConfirmations,
  resolveAllConfirmationsInContent,
  resolveConfirmationInContent,
} from '@/lib/confirmations';
import { RichSectionView } from '../RichSectionView';
import { Alert } from '../ui/Alert';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ConfirmDialog } from '../ui/Dialog';
import { EmptyState } from '../ui/EmptyState';
import { controlClass } from '../ui/FormField';
import { Segmented } from '../ui/Tabs';
import { useToast } from '../ui/Toast';
import { cx, formatDate } from '../ui/cx';
import type { DocType, SectionRow } from './types';
import { DOC_LABEL } from './types';
import { GulfSectionsPanel } from './GulfSectionsPanel';
import { ProposalStructurePanel } from './ProposalStructurePanel';
import { BidContentsDialog } from './BidContentsDialog';
import { ProposalBuilderPanel } from './ProposalBuilderPanel';
import type { BidWorkspace } from './useBidWorkspace';
import { useI18n } from '@/lib/i18n';

type Confirm =
  | { kind: 'switch'; run: () => void }
  | { kind: 'delete' }
  | { kind: 'regenerate' }
  | { kind: 'draft-all' }
  | null;

/** Where the current text came from. Only names a model when one actually wrote it. */
function Provenance({ section }: { section: SectionRow }) {
  const { tr } = useI18n();
  if (!(section.content ?? '').trim()) return null;
  if (section.model_provider === 'human_edit') {
    return <Badge title={tr('The current version was written or edited by a person.')}>{tr('Edited by hand')}</Badge>;
  }
  if (Boolean(section.is_demo_output) || section.model_provider === 'demo_deterministic') {
    return (
      <Badge title={tr('Assembled by the built-in template engine from approved sources. No language model was used.')}>
        {tr('Template draft')}
      </Badge>
    );
  }
  const local = section.model_provider === 'local_openai_compatible';
  return (
    <Badge
      tone="brand"
      title={
        local
          ? tr('Written by the language model running on this deployment, from approved sources. Review before approval.')
          : tr('Written by the configured external language model from approved sources. Review before approval.')
      }
    >
      {local ? tr('Local model draft') : tr('Model draft')}
      {section.model_name ? ` · ${section.model_name}` : ''}
    </Badge>
  );
}

function SectionNav({
  ws,
  onSelect,
}: {
  ws: BidWorkspace;
  onSelect: (id: string) => void;
}) {
  const { tr } = useI18n();
  const [title, setTitle] = useState('');
  return (
    <Card padded={false} as="div" className="overflow-hidden">
      <div className="px-4 py-3 border-b border-line">
        <h2 className="text-sm font-semibold text-slate-900">{tr('Sections')}</h2>
      </div>
      {ws.docSections.length === 0 ? (
        <p className="px-4 py-5 text-[13px] text-slate-600">
          {tr('This document has no sections. Add one below, or apply a template in Intake.')}
        </p>
      ) : (
        <ol className="p-1.5 space-y-0.5 max-h-[26rem] overflow-y-auto">
          {ws.docSections.map((sec) => {
            const active = ws.activeSection?.id === sec.id;
            const empty = !(sec.content ?? '').trim();
            const confirm = Number(sec.needs_confirmation_count ?? 0);
            return (
              <li key={sec.id}>
                <button
                  type="button"
                  aria-current={active ? 'true' : undefined}
                  onClick={() => onSelect(sec.id)}
                  className={cx(
                    'w-full flex items-start gap-2.5 rounded-md px-2.5 py-2 text-start transition-colors',
                    active ? 'bg-brand-50 text-brand-950' : 'hover:bg-slate-100 text-slate-800'
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cx(
                      'mt-1.5 w-2 h-2 rounded-full shrink-0',
                      empty ? 'bg-surface ring-1 ring-inset ring-slate-400' : confirm > 0 ? 'bg-amber-500' : 'bg-emerald-500'
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className={cx('flex gap-1 text-[13px] leading-snug', active ? 'font-semibold' : 'font-medium')}>
                      {sec.section_number ? <span className="nums text-slate-500 shrink-0">{sec.section_number}</span> : null}
                      <span dir="auto" className="min-w-0">
                        {sec.title}
                      </span>
                    </span>
                    <span className="block text-xs text-slate-500">
                      {empty ? tr('Not drafted') : confirm > 0 ? tr('{0} to confirm', confirm) : tr('Drafted')}
                      {Boolean(sec.is_optional) ? tr(' · optional') : ''}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {ws.can.draftEdit && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) return;
            void ws.addSection(title, { docType: ws.docType }).then(() => setTitle(''));
          }}
          className="flex items-center gap-2 px-3 py-3 border-t border-line bg-slate-50/60"
        >
          <label htmlFor="new-section-title" className="sr-only">
            {tr('New section title')}
          </label>
          <input
            id="new-section-title"
            dir="auto"
            value={title}
            maxLength={180}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={tr('New section title')}
            className={cx(controlClass, 'h-8 text-[13px]')}
          />
          <Button
            type="submit"
            size="sm"
            iconOnly
            aria-label={tr('Add section')}
            disabled={ws.busy || title.trim().length < 2}
            loading={ws.pending === 'add-section'}
            icon={<Plus className="w-4 h-4" aria-hidden="true" />}
          />
        </form>
      )}
      <GulfSectionsPanel ws={ws} sectionCount={ws.docSections.length} />
      <ProposalStructurePanel ws={ws} sectionCount={ws.docSections.length} />
      <div className="mt-3">
        <BidContentsDialog bidId={ws.bidId} />
      </div>
    </Card>
  );
}

function EvidencePanel({ ws }: { ws: BidWorkspace }) {
  const { tr, lang } = useI18n();
  const today = new Date().toISOString().slice(0, 10);
  const usable = ws.knowledge.filter((k) => k.lifecycle_status === 'approved' && !(k.expiry_date && k.expiry_date < today));
  const excluded = usable.filter((k) => ws.disabledAssetIds.has(k.id)).length;
  return (
    <Card padded={false} as="div" className="overflow-hidden">
      <details className="group" open={usable.length > 0 && usable.length <= 4}>
        <summary className="flex items-center justify-between gap-2 px-4 py-3 list-none [&::-webkit-details-marker]:hidden hover:bg-slate-50">
          <span className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <BookOpen className="w-4 h-4 text-slate-500" aria-hidden="true" />
            {tr('Evidence')}
          </span>
          <span className="text-xs text-slate-500 nums whitespace-nowrap">
            {usable.length - excluded} {tr('of')} {usable.length} {tr('in use')}
          </span>
        </summary>
        <div className="border-t border-line">
          {usable.length === 0 ? (
            <p className="px-4 py-4 text-[13px] text-slate-600">
              {tr('No approved, unexpired evidence in the knowledge library. Drafts will mark unsupported statements as needing confirmation.')}
            </p>
          ) : (
            <ul className="divide-y divide-line max-h-80 overflow-y-auto">
              {usable.map((ka) => {
                const off = ws.disabledAssetIds.has(ka.id);
                return (
                  <li key={ka.id} className="flex items-start justify-between gap-3 px-4 py-2.5">
                    <div className="min-w-0">
                      <p dir="auto" className={cx('text-[13px] font-medium', off ? 'text-slate-400 line-through' : 'text-slate-800')}>
                        {ka.title}
                      </p>
                      {ka.expiry_date && (
                        <p className="text-xs text-slate-500 nums">{tr('Valid until')} {formatDate(ka.expiry_date, lang)}</p>
                      )}
                    </div>
                    {ws.can.draftRun && (
                      <Button
                        variant="link"
                        className="shrink-0"
                        disabled={ws.busy}
                        aria-label={tr('{0} “{1}” {2} this bid', off ? 'Use' : 'Exclude', ka.title, off ? 'in' : 'from')}
                        onClick={() => ws.toggleAsset(ka.id, off, ka.title)}
                      >
                        {off ? tr('Use') : tr('Exclude')}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </details>
    </Card>
  );
}

function SectionEditor({ ws, ask }: { ws: BidWorkspace; ask: (c: Confirm) => void }) {
  const { tr } = useI18n();
  const toast = useToast();
  const section = ws.activeSection;
  const [renaming, setRenaming] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [confDrafts, setConfDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    setRenaming(false);
    setConfDrafts({});
  }, [section?.id]);

  if (!section) {
    return (
      <Card>
        <EmptyState
          icon={<FilePlus2 className="w-5 h-5" aria-hidden="true" />}
          title={tr('The {0} proposal has no sections', ws.docType)}
          description={tr('Add a section from the list, or apply a template in Intake to create the standard structure.')}
          action={<Button onClick={() => ws.setStep('intake')}>{tr('Choose a template')}</Button>}
        />
      </Card>
    );
  }

  const empty = !(section.content ?? '').trim();
  const confirmCount = Number(section.needs_confirmation_count ?? 0);
  const index = ws.docSections.findIndex((s) => s.id === section.id);
  const optional = Boolean(section.is_optional);
  const rtl = section.rtl_direction === 'rtl';
  const pendingConfirmations = extractPendingConfirmations(ws.sectionText);

  async function confirmSingleStatement(lineIndex: number, itemId: string) {
    const updated = resolveConfirmationInContent(ws.sectionText, lineIndex, confDrafts[itemId]);
    if (updated === ws.sectionText) {
      toast.error(tr('This field is still blank. Type the answer first, then confirm it.'));
      return;
    }
    ws.setSectionText(updated);
    await ws.saveSection(undefined, updated);
  }

  async function confirmAllStatements() {
    const updated = resolveAllConfirmationsInContent(ws.sectionText);
    if (extractPendingConfirmations(updated).length > 0) toast.error(tr('Some fields are still blank and need an answer.'));
    if (updated === ws.sectionText) return;
    ws.setSectionText(updated);
    await ws.saveSection(undefined, updated);
  }

  function jumpToConfirmationLine(lineIndex: number) {
    ws.setViewMode('edit');
    setTimeout(() => {
      const ta = document.getElementById('section-editor') as HTMLTextAreaElement | null;
      if (!ta) return;
      const lines = ws.sectionText.split(/\r?\n/);
      let offset = 0;
      for (let i = 0; i < lineIndex && i < lines.length; i++) {
        offset += (lines[i]?.length ?? 0) + 1;
      }
      const lineLen = lines[lineIndex]?.length ?? 0;
      ta.focus();
      ta.setSelectionRange(offset, offset + lineLen);
    }, 50);
  }

  return (
    <Card padded={false} className="overflow-hidden">
      {/* Title row */}
      <div className="px-4 sm:px-6 pt-5 pb-4 border-b border-line space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
            {renaming ? (
              <form
                className="flex flex-wrap items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = newTitle.trim();
                  if (clean.length < 2 || clean === section.title) {
                    setRenaming(false);
                    return;
                  }
                  void ws.patchSection(section.id, { title: clean }, 'Section renamed.').then(() => setRenaming(false));
                }}
              >
                <label htmlFor="rename-section" className="sr-only">
                  {tr('Section title')}
                </label>
                <input
                  id="rename-section"
                  autoFocus
                  dir="auto"
                  value={newTitle}
                  maxLength={180}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className={cx(controlClass, 'h-9 max-w-md')}
                />
                <Button type="submit" size="sm" variant="primary" loading={ws.pending === 'section-meta-title'} disabled={ws.busy}>
                  {tr('Save title')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setRenaming(false)}>
                  {tr('Cancel')}
                </Button>
              </form>
            ) : (
              <h2 dir="auto" className="text-lg font-semibold tracking-tight text-slate-900">
                {section.section_number ? <span className="nums text-slate-500">{section.section_number} </span> : null}
                {section.title}
              </h2>
            )}
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <Provenance section={section} />
              {confirmCount > 0 && (
                <Badge tone="warning">
                  <TriangleAlert className="w-3 h-3" aria-hidden="true" />
                  {tr('{0, plural, one {# statement needs} other {# statements need}} confirmation', confirmCount)}
                </Badge>
              )}
              {optional && <Badge>{tr('Optional section')}</Badge>}
              {section.version_number ? (
                <span className="text-xs text-slate-500 nums">{tr('Version')} {section.version_number}</span>
              ) : null}
            </div>
          </div>

          {ws.can.draftEdit && (
            <div className="flex items-center gap-1" role="group" aria-label={tr('Section structure')}>
              <Button
                size="sm"
                variant="ghost"
                iconOnly
                aria-label={tr('Move section up')}
                title={tr('Move up')}
                disabled={ws.busy || index <= 0}
                onClick={() => ws.patchSection(section.id, { moveDirection: 'up' }, 'Section moved up.')}
                icon={<ArrowUp className="w-4 h-4" aria-hidden="true" />}
              />
              <Button
                size="sm"
                variant="ghost"
                iconOnly
                aria-label={tr('Move section down')}
                title={tr('Move down')}
                disabled={ws.busy || index === ws.docSections.length - 1}
                onClick={() => ws.patchSection(section.id, { moveDirection: 'down' }, 'Section moved down.')}
                icon={<ArrowDown className="w-4 h-4" aria-hidden="true" />}
              />
              <Button
                size="sm"
                variant="ghost"
                disabled={ws.busy}
                onClick={() => {
                  setNewTitle(section.title);
                  setRenaming(true);
                }}
              >
                {tr('Rename')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={ws.busy}
                aria-pressed={optional}
                title={optional ? tr('Optional sections may be left empty') : tr('Required sections must have content before approval')}
                onClick={() =>
                  ws.patchSection(
                    section.id,
                    { isOptional: !optional },
                    optional ? 'Section marked as required.' : 'Section marked as optional.'
                  )
                }
              >
                {optional ? tr('Make required') : tr('Make optional')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                iconOnly
                aria-label={tr('Remove section')}
                title={tr('Remove section')}
                className="text-red-700 hover:bg-red-50"
                disabled={ws.busy}
                onClick={() => ask({ kind: 'delete' })}
                icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
              />
            </div>
          )}
        </div>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented
            label={tr('Section view')}
            size="sm"
            value={ws.viewMode}
            onChange={ws.setViewMode}
            options={[
              { key: 'read', label: tr('Read'), icon: <Eye className="w-3.5 h-3.5" aria-hidden="true" /> },
              ...(ws.can.draftEdit
                ? [{ key: 'edit' as const, label: tr('Edit'), icon: <PencilLine className="w-3.5 h-3.5" aria-hidden="true" /> }]
                : []),
            ]}
          />
          <div className="flex flex-wrap items-center gap-2">
            {ws.can.draftEdit && !empty && (
              <Button
                size="sm"
                variant="ghost"
                disabled={ws.busy || ws.sectionDirty}
                loading={ws.pending === 'section-direction'}
                title={ws.sectionDirty ? tr('Save or discard your edits first') : undefined}
                onClick={() => ws.saveSection(rtl ? 'ltr' : 'rtl')}
              >
                {rtl ? tr('Set left-to-right') : tr('Set right-to-left')}
              </Button>
            )}
            {ws.can.draftRun && (
              <Button
                size="sm"
                disabled={ws.busy}
                loading={ws.pending === 'regenerate'}
                onClick={() => (empty && !ws.sectionDirty ? void ws.regenerateSection() : ask({ kind: 'regenerate' }))}
                icon={
                  empty ? (
                    <WandSparkles className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  )
                }
              >
                {empty ? tr('Generate draft') : tr('Regenerate')}
              </Button>
            )}
            {ws.viewMode === 'edit' && ws.can.draftEdit && (
              <>
                {ws.sectionDirty && (
                  <Button size="sm" variant="ghost" disabled={ws.busy} onClick={() => ws.discardSectionEdits()}>
                    {tr('Discard edits')}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="primary"
                  disabled={ws.busy || !ws.sectionDirty || !ws.sectionText.trim()}
                  loading={ws.pending === 'save-section'}
                  onClick={() => ws.saveSection()}
                >
                  {tr('Save section')}
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="px-4 sm:px-6 py-5 bg-slate-50/50 space-y-4" dir={section.rtl_direction}>
        {pendingConfirmations.length > 0 && ws.can.draftEdit && (
          <div className="rounded-lg border border-amber-300 bg-amber-50/80 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-950">
                <TriangleAlert className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                <span className="text-xs font-semibold">
                  {tr('{0, plural, one {# statement needs} other {# statements need}} confirmation in this section', pendingConfirmations.length)}
                </span>
              </div>
              {pendingConfirmations.length > 1 && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={ws.busy}
                  loading={ws.pending === 'save-section'}
                  onClick={() => void confirmAllStatements()}
                  icon={<CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                >
                  {tr('Confirm all ({0})', pendingConfirmations.length)}
                </Button>
              )}
            </div>
            <ul className="space-y-2">
              {pendingConfirmations.map((item) => (
                <li
                  key={item.id}
                  className="rounded-md border border-amber-200 bg-white p-2.5 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 flex-1 min-w-0">
                      <Badge tone="warning">
                        {item.kind === 'required_evidence' ? tr('Required Evidence') : tr('Needs Confirmation')} ·{' '}
                        {tr('Line {0}', item.lineIndex + 1)}
                      </Badge>
                      <p dir="auto" className="text-slate-800 break-words">
                        {item.statement}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={ws.busy}
                        onClick={() => jumpToConfirmationLine(item.lineIndex)}
                      >
                        {tr('Jump to line')}
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={ws.busy}
                        loading={ws.pending === 'save-section'}
                        onClick={() => void confirmSingleStatement(item.lineIndex, item.id)}
                        icon={<CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                      >
                        {tr('Confirm')}
                      </Button>
                    </div>
                  </div>
                  <input
                    type="text"
                    className={cx(controlClass, 'text-xs')}
                    placeholder={tr('Optional: enter verified wording or evidence reference before confirming…')}
                    value={confDrafts[item.id] ?? ''}
                    onChange={(e) => setConfDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))}
                  />
                </li>
              ))}
            </ul>
          </div>
        )}

        {ws.viewMode === 'edit' && ws.can.draftEdit ? (
          <div dir="ltr" className="space-y-2">
            <label htmlFor="section-editor" className="sr-only">
              {tr('Content of')} {section.title}
            </label>
            <textarea
              id="section-editor"
              dir={section.rtl_direction}
              rows={18}
              maxLength={40000}
              value={ws.sectionText}
              onChange={(e) => ws.setSectionText(e.target.value)}
              aria-describedby="section-editor-hint"
              className={cx(controlClass, 'py-3 font-mono text-[13px] leading-relaxed')}
            />
            <div id="section-editor-hint" className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                {tr('Markdown headings, lists and tables are formatted on export. Keep source IDs in place so citations stay linked. Write [NEEDS CONFIRMATION] next to any claim you cannot source.')}
              </span>
              <span className={cx('nums', ws.sectionDirty && 'text-amber-800 font-medium')}>
                {ws.sectionDirty ? tr('Unsaved edits · ') : ''}
                {ws.sectionText.length.toLocaleString('en-US')} / 40,000
              </span>
            </div>
          </div>
        ) : (
          <RichSectionView
            content={ws.sectionText}
            sourceLookup={ws.sourceLookup}
            emptyTitle={tr('This section has no content yet')}
            emptyHint={
              ws.can.draftRun
                ? 'Generate a draft from approved sources, or switch to Edit and write it yourself.'
                : 'A bid owner or contributor can generate or write this section.'
            }
          />
        )}

        {ws.diff && (
          <div dir="ltr" className="rounded-lg border border-line bg-surface">
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-line">
              <h3 className="text-sm font-semibold text-slate-900">{tr('Compare with the previous version')}</h3>
              <Button size="sm" variant="ghost" onClick={() => ws.clearDiff()}>
                {tr('Hide comparison')}
              </Button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-line">
              <div className="bg-surface p-4">
                <p className="text-xs font-medium text-slate-500 mb-2">{tr('Before')}</p>
                <RichSectionView content={ws.diff.prev} sourceLookup={ws.sourceLookup} framed={false} />
              </div>
              <div className="bg-surface p-4">
                <p className="text-xs font-medium text-slate-500 mb-2">{tr('After regenerating')}</p>
                <RichSectionView content={ws.diff.next} sourceLookup={ws.sourceLookup} framed={false} />
              </div>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

export function DraftingTab({ ws }: { ws: BidWorkspace }) {
  const { tr } = useI18n();
  const [confirm, setConfirm] = useState<Confirm>(null);
  const section = ws.activeSection;
  const draftedCount = ws.docSections.filter((s) => (s.content ?? '').trim()).length;
  const commercialNeedsEstimate = ws.docType === 'commercial' && !ws.data.estimate;

  /** Changing section or document with unsaved text asks first. */
  function guarded(action: () => void) {
    if (ws.sectionDirty) setConfirm({ kind: 'switch', run: action });
    else action();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented<DocType>
          label={tr('Proposal document')}
          value={ws.docType}
          onChange={(dt) => ws.setDocType(dt)}
          options={[
            { key: 'technical', label: tr(DOC_LABEL.technical) },
            { key: 'commercial', label: tr(DOC_LABEL.commercial) },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => ws.loadPreview(ws.docType)}
            loading={ws.pending === `preview-${ws.docType}`}
            disabled={ws.busy || (ws.docType === 'commercial' && !ws.can.seePrices)}
            icon={<Eye className="w-4 h-4" aria-hidden="true" />}
          >
            {tr('Preview document')}
          </Button>
          {ws.can.draftRun && (
            <Button
              variant="primary"
              disabled={ws.busy || ws.docSections.length === 0}
              loading={ws.pending === 'draft-all'}
              onClick={() => (draftedCount > 0 || ws.sectionDirty ? setConfirm({ kind: 'draft-all' }) : void ws.draftAll(ws.docType))}
              icon={<WandSparkles className="w-4 h-4" aria-hidden="true" />}
            >
              {draftedCount > 0 ? tr('Redraft all sections') : tr('Draft all sections')}
            </Button>
          )}
        </div>
      </div>

      {ws.draftNotice && (
        <Alert
          tone="warning"
          title={tr('The template engine was used instead of the model')}
          action={
            <Button size="sm" variant="ghost" onClick={() => ws.dismissDraftNotice()}>
              {tr('Dismiss')}
            </Button>
          }
        >
          <span dir="auto">{ws.draftNotice}</span>
        </Alert>
      )}

      {commercialNeedsEstimate && (
        <Alert
          tone="warning"
          title={tr('Save an estimate before drafting the commercial proposal')}
          action={
            <Button size="sm" onClick={() => ws.setStep('estimate')}>
              {tr('Open the estimate')}
            </Button>
          }
        >
          {tr('Prices, tax and payment milestones in this document come from the saved estimate.')}
        </Alert>
      )}

      <ProposalBuilderPanel ws={ws} />

      <div className="grid grid-cols-1 lg:grid-cols-[17rem_minmax(0,1fr)] gap-5 items-start">
        <div className="space-y-4 lg:sticky lg:top-20">
          <SectionNav ws={ws} onSelect={(id) => guarded(() => ws.selectSection(id))} />
          <EvidencePanel ws={ws} />
        </div>
        <SectionEditor ws={ws} ask={setConfirm} />
      </div>

      <ConfirmDialog
        open={confirm?.kind === 'switch'}
        title={tr('Discard unsaved edits?')}
        confirmLabel={tr('Discard edits')}
        cancelLabel={tr('Keep editing')}
        tone="danger"
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm?.kind === 'switch') confirm.run();
          setConfirm(null);
        }}
      >
        <p>
          {tr('You changed')} <strong dir="auto">{section?.title}</strong> {tr('without saving. Leaving this section discards those edits.')}
        </p>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirm?.kind === 'delete'}
        title={tr('Remove this section?')}
        confirmLabel={tr('Remove section')}
        tone="danger"
        busy={ws.pending === 'delete-section'}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          if (section) await ws.deleteSection(section.id, section.title);
          setConfirm(null);
        }}
      >
        <p>
          <strong dir="auto">{section?.title}</strong> {tr('and its text will be removed from the')} {ws.docType} {tr('proposal. Requirements mapped to it will need a new section.')}
        </p>
        <p>{tr('Approvals already given for this document will no longer apply.')}</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirm?.kind === 'regenerate'}
        title={tr('Replace this section’s text?')}
        confirmLabel={tr('Regenerate section')}
        busy={ws.pending === 'regenerate'}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          await ws.regenerateSection();
          setConfirm(null);
        }}
      >
        <p>
          {tr('A new draft of')} <strong dir="auto">{section?.title}</strong> {tr('will replace the current text')}
          {ws.sectionDirty ? tr(', including your unsaved edits') : ''}{tr('. You can compare the two afterwards.')}
        </p>
        <p>{tr('Approvals already given for this document will no longer apply.')}</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirm?.kind === 'draft-all'}
        title={tr('Redraft the whole {0} proposal?', ws.docType)}
        confirmLabel={tr('Redraft all sections')}
        busy={ws.pending === 'draft-all'}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          await ws.draftAll(ws.docType);
          setConfirm(null);
        }}
      >
        <p>
          {tr('{0, plural, one {# section already has} other {# sections already have}} text. A new draft replaces the current text in every section, including hand edits', draftedCount)}
          {ws.sectionDirty ? tr(' and your unsaved changes') : ''}.
        </p>
        <p>{tr('Approvals already given for this document will no longer apply.')}</p>
      </ConfirmDialog>
    </div>
  );
}
