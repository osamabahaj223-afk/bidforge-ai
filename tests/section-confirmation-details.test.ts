import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applySavedConfirmationDetails,
  extractPendingConfirmations,
  needsAnswer,
  resolveConfirmationInContent,
  resolveConfirmationsWithDetails,
  statementKey,
} from '@/lib/confirmations';
import { countNeedsConfirmation, enforceGrounding, extractCitations } from '@/server/services/grounding';
import { buildTechnicalDraftPrompt, runScopedDraftSectionStage } from '@/server/services/orchestrator';
import { relatedRequirementsForSection, remapOrphanedRequirements } from '@/server/services/confirmation-details';
import { GET as getDetails, PUT as putDetails } from '@/app/api/bids/[id]/sections/[sectionId]/confirmations/route';
import { PATCH as patchSection } from '@/app/api/bids/[id]/sections/[sectionId]/route';
import { normalizeCitationsToEndnotes } from '@/lib/rich-document';
import { ensureDbReady } from '@/server/db';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';
const OWNER = 'usr_owner_a';
const SECTION = 'sec_demo_delivery_methodology';

describe('statement keys and the details box logic', () => {
  it('gives a statement the same key with or without markers, bullets, citations and case', () => {
    const a = statementKey('- [NEEDS CONFIRMATION] Qualified solution architect must verify scope.');
    const b = statementKey('Qualified Solution Architect must verify scope [NEEDS CONFIRMATION]');
    const c = statementKey('qualified solution architect must verify scope. [Team: cd_abc]');
    expect(a).toBe(b);
    expect(a).toBe(c);
    expect(a).not.toBe(statementKey('Delivery lead must verify scope.'));
    expect(statementKey('تأكيد [NEEDS CONFIRMATION] النطاق')).toMatch(/^sk_[0-9a-f]{16}$/);
  });

  it('writes details into the statement line with a citation, on one line', () => {
    const text = ['# Heading', '- [NEEDS CONFIRMATION] Team allocation to be confirmed.', 'Last line.'].join('\n');
    const out = resolveConfirmationInContent(text, 1, 'Project manager: A. Harbi\nPMP, 12 years', 'cd_1');
    expect(out.split('\n')).toHaveLength(3);
    expect(out.split('\n')[1]).toBe('- Project manager: A. Harbi PMP, 12 years [Team: cd_1]');
  });

  it('Confirm all with details confirms only the statements that have details', () => {
    const text = [
      '- [NEEDS CONFIRMATION] Statement one needs a person.',
      '- [NEEDS CONFIRMATION] Statement two needs a person.',
      '- Licence number: [NEEDS CONFIRMATION]',
    ].join('\n');
    const items = extractPendingConfirmations(text);
    expect(items).toHaveLength(3);
    expect(needsAnswer(items[2]!.rawLine)).toBe(true);
    const result = resolveConfirmationsWithDetails(text, new Map([[1, { details: 'Confirmed by delivery lead on 20 Dec.', detailId: 'cd_two' }]]));
    expect(result.confirmed).toBe(1);
    expect(result.skipped).toBe(2);
    const left = extractPendingConfirmations(result.content);
    expect(left.map((l) => l.lineIndex)).toEqual([0, 2]);
    expect(result.content).toContain('Confirmed by delivery lead on 20 Dec. [Team: cd_two]');
  });

  it('puts confirmed details back after a redraft and leaves saved-only details waiting', () => {
    const redraft = [
      '- [NEEDS CONFIRMATION] Statement one needs a person.',
      '- [NEEDS CONFIRMATION] Statement two needs a person.',
      '- [NEEDS CONFIRMATION] Statement three needs a person.',
    ].join('\n');
    const { content, applied } = applySavedConfirmationDetails(redraft, [
      { id: 'cd_a', statementKey: statementKey('Statement one needs a person.'), details: 'Answer one.', status: 'confirmed' },
      { id: 'cd_b', statementKey: statementKey('Statement two needs a person.'), details: '', status: 'confirmed' },
      { id: 'cd_c', statementKey: statementKey('Statement three needs a person.'), details: 'Draft answer.', status: 'provided' },
    ]);
    expect(applied).toBe(2);
    expect(content.split('\n')).toEqual([
      '- Answer one. [Team: cd_a]',
      '- Statement two needs a person.',
      '- [NEEDS CONFIRMATION] Statement three needs a person.',
    ]);
  });
});

