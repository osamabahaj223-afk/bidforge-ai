import { describe, expect, it } from 'vitest';
import {
  addLineToSection,
  addSection,
  groupBySection,
  hasSections,
  moveLineToSection,
  moveSection,
  nextSectionTitle,
  normalizeSectionTitle,
  removeSectionHeading,
  renameSection,
  sectionFigures,
} from '@/lib/commercial/boq-sections';
import { calculateEstimate } from '@/server/services/estimator';
import { EstimateLineItemSchema } from '@/lib/types';
import { extractBoqItemsFromBidSources } from '@/lib/boq-parser';
import { readSupplierQuote } from '@/lib/commercial/supplier-quote';
import { mergeQuotedLines } from '@/lib/commercial/quote-pricing';
import { renderFullProposalHtml } from '@/server/services/rich-formatter';
import { AR_CATALOGUE } from '@/lib/i18n/ar-catalogue';
import type { EstimateLine } from '@/components/bid/types';

const line = (id: string, section?: string) => ({ id, section });
const ids = (lines: Array<{ id: string; section?: string }>) => lines.map((l) => `${l.id}:${l.section ?? ''}`).join(' ');

describe('BOQ section headings (D-047)', () => {
  const lines = [line('a'), line('b', 'Firewalls'), line('c', 'Firewalls'), line('d', 'Switching'), line('e', 'Wireless')];

  it('groups consecutive lines under the same heading and keeps untitled lines apart', () => {
    expect(groupBySection(lines).map((g) => [g.title, g.start, g.end, g.lines.length])).toEqual([
      ['', 0, 1, 1],
      ['Firewalls', 1, 3, 2],
      ['Switching', 3, 4, 1],
      ['Wireless', 4, 5, 1],
    ]);
    expect(hasSections(lines)).toBe(true);
    expect(hasSections([line('x'), line('y', '   ')])).toBe(false);
    expect(normalizeSectionTitle('  Core   switching  ')).toBe('Core switching');
    expect(normalizeSectionTitle('x'.repeat(300))).toHaveLength(120);
  });

  it('renames, moves and removes a heading without losing a line', () => {
    expect(ids(renameSection(lines, 1, '  Next-gen firewalls '))).toBe('a: b:Next-gen firewalls c:Next-gen firewalls d:Switching e:Wireless');
    expect(ids(renameSection(lines, 1, '   '))).toBe(ids(lines));
    expect(ids(moveSection(lines, 3, -1))).toBe('a: d:Switching b:Firewalls c:Firewalls e:Wireless');
    expect(ids(moveSection(lines, 4, 1))).toBe(ids(lines));
    expect(ids(removeSectionHeading(lines, 3))).toBe('a: b:Firewalls c:Firewalls d:Firewalls e:Wireless');
    expect(ids(removeSectionHeading(lines, 0))).toBe(ids(lines));
  });

  it('adds sections and lines, and moves a line into another section', () => {
    expect(ids(addSection(lines, 'Licences', line('z')))).toBe(`${ids(lines)} z:Licences`);
    expect(ids(addLineToSection(lines, 1, line('z')))).toBe('a: b:Firewalls c:Firewalls z:Firewalls d:Switching e:Wireless');
    expect(ids(moveLineToSection(lines, 0, 3))).toBe('b:Firewalls c:Firewalls d:Switching a:Switching e:Wireless');
    expect(ids(moveLineToSection(lines, 4, 1))).toBe('a: b:Firewalls c:Firewalls e:Firewalls d:Switching');
    expect(nextSectionTitle(lines, 'Firewalls')).toBe('Firewalls 2');
    expect(nextSectionTitle(lines, 'New section')).toBe('New section');
  });

  it('keeps the totals unchanged and gives each section a subtotal that adds up to the subtotal', () => {
    const base = {
      roleCode: 'CUSTOM',
      unit: 'unit' as const,
      unitCostRate: '100.00',
      discountPct: '0',
      sourceRef: 'Quote',
    };
    const taxProfile = { profileName: 'VAT', vatEnabled: true, vatRatePct: '15', withholdingTaxPct: '0', requiresConfirmation: false };
    const flat = [
      { ...base, id: 'l1', roleName: 'Palo Alto PA-1410', quantity: '2', unitSellRate: '9000.20' },
      { ...base, id: 'l2', roleName: 'Palo Alto support', quantity: '2', unitSellRate: '760.10', discountPct: '10' },
      { ...base, id: 'l3', roleName: 'Cisco Catalyst 9300', quantity: '3', unitSellRate: '79976.60' },
    ];
    const sectioned = flat.map((l, i) => ({ ...l, section: i < 2 ? 'Firewalls' : 'Switching' }));
    const a = calculateEstimate({ lineItems: flat, overallDiscountPct: '0', taxProfile, marginFloorPct: '10' });
    const b = calculateEstimate({ lineItems: sectioned, overallDiscountPct: '0', taxProfile, marginFloorPct: '10' });
    expect(b.totalPrice).toBe(a.totalPrice);
    expect(b.subtotal).toBe(a.subtotal);
    expect(b.grossMarginPct).toBe(a.grossMarginPct);
    expect(b.sections.map((s) => [s.title, s.lineCount, s.grossSell, s.netSell])).toEqual([
      ['Firewalls', 2, '19520.60', '19368.58'],
      ['Switching', 1, '239929.80', '239929.80'],
    ]);
    expect(b.lineItems[0]!.section).toBe('Firewalls');
    expect(a.sections).toHaveLength(1);
    expect(a.sections[0]!.title).toBe('');
  });

  it('accepts a section title on a saved line and tidies it', () => {
    const parsed = EstimateLineItemSchema.parse({
      id: 'l1',
      roleCode: 'X',
      roleName: 'Item',
      quantity: '1',
      unitSellRate: '1',
      unitCostRate: '1',
      section: '  Wireless   access ',
    });
    expect(parsed.section).toBe('Wireless access');
    const none = EstimateLineItemSchema.parse({ id: 'l1', roleCode: 'X', roleName: 'Item', quantity: '1', unitSellRate: '1', unitCostRate: '1', section: '  ' });
    expect(none.section).toBeUndefined();
  });

  it('sums only lines the server has priced', () => {
    expect(sectionFigures([{ section: 'A', grossSell: '1.10', netSell: '1.00', lineCost: '0.50' }, { section: 'A' }])[0]!.grossSell).toBeNull();
  });

  it('reads heading rows in a tender BOQ as sections for "Load BOQ from docs"', () => {
    const result = extractBoqItemsFromBidSources([
      {
        id: 'sf_boq',
        original_name: 'BOQ.xlsx',
        extracted_pages_json: JSON.stringify([
          {
            page: 1,
            text: [
              'Sheet: BOQ',
              'Row 1: Item # | Description | Unit | Qty | Unit Rate',
              'Row 2: A | FIREWALLS | | |',
              'Row 3: A.1 | Palo Alto PA-1410 | unit | 2 | ',
              'Row 4: A.2 | Palo Alto threat licence | unit | 2 | ',
              'Row 5: B | SWITCHING | | |',
              'Row 6: B.1 | Cisco Catalyst 9300 48 port | unit | 3 | ',
            ].join('\n'),
          },
        ]),
      },
    ]);
    expect(result.lineItems.map((l) => [l.roleName, l.section])).toEqual([
      ['Palo Alto PA-1410', 'FIREWALLS'],
      ['Palo Alto threat licence', 'FIREWALLS'],
      ['Cisco Catalyst 9300 48 port', 'SWITCHING'],
    ]);
    expect(result.boqItems.map((i) => i.section)).toEqual(['FIREWALLS', 'FIREWALLS', 'SWITCHING']);
  });

  it('keeps the headings of a supplier quotation and groups new estimate lines under them', () => {
    const draft = readSupplierQuote({
      pages: [{ page: 1, text: 'Quotation' }],
      tables: [
        {
          source: 'xlsx:Quote',
          headers: ['S.No', 'Description', 'Qty', 'Unit', 'Unit Price (SAR)', 'Total (SAR)'],
          rows: [
            ['', 'Firewalls', '', '', '', ''],
            ['1', 'Palo Alto PA-1410', '2', 'Nos', '9,000.20', '18,000.40'],
            ['', 'Wireless', '', '', '', ''],
            ['2', 'Cisco Meraki MR46', '12', 'Nos', '1,450.25', '17,403.00'],
            ['', 'Sub Total', '', '', '', '35,403.40'],
          ],
        },
      ],
    });
    expect(draft.lines.map((l) => [l.description, l.section])).toEqual([
      ['Palo Alto PA-1410', 'Firewalls'],
      ['Cisco Meraki MR46', 'Wireless'],
    ]);
    const merged = mergeQuotedLines<EstimateLine>(
      [],
      draft.lines.map((l, i) => ({
        supplierQuoteId: `sq${i}`,
        targetLineId: null,
        itemCode: l.itemCode,
        description: l.description,
        quantity: l.quantity,
        unit: 'unit',
        unitCostRate: l.unitCost,
        unitSellRate: l.unitCost,
        sourceRef: 'Quotation',
        section: l.section,
      })),
      'seed'
    );
    expect(merged.map((l) => l.section)).toEqual(['Firewalls', 'Wireless']);
  });

  it('prints a heading and a section total in the commercial pricing table', () => {
    const html = renderFullProposalHtml({
      documentType: 'commercial',
      title: 'Network refresh',
      customerName: 'Ministry',
      opportunityCode: 'T-1',
      deadline: '2027-02-01T09:00:00Z',
      currency: 'SAR',
      versionNumber: 1,
      versionHash: 'abcdef123456',
      isDraftWatermark: true,
      branding: null,
      logoDataUri: null,
      templateConfig: null,
      sections: [],
      estimate: {
        subtotal: '300.00',
        discountTotal: '0.00',
        taxAmount: '45.00',
        totalPrice: '345.00',
        assumptions: '',
        exclusions: '',
        lineItems: [
          { roleName: 'Firewall', quantity: '1', unit: 'unit', unitSellRate: '100.00', netSell: '100.00', section: 'Firewalls' },
          { roleName: 'Licence', quantity: '1', unit: 'unit', unitSellRate: '50.00', netSell: '50.00', section: 'Firewalls' },
          { roleName: 'Switch', quantity: '1', unit: 'unit', unitSellRate: '150.00', netSell: '150.00', section: 'Switching <b>' },
        ],
      },
      sourceLookup: new Map(),
    });
    expect(html).toContain('Section total: Firewalls');
    expect(html).toContain('Section total: Switching &lt;b&gt;');
    expect(html).not.toContain('Switching <b>');
  });

  it('has Arabic for every new screen text', () => {
    for (const key of [
      'Add section',
      'New section',
      'Lines without a section',
      'Lines without a section: type a heading',
      'Add line here',
      'Move to section…',
      'Remove heading (its lines stay)',
      'Subtotal shows after you calculate and save',
      'Section: {0}',
    ]) {
      expect(AR_CATALOGUE[key], key).toBeTruthy();
    }
  });
});
