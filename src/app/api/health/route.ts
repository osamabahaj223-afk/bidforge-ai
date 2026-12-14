import { NextResponse } from 'next/server';
import { ensureDbReady } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Liveness/readiness probe. Deliberately reveals no configuration detail to anonymous callers. */
export async function GET() {
  try {
    const db = await ensureDbReady();
    await db.queryOne(`SELECT 1 AS ok`);
    return NextResponse.json({ status: 'ok' });
  } catch {
    return NextResponse.json({ status: 'unavailable' }, { status: 503 });
  }
}