describe('grounding with the bid team’s details', () => {
  const base = { accessibleAssetIds: new Set<string>(), accessibleSourceFileIds: new Set<string>(), allowPricing: false };

  it('accepts a citation to confirmed details and refuses one to details that do not exist', () => {
    const ok = enforceGrounding('The project manager holds PMP and has led three port projects. [Team: cd_ok]', {
      ...base,
      accessibleTeamDetailIds: new Set(['cd_ok']),
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.addedMarkers).toBe(0);
      expect(ok.citations.citedTeamDetailIds).toEqual(['cd_ok']);
    }
    const invented = enforceGrounding('The project manager holds PMP and has led three port projects. [Team: cd_made_up]', {
      ...base,
      accessibleTeamDetailIds: new Set(['cd_ok']),
    });
    expect(invented).toMatchObject({ ok: false, reason: 'unknown_citation' });
  });

  it('marks a long uncited claim, and accepts a project fact cited to the bid record', () => {
    const out = enforceGrounding(
      ['We have delivered forty similar yards across the Kingdom with zero incidents.', 'This proposal answers tender 712557 for the customer named in the bid. [Bid record]'].join('\n'),
      { ...base, accessibleTeamDetailIds: new Set() }
    );
    expect(out.ok).toBe(true);
    if (out.ok) {
      const lines = out.content.split('\n');
      expect(lines[0]).toContain('[NEEDS CONFIRMATION]');
      expect(lines[1]).not.toContain('[NEEDS CONFIRMATION]');
    }
  });

  it('turns team and bid-record citations into endnotes in exports', () => {
    const { cleanText, citations } = normalizeCitationsToEndnotes('A fact. [Team: cd_1] Another. [Bid record]');
    expect(cleanText).toBe('A fact. [1] Another. [2]');
    expect(citations.map((c) => c.label)).toEqual(['Confirmed by the bid team', 'Bid record']);
  });

  it('gives the model the project facts, the team’s details and says when no requirement fits', () => {
    const prompt = buildTechnicalDraftPrompt({
      bidTitle: 'Yard',
      customerName: 'Customer',
      sectionTitle: 'Technical Approach',
      language: 'en',
      requirements: [],
      requirementsScope: 'related',
      totalRequirements: 0,
      evidence: [],
      formPoints: [],
      projectFacts: [{ label: 'Submission deadline', value: '2027-01-31' }],
      teamDetails: [{ id: 'cd_1', confirmed: true, framedStatement: 'S', framedDetails: 'D' }],
    });
    expect(prompt).toContain('PROJECT FACTS');
    expect(prompt).toContain('Submission deadline: 2027-01-31');
    expect(prompt).toContain('[Team: cd_1]');
    expect(prompt).toContain('no requirements have been read from the tender files yet');
  });
});

describe('requirements for a section with nothing linked', () => {
  it('finds requirements that fit the section by wording', () => {
    const reqs = [
      { id: '1', text: 'The contractor shall submit a delivery schedule with milestones.', category: 'Delivery', mapped_section_key: 'other' },
      { id: '2', text: 'Pricing must be quoted in SAR.', category: 'Commercial', mapped_section_key: null },
    ];
    const related = relatedRequirementsForSection(reqs, { section_key: 'project_schedule', title: 'Project Schedule & Delivery Plan' }, { includeCommercial: false });
    expect(related.map((r) => r.id)).toEqual(['1']);
  });
});

