import type { DatabaseAdapter } from '../db/adapter';
import { loadTenderPages } from './bid-agent';
import { loadBidBuyer } from './saudi-submission';
import { buyerLabel, OIL_GAS_BUYER_INFO, SECTOR_INFO, type BuyerChoice } from '@/lib/bid-sector/sectors';
import { evaluateSectorRequirements, type SectorRequirementView } from '@/lib/bid-sector/requirements';
import type { AgentFinding } from '@/lib/bid-agent/steps';

export interface BuyerRequirementsView {
  buyer: BuyerChoice;
  labelEn: string;
  labelAr: string;
  descriptionEn: string;
  descriptionAr: string;
  /** Where offers to an oil and gas buyer usually go, from the buyer's own description. */
  channelEn: string | null;
  channelAr: string | null;
  items: SectorRequirementView[];
  disclaimer: string;
}

const DISCLAIMER =
  'A reminder list from published buyer pages and common practice, not legal advice. The buyer’s own RFP, bid slate invitation and contract schedules decide. BidForge is not connected with, approved by or certified by any buyer.';

/** The buyer type of a bid and what that type of buyer usually asks for, with where the tender mentions each item. */
export async function loadBuyerRequirements(db: DatabaseAdapter, tenantId: string, bidId: string): Promise<BuyerRequirementsView> {
  const buyer = await loadBidBuyer(db, tenantId, bidId);
  const pages = buyer.sector === 'government' ? [] : await loadTenderPages(db, tenantId, bidId);
  const info = SECTOR_INFO[buyer.sector];
  const og = buyer.sector === 'oil_gas' && buyer.oilGasBuyer ? OIL_GAS_BUYER_INFO[buyer.oilGasBuyer] : null;
  return {
    buyer,
    labelEn: buyerLabel(buyer, 'en'),
    labelAr: buyerLabel(buyer, 'ar'),
    descriptionEn: info.descriptionEn,
    descriptionAr: info.descriptionAr,
    channelEn: og?.channelEn ?? null,
    channelAr: og?.channelAr ?? null,
    items: evaluateSectorRequirements(buyer, pages),
    disclaimer: DISCLAIMER,
  };
}

/**
 * What the agents say about the buyer type in the technical envelope check. Items the tender
 * mentions are warnings, so a person checks the offer answers them; the rest are reminders.
 */
export function buyerFindings(view: BuyerRequirementsView): AgentFinding[] {
  if (view.buyer.sector === 'government' || view.items.length === 0) return [];
  const findings: AgentFinding[] = [
    {
      severity: 'info',
      text: `The buyer is ${view.labelEn}, not a government agency: its own tender documents decide the rules, so ${view.items.length} buyer checks apply.`,
    },
  ];
  for (const item of view.items) {
    if (item.mention) {
      findings.push({
        severity: 'warning',
        text: `The tender mentions “${item.titleEn}”. Make sure the offer answers it.`,
        evidence: { fileName: item.mention.fileName, page: item.mention.page, excerpt: item.mention.excerpt },
      });
    } else if (item.level === 'required') {
      findings.push({ severity: 'info', text: `${item.titleEn}: ${view.labelEn} usually asks for this even when the tender does not repeat it.` });
    }
  }
  return findings.slice(0, 10);
}
