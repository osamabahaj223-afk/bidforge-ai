import { NextRequest, NextResponse } from 'next/server';
import { publicPlanCatalogue } from '@/lib/subscriptions/plans';
import { requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { isPlatformOwner, listCompanies, platformSummary } from '@/server/services/subscriptions';

/** Every company's subscription, for the platform owner only (PLATFORM_OWNER_EMAILS). */
export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage');
  if (!auth.ok) return auth.response;
  if (!isPlatformOwner(auth.session)) return NextResponse.json({ error: 'Only the platform owner can see every company.' }, { status: 403 });
  const companies = await listCompanies(await ensureDbReady());
  return NextResponse.json({ companies, summary: platformSummary(companies), plans: publicPlanCatalogue() });
}
