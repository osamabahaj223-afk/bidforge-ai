'use client';

import React from 'react';
import type { SessionContext } from '@/lib/types';
import { BidTrackingPanel } from './bid/BidTrackingPanel';
import { ContractRiskAndEpcPanel } from './bid/ContractRiskAndEpcPanel';
import { BidAgentPanel } from './bid/BidAgentPanel';
import { DraftingTab } from './bid/DraftingTab';
import { EnvelopeOverview, EnvelopePanel } from './bid/EnvelopePanel';
import { EstimateTab } from './bid/EstimateTab';
import { IntakeTab } from './bid/IntakeTab';
import { PreviewDialog } from './bid/PreviewDialog';
import { RequirementsTab } from './bid/RequirementsTab';
import { ReviewTab } from './bid/ReviewTab';
import { TenderAssistantPanel } from './bid/TenderAssistantPanel';
import { NextActionBar, StepPanel, WorkflowStepper, WorkspaceHeader } from './bid/WorkspaceHeader';
import type { KnowledgeAsset, WorkspaceData } from './bid/types';
import { useBidWorkspace } from './bid/useBidWorkspace';
import { ConfirmDialog } from './ui/Dialog';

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
 * Bid workspace: Intake → Requirements → Draft → Estimate → Review & export.
 * State and server actions live in `useBidWorkspace`; each step renders from it.
 */
export function BidWorkspaceClient({ session, bidId, initialData, initialKnowledge }: BidWorkspaceProps) {
  const ws = useBidWorkspace({
    session,
    bidId,
    initialData: initialData as WorkspaceData,
    initialKnowledge: initialKnowledge as KnowledgeAsset[],
  });

  return (
    <div className="space-y-5">
      <WorkspaceHeader ws={ws} />
      <NextActionBar ws={ws} />
      <WorkflowStepper ws={ws} />

      <StepPanel ws={ws} stepKey="overview">
        <div className="space-y-6">
          <IntakeTab ws={ws} mode="overview" />
          <BidAgentPanel bidId={ws.bid.id} canRun={ws.can.editBid} />
          <BidTrackingPanel bidId={ws.bid.id} canEdit={ws.can.editBid} />
        </div>
      </StepPanel>
      <StepPanel ws={ws} stepKey="intake">
        <IntakeTab ws={ws} mode="documents" />
      </StepPanel>
      <StepPanel ws={ws} stepKey="requirements">
        <RequirementsTab ws={ws} />
      </StepPanel>
      <StepPanel ws={ws} stepKey="estimate">
        <EstimateTab ws={ws} />
      </StepPanel>
      <StepPanel ws={ws} stepKey="technical">
        <div className="space-y-6">
          <EnvelopePanel bidId={ws.bid.id} envelope="technical" canEdit={ws.can.editBid} />
          <DraftingTab ws={ws} />
        </div>
      </StepPanel>
      <StepPanel ws={ws} stepKey="commercial">
        <div className="space-y-6">
          <EnvelopePanel bidId={ws.bid.id} envelope="commercial" canEdit={ws.can.editBid} />
          <DraftingTab ws={ws} />
        </div>
      </StepPanel>
      <StepPanel ws={ws} stepKey="epc">
        <div className="space-y-6">
          <ContractRiskAndEpcPanel bidId={ws.bid.id} canEdit={ws.can.editBid} />
          {ws.can.draftRun && <TenderAssistantPanel bidId={ws.bid.id} />}
        </div>
      </StepPanel>
      <StepPanel ws={ws} stepKey="review">
        <div className="space-y-6">
          <EnvelopeOverview bidId={ws.bid.id} canEdit={ws.can.editBid} />
          <ReviewTab ws={ws} />
        </div>
      </StepPanel>

      <PreviewDialog ws={ws} />

      <ConfirmDialog
        open={ws.pendingDocSwitch !== null}
        title="Discard unsaved edits?"
        confirmLabel="Discard and switch"
        cancelLabel="Keep editing"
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
          You changed <strong dir="auto">{ws.activeSection?.title ?? 'a section'}</strong> without saving. Switching
          document discards those edits.
        </p>
      </ConfirmDialog>
    </div>
  );
}
