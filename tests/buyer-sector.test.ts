import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST as createBid } from '@/app/api/bids/route';
import { PATCH as patchBid } from '@/app/api/bids/[id]/route';
import { GET as getBuyerRequirements } from '@/app/api/bids/[id]/buyer-requirements/route';
import { GET as getStructure } from '@/app/api/bids/[id]/sections/structure/route';
import {
  BUYER_SECTORS,
  OIL_GAS_BUYERS,
  OIL_GAS_BUYER_INFO,
  SECTOR_INFO,
  bidBuyer,
  normaliseBuyer,
  procurementSectorOf,
  suggestBuyerFromName,
} from '@/lib/bid-sector/sectors';
import { SECTOR_REQUIREMENTS, evaluateSectorRequirements, sectorRequirementsFor } from '@/lib/bid-sector/requirements';
import { sectorDraftRules, sectorPromptBlock } from '@/lib/bid-sector/prompts';
import { STRUCTURE_KEYS, proposalStructure, structureForBuyer, structureOfBid } from '@/lib/proposal-templates/structures';
import { buildForm, hasForm, type FormContext } from '@/lib/bid-forms/forms';
import { outlineFor } from '@/lib/gulf-tender/section-outline';
import { gulfSectionByKey } from '@/lib/gulf-tender/proposal-sections';
import { EMPTY_GULF_SETTINGS, evaluateEnvelopes } from '@/lib/gulf-tender/envelopes';
import { buildTechnicalDraftPrompt } from '@/server/services/orchestrator';
import { computeEnvelope } from '@/server/services/bid-agent';
import { loadSubmissionProfile } from '@/server/services/saudi-submission';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';

describe('buyer types', () => {
  it('suggests an oil and gas buyer from the customer name, and nothing for other names', () => {
    expect(suggestBuyerFromName('Saudi Aramco')).toEqual({ sector: 'oil_gas', oilGasBuyer: 'saudi_aramco' });
    expect(suggestBuyerFromName('شركة أرامكو السعودية')).toEqual({ sector: 'oil_gas', oilGasBuyer: 'saudi_aramco' });
    expect(suggestBuyerFromName('ADNOC Onshore')).toEqual({ sector: 'oil_gas', oilGasBuyer: 'adnoc' });
    expect(suggestBuyerFromName('QatarEnergy LNG')).toEqual({ sector: 'oil_gas', oilGasBuyer: 'qatarenergy' });
    expect(suggestBuyerFromName('Petroleum Development Oman')).toEqual({ sector: 'oil_gas', oilGasBuyer: 'oman_operator' });
    expect(suggestBuyerFromName('Gulf Petrochemical Industries Co')).toEqual({ sector: 'oil_gas', oilGasBuyer: 'other' });
    // A ministry of petroleum is a government body, not a company buyer.
    expect(suggestBuyerFromName('Ministry of Petroleum')).toBeNull();
    expect(suggestBuyerFromName('Al Noor Logistics Group')).toBeNull();
    expect(suggestBuyerFromName('')).toBeNull();
  });

  it('reads a stored bid, falling back to what older bids did', () => {
    expect(bidBuyer({ buyer_sector: 'private', customer_name: 'Saudi Aramco' })).toEqual({ sector: 'private', oilGasBuyer: null });
    expect(bidBuyer({ buyer_sector: 'oil_gas', oil_gas_buyer: 'adnoc' })).toEqual({ sector: 'oil_gas', oilGasBuyer: 'adnoc' });
    expect(bidBuyer({ buyer_sector: 'oil_gas', oil_gas_buyer: null, customer_name: 'QatarEnergy' })).toEqual({ sector: 'oil_gas', oilGasBuyer: 'qatarenergy' });
    expect(bidBuyer({ customer_name: 'Saudi Aramco' })).toEqual({ sector: 'oil_gas', oilGasBuyer: 'saudi_aramco' });
    expect(bidBuyer({ customer_name: 'Ministry of Health' })).toEqual({ sector: 'government', oilGasBuyer: null });
    expect(bidBuyer({ buyer_sector: 'made_up', customer_name: 'Ministry of Health' })).toEqual({ sector: 'government', oilGasBuyer: null });
  });

  it('keeps the oil and gas buyer only on oil and gas bids', () => {
    expect(normaliseBuyer('private', 'adnoc')).toEqual({ sector: 'private', oilGasBuyer: null });
    expect(normaliseBuyer('oil_gas', null, 'ADNOC Gas')).toEqual({ sector: 'oil_gas', oilGasBuyer: 'adnoc' });
    expect(normaliseBuyer('oil_gas', undefined, 'Acme')).toEqual({ sector: 'oil_gas', oilGasBuyer: 'other' });
  });

  it('checks only government buyers under the government tenders law', () => {
    expect(procurementSectorOf('government')).toBe('government');
    expect(procurementSectorOf('private')).toBe('private');
    expect(procurementSectorOf('oil_gas')).toBe('private');
  });

  it('has English and Arabic names for every buyer type and buyer', () => {
    for (const s of BUYER_SECTORS) {
      expect(SECTOR_INFO[s].titleAr).toMatch(/[\u0600-\u06FF]/);
      expect(SECTOR_INFO[s].descriptionAr).toMatch(/[\u0600-\u06FF]/);
    }
    for (const b of OIL_GAS_BUYERS) {
      expect(OIL_GAS_BUYER_INFO[b].nameEn.length).toBeGreaterThan(2);
      expect(OIL_GAS_BUYER_INFO[b].nameAr).toMatch(/[\u0600-\u06FF]/);
    }
  });
});

