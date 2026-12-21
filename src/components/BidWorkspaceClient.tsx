'use client';

import React, { useMemo } from 'react';
import type { SessionContext } from '@/lib/types';
import { BidTrackingPanel } from './bid/BidTrackingPanel';
import { ContractRiskAndEpcPanel } from './bid/ContractRiskAndEpcPanel';
import { BidAgentPanel } from './bid/BidAgentPanel';
import { AgentRiskList, ClarificationsView, ComplianceMatrixView, ReviewGapsSummary, TenderAnalysisView } from './bid/AnalysisViews';
import { BidDetailsCard, BidIntelligencePanel } from './bid/BidIntelligencePanel';
import { PipelinePanel } from './bid/PipelinePanel';
import { CollaborationWorkspace } from './bid/CollaborationWorkspace';
import { CommercialModelPanel } from './bid/CommercialModelPanel';
import { usePipeline } from './bid/usePipeline';
import { DraftingTab } from './bid/DraftingTab';
import { EnvelopeOverview, EnvelopePanel } from './bid/EnvelopePanel';
import { EstimateTab } from './bid/EstimateTab';
import { IntakeTab } from './bid/IntakeTab';
import { PreviewDialog } from './bid/PreviewDialog';
import { RequirementsTab } from './bid/RequirementsTab';
import { ReviewTab } from './bid/ReviewTab';
import { TenderAssistantPanel } from './bid/TenderAssistantPanel';
import { NextActionBar, StepPanel, WorkflowSidebar, WorkflowStepper, WorkspaceHeader } from './bid/WorkspaceHeader';
import type { KnowledgeAsset, WorkspaceData } from './bid/types';
import { useBidWorkspace } from './bid/useBidWorkspace';
import { pipelineSignalsOf } from './bid/workflow';
import { ConfirmDialog } from './ui/Dialog';
import { useI18n } from '@/lib/i18n';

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
  // The side panel reloads whenever an agent runs or is decided, or the bid itself changes.
  const intelKey = `${pipeline.run?.id ?? ''}:${(pipeline.run?.agents ?? []).map((a) => `${a.status}${a.ranAt ?? ''}`).join(',')}:${bid.tender_fee ?? ''}:${bid.deadline}:${bid.reference_number ?? ''}`;

  return (
    <div className="space-y-6">
      <WorkspaceHeader ws={ws} />
      <NextActionBar ws={ws} />

      {/* Below the large breakpoint the rail becomes a row of step chips above the content. */}
      <div className="lg:hidden">
        <WorkflowStepper ws={ws} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] 2xl:grid-cols-[15rem_minmax(0,1fr)_19rem] items-start">
        <div className="hidden lg:block lg:row-span-2 lg:self-start lg:sticky lg:top-4">
          <WorkflowSidebar ws={ws} />
        </div>

        <div className="min-w-0 space-y-6">
          <StepPanel ws={ws} stepKey="overview">
            <div className="space-y-6">
              <IntakeTab ws={ws} mode="overview" />
              <BidDetailsCard
                key={`${bid.reference_number ?? ''}|${bid.client_department ?? ''}|${bid.tender_fee ?? ''}|${bid.contract_duration ?? ''}`}
                bidId={bid.id}
                canEdit={ws.can.editBid}
                onSaved={() => ws.refresh()}
                initial={{
                  referenceNumber: bid.reference_number ?? '',
                  clientDepartment: bid.client_department ?? '',
                  tenderFee: bid.tender_fee ?? '',
                  contractDuration: bid.contract_duration ?? '',
                  currency: bid.currency,
                }}
              />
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

        <div className="lg:col-start-2 2xl:col-start-3 2xl:row-start-1 2xl:sticky 2xl:top-4">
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
