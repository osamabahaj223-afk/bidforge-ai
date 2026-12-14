// Retention purge job. Run on a schedule (for example daily) with the same environment as the app:
//   npm run retention:purge                 report what would be removed (dry run)
//   npm run retention:purge -- --apply      actually remove it
// Works under either database role: every statement runs inside the owning tenant's context.
import { createAdapterFromConfig } from '../src/server/db';
import { purgeExpiredData } from '../src/server/services/privacy';

async function main() {
  const apply = process.argv.includes('--apply');
  const db = createAdapterFromConfig();
  try {
    const results = await purgeExpiredData(db, { dryRun: !apply });
    for (const r of results) {
      console.log(
        `${r.tenantId}: ${
          r.skippedLegalHold
            ? 'skipped (legal hold active)'
            : `${r.exportsPurged} export(s), ${r.supersededSourcesPurged} superseded source file(s)`
        }${apply || r.skippedLegalHold ? '' : ' would be purged (dry run)'}`
      );
    }
    console.log(apply ? 'Retention purge applied.' : 'Dry run only. Re-run with --apply to purge.');
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Retention purge failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