describe('details saved per section and used by the drafter', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;

  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await ctx?.cleanup();
  });

  const url = `http://localhost:3000/api/bids/${BID}/sections/${SECTION}/confirmations`;
  const params = { params: Promise.resolve({ id: BID, sectionId: SECTION }) };

  it('saves details, keeps them through a redraft, and only accepts citations to confirmed details', async () => {
    const db = (await ensureDbReady()).forTenant(TENANT);
    const first = await runScopedDraftSectionStage({ db, tenantId: TENANT, bidId: BID, sectionKey: 'delivery_methodology', documentType: 'technical', actorId: OWNER });
    const v1 = await ctx.db.queryOne<{ content: string }>(`SELECT content FROM draft_versions WHERE id = ?`, [first.draftVersionId]);
    const pending = extractPendingConfirmations(v1!.content);
    expect(pending.length).toBeGreaterThan(0);
    const target = pending[pending.length - 1]!;

    // Save only: stored, not confirmed.
    const saveRes = await putDetails(
      buildAuthedRequest({ url, method: 'PUT', userId: OWNER, tenantId: TENANT, body: { items: [{ statement: target.statement, details: 'Checked by Eng. Sara, delivery lead.', confirm: false }] } }),
      params
    );
    expect(saveRes.status).toBe(200);
    const saved = (await saveRes.json()).details[0];
    expect(saved.status).toBe('provided');

    // A citation to details that are only saved is refused when the section is saved.
    const tooEarly = resolveConfirmationInContent(v1!.content, target.lineIndex, 'Checked by Eng. Sara, delivery lead.', saved.id);
    const refused = await patchSection(
      buildAuthedRequest({ url: `http://localhost:3000/api/bids/${BID}/sections/${SECTION}`, method: 'PATCH', userId: OWNER, tenantId: TENANT, body: { content: tooEarly } }),
      params
    );
    expect(refused.status).toBe(400);

    // Confirm: same row, now confirmed; the section saves with the citation.
    const confirmRes = await putDetails(
      buildAuthedRequest({ url, method: 'PUT', userId: OWNER, tenantId: TENANT, body: { items: [{ statement: target.statement, details: 'Checked by Eng. Sara, delivery lead.', confirm: true }] } }),
      params
    );
    const confirmed = (await confirmRes.json()).details[0];
    expect(confirmed.id).toBe(saved.id);
    expect(confirmed.status).toBe('confirmed');
    const accepted = await patchSection(
      buildAuthedRequest({ url: `http://localhost:3000/api/bids/${BID}/sections/${SECTION}`, method: 'PATCH', userId: OWNER, tenantId: TENANT, body: { content: tooEarly } }),
      params
    );
    expect(accepted.status).toBe(200);

    // The list comes back for the screen.
    const list = await getDetails(buildAuthedRequest({ url, method: 'GET', userId: OWNER, tenantId: TENANT }), params);
    expect((await list.json()).details).toHaveLength(1);

    // A redraft writes the confirmed details back instead of the open statement.
    const second = await runScopedDraftSectionStage({ db, tenantId: TENANT, bidId: BID, sectionKey: 'delivery_methodology', documentType: 'technical', actorId: OWNER });
    const v2 = await ctx.db.queryOne<{ content: string; needs_confirmation_count: number }>(
      `SELECT content, needs_confirmation_count FROM draft_versions WHERE id = ?`,
      [second.draftVersionId]
    );
    expect(v2!.content).toContain(`Checked by Eng. Sara, delivery lead. [Team: ${saved.id}]`);
    // The confirmed line had one marker; every other marker is still there.
    expect(Number(v2!.needs_confirmation_count)).toBe(countNeedsConfirmation(v1!.content) - countNeedsConfirmation(target.rawLine));
  });

  it('keeps another tenant out of a section’s details', async () => {
    const res = await getDetails(buildAuthedRequest({ url, method: 'GET', userId: 'usr_owner_b', tenantId: 'ten_demo_jeddah' }), params);
    expect([401, 403, 404]).toContain(res.status);
  });

  it('links requirements again when their section was replaced, and leaves linked ones alone', async () => {
    await ctx.db.execute(`UPDATE extracted_requirements SET mapped_section_key = 'gone_section' WHERE id = 'req_demo_03' AND tenant_id = ?`, [TENANT]);
    const db = (await ensureDbReady()).forTenant(TENANT);
    const before = await ctx.db.queryOne<{ mapped_section_key: string }>(`SELECT mapped_section_key FROM extracted_requirements WHERE id = 'req_demo_01'`);
    const out = await remapOrphanedRequirements(db, TENANT, BID);
    expect(out.checked).toBeGreaterThanOrEqual(1);
    const moved = await ctx.db.queryOne<{ mapped_section_key: string | null }>(`SELECT mapped_section_key FROM extracted_requirements WHERE id = 'req_demo_03'`);
    expect(moved?.mapped_section_key).not.toBe('gone_section');
    expect(moved?.mapped_section_key).toBe('delivery_methodology');
    const after = await ctx.db.queryOne<{ mapped_section_key: string }>(`SELECT mapped_section_key FROM extracted_requirements WHERE id = 'req_demo_01'`);
    expect(after?.mapped_section_key).toBe(before?.mapped_section_key);
  });

  it('explains an empty requirement list instead of saying "nothing mapped"', async () => {
    await ctx.db.execute(`DELETE FROM extracted_requirements WHERE bid_id = ? AND tenant_id = ?`, [BID, TENANT]);
    const db = (await ensureDbReady()).forTenant(TENANT);
    const run = await runScopedDraftSectionStage({ db, tenantId: TENANT, bidId: BID, sectionKey: 'delivery_methodology', documentType: 'technical', actorId: OWNER });
    const v = await ctx.db.queryOne<{ content: string }>(`SELECT content FROM draft_versions WHERE id = ?`, [run.draftVersionId]);
    expect(v!.content).toContain('No requirements have been read from the tender files of this bid yet');
    expect(v!.content).toContain('Delivery Plan, Methodology & Team Governance');
    expect(v!.content).not.toContain('Executive Scope & Technical Approach');
  });

  it('extractCitations ignores team citations when the caller does not check them', () => {
    const c = extractCitations('Text [Team: cd_x]', { accessibleAssetIds: new Set(), accessibleSourceFileIds: new Set() });
    expect(c.unknownIds).toEqual([]);
  });
});

