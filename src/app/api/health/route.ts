import { NextResponse } from 'next/server';
import { getConfig } from '@/server/config';
import { ensureDbReady } from '@/server/db';

export async function GET() {
  const cfg = getConfig();
  await ensureDbReady();
  return NextResponse.json({
    status: 'ok',
    service: 'bidforge-ai',
    dialect: cfg.dbDialect,
    demoMode: cfg.enableDemoMode,
    timestamp: new Date().toISOString(),
  });
}
