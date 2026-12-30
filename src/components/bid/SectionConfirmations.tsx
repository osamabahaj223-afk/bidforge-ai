'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Save, TriangleAlert, WandSparkles } from 'lucide-react';
import {
  CONFIRMATION_DETAILS_MAX,
  needsAnswer,
  resolveConfirmationInContent,
  resolveConfirmationsWithDetails,
  statementKey,
  type PendingConfirmation,
} from '@/lib/confirmations';
import { useI18n } from '@/lib/i18n';
import { countPlaceholders } from '@/lib/draft-placeholders';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { controlClass } from '../ui/FormField';
import { useToast } from '../ui/Toast';
import { apiErrorText, cx, readJson } from '../ui/cx';
import type { BidWorkspace } from './useBidWorkspace';

/** The statement as a person reads it: a table row as its cells, without source tokens. */
function readableStatement(statement: string): string {
  const noSources = statement.replace(/\s*\[Source:[^\]]*\]/gi, '');
  if (!noSources.trim().startsWith('|')) return noSources.trim();
  return noSources
    .split('|')
    .map((c) => c.trim())
    .filter(Boolean)
    .join(' · ');
}

interface Suggestion {
  suggestion: string;
  missing: string[];
  sources: Array<{ kind: string; label: string }>;
  generator: 'model' | 'rules';
  /** A draft with [ADD: …] placeholders: nothing the bid holds backs the statement yet. */
  draft?: boolean;
  /** Why no AI model was used, and what to do about it. */
  aiNote?: string;
}

interface SavedRow {
  id: string;
  statement_key: string;
  details: string;
  status: 'provided' | 'confirmed';
  updated_at: string;
}

/**
 * The statements of one section that still need a person: each gets a details box. What is typed is saved
 * per statement (so it survives a redraft and goes to the AI as the bid team's facts) and, on Confirm, is
 * written into the section text with a citation to the saved details.
 */
