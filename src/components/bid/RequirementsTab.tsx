'use client';

import React, { useMemo, useRef, useState } from 'react';
import { CheckCheck, ListChecks, Quote, Search, Square, Wand2, WandSparkles } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { controlClass } from '../ui/FormField';
import { Segmented } from '../ui/Tabs';
import { cx } from '../ui/cx';
import type { DocType, RequirementRow, SectionRow } from './types';
import { docTypeOf } from './types';
import type { BidWorkspace } from './useBidWorkspace';
import { useI18n } from '@/lib/i18n';
import { collapseRepeatedCells } from '@/lib/sheet-text';
import { useToast } from '../ui/Toast';
import { FieldSuggestion, SuggestionFootnote } from './FieldSuggestion';

/** What "Suggest with AI" returned for one row. A field is null when it was not asked for. */
export interface RowSuggestion {
  requirementId: string;
  code: string;
  interpretation: string | null;
  evidence: string | null;
  responseNote: string | null;
  compliance: { position: string | null; reason: string } | null;
  missing: string[];
  sources: Array<{ kind: string; label: string }>;
  generator: 'model' | 'rules';
}

type SuggestField = 'interpretation' | 'evidence' | 'responseNote' | 'compliance';

/** Rows the screen asks for in one request; each row can take one model call. */
const SUGGEST_CHUNK = 5;

/** A row with something left to fill: an empty text field or no compliance position yet. */
function hasGaps(r: RequirementRow): boolean {
  return !(r.interpretation ?? '').trim() || !(r.evidence_text ?? '').trim() || !(r.response_text ?? '').trim() || r.review_status === 'unreviewed';
}

type Filter = 'all' | 'review' | 'unmapped' | 'stale';

const STATUS_HELP: Record<string, string> = {
  unreviewed: 'Unreviewed',
  compliant: 'Compliant',
  partial: 'Partially compliant',
  exception: 'Exception taken',
  clarification: 'Clarification needed',
  not_applicable: 'Not applicable',
};

function reqDocType(req: RequirementRow): DocType {
  return req.mapped_document_type === 'commercial' || req.category === 'Commercial' ? 'commercial' : 'technical';
}

function isUnmapped(req: RequirementRow): boolean {
  return Boolean(req.unmapped_review_required) || !req.mapped_section_key;
}