describe('details in a table row', () => {
  it('fills the cell that holds the marker and keeps the other columns', () => {
    const row = '| REQ-003 | Complete Phase 1 in 12 weeks. [Source: sf_1, p.1, S 2.1] | [NEEDS CONFIRMATION] Confirm technical approach. |';
    const out = resolveConfirmationInContent(row, 0, 'Phase 1 in 10 weeks | two sprints', 'cd_t');
    expect(out).toBe('| REQ-003 | Complete Phase 1 in 12 weeks. [Source: sf_1, p.1, S 2.1] | Phase 1 in 10 weeks / two sprints [Team: cd_t] |');
  });
});

describe('mapping by the tender’s own wording', () => {
  it('uses the tender heading and clause, so form sections get their requirements', async () => {
    const { computeRequirementSectionMappings } = await import('@/server/services/template-analyzer');
    const sections = [
      { section_key: 'technical_cover_letter', title: 'Letter of Submission', document_type: 'technical' as const },
      { section_key: 'resource_manpower_plan', title: 'Form H: Staffing Plan', document_type: 'technical' as const },
      { section_key: 'team_cvs', title: 'Form M: Resumes of Key Personnel', document_type: 'technical' as const },
      { section_key: 'hse_plan', title: 'Forms L and L-1: Safety Program and Questionnaire', document_type: 'technical' as const },
      { section_key: 'technical_architecture', title: 'Form O: Technical Data', document_type: 'technical' as const },
    ];
    const reqs = [
      { id: 'a', text: 'The contractor shall provide a project manager with at least 10 years of experience.', category: 'General', location_section: 'Key Personnel', citation_quote: '' },
      { id: 'b', text: 'Provide the number of workers per trade for each month.', category: 'General', location_section: '5.2 Manpower', citation_quote: '' },
      { id: 'c', text: 'يجب تقديم خطة السلامة والصحة المهنية قبل بدء الأعمال', category: 'Compliance', location_section: 'السلامة', citation_quote: '' },
      { id: 'd', text: 'Crane capacity shall be stated.', category: 'Technical', location_section: 'Technical Specifications', citation_quote: '' },
    ];
    const byId = new Map(computeRequirementSectionMappings(reqs, sections).map((m) => [m.requirementId, m.mappedSectionKey]));
    expect(byId.get('a')).toBe('team_cvs');
    expect(byId.get('b')).toBe('resource_manpower_plan');
    expect(byId.get('c')).toBe('hse_plan');
    expect(byId.get('d')).toBe('technical_architecture');
    expect([...byId.values()]).not.toContain('technical_cover_letter');
  });

  it('gives the agents the section a requirement fits now, without saving anything', async () => {
    const { effectiveSectionKeys } = await import('@/server/services/confirmation-details');
    const map = effectiveSectionKeys(
      [
        { stable_code: 'REQ-001', text: 'Safety program', category: 'Compliance', mapped_section_key: 'removed_key', location_section: 'HSE' },
        { stable_code: 'REQ-002', text: 'Anything', category: 'General', mapped_section_key: 'team_cvs' },
      ],
      [
        { section_key: 'hse_plan', title: 'Safety Program' },
        { section_key: 'team_cvs', title: 'Resumes' },
      ]
    );
    expect(map.get('REQ-001')).toBe('hse_plan');
    expect(map.get('REQ-002')).toBe('team_cvs');
  });

  it('writes the tender’s own clause in the traceability table and sends it to the model', async () => {
    const ctx = await setupIsolatedTestEnv();
    try {
      const db = (await ensureDbReady()).forTenant(TENANT);
      const run = await runScopedDraftSectionStage({ db, tenantId: TENANT, bidId: BID, sectionKey: 'delivery_methodology', documentType: 'technical', actorId: OWNER });
      const v = await ctx.db.queryOne<{ content: string }>(`SELECT content FROM draft_versions WHERE id = ?`, [run.draftVersionId]);
      expect(v!.content).toContain('2.1 The vendor SHALL complete Phase 1 Core Portal and Identity Integration within 12 weeks of contract kickoff.');
    } finally {
      await ctx.cleanup();
    }
    const prompt = buildTechnicalDraftPrompt({
      bidTitle: 'B',
      customerName: 'C',
      sectionTitle: 'S',
      language: 'en',
      requirements: [{ code: 'REQ-1', framedText: 'summary', status: 'unreviewed', framedResponse: null, framedQuote: 'QUOTE', heading: '2.1 Scope' }],
      evidence: [],
      formPoints: [],
    });
    expect(prompt).toContain('under the tender heading "2.1 Scope"');
    expect(prompt).toContain('Tender wording (verbatim; keep its terms):\nQUOTE');
  });
});
