'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Gauge, RefreshCw } from 'lucide-react';
import { Badge, type Tone } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { formatDateTime, readJson } from '../ui/cx';
import type { BidWorkspace } from './useBidWorkspace';
import { STAGE_LABEL } from './types';
import { useI18n } from '@/lib/i18n';
import type { FixStep, Indicator, IndicatorKey, IndicatorStatus, OverallStatus, ReadinessReport } from '@/lib/readiness/indicators';

const TITLE: Record<IndicatorKey, string> = {
  requirement_coverage: 'Requirement coverage',
  evidence_traceability: 'Evidence traceability',
  mandatory_compliance: 'Mandatory compliance',
  boq_reconciliation: 'BOQ reconciliation',
  pricing_validation: 'Pricing validation',
  technical_commercial_consistency: 'Technical and commercial consistency',
  legal_risk: 'Legal risk assessment',
  document_quality: 'Document quality',
  language_consistency: 'Arabic and English consistency',
  submission_completeness: 'Submission completeness',
  human_approval: 'Final human approval',
};

const STATUS: Record<IndicatorStatus, { label: string; tone: Tone }> = {
  pass: { label: 'Passed', tone: 'success' },
  fail: { label: 'Not passed', tone: 'danger' },
  attention: { label: 'Needs a person', tone: 'warning' },
  not_applicable: { label: 'Not applicable', tone: 'neutral' },
};

const OVERALL: Record<OverallStatus, { label: string; tone: Tone; text: string }> = {
  ready: { label: 'Ready', tone: 'success', text: 'Every check passed and the final approvals are recorded.' },
  needs_attention: {
    label: 'Ready once checked',
    tone: 'warning',
    text: 'No critical check failed. Someone should look at the items marked for a person before submission.',
  },
  not_ready: { label: 'Not ready', tone: 'danger', text: 'At least one critical check failed, so the bid cannot be marked ready.' },
};

const STEP_FOR: Record<FixStep, { step: Parameters<BidWorkspace['setStep']>[0]; doc?: 'technical' | 'commercial' }> = {
  requirements: { step: 'requirements' },
  compliance: { step: 'compliance' },
  estimate: { step: 'estimate' },
  technical: { step: 'technical', doc: 'technical' },
  commercial: { step: 'commercial', doc: 'commercial' },
  agents: { step: 'agents' },
  epc: { step: 'epc' },
  review: { step: 'review' },
  overview: { step: 'overview' },
};

/**
 * The final proposal readiness dashboard (Part 15). Each check is worked out on the server from the bid
 * as it is now; a failed critical check keeps the bid from the ready status. Targets, not claims.
 */
export function ReadinessDashboard({ ws }: { ws: BidWorkspace }) {
  const { tr, lang } = useI18n();
  const [report, setReport] = useState<(ReadinessReport & { checkedAt: string }) | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/bids/${ws.bidId}/readiness`);
      if (!res.ok) {
        setFailed(true);
        return;
      }
      setReport((await readJson(res)) as unknown as ReadinessReport & { checkedAt: string });
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [ws.bidId]);

  useEffect(() => {
    void load();
  }, [load, ws.data]);

  const go = (i: Indicator) => {
    const target = STEP_FOR[i.fixStep];
    if (target.step === 'review') {
      document.getElementById('approvals-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (target.doc) ws.setDocType(target.doc);
    ws.setStep(target.step);
  };

  const itemLabel = (i: Indicator, item: string) => {
    if (i.key !== 'human_approval') return item;
    const [doc, stage = ''] = item.split(':');
    return `${tr(doc === 'commercial' ? 'Commercial' : 'Technical')}: ${tr(STAGE_LABEL[stage] ?? stage)}`;
  };

  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<Gauge className="w-4 h-4" aria-hidden="true" />}
        title={tr('Proposal readiness')}
        description={tr('Ten checks and the final approval, worked out from the bid as it is now. These are targets, not a claim of compliance.')}
        actions={
          <Button size="sm" variant="secondary" onClick={() => void load()} loading={loading} icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}>
            {tr('Check again')}
          </Button>
        }
      />
      {failed && !report && <p className="text-sm text-red-700">{tr('We couldn’t load the readiness checks.')}</p>}
      {report && (
        <>
          <div className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-slate-50 px-3 py-2.5">
            <Badge tone={OVERALL[report.overall].tone}>{tr(OVERALL[report.overall].label)}</Badge>
            <span className="text-[13px] text-slate-700 flex-1 min-w-[12rem]">{tr(OVERALL[report.overall].text)}</span>
            <span className="text-xs text-slate-500 nums">{tr('{0}% of the checks that apply passed', report.score)}</span>
          </div>
          <ul className="divide-y divide-line">
            {report.indicators.map((i) => (
              <li key={i.key} className="py-2.5 flex items-start gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-medium text-slate-800">{tr(TITLE[i.key])}</span>
                    <Badge tone={STATUS[i.status].tone}>{tr(STATUS[i.status].label)}</Badge>
                    {i.total !== null && i.done !== null && (
                      <span className="text-xs text-slate-500 nums">{tr('{0} of {1}', i.done, i.total)}</span>
                    )}
                  </div>
                  {i.messages.map((m, n) => (
                    <p key={n} className="text-xs text-slate-600">
                      {tr(m.key, ...(m.args ?? []))}
                    </p>
                  ))}
                  {i.items.length > 0 && (
                    <p className="text-[11px] text-slate-500" dir="auto">
                      {i.items.map((it) => itemLabel(i, it)).join(' · ')}
                    </p>
                  )}
                </div>
                {i.status === 'fail' || i.status === 'attention' ? (
                  <Button variant="link" className="shrink-0" onClick={() => go(i)}>
                    {tr('Open')}
                    <ArrowRight className="w-3.5 h-3.5 rtl:-scale-x-100" aria-hidden="true" />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-slate-500">{tr('Checked {0}', formatDateTime(report.checkedAt, lang === 'ar' ? 'ar' : 'en'))}</p>
        </>
      )}
    </Card>
  );
}