describe('buyer checklist', () => {
  it('names a source for every confirmed item and Arabic text for every item', () => {
    const keys = SECTOR_REQUIREMENTS.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const r of SECTOR_REQUIREMENTS) {
      expect(r.titleAr).toMatch(/[\u0600-\u06FF]/);
      expect(r.guidanceAr).toMatch(/[\u0600-\u06FF]/);
      expect(r.sectors.length).toBeGreaterThan(0);
      expect(r.sectors).not.toContain('government');
      if (r.verification === 'confirmed') expect(r.sources.length).toBeGreaterThan(0);
      for (const s of r.sources) expect(s.url).toMatch(/^https:\/\//);
    }
  });

  it('never claims a partnership, approval or certification by a buyer', () => {
    for (const r of SECTOR_REQUIREMENTS) {
      expect(r.guidanceEn).not.toMatch(/\b(?:partner of|in partnership with|approved by aramco|certified by aramco|official partner)\b/i);
    }
  });

  it('gives each buyer its own items and government bids none', () => {
    expect(sectorRequirementsFor({ sector: 'government', oilGasBuyer: null })).toEqual([]);
    const priv = sectorRequirementsFor({ sector: 'private', oilGasBuyer: null }).map((r) => r.key);
    expect(priv).toEqual(expect.arrayContaining(['buyer_rules_decide', 'buyer_vendor_registration', 'buyer_bonds_per_rfp']));
    expect(priv.some((k) => k.startsWith('og_') || k.startsWith('aramco_'))).toBe(false);

    const aramco = sectorRequirementsFor({ sector: 'oil_gas', oilGasBuyer: 'saudi_aramco' }).map((r) => r.key);
    expect(aramco).toEqual(expect.arrayContaining(['og_supplier_registration', 'og_safety_prequalification', 'aramco_ccc', 'aramco_iktva', 'aramco_registration_documents']));
    expect(aramco).not.toContain('adnoc_icv');
    expect(aramco).not.toContain('buyer_vendor_registration');

    const adnoc = sectorRequirementsFor({ sector: 'oil_gas', oilGasBuyer: 'adnoc' }).map((r) => r.key);
    expect(adnoc).toContain('adnoc_icv');
    expect(adnoc).not.toContain('aramco_ccc');

    const qe = sectorRequirementsFor({ sector: 'oil_gas', oilGasBuyer: 'qatarenergy' }).map((r) => r.key);
    expect(qe).toEqual(expect.arrayContaining(['qatarenergy_tender_bond', 'qatarenergy_tawteen']));
  });

  it('shows where the tender mentions an item', () => {
    const pages = [
      { fileName: 'ITB.pdf', page: 3, text: 'Bidders shall hold a valid Cybersecurity Compliance Certificate (CCC) under SACS-210.' },
      { fileName: 'ITB.pdf', page: 9, text: 'All piping shall comply with SAES-L-100 and 01-SAMSS-035.' },
    ];
    const items = evaluateSectorRequirements({ sector: 'oil_gas', oilGasBuyer: 'saudi_aramco' }, pages);
    const ccc = items.find((i) => i.key === 'aramco_ccc')!;
    expect(ccc.mention).toMatchObject({ fileName: 'ITB.pdf', page: 3 });
    expect(ccc.mention!.excerpt).toContain('Cybersecurity Compliance Certificate');
    expect(items.find((i) => i.key === 'og_engineering_standards')!.mention).toMatchObject({ page: 9 });
    expect(items.find((i) => i.key === 'adnoc_icv')).toBeUndefined();
  });
});

