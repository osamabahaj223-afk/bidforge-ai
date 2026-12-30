import { describe, expect, it } from 'vitest';
import { checkModelDraft, templateDraft, type DraftContext } from '@/server/services/suggest-draft';
import { countPlaceholders, hasUnfilledPlaceholder } from '@/lib/draft-placeholders';

const base: DraftContext = {
  lang: 'en',
  sectionTitle: 'Cover Page',
  statement: 'None of the 73 tender requirements is linked to or matches this section.',
  documentType: 'technical',
  company: 'Najd Systems & Advisory',
  customer: 'Ministry of Example',
  project: 'Digital Services Platform',
  reference: 'T-2026-114',
  buyerSector: 'government',
};

describe('Suggest with AI drafts', () => {
  const titles = [
    'Cover Page',
    'Technical Submission Letter',
    'Table of Contents',
    'Executive Summary & Scope Overview',
    'Bidder Profile and Company Information',
    'Legal Registration and Saudi Presence',
    'Information Security and Cybersecurity',
    'Implementation Methodology',
    'Project Team and CVs',
    'Project Schedule',
    'Quality Assurance',
    'HSE Plan',
    'Some Section Nobody Planned For',
  ];

  it.each(titles)('always gives text with a placeholder for "%s"', (sectionTitle) => {
    for (const lang of ['en', 'ar'] as const) {
      const text = templateDraft({ ...base, sectionTitle, lang });
      expect(text.length).toBeGreaterThan(40);
      expect(hasUnfilledPlaceholder(text)).toBe(true);
      // Only figures the bid record holds (the tender reference) may appear outside a placeholder.
      const outside = text.replace(/\[(?:ADD|أضف):[^\]]*\]/g, '').replace(base.reference, '');
      expect(outside).not.toMatch(/\d/);
    }
  });

  it('uses the bid record and asks for the licence numbers in the legal section', () => {
    const text = templateDraft({ ...base, sectionTitle: 'Legal Registration and Saudi Presence' });
    expect(text).toContain('Najd Systems & Advisory');
    expect(text).toContain('[ADD: CR number and expiry date]');
    expect(text).toContain('Etimad');
    expect(templateDraft({ ...base, sectionTitle: 'Legal Registration and Saudi Presence', buyerSector: 'private' })).not.toContain('Etimad');
  });

  it('accepts a model draft with placeholders and adds one when it has none', () => {
    const ok = checkModelDraft('Najd Systems & Advisory submits this proposal for the Digital Services Platform, led by [ADD: name].', base);
    expect(ok.ok).toBe(true);
    const none = checkModelDraft('Najd Systems & Advisory will deliver the Digital Services Platform with a careful, staged approach.', base);
    expect(none.ok && countPlaceholders(none.text)).toBe(1);
  });

  it('refuses model drafts with figures, prices, citations or claimed certificates', () => {
    expect(checkModelDraft('We have delivered 25 similar projects across the Kingdom for government clients.', base).ok).toBe(false);
    expect(checkModelDraft('The service costs SAR 40,000 per month and covers everything the client needs.', base).ok).toBe(false);
    expect(checkModelDraft('The tender asks for a cover page with the company name and logo (REQ-003).', base).ok).toBe(false);
    expect(checkModelDraft('Najd Systems & Advisory is certified to the national cybersecurity controls for this work.', base).ok).toBe(false);
  });
});

describe('Suggest with AI drafts for commercial sections', () => {
  it('uses the commercial template for payment sections, with no figure', () => {
    const text = templateDraft({ ...base, documentType: 'commercial', sectionTitle: 'Payment Milestones & Proposal Validity' });
    expect(text).toContain('bill of quantities');
    expect(text.replace(base.reference, '')).not.toMatch(/\d/);
  });
});
