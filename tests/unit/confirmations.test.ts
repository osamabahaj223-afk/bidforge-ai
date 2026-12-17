import { describe, expect, it } from 'vitest';
import {
  extractPendingConfirmations,
  resolveAllConfirmationsInContent,
  resolveConfirmationInContent,
} from '@/lib/confirmations';

describe('Pending Statement Confirmations Helper', () => {
  const sample = [
    '### Grounded Approach',
    '- Verified Zero-Trust Gateway [ka_demo_arch].',
    '- **Team & Dependencies:** Confirm availability of Senior Architect. [NEEDS CONFIRMATION]',
    '- [REQUIRED – COMPANY TO PROVIDE VERIFIED EVIDENCE] [NEEDS CONFIRMATION] Provide Nitaqat certificate.',
  ].join('\n');

  it('extracts both [NEEDS CONFIRMATION] and [REQUIRED – COMPANY TO PROVIDE VERIFIED EVIDENCE] statements', () => {
    const items = extractPendingConfirmations(sample);
    expect(items).toHaveLength(2);
    expect(items[0]?.kind).toBe('needs_confirmation');
    expect(items[0]?.lineIndex).toBe(2);
    expect(items[0]?.statement).toContain('Senior Architect');
    expect(items[1]?.kind).toBe('required_evidence');
    expect(items[1]?.lineIndex).toBe(3);
  });

  it('resolves a single statement with or without custom replacement text', () => {
    const items = extractPendingConfirmations(sample);
    const afterFirst = resolveConfirmationInContent(sample, items[0]!.lineIndex);
    expect(extractPendingConfirmations(afterFirst)).toHaveLength(1);
    expect(afterFirst).toContain('Confirm availability of Senior Architect.');
    expect(afterFirst).toContain('Verified Zero-Trust Gateway [ka_demo_arch].');

    const afterSecond = resolveConfirmationInContent(
      afterFirst,
      items[1]!.lineIndex,
      'Attached Nitaqat Platinum Certificate #NTQ-2026-01.'
    );
    expect(extractPendingConfirmations(afterSecond)).toHaveLength(0);
    expect(afterSecond).toContain('- Attached Nitaqat Platinum Certificate #NTQ-2026-01.');
  });

  it('resolves all pending confirmations in a section cleanly', () => {
    const resolved = resolveAllConfirmationsInContent(sample);
    expect(extractPendingConfirmations(resolved)).toHaveLength(0);
    expect(resolved).toContain('Verified Zero-Trust Gateway [ka_demo_arch].');
  });
});
