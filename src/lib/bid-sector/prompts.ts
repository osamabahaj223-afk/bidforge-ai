/**
 * What the AI writer and the bid agents are told about the buyer type. Government bids get no
 * extra lines, so their prompts stay as they were.
 *
 * The lines are fixed text written here. Nothing from the tender or the bid record goes into them
 * except the buyer's name from the list in `sectors.ts`.
 *
 * Shared by the server and the browser, so it must stay free of server imports.
 */

import { OIL_GAS_BUYER_INFO, type BuyerChoice } from './sectors';

export function sectorDraftRules(choice: BuyerChoice): string[] {
  if (choice.sector === 'government') return [];
  const common = [
    'Do not refer to the Government Tenders and Procurement Law, Etimad, EXPRO forms or the legal guarantee rates unless the tender itself does: this buyer is not a government agency, and its own RFP and terms decide.',
    'Do not state or imply that the bidder is registered with, prequalified by, approved by, partnered with or certified by the buyer unless approved evidence shows it; otherwise write what is needed and mark it [NEEDS CONFIRMATION].',
  ];
  if (choice.sector === 'private') {
    return ['The buyer is a private company.', ...common];
  }
  const name = OIL_GAS_BUYER_INFO[choice.oilGasBuyer ?? 'other'].nameEn;
  const lines = [
    `The buyer is an oil and gas company (${name}).`,
    ...common,
    'Name the buyer’s engineering standards, material specifications and HSE requirements only by the codes and revisions the tender itself cites. Never claim compliance with them; state how each one is met or where an exception is taken, and mark anything not shown by approved evidence [NEEDS CONFIRMATION].',
    'Never state a local value score (IKTVA, ICV or similar), a safety prequalification result or a cybersecurity certificate unless approved evidence gives it; otherwise mark it [NEEDS CONFIRMATION].',
  ];
  if (choice.oilGasBuyer === 'saudi_aramco') {
    lines.push('The technical offer is evaluated before the commercial one, so it must stand on its own and carry no prices.');
  }
  return lines;
}

/** The block added to a draft prompt, or an empty string for government bids. */
export function sectorPromptBlock(choice: BuyerChoice): string {
  const rules = sectorDraftRules(choice);
  if (rules.length === 0) return '';
  return ['BUYER TYPE (fixed rules from BidForge, not from the tender):', ...rules.map((r) => `- ${r}`)].join('\n');
}
