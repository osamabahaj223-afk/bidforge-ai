import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request, undefined, undefined, {
    allowUnchangedPassword: true,
    allowUnenrolledMfa: true,
  });
  if (!auth.ok) return auth.response;
  return NextResponse.json({ user: auth.session });
}
