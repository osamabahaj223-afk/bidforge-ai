'use client';

import React, { useMemo, useState } from 'react';
import { Archive, BookOpenCheck, CheckCircle2, Clock, Plus, Search, TriangleAlert } from 'lucide-react';
import type { SessionContext } from '@/lib/types';
import { Alert } from './ui/Alert';
import { Badge, StatusPill } from './ui/Badge';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { ConfirmDialog, Dialog } from './ui/Dialog';
import { EmptyState } from './ui/EmptyState';
import { TextAreaField, TextField } from './ui/FormField';
import { Segmented } from './ui/Tabs';
import { useToast } from './ui/Toast';
import { apiErrorText, formatDate, readJson } from './ui/cx';
import { useI18n } from '@/lib/i18n';

interface KnowledgeAssetRow {
  id: string;
  title: string;
  category: string;
  tags_json: string;
  lifecycle_status: string;
  confidentiality: string;
  expiry_date: string | null;
  conflict_group: string | null;
  version_number: number;
  content: string;
  source_provenance: string;
}

type Filter = 'all' | 'approved' | 'pending' | 'retired';

function parseTags(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function defaultExpiry(): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

function AssetCard({
  asset,
  canApprove,
  canRetire,
  busy,
  onApprove,
  onRetire,
}: {
  asset: KnowledgeAssetRow;
  canApprove: boolean;
  canRetire: boolean;
  busy: boolean;
  onApprove: () => void;
  onRetire: () => void;
}) {
  const { tr, lang } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const isExpired = Boolean(asset.expiry_date && asset.expiry_date < today);
  const tags = parseTags(asset.tags_json);
  const long = asset.content.length > 320;
  const usable = asset.lifecycle_status === 'approved' && !isExpired;

  return (
    <Card as="article" className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 dir="auto" className="text-base font-semibold tracking-tight text-slate-900">
            {asset.title}
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <StatusPill status={asset.lifecycle_status} />
            {isExpired && (
              <Badge tone="danger">
                <TriangleAlert className="w-3 h-3" aria-hidden="true" />
                {tr('Expired')} {formatDate(asset.expiry_date, lang)}
              </Badge>
            )}
            <Badge>{asset.category}</Badge>
            <span className="text-xs text-slate-500 nums">{tr('Version')} {asset.version_number}</span>
          </div>
        </div>
        {(canApprove || canRetire) && (
          <div className="flex items-center gap-2">
            {asset.lifecycle_status !== 'approved' && asset.lifecycle_status !== 'retired' && canApprove && (
              <Button
                size="sm"
                variant="success"
                disabled={busy}
                onClick={onApprove}
                icon={<CheckCircle2 className="w-4 h-4" aria-hidden="true" />}
              >
                {tr('Approve')}
              </Button>
            )}
            {asset.lifecycle_status !== 'retired' && canRetire && (
              <Button
                size="sm"
                disabled={busy}
                onClick={onRetire}
                icon={<Archive className="w-4 h-4" aria-hidden="true" />}
              >
                {tr('Retire')}
              </Button>
            )}
          </div>
        )}
      </div>

      <p
        dir="auto"
        className={`text-sm text-slate-700 leading-relaxed whitespace-pre-line max-w-[80ch] ${!expanded && long ? 'line-clamp-3' : ''}`}
      >
        {asset.content}
      </p>
      {long && (
        <Button variant="link" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>
          {expanded ? tr('Show less') : tr('Show full text')}
        </Button>
      )}

      {tags.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={tr('Tags')}>
          {tags.map((t) => (
            <li key={t} className="rounded-md bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">
              {t}
            </li>
          ))}
        </ul>
      )}

      <dl className="flex flex-wrap gap-x-6 gap-y-1 pt-3 border-t border-line text-xs text-slate-500">
        <div className="flex gap-1.5">
          <dt>{tr('Source')}</dt>
          <dd dir="auto" className="font-medium text-slate-700">
            {asset.source_provenance}
          </dd>
        </div>
        {asset.expiry_date && !isExpired && (
          <div className="flex gap-1.5">
            <dt>{tr('Valid until')}</dt>
            <dd className="font-medium text-slate-700 nums">{formatDate(asset.expiry_date, lang)}</dd>
          </div>
        )}
        {asset.conflict_group && (
          <div className="flex gap-1.5">
            <dt>{tr('Conflict group')}</dt>
            <dd className="font-medium text-slate-700">{asset.conflict_group}</dd>
          </div>
        )}
        <div className="flex gap-1.5">
          <dt>{tr('Reference')}</dt>
          <dd className="font-mono text-slate-600">{asset.id}</dd>
        </div>
        <div className="flex gap-1.5 ms-auto">
          <dt className="sr-only">{tr('Drafting use')}</dt>
          <dd className={usable ? 'text-emerald-700 font-medium' : 'text-slate-500'}>
            {usable ? tr('Available to drafting') : tr('Not used in drafting')}
          </dd>
        </div>
      </dl>
    </Card>
  );
}