describe('formats per buyer type', () => {
  it('maps each buyer to a format', () => {
    expect(structureForBuyer({ sector: 'government', oilGasBuyer: null })).toBe('government');
    expect(structureForBuyer({ sector: 'private', oilGasBuyer: null })).toBe('private');
    expect(structureForBuyer({ sector: 'oil_gas', oilGasBuyer: 'saudi_aramco' })).toBe('aramco');
    expect(structureForBuyer({ sector: 'oil_gas', oilGasBuyer: 'adnoc' })).toBe('oil_gas');
  });

  it('lets sections a person applied win over the buyer type, then follows the buyer type', () => {
    expect(structureOfBid('Acme', ['bidding_instructions'], { sector: 'private', oilGasBuyer: null })).toBe('aramco');
    expect(structureOfBid('Acme', ['company_profile'], { sector: 'private', oilGasBuyer: null })).toBe('private');
    expect(structureOfBid('ADNOC', [], { sector: 'oil_gas', oilGasBuyer: 'adnoc' })).toBe('oil_gas');
    expect(structureOfBid('Saudi Aramco', [], null)).toBe('aramco');
    expect(structureOfBid('Acme Gas', ['vendor_prequalification'], null)).toBe('oil_gas');
  });

  it('gives private and oil and gas offers their own required sections', () => {
    const req = (s: (typeof STRUCTURE_KEYS)[number], k: 'technical' | 'commercial') =>
      proposalStructure(s, k).filter((e) => e.level === 'required').map((e) => e.key);
    expect(req('private', 'technical')).toEqual(expect.arrayContaining(['executive_summary', 'delivery_methodology', 'deviations_register']));
    expect(req('private', 'technical')).not.toContain('saudization_plan');
    expect(req('private', 'commercial')).not.toContain('bid_bond');
    expect(req('private', 'commercial')).toEqual(expect.arrayContaining(['commercial_payment_milestones', 'commercial_deviations']));
    expect(req('oil_gas', 'technical')).toEqual(expect.arrayContaining(['vendor_prequalification', 'engineering_standards_compliance', 'hse_plan', 'quality_assurance']));
    expect(req('oil_gas', 'commercial')).toEqual(expect.arrayContaining(['priced_boq', 'commercial_deviations']));
    // Aramco keeps its e-bidding format and gains the oil and gas extras as "if it applies".
    const aramco = proposalStructure('aramco', 'technical');
    expect(aramco.find((e) => e.key === 'engineering_standards_compliance')?.level).toBe('if_applicable');
    expect(aramco.find((e) => e.key === 'local_content_plan')?.titleEn).toContain('IKTVA');
  });

  it('gives every section of every format content to start from', () => {
    // Written by "Write requirement responses", and left free for the team's own price annexes.
    const FREE = new Set(['requirement_responses', 'pricing_appendices']);
    for (const s of STRUCTURE_KEYS) {
      for (const k of ['technical', 'commercial'] as const) {
        const entries = proposalStructure(s, k);
        expect(new Set(entries.map((e) => e.key)).size).toBe(entries.length);
        for (const e of entries) {
          if (e.level === 'generated' || FREE.has(e.key)) continue;
          expect(e.titleAr).toMatch(/[\u0600-\u06FF]/);
          const hasContent = hasForm(e.key) || outlineFor(e.key).length > 0 || Boolean(gulfSectionByKey(e.key));
          expect({ structure: s, key: e.key, hasContent }).toEqual({ structure: s, key: e.key, hasContent: true });
        }
      }
    }
  });
});

