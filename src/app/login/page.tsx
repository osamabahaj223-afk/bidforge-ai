import React from 'react';
import { LoginClient } from '@/components/LoginClient';
import { getConfig } from '@/server/config';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  const cfg = getConfig();
  const isLocalDemo = cfg.nodeEnv !== 'production' && cfg.enableDemoMode;
  let demoPassword: string | null = null;
  if (isLocalDemo) {
    const { DEMO_PASSWORD } = await import('@/server/db/seed');
    demoPassword = DEMO_PASSWORD;
  }
  return <LoginClient demoModeEnabled={isLocalDemo} demoPassword={demoPassword} />;
}
