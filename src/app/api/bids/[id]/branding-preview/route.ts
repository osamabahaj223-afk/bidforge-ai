import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { getConfig } from '@/server/config';
import { ensureDbReady } from '@/server/db';
import { runWithTenantContext } from '@/server/db/tenant-context';
import { renderBrandingPreviewHtml, resolveProfileBrandingPayload } from '@/server/services/branding';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  return runWithTenantContext(auth.session.tenantId, async () => {
    const db = await ensureDbReady();

  const bid = await db.queryOne<{
    id: string;
    title: string;
    customer_name: string;
    opportunity_code: string;
    company_profile_id: string | null;
  }>(
    `SELECT id, title, customer_name, opportunity_code, company_profile_id FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, auth.session.tenantId]
  );

  if (!bid) {
    return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  }

  const profileOverride = request.nextUrl.searchParams.get('profileId');
  const branding = await resolveProfileBrandingPayload({
    db,
    tenantId: auth.session.tenantId,
    companyProfileId: profileOverride ?? bid.company_profile_id,
  });

  if (!branding) {
    return NextResponse.json({ error: 'No enabled company profile found for tenant' }, { status: 404 });
  }

  let logoDataUri: string | null = null;
  if (branding.logoStorageKey && branding.logoMimeType) {
    const cfg = getConfig();
    const fullPath = path.join(cfg.storageRoot, branding.logoStorageKey);
    if (fs.existsSync(fullPath)) {
      const b64 = fs.readFileSync(fullPath).toString('base64');
      logoDataUri = `data:${branding.logoMimeType};base64,${b64}`;
    }
  }

  const previewHtml = renderBrandingPreviewHtml({
    branding,
    bidTitle: bid.title,
    customerName: bid.customer_name,
    opportunityCode: bid.opportunity_code,
    logoDataUri,
    isDraftPreview: true,
  });

  return NextResponse.json({ branding, previewHtml });
  });
}