const ctxFor = (structure: FormContext['structure']): FormContext => ({
  structure,
  documentType: 'technical',
  lang: 'en',
  bid: { title: 'Pipeline inspection', customerName: 'ADNOC', reference: 'RFT-1', deadline: '2027-02-01', duration: '12 months', currency: 'AED' },
  company: null,
  documents: { commercial_registration: { reference: 'CR-123', expiry: '2027-06-30' } },
  offerValidityDays: 120,
  bond: { pct: '', amount: '', validUntil: '' },
  lines: [],
  boqMismatch: false,
  totals: null,
  assumptions: '',
  exclusions: '',
  manpower: [],
  payments: [],
  paymentTerms: { advancePct: null, retentionPct: null, paymentDays: null },
  subcontractors: [],
  requirements: [],
  evidence: [],
});

describe('oil and gas forms', () => {
  it('asks for registration facts without filling them in', () => {
    const out = buildForm('vendor_prequalification', ctxFor('oil_gas'))!;
    expect(out).toContain('Safety prequalification');
    expect(out).toContain('CR-123');
    expect(out).toContain('[NEEDS CONFIRMATION]');
  });

  it('lists each cited standard with a position', () => {
    const out = buildForm('engineering_standards_compliance', ctxFor('oil_gas'))!;
    expect(out).toContain('comply, exception or not applicable');
    expect(out).not.toMatch(/\bSAES-[A-Z]-\d/);
  });

  it('keeps the government form letters out of company HSE plans', () => {
    expect(buildForm('hse_plan', ctxFor('government'))!).toContain('Form L');
    const oil = buildForm('hse_plan', ctxFor('oil_gas'))!;
    expect(oil).not.toContain('Form L');
    expect(oil).toContain('ISO 45001');
  });

  it('shows payment milestones for every company buyer', () => {
    const c = { ...ctxFor('private'), documentType: 'commercial' as const };
    expect(buildForm('commercial_payment_milestones', c)!).toContain('Payment milestones');
    expect(buildForm('commercial_payment_milestones', { ...c, structure: 'government' })!).not.toContain('Payment milestones');
  });
});

describe('what the AI writer is told', () => {
  it('adds nothing for government bids', () => {
    expect(sectorDraftRules({ sector: 'government', oilGasBuyer: null })).toEqual([]);
    expect(sectorPromptBlock({ sector: 'government', oilGasBuyer: null })).toBe('');
  });

  it('tells it the buyer rules for private and oil and gas buyers', () => {
    const priv = sectorPromptBlock({ sector: 'private', oilGasBuyer: null });
    expect(priv).toContain('private company');
    expect(priv).toContain('Etimad');
    expect(priv).not.toContain('Aramco');
    const aramco = sectorPromptBlock({ sector: 'oil_gas', oilGasBuyer: 'saudi_aramco' });
    expect(aramco).toContain('Saudi Aramco');
    expect(aramco).toContain('Never claim compliance');
    expect(aramco).toContain('IKTVA');
    expect(aramco).toContain('evaluated before the commercial');
  });

  it('puts the block into the draft prompt only when a company buyer is set', () => {
    const base = {
      bidTitle: 'T',
      customerName: 'C',
      sectionTitle: 'S',
      language: 'en' as const,
      requirements: [],
      evidence: [],
      formPoints: [],
    };
    expect(buildTechnicalDraftPrompt(base)).not.toContain('BUYER TYPE');
    expect(buildTechnicalDraftPrompt({ ...base, buyer: { sector: 'government', oilGasBuyer: null } })).not.toContain('BUYER TYPE');
    expect(buildTechnicalDraftPrompt({ ...base, buyer: { sector: 'oil_gas', oilGasBuyer: 'adnoc' } })).toContain('BUYER TYPE');
  });
});

