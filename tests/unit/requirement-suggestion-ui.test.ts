import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@/lib/i18n';
import { ToastProvider } from '@/components/ui/Toast';
import { RequirementItem, type RowSuggestion } from '@/components/bid/RequirementsTab';

const DISC =
  'DISCLAIMER: Network point counts and site layouts must be checked and verified by the vendor against the official floor plan. All quantities are subject to site walk.';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ws: any = { pending: null, busy: false, sourceLookup: new Map([['sf_1', 'Vendor_RFQ_Submission_Form-v8.xlsx']]), addSection: async () => {}, updateRequirement: async () => {} };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const req: any = {
  id: 'r2', stable_code: 'REQ-002', trace_code: null, text: `${DISC} | ${DISC.slice(0, 100)}`, citation_quote: `Row 2: ${DISC} | ${DISC.slice(0, 100)}`,
  category: 'Commercial', mandatory: 1, review_status: 'unreviewed', response_text: '', interpretation: '', evidence_text: '',
  source_file_id: 'sf_1', location_page: 1, location_section: 'Page 1', mapped_section_key: 'rate', mapped_document_type: 'commercial', origin_type: 'source_extracted', stale: 0,
};
const suggestion: RowSuggestion = {
  requirementId: 'r2', code: 'REQ-002', generator: 'rules',
  interpretation: 'A condition the client sets and the bidder accepts (REQ-002).',
  evidence: '',
  responseNote: 'We acknowledge and accept this condition (REQ-002).',
  compliance: { position: 'compliant', reason: 'It is a condition to accept, not something you have to prove.' },
  missing: ['The section of the proposal that answers this requirement.'],
  sources: [{ kind: 'requirement', label: 'REQ-002' }],
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sections: any[] = [{ id: 's', section_key: 'rate', title: 'Rate Breakdown', section_number: '8.', document_type: 'commercial' }];

function render(lang: 'en' | 'ar', s?: RowSuggestion) {
  const row = React.createElement(RequirementItem, {
    ws, req, sections, readOnly: false, suggestion: s, suggesting: false, canSuggest: true, onSuggest: () => {}, onDismiss: () => {},
  });
  return renderToStaticMarkup(
    // The providers type `children` as a required prop, so it is passed as one here.
    // eslint-disable-next-line react/no-children-prop
    React.createElement(I18nProvider, { initialLanguage: lang, persist: false, children: React.createElement(ToastProvider, { children: React.createElement('ul', null, row) }) })
  );
}

describe('requirement row with suggestions', () => {
  it('shows the merged-cell note once, the Suggest button, and each suggestion with Use, Edit first and Dismiss', () => {
    const html = render('en', suggestion);
    expect(html.split('DISCLAIMER').length - 1).toBe(2); // once in the requirement text, once in the quote
    expect(html).toContain('Suggest with AI');
    expect(html).toContain('Suggestion from the tender, not saved');
    expect(html).toContain('A condition the client sets and the bidder accepts (REQ-002).');
    expect(html).toContain('Suggested compliance position: Compliant');
    expect(html).toContain('Use this position');
    expect(html).toContain('Edit first');
    expect(html).toContain('Nothing in the approved knowledge library proves this yet');
    expect(html).toContain('Still needed from you');
  });

  it('shows no suggestion boxes before one is asked for', () => {
    const html = render('en');
    expect(html).not.toContain('not saved');
    expect(html).toContain('Suggest with AI');
  });

  it('labels everything in Arabic', () => {
    const html = render('ar', suggestion);
    expect(html).toContain('اقتراح بالذكاء الاصطناعي');
    expect(html).toContain('اقتراح من المنافسة، غير محفوظ');
    expect(html).toContain('استخدم هذا الموقف');
    expect(html).toContain('عدّل أولًا');
  });
});
