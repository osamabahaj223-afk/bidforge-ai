// Verifies the tamper-evident audit chain of every tenant (run after a restore, or on a schedule):
//   npm run audit:verify
// Exits non-zero if any chain is broken.
import { createAdapterFromConfig } from '../src/server/db';
import { verifyAuditChain } from '../src/server/services/audit';

async function main() {
  const db = createAdapterFromConfig();
  let broken = 0;
  try {
    const tenants = await db.query<{ id: string }>(`SELECT id FROM tenants ORDER BY id`);
    for (const t of tenants) {
      const res = await verifyAuditChain(db.forTenant(t.id), t.id);
      if (res.valid) {
        console.log(`${t.id}: OK (${res.totalEvents} events)`);
      } else {
        broken += 1;
        console.error(`${t.id}: BROKEN at ${res.brokenAtEventId}: ${res.reason}`);
      }
    }
  } finally {
    await db.close();
  }
  if (broken > 0) process.exit(2);
}

main().catch((err) => {
  console.error('Audit verification failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
