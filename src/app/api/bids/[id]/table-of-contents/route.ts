import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { loadGulfSettings } from '@/server/services/gulf-envelopes';
import { COUNTRIES, type CountryCode } from '@/lib/gulf-tender/countries';
import {
  buildTableOfContents,
  countryFromJurisdiction,
  offerLanguage,
  type TocEntry,
  type TocHeading,
} from '@/lib/gulf-tender/proposal-sections';
import { outlineFor } from '@/lib/gulf-tender/section-outline';
import { arabicSectionTitle, englishSectionTitle } from '@/lib/section-titles';

/**
 * The bid's table of contents in English and Arabic: the sections the bid has now, numbered as
 * they will be exported, with the standard sub-headings of each; and the full standard contents of
 * a technical and a financial offer for the bid's country, so missing sections are easy to see.
 */

interface BidTocEntry extends TocHeading {
  key: string;
  optional: boolean;
  children: TocHeading[];
}

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const tenantId = auth.session.tenantId;
  const db = await tenantDb(tenantId);
  const bid = await db.queryOne<{ id: string; deadline: string; jurisdiction: string | null; response_language: string | null }>(
    `SELECT id, deadline, jurisdiction, response_language FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const stored = await loadGulfSettings(db, tenantId, { id: bid.id, deadline: bid.deadline });
  const country: CountryCode = stored.saved ? stored.country : countryFromJurisdiction(bid.jurisdiction);
  const language = offerLanguage(bid.response_language);

  const rows = await db.query<{
    section_key: string;
    title: string;
    title_ar: string | null;
    document_type: string;
    sort_order: number;
    is_optional: unknown;
  }>(
    `SELECT section_key, title, title_ar, document_type, sort_order, is_optional FROM draft_sections
     WHERE tenant_id = ? AND bid_id = ? ORDER BY document_type, sort_order`,
    [tenantId, bidId]
  );

  const forDoc = (documentType: 'technical' | 'commercial'): BidTocEntry[] =>
    rows
      .filter((r) => r.document_type === documentType)
      .map((r, i) => {
        const num = String(i + 1);
        return {
          key: r.section_key,
          num,
          titleEn: englishSectionTitle(r),
          titleAr: arabicSectionTitle(r),
          optional: r.is_optional === true || r.is_optional === 1 || r.is_optional === '1',
          children: outlineFor(r.section_key).map((c, j) => ({ num: `${num}.${j + 1}`, titleEn: c.en, titleAr: c.ar })),
        };
      });

  const standard: Record<'technical' | 'commercial', TocEntry[]> = {
    technical: buildTableOfContents('technical', country, language),
    commercial: buildTableOfContents('commercial', country, language),
  };

  return NextResponse.json({
    language,
    country: { code: country, nameEn: COUNTRIES[country].nameEn, nameAr: COUNTRIES[country].nameAr },
    bid: { technical: forDoc('technical'), commercial: forDoc('commercial') },
    standard,
    note:
      'Arabic headings follow the wording of Saudi government tender booklets. They have not yet been checked by a native reviewer with procurement experience. The tender’s instructions to bidders decide the final structure.',
  });
}