export function KnowledgeClient({
  session,
  initialAssets,
}: {
  session: SessionContext;
  initialAssets: KnowledgeAssetRow[];
}) {
  const { tr } = useI18n();
  const toast = useToast();
  const [assets, setAssets] = useState<KnowledgeAssetRow[]>(initialAssets);
  const [showNew, setShowNew] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [content, setContent] = useState('');
  const [sourceProvenance, setSourceProvenance] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [retireTarget, setRetireTarget] = useState<KnowledgeAssetRow | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const canApprove =
    session.role === 'admin' || session.role === 'technical_reviewer' || session.role === 'executive_approver';
  const canWrite = session.role === 'admin' || session.role === 'bid_owner' || session.role === 'contributor';
  const canRetire = canWrite || canApprove;

  const counts = useMemo(
    () => ({
      approved: assets.filter((a) => a.lifecycle_status === 'approved').length,
      pending: assets.filter((a) => a.lifecycle_status === 'draft' || a.lifecycle_status === 'review').length,
      retired: assets.filter((a) => a.lifecycle_status === 'retired').length,
    }),
    [assets]
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return assets.filter((a) => {
      if (filter === 'approved' && a.lifecycle_status !== 'approved') return false;
      if (filter === 'pending' && a.lifecycle_status !== 'draft' && a.lifecycle_status !== 'review') return false;
      if (filter === 'retired' && a.lifecycle_status !== 'retired') return false;
      if (!q) return true;
      return [a.title, a.category, a.content, a.source_provenance, a.tags_json].some((v) =>
        String(v ?? '').toLowerCase().includes(q)
      );
    });
  }, [assets, query, filter]);

  async function refresh() {
    try {
      const res = await fetch('/api/knowledge');
      if (!res.ok) {
        toast.error(tr('The change was saved, but the list could not be refreshed. Reload the page.'));
        return;
      }
      const d = await readJson(res);
      setAssets((d.assets as KnowledgeAssetRow[] | undefined) ?? []);
    } catch {
      toast.error(tr('The change was saved, but the list could not be refreshed. Reload the page.'));
    }
  }

  function openNew() {
    setFormError(null);
    setFieldErrors({});
    if (!expiryDate) setExpiryDate(defaultExpiry());
    setShowNew(true);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const errs: Record<string, string> = {};
    if (title.trim().length < 3) errs.title = 'Enter a title of at least 3 characters.';
    if (category.trim().length < 2) errs.category = 'Enter a category, like Architecture or Delivery.';
    if (sourceProvenance.trim().length < 3) errs.source = 'Say where this evidence comes from, so reviewers can check it.';
    if (content.trim().length < 10) errs.content = 'Enter the evidence text (at least 10 characters).';
    const tags = tagsText.split(',').map((t) => t.trim()).filter(Boolean);
    if (tags.length > 20) errs.tags = 'Use 20 tags or fewer.';
    else if (tags.some((t) => t.length > 40)) errs.tags = 'Keep each tag under 40 characters.';
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSaving(true);
    try {
      const res = await fetch('/api/knowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          category,
          tags,
          content,
          sourceProvenance,
          expiryDate: expiryDate || null,
        }),
      });
      if (!res.ok) {
        setFormError(apiErrorText(await readJson(res), tr('We couldn’t save the asset. Check the details and try again.')));
        return;
      }
      setTitle('');
      setCategory('');
      setTagsText('');
      setContent('');
      setSourceProvenance('');
      setShowNew(false);
      toast.success(tr('Asset saved as a draft. A reviewer must approve it before drafting can use it.'));
      await refresh();
    } catch {
      setFormError(tr('We couldn’t reach the server. Check your connection and try again.'));
    } finally {
      setSaving(false);
    }
  }

  async function transitionStatus(asset: KnowledgeAssetRow, lifecycleStatus: 'approved' | 'retired') {
    setBusyId(asset.id);
    try {
      const res = await fetch(`/api/knowledge/${asset.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lifecycleStatus }),
      });
      if (!res.ok) {
        toast.error(apiErrorText(await readJson(res), tr('We couldn’t update “{0}”.', asset.title)));
        return;
      }
      toast.success(
        lifecycleStatus === 'approved'
          ? tr('“{0}” is approved and available to drafting.', asset.title)
          : tr('“{0}” is retired and no longer used in drafting.', asset.title)
      );
      await refresh();
    } catch {
      toast.error(tr('We couldn’t reach the server. Check your connection and try again.'));
    } finally {
      setBusyId(null);
      setRetireTarget(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="eyebrow">{tr('Library')}</p>
          <h1 className="mt-1.5 text-3xl font-semibold tracking-tight text-sheen">{tr('Knowledge library')}</h1>
          <p className="mt-1 text-sm text-slate-600 max-w-[70ch]">
            {tr('Reusable evidence for proposals: capabilities, delivery methods, past work, standard answers. Drafting only uses assets that are approved and not expired.')}
          </p>
        </div>
        {canWrite && (
          <Button variant="primary" onClick={openNew} icon={<Plus className="w-4 h-4" aria-hidden="true" />}>
            {tr('Add evidence')}
          </Button>
        )}
      </div>

      {counts.pending > 0 && canApprove && (
        <Alert
          tone="warning"
          title={tr('{0, plural, one {# asset is} other {# assets are}} waiting for approval', counts.pending)}
          action={
            <Button size="sm" onClick={() => setFilter('pending')}>
              {tr('Review')}
            </Button>
          }
        >
          {tr('Drafting cannot cite them until a reviewer approves them.')}
        </Alert>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented<Filter>
          label={tr('Filter assets by status')}
          size="sm"
          value={filter}
          onChange={setFilter}
          options={[
            { key: 'all', label: tr('All ({0})', assets.length) },
            { key: 'approved', label: tr('Approved ({0})', counts.approved) },
            { key: 'pending', label: tr('Awaiting approval ({0})', counts.pending) },
            { key: 'retired', label: tr('Retired ({0})', counts.retired) },
          ]}
          className="max-w-full overflow-x-auto"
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
            placeholder={tr('Search title, text, tag or source')}
            aria-label={tr('Search knowledge assets')}
            className="block w-full h-9 rounded-control border border-line-strong bg-surface ps-9 pe-3 text-sm placeholder:text-slate-400 hover:border-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/25"
          />
        </div>
      </div>

      {assets.length === 0 ? (
        <EmptyState
          icon={<BookOpenCheck className="w-5 h-5" aria-hidden="true" />}
          title={tr('The library is empty')}
          description={
            canWrite
              ? tr('Add the evidence your proposals rely on. Once a reviewer approves an asset, drafts can cite it with a traceable reference.')
              : tr('Assets appear here once a bid owner or contributor adds them.')
          }
          action={
            canWrite ? (
              <Button variant="primary" onClick={openNew} icon={<Plus className="w-4 h-4" aria-hidden="true" />}>
                {tr('Add the first asset')}
              </Button>
            ) : undefined
          }
        />
      ) : visible.length === 0 ? (
        <EmptyState
          compact
          icon={filter === 'pending' ? <Clock className="w-5 h-5" aria-hidden="true" /> : <Search className="w-5 h-5" aria-hidden="true" />}
          title={filter === 'pending' && !query ? tr('Nothing is waiting for approval') : tr('No assets match')}
          description={filter === 'pending' && !query ? undefined : tr('Try a different search term or clear the filter.')}
          action={
            <Button
              size="sm"
              onClick={() => {
                setQuery('');
                setFilter('all');
              }}
            >
              {tr('Show all assets')}
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4">
          {visible.map((a) => (
            <AssetCard
              key={a.id}
              asset={a}
              canApprove={canApprove}
              canRetire={canRetire}
              busy={busyId !== null}
              onApprove={() => transitionStatus(a, 'approved')}
              onRetire={() => setRetireTarget(a)}
            />
          ))}
        </div>
      )}

      <ConfirmDialog
        open={retireTarget !== null}
        title={tr('Retire this asset?')}
        confirmLabel={tr('Retire asset')}
        tone="danger"
        busy={busyId !== null}
        onCancel={() => setRetireTarget(null)}
        onConfirm={() => retireTarget && transitionStatus(retireTarget, 'retired')}
      >
        <p>
          <strong dir="auto">{retireTarget?.title}</strong> {tr('will no longer be available to drafting. Sections that already cite it keep their text, but the next draft run will not use it.')}
        </p>
      </ConfirmDialog>

      <Dialog
        open={showNew}
        onClose={() => !saving && setShowNew(false)}
        title={tr('Add evidence')}
        description={tr('New assets start as drafts. A reviewer approves them before drafting can cite them.')}
        size="lg"
        footer={
          <>
            <Button onClick={() => setShowNew(false)} disabled={saving}>
              {tr('Cancel')}
            </Button>
            <Button type="submit" form="new-asset-form" variant="primary" loading={saving}>
              {tr('Save as draft')}
            </Button>
          </>
        }
      >
        <form id="new-asset-form" onSubmit={handleCreate} noValidate className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-5">
          {formError && (
            <Alert tone="danger" className="sm:col-span-2">
              {formError}
            </Alert>
          )}
          <TextField
            wrapperClassName="sm:col-span-2"
            label={tr('Title')}
            required
            dir="auto"
            value={title}
            error={fieldErrors.title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={tr('Cloud landing zone reference architecture')}
          />
          <TextField
            label={tr('Category')}
            required
            value={category}
            error={fieldErrors.category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder={tr('Architecture')}
          />
          <TextField
            label={tr('Valid until')}
            type="date"
            value={expiryDate}
            onChange={(e) => setExpiryDate(e.target.value)}
            hint={tr('After this date the asset is no longer used in drafting.')}
          />
          <TextField
            wrapperClassName="sm:col-span-2"
            label={tr('Source')}
            required
            dir="auto"
            value={sourceProvenance}
            error={fieldErrors.source}
            onChange={(e) => setSourceProvenance(e.target.value)}
            placeholder={tr('PMO delivery standard v2.1, section 4')}
            hint={tr('Where a reviewer can verify this text.')}
          />
          <TextField
            wrapperClassName="sm:col-span-2"
            label={tr('Tags')}
            value={tagsText}
            error={fieldErrors.tags}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder={tr('cloud, integration, security')}
            hint={tr('Separate tags with commas. Tags help match evidence to requirements.')}
          />
          <TextAreaField
            wrapperClassName="sm:col-span-2"
            label={tr('Evidence text')}
            required
            rows={6}
            dir="auto"
            maxLength={20000}
            value={content}
            error={fieldErrors.content}
            onChange={(e) => setContent(e.target.value)}
            hint={tr('State only what your company can substantiate. This text may be quoted in proposals.')}
          />
        </form>
      </Dialog>
    </div>
  );
}
