'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { FileSearch, RefreshCw } from 'lucide-react';
import type {
  ReportFieldKey,
  ReportListItem,
  ReportSource,
  TenderIntelligenceReport,
} from '@/lib/tender-intelligence/report';
import { REPORT_FIELD_ORDER } from '@/lib/tender-intelligence/report';
import { useI18n, type TrFunction } from '@/lib/i18n';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { apiErrorText, formatDateTime, readJson } from '../ui/cx';
import { useToast } from '../ui/Toast';

interface StoredReport {
  id: string;
  version: number;
  createdAt: string;
  report: TenderIntelligenceReport;
}

const FIELD_LABEL: Record<ReportFieldKey, string> = {
  tenderTitle: 'Tender title',
  tenderReference: 'Tender reference',
  client: 'Client',
  jurisdiction: 'Jurisdiction',
  industry: 'Industry',
  procurementType: 'Procurement type',
  contractDuration: 'Contract duration',
  scopeOfWork: 'Scope of work',
  submissionDeadline: 'Submission deadline',
  clarificationDeadline: 'Clarification deadline',
  openingDate: 'Opening date',
  submissionPlatform: 'Submission platform',
  language: 'Language',
  currency: 'Currency',
  evaluationMethodology: 'Evaluation method',
  submissionStructure: 'Submission structure',
  bidBond: 'Bid bond',
  performanceBond: 'Performance bond',
  offerValidity: 'Offer validity',
};

/** Words the reader returns as codes; everything else is shown as read from the tender. */
const VALUE_LABEL: Record<string, string> = {
  saudi: 'Saudi Arabia',
  international: 'International',
  two_envelope: 'Two envelopes (technical and financial)',
  single: 'One envelope',
  arabic: 'Arabic',
  english: 'English',
  bilingual: 'Arabic and English',
  it: 'IT and technology',
  cybersecurity: 'Cybersecurity',
  manpower: 'Manpower and staff augmentation',
  epc_construction: 'EPC and construction',
  managed_services: 'Managed services',
  software: 'Software',
  consulting: 'Consulting',
  engineering: 'Engineering',
  framework_agreement: 'Framework agreement',
  two_stage: 'Two-stage tender',
  limited: 'Limited tender',
  direct_purchase: 'Direct purchase',
  reverse_auction: 'Reverse auction',
  rfq: 'Request for quotation',
  open: 'Open tender',
};

function displayValue(key: ReportFieldKey, value: string | null, tr: TrFunction): string {
  if (!value) return '';
  if (key === 'jurisdiction') {
    const [framework, country] = value.split(':');
    return country ? `${tr(VALUE_LABEL[framework!] ?? framework!)} (${country})` : tr(VALUE_LABEL[framework!] ?? framework!);
  }
  const label = VALUE_LABEL[value];
  return label ? tr(label) : value;
}

function SourceRef({ source }: { source: ReportSource }) {
  const { tr } = useI18n();
  return (
    <span dir="auto" className="text-xs text-slate-500" title={source.excerpt}>
      {source.fileName}
      {tr(', page')} {source.page}
    </span>
  );
}

function ItemList({ title, items }: { title: string; items: ReportListItem[] }) {
  const { tr } = useI18n();
  if (items.length === 0) return null;
  return (
    <section className="space-y-1.5">
      <h3 className="text-[13px] font-semibold text-slate-700">{title}</h3>
      <ul className="space-y-1.5">
        {items.map((item, i) => (
          <li key={i} className="text-[13px] text-slate-800">
            <p dir="auto" className="leading-relaxed">
              {item.text}
            </p>
            <SourceRef source={item.source} />
          </li>
        ))}
      </ul>
      {items.length >= 10 && <p className="text-xs text-slate-500">{tr('Only the first lines found are shown.')}</p>}
    </section>
  );
}

