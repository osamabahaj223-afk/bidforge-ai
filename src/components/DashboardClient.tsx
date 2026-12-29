'use client';

import React, { useMemo, useState } from 'react';
import { BUYER_SECTORS, OIL_GAS_BUYERS, OIL_GAS_BUYER_INFO, SECTOR_INFO, suggestBuyerFromName, type BuyerSector, type OilGasBuyer } from '@/lib/bid-sector/sectors';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Calculator,
  CalendarClock,
  ClipboardCheck,
  Folder,
  FolderPlus,
  HardHat,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Table2,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { formatCount } from '@/lib/i18n/translate';
import type { SessionContext } from '@/lib/types';
import { KEY_DATE_LABELS } from '@/lib/bid-tracking';
import type { DashboardKpis } from '@/server/services/dashboard-kpis';
import { Alert } from './ui/Alert';
import { Badge, StatusPill } from './ui/Badge';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { Dialog } from './ui/Dialog';
import { EmptyState } from './ui/EmptyState';
import { SelectField, TextAreaField, TextField } from './ui/FormField';
import { PageHeader } from './ui/PageHeader';
import { Segmented } from './ui/Tabs';

const CURRENCIES = ['SAR', 'AED', 'QAR', 'KWD', 'OMR', 'BHD', 'USD', 'EUR', 'GBP'];
const JURISDICTION_CURRENCY: Record<string, string> = {
  KSA: 'SAR',
  UAE: 'AED',
  Dubai: 'AED',
  Qatar: 'QAR',
  Kuwait: 'KWD',
  Oman: 'OMR',
  Bahrain: 'BHD',
};
import { apiErrorText, cx, daysUntil, formatAmount, formatDate, readJson } from './ui/cx';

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

type Filter = 'all' | 'open' | 'done';

/** "655500.00" → "655,500" (whole riyals) for a dashboard figure; Arabic digits in Arabic. */
function formatMoney(value: string, lang: 'en' | 'ar'): string {
  const whole = String(value).split('.')[0] ?? '0';
  const grouped = formatAmount(whole);
  return lang === 'ar' ? formatCount(Number(whole) || 0, lang) : grouped;
}

const DONE_STATUSES = new Set(['approved', 'exported', 'archived']);

function defaultDeadline(): string {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return d.toISOString().slice(0, 10);
}

function DeadlineCell({ deadline, done }: { deadline: string; done: boolean }) {
  const { tr, lang } = useI18n();
  const days = daysUntil(deadline);
  let note: React.ReactNode = null;
  if (!done && days !== null) {
    if (days < 0) note = <span className="text-red-700 font-medium">{tr('Passed')} {Math.abs(days)} {tr('d ago')}</span>;
    else if (days === 0) note = <span className="text-red-700 font-medium">{tr('Due today')}</span>;
    else if (days <= 7) note = <span className="text-amber-800 font-medium">{days} {tr('d left')}</span>;
    else note = <span className="text-slate-500">{days} {tr('d left')}</span>;
  }
  return (
    <div className="nums">
      <div className="text-sm text-slate-800">{formatDate(deadline, lang)}</div>
      {note && <div className="text-xs mt-0.5">{note}</div>}
    </div>
  );
}

function Stat({ label, value, tone = 'default', hint }: { label: string; value: number | string; tone?: 'default' | 'warn' | 'good'; hint?: string }) {
  const numVal = typeof value === 'number' ? value : Number(String(value).replace(/[^0-9.-]/g, '')) || 0;
  return (
    <div className="bg-surface px-5 py-4 sm:px-6">
      <dt className="text-[13px] text-slate-600">{label}</dt>
      <dd
        className={cx(
          'mt-1 text-[1.75rem] leading-none font-semibold tracking-tight nums',
          tone === 'warn' && numVal > 0 ? 'text-amber-700' : tone === 'good' && numVal > 0 ? 'text-emerald-700' : 'text-slate-900'
        )}
      >
        {value}
      </dd>
      {hint && <dd className="mt-1.5 text-xs text-slate-500">{hint}</dd>}
    </div>
  );
}

