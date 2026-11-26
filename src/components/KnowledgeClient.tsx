'use client';

import React, { useState } from 'react';
import { Plus, CheckCircle2, Archive, AlertTriangle } from 'lucide-react';
import type { SessionContext } from '@/lib/types';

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

export function KnowledgeClient({
  session,
  initialAssets,
}: {
  session: SessionContext;
  initialAssets: KnowledgeAssetRow[];
}) {
  const [assets, setAssets] = useState<KnowledgeAssetRow[]>(initialAssets);
  const [showNew, setShowNew] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Architecture');
  const [tagsText, setTagsText] = useState('cloud, integration, security');
  const [content, setContent] = useState('');
  const [sourceProvenance, setSourceProvenance] = useState('');
  const [expiryDate, setExpiryDate] = useState('2027-12-31');
  const [message, setMessage] = useState<string | null>(null);

  const canApprove =
    session.role === 'admin' ||
    session.role === 'technical_reviewer' ||
    session.role === 'executive_approver';
  const canWrite = session.role !== 'auditor';

  async function refresh() {
    const res = await fetch('/api/knowledge');
    if (res.ok) {
      const d = await res.json();
      setAssets(d.assets ?? []);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const res = await fetch('/api/knowledge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        category,
        tags: tagsText.split(',').map((t) => t.trim()).filter(Boolean),
        content,
        sourceProvenance,
        expiryDate: expiryDate || null,
      }),
    });
    if (res.ok) {
      setTitle('');
      setContent('');
      setSourceProvenance('');
      setShowNew(false);
      setMessage('Knowledge asset created in Draft status. Review and approve before retrieval.');
      await refresh();
    } else {
      const err = await res.json();
      setMessage(typeof err.error === 'string' ? err.error : 'Failed to create asset');
    }
  }

  async function transitionStatus(id: string, lifecycleStatus: string) {
    setMessage(null);
    const res = await fetch(`/api/knowledge/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lifecycleStatus }),
    });
    if (res.ok) {
      setMessage(`Asset transitioned to "${lifecycleStatus}".`);
      await refresh();
    } else {
      const err = await res.json();
      setMessage(err.error || 'Transition denied');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Knowledge &amp; Evidence Library</h1>
          <p className="text-sm text-slate-600">
            Versioned, tenant-isolated evidence blocks. Only <strong>approved</strong> and non-expired assets enter proposal drafting.
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={() => setShowNew((v) => !v)}
            className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold flex items-center gap-2"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Propose Knowledge Asset</span>
          </button>
        )}
      </div>

      {message && (
        <div role="status" className="p-3 rounded-lg bg-sky-50 border border-sky-200 text-xs text-sky-900">
          {message}
        </div>
      )}

      {showNew && (
        <form onSubmit={handleCreate} className="bg-white border border-sky-200 rounded-xl p-5 space-y-4">
          <h2 className="text-base font-bold text-slate-900">New Knowledge Asset (Starts in Draft)</h2>
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Title</label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 rounded border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
              <input
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 rounded border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Source Provenance</label>
              <input
                required
                value={sourceProvenance}
                onChange={(e) => setSourceProvenance(e.target.value)}
                placeholder="e.g., PMO Delivery Standard v2.1"
                className="w-full px-3 py-2 rounded border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Expiry Date</label>
              <input
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full px-3 py-2 rounded border border-slate-300 text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tags (comma-separated)</label>
              <input
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                className="w-full px-3 py-2 rounded border border-slate-300 text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Evidence Content</label>
              <textarea
                required
                rows={4}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                className="w-full px-3 py-2 rounded border border-slate-300 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNew(false)}
              className="px-4 py-2 rounded border border-slate-300 text-xs font-semibold"
            >
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 rounded bg-sky-700 text-white text-xs font-semibold">
              Save Draft Asset
            </button>
          </div>
        </form>
      )}

      <div className="grid gap-4">
        {assets.map((a) => {
          const isExpired = Boolean(a.expiry_date && a.expiry_date < new Date().toISOString().slice(0, 10));
          return (
            <article key={a.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-slate-900">{a.title}</h2>
                  <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                    {a.category} · v{a.version_number}
                  </span>
                  <span
                    className={`text-xs px-2 py-0.5 rounded font-semibold ${
                      a.lifecycle_status === 'approved'
                        ? 'bg-emerald-100 text-emerald-800'
                        : a.lifecycle_status === 'retired'
                          ? 'bg-red-100 text-red-800'
                          : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {a.lifecycle_status}
                  </span>
                  {isExpired && (
                    <span className="text-xs px-2 py-0.5 rounded bg-red-100 text-red-800 font-semibold flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                      EXPIRED ({a.expiry_date})
                    </span>
                  )}
                </div>

                {canWrite && (
                  <div className="flex gap-2 text-xs">
                    {a.lifecycle_status !== 'approved' && canApprove && (
                      <button
                        type="button"
                        onClick={() => transitionStatus(a.id, 'approved')}
                        className="px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Approve</span>
                      </button>
                    )}
                    {a.lifecycle_status !== 'retired' && (
                      <button
                        type="button"
                        onClick={() => transitionStatus(a.id, 'retired')}
                        className="px-2.5 py-1 rounded border border-slate-300 text-slate-700 font-semibold flex items-center gap-1"
                      >
                        <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Retire</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              <p className="text-sm text-slate-700">{a.content}</p>
              <div className="text-xs text-slate-500">
                Provenance: <strong>{a.source_provenance}</strong> · ID: <code>{a.id}</code>
                {a.conflict_group ? ` · Conflict Group: ${a.conflict_group}` : ''}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
