import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';

const PreferencesSchema = z.object({
  preferredLanguage: z.enum(['en', 'ar']),
});

export async function PATCH(request: NextRequest) {
  const auth = await requireApiAuth(request, undefined, { name: 'account_prefs', limit: 60, windowMs: 60_000 }, {
    allowUnchangedPassword: true,
    allowUnenrolledMfa: true,
  });
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = PreferencesSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid language preference', details: parsed.error.flatten() }, { status: 400 });
  }

  await auth.db.execute(
    `UPDATE users SET preferred_language = ? WHERE id = ?`,
    [parsed.data.preferredLanguage, auth.session.userId]
  );

  return NextResponse.json({ preferredLanguage: parsed.data.preferredLanguage });
}
