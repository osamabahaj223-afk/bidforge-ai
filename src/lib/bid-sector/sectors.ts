/**
 * Who a bid is for: a government entity, a private company, or an oil and gas company such as
 * Saudi Aramco. The buyer type decides which rules apply, which sections an offer starts with, and
 * what the agents check and tell the AI writer.
 *
 * - government: the Saudi Government Tenders and Procurement Law (GTPL) applies to "government
 *   agencies" (Art. 10), with Etimad, the EXPRO forms and the legal guarantee rates. Other Gulf
 *   countries keep their own public tender rules (`gulf-tender/countries.ts`).
 * - private: a private company is not a government agency, so the GTPL does not bind it. Its own
 *   request for proposals (RFP) and terms decide: registration, bonds, format and evaluation.
 * - oil_gas: an oil and gas or petrochemical company (Saudi Aramco, ADNOC, QatarEnergy, operators
 *   in Oman...). Also outside the GTPL, but with its own supplier registration, safety
 *   prequalification, engineering standards and local value programme (IKTVA, ICV).
 *
 * Research notes and sources: docs/research/private-and-oil-gas-bids.md. Nothing here is legal
 * advice and nothing here states that BidForge or any bidder is approved by, partnered with or
 * certified by any buyer.
 *
 * Shared by the server and the browser, so it must stay free of server imports.
 */

import type { CountryCode } from '../gulf-tender/countries';

export const BUYER_SECTORS = ['government', 'private', 'oil_gas'] as const;
export type BuyerSector = (typeof BUYER_SECTORS)[number];

export const OIL_GAS_BUYERS = ['saudi_aramco', 'adnoc', 'qatarenergy', 'oman_operator', 'other'] as const;
export type OilGasBuyer = (typeof OIL_GAS_BUYERS)[number];

export interface SectorInfo {
  key: BuyerSector;
  titleEn: string;
  titleAr: string;
  descriptionEn: string;
  descriptionAr: string;
}

export const SECTOR_INFO: Record<BuyerSector, SectorInfo> = {
  government: {
    key: 'government',
    titleEn: 'Government',
    titleAr: 'جهة حكومية',
    descriptionEn: 'Ministries, authorities and other government bodies. Public tender law, Etimad and the official forms apply.',
    descriptionAr: 'الوزارات والهيئات والجهات الحكومية الأخرى. يطبَّق نظام المنافسات الحكومية ومنصة اعتماد والنماذج الرسمية.',
  },
  private: {
    key: 'private',
    titleEn: 'Private company',
    titleAr: 'شركة خاصة',
    descriptionEn: 'A private buyer. Its own RFP and terms decide registration, bonds, format and evaluation; public tender law does not apply.',
    descriptionAr: 'مشترٍ من القطاع الخاص. تحدد كراسة طلب العروض وشروطه التسجيل والضمانات والشكل والتقييم، ولا يطبَّق نظام المنافسات الحكومية.',
  },
  oil_gas: {
    key: 'oil_gas',
    titleEn: 'Aramco, oil and gas',
    titleAr: 'أرامكو والنفط والغاز',
    descriptionEn: 'Saudi Aramco and other oil, gas and petrochemical companies: supplier registration, safety prequalification, engineering standards and local value programmes.',
    descriptionAr: 'أرامكو السعودية وشركات النفط والغاز والبتروكيماويات الأخرى: تسجيل الموردين والتأهيل المسبق للسلامة والمعايير الهندسية وبرامج القيمة المحلية.',
  },
};

export interface OilGasBuyerInfo {
  key: OilGasBuyer;
  nameEn: string;
  nameAr: string;
  /** The country the buyer is based in; null for "another buyer". */
  country: CountryCode | null;
  /** Where offers usually go, as the buyer itself describes it. Never a link to act on. */
  channelEn: string;
  channelAr: string;
  /** Words in a customer name that point to this buyer. */
  detect: RegExp | null;
}

export const OIL_GAS_BUYER_INFO: Record<OilGasBuyer, OilGasBuyerInfo> = {
  saudi_aramco: {
    key: 'saudi_aramco',
    nameEn: 'Saudi Aramco',
    nameAr: 'أرامكو السعودية',
    country: 'SA',
    channelEn: 'Aramco e-Marketplace (SAP Ariba)',
    channelAr: 'السوق الإلكترونية لأرامكو (SAP Ariba)',
    detect: /\baramco\b|أرامكو|ارامكو/i,
  },
  adnoc: {
    key: 'adnoc',
    nameEn: 'ADNOC',
    nameAr: 'أدنوك',
    country: 'AE',
    channelEn: 'The ADNOC Group tender process',
    channelAr: 'إجراءات المناقصات لدى مجموعة أدنوك',
    detect: /\badnoc\b|أدنوك|ادنوك/i,
  },
  qatarenergy: {
    key: 'qatarenergy',
    nameEn: 'QatarEnergy',
    nameAr: 'قطر للطاقة',
    country: 'QA',
    channelEn: 'QatarEnergy tenders, with a QatarEnergy SAP vendor code',
    channelAr: 'مناقصات قطر للطاقة، برقم مورد SAP لدى قطر للطاقة',
    detect: /\bqatar\s*energy\b|\bqatar\s+petroleum\b|قطر\s+للطاقة|قطر\s+للبترول/i,
  },
  oman_operator: {
    key: 'oman_operator',
    nameEn: 'Oil and gas operator in Oman',
    nameAr: 'مشغل نفط وغاز في عُمان',
    country: 'OM',
    channelEn: 'The operator’s tender process; suppliers are registered in JSRS',
    channelAr: 'إجراءات المناقصات لدى المشغل، مع تسجيل الموردين في نظام JSRS',
    detect: /petroleum\s+development\s+oman|\bPDO\b|تنمية\s+نفط\s+عمان|\bOQ\b|\boxy\s+oman\b|occidental\s+of\s+oman/i,
  },
  other: {
    key: 'other',
    nameEn: 'Another oil, gas or petrochemical buyer',
    nameAr: 'مشترٍ آخر في النفط أو الغاز أو البتروكيماويات',
    country: null,
    channelEn: 'The buyer’s own tender process',
    channelAr: 'إجراءات المناقصات الخاصة بالمشتري',
    detect: null,
  },
};

