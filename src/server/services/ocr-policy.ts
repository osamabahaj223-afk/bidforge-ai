import type { DatabaseAdapter } from '../db/adapter';
import { KSA_ONLY_REASON, NOTICE_NOT_CONFIRMED_REASON } from './llm';
import { createConfiguredOcrAdapter, type OcrAdapter, type OcrWorkspacePolicy } from './ocr';
import { getTenantProviderPolicy } from './orchestrator';

/**
 * Whether this workspace lets scanned pages go to an outside OCR service. It uses the same three
 * switches as outside AI (llm.ts): Data location must not be "Saudi Arabia only", the admin must have
 * allowed external AI, and the current notice about data leaving Saudi Arabia must be confirmed.
 * The server's own OCR_ALLOW_EXTERNAL switch is still needed as well (ocr.ts).
 */
export async function ocrWorkspacePolicy(db: DatabaseAdapter, tenantId: string): Promise<OcrWorkspacePolicy> {
  const policy = await getTenantProviderPolicy(db, tenantId);
  if (policy.dataLocationKsaOnly) return { externalAllowed: false, reason: KSA_ONLY_REASON };
  if (!policy.allowExternalInference) return { externalAllowed: false, reason: 'External AI is not allowed for this workspace' };
  if (policy.externalNoticeConfirmed === false) return { externalAllowed: false, reason: NOTICE_NOT_CONFIRMED_REASON };
  return { externalAllowed: true };
}

export async function ocrAdapterForWorkspace(db: DatabaseAdapter, tenantId: string): Promise<OcrAdapter> {
  return createConfiguredOcrAdapter(await ocrWorkspacePolicy(db, tenantId));
}
