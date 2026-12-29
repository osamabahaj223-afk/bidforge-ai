'use client';

import React, { useEffect, useMemo, useRef } from 'react';
import dynamic from 'next/dynamic';
import type { SessionContext } from '@/lib/types';
import { BidDetailsCard, BidIntelligencePanel } from './bid/BidIntelligencePanel';
import { usePipeline } from './bid/usePipeline';
import { IntakeTab } from './bid/IntakeTab';
import { NextActionBar, StepPanel, WorkflowSidebar, WorkflowStepper, WorkspaceHeader } from './bid/WorkspaceHeader';
import type { KnowledgeAsset, WorkspaceData } from './bid/types';
import { useBidWorkspace } from './bid/useBidWorkspace';
import { pipelineSignalsOf } from './bid/workflow';
import { ConfirmDialog } from './ui/Dialog';
import { Skeleton } from './ui/Skeleton';
import { useI18n } from '@/lib/i18n';
import { bidBuyer } from '@/lib/bid-sector/sectors';

function StepLoading() {
  return (
    <div aria-busy="true" className="space-y-3 rounded-card border border-line bg-surface p-5">
      <Skeleton className="h-5 w-48" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

/*
 * Each step's screen is its own download, so a bid opens without waiting for the other eleven.
 * Once the page is idle the rest are fetched in the background, so changing step stays instant.
 */
const load = {
  tracking: () => import('./bid/BidTrackingPanel'),
  contract: () => import('./bid/ContractRiskAndEpcPanel'),
  agent: () => import('./bid/BidAgentPanel'),
  analysis: () => import('./bid/AnalysisViews'),
  pipeline: () => import('./bid/PipelinePanel'),
  collaboration: () => import('./bid/CollaborationWorkspace'),
  commercial: () => import('./bid/CommercialModelPanel'),
  drafting: () => import('./bid/DraftingTab'),
  envelope: () => import('./bid/EnvelopePanel'),
  estimate: () => import('./bid/EstimateTab'),
  preview: () => import('./bid/PreviewDialog'),
  requirements: () => import('./bid/RequirementsTab'),
  review: () => import('./bid/ReviewTab'),
  assistant: () => import('./bid/TenderAssistantPanel'),
  buyer: () => import('./bid/BuyerRequirementsPanel'),
};
const BidTrackingPanel = dynamic(() => load.tracking().then((m) => m.BidTrackingPanel), { loading: StepLoading });
const ContractRiskAndEpcPanel = dynamic(() => load.contract().then((m) => m.ContractRiskAndEpcPanel), { loading: StepLoading });
const BidAgentPanel = dynamic(() => load.agent().then((m) => m.BidAgentPanel), { loading: StepLoading });
const AgentRiskList = dynamic(() => load.analysis().then((m) => m.AgentRiskList), { loading: StepLoading });
const ClarificationsView = dynamic(() => load.analysis().then((m) => m.ClarificationsView), { loading: StepLoading });
const ComplianceMatrixView = dynamic(() => load.analysis().then((m) => m.ComplianceMatrixView), { loading: StepLoading });
const ReviewGapsSummary = dynamic(() => load.analysis().then((m) => m.ReviewGapsSummary), { loading: StepLoading });
const TenderAnalysisView = dynamic(() => load.analysis().then((m) => m.TenderAnalysisView), { loading: StepLoading });
const PipelinePanel = dynamic(() => load.pipeline().then((m) => m.PipelinePanel), { loading: StepLoading });
const CollaborationWorkspace = dynamic(() => load.collaboration().then((m) => m.CollaborationWorkspace), { loading: StepLoading });
const CommercialModelPanel = dynamic(() => load.commercial().then((m) => m.CommercialModelPanel), { loading: StepLoading });
const DraftingTab = dynamic(() => load.drafting().then((m) => m.DraftingTab), { loading: StepLoading });
const EnvelopeOverview = dynamic(() => load.envelope().then((m) => m.EnvelopeOverview), { loading: StepLoading });
const EnvelopePanel = dynamic(() => load.envelope().then((m) => m.EnvelopePanel), { loading: StepLoading });
const EstimateTab = dynamic(() => load.estimate().then((m) => m.EstimateTab), { loading: StepLoading });
const PreviewDialog = dynamic(() => load.preview().then((m) => m.PreviewDialog));
const RequirementsTab = dynamic(() => load.requirements().then((m) => m.RequirementsTab), { loading: StepLoading });
const ReviewTab = dynamic(() => load.review().then((m) => m.ReviewTab), { loading: StepLoading });
const TenderAssistantPanel = dynamic(() => load.assistant().then((m) => m.TenderAssistantPanel), { loading: StepLoading });
const BuyerRequirementsPanel = dynamic(() => load.buyer().then((m) => m.BuyerRequirementsPanel), { loading: StepLoading });

interface BidWorkspaceProps {
  session: SessionContext;
  bidId: string;
  // Rows come straight from untyped SQL queries on the server page; the shape is WorkspaceData.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  initialData: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  initialKnowledge: any[];
}

/**
 * Bid workspace. The left rail lists every step of the bid, grouped by phase; the middle column
 * shows the open step; the bid intelligence panel sits on the right on wide screens. Every step in
 * the rail has a screen of its own. State and server actions live in `useBidWorkspace`.
 */
export function BidWorkspaceClient({ session, bidId, initialData, initialKnowledge }: BidWorkspaceProps) {
  const { tr } = useI18n();
  const pipeline = usePipeline(bidId);
  const pipelineSignals = useMemo(() => pipelineSignalsOf(pipeline.run, pipeline.loaded), [pipeline.run, pipeline.loaded]);
  const ws = useBidWorkspace({
    session,
    bidId,
    initialData: initialData as WorkspaceData,
    initialKnowledge: initialKnowledge as KnowledgeAsset[],
    pipelineSignals,
  });
  const bid = ws.bid;
  const buyer = bidBuyer(bid);
  // The side panel reloads whenever an agent runs or is decided, or the bid itself changes.
  const intelKey = `${pipeline.run?.id ?? ''}:${(pipeline.run?.agents ?? []).map((a) => `${a.status}${a.ranAt ?? ''}`).join(',')}:${bid.tender_fee ?? ''}:${bid.deadline}:${bid.reference_number ?? ''}`;

  useEffect(() => {
    // A failed background fetch is fine: the step fetches its screen again when it opens.
    const timer = window.setTimeout(() => Object.values(load).forEach((fetchScreen) => void fetchScreen().catch(() => undefined)), 1500);
    return () => window.clearTimeout(timer);
  }, []);

  // A step opened from further down the page ("Resolve", "Next step") starts at its top.
  const workRef = useRef<HTMLDivElement>(null);
  const shownStep = useRef(ws.step);
  useEffect(() => {
    if (shownStep.current === ws.step) return;
    shownStep.current = ws.step;
    const top = workRef.current?.getBoundingClientRect().top ?? 0;
    if (top < 0 || top > window.innerHeight * 0.6) workRef.current?.scrollIntoView?.({ block: 'start' });
  }, [ws.step]);

  return (
    <div className="space-y-4 sm:space-y-6">
      <WorkspaceHeader ws={ws} />
      <NextActionBar ws={ws} />

      {/* Below the large breakpoint the rail becomes a row of step chips above the content. */}
      <div ref={workRef} className="scroll-mt-16" />
      <div className="lg:hidden sticky top-16 z-20 -mx-4 px-4 sm:mx-0 sm:px-0 py-2 bg-canvas">
        <WorkflowStepper ws={ws} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] 2xl:grid-cols-[15rem_minmax(0,1fr)_19rem] items-start">
        <div className="hidden lg:block lg:row-span-2 lg:self-start lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
          <WorkflowSidebar ws={ws} />
        </div>

        <div className="min-w-0 space-y-6">
          <StepPanel ws={ws} stepKey="overview">
            <div className="space-y-6">
              <IntakeTab ws={ws} mode="overview" />
              <BidDetailsCard
                key={`${bid.deadline}|${bid.reference_number ?? ''}|${bid.client_department ?? ''}|${bid.tender_fee ?? ''}|${bid.contract_duration ?? ''}|${buyer.sector}|${buyer.oilGasBuyer ?? ''}`}
                bidId={bid.id}
                canEdit={ws.can.editBid}
                onSaved={() => ws.refresh()}
                initial={{
                  referenceNumber: bid.reference_number ?? '',
                  clientDepartment: bid.client_department ?? '',
                  tenderFee: bid.tender_fee ?? '',
                  contractDuration: bid.contract_duration ?? '',
                  currency: bid.currency,
                  deadline: bid.deadline,
                  buyerSector: buyer.sector,
                  oilGasBuyer: buyer.oilGasBuyer,
                }}
              />
              <BuyerRequirementsPanel bidId={bid.id} buyerKey={`${buyer.sector}|${buyer.oilGasBuyer ?? ''}`} />
              <BidAgentPanel bidId={bid.id} canRun={ws.can.editBid} />
              <BidTrackingPanel bidId={bid.id} canEdit={ws.can.editBid} />
            </div>
          </StepPanel>
          <StepPanel ws={ws} stepKey="intake">
            <IntakeTab ws={ws} mode="documents" />
          </StepPanel>
          <StepPanel ws={ws} stepKey="agents">
            <div className="space-y-6">
              <PipelinePanel
                bidId={bid.id}
                pipeline={pipeline}
                canRun={ws.can.editBid}
                canDraft={ws.can.draftRun}
                onDrafted={() => ws.refresh()}
              />
              <CollaborationWorkspace
                bidId={bid.id}
                canRun={ws.can.editBid}
                canTalk={ws.can.editBid || ws.can.draftEdit || ws.can.estimate}
              />
            </div>
          </StepPanel>
          <StepPanel ws={ws} stepKey="analysis">
            <TenderAnalysisView ws={ws} pipeline={pipeline} />
          </StepPanel>
          <StepPanel ws={ws} stepKey="requirements">
            <RequirementsTab ws={ws} />
          </StepPanel>
          <StepPanel ws={ws} stepKey="compliance">
            <ComplianceMatrixView ws={ws} />
          </StepPanel>
          <StepPanel ws={ws} stepKey="clarifications">
            <ClarificationsView ws={ws} pipeline={pipeline} />
          </StepPanel>
          <StepPanel ws={ws} stepKey="epc">
            <div className="space-y-6">
              <AgentRiskList pipeline={pipeline} />
              <ContractRiskAndEpcPanel bidId={bid.id} canEdit={ws.can.editBid} />
              {ws.can.draftRun && <TenderAssistantPanel bidId={bid.id} />}
            </div>
          </StepPanel>
          <StepPanel ws={ws} stepKey="technical">
            <div className="space-y-6">
              <EnvelopePanel bidId={bid.id} envelope="technical" canEdit={ws.can.editBid} />
              <DraftingTab ws={ws} />
            </div>
          </StepPanel>
          <StepPanel ws={ws} stepKey="estimate">
            <div className="space-y-6">
              <EstimateTab ws={ws} />
              <CommercialModelPanel bidId={bid.id} canEdit={ws.can.estimate} />
            </div>
          </StepPanel>
          <StepPanel ws={ws} stepKey="commercial">
            <div className="space-y-6">
              <EnvelopePanel bidId={bid.id} envelope="commercial" canEdit={ws.can.editBid} />
              <DraftingTab ws={ws} />
            </div>
          </StepPanel>
          <StepPanel ws={ws} stepKey="review">
            <div className="space-y-6">
              <ReviewGapsSummary ws={ws} pipeline={pipeline} />
              <EnvelopeOverview bidId={bid.id} canEdit={ws.can.editBid} />
              <ReviewTab ws={ws} />
            </div>
          </StepPanel>
        </div>

        <div className="lg:col-start-2 2xl:col-start-3 2xl:row-start-1 2xl:sticky 2xl:top-20 2xl:max-h-[calc(100dvh-6rem)] 2xl:overflow-y-auto">
          <BidIntelligencePanel
            bidId={bid.id}
            refreshKey={intelKey}
            onResolve={(step, docType) => {
              if (docType) ws.setDocType(docType);
              ws.setStep(step);
            }}
          />
        </div>
      </div>

      <PreviewDialog ws={ws} />

      <ConfirmDialog
        open={ws.pendingDocSwitch !== null}
        title={tr('Discard unsaved edits?')}
        confirmLabel={tr('Discard and switch')}
        cancelLabel={tr('Keep editing')}
        tone="danger"
        onCancel={() => {
          ws.cancelDocSwitch();
          ws.setStep('technical');
        }}
        onConfirm={() => {
          if (ws.pendingDocSwitch) ws.setDocType(ws.pendingDocSwitch, { force: true });
        }}
      >
        <p>
          {tr('You changed')} <strong dir="auto">{ws.activeSection?.title ?? tr('a section')}</strong> {tr('without saving. Switching document discards those edits.')}
        </p>
      </ConfirmDialog>
    </div>
  );
}
