'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Scale } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { controlClass } from '../ui/FormField';

interface Assessment {
  total_weighted_score: number;
  recommendation: 'bid' | 'conditional_bid' | 'no_bid';
  decision: 'pending' | 'approved_bid' | 'approved_no_bid';
  strategic_fit_score: number;
  technical_capability_score: number;
  commercial_viability_score: number;
  resource_availability_score: number;
  risk_exposure_score: number;
  rationale: string;
}

export function BidNoBidPanel({
  bidId,
  canEdit,
  canApprove,
}: {
  bidId: string;
  canEdit: boolean;
  canApprove: boolean;
}) {
  const { tr } = useI18n();
  const { t } = useI18n();
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [scores, setScores] = useState({
    strategicFitScore: 4,
    technicalCapabilityScore: 4,
    commercialViabilityScore: 4,
    resourceAvailabilityScore: 3,
    riskExposureScore: 3,
  });
  const [rationale, setRationale] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/bids/${bidId}/bid-no-bid`);
      if (!res.ok) return;
      const json = (await res.json()) as { assessment: Assessment | null };
      if (json.assessment) {
        setAssessment(json.assessment);
        setScores({
          strategicFitScore: json.assessment.strategic_fit_score,
          technicalCapabilityScore: json.assessment.technical_capability_score,
          commercialViabilityScore: json.assessment.commercial_viability_score,
          resourceAvailabilityScore: json.assessment.resource_availability_score,
          riskExposureScore: json.assessment.risk_exposure_score,
        });
        setRationale(json.assessment.rationale ?? '');
      }
    } catch {
      // ignore transient error
    }
  }, [bidId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveScore(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/bid-no-bid`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...scores, rationale }),
      });
      if (res.ok) {
        const json = await res.json();
        setAssessment(json.assessment);
      }
    } finally {
      setBusy(false);
    }
  }

  async function decide(decision: 'approved_bid' | 'approved_no_bid') {
    setBusy(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/bid-no-bid`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          rationale: rationale.trim() || `Decision recorded: ${decision}`,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        setAssessment(json.assessment);
      }
    } finally {
      setBusy(false);
    }
  }

  const criteria: Array<{ key: keyof typeof scores; label: string }> = [
    { key: 'strategicFitScore', label: tr('Strategic Fit (1-5)') },
    { key: 'technicalCapabilityScore', label: tr('Technical Capability (1-5)') },
    { key: 'commercialViabilityScore', label: tr('Commercial Viability (1-5)') },
    { key: 'resourceAvailabilityScore', label: tr('Resource Availability (1-5)') },
    { key: 'riskExposureScore', label: tr('Risk Manageability (1-5)') },
  ];

  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<Scale className="w-4 h-4" aria-hidden="true" />}
        title={t.phase2.bidNoBidTitle}
        description={t.phase2.bidNoBidSubtitle}
        actions={
          assessment ? (
            <div className="flex items-center gap-2">
              <Badge tone={assessment.total_weighted_score >= 70 ? 'success' : assessment.total_weighted_score >= 50 ? 'warning' : 'danger'}>
                {assessment.total_weighted_score}% · {assessment.recommendation.replace(/_/g, ' ')}
              </Badge>
              <Badge tone={assessment.decision === 'approved_bid' ? 'success' : assessment.decision === 'approved_no_bid' ? 'danger' : 'neutral'}>
                {assessment.decision.replace(/_/g, ' ')}
              </Badge>
            </div>
          ) : null
        }
      />

      <form onSubmit={saveScore} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {criteria.map((c) => (
            <div key={c.key}>
              <label className="block text-xs font-medium text-slate-600 mb-1">{c.label}</label>
              <select
                disabled={!canEdit || busy}
                value={scores[c.key]}
                onChange={(e) => setScores((s) => ({ ...s, [c.key]: Number(e.target.value) }))}
                className={`${controlClass} h-8 text-xs`}
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </div>
          ))}
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{tr('Rationale / Conditions')}</label>
          <input
            type="text"
            disabled={!canEdit || busy}
            value={rationale}
            onChange={(e) => setRationale(e.target.value)}
            placeholder={tr('Key risks, customer relationship, or bid conditions…')}
            className={`${controlClass} h-8 text-xs`}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <Button type="submit" size="sm" variant="secondary" loading={busy}>
              {t.phase2.saveScores}
            </Button>
          )}
          {canApprove && assessment && (
            <>
              <Button type="button" size="sm" variant="primary" disabled={busy} onClick={() => void decide('approved_bid')}>
                {t.phase2.approveBid}
              </Button>
              <Button type="button" size="sm" variant="danger" disabled={busy} onClick={() => void decide('approved_no_bid')}>
                {t.phase2.approveNoBid}
              </Button>
            </>
          )}
        </div>
      </form>
    </Card>
  );
}
