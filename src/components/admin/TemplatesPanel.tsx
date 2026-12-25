'use client';

import React, { useRef, useState } from 'react';
import { FileStack, FileUp } from 'lucide-react';
import type { TemplateConfig } from '@/lib/types';
import { Badge, StatusPill } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { ConfirmDialog, Dialog } from '../ui/Dialog';
import { EmptyState } from '../ui/EmptyState';
import { SelectField, TextField } from '../ui/FormField';
import { useToast } from '../ui/Toast';
import { apiErrorText, readJson } from '../ui/cx';
import type { AnalyzedTemplateDraft, TemplateRow } from './types';
import { OFFLINE_MESSAGE } from './types';
import { useI18n } from '@/lib/i18n';

const SCOPE_LABEL: Record<string, string> = {
  technical: 'Technical',
  commercial: 'Commercial',
  both: 'Technical and commercial',
};

function parseConfig(raw: string | undefined): TemplateConfig | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    return JSON.parse(raw) as TemplateConfig;
  } catch {
    return null;
  }
}

export function TemplatesPanel({
  templates,
  onChanged,
}: {
  templates: TemplateRow[];
  onChanged: () => Promise<void>;
}) {
  const { tr } = useI18n();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<AnalyzedTemplateDraft | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [retireTarget, setRetireTarget] = useState<TemplateRow | null>(null);
  const busy = pending !== null;

  async function analyze(file: File) {
    if (!file.name.toLowerCase().endsWith('.docx')) {
      toast.error(tr('“{0}” is not a Word document. Upload a .docx file.', file.name));
      return;
    }
    setPending('analyze');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/admin/templates/analyze-docx', { method: 'POST', body: fd });
      const out = await readJson(res);
      if (!res.ok) {
        toast.error(tr('We couldn’t read “{0}”. {1}', file.name, apiErrorText(out, tr('Check that it is a valid .docx file.'))));
        return;
      }
      const scope = (out.suggestedScope as AnalyzedTemplateDraft['documentScope'] | undefined) ?? 'both';
      setNameError(null);
      setDraft({
        name: String(out.suggestedName ?? file.name.replace(/\.docx$/i, '')),
        clientSegment: 'Enterprise & Public Sector',
        industry: 'IT & Consulting',
        proposalType:
          scope === 'commercial' ? 'Commercial Proposal' : scope === 'technical' ? 'Technical Proposal' : 'Reference Derived Proposal',
        documentScope: scope,
        sourceDocxName: typeof out.sourceDocxName === 'string' ? out.sourceDocxName : file.name,
        config: out.config as TemplateConfig,
      });
      setSummary(
        `${Number(out.detectedHeadingsCount ?? 0)} sections, ${Number(out.detectedTablesCount ?? 0)} tables and ${Number(out.detectedAppendicesCount ?? 0)} appendices detected.`
      );
    } catch {
      toast.error(OFFLINE_MESSAGE);
    } finally {
      setPending(null);
    }
  }

  async function save(approve: boolean) {
    if (!draft) return;
    if (draft.name.trim().length < 3) {
      setNameError(tr('Enter a template name of at least 3 characters.'));
      return;
    }
    setPending(approve ? 'save-approve' : 'save-draft');
    try {
      const res = await fetch('/api/admin/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: draft.name,
          clientSegment: draft.clientSegment,
          industry: draft.industry,
          proposalType: draft.proposalType,
          documentScope: draft.documentScope,
          languageMode: draft.config.languageMode,
          status: approve ? 'approved' : 'draft',
          sourceDocxName: draft.sourceDocxName,
          layoutConfig: draft.config,
        }),
      });
      if (!res.ok) {
        toast.error(apiErrorText(await readJson(res), tr('We couldn’t save the template.')));
        return;
      }
      toast.success(
        approve
          ? tr('Template “{0}” saved and approved. It can now be chosen on bids.', draft.name)
          : tr('Template “{0}” saved as a draft.', draft.name)
      );
      setDraft(null);
      await onChanged();
    } catch {
      toast.error(OFFLINE_MESSAGE);
    } finally {
      setPending(null);
    }
  }

  async function setStatus(template: TemplateRow, status: 'approved' | 'retired') {
    setPending(`status-${template.id}`);
    try {
      const res = await fetch('/api/admin/templates', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: template.id, status }),
      });
      if (!res.ok) {
        toast.error(apiErrorText(await readJson(res), tr('We couldn’t update “{0}”.', template.name)));
        return;
      }
      toast.success(
        status === 'approved'
          ? tr('Template “{0}” approved.', template.name)
          : tr('Template “{0}” retired. Bids that already use it are unchanged.', template.name)
      );
      await onChanged();
    } catch {
      toast.error(OFFLINE_MESSAGE);
    } finally {
      setPending(null);
      setRetireTarget(null);
    }
  }

  return (
    <Card className="space-y-5">
      <CardHeader
        icon={<FileStack className="w-4 h-4" aria-hidden="true" />}
        title={tr('Proposal templates')}
        description={tr('A template sets the section structure, numbering, page size and text direction of a proposal. Upload one of your own approved proposals to derive a template from it.')}
        actions={
          <>
            <input
              ref={fileRef}
              type="file"
              accept=".docx"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void analyze(f);
                e.target.value = '';
              }}
            />
            <Button
              variant="primary"
              size="sm"
              loading={pending === 'analyze'}
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              icon={<FileUp className="w-4 h-4" aria-hidden="true" />}
            >
              {tr('Create from a DOCX')}
            </Button>
          </>
        }
      />

      {templates.length === 0 ? (
        <EmptyState
          compact
          icon={<FileStack className="w-5 h-5" aria-hidden="true" />}
          title={tr('No templates')}
          description={tr('Upload a reference proposal in DOCX format to create the first template.')}
        />
      ) : (
        <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {templates.map((t) => {
            const cfg = parseConfig(t.layout_config_json);
            return (
              <li key={t.id} className="flex flex-col rounded-lg border border-line p-4">
                <div className="flex items-start justify-between gap-2">
                  <p dir="auto" className="text-sm font-semibold text-slate-900">
                    {t.name}
                  </p>
                  <StatusPill status={t.status} className="shrink-0" />
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Badge tone="brand">{tr(SCOPE_LABEL[t.document_scope ?? 'both'] ?? 'Both')}</Badge>
                  <Badge>{t.language_mode === 'bilingual' ? tr('Bilingual') : t.language_mode.toUpperCase()}</Badge>
                  {Boolean(t.is_default) && <Badge>{tr('Default')}</Badge>}
                </div>
                <p dir="auto" className="mt-2 text-[13px] text-slate-600">
                  {t.industry} · {t.client_segment}
                </p>
                {cfg && (
                  <p className="mt-1 text-xs text-slate-500 nums">
                    {cfg.pageSize} · {cfg.sections?.length ?? 0} {tr('sections · version')} {t.version_number ?? 1}
                  </p>
                )}
                <div className="mt-auto pt-4 flex gap-2">
                  {t.status !== 'approved' && t.status !== 'retired' && (
                    <Button
                      size="sm"
                      variant="success"
                      disabled={busy}
                      loading={pending === `status-${t.id}`}
                      onClick={() => setStatus(t, 'approved')}
                    >
                      {tr('Approve')}
                    </Button>
                  )}
                  {t.status !== 'retired' && (
                    <Button size="sm" disabled={busy} onClick={() => setRetireTarget(t)}>
                      {tr('Retire')}
                    </Button>
                  )}
                  {t.status === 'retired' && (
                    <Button size="sm" disabled={busy} loading={pending === `status-${t.id}`} onClick={() => setStatus(t, 'approved')}>
                      {tr('Restore')}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={retireTarget !== null}
        title={tr('Retire this template?')}
        confirmLabel={tr('Retire template')}
        tone="danger"
        busy={busy}
        onCancel={() => setRetireTarget(null)}
        onConfirm={() => retireTarget && setStatus(retireTarget, 'retired')}
      >
        <p>
          <strong dir="auto">{retireTarget?.name}</strong> {tr('will no longer be offered when creating or setting up a bid. Bids that already use it keep their structure.')}
        </p>
      </ConfirmDialog>

      <Dialog
        open={draft !== null}
        onClose={() => !busy && setDraft(null)}
        title={tr('Review the detected template')}
        description={draft ? tr('From {0}. {1}', draft.sourceDocxName ?? 'the uploaded file', summary ?? '') : undefined}
        size="lg"
        footer={
          <>
            <Button onClick={() => setDraft(null)} disabled={busy}>
              {tr('Cancel')}
            </Button>
            <Button onClick={() => save(false)} loading={pending === 'save-draft'} disabled={busy}>
              {tr('Save as draft')}
            </Button>
            <Button variant="primary" onClick={() => save(true)} loading={pending === 'save-approve'} disabled={busy}>
              {tr('Save and approve')}
            </Button>
          </>
        }
      >
        {draft && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-5">
              <TextField
                wrapperClassName="sm:col-span-2"
                label={tr('Template name')}
                required
                dir="auto"
                value={draft.name}
                error={nameError}
                onChange={(e) => {
                  setDraft({ ...draft, name: e.target.value });
                  if (nameError) setNameError(null);
                }}
              />
              <SelectField
                label={tr('Used for')}
                value={draft.documentScope}
                onChange={(e) =>
                  setDraft({ ...draft, documentScope: e.target.value as AnalyzedTemplateDraft['documentScope'] })
                }
              >
                <option value="technical">{tr('Technical proposal')}</option>
                <option value="commercial">{tr('Commercial proposal')}</option>
                <option value="both">{tr('Technical and commercial')}</option>
              </SelectField>
              <SelectField
                label={tr('Date format')}
                value={draft.config.dateFormat}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    config: { ...draft.config, dateFormat: e.target.value as TemplateConfig['dateFormat'] },
                  })
                }
              >
                <option value="DD MMM YYYY">{tr('30 Dec 2026')}</option>
                <option value="DD/MM/YYYY">30/12/2026</option>
                <option value="YYYY-MM-DD">2026-12-30</option>
              </SelectField>
              <TextField
                label={tr('Industry')}
                dir="auto"
                value={draft.industry}
                onChange={(e) => setDraft({ ...draft, industry: e.target.value })}
              />
              <TextField
                label={tr('Client segment')}
                dir="auto"
                value={draft.clientSegment}
                onChange={(e) => setDraft({ ...draft, clientSegment: e.target.value })}
              />
            </div>

            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg bg-slate-50 border border-line p-3 text-xs">
              <div>
                <dt className="text-slate-500">{tr('Page')}</dt>
                <dd className="font-medium text-slate-800">{draft.config.pageSize}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{tr('Top margin')}</dt>
                <dd className="font-medium text-slate-800 nums">{draft.config.marginsMm.top} {tr('mm')}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{tr('Font')}</dt>
                <dd className="font-medium text-slate-800">{draft.config.fontFamily}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{tr('Language')}</dt>
                <dd className="font-medium text-slate-800">{draft.config.languageMode}</dd>
              </div>
            </dl>

            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {tr('Detected sections')} <span className="font-normal text-slate-500 nums">({draft.config.sections.length})</span>
              </h3>
              {draft.config.sections.length === 0 ? (
                <p className="mt-2 text-[13px] text-amber-800">
                  {tr('No headings were detected. Check that the document uses Word heading styles.')}
                </p>
              ) : (
                <ol className="mt-2 divide-y divide-line rounded-lg border border-line max-h-64 overflow-y-auto">
                  {draft.config.sections.map((s) => (
                    <li key={s.key} className="flex items-center justify-between gap-3 px-3 py-2 text-[13px]">
                      <span dir="auto" className="text-slate-800">
                        {s.numberPrefix ? <span className="nums text-slate-500">{s.numberPrefix} </span> : null}
                        {s.title}
                      </span>
                      {s.rtlDirection === 'rtl' && <Badge>{tr('Right-to-left')}</Badge>}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        )}
      </Dialog>
    </Card>
  );
}
