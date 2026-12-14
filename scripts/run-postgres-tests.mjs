// Runs the full test suite against PostgreSQL (schema owner for setup, restricted runtime role
// for the application, so Row-Level Security is exercised). Needs a superuser URL in
// TEST_POSTGRES_ADMIN_URL; `docker compose run --rm tools npm run test:postgres` provides one.
import { spawnSync } from 'node:child_process';

const adminUrl = process.env.TEST_POSTGRES_ADMIN_URL;
if (!adminUrl) {
  console.error('TEST_POSTGRES_ADMIN_URL is not set. Run: docker compose run --rm tools npm run test:postgres');
  process.exit(1);
}

const res = spawnSync('npx', ['vitest', 'run', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, TEST_DATABASE_URL: adminUrl },
  shell: process.platform === 'win32',
});
process.exit(res.status ?? 1);