export function SectionConfirmations({
  ws,
  sectionId,
  items,
  onJump,
}: {
  ws: BidWorkspace;
  sectionId: string;
  items: PendingConfirmation[];
  onJump: (lineIndex: number) => void;
}) {
  const { tr } = useI18n();
  const toast = useToast();
  const [saved, setSaved] = useState<Record<string, SavedRow>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [working, setWorking] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Record<string, Suggestion>>({});

  const keyed = useMemo(() => items.map((item) => ({ item, key: statementKey(item.statement) })), [items]);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/bids/${ws.bidId}/sections/${sectionId}/confirmations`);
      if (!res.ok) return;
      const out = (await res.json()) as { details?: SavedRow[] };
      const map: Record<string, SavedRow> = {};
      for (const row of out.details ?? []) map[row.statement_key] = row;
      setSaved(map);
      setDrafts((prev) => {
        const next = { ...prev };
        for (const row of out.details ?? []) if (next[row.statement_key] === undefined) next[row.statement_key] = row.details ?? '';
        return next;
      });
    } catch {
      // The boxes still work without the saved details; they just start empty.
    }
  }, [ws.bidId, sectionId]);

  useEffect(() => {
    setSaved({});
    setDrafts({});
    setSuggestions({});
    void load();
  }, [load]);

  async function store(entries: Array<{ statement: string; details: string; confirm: boolean }>): Promise<SavedRow[] | null> {
    const res = await fetch(`/api/bids/${ws.bidId}/sections/${sectionId}/confirmations`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: entries }),
    });
    if (!res.ok) {
      const err = await readJson(res);
      toast.error(res.status === 422 ? tr(apiErrorText(err, 'Replace each [ADD: …] placeholder with the real detail before you confirm.')) : tr('We couldn’t save the details. Your text is still in the box.'));
      return null;
    }
    const out = (await res.json()) as { details: SavedRow[] };
    setSaved((prev) => {
      const next = { ...prev };
      for (const row of out.details) next[row.statement_key] = row;
      return next;
    });
    return out.details;
  }

  async function saveOnly(item: PendingConfirmation, key: string) {
    const details = (drafts[key] ?? '').trim();
    if (!details) return;
    setWorking(`save:${key}`);
    try {
      const rows = await store([{ statement: item.statement, details, confirm: false }]);
      if (rows) toast.success(tr('Details saved. They are used when this section is drafted again.'));
    } finally {
      setWorking(null);
    }
  }

  /** Asks for one statement's suggestion and puts it in the box, unsaved. Returns false when refused. */
  async function fetchSuggestion(item: PendingConfirmation, key: string): Promise<boolean> {
    const res = await fetch(`/api/bids/${ws.bidId}/sections/${sectionId}/confirmations/suggest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ statement: item.statement }),
    });
    if (!res.ok) {
      toast.error(
        res.status === 429
          ? tr('Too many suggestions in a short time. Wait a minute, then try again.')
          : tr('We couldn’t get a suggestion just now. You can still type the details yourself.')
      );
      return false;
    }
    const out = (await res.json()) as Suggestion;
    setSuggestions((prev) => ({ ...prev, [key]: out }));
    if (out.suggestion.trim()) {
      // The suggestion never replaces what a person typed: it goes after it, for them to edit.
      setDrafts((prev) => {
        const current = (prev[key] ?? '').trim();
        return { ...prev, [key]: current ? `${current}\n\n${out.suggestion}` : out.suggestion };
      });
    }
    return true;
  }

  async function suggest(item: PendingConfirmation, key: string) {
    setWorking(`suggest:${key}`);
    try {
      await fetchSuggestion(item, key);
    } catch {
      toast.error(tr('We couldn’t get a suggestion just now. You can still type the details yourself.'));
    } finally {
      setWorking(null);
    }
  }

  const emptyBoxes = keyed.filter(({ key }) => !(drafts[key] ?? '').trim());

  /** "Suggest for all": only the boxes that are still empty, one statement at a time. Nothing is saved. */
  async function suggestAllEmpty() {
    if (emptyBoxes.length === 0) return;
    const todo = emptyBoxes;
    setWorking('suggest-all');
    try {
      for (const { item, key } of todo) {
        const ok = await fetchSuggestion(item, key);
        if (!ok) break;
      }
    } catch {
      toast.error(tr('We couldn’t get a suggestion just now. You can still type the details yourself.'));
    } finally {
      setWorking(null);
    }
  }

  async function confirmOne(item: PendingConfirmation, key: string) {
    const details = (drafts[key] ?? '').trim();
    if (!details && needsAnswer(item.rawLine)) {
      toast.error(tr('This field is still blank. Type the answer first, then confirm it.'));
      return;
    }
    if (countPlaceholders(details) > 0) {
      toast.error(tr('Replace each [ADD: …] placeholder with the real detail before you confirm.'));
      return;
    }
    setWorking(`confirm:${key}`);
    try {
      const rows = await store([{ statement: item.statement, details, confirm: true }]);
      if (!rows) return;
      const row = rows[0];
      const updated = details
        ? resolveConfirmationInContent(ws.sectionText, item.lineIndex, details, row?.id)
        : resolveConfirmationInContent(ws.sectionText, item.lineIndex);
      if (updated === ws.sectionText) return;
      ws.setSectionText(updated);
      await ws.saveSection(undefined, updated);
    } finally {
      setWorking(null);
    }
  }

  // A box that still holds a draft placeholder cannot be confirmed; it stays open until a person fills it in.
  const withDetails = keyed.filter(({ key }) => (drafts[key] ?? '').trim().length > 0 && countPlaceholders(drafts[key]) === 0);

  async function confirmAllWithDetails() {
    if (withDetails.length === 0) return;
    setWorking('confirm-all');
    try {
      const rows = await store(
        withDetails.map(({ item, key }) => ({ statement: item.statement, details: (drafts[key] ?? '').trim(), confirm: true }))
      );
      if (!rows) return;
      const idByKey = new Map(rows.map((r) => [r.statement_key, r.id]));
      const byLine = new Map(
        withDetails.map(({ item, key }) => [item.lineIndex, { details: (drafts[key] ?? '').trim(), detailId: idByKey.get(key) }])
      );
      const result = resolveConfirmationsWithDetails(ws.sectionText, byLine);
      if (result.content !== ws.sectionText) {
        ws.setSectionText(result.content);
        await ws.saveSection(undefined, result.content);
      }
      const open = items.length - result.confirmed;
      if (open > 0) {
        toast.error(
          tr('{0, plural, one {# statement has} other {# statements have}} no details yet and stay open. Add details, or confirm each one yourself.', open)
        );
      }
    } finally {
      setWorking(null);
    }
  }

  const busy = ws.busy || working !== null;

  return (
    <section
      aria-labelledby="section-confirmations-heading"
      className="rounded-lg border border-amber-300 bg-amber-50 p-3.5 sm:p-4 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1 min-w-0">
          <h3 id="section-confirmations-heading" className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <TriangleAlert className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
            {tr('{0, plural, one {# statement needs} other {# statements need}} confirmation in this section', items.length)}
          </h3>
          <p className="text-xs text-slate-700">
            {tr('Type the facts, names, figures or document reference that make each statement true. Details go into the section text, and the AI uses them when it drafts this section again.')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
        {items.length > 1 && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy || emptyBoxes.length === 0}
            loading={working === 'suggest-all'}
            onClick={() => void suggestAllEmpty()}
            icon={<WandSparkles className="w-3.5 h-3.5 text-brand-700" aria-hidden="true" />}
            title={tr('Suggests details for every empty box in this section. Boxes you already filled are left as they are, and nothing is saved until you save or confirm.')}
          >
            {tr('Suggest for all empty boxes ({0})', emptyBoxes.length)}
          </Button>
        )}
        {items.length > 1 && (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy || withDetails.length === 0}
            loading={working === 'confirm-all'}
            onClick={() => void confirmAllWithDetails()}
            icon={<CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
            title={tr('Confirms only the statements that have details. Statements with an empty box stay open.')}
          >
            {tr('Confirm all with details ({0})', withDetails.length)}
          </Button>
        )}
        </div>
      </div>

      <ol className="space-y-3">
        {keyed.map(({ item, key }) => {
          const fieldId = `conf-details-${item.id}`;
          const helpId = `${fieldId}-help`;
          const value = drafts[key] ?? '';
          const savedRow = saved[key];
          const dirty = value.trim() !== (savedRow?.details ?? '').trim();
          const blank = needsAnswer(item.rawLine);
          return (
            <li key={item.id} className="rounded-md border border-line-strong bg-surface p-3 space-y-2.5 shadow-card">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="warning">
                  {item.kind === 'required_evidence' ? tr('Required Evidence') : tr('Needs Confirmation')} · {tr('Line {0}', item.lineIndex + 1)}
                </Badge>
                {savedRow && !dirty && savedRow.details && <Badge tone="success">{tr('Details saved')}</Badge>}
                {suggestions[key]?.suggestion.trim() && dirty && <Badge tone="brand">{tr('Suggested, not saved')}</Badge>}
                {countPlaceholders(value) > 0 && (
                  <Badge tone="warning">{tr('{0, plural, one {# placeholder} other {# placeholders}} to fill in', countPlaceholders(value))}</Badge>
                )}
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => onJump(item.lineIndex)} className="ms-auto">
                  {tr('Jump to line')}
                </Button>
              </div>
              <p dir="auto" className="text-sm text-slate-900 break-words leading-relaxed">
                {readableStatement(item.statement)}
              </p>
              <div className="space-y-1">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <label htmlFor={fieldId} className="block text-xs font-semibold text-slate-800">
                    {blank ? tr('Answer for this field (required)') : tr('Details for this statement')}
                  </label>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    loading={working === `suggest:${key}`}
                    onClick={() => void suggest(item, key)}
                    icon={<WandSparkles className="w-3.5 h-3.5 text-brand-700" aria-hidden="true" />}
                    title={tr('Writes a draft from the tender, its requirements and approved knowledge only. Check and edit it before you confirm.')}
                  >
                    {tr('Suggest with AI')}
                  </Button>
                </div>
                <textarea
                  id={fieldId}
                  dir="auto"
                  rows={3}
                  maxLength={CONFIRMATION_DETAILS_MAX}
                  aria-describedby={helpId}
                  className={cx(controlClass, 'py-2 min-h-[5.5rem] leading-relaxed resize-y')}
                  placeholder={tr('For example: names, numbers, dates, or the document and page that prove it.')}
                  value={value}
                  onChange={(e) => setDrafts((prev) => ({ ...prev, [key]: e.target.value }))}
                />
                {suggestions[key] && (
                  <div role="status" className="rounded-md border border-line bg-slate-50 px-2.5 py-2 text-xs text-slate-700 space-y-1">
                    <p>
                      {suggestions[key]!.draft
                        ? suggestions[key]!.generator === 'model'
                          ? tr('AI draft added to the box. Nothing in the tender or approved knowledge backs this statement yet, so replace each [ADD: …] placeholder with the real detail and check every word before you confirm.')
                          : tr('Draft added to the box from the section template. Nothing in the tender or approved knowledge backs this statement yet, so replace each [ADD: …] placeholder with the real detail before you confirm.')
                        : suggestions[key]!.suggestion.trim()
                          ? suggestions[key]!.generator === 'model'
                            ? tr('AI suggestion added to the box. Check every word and edit it before you confirm.')
                            : tr('Suggestion added from the tender and approved knowledge (no AI model is connected). Check and edit it before you confirm.')
                          : tr('Nothing in the tender or approved knowledge supports this statement yet, so nothing was written.')}
                    </p>
                    {suggestions[key]!.aiNote && (
                      <p className="text-amber-800">{tr(suggestions[key]!.aiNote!)}</p>
                    )}
                    {suggestions[key]!.sources.length > 0 && (
                      <p dir="auto">
                        {tr('Sources: {0}', suggestions[key]!.sources.map((x) => x.label).join(' · '))}
                      </p>
                    )}
                    {suggestions[key]!.missing.length > 0 && (
                      <div>
                        <p className="font-semibold text-slate-800">{tr('Still needed from you')}</p>
                        <ul className="list-disc ps-4">
                          {suggestions[key]!.missing.map((m) => (
                            <li key={m} dir="auto">
                              {m}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
                <p id={helpId} className="flex flex-wrap justify-between gap-2 text-xs text-slate-600">
                  <span>
                    {blank
                      ? tr('This line is a blank to fill in, so it needs an answer before you confirm it.')
                      : tr('Leave it empty and press Confirm only if a person checked the statement as written.')}
                  </span>
                  <span aria-hidden="true">
                    {value.length}/{CONFIRMATION_DETAILS_MAX}
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy || !value.trim() || !dirty}
                  loading={working === `save:${key}`}
                  onClick={() => void saveOnly(item, key)}
                  icon={<Save className="w-3.5 h-3.5" aria-hidden="true" />}
                >
                  {tr('Save details')}
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={busy || (blank && !value.trim())}
                  loading={working === `confirm:${key}`}
                  onClick={() => void confirmOne(item, key)}
                  icon={<CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                >
                  {value.trim() ? tr('Confirm with these details') : tr('Confirm')}
                </Button>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