/** Words that mark a government body, such as a ministry of petroleum: these are not company buyers. */
const GOVERNMENT_BODY = /\bministry\b|\bauthority\b|\bgovernment\b|\bcouncil\b|وزارة|هيئة|حكومة|مجلس/i;

/** Words that point to an oil, gas or petrochemical buyer without naming one we know. */
const GENERIC_OIL_GAS = /\boil\s*(?:and|&)\s*gas\b|\bpetroleum\b|\bpetrochemical|\brefiner(?:y|ies)\b|\bLNG\b|نفط|بترول|بتروكيماو|مصفاة|الغاز\s+الطبيعي/i;

export function isBuyerSector(v: unknown): v is BuyerSector {
  return typeof v === 'string' && (BUYER_SECTORS as readonly string[]).includes(v);
}

export function isOilGasBuyer(v: unknown): v is OilGasBuyer {
  return typeof v === 'string' && (OIL_GAS_BUYERS as readonly string[]).includes(v);
}

export interface BuyerChoice {
  sector: BuyerSector;
  /** Set only for oil and gas bids. */
  oilGasBuyer: OilGasBuyer | null;
}

/**
 * A suggestion from the customer name: an oil and gas buyer when the name points to one, else
 * null. Government and private buyers cannot be told apart from a name, so a person picks those.
 */
export function suggestBuyerFromName(customerName: string | null | undefined): BuyerChoice | null {
  const name = (customerName ?? '').trim();
  if (!name) return null;
  for (const key of OIL_GAS_BUYERS) {
    const re = OIL_GAS_BUYER_INFO[key].detect;
    if (re && re.test(name)) return { sector: 'oil_gas', oilGasBuyer: key };
  }
  if (GENERIC_OIL_GAS.test(name) && !GOVERNMENT_BODY.test(name)) return { sector: 'oil_gas', oilGasBuyer: 'other' };
  return null;
}

/**
 * The buyer of a stored bid. Values that are missing or unknown fall back to what older bids did:
 * a customer named Aramco is Saudi Aramco, everyone else is a government buyer.
 */
export function bidBuyer(row: { buyer_sector?: unknown; oil_gas_buyer?: unknown; customer_name?: string | null }): BuyerChoice {
  const sector: BuyerSector = isBuyerSector(row.buyer_sector)
    ? row.buyer_sector
    : OIL_GAS_BUYER_INFO.saudi_aramco.detect!.test(row.customer_name ?? '')
      ? 'oil_gas'
      : 'government';
  if (sector !== 'oil_gas') return { sector, oilGasBuyer: null };
  if (isOilGasBuyer(row.oil_gas_buyer)) return { sector, oilGasBuyer: row.oil_gas_buyer };
  return { sector, oilGasBuyer: suggestBuyerFromName(row.customer_name)?.oilGasBuyer ?? 'other' };
}

/** Cleans a buyer choice from a request: the oil and gas buyer is kept only for oil and gas bids. */
export function normaliseBuyer(sector: BuyerSector, oilGasBuyer: OilGasBuyer | null | undefined, customerName?: string | null): BuyerChoice {
  if (sector !== 'oil_gas') return { sector, oilGasBuyer: null };
  return { sector, oilGasBuyer: oilGasBuyer ?? suggestBuyerFromName(customerName)?.oilGasBuyer ?? 'other' };
}

/**
 * The sector the Saudi submission checklist uses. Only government agencies fall under the GTPL;
 * private and oil and gas buyers are checked as private tenders.
 */
export function procurementSectorOf(sector: BuyerSector): 'government' | 'private' {
  return sector === 'government' ? 'government' : 'private';
}

export function isSaudiAramco(choice: BuyerChoice): boolean {
  return choice.sector === 'oil_gas' && choice.oilGasBuyer === 'saudi_aramco';
}

/** A short name for the buyer type, for screens and prompts. */
export function buyerLabel(choice: BuyerChoice, lang: 'en' | 'ar' = 'en'): string {
  if (choice.sector === 'oil_gas' && choice.oilGasBuyer) {
    const b = OIL_GAS_BUYER_INFO[choice.oilGasBuyer];
    return lang === 'ar' ? b.nameAr : b.nameEn;
  }
  const s = SECTOR_INFO[choice.sector];
  return lang === 'ar' ? s.titleAr : s.titleEn;
}
