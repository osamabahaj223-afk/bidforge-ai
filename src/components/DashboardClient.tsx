'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Plus, Calendar, ArrowUpRight, AlertCircle, CheckCircle2, Clock } from 'lucide-react';
import type { SessionContext } from '@/lib/types';

export interface BidRow {
  id: string;
  title: string;
  customer_name: string;
  opportunity_code: string;
  jurisdiction: string;
  deadline: string;
  response_language: string;
  currency: string;
  bid_type: string;
  confidentiality: string;
  status: string;
  owner_name: string | null;
  req_count: number;
  unreviewed_mandatory_count: number;
  is_demo: number | boolean;
}

export function DashboardClient({
  session,
  initialBids,
  companyProfiles = [],
  templates = [],
}: {
  session: SessionContext;
  initialBids: BidRow[];
  companyProfiles?: Array<{ id: string; profile_name: string; display_name: string }>;
  templates?: Array<{ id: string; name: string; industry: string; language_mode: string; document_scope?: string }>;
}) {
  const [bids, setBids] = useState<BidRow[]>(initialBids);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [opportunityCode, setOpportunityCode] = useState('');
  const [deadline, setDeadline] = useState('2026-12-30');
  const [responseLanguage, setResponseLanguage] = useState<'en' | 'ar' | 'bilingual'>('bilingual');
  const [bidType, setBidType] = useState('IT_SI');
  const [companyProfileId, setCompanyProfileId] = useState(companyProfiles[0]?.id ?? '');
  const techTemplates = templates.filter((t) => t.document_scope !== 'commercial');
  const commTemplates = templates.filter((t) => t.document_scope !== 'technical');
  const [technicalTemplateId, setTechnicalTemplateId] = useState(techTemplates[0]?.id ?? templates[0]?.id ?? '');
  const [commercialTemplateId, setCommercialTemplateId] = useState(commTemplates[0]?.id ?? templates[0]?.id ?? '');
  const [crmNotes, setCrmNotes] = useState('');

  const canCreate = session.role === 'admin' || session.role === 'bid_owner';

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const res = await fetch('/api/bids', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          customerName,
          opportunityCode,
          jurisdiction: 'KSA',
          deadline: `${deadline}T14:00:00+03:00`,
          responseLanguage,
          currency: 'SAR',
          bidType,
          confidentiality: 'confidential',
          companyProfileId: companyProfileId || null,
          technicalTemplateId: technicalTemplateId || null,
          commercialTemplateId: commercialTemplateId || null,
          crmNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(typeof data.error === 'string' ? data.error : 'Failed to create bid');
        return;
      }
      setBids((prev) => [
        {
          ...data.bid,
          owner_name: session.name,
          req_count: 0,
          unreviewed_mandatory_count: 0,
        },
        ...prev,
      ]);
      setShowCreate(false);
      setTitle('');
      setCustomerName('');
      setOpportunityCode('');
      setCrmNotes('');
    } catch {
      setError('Network error creating bid');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Proposal &amp; Tender Pipeline</h1>
          <p className="text-sm text-slate-600">
            Tenant-scoped bids for <strong>{session.tenantName}</strong>. Approvals and exports are strictly enforced server-side.
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold flex items-center gap-2"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>New Bid Workspace</span>
          </button>
        )}
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Active Tenant Bids</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{bids.length}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Unreviewed Mandatory Requirements</div>
          <div className="text-2xl font-bold text-amber-700 mt-1">
            {bids.reduce((acc, b) => acc + Number(b.unreviewed_mandatory_count || 0), 0)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Approved / Exported Bids</div>
          <div className="text-2xl font-bold text-emerald-700 mt-1">
            {bids.filter((b) => b.status === 'approved' || b.status === 'exported').length}
          </div>
        </div>
      </div>

      {showCreate && (
        <section className="bg-white border border-sky-200 rounded-xl p-5 shadow-sm">
          <h2 className="text-base font-bold text-slate-900 mb-3">Create Bid Workspace</h2>
          {error && (
            <div role="alert" className="mb-3 p-2.5 rounded bg-red-50 text-red-800 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="bid-title" className="block text-xs font-semibold text-slate-700 mb-1">
                Bid / Tender Title
              </label>
              <input
                id="bid-title"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Enterprise ERP Cloud Migration RFP"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label htmlFor="bid-customer" className="block text-xs font-semibold text-slate-700 mb-1">
                Customer / Issuing Entity
              </label>
              <input
                id="bid-customer"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="e.g., Fictional Ministry / Private Group"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label htmlFor="bid-opp" className="block text-xs font-semibold text-slate-700 mb-1">
                Opportunity / RFP Code
              </label>
              <input
                id="bid-opp"
                required
                value={opportunityCode}
                onChange={(e) => setOpportunityCode(e.target.value)}
                placeholder="OPP-2026-102"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label htmlFor="bid-deadline" className="block text-xs font-semibold text-slate-700 mb-1">
                Submission Deadline
              </label>
              <input
                id="bid-deadline"
                type="date"
                required
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label htmlFor="bid-lang" className="block text-xs font-semibold text-slate-700 mb-1">
                Response Language
              </label>
              <select
                id="bid-lang"
                value={responseLanguage}
                onChange={(e) => setResponseLanguage(e.target.value as 'en' | 'ar' | 'bilingual')}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              >
                <option value="en">English (LTR)</option>
                <option value="bilingual">Bilingual (EN + AR RTL Summary)</option>
                <option value="ar">Arabic (RTL-Ready — Native Review Required)</option>
              </select>
            </div>
            <div>
              <label htmlFor="bid-type" className="block text-xs font-semibold text-slate-700 mb-1">
                Practice / Bid Type
              </label>
              <select
                id="bid-type"
                value={bidType}
                onChange={(e) => setBidType(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              >
                <option value="IT_SI">IT Agency / Systems Integration</option>
                <option value="ENGINEERING">Engineering Consultancy</option>
                <option value="PRO_SERVICES">Professional / B2B Services</option>
                <option value="LOGISTICS">Logistics &amp; Supply</option>
              </select>
            </div>
            {companyProfiles.length > 0 && (
              <div>
                <label htmlFor="bid-profile" className="block text-xs font-semibold text-slate-700 mb-1">
                  Company Branding Profile
                </label>
                <select
                  id="bid-profile"
                  value={companyProfileId}
                  onChange={(e) => setCompanyProfileId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                >
                  {companyProfiles.map((cp) => (
                    <option key={cp.id} value={cp.id}>
                      {cp.profile_name} ({cp.display_name})
                    </option>
                  ))}
                </select>
              </div>
            )}
            {techTemplates.length > 0 && (
              <div>
                <label htmlFor="bid-tech-template" className="block text-xs font-semibold text-slate-700 mb-1">
                  Technical Proposal Template
                </label>
                <select
                  id="bid-tech-template"
                  value={technicalTemplateId}
                  onChange={(e) => setTechnicalTemplateId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                >
                  {techTemplates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.industry})
                    </option>
                  ))}
                </select>
              </div>
            )}
            {commTemplates.length > 0 && (
              <div>
                <label htmlFor="bid-comm-template" className="block text-xs font-semibold text-slate-700 mb-1">
                  Commercial Proposal Template
                </label>
                <select
                  id="bid-comm-template"
                  value={commercialTemplateId}
                  onChange={(e) => setCommercialTemplateId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                >
                  {commTemplates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.industry})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="md:col-span-2">
              <label htmlFor="bid-crm" className="block text-xs font-semibold text-slate-700 mb-1">
                Manual CRM / Context Notes (Untrusted Input Framed Safely)
              </label>
              <textarea
                id="bid-crm"
                rows={2}
                value={crmNotes}
                onChange={(e) => setCrmNotes(e.target.value)}
                placeholder="Key customer priorities, stakeholders, or delivery constraints..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div className="md:col-span-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold"
              >
                {creating ? 'Creating...' : 'Create Workspace'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Bid List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-start border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600 uppercase">
              <tr>
                <th className="py-3 px-4 text-start font-semibold">Opportunity / Customer</th>
                <th className="py-3 px-4 text-start font-semibold">Status</th>
                <th className="py-3 px-4 text-start font-semibold">Requirements</th>
                <th className="py-3 px-4 text-start font-semibold">Deadline</th>
                <th className="py-3 px-4 text-end font-semibold">Workspace</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bids.map((bid) => (
                <tr key={bid.id} className="hover:bg-slate-50/80">
                  <td className="py-3.5 px-4">
                    <div className="font-semibold text-slate-900 flex items-center gap-2">
                      <span>{bid.title}</span>
                      {Boolean(bid.is_demo) && (
                        <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-amber-100 text-amber-800">
                          DEMO
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {bid.customer_name} · {bid.opportunity_code} · {bid.currency}
                    </div>
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-800">
                      {bid.status === 'approved' || bid.status === 'exported' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 text-sky-600" aria-hidden="true" />
                      )}
                      <span>{bid.status}</span>
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-xs">
                    <div className="text-slate-800 font-medium">{bid.req_count} extracted</div>
                    {Number(bid.unreviewed_mandatory_count) > 0 && (
                      <div className="text-amber-700 font-medium">
                        {bid.unreviewed_mandatory_count} mandatory unreviewed
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      <span>{String(bid.deadline).slice(0, 10)}</span>
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-end">
                    <Link
                      href={`/bids/${bid.id}`}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 text-xs font-semibold border border-sky-200"
                    >
                      <span>Open Bid</span>
                      <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </Link>
                  </td>
                </tr>
              ))}
              {bids.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-sm text-slate-500">
                    No bids found for this tenant. Create a bid workspace to begin.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
