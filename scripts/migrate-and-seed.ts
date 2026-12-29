// One-shot schema job for container deployments: applies pending migrations and, only when
// ENABLE_DEMO_MODE=true, seeds the synthetic demo tenants. Run it with the schema-owner database
// role; the web application runs as the restricted role and never executes DDL.
import { createAdapterFromConfig } from '../src/server/db';
import { getConfig } from '../src/server/config';

async function main() {
  const cfg = getConfig();
  const db = createAdapterFromConfig();
  try {
    console.log(`Applying migrations (${db.dialect})...`);
    await db.runMigrations();
    console.log('Migrations are up to date.');
    // Authenticator seeds and workspace AI keys sealed under an old or published secret are sealed
    // again under this install's own keys (see src/server/security/reseal.ts).
    const { resealStoredSecrets } = await import('../src/server/security/reseal');
    const resealed = await resealStoredSecrets(db);
    console.log(
      `Stored secrets: ${resealed.mfaSecrets} authenticator seed(s) and ${resealed.aiKeys} AI key(s) sealed again; ${resealed.unreadable} could not be opened with any known secret.`
    );
    if (cfg.enableDemoMode) {
      const { ensureDemoPipelineRun, seedDemoDataIfEmpty } = await import('../src/server/db/seed');
      await seedDemoDataIfEmpty(db);
      await ensureDemoPipelineRun(db);
      console.log('Demo mode: synthetic demo data is present.');
    }
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Migration job failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