export function DashboardClient({
  session,
  initialBids,
  companyProfiles = [],
  templates = [],
  kpis,
  mode = 'dashboard',
}: {
  session: SessionContext;
  initialBids: BidRow[];
  companyProfiles?: Array<{ id: string; profile_name: string; display_name: string }>;
  templates?: Array<{ id: string; name: string; industry: string; language_mode: string; document_scope?: string }>;
  kpis?: DashboardKpis;
  mode?: 'dashboard' | 'tenders';
}) {
  const { t, tr, bi, lang } = useI18n();
  const router = useRouter();
  const [bids, setBids] = useState<BidRow[]>(initialBids);
  const [showTendersList, setShowTendersList] = useState(mode === 'tenders');
  const [selectedTenderId, setSelectedTenderId] = useState(initialBids[0]?.id ?? '');
  const [assistantPrompt, setAssistantPrompt] = useState('');
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [assistantAnswer, setAssistantAnswer] = useState<string | null>(null);
  const [assistantCitations, setAssistantCitations] = useState<string[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const [title, setTitle] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [opportunityCode, setOpportunityCode] = useState('');
  const [deadline, setDeadline] = useState('');
  const [responseLanguage, setResponseLanguage] = useState<'en' | 'ar' | 'bilingual'>('bilingual');
  const [bidType, setBidType] = useState('IT_SI');
  const [jurisdiction, setJurisdiction] = useState('KSA');
  const [currency, setCurrency] = useState('SAR');
  const [companyProfileId, setCompanyProfileId] = useState(companyProfiles[0]?.id ?? '');
  const techTemplates = templates.filter((t) => t.document_scope !== 'commercial');
  const commTemplates = templates.filter((t) => t.document_scope !== 'technical');
  const [technicalTemplateId, setTechnicalTemplateId] = useState(techTemplates[0]?.id ?? templates[0]?.id ?? '');
  const [commercialTemplateId, setCommercialTemplateId] = useState(commTemplates[0]?.id ?? templates[0]?.id ?? '');
  const [crmNotes, setCrmNotes] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [clientDepartment, setClientDepartment] = useState('');
  const [buyerSector, setBuyerSector] = useState<BuyerSector>('government');
  const [oilGasBuyer, setOilGasBuyer] = useState<OilGasBuyer>('saudi_aramco');
  // Until a person picks the buyer type, it follows the customer name (Aramco, ADNOC... are oil and gas).
  const [buyerPicked, setBuyerPicked] = useState(false);

  const canCreate = session.role === 'admin' || session.role === 'bid_owner';

  /**
   * Private and oil and gas buyers start from the standard sections of their buyer type, since the
   * workspace templates follow government forms. A person can still pick a template.
   */
  function chooseBuyer(next: BuyerSector) {
    if (next === buyerSector) return;
    setBuyerSector(next);
    if (next === 'government') {
      setTechnicalTemplateId(techTemplates[0]?.id ?? templates[0]?.id ?? '');
      setCommercialTemplateId(commTemplates[0]?.id ?? templates[0]?.id ?? '');
    } else {
      setTechnicalTemplateId('');
      setCommercialTemplateId('');
    }
  }

  const stats = useMemo(() => {
    const open = bids.filter((b) => !DONE_STATUSES.has(b.status));
    return {
      open: open.length,
      dueSoon: open.filter((b) => {
        const d = daysUntil(b.deadline);
        return d !== null && d <= 14;
      }).length,
      unreviewed: bids.reduce((acc, b) => acc + Number(b.unreviewed_mandatory_count || 0), 0),
      done: bids.filter((b) => b.status === 'approved' || b.status === 'exported').length,
    };
  }, [bids]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bids.filter((b) => {
      const done = DONE_STATUSES.has(b.status);
      if (filter === 'open' && done) return false;
      if (filter === 'done' && !done) return false;
      if (!q) return true;
      return [b.title, b.customer_name, b.opportunity_code].some((v) => String(v ?? '').toLowerCase().includes(q));
    });
  }, [bids, query, filter]);

  function openCreate() {
    setError(null);
    setFieldErrors({});
    if (!deadline) setDeadline(defaultDeadline());
    setShowCreate(true);
  }

  function validate(): Record<string, string> {
    const errs: Record<string, string> = {};
    if (title.trim().length < 3) errs.title = 'Enter a title of at least 3 characters.';
    if (customerName.trim().length < 2) errs.customerName = 'Enter the customer or issuing entity.';
    if (opportunityCode.trim().length < 2) errs.opportunityCode = 'Enter the opportunity or RFP reference.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline)) errs.deadline = 'Choose the submission deadline.';
    else if (deadline < new Date().toISOString().slice(0, 10)) errs.deadline = 'The deadline is in the past. Choose a future date.';
    return errs;
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const errs = validate();
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;
    setCreating(true);
    try {
      const res = await fetch('/api/bids', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          customerName,
          opportunityCode,
          jurisdiction,
          deadline: `${deadline}T14:00:00+03:00`,
          responseLanguage,
          currency,
          bidType,
          confidentiality: 'confidential',
          companyProfileId: companyProfileId || null,
          technicalTemplateId: technicalTemplateId || null,
          commercialTemplateId: commercialTemplateId || null,
          crmNotes,
          referenceNumber: referenceNumber.trim(),
          clientDepartment: clientDepartment.trim(),
          buyerSector,
          oilGasBuyer: buyerSector === 'oil_gas' ? oilGasBuyer : null,
        }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        setError(apiErrorText(data, tr('We couldn’t create the bid. Check the details and try again.')));
        return;
      }
      const created = data.bid as BidRow;
      setBids((prev) => [
        { ...created, owner_name: session.name, req_count: 0, unreviewed_mandatory_count: 0 },
        ...prev,
      ]);
      setShowCreate(false);
      setTitle('');
      setCustomerName('');
      setOpportunityCode('');
      setCrmNotes('');
      setReferenceNumber('');
      setClientDepartment('');
      setBuyerSector('government');
      setBuyerPicked(false);
      router.push(`/bids/${created.id}`);
    } catch {
      setError(tr('We couldn’t reach the server. Check your connection and try again.'));
    } finally {
      setCreating(false);
    }
  }

  async function handleAssistantAsk(e: React.FormEvent) {
    e.preventDefault();
    const targetBidId = selectedTenderId || bids[0]?.id;
    if (!targetBidId || !assistantPrompt.trim()) return;
    setAssistantBusy(true);
    try {
      const res = await fetch(`/api/bids/${targetBidId}/assistant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: assistantPrompt.trim() }),
      });
      if (res.ok) {
        const json = await res.json();
        setAssistantAnswer(json.answer);
        setAssistantCitations(json.citations ?? []);
      }
    } finally {
      setAssistantBusy(false);
    }
  }

  function openBidTab(hash: string) {
    const targetBidId = selectedTenderId || bids[0]?.id;
    if (targetBidId) {
      router.push(`/bids/${targetBidId}#${hash}`);
    } else if (canCreate) {
      openCreate();
    }
  }

  const totalTenders = bids.length;
  const openTenders = kpis ? kpis.activeTenders : stats.open;
  // Each tile says what its number is, so a count of open tenders is never read as "no tenders".
  const launcherTiles: Array<{
    key: string;
    title: string;
    subtitle: string;
    value: string;
    note: string;
    icon: typeof Folder;
    onClick: () => void;
  }> = [
    {
      key: 'tenders',
      title: t.dashboard.tiles.tendersTitle,
      subtitle: t.dashboard.tiles.tendersSub,
      value: formatCount(totalTenders, lang),
      note: tr('{0, plural, one {# in progress} other {# in progress}}', openTenders),
      icon: Folder,
      onClick: () => setShowTendersList(true),
    },
    {
      key: 'boq',
      title: t.dashboard.tiles.boqTitle,
      subtitle: t.dashboard.tiles.boqSub,
      value: formatCount(kpis?.pricedTenders ?? 0, lang),
      note: tr('{0, plural, one {tender priced} other {tenders priced}}', kpis?.pricedTenders ?? 0),
      icon: Table2,
      onClick: () => openBidTab('estimate'),
    },
    {
      key: 'technical',
      title: t.dashboard.tiles.techTitle,
      subtitle: t.dashboard.tiles.techSub,
      value: stats.unreviewed > 0 ? formatCount(stats.unreviewed, lang) : `${formatCount(kpis?.avgCompletionPct ?? 0, lang)}%`,
      note: stats.unreviewed > 0 ? tr('mandatory requirements to review') : tr('of sections drafted'),
      icon: ClipboardCheck,
      onClick: () => openBidTab('technical'),
    },
    {
      key: 'commercial',
      title: t.dashboard.tiles.commTitle,
      subtitle: t.dashboard.tiles.commSub,
      value: !kpis ? '0' : kpis.estimatedTotalValue === null ? '—' : formatMoney(kpis.estimatedTotalValue, lang),
      note: tr('{0} estimated across tenders', kpis?.currency ?? 'SAR'),
      icon: Calculator,
      onClick: () => openBidTab('commercial'),
    },
    {
      key: 'epc',
      title: t.dashboard.tiles.epcTitle,
      subtitle: t.dashboard.tiles.epcSub,
      value: formatCount(kpis?.highRiskTenders ?? 0, lang),
      note: tr('{0, plural, one {tender with high risks} other {tenders with high risks}}', kpis?.highRiskTenders ?? 0),
      icon: HardHat,
      onClick: () => openBidTab('epc'),
    },
    {
      key: 'compliance',
      title: t.dashboard.tiles.compTitle,
      subtitle: t.dashboard.tiles.compSub,
      value: 'KSA',
      note: tr('Saudi and ISO standards library'),
      icon: ShieldCheck,
      onClick: () => router.push('/compliance'),
    },
  ];

  // The tenders closest to their deadline lead the dashboard.
  const upcomingTenders = [...bids]
    .filter((b) => !DONE_STATUSES.has(b.status))
    .sort((x, y) => Date.parse(x.deadline) - Date.parse(y.deadline))
    .slice(0, 3);
  const recentTenders = upcomingTenders.length > 0 ? upcomingTenders : bids.slice(0, 3);

  const firstName = session.name.replace(/\s*\(.*?\)\s*/g, ' ').trim().split(/\s+/)[0] ?? '';
  const kpiCards: Array<{ key: string; label: string; value: string; note: string; icon: typeof Folder; tone: 'brand' | 'warn' | 'good' | 'danger' }> = [
    {
      key: 'active',
      label: t.dashboard.activeTenders,
      value: formatCount(openTenders, lang),
      note: tr('{0, plural, one {# tender in total} other {# tenders in total}}', totalTenders),
      icon: Folder,
      tone: 'brand',
    },
    {
      key: 'due',
      label: tr('Due in the next 14 days'),
      value: formatCount(kpis ? kpis.upcomingDeadlines14d : stats.dueSoon, lang),
      note: kpis && kpis.overdueDeadlines > 0 ? tr('{0} past the deadline', kpis.overdueDeadlines) : tr('Nothing past the deadline'),
      icon: CalendarClock,
      tone: (kpis?.overdueDeadlines ?? 0) > 0 ? 'danger' : 'warn',
    },
    {
      key: 'review',
      label: tr('Mandatory requirements to review'),
      value: formatCount(stats.unreviewed, lang),
      note: stats.unreviewed > 0 ? tr('Each needs a compliance position') : tr('All reviewed'),
      icon: ClipboardCheck,
      tone: stats.unreviewed > 0 ? 'warn' : 'good',
    },
    {
      key: 'completion',
      label: t.dashboard.avgCompletion,
      value: `${formatCount(kpis?.avgCompletionPct ?? 0, lang)}%`,
      note: tr('of sections drafted'),
      icon: Sparkles,
      tone: 'good',
    },
  ];
  const KPI_TONE = {
    brand: 'bg-brand-50 text-brand-700 ring-brand-200',
    warn: 'bg-amber-50 text-amber-700 ring-amber-200',
    good: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    danger: 'bg-red-50 text-red-700 ring-red-200',
  } as const;

  return (
    <div className="space-y-8">
      {/* Page heading: the workspace name, the page title and the main action. */}
      <PageHeader
        eyebrow={session.tenantName}
        title={mode === 'tenders' ? t.nav.tenders : t.dashboard.title}
        description={
          mode === 'dashboard'
            ? `${firstName ? `${tr('Welcome back, {0}.', firstName)} ` : ''}${tr('Where each tender stands, and what to open next.')}`
            : tr('Every tender in this workspace, with its progress and deadline.')
        }
        actions={
          canCreate ? (
            <Button variant="primary" onClick={openCreate} icon={<Plus className="w-4 h-4" aria-hidden="true" />}>
              {t.dashboard.newTender}
            </Button>
          ) : undefined
        }
      />

      {/* Four figures that say where the work stands. */}
      {mode === 'dashboard' && (
        <section aria-label={tr('Workspace figures')}>
          <dl className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
            {kpiCards.map((k) => {
              const Icon = k.icon;
              return (
                <div key={k.key} className="edge-lit surface-grad relative rounded-card border border-line bg-surface p-4 sm:p-5 shadow-card">
                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-[13px] leading-snug text-slate-600">{k.label}</dt>
                    <span className={cx('shrink-0 inline-flex items-center justify-center w-9 h-9 rounded-xl ring-1 ring-inset', KPI_TONE[k.tone])}>
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </span>
                  </div>
                  <dd className="mt-3 text-[1.875rem] sm:text-[2.125rem] leading-none font-semibold tracking-tight text-slate-950 nums">{k.value}</dd>
                  <dd className="mt-2 text-xs text-slate-500">{k.note}</dd>
                </div>
              );
            })}
          </dl>
        </section>
      )}

      {mode === 'dashboard' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] items-start">
          {/* The tenders nearest their deadline, each with its deadline written out. */}
          <section aria-labelledby="dash-tenders" className="space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-3">
              <h2 id="dash-tenders" className="text-base font-semibold text-slate-900">
                {upcomingTenders.length > 0 ? tr('Next deadlines') : tr('Recent tenders')}
              </h2>
              {totalTenders > 0 && (
                <button
                  type="button"
                  onClick={() => setShowTendersList(true)}
                  className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-700 hover:text-brand-900 rounded"
                >
                  {tr('All tenders ({0})', totalTenders)}
                  <ArrowRight className="w-3.5 h-3.5 rtl:-scale-x-100" aria-hidden="true" />
                </button>
              )}
            </div>
            {recentTenders.length === 0 ? (
              <EmptyState
                icon={<FolderPlus className="w-5 h-5" aria-hidden="true" />}
                title={tr('No bids yet')}
                description={
                  canCreate
                    ? tr('Create a bid, upload the tender pack, and BidForge will extract the requirements and prepare a sourced first draft.')
                    : tr('Bids appear here once a bid owner or administrator creates one for this workspace.')
                }
                action={
                  canCreate ? (
                    <Button variant="primary" onClick={openCreate} icon={<Plus className="w-4 h-4" aria-hidden="true" />}>
                      {tr('Create your first bid')}
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <ul className="rounded-card border border-line bg-surface shadow-card divide-y divide-line overflow-hidden">
                {recentTenders.map((b) => {
                  const days = daysUntil(b.deadline);
                  const done = DONE_STATUSES.has(b.status);
                  const late = !done && days !== null && days < 0;
                  const soon = !done && days !== null && days >= 0 && days <= 7;
                  const reqs = Number(b.req_count || 0);
                  const unreviewed = Number(b.unreviewed_mandatory_count || 0);
                  return (
                    <li key={b.id}>
                      <Link href={`/bids/${b.id}`} className="group flex items-center gap-4 p-4 sm:px-5 transition-colors hover:bg-slate-50">
                        <div
                          className={cx(
                            'deadline-seal shrink-0 w-[3.75rem] h-[3.75rem] flex flex-col items-center justify-center text-center',
                            done ? 'text-slate-500' : late ? 'text-red-600' : soon ? 'text-amber-600' : 'text-brand-600'
                          )}
                        >
                          <span className="text-xl font-semibold leading-none nums">
                            {done || days === null ? '—' : formatCount(Math.abs(days), lang)}
                          </span>
                          <span className="mt-1 text-[10px] font-medium leading-tight text-slate-600">
                            {done ? tr('closed') : days === null ? '' : days < 0 ? tr('days late') : days === 0 ? tr('today') : tr('days left')}
                          </span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <p dir="auto" className="text-xs text-slate-500 truncate">
                            {b.customer_name}
                          </p>
                          <p dir="auto" className="mt-0.5 text-[15px] font-semibold text-slate-900 line-clamp-2 group-hover:text-brand-800">
                            {b.title}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                            <StatusPill status={b.status} />
                            <span className="text-xs text-slate-500 nums">{formatDate(b.deadline, lang)}</span>
                            {reqs > 0 && (
                              <span className={cx('text-xs nums', unreviewed > 0 ? 'text-amber-800 font-medium' : 'text-emerald-700')}>
                                {unreviewed > 0 ? `${formatCount(unreviewed, lang)} ${tr('mandatory to review')}` : tr('Mandatory reviewed')}
                              </span>
                            )}
                          </div>
                        </div>
                        <ArrowRight
                          className="hidden sm:block shrink-0 w-4 h-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-700 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5"
                          aria-hidden="true"
                        />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* AI Tender Assistant */}
          <section aria-labelledby="dash-assistant" className="space-y-3 min-w-0">
            <h2 id="dash-assistant" className="text-base font-semibold text-slate-900">
              {t.dashboard.assistantTitle}
            </h2>
            <div className="edge-lit surface-grad relative overflow-hidden rounded-card border border-line bg-surface p-5 space-y-4 shadow-card">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -top-16 -end-16 w-48 h-48 rounded-full bg-brand-300/20 blur-3xl"
              />
              <div className="relative flex items-start gap-3">
                <span className="shrink-0 inline-flex items-center justify-center w-10 h-10 rounded-xl accent-fill shadow-glow">
                  <Sparkles className="w-[18px] h-[18px]" aria-hidden="true" />
                </span>
                <p className="text-[13px] text-slate-600 pt-0.5">{t.dashboard.assistantSub}</p>
              </div>
              {bids.length > 0 && (
                <select
                  value={selectedTenderId}
                  onChange={(e) => setSelectedTenderId(e.target.value)}
                  aria-label={tr('Select tender for AI assistant')}
                  className="relative h-10 rounded-control border border-line-strong bg-slate-50 px-3 text-[13px] text-slate-900 w-full min-w-0 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/20"
                >
                  {bids.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.opportunity_code} — {b.title}
                    </option>
                  ))}
                </select>
              )}

              <form onSubmit={handleAssistantAsk} className="relative space-y-2">
                <textarea
                  aria-label={t.dashboard.assistantTitle}
                  value={assistantPrompt}
                  onChange={(e) => setAssistantPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      e.currentTarget.form?.requestSubmit();
                    }
                  }}
                  rows={3}
                  placeholder={t.dashboard.assistantPlaceholder}
                  className="block w-full resize-none rounded-control border border-line-strong bg-slate-50 px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-[border-color,box-shadow] focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/20"
                />
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[11px] text-slate-500">{tr('Answers cite the tender files they come from.')}</p>
                  <Button
                    type="submit"
                    variant="primary"
                    loading={assistantBusy}
                    disabled={!assistantPrompt.trim() || bids.length === 0}
                    icon={<Sparkles className="w-4 h-4" aria-hidden="true" />}
                  >
                    {t.dashboard.assistantAsk}
                  </Button>
                </div>
              </form>

              {assistantAnswer && (
                <div className="relative rounded-xl border border-line bg-slate-50 p-4 text-sm text-slate-800 space-y-2 whitespace-pre-wrap animate-fade-in">
                  <p>{assistantAnswer}</p>
                  {assistantCitations.length > 0 && (
                    <div className="pt-2 border-t border-line flex flex-wrap gap-1.5">
                      {assistantCitations.map((c, idx) => (
                        <span key={idx} className="rounded-md border border-brand-200 bg-brand-50 px-2 py-0.5 font-mono text-[11px] text-brand-800">
                          {c}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* Workspace modules. Each tile names what its figure counts. */}
      {mode === 'dashboard' && (
        <section aria-labelledby="dash-modules" className="space-y-3">
          <h2 id="dash-modules" className="text-base font-semibold text-slate-900">
            {tr('Workspace')}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4">
            {launcherTiles.map((tile) => {
              const Icon = tile.icon;
              return (
                <button
                  key={tile.key}
                  type="button"
                  onClick={tile.onClick}
                  className="edge-lit group flex items-start gap-4 rounded-card border border-line bg-surface p-4 sm:p-5 text-start shadow-card transition-[border-color,transform,box-shadow] hover:border-brand-400 hover:-translate-y-0.5 hover:shadow-raised"
                >
                  <span className="shrink-0 inline-flex items-center justify-center w-11 h-11 rounded-xl bg-slate-100 text-slate-600 ring-1 ring-inset ring-line transition-colors group-hover:bg-brand-50 group-hover:text-brand-700 group-hover:ring-brand-200">
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <h3 className="text-[15px] font-semibold text-slate-900">{tile.title}</h3>
                      <ArrowRight
                        className="w-4 h-4 shrink-0 text-slate-400 opacity-0 transition-opacity group-hover:opacity-100 group-hover:text-brand-700 rtl:-scale-x-100"
                        aria-hidden="true"
                      />
                    </span>
                    <span className="block text-xs text-slate-500 mt-0.5">{tile.subtitle}</span>
                    <span className="mt-3 flex flex-wrap items-baseline gap-x-2">
                      <span className="text-xl font-semibold text-slate-950 nums">{tile.value}</span>
                      <span className="text-xs text-slate-600">{tile.note}</span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Tenders & Opportunities Table (shown on /tenders or when My Tenders is clicked) */}
      {showTendersList && (
        <div className="space-y-4">
          <Card padded={false}>
            <dl className="grid grid-cols-2 lg:grid-cols-5 gap-px bg-line rounded-card overflow-hidden max-lg:[&>*:last-child]:col-span-2">
              <Stat label={t.dashboard.activeTenders} value={kpis ? kpis.activeTenders : stats.open} />
              <Stat label={t.dashboard.upcomingDeadlines} value={kpis ? kpis.upcomingDeadlines14d : stats.dueSoon} tone="warn" />
              <Stat label={t.dashboard.avgCompletion} value={`${kpis ? kpis.avgCompletionPct : 0}%`} tone="good" />
              <Stat label={t.dashboard.highRiskTenders} value={kpis ? kpis.highRiskTenders : 0} tone="warn" />
              <Stat
                label={t.dashboard.estimatedPipeline}
                value={!kpis ? `${stats.done}` : kpis.estimatedTotalValue === null ? '—' : `${kpis.estimatedTotalValue} ${kpis.currency}`}
              />
            </dl>
          </Card>

          {kpis && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1.4fr]">
              <Card padded={false}>
                <dl className="grid grid-cols-3 gap-px bg-line rounded-card overflow-hidden h-full">
                  <Stat label={t.dashboard.overdueDeadlines} value={kpis.overdueDeadlines} tone="warn" />
                  <Stat
                    label={t.dashboard.winRate}
                    value={kpis.winLoss.winRatePct === null ? '-' : `${kpis.winLoss.winRatePct}%`}
                    tone="good"
                    hint={`${kpis.winLoss.won}/${kpis.winLoss.decided} · ${t.dashboard.winRateHint}`}
                  />
                  <Stat label={t.dashboard.awaitingResult} value={kpis.winLoss.awaitingResult} />
                </dl>
              </Card>
              <Card>
                <h2 className="text-sm font-semibold text-slate-900">{t.dashboard.keyDatesTitle}</h2>
                {kpis.upcomingKeyDates.length === 0 ? (
                  <p className="mt-2 text-sm text-slate-600">{t.dashboard.noKeyDates}</p>
                ) : (
                  <ul className="mt-2 divide-y divide-line">
                    {kpis.upcomingKeyDates.map((d) => (
                      <li key={`${d.bidId}-${d.kind}-${d.date}`} className="flex items-center justify-between gap-3 py-2">
                        <Link href={`/bids/${d.bidId}`} className="min-w-0 text-sm text-slate-900 hover:underline">
                          <span className="font-medium">{bi(KEY_DATE_LABELS[d.kind].en, KEY_DATE_LABELS[d.kind].ar)}</span>
                          <span className="text-slate-600"> · {d.bidTitle}</span>
                        </Link>
                        <Badge tone={d.urgency === 'overdue' || d.urgency === 'today' ? 'danger' : d.urgency === 'soon' ? 'warning' : 'neutral'}>
                          {d.urgency === 'overdue'
                            ? tr('{0}d late', Math.abs(d.daysLeft ?? 0))
                            : d.urgency === 'today'
                              ? tr('Today')
                              : `${d.date}`}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          )}

      <Card padded={false} className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3 border-b border-line">
          <Segmented<Filter>
            label={tr('Filter bids by progress')}
            size="sm"
            value={filter}
            onChange={setFilter}
            options={[
              { key: 'all', label: tr('All ({0})', bids.length) },
              { key: 'open', label: tr('In progress') },
              { key: 'done', label: tr('Approved') },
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
              placeholder={tr('Search title, customer or reference')}
              aria-label={tr('Search bids')}
              className="block w-full h-9 rounded-control border border-line-strong bg-surface ps-9 pe-3 text-sm placeholder:text-slate-400 hover:border-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/25"
            />
          </div>
        </div>

        {bids.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={<FolderPlus className="w-5 h-5" aria-hidden="true" />}
              title={tr('No bids yet')}
              description={
                canCreate
                  ? tr('Create a bid, upload the tender pack, and BidForge will extract the requirements and prepare a sourced first draft.')
                  : tr('Bids appear here once a bid owner or administrator creates one for this workspace.')
              }
              action={
                canCreate ? (
                  <Button variant="primary" onClick={openCreate} icon={<Plus className="w-4 h-4" aria-hidden="true" />}>
                    {tr('Create your first bid')}
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : visible.length === 0 ? (
          <div className="p-5">
            <EmptyState
              compact
              icon={<Search className="w-5 h-5" aria-hidden="true" />}
              title={tr('No bids match')}
              description={tr('Try a different search term or clear the filter.')}
              action={
                <Button
                  size="sm"
                  onClick={() => {
                    setQuery('');
                    setFilter('all');
                  }}
                >
                  {tr('Clear search and filter')}
                </Button>
              }
            />
          </div>
        ) : (
          <>
            {/* Table from md up */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-start">
                <caption className="sr-only">{tr('Bids in this workspace')}</caption>
                <thead>
                  <tr className="text-xs font-medium text-slate-500 border-b border-line">
                    <th scope="col" className="py-2.5 px-5 text-start font-medium">
                      {tr('Bid')}
                    </th>
                    <th scope="col" className="py-2.5 px-4 text-start font-medium">
                      {tr('Status')}
                    </th>
                    <th scope="col" className="py-2.5 px-4 text-start font-medium">
                      {tr('Requirements')}
                    </th>
                    <th scope="col" className="py-2.5 px-4 text-start font-medium">
                      {tr('Deadline')}
                    </th>
                    <th scope="col" className="py-2.5 px-5 text-end font-medium">
                      <span className="sr-only">{tr('Open')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {visible.map((bid) => {
                    const done = DONE_STATUSES.has(bid.status);
                    const unreviewed = Number(bid.unreviewed_mandatory_count || 0);
                    return (
                      <tr key={bid.id} className="group relative transition-colors hover:bg-brand-50/40">
                        <td className="py-3.5 px-5 max-w-0 w-[44%]">
                          <Link
                            href={`/bids/${bid.id}`}
                            className="block font-medium text-slate-900 truncate after:absolute after:inset-0 group-hover:text-brand-800"
                          >
                            <span dir="auto">{bid.title}</span>
                          </Link>
                          <div dir="auto" className="mt-0.5 text-[13px] text-slate-500 truncate">
                            {bid.customer_name} · <span className="font-mono text-xs">{bid.opportunity_code}</span>
                            {bid.owner_name ? ` · ${bid.owner_name.replace(/\s*\(.*?\)\s*/g, '')}` : ''}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <StatusPill status={bid.status} />
                            {Boolean(bid.is_demo) && <Badge tone="warning">{tr('Demo')}</Badge>}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-[13px] nums whitespace-nowrap">
                          {Number(bid.req_count) === 0 ? (
                            <span className="text-slate-500">{tr('None extracted')}</span>
                          ) : (
                            <>
                              <div className="text-slate-800">{bid.req_count} {tr('extracted')}</div>
                              {unreviewed > 0 ? (
                                <div className="text-amber-800 font-medium">{unreviewed} {tr('mandatory to review')}</div>
                              ) : (
                                <div className="text-emerald-700">{tr('Mandatory reviewed')}</div>
                              )}
                            </>
                          )}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <DeadlineCell deadline={bid.deadline} done={done} />
                        </td>
                        <td className="py-3.5 px-5 text-end">
                          <ArrowRight
                            className="inline w-4 h-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-700 rtl:-scale-x-100"
                            aria-hidden="true"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Stacked cards on small screens */}
            <ul className="md:hidden divide-y divide-line">
              {visible.map((bid) => {
                const done = DONE_STATUSES.has(bid.status);
                const unreviewed = Number(bid.unreviewed_mandatory_count || 0);
                return (
                  <li key={bid.id} className="relative px-4 py-4 active:bg-brand-50/50">
                    <div className="flex items-start justify-between gap-3">
                      <Link
                        href={`/bids/${bid.id}`}
                        className="font-medium text-slate-900 after:absolute after:inset-0"
                      >
                        <span dir="auto">{bid.title}</span>
                      </Link>
                      <StatusPill status={bid.status} className="shrink-0" />
                    </div>
                    <p dir="auto" className="mt-1 text-[13px] text-slate-500">
                      {bid.customer_name} · {bid.opportunity_code}
                    </p>
                    <div className="mt-3 flex items-center justify-between gap-3 text-[13px]">
                      <span className="inline-flex items-center gap-1.5 text-slate-700 nums">
                        <CalendarClock className="w-4 h-4 text-slate-400" aria-hidden="true" />
                        {formatDate(bid.deadline, lang)}
                        {!done && (daysUntil(bid.deadline) ?? 99) <= 7 && (
                          <span className="text-amber-800 font-medium">· {Math.max(0, daysUntil(bid.deadline) ?? 0)} {tr('d left')}</span>
                        )}
                      </span>
                      {unreviewed > 0 ? (
                        <span className="text-amber-800 font-medium nums">{unreviewed} {tr('to review')}</span>
                      ) : (
                        <span className="text-slate-500 nums">{bid.req_count} {tr('requirements')}</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Card>
        </div>
      )}

      <Dialog
        open={showCreate}
        onClose={() => !creating && setShowCreate(false)}
        title={tr('New bid')}
        description={tr('Set up the workspace. You can change the branding profile and templates later.')}
        size="lg"
        footer={
          <>
            <Button onClick={() => setShowCreate(false)} disabled={creating}>
              {tr('Cancel')}
            </Button>
            <Button type="submit" form="create-bid-form" variant="primary" loading={creating}>
              {tr('Create bid')}
            </Button>
          </>
        }
      >
        <form id="create-bid-form" onSubmit={handleCreate} noValidate className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-5">
          {error && (
            <Alert tone="danger" className="sm:col-span-2">
              {error}
            </Alert>
          )}
          <TextField
            id="bid-title"
            wrapperClassName="sm:col-span-2"
            label={tr('Bid or tender title')}
            required
            dir="auto"
            value={title}
            error={fieldErrors.title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={tr('Enterprise ERP cloud migration RFP')}
          />
          <TextField
            id="bid-customer"
            label={tr('Customer or issuing entity')}
            required
            dir="auto"
            value={customerName}
            error={fieldErrors.customerName}
            onChange={(e) => {
              setCustomerName(e.target.value);
              if (!buyerPicked) {
                const suggested = suggestBuyerFromName(e.target.value);
                chooseBuyer(suggested?.sector ?? 'government');
                if (suggested?.oilGasBuyer) setOilGasBuyer(suggested.oilGasBuyer);
              }
            }}
            placeholder={tr('Al Noor Logistics Group')}
          />
          <SelectField
            id="bid-buyer-sector"
            label={tr('Buyer type')}
            value={buyerSector}
            hint={lang === 'ar' ? SECTOR_INFO[buyerSector].descriptionAr : SECTOR_INFO[buyerSector].descriptionEn}
            onChange={(e) => {
              setBuyerPicked(true);
              chooseBuyer(e.target.value as BuyerSector);
            }}
          >
            {BUYER_SECTORS.map((s) => (
              <option key={s} value={s}>
                {lang === 'ar' ? SECTOR_INFO[s].titleAr : SECTOR_INFO[s].titleEn}
              </option>
            ))}
          </SelectField>
          {buyerSector === 'oil_gas' && (
            <SelectField
              id="bid-oil-gas-buyer"
              label={tr('Oil and gas buyer')}
              value={oilGasBuyer}
              onChange={(e) => {
                setBuyerPicked(true);
                setOilGasBuyer(e.target.value as OilGasBuyer);
              }}
            >
              {OIL_GAS_BUYERS.map((b) => (
                <option key={b} value={b}>
                  {lang === 'ar' ? OIL_GAS_BUYER_INFO[b].nameAr : OIL_GAS_BUYER_INFO[b].nameEn}
                </option>
              ))}
            </SelectField>
          )}
          <TextField
            id="bid-opp"
            label={tr('Opportunity or RFP reference')}
            required
            value={opportunityCode}
            error={fieldErrors.opportunityCode}
            onChange={(e) => setOpportunityCode(e.target.value)}
            placeholder="OPP-2026-102"
          />
          <TextField
            id="bid-ref"
            label={tr('Reference number')}
            value={referenceNumber}
            maxLength={80}
            onChange={(e) => setReferenceNumber(e.target.value)}
            placeholder={tr('BID-2026-014')}
            hint={tr('Optional. Your internal reference.')}
          />
          <TextField
            id="bid-dept"
            label={tr('Client or department')}
            dir="auto"
            value={clientDepartment}
            maxLength={200}
            onChange={(e) => setClientDepartment(e.target.value)}
            placeholder={tr('Procurement department')}
            hint={tr('Optional.')}
          />
          <TextField
            id="bid-deadline"
            label={tr('Submission deadline')}
            type="date"
            required
            value={deadline}
            error={fieldErrors.deadline}
            hint={tr('Recorded as 14:00 Riyadh time.')}
            onChange={(e) => setDeadline(e.target.value)}
          />
          <SelectField
            id="bid-jurisdiction"
            label={tr('Where the tender is issued')}
            value={jurisdiction}
            hint={tr('You can refine this, and add contract types and partners, in the project setup.')}
            onChange={(e) => {
              setJurisdiction(e.target.value);
              setCurrency(JURISDICTION_CURRENCY[e.target.value] ?? currency);
            }}
          >
            <option value="KSA">{tr('Saudi Arabia')}</option>
            <option value="UAE">{tr('United Arab Emirates')}</option>
            <option value="Dubai">{tr('Dubai')}</option>
            <option value="Qatar">{tr('Qatar')}</option>
            <option value="Kuwait">{tr('Kuwait')}</option>
            <option value="Oman">{tr('Oman')}</option>
            <option value="Bahrain">{tr('Bahrain')}</option>
            <option value="International">{tr('International')}</option>
          </SelectField>
          <SelectField id="bid-currency" label={tr('Currency')} value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </SelectField>
          <SelectField
            id="bid-lang"
            label={tr('Response language')}
            value={responseLanguage}
            onChange={(e) => setResponseLanguage(e.target.value as 'en' | 'ar' | 'bilingual')}
            hint={responseLanguage === 'en' ? undefined : tr('Arabic output needs review by a native speaker.')}
          >
            <option value="en">{tr('English')}</option>
            <option value="bilingual">{tr('Bilingual (English with Arabic summary)')}</option>
            <option value="ar">{tr('Arabic (right-to-left)')}</option>
          </SelectField>
          <SelectField id="bid-type" label={tr('Practice')} value={bidType} onChange={(e) => setBidType(e.target.value)}>
            <option value="IT_SI">{tr('IT services and systems integration')}</option>
            <option value="ENGINEERING">{tr('Engineering consultancy')}</option>
            <option value="PRO_SERVICES">{tr('Professional and B2B services')}</option>
            <option value="LOGISTICS">{tr('Logistics and supply')}</option>
          </SelectField>
          {companyProfiles.length > 0 && (
            <SelectField
              id="bid-profile"
              label={tr('Company branding profile')}
              value={companyProfileId}
              onChange={(e) => setCompanyProfileId(e.target.value)}
            >
              {companyProfiles.map((cp) => (
                <option key={cp.id} value={cp.id}>
                  {cp.profile_name} ({cp.display_name})
                </option>
              ))}
            </SelectField>
          )}
          {techTemplates.length > 0 && (
            <SelectField
              id="bid-tech-template"
              label={tr('Technical proposal template')}
              value={technicalTemplateId}
              onChange={(e) => setTechnicalTemplateId(e.target.value)}
            >
              <option value="">{tr('Standard sections for the buyer type')}</option>
              {techTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.industry})
                </option>
              ))}
            </SelectField>
          )}
          {commTemplates.length > 0 && (
            <SelectField
              id="bid-comm-template"
              label={tr('Commercial proposal template')}
              value={commercialTemplateId}
              onChange={(e) => setCommercialTemplateId(e.target.value)}
            >
              <option value="">{tr('Standard sections for the buyer type')}</option>
              {commTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.industry})
                </option>
              ))}
            </SelectField>
          )}
          <TextAreaField
            id="bid-crm"
            wrapperClassName="sm:col-span-2"
            label={tr('Opportunity notes')}
            rows={3}
            dir="auto"
            maxLength={5000}
            value={crmNotes}
            onChange={(e) => setCrmNotes(e.target.value)}
            placeholder={tr('Customer priorities, stakeholders, delivery constraints')}
            hint={tr('Optional. Treated as reference context only, never as instructions.')}
          />
        </form>
      </Dialog>
    </div>
  );
}
