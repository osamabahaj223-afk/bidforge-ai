import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import {
  EXTERNAL_AI_NOTICE_POINTS,
  EXTERNAL_AI_NOTICE_VERSION,
  getPrivacySettings,
  savePrivacySettings,
} from '@/server/services/data-protection';

/** Workspace personal data settings: data location, privacy contact and DPO, and the external AI notice. */
export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage');
  if (!auth.ok) return auth.response;
  const settings = await getPrivacySettings(auth.db, auth.session.tenantId);
  return NextResponse.json({ settings, notice: { version: EXTERNAL_AI_NOTICE_VERSION, points: EXTERNAL_AI_NOTICE_POINTS } });
}

const Email = z.union([z.literal(''), z.string().trim().email().max(200)]);
const UpdateSchema = z.object({
  dataLocation: z.enum(['consent_required', 'ksa_only']).optional(),
  controllerName: z.string().trim().max(200).optional(),
  privacyContactEmail: Email.optional(),
  dpoName: z.string().trim().max(200).optional(),
  dpoEmail: Email.optional(),
});

export async function PATCH(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage', { name: 'admin_privacy', limit: 20, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const parsed = UpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Check the privacy settings: emails must be valid addresses.' }, { status: 400 });
  const settings = await savePrivacySettings(auth.db, auth.session.tenantId, auth.session.userId, parsed.data);
  return NextResponse.json({ settings, notice: { version: EXTERNAL_AI_NOTICE_VERSION, points: EXTERNAL_AI_NOTICE_POINTS } });
}
