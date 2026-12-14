import { createAdapterFromConfig } from '../src/server/db';

async function main() {
  const db = createAdapterFromConfig();
  console.log(`Running migrations for dialect: ${db.dialect}...`);
  await db.runMigrations();
  console.log('Migrations completed successfully.');
  await db.close();
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
