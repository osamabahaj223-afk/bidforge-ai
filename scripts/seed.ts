import { createAdapterFromConfig } from '../src/server/db';
import { seedDemoDataIfEmpty } from '../src/server/db/seed';

async function main() {
  const db = createAdapterFromConfig();
  await db.runMigrations();
  await seedDemoDataIfEmpty(db);
  console.log('Synthetic demo data seeded (if empty).');
  await db.close();
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
