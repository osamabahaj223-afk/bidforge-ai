import { describe, expect, it } from 'vitest';
import { calculateEstimate } from '@/server/services/estimator';

describe('Deterministic Estimator (decimal.js)', () => {
  const baseLine = {
    id: 'l1',
    roleCode: 'SOL_ARCH',
    roleName: 'Solution Architect',
    quantity: '10',
    unit: 'day' as const,
    unitSellRate: '4000.00',
    unitCostRate: '2500.00',
    discountPct: '0',
    sourceRef: 'Phase 1',
  };

  it('calculates subtotal, discounts, VAT, gross margin, and markup accurately without float drift', () => {
    const res = calculateEstimate({
      lineItems: [
        baseLine,
        {
          id: 'l2',
          roleCode: 'DEV',
          roleName: 'Developer',
          quantity: '3',
          unit: 'day',
          unitSellRate: '1000.10',
          unitCostRate: '600.05',
          discountPct: '10',
          sourceRef: 'Phase 2',
        },
      ],
      overallDiscountPct: '5',
      taxProfile: {
        profileName: 'Sample KSA VAT 15%',
        vatEnabled: true,
        vatRatePct: '15.00',
        withholdingTaxPct: '0',
        requiresConfirmation: true,
      },
      marginFloorPct: '22.00',
    });

    // l1 gross = 40000.00, l2 gross = 3000.30, l2 disc = 300.03 -> l2 net = 2700.27
    // subtotal = 43000.30, after line disc = 42700.27
    // overall disc 5% = 2135.0135 -> totalDisc = 2435.0435 -> 2435.04
    // taxable = 42700.27 - 2135.0135 = 40565.2565 -> 40565.26
    // deliveryCost = 25000 + 1800.15 = 26800.15
    // grossProfit = 40565.2565 - 26800.15 = 13765.1065
    // margin = 13765.1065 / 40565.2565 * 100 = 33.93%
    // markup = 13765.1065 / 26800.15 * 100 = 51.36%
    expect(res.subtotal).toBe('43000.30');
    expect(res.taxableAmount).toBe('40565.26');
    expect(res.taxAmount).toBe('6084.79');
    expect(res.totalPrice).toBe('46650.05');
    expect(res.deliveryCost).toBe('26800.15');
    expect(res.grossMarginPct).toBe('33.93');
    expect(res.markupPct).toBe('51.36');
    expect(res.belowFloor).toBe(false);
    expect(res.requiresConfirmation).toBe(true);
  });

  it('omits VAT when tax profile has vatEnabled=false', () => {
    const res = calculateEstimate({
      lineItems: [baseLine],
      overallDiscountPct: '0',
      taxProfile: {
        profileName: 'Zero-Rated / Exempt Profile',
        vatEnabled: false,
        vatRatePct: '15.00',
        withholdingTaxPct: '0',
        requiresConfirmation: false,
      },
      marginFloorPct: '22.00',
    });
    expect(res.taxAmount).toBe('0.00');
    expect(res.totalPrice).toBe('40000.00');
    expect(res.requiresConfirmation).toBe(false);
  });

  it('flags belowFloor when gross margin falls beneath configurable threshold', () => {
    const res = calculateEstimate({
      lineItems: [
        {
          ...baseLine,
          unitSellRate: '3000.00',
          unitCostRate: '2600.00', // 13.33% margin < 22%
        },
      ],
      overallDiscountPct: '0',
      taxProfile: {
        profileName: 'Sample',
        vatEnabled: true,
        vatRatePct: '15.00',
        withholdingTaxPct: '0',
        requiresConfirmation: true,
      },
      marginFloorPct: '22.00',
    });
    expect(res.grossMarginPct).toBe('13.33');
    expect(res.belowFloor).toBe(true);
  });

  it('rejects negative rates or discounts above 100%', () => {
    expect(() =>
      calculateEstimate({
        lineItems: [{ ...baseLine, unitSellRate: '-100' }],
        overallDiscountPct: '0',
        taxProfile: {
          profileName: 'Sample',
          vatEnabled: false,
          vatRatePct: '0',
          withholdingTaxPct: '0',
          requiresConfirmation: true,
        },
        marginFloorPct: '22.00',
      })
    ).toThrow();
  });

  it('flags 100% discount with positive cost as -100% margin belowFloor and handles zero cost cleanly', () => {
    const fullDisc = calculateEstimate({
      lineItems: [{ ...baseLine, discountPct: '100' }],
      overallDiscountPct: '0',
      taxProfile: {
        profileName: 'Sample',
        vatEnabled: false,
        vatRatePct: '0',
        withholdingTaxPct: '0',
        requiresConfirmation: false,
      },
      marginFloorPct: '22.00',
    });
    expect(fullDisc.taxableAmount).toBe('0.00');
    expect(fullDisc.grossMarginPct).toBe('-100.00');
    expect(fullDisc.belowFloor).toBe(true);

    const zeroCost = calculateEstimate({
      lineItems: [{ ...baseLine, unitCostRate: '0' }],
      overallDiscountPct: '0',
      taxProfile: {
        profileName: 'Sample',
        vatEnabled: false,
        vatRatePct: '0',
        withholdingTaxPct: '0',
        requiresConfirmation: false,
      },
      marginFloorPct: '22.00',
    });
    expect(zeroCost.grossMarginPct).toBe('100.00');
    expect(zeroCost.markupPct).toBe('0.00');
  });

  it('rejects non-finite numeric strings', () => {
    expect(() =>
      calculateEstimate({
        lineItems: [{ ...baseLine, quantity: 'Infinity' }],
        overallDiscountPct: '0',
        taxProfile: {
          profileName: 'Sample',
          vatEnabled: false,
          vatRatePct: '0',
          withholdingTaxPct: '0',
          requiresConfirmation: false,
        },
        marginFloorPct: '22.00',
      })
    ).toThrow();
  });
});