describe('envelopes for a company buyer outside Saudi Arabia', () => {
  it('uses the buyer’s channel and drops the country’s public tender rules', () => {
    const settings = { ...EMPTY_GULF_SETTINGS, openingDate: '2027-03-01', bidBondPct: '10', offerValidityDays: 400 };
    const pub = evaluateEnvelopes({ country: 'AE', today: '2027-01-10', settings });
    const adnoc = evaluateEnvelopes({ country: 'AE', today: '2027-01-10', settings, buyer: { sector: 'oil_gas', oilGasBuyer: 'adnoc' } });
    expect(adnoc.country.portal).toBe(OIL_GAS_BUYER_INFO.adnoc.channelEn);
    expect(adnoc.country.lawEn).toBe('The buyer’s own tender terms');
    expect(adnoc.rules).toEqual([]);
    const lawWarnings = (r: typeof pub) => r.issues.filter((i) => /the (?:rule|law|rules) read for/.test(i.message));
    expect(lawWarnings(adnoc)).toEqual([]);
    expect(pub.country.portal).not.toBe(adnoc.country.portal);
  });
});

describe('buyer type on bids', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });
  afterEach(async () => {
    await ctx.cleanup();
  });

  const create = async (body: Record<string, unknown>) => {
    const res = await createBid(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids',
        userId: 'usr_owner_a',
        tenantId: TENANT,
        body: { title: 'New bid', opportunityCode: 'OPP-BUYER-1', deadline: '2027-01-31', ...body },
      })
    );
    expect(res.status).toBe(201);
    return (await res.json()).bid as { id: string; buyer_sector: string; oil_gas_buyer: string | null };
  };
  const keys = async (bidId: string, docType: string) =>
    (
      await ctx.db.query<{ section_key: string }>(
        `SELECT section_key FROM draft_sections WHERE tenant_id = ? AND bid_id = ? AND document_type = ? ORDER BY sort_order`,
        [TENANT, bidId, docType]
      )
    ).map((r) => r.section_key);

  it('starts a private bid from the private format and stores the buyer type', async () => {
    const bid = await create({ customerName: 'Al Noor Logistics Group', buyerSector: 'private', oilGasBuyer: 'adnoc' });
    expect(bid.buyer_sector).toBe('private');
    expect(bid.oil_gas_buyer).toBeNull();
    const tech = await keys(bid.id, 'technical');
    expect(tech).toEqual(expect.arrayContaining(['executive_summary', 'delivery_methodology']));
    expect(tech).not.toContain('saudization_plan');
    expect(await keys(bid.id, 'commercial')).not.toContain('bid_bond');
  });

  it('reads an Aramco customer as Saudi Aramco when no buyer type is given', async () => {
    const bid = await create({ customerName: 'Saudi Aramco' });
    expect(bid.buyer_sector).toBe('oil_gas');
    expect(bid.oil_gas_buyer).toBe('saudi_aramco');
    expect(await keys(bid.id, 'technical')).toContain('bidding_instructions');
  });

  it('starts an ADNOC bid in the UAE from the oil and gas format', async () => {
    const bid = await create({ customerName: 'ADNOC Offshore', jurisdiction: 'UAE', buyerSector: 'oil_gas', oilGasBuyer: 'adnoc' });
    expect(await keys(bid.id, 'technical')).toEqual(expect.arrayContaining(['vendor_prequalification', 'engineering_standards_compliance']));
  });

  it('keeps a government bid as it was', async () => {
    const bid = await create({ customerName: 'Demo Ministry' });
    expect(bid.buyer_sector).toBe('government');
    expect(await keys(bid.id, 'technical')).toContain('saudization_plan');
  });

  it('changes the buyer type, records it and moves the submission profile with it', async () => {
    const params = { params: Promise.resolve({ id: BID }) };
    const res = await patchBid(
      buildAuthedRequest({ url: `http://localhost:3000/api/bids/${BID}`, method: 'PATCH', userId: 'usr_owner_a', tenantId: TENANT, body: { buyerSector: 'oil_gas', oilGasBuyer: 'saudi_aramco' } }),
      params
    );
    expect(res.status).toBe(200);
    const row = await ctx.db.queryOne<{ buyer_sector: string; oil_gas_buyer: string }>(`SELECT buyer_sector, oil_gas_buyer FROM bids WHERE id = ?`, [BID]);
    expect(row).toEqual({ buyer_sector: 'oil_gas', oil_gas_buyer: 'saudi_aramco' });
    const audit = await ctx.db.queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM audit_events WHERE tenant_id = ? AND event_type = 'bid.buyer_changed' AND resource_id = ?`, [TENANT, BID]);
    expect(Number(audit?.c)).toBe(1);
    const bidRow = (await ctx.db.queryOne<{ id: string; deadline: string; created_at: string }>(`SELECT id, deadline, created_at FROM bids WHERE id = ?`, [BID]))!;
    const profile = await loadSubmissionProfile(ctx.db, TENANT, bidRow);
    expect(profile.sector).toBe('private');
    expect(profile.isAramco).toBe(true);

    const view = await getStructure(buildAuthedRequest({ url: `http://localhost:3000/api/bids/${BID}/sections/structure?documentType=technical`, method: 'GET', userId: 'usr_owner_a', tenantId: TENANT }), params);
    expect((await view.json()).suggested).toBe('aramco');

    const reqs = await getBuyerRequirements(buildAuthedRequest({ url: `http://localhost:3000/api/bids/${BID}/buyer-requirements`, method: 'GET', userId: 'usr_owner_a', tenantId: TENANT }), params);
    const data = await reqs.json();
    expect(data.labelEn).toBe('Saudi Aramco');
    expect(data.items.map((i: { key: string }) => i.key)).toContain('aramco_iktva');
    expect(data.disclaimer).toContain('not connected with');
  });

  it('refuses an unknown buyer type', async () => {
    const res = await patchBid(
      buildAuthedRequest({ url: `http://localhost:3000/api/bids/${BID}`, method: 'PATCH', userId: 'usr_owner_a', tenantId: TENANT, body: { buyerSector: 'charity' } }),
      { params: Promise.resolve({ id: BID }) }
    );
    expect(res.status).toBe(400);
  });

  it('returns no buyer checks for a government bid, and adds them to the agent’s technical check for a company buyer', async () => {
    const params = { params: Promise.resolve({ id: BID }) };
    const gov = await (await getBuyerRequirements(buildAuthedRequest({ url: `http://localhost:3000/api/bids/${BID}/buyer-requirements`, method: 'GET', userId: 'usr_owner_a', tenantId: TENANT }), params)).json();
    expect(gov.items).toEqual([]);

    const agentCtx = { db: ctx.db, tenantId: TENANT, userId: 'usr_owner_a', canSeePrices: true };
    const bid = { id: BID, title: 'x', deadline: '2027-01-31T14:00:00+03:00' };
    const before = await computeEnvelope(agentCtx, bid, 'technical');
    expect(before.findings.some((f) => f.text.includes('not a government agency'))).toBe(false);

    await ctx.db.execute(`UPDATE bids SET buyer_sector = 'private', oil_gas_buyer = NULL WHERE id = ?`, [BID]);
    const after = await computeEnvelope(agentCtx, bid, 'technical');
    expect(after.findings.some((f) => f.text.includes('not a government agency'))).toBe(true);
  });

  it('sets the buyer type of older bids from the customer name and the submission profile', async () => {
    const sql = fs.readFileSync(path.resolve(__dirname, '../migrations/sqlite/0030_bid_buyer_sector.sql'), 'utf8');
    const updates = sql
      .replace(/--.*$/gm, '')
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.startsWith('UPDATE'));
    expect(updates).toHaveLength(2);
    await ctx.db.execute(`UPDATE bids SET customer_name = 'Saudi Aramco Mobil Refinery', buyer_sector = 'government', oil_gas_buyer = NULL WHERE id = ?`, [BID]);
    for (const u of updates) await ctx.db.execute(u, []);
    const row = await ctx.db.queryOne<{ buyer_sector: string; oil_gas_buyer: string }>(`SELECT buyer_sector, oil_gas_buyer FROM bids WHERE id = ?`, [BID]);
    expect(row).toEqual({ buyer_sector: 'oil_gas', oil_gas_buyer: 'saudi_aramco' });
  });
});
