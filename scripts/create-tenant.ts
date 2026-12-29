// Creates a real (non-demo) workspace and its first admin. Run with the schema-owner database
// role, for example from the migration image:
//
//   npx tsx scripts/create-tenant.ts --name "Acme Systems" --slug acme \
//     --admin-email admin@acme.example --admin-name "A. Admin" --margin-floor 20 \
//     [--plan starter|professional|enterprise] [--trial-days 30] [--no-plan]
//
// The company starts on a free pilot (trial) of the chosen plan, Professional and 30 days unless
// given; --no-plan leaves it without a plan (no limits) for the platform owner to set later.
//
// The admin's temporary password is printed once. Nothing is defaulted silently: the margin floor
// must be given, the tax profile starts unconfigured ("Requires Authorized Review"), the model
// provider starts as the template engine with external inference off, and the rate card starts
// empty so every cost line is flagged until an approved rate card version exists.
import crypto from 'node:crypto';
import { createAdapterFromConfig } from '../src/server/db';
import { hashPassword, randomId } from '../src/server/security/crypto';
import { recordAuditEvent } from '../src/server/services/audit';
import { startTrial } from '../src/server/services/subscriptions';
import { DEFAULT_TRIAL_DAYS, MAX_TRIAL_DAYS, isPlanCode } from '../src/lib/subscriptions/plans';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function required(name: string): string {
  const v = arg(name)?.trim();
  if (!v) {
    console.error(`Missing --${name}`);
    process.exit(1);
  }
  return v;
}

async function main() {
  const name = required('name');
  const slug = required('slug').toLowerCase();
  const adminEmail = required('admin-email').toLowerCase();
  const adminName = required('admin-name');
  const marginFloor = required('margin-floor');
  const currency = arg('currency') ?? 'SAR';
  const jurisdiction = arg('jurisdiction') ?? 'KSA';

  const noPlan = process.argv.includes('--no-plan');
  const plan = arg('plan') ?? 'professional';
  const trialDays = Number(arg('trial-days') ?? DEFAULT_TRIAL_DAYS);
  if (!noPlan && !isPlanCode(plan)) throw new Error('--plan must be starter, professional or enterprise');
  if (!noPlan && (!Number.isInteger(trialDays) || trialDays < 1 || trialDays > MAX_TRIAL_DAYS)) {
    throw new Error(`--trial-days must be a whole number from 1 to ${MAX_TRIAL_DAYS}`);
  }

  if (!/^[a-z0-9-]{2,40}$/.test(slug)) throw new Error('--slug must be 2-40 characters: a-z, 0-9, hyphen');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) throw new Error('--admin-email is not a valid address');
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(marginFloor)) throw new Error('--margin-floor must be a percentage such as 20 or 22.5');

  const db = createAdapterFromConfig();
  try {
    const tenantId = `ten_${slug.replace(/-/g, '_')}`;
    if (await db.queryOne(`SELECT id FROM tenants WHERE id = ? OR slug = ?`, [tenantId, slug])) {
      throw new Error(`A workspace with slug "${slug}" already exists`);
    }
    if (await db.queryOne(`SELECT id FROM users WHERE email = ?`, [adminEmail])) {
      throw new Error('That email address is already in use');
    }

    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
    const password = Array.from(crypto.randomBytes(20), (b) => alphabet[b % alphabet.length]).join('');
    const now = new Date().toISOString();
    const userId = randomId('usr');
    const rateCardId = randomId('rc');

    await db.transaction(async (tx) => {
      await tx.execute(
        `INSERT INTO tenants (id, name, slug, jurisdiction, default_currency, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [tenantId, name, slug, jurisdiction, currency, false, now]
      );
      await tx.execute(
        `INSERT INTO users (id, email, name, password_hash, mfa_enabled, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [userId, adminEmail, adminName, hashPassword(password), false, true, now]
      );
      await tx.execute(`INSERT INTO memberships (id, tenant_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)`, [
        randomId('mem'),
        tenantId,
        userId,
        'admin',
        now,
      ]);
      await tx.execute(
        `INSERT INTO retention_policies (id, tenant_id, name, backup_expiry_note, legal_hold, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
        [randomId('ret'), tenantId, 'Retention policy (Requires Authorized Review)', 'Not yet defined', false, now]
      );
      await tx.execute(
        `INSERT INTO provider_configs (id, tenant_id, provider_type, model_name, data_region, endpoint_url, allow_external_inference, training_opt_out, max_tokens_per_run, kill_switch, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [randomId('prov'), tenantId, 'demo_deterministic', 'deterministic-template-v1', 'not-applicable', null, false, true, 4096, false, now]
      );
      await tx.execute(
        `INSERT INTO approval_policies (id, tenant_id, name, bid_type, required_stages_json, margin_floor_pct, allow_exception, exception_approver_role, is_demo_default, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          randomId('apol'),
          tenantId,
          'Four-stage approval policy',
          'ALL',
          JSON.stringify(['bid_owner', 'technical_reviewer', 'commercial_reviewer', 'executive_approver']),
          Number(marginFloor).toFixed(2),
          true,
          'executive_approver',
          false,
          now,
        ]
      );
      await tx.execute(`INSERT INTO rate_cards (id, tenant_id, name, currency, is_default, created_at) VALUES (?, ?, ?, ?, ?, ?)`, [
        rateCardId,
        tenantId,
        `${name} rate card`,
        currency,
        true,
        now,
      ]);
      await tx.execute(
        `INSERT INTO rate_versions (id, tenant_id, rate_card_id, version_number, roles_json, status, approved_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [randomId('rcv'), tenantId, rateCardId, 1, '[]', 'pending_review', null, now]
      );
      await recordAuditEvent(tx, {
        tenantId,
        actorId: userId,
        eventType: 'tenant.created',
        resourceType: 'tenant',
        resourceId: tenantId,
        metadata: { createdBy: 'scripts/create-tenant.ts' },
      });
      if (!noPlan && isPlanCode(plan)) await startTrial(tx, tenantId, plan, trialDays, userId);
    }, tenantId);

    console.log(`Workspace created: ${name} (${tenantId})`);
    console.log(`Admin sign-in:     ${adminEmail}`);
    console.log(`Temporary password (shown once): ${password}`);
    console.log(noPlan ? 'Plan:              none (no limits until the platform owner sets one)' : `Plan:              ${plan}, free trial for ${trialDays} days`);
    console.log('Next: sign in, add users, add and approve a rate card version, and have the retention and tax settings reviewed.');
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Could not create workspace:', err instanceof Error ? err.message : err);
  process.exit(1);
});
