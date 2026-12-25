'use client';

import React, { useMemo, useState } from 'react';
import { ListChecks, Quote, Search, Wand2 } from 'lucide-react';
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

function RequirementItem({
  ws,
  req,
  sections,
  readOnly,
}: {
  ws: BidWorkspace;
  req: RequirementRow;
  sections: SectionRow[];
  readOnly: boolean;
}) {
  const { tr } = useI18n();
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
        {req.text}
      </p>

      <figure className="flex gap-2.5 rounded-lg bg-slate-50 border border-line px-3 py-2.5 max-w-[85ch]">
        <Quote className="w-4 h-4 mt-0.5 shrink-0 text-slate-400 rtl:-scale-x-100" aria-hidden="true" />
        <div className="min-w-0">
          <blockquote dir="auto" className="text-[13px] text-slate-700 leading-relaxed break-words">
            {req.citation_quote}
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

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TracingField
          id={`interp-${req.id}`}
          label={tr('Interpretation')}
          placeholder={tr('What the client is asking for, in plain words')}
          value={req.interpretation ?? ''}
          readOnly={readOnly}
          onSave={(v) => ws.updateRequirement(req.id, { interpretation: v }, req.stable_code)}
        />
        <TracingField
          id={`evid-${req.id}`}
          label={tr('Evidence')}
          placeholder={tr('Certificate, reference project or document that proves it')}
          value={req.evidence_text ?? ''}
          readOnly={readOnly}
          onSave={(v) => ws.updateRequirement(req.id, { evidenceText: v }, req.stable_code)}
        />
      </div>

      <div>
        <label htmlFor={`note-${req.id}`} className="block text-xs font-medium text-slate-600 mb-1">
          {tr('Response note')}
        </label>
        <input
          id={`note-${req.id}`}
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
        <p id={`note-hint-${req.id}`} className="mt-1 text-xs text-slate-500">
          {tr('Saved when you press Enter or leave the field.')}
        </p>
      </div>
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
  label,
  placeholder,
  value,
  readOnly,
  onSave,
}: {
  id: string;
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
  const { tr } = useI18n();
  const reqs = useMemo(() => ws.data.requirements ?? [], [ws.data.requirements]);
  const sections = ws.data.sections ?? [];
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const readOnly = ws.session.role === 'auditor';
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
            <Button
              onClick={() => ws.autoMapRequirements()}
              loading={ws.pending === 'automap'}
              disabled={ws.busy}
              icon={<Wand2 className="w-4 h-4" aria-hidden="true" />}
            >
              {tr('Map to sections automatically')}
            </Button>
          )}
        </div>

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
            <RequirementItem key={req.id} ws={ws} req={req} sections={sections} readOnly={readOnly} />
          ))}
        </ul>
      )}
    </Card>
  );
}