export function RequirementItem({
  ws,
  req,
  sections,
  readOnly,
  suggestion,
  suggesting,
  canSuggest,
  onSuggest,
  onDismiss,
}: {
  ws: BidWorkspace;
  req: RequirementRow;
  sections: SectionRow[];
  readOnly: boolean;
  suggestion?: RowSuggestion;
  suggesting: boolean;
  canSuggest: boolean;
  onSuggest: () => void;
  onDismiss: (field: SuggestField | 'all') => void;
}) {
  const { tr } = useI18n();
  const interpRef = useRef<HTMLInputElement>(null);
  const evidRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLInputElement>(null);
  /** "Edit first": the suggestion goes into the field unsaved; leaving the field saves it, like typing. */
  function editFirst(ref: React.RefObject<HTMLInputElement | null>, text: string, field: SuggestField) {
    onDismiss(field);
    const el = ref.current;
    if (!el) return;
    el.value = text;
    el.focus();
  }
  const sugText = (v: string | null | undefined) => (v && v.trim() ? v : null);
  const sInterp = sugText(suggestion?.interpretation);
  const sEvid = sugText(suggestion?.evidence);
  const sNote = sugText(suggestion?.responseNote);
  const sComp = suggestion?.compliance ?? null;
  const docType = reqDocType(req);
  const mandatory = Boolean(req.mandatory);
  const needsReview = mandatory && req.review_status === 'unreviewed';
  const unmapped = isUnmapped(req);
  const saving = ws.pending === `req-${req.id}`;
  const disabled = ws.busy || readOnly;
  const selectClass = cx(controlClass, 'h-9 text-[13px] pe-7');
  const techSections = sections.filter((s) => docTypeOf(s) === 'technical');
  const commSections = sections.filter((s) => docTypeOf(s) === 'commercial');
  const sourceName = ws.sourceLookup.get(req.source_file_id) ?? 'Source file';

  return (
    <li
      className={cx(
        'relative px-4 sm:px-5 py-5 space-y-3',
        needsReview && 'before:absolute before:inset-y-0 before:start-0 before:w-1 before:bg-amber-400',
        saving && 'opacity-70'
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-mono text-xs font-semibold px-1.5 py-0.5 rounded bg-slate-800 text-canvas">
          {req.trace_code ?? req.stable_code}
        </span>
        {req.trace_code && <span className="font-mono text-[11px] text-slate-500">{req.stable_code}</span>}
        {req.clause_ref && <Badge>{tr('Clause {0}', req.clause_ref)}</Badge>}
        {req.responsible_agent && <Badge tone="brand">{tr(AGENT_LABEL[req.responsible_agent])}</Badge>}
        {mandatory ? <Badge tone="danger">{tr('Mandatory')}</Badge> : <Badge>{tr('Optional')}</Badge>}
        <Badge>{req.category}</Badge>
        {req.origin_type !== 'source_extracted' && (
          <Badge tone="warning" title={tr('Not a direct quotation from the tender. Verify against the source.')}>
            {tr('Inferred, verify')}
          </Badge>
        )}
        {Boolean(req.stale) && (
          <Badge tone="warning" title={tr('The source file was replaced after this requirement was extracted.')}>
            {tr('Re-check against new upload')}
          </Badge>
        )}
        {unmapped && <Badge tone="warning">{tr('No section assigned')}</Badge>}
      </div>

      <p dir="auto" className="text-[15px] text-slate-900 leading-relaxed max-w-[85ch]">
        {collapseRepeatedCells(req.text)}
      </p>

      <figure className="flex gap-2.5 rounded-lg bg-slate-50 border border-line px-3 py-2.5 max-w-[85ch]">
        <Quote className="w-4 h-4 mt-0.5 shrink-0 text-slate-400 rtl:-scale-x-100" aria-hidden="true" />
        <div className="min-w-0">
          <blockquote dir="auto" className="text-[13px] text-slate-700 leading-relaxed break-words">
            {collapseRepeatedCells(req.citation_quote ?? '')}
          </blockquote>
          <figcaption dir="auto" className="mt-1 text-xs text-slate-500">
            {sourceName}{tr(', page')} {req.location_page}
            {req.location_section ? `, ${req.location_section}` : ''}
          </figcaption>
        </div>
      </figure>

      {unmapped && req.suggested_section_title && !readOnly && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-[13px] text-amber-950">
          <span>
            {tr('No existing section fits. Suggested new section in the')} {docType} {tr('proposal:')}{' '}
            <strong dir="auto">{req.suggested_section_title}</strong>
          </span>
          <Button
            size="sm"
            disabled={ws.busy}
            loading={ws.pending === 'add-section'}
            onClick={() => ws.addSection(req.suggested_section_title ?? '', { mapReqId: req.id, docType })}
          >
            {tr('Add section and map')}
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[13rem_minmax(0,1fr)_13rem]">
        <div>
          <label htmlFor={`doc-${req.id}`} className="block text-xs font-medium text-slate-600 mb-1">
            {tr('Answered in')}
          </label>
          <select
            id={`doc-${req.id}`}
            className={selectClass}
            value={req.mapped_document_type ?? docType}
            disabled={disabled}
            onChange={(e) =>
              ws.updateRequirement(
                req.id,
                { mappedDocumentType: e.target.value as DocType | 'both' },
                req.stable_code
              )
            }
          >
            <option value="technical">{tr('Technical proposal')}</option>
            <option value="commercial">{tr('Commercial proposal')}</option>
            <option value="both">{tr('Both documents')}</option>
          </select>
        </div>
        <div>
          <label htmlFor={`sec-${req.id}`} className="block text-xs font-medium text-slate-600 mb-1">
            {tr('Section')}
          </label>
          <select
            id={`sec-${req.id}`}
            className={selectClass}
            value={req.mapped_section_key ?? ''}
            disabled={disabled}
            onChange={(e) =>
              ws.updateRequirement(req.id, { mappedSectionKey: e.target.value || null }, req.stable_code)
            }
          >
            <option value="">{tr('Not assigned')}</option>
            {techSections.length > 0 && (
              <optgroup label={tr('Technical proposal')}>
                {techSections.map((sec) => (
                  <option key={`t:${sec.section_key}`} value={sec.section_key}>
                    {sec.section_number ? `${sec.section_number} ` : ''}
                    {sec.title}
                  </option>
                ))}
              </optgroup>
            )}
            {commSections.length > 0 && (
              <optgroup label={tr('Commercial proposal')}>
                {commSections.map((sec) => (
                  <option key={`c:${sec.section_key}`} value={sec.section_key}>
                    {sec.section_number ? `${sec.section_number} ` : ''}
                    {sec.title}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
        <div>
          <label htmlFor={`status-${req.id}`} className="block text-xs font-medium text-slate-600 mb-1">
            {tr('Compliance position')}
          </label>
          <select
            id={`status-${req.id}`}
            className={cx(selectClass, needsReview && 'border-amber-500 ring-2 ring-amber-500/20')}
            value={req.review_status}
            disabled={disabled}
            onChange={(e) => ws.updateRequirement(req.id, { reviewStatus: e.target.value }, req.stable_code)}
          >
            {Object.entries(STATUS_HELP).map(([value, label]) => (
              <option key={value} value={value}>
                {tr(label)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {canSuggest && !readOnly && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">
            {tr('Suggestions use only the tender, this bid and approved knowledge. Nothing is saved until you use or edit it.')}
          </p>
          <Button
            size="sm"
            variant="ghost"
            disabled={disabled || suggesting}
            loading={suggesting}
            onClick={onSuggest}
            icon={<WandSparkles className="w-3.5 h-3.5 text-brand-700" aria-hidden="true" />}
          >
            {tr('Suggest with AI')}
          </Button>
        </div>
      )}

      {sComp && (
        <div role="status" className="rounded-md border border-dashed border-brand-300 bg-brand-50/60 px-2.5 py-2 text-[13px] space-y-1.5">
          <p className="text-xs font-medium text-brand-900">
            {sComp.position
              ? tr('Suggested compliance position: {0}', tr(STATUS_HELP[sComp.position] ?? sComp.position))
              : tr('No compliance position suggested')}
          </p>
          <p dir="auto" className="text-slate-800">
            {sComp.reason}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {sComp.position && sComp.position !== req.review_status && (
              <Button
                size="sm"
                variant="secondary"
                disabled={disabled}
                onClick={() => {
                  onDismiss('compliance');
                  void ws.updateRequirement(req.id, { reviewStatus: sComp.position! }, req.stable_code);
                }}
              >
                {tr('Use this position')}
              </Button>
            )}
            <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onDismiss('compliance')}>
              {tr('Dismiss')}
            </Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <TracingField
            id={`interp-${req.id}`}
            inputRef={interpRef}
            label={tr('Interpretation')}
            placeholder={tr('What the client is asking for, in plain words')}
            value={req.interpretation ?? ''}
            readOnly={readOnly}
            onSave={(v) => ws.updateRequirement(req.id, { interpretation: v }, req.stable_code)}
          />
          {sInterp && sInterp !== (req.interpretation ?? '') && (
            <FieldSuggestion
              text={sInterp}
              generator={suggestion!.generator}
              replaces={Boolean((req.interpretation ?? '').trim())}
              busy={disabled}
              onUse={() => {
                onDismiss('interpretation');
                void ws.updateRequirement(req.id, { interpretation: sInterp }, req.stable_code);
              }}
              onEdit={() => editFirst(interpRef, sInterp, 'interpretation')}
              onDismiss={() => onDismiss('interpretation')}
            />
          )}
        </div>
        <div>
          <TracingField
            id={`evid-${req.id}`}
            inputRef={evidRef}
            label={tr('Evidence')}
            placeholder={tr('Certificate, reference project or document that proves it')}
            value={req.evidence_text ?? ''}
            readOnly={readOnly}
            onSave={(v) => ws.updateRequirement(req.id, { evidenceText: v }, req.stable_code)}
          />
          {sEvid && sEvid !== (req.evidence_text ?? '') && (
            <FieldSuggestion
              text={sEvid}
              generator={suggestion!.generator}
              replaces={Boolean((req.evidence_text ?? '').trim())}
              busy={disabled}
              onUse={() => {
                onDismiss('evidence');
                void ws.updateRequirement(req.id, { evidenceText: sEvid }, req.stable_code);
              }}
              onEdit={() => editFirst(evidRef, sEvid, 'evidence')}
              onDismiss={() => onDismiss('evidence')}
            />
          )}
          {suggestion && suggestion.evidence === '' && !(req.evidence_text ?? '').trim() && (
            <p className="mt-1.5 text-xs text-amber-800">
              {tr('Nothing in the approved knowledge library proves this yet, so no evidence was suggested.')}
            </p>
          )}
        </div>
      </div>

      <div>
        <label htmlFor={`note-${req.id}`} className="block text-xs font-medium text-slate-600 mb-1">
          {tr('Response note')}
        </label>
        <input
          id={`note-${req.id}`}
          ref={noteRef}
          key={`${req.id}:${req.response_text}`}
          type="text"
          dir="auto"
          maxLength={8000}
          defaultValue={req.response_text}
          disabled={readOnly}
          placeholder={tr('How you will respond, and the evidence that supports it')}
          aria-describedby={`note-hint-${req.id}`}
          onBlur={(e) => {
            if (e.target.value !== req.response_text) {
              void ws.updateRequirement(req.id, { responseText: e.target.value }, req.stable_code);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          className={cx(controlClass, 'h-9 text-[13px]')}
        />
        {sNote && sNote !== (req.response_text ?? '') && (
          <FieldSuggestion
            text={sNote}
            generator={suggestion!.generator}
            replaces={Boolean((req.response_text ?? '').trim())}
            busy={disabled}
            onUse={() => {
              onDismiss('responseNote');
              void ws.updateRequirement(req.id, { responseText: sNote }, req.stable_code);
            }}
            onEdit={() => editFirst(noteRef, sNote, 'responseNote')}
            onDismiss={() => onDismiss('responseNote')}
          />
        )}
        <p id={`note-hint-${req.id}`} className="mt-1 text-xs text-slate-500">
          {tr('Saved when you press Enter or leave the field.')}
        </p>
      </div>

      {suggestion && (
        <SuggestionFootnote missing={suggestion.missing} sources={suggestion.sources} />
      )}
    </li>
  );
}

const AGENT_LABEL: Record<'technical' | 'commercial' | 'compliance', string> = {
  technical: 'Technical agent',
  commercial: 'Commercial agent',
  compliance: 'Compliance agent',
};

function TracingField({
  id,
  inputRef,
  label,
  placeholder,
  value,
  readOnly,
  onSave,
}: {
  id: string;
  inputRef?: React.Ref<HTMLInputElement>;
  label: string;
  placeholder: string;
  value: string;
  readOnly: boolean;
  onSave: (value: string) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-slate-600 mb-1">
        {label}
      </label>
      <input
        id={id}
        ref={inputRef}
        key={`${id}:${value}`}
        type="text"
        dir="auto"
        maxLength={4000}
        defaultValue={value}
        disabled={readOnly}
        placeholder={placeholder}
        onBlur={(e) => {
          if (e.target.value !== value) onSave(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        className={cx(controlClass, 'h-9 text-[13px]')}
      />
    </div>
  );
}

export function RequirementsTab({ ws }: { ws: BidWorkspace }) {
  const { tr, lang } = useI18n();
  const toast = useToast();
  const reqs = useMemo(() => ws.data.requirements ?? [], [ws.data.requirements]);
  const sections = ws.data.sections ?? [];
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const readOnly = ws.session.role === 'auditor';
  const canSuggest = ws.can.draftRun && !readOnly;
  const [suggestions, setSuggestions] = useState<Record<string, RowSuggestion>>({});
  const [suggestingRow, setSuggestingRow] = useState<string | null>(null);
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);
  const stopRef = useRef(false);

  /** Asks for suggestions in small batches. Returns false when the server refused, so a run can stop. */
  async function fetchSuggestions(ids: string[], onlyEmpty: boolean): Promise<boolean> {
    const res = await fetch(`/api/bids/${ws.bidId}/requirements/suggest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requirementIds: ids, onlyEmpty, lang }),
    });
    if (!res.ok) {
      toast.error(
        res.status === 429
          ? tr('Too many suggestions in a short time. Wait a minute, then try again.')
          : tr('We couldn’t get a suggestion just now. You can still type the details yourself.')
      );
      return false;
    }
    const out = (await res.json()) as { suggestions: RowSuggestion[] };
    setSuggestions((prev) => {
      const next = { ...prev };
      for (const s of out.suggestions) next[s.requirementId] = s;
      return next;
    });
    return true;
  }

  async function suggestRow(id: string) {
    setSuggestingRow(id);
    try {
      await fetchSuggestions([id], false);
    } catch {
      toast.error(tr('We couldn’t get a suggestion just now. You can still type the details yourself.'));
    } finally {
      setSuggestingRow(null);
    }
  }

  async function suggestAll(rows: RequirementRow[]) {
    const ids = rows.filter(hasGaps).map((r) => r.id);
    if (ids.length === 0) {
      toast.success(tr('Every requirement in this list is already filled in.'));
      return;
    }
    stopRef.current = false;
    setBulk({ done: 0, total: ids.length });
    try {
      for (let i = 0; i < ids.length; i += SUGGEST_CHUNK) {
        if (stopRef.current) break;
        const ok = await fetchSuggestions(ids.slice(i, i + SUGGEST_CHUNK), true);
        if (!ok) break;
        setBulk({ done: Math.min(i + SUGGEST_CHUNK, ids.length), total: ids.length });
      }
    } catch {
      toast.error(tr('We couldn’t get a suggestion just now. You can still type the details yourself.'));
    } finally {
      setBulk(null);
    }
  }

  function dismiss(id: string, field: SuggestField | 'all') {
    setSuggestions((prev) => {
      const cur = prev[id];
      if (!cur) return prev;
      const next = { ...prev };
      if (field === 'all') delete next[id];
      else next[id] = { ...cur, [field]: null };
      return next;
    });
  }

  /** Suggested text for fields that are still empty. Compliance positions are left for row-by-row choice. */
  const usable = useMemo(() => {
    const out: Array<{ reqId: string; patch: { interpretation?: string; evidenceText?: string; responseText?: string } }> = [];
    for (const r of reqs) {
      const s = suggestions[r.id];
      if (!s) continue;
      const patch: { interpretation?: string; evidenceText?: string; responseText?: string } = {};
      if (s.interpretation?.trim() && !(r.interpretation ?? '').trim()) patch.interpretation = s.interpretation;
      if (s.evidence?.trim() && !(r.evidence_text ?? '').trim()) patch.evidenceText = s.evidence;
      if (s.responseNote?.trim() && !(r.response_text ?? '').trim()) patch.responseText = s.responseNote;
      if (Object.keys(patch).length > 0) out.push({ reqId: r.id, patch });
    }
    return out;
  }, [reqs, suggestions]);

  async function applyAllSuggested() {
    if (usable.length === 0) return;
    const applied = usable;
    await ws.updateRequirements(applied);
    setSuggestions((prev) => {
      const next = { ...prev };
      for (const a of applied) {
        const cur = next[a.reqId];
        if (!cur) continue;
        next[a.reqId] = {
          ...cur,
          interpretation: a.patch.interpretation ? null : cur.interpretation,
          evidence: a.patch.evidenceText ? null : cur.evidence,
          responseNote: a.patch.responseText ? null : cur.responseNote,
        };
      }
      return next;
    });
  }
  const { unreviewedMandatory, unmapped, stale } = ws.workflow.counts;
  const reviewed = reqs.filter((r) => r.review_status !== 'unreviewed').length;
  const pct = reqs.length > 0 ? Math.round((reviewed / reqs.length) * 100) : 0;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return reqs.filter((r) => {
      if (filter === 'review' && r.review_status !== 'unreviewed') return false;
      if (filter === 'unmapped' && !isUnmapped(r)) return false;
      if (filter === 'stale' && !Boolean(r.stale)) return false;
      if (!q) return true;
      return [r.stable_code, r.trace_code, r.clause_ref, r.text, r.category, r.citation_quote].some((v) => String(v ?? '').toLowerCase().includes(q));
    });
  }, [reqs, filter, query]);

  if (reqs.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={<ListChecks className="w-5 h-5" aria-hidden="true" />}
          title={tr('No requirements yet')}
          description={tr('Requirements are extracted when a tender document is uploaded. Each one keeps a link to the file and page it came from.')}
          action={
            <Button variant="primary" onClick={() => ws.setStep('intake')}>
              {tr('Go to intake')}
            </Button>
          }
        />
      </Card>
    );
  }

  return (
    <Card padded={false} className="overflow-hidden">
      <div className="px-4 sm:px-5 py-4 border-b border-line space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold tracking-tight text-slate-900">{tr('Requirements and responses')}</h2>
            <p className="mt-1 text-sm text-slate-600 max-w-[70ch]">
              {tr('Give every requirement a compliance position and a section that answers it. Mandatory requirements left unreviewed block final export.')}
            </p>
          </div>
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                onClick={() => ws.autoMapRequirements()}
                loading={ws.pending === 'automap'}
                disabled={ws.busy || bulk !== null}
                icon={<Wand2 className="w-4 h-4" aria-hidden="true" />}
              >
                {tr('Map to sections automatically')}
              </Button>
              {canSuggest &&
                (bulk ? (
                  <Button
                    onClick={() => {
                      stopRef.current = true;
                    }}
                    icon={<Square className="w-3.5 h-3.5" aria-hidden="true" />}
                  >
                    {tr('Stop ({0} of {1} done)', bulk.done, bulk.total)}
                  </Button>
                ) : (
                  <Button
                    onClick={() => void suggestAll(visible)}
                    disabled={ws.busy || suggestingRow !== null}
                    icon={<WandSparkles className="w-4 h-4" aria-hidden="true" />}
                    title={tr('Suggests text for the empty fields of every requirement in this list. Fields you already filled are left as they are, and nothing is saved until you use it.')}
                  >
                    {tr('Suggest for all')}
                  </Button>
                ))}
            </div>
          )}
        </div>

        {usable.length > 0 && !readOnly && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-brand-200 bg-brand-50/60 px-3 py-2.5 text-[13px] text-slate-800">
            <span>
              {tr('{0, plural, one {# requirement has} other {# requirements have}} suggested text for empty fields. Read it, then use it row by row or all at once. Compliance positions are chosen row by row.', usable.length)}
            </span>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" disabled={ws.busy} onClick={() => setSuggestions({})}>
                {tr('Dismiss all')}
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={ws.busy || bulk !== null}
                loading={ws.pending === 'req-bulk'}
                onClick={() => void applyAllSuggested()}
                icon={<CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />}
              >
                {tr('Use all suggested text ({0})', usable.length)}
              </Button>
            </div>
          </div>
        )}

        <div>
          <div className="flex items-center justify-between text-xs text-slate-600 mb-1.5 nums">
            <span>
              {reviewed} {tr('of')} {reqs.length} {tr('reviewed')}
            </span>
            <span>
              {unreviewedMandatory > 0
                ? tr('{0} mandatory still to review', unreviewedMandatory)
                : tr('All mandatory requirements reviewed')}
            </span>
          </div>
          <div
            role="progressbar"
            aria-label={tr('Requirements reviewed')}
            aria-valuemin={0}
            aria-valuemax={reqs.length}
            aria-valuenow={reviewed}
            className="h-1.5 rounded-full bg-slate-200 overflow-hidden"
          >
            <div
              className={cx('h-full rounded-full transition-[width] duration-300', pct === 100 ? 'bg-emerald-600' : 'bg-linear-to-r from-accent to-accent-2 shadow-glow')}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented<Filter>
            label={tr('Filter requirements')}
            size="sm"
            value={filter}
            onChange={setFilter}
            className="max-w-full overflow-x-auto"
            options={[
              { key: 'all', label: tr('All ({0})', reqs.length) },
              { key: 'review', label: tr('To review ({0})', reqs.length - reviewed) },
              { key: 'unmapped', label: tr('No section ({0})', unmapped) },
              { key: 'stale', label: tr('Re-check ({0})', stale) },
            ]}
          />
          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tr('Search code, text or category')}
              aria-label={tr('Search requirements')}
              className={cx(controlClass, 'h-9 ps-9')}
            />
          </div>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="p-5">
          <EmptyState
            compact
            icon={<Search className="w-5 h-5" aria-hidden="true" />}
            title={filter !== 'all' && !query ? tr('Nothing left in this list') : tr('No requirements match')}
            description={filter !== 'all' && !query ? undefined : tr('Try a different search term or clear the filter.')}
            action={
              <Button
                size="sm"
                onClick={() => {
                  setFilter('all');
                  setQuery('');
                }}
              >
                {tr('Show all requirements')}
              </Button>
            }
          />
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {visible.map((req) => (
            <RequirementItem
              key={req.id}
              ws={ws}
              req={req}
              sections={sections}
              readOnly={readOnly}
              suggestion={suggestions[req.id]}
              suggesting={suggestingRow === req.id}
              canSuggest={canSuggest && bulk === null}
              onSuggest={() => void suggestRow(req.id)}
              onDismiss={(field) => dismiss(req.id, field)}
            />
          ))}
        </ul>
      )}
    </Card>
  );
}
