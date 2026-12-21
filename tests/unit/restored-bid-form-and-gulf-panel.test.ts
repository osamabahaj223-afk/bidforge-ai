import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AR_CATALOGUE } from '@/lib/i18n/ar-catalogue';

// The 17 Dec 2026 merge silently dropped these from the screens while the API kept them.
// These checks make the next merge that drops them fail CI instead.
const root = path.resolve(__dirname, '..', '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('New bid form', () => {
  const src = read('src/components/DashboardClient.tsx');

  it('has the reference number and client or department fields', () => {
    expect(src).toContain('id="bid-ref"');
    expect(src).toContain('id="bid-dept"');
  });

  it('sends both fields when it creates the bid', () => {
    const body = src.slice(src.indexOf("fetch('/api/bids'"), src.indexOf("fetch('/api/bids'") + 1200);
    expect(body).toContain('referenceNumber: referenceNumber.trim()');
    expect(body).toContain('clientDepartment: clientDepartment.trim()');
  });

  it('has Arabic for every new label, hint and placeholder', () => {
    for (const key of ['Reference number', 'Client or department', 'BID-2026-014', 'Procurement department', 'Optional. Your internal reference.', 'Optional.']) {
      expect(src).toContain(`tr('${key}')`);
      expect(AR_CATALOGUE[key], `no Arabic for "${key}"`).toBeTruthy();
    }
  });
});

describe('Drafting screen', () => {
  it('shows the Gulf standard sections panel under the section list', () => {
    const src = read('src/components/bid/DraftingTab.tsx');
    expect(src).toContain("import { GulfSectionsPanel } from './GulfSectionsPanel'");
    expect(src).toMatch(/<GulfSectionsPanel ws=\{ws\} sectionCount=\{ws\.docSections\.length\} \/>/);
    expect(src).toContain('<BidContentsDialog bidId={ws.bidId} />');
  });
});