export function TenderIntelligenceReportCard({ bidId, canGenerate }: { bidId: string; canGenerate: boolean }) {
  const { tr, lang } = useI18n();
  const toast = useToast();
  const [stored, setStored] = useState<StoredReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/bids/${bidId}/intelligence/report`);
    const out = await readJson(res);
    if (res.ok) setStored((out.report as StoredReport | null) ?? null);
    setLoading(false);
  }, [bidId]);

  useEffect(() => {
    void load();
  }, [load]);

  const generate = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/intelligence/report`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      const out = await readJson(res);
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t build the tender intelligence report.')));
        return;
      }
      setStored(out.report as StoredReport);
    } finally {
      setBusy(false);
    }
  };

  const report = stored?.report;

  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<FileSearch className="w-4 h-4" aria-hidden="true" />}
        title={tr('Tender intelligence report')}
        description={tr('Read from the current tender files only. Each value shows the file and page it came from; nothing is guessed.')}
        actions={
          canGenerate ? (
            <Button size="sm" onClick={generate} loading={busy} icon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}>
              {report ? tr('Read the files again') : tr('Build the report')}
            </Button>
          ) : undefined
        }
      />

      {loading ? null : !report ? (
        <EmptyState
          compact
          icon={<FileSearch className="w-5 h-5" aria-hidden="true" />}
          title={tr('No report yet')}
          description={tr('Upload the tender files, then build the report.')}
        />
      ) : (
        <div className="space-y-5">
          <p className="text-xs text-slate-500 nums">
            {tr('Version {0}', stored!.version)} · {formatDateTime(stored!.createdAt, lang)}
          </p>

          {report.jurisdiction.needsConfirmation && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-950">
              {report.jurisdiction.framework === 'unknown'
                ? tr('The files do not say clearly which country’s rules apply. Choose the jurisdiction on the bid before any rules are used.')
                : tr('The files point to {0}, but not clearly. Confirm the jurisdiction on the bid before any rules are used.', tr(VALUE_LABEL[report.jurisdiction.framework] ?? report.jurisdiction.framework))}
              {report.jurisdiction.internationalSignals.length > 0 &&
                ` ${tr('International signals found: {0}.', report.jurisdiction.internationalSignals.join(', '))}`}
            </p>
          )}

          <dl className="divide-y divide-line">
            {REPORT_FIELD_ORDER.map((key) => {
              const f = report.fields[key];
              return (
                <div key={key} className="grid grid-cols-1 gap-1 py-2 sm:grid-cols-[12rem_minmax(0,1fr)]">
                  <dt className="text-xs font-medium text-slate-600">{tr(FIELD_LABEL[key])}</dt>
                  <dd className="space-y-0.5 min-w-0">
                    {f.status === 'not_found' ? (
                      <Badge tone="warning">{tr('Not found in the files')}</Badge>
                    ) : (
                      <>
                        <p dir="auto" className="text-[13px] text-slate-900 break-words">
                          {displayValue(key, f.value, tr)}
                          {f.status === 'from_bid' && (
                            <span className="ms-2">
                              <Badge>{tr('Saved on the bid')}</Badge>
                            </span>
                          )}
                          {f.status === 'found' && f.confidence === 'low' && (
                            <span className="ms-2">
                              <Badge tone="warning">{tr('Check this')}</Badge>
                            </span>
                          )}
                        </p>
                        {f.sources.slice(0, 2).map((s, i) => (
                          <div key={i}>
                            <SourceRef source={s} />
                          </div>
                        ))}
                      </>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>

          <section className="space-y-1">
            <h3 className="text-[13px] font-semibold text-slate-700">{tr('Requirements')}</h3>
            <p className="text-[13px] text-slate-800 nums">
              {tr(
                '{0} in total, {1} mandatory: {2} technical, {3} commercial, {4} legal, {5} administrative.',
                report.requirements.total,
                report.requirements.mandatory,
                report.requirements.byType.technical,
                report.requirements.byType.commercial,
                report.requirements.byType.legal,
                report.requirements.byType.administrative
              )}
            </p>
            {report.requirements.unreviewedMandatory > 0 && (
              <p className="text-xs text-amber-800 nums">
                {tr('{0} mandatory requirements are not reviewed yet.', report.requirements.unreviewedMandatory)}
              </p>
            )}
          </section>

          <ItemList title={tr('Mandatory documents mentioned')} items={report.mandatoryDocuments} />
          <ItemList title={tr('Eligibility and qualification')} items={report.eligibility} />
          <ItemList title={tr('Technical points to price and staff')} items={report.technicalHighlights} />
          <ItemList title={tr('Commercial terms')} items={report.commercialHighlights} />
          <ItemList title={tr('Contract conditions')} items={report.contractualConditions} />

          {report.risks.length > 0 && (
            <section className="space-y-1.5">
              <h3 className="text-[13px] font-semibold text-slate-700">{tr('Risks')}</h3>
              <ul className="space-y-1">
                {report.risks.map((r, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-2 text-[13px] text-slate-800">
                    <Badge tone={r.level === 'medium' ? 'warning' : 'danger'}>{tr(r.level)}</Badge>
                    <span dir="auto">{r.text}</span>
                    {r.source && <SourceRef source={r.source} />}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {report.missingInformation.length > 0 && (
            <section className="space-y-1">
              <h3 className="text-[13px] font-semibold text-slate-700">{tr('Missing information')}</h3>
              <p className="text-[13px] text-slate-800">
                {report.missingInformation.map((k) => tr(FIELD_LABEL[k])).join(lang === 'ar' ? '، ' : ', ')}
              </p>
              <p className="text-xs text-slate-500">{tr('Ask the client in a clarification, or enter the value on the bid if you know it.')}</p>
            </section>
          )}
        </div>
      )}
    </Card>
  );
}
