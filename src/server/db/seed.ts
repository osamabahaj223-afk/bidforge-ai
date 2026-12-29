import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseAdapter } from './adapter';
import { getConfig } from '../config';
import { hashPassword, sha256Hex } from '../security/crypto';
import { recordAuditEvent } from '../services/audit';
import { computeBidContentHash } from '../services/versioning';
import { invoiceAmounts, addCycle, addDays } from '@/lib/subscriptions/state';
import { PLANS } from '@/lib/subscriptions/plans';

/** Default password of the synthetic demo accounts; override with DEMO_USER_PASSWORD. */
export const DEMO_PASSWORD = 'DemoBidForge!2026';

export async function seedDemoDataIfEmpty(db: DatabaseAdapter): Promise<void> {
  const existing = await db.queryOne<{ count: number }>(`SELECT COUNT(*) AS count FROM tenants`);
  if (existing && Number(existing.count) > 0) {
    await backfillDualDocDefaultsIfNeeded(db);
    return;
  }

  const now = new Date().toISOString();
  const cfg = getConfig();
  const demoPasswordHash = hashPassword(cfg.demoUserPassword ?? DEMO_PASSWORD);

  // Tenant A (Primary Demo Workspace — Synthetic KSA IT & Consultancy)
  const tenantA = 'ten_demo_riyadh';
  // Tenant B (Secondary Isolated Tenant for Cross-Tenant / IDOR Security Verification)
  const tenantB = 'ten_demo_jeddah';

  await db.execute(
    `INSERT INTO tenants (id, name, slug, jurisdiction, default_currency, is_demo, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [tenantA, 'DEMO: Najd Systems & Advisory (Synthetic)', 'demo-najd-si', 'KSA', 'SAR', 1, now]
  );
  await db.execute(
    `INSERT INTO tenants (id, name, slug, jurisdiction, default_currency, is_demo, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [tenantB, 'DEMO: Red Sea Engineering Group (Synthetic)', 'demo-redsea-eng', 'KSA', 'SAR', 1, now]
  );

  const users = [
    { id: 'usr_owner_a', email: 'owner@demo-najd.example', name: 'Tariq Al-Mansoor (Bid Owner)', tenant: tenantA, role: 'bid_owner' },
    { id: 'usr_tech_a', email: 'tech@demo-najd.example', name: 'Noura Al-Harbi (Tech Reviewer)', tenant: tenantA, role: 'technical_reviewer' },
    { id: 'usr_comm_a', email: 'finance@demo-najd.example', name: 'Faisal Al-Qahtani (Commercial Reviewer)', tenant: tenantA, role: 'commercial_reviewer' },
    { id: 'usr_exec_a', email: 'exec@demo-najd.example', name: 'Salma Al-Dosari (Executive Approver)', tenant: tenantA, role: 'executive_approver' },
    { id: 'usr_admin_a', email: 'admin@demo-najd.example', name: 'Khalid Al-Saud (Tenant Admin)', tenant: tenantA, role: 'admin' },
    { id: 'usr_audit_a', email: 'auditor@demo-najd.example', name: 'Reem Al-Zahrani (Auditor)', tenant: tenantA, role: 'auditor' },
    { id: 'usr_owner_b', email: 'owner@demo-redsea.example', name: 'Omar Al-Ghamdi (Tenant B Owner)', tenant: tenantB, role: 'bid_owner' },
  ];

  for (const u of users) {
    await db.execute(
      `INSERT INTO users (id, email, name, password_hash, mfa_enabled, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [u.id, u.email, u.name, demoPasswordHash, 0, 1, now]
    );
    await db.execute(
      `INSERT INTO memberships (id, tenant_id, user_id, role, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [`mem_${u.id}`, u.tenant, u.id, u.role, now]
    );
  }

  await seedDemoSubscriptions(db, tenantA, tenantB, new Date(now));

  // Retention Policies
  await db.execute(
    `INSERT INTO retention_policies (id, tenant_id, name, source_days, derived_days, export_days, backup_expiry_note, legal_hold, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'ret_demo_a',
      tenantA,
      'Demo Standard 365-Day Policy (Requires Legal Review)',
      365,
      365,
      730,
      'Encrypted backups expire on a 30-day rolling cycle unless legal hold is active.',
      0,
      now,
    ]
  );
  await db.execute(
    `INSERT INTO retention_policies (id, tenant_id, name, source_days, derived_days, export_days, backup_expiry_note, legal_hold, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'ret_demo_b',
      tenantB,
      'Demo Standard Retention (Tenant B)',
      180,
      180,
      365,
      'Rolling 30-day backup expiry.',
      0,
      now,
    ]
  );

  // Provider Configs
  await db.execute(
    `INSERT INTO provider_configs (id, tenant_id, provider_type, model_name, data_region, endpoint_url, allow_external_inference, training_opt_out, max_tokens_per_run, kill_switch, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'prov_demo_a',
      tenantA,
      'demo_deterministic',
      'deterministic-template-v1',
      'local-demo-non-ai',
      null,
      0,
      1,
      4096,
      0,
      now,
    ]
  );
  await db.execute(
    `INSERT INTO provider_configs (id, tenant_id, provider_type, model_name, data_region, endpoint_url, allow_external_inference, training_opt_out, max_tokens_per_run, kill_switch, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'prov_demo_b',
      tenantB,
      'demo_deterministic',
      'deterministic-template-v1',
      'local-demo-non-ai',
      null,
      0,
      1,
      4096,
      0,
      now,
    ]
  );

  // Sample SAR Rate Card for Tenant A
  await db.execute(
    `INSERT INTO rate_cards (id, tenant_id, name, currency, is_default, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    ['rc_demo_a', tenantA, 'DEMO KSA IT & Systems Integration Rate Card (SAR)', 'SAR', 1, now]
  );
  await db.execute(
    `INSERT INTO rate_versions (id, tenant_id, rate_card_id, version_number, roles_json, status, approved_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'rcv_demo_a_1',
      tenantA,
      'rc_demo_a',
      1,
      JSON.stringify([
        { roleCode: 'SOL_ARCH', roleName: 'Principal Solution Architect', unit: 'day', unitSellRate: '4800.00', unitCostRate: '2900.00' },
        { roleCode: 'SEC_ENG', roleName: 'Cloud & Cybersecurity Engineer', unit: 'day', unitSellRate: '3900.00', unitCostRate: '2400.00' },
        { roleCode: 'FULL_DEV', roleName: 'Senior Full-Stack Engineer', unit: 'day', unitSellRate: '3200.00', unitCostRate: '1950.00' },
        { roleCode: 'PM_KSA', roleName: 'Engagement & Delivery Manager', unit: 'day', unitSellRate: '4200.00', unitCostRate: '2600.00' },
        { roleCode: 'QA_LEAD', roleName: 'QA & Compliance Test Lead', unit: 'day', unitSellRate: '2800.00', unitCostRate: '1700.00' },
      ]),
      'approved',
      'usr_comm_a',
      now,
    ]
  );

  // Configurable RuleSet (marked pending_review / requires confirmation until customer legal/finance sign-off)
  await db.execute(
    `INSERT INTO rule_sets (id, tenant_id, name, jurisdiction, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    ['rs_demo_a', tenantA, 'Configurable KSA Commercial & Completeness Ruleset (Sample)', 'KSA', now]
  );
  await db.execute(
    `INSERT INTO rule_versions (id, tenant_id, rule_set_id, version_number, tax_profile_json, rules_json, source_reference, effective_date, review_status, approved_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'rv_demo_a_1',
      tenantA,
      'rs_demo_a',
      1,
      JSON.stringify({
        profileName: 'Sample KSA Standard VAT Profile (Requires Confirmation)',
        vatEnabled: true,
        vatRatePct: '15.00',
        withholdingTaxPct: '0.00',
        requiresConfirmation: true,
        sourceNote: 'ZATCA standard rate where applicable; confirm transaction eligibility and exemptions with finance/tax advisor.',
      }),
      JSON.stringify({
        requireAllMandatoryAddressed: true,
        requireZeroUnconfirmedClaimsForFinalExport: false,
        initialGuaranteeAdvisoryNote: 'Saudi GTPL describes 1%-2% initial guarantee with statutory exemptions; confirm exact tender applicability.',
      }),
      'Internal Configurable Sample (ZATCA / GTPL Reference — Not Legal Advice)',
      '2026-11-26',
      'pending_review',
      null,
      now,
    ]
  );

  // Approval Policy (Sample 22% margin floor clearly marked as demo default, NOT universal KSA law)
  await db.execute(
    `INSERT INTO approval_policies (id, tenant_id, name, bid_type, required_stages_json, margin_floor_pct, allow_exception, exception_approver_role, is_demo_default, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'apol_demo_a',
      tenantA,
      'Default 4-Stage Governance Policy (Sample 22% Demo Floor)',
      'ALL',
      JSON.stringify(['bid_owner', 'technical_reviewer', 'commercial_reviewer', 'executive_approver']),
      '22.00',
      1,
      'executive_approver',
      1,
      now,
    ]
  );

  // Synthetic Knowledge Assets for Tenant A (Approved, Expired, Retired, Conflicting)
  const knowledgeItems = [
    {
      id: 'ka_demo_arch',
      title: 'Zero-Trust Cloud Integration Architecture Pattern',
      category: 'Architecture',
      tags: ['cloud', 'integration', 'zero-trust', 'api', 'sso'],
      status: 'approved',
      expiry: '2027-12-31',
      conflict: null,
      content:
        'Approved Reference Pattern: Multi-tier API gateway with OIDC/SAML enterprise SSO, mutual TLS between microservices, encrypted PostgreSQL storage, and centralized immutable audit logging.',
      provenance: 'Approved Internal Architecture Standard v2.1 (Reviewed by Engineering)',
    },
    {
      id: 'ka_demo_delivery',
      title: 'Agile Governance & Bi-Weekly Sprint Delivery Methodology',
      category: 'Delivery',
      tags: ['delivery', 'sla', 'timeline', 'governance', 'uat'],
      status: 'approved',
      expiry: '2027-12-31',
      conflict: null,
      content:
        'Approved Delivery Model: 12-week phased implementation across Discovery, Core Integration, UAT, and Cutover with weekly steering checkpoints, documented risk register, and bilingual handover training.',
      provenance: 'PMO Standard Playbook v3.0 (Synthetic Demo Fixture)',
    },
    {
      id: 'ka_demo_sec',
      title: 'Information Security & Privacy Engineering Practices',
      category: 'Security',
      tags: ['security', 'privacy', 'encryption', 'rbac', 'backup'],
      status: 'approved',
      expiry: '2027-06-30',
      conflict: 'sec_sla_tier',
      content:
        'Security engineering baseline this (synthetic) bidder applies to the solutions it delivers: Role-based least-privilege access, TLS 1.3 in transit, AES-256 at rest, isolated tenant storage, and documented RPO <= 4h / RTO <= 8h restore testing. (Note: Does not imply formal certification without external audit.)',
      provenance: 'Security Engineering Reference v1.4 (Synthetic Demo Fixture)',
    },
    {
      id: 'ka_demo_expired',
      title: 'Legacy 2023 On-Premise Hosting Specification (EXPIRED)',
      category: 'Architecture',
      tags: ['hosting', 'legacy', 'on-premise'],
      status: 'approved',
      expiry: '2024-01-01',
      conflict: null,
      content: 'Legacy deployment pattern from 2023; superseded and past expiry date.',
      provenance: 'Archived 2023 Reference',
    },
    {
      id: 'ka_demo_retired',
      title: 'Deprecated SLA Response Tier (RETIRED)',
      category: 'Delivery',
      tags: ['sla', 'support'],
      status: 'retired',
      expiry: null,
      conflict: 'sec_sla_tier',
      content: 'Retired 72-hour P1 SLA text; must never be inserted into active bids.',
      provenance: 'Retired 2024 Commercial Schedule',
    },
  ];

  for (const item of knowledgeItems) {
    const verId = `kav_${item.id}_1`;
    await db.execute(
      `INSERT INTO knowledge_assets (id, tenant_id, title, category, tags_json, lifecycle_status, owner_id, confidentiality, allowed_use, expiry_date, conflict_group, current_version_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        item.id,
        tenantA,
        item.title,
        item.category,
        JSON.stringify(item.tags),
        item.status,
        'usr_tech_a',
        'internal',
        'proposal_evidence',
        item.expiry,
        item.conflict,
        verId,
        now,
        now,
      ]
    );
    await db.execute(
      `INSERT INTO asset_versions (id, tenant_id, asset_id, version_number, content, source_provenance, approved_by, approved_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        verId,
        tenantA,
        item.id,
        1,
        item.content,
        item.provenance,
        item.status === 'approved' ? 'usr_tech_a' : null,
        item.status === 'approved' ? now : null,
        now,
      ]
    );
  }

  // Tenant B isolated knowledge asset (must NEVER leak to Tenant A)
  await db.execute(
    `INSERT INTO knowledge_assets (id, tenant_id, title, category, tags_json, lifecycle_status, owner_id, confidentiality, allowed_use, expiry_date, conflict_group, current_version_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'ka_tenant_b_secret',
      tenantB,
      'CONFIDENTIAL TENANT B PROPRIETARY PRICING STRATEGY',
      'Commercial',
      JSON.stringify(['secret', 'tenant-b']),
      'approved',
      'usr_owner_b',
      'restricted',
      'proposal_evidence',
      '2028-01-01',
      null,
      'kav_tenant_b_1',
      now,
      now,
    ]
  );
  await db.execute(
    `INSERT INTO asset_versions (id, tenant_id, asset_id, version_number, content, source_provenance, approved_by, approved_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'kav_tenant_b_1',
      tenantB,
      'ka_tenant_b_secret',
      1,
      'TENANT B ONLY SECRET: Red Sea Engineering proprietary margin discount formula.',
      'Tenant B Internal Confidential',
      'usr_owner_b',
      now,
      now,
    ]
  );

  // Synthetic Demo Company Profiles, Logo Asset & Document Template (Tenant A & Tenant B)
  // Valid 1x1 PNG pixel (synthetic demo placeholder logo)
  const demoPngBytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAADUlEQVR4nGNgGAWkAwABNgABVtF/yAAAAABJRU5ErkJggg==',
    'base64'
  );
  const brandStorageDir = path.join(cfg.storageRoot, tenantA, 'brand');
  fs.mkdirSync(brandStorageDir, { recursive: true });
  const logoStorageKey = `${tenantA}/brand/demo-najd-logo.png`;
  fs.writeFileSync(path.join(cfg.storageRoot, logoStorageKey), demoPngBytes);

  const tplAConfig = {
    pageSize: 'A4',
    marginsMm: { top: 20, right: 20, bottom: 20, left: 20 },
    fontFamily: 'Helvetica',
    headingStyle: 'numbered_decimal',
    dateFormat: 'DD MMM YYYY',
    currencyDisplay: 'prefix',
    citationStyle: 'endnotes',
    languageMode: 'bilingual',
    sections: [
      { key: 'executive_summary', title: 'Executive Summary', numberPrefix: '1.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: ['Requirement Alignment Summary'], guidance: 'Summarize business outcomes, timeline, and key differentiators.' },
      { key: 'technical_architecture', title: 'Technical Architecture & Security', numberPrefix: '2.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: [], guidance: 'Detail cloud integration, OIDC SSO, and security controls.' },
      { key: 'delivery_methodology', title: 'Delivery Plan & SLA Governance', numberPrefix: '3.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: ['Milestone Schedule'], guidance: 'Outline phased milestones, UAT, and post-go-live SLA.' },
      { key: 'commercial_assumptions', title: 'Commercial Assumptions & Exclusions', numberPrefix: '4.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: [], guidance: 'List explicit pricing assumptions, exclusions, and dependencies.' },
    ],
    appendices: [],
    recurringTables: [{ title: 'Compliance Matrix', columns: ['Requirement ID', 'Requirement', 'Compliance Status', 'Response Notes'] }],
    localWordingNote: 'Sample KSA IT & SI template; review local wording and regulatory references before customer use.',
  };

  const tplEngConfig = {
    pageSize: 'A4',
    marginsMm: { top: 22, right: 20, bottom: 22, left: 20 },
    fontFamily: 'Helvetica',
    headingStyle: 'numbered_decimal',
    dateFormat: 'DD/MM/YYYY',
    currencyDisplay: 'suffix',
    citationStyle: 'endnotes',
    languageMode: 'en',
    sections: [
      { key: 'executive_summary', title: 'Executive Overview & Engineering Scope', numberPrefix: '1.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: [], guidance: 'Overview of engineering disciplines and deliverables.' },
      { key: 'technical_architecture', title: 'Technical Methodology & Standards', numberPrefix: '2.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: [], guidance: 'Discipline methodology and QA/QC verification.' },
      { key: 'delivery_methodology', title: 'Work Plan, Staffing & HSE Governance', numberPrefix: '3.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: [], guidance: 'Key personnel, mobilization, and schedule.' },
      { key: 'commercial_assumptions', title: 'BOQ Notes, Assumptions & Exclusions', numberPrefix: '4.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: [], guidance: 'Estimator-verified assumptions and exclusions.' },
    ],
    appendices: [{ key: 'staff_cvs', title: 'Appendix A: Key Personnel Qualifications', rtlDirection: 'ltr' }],
    recurringTables: [{ title: 'Schedule of Deliverables', columns: ['Code', 'Deliverable', 'Discipline', 'Target Week'] }],
    localWordingNote: 'Sample Engineering Consultancy template; BOQ quantities require qualified estimator verification.',
  };

  const tplArConfig = {
    pageSize: 'A4',
    marginsMm: { top: 20, right: 22, bottom: 20, left: 22 },
    fontFamily: 'Tahoma',
    headingStyle: 'numbered_decimal',
    dateFormat: 'YYYY-MM-DD',
    currencyDisplay: 'suffix',
    citationStyle: 'endnotes',
    languageMode: 'ar',
    sections: [
      { key: 'arabic_summary', title: 'الملخص التنفيذي ونطاق العمل', numberPrefix: '1.', required: true, optional: false, rtlDirection: 'rtl', expectedTables: [], guidance: 'ملخص تنفيذي باللغة العربية يتطلب مراجعة لغوية.' },
      { key: 'technical_architecture', title: 'المنهجية الفنية والأمن السيبراني', numberPrefix: '2.', required: true, optional: false, rtlDirection: 'rtl', expectedTables: [], guidance: 'تفاصيل التكامل الفني وضوابط الأمن.' },
      { key: 'delivery_methodology', title: 'خطة التنفيذ ومستويات الخدمة', numberPrefix: '3.', required: true, optional: false, rtlDirection: 'rtl', expectedTables: [], guidance: 'الجدول الزمني للتنفيذ والدعم التشغيلي.' },
      { key: 'commercial_assumptions', title: 'الافتراضات والاستثناءات التجارية', numberPrefix: '4.', required: true, optional: false, rtlDirection: 'rtl', expectedTables: [], guidance: 'الافتراضات المالية والضريبية الخاضعة للمراجعة.' },
    ],
    appendices: [],
    recurringTables: [],
    localWordingNote: 'نموذج عرض عربي قابل للتخصيص؛ يخضع للمراجعة اللغوية والقانونية قبل الإرسال.',
  };

  const tplTechConfig = {
    pageSize: 'A4',
    marginsMm: { top: 20, right: 20, bottom: 20, left: 20 },
    fontFamily: 'Helvetica',
    headingStyle: 'numbered_decimal',
    dateFormat: 'DD MMM YYYY',
    currencyDisplay: 'prefix',
    citationStyle: 'endnotes',
    languageMode: 'bilingual',
    sections: [
      { key: 'executive_summary', title: 'Executive Summary & Scope Overview', numberPrefix: '1.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: ['Requirement Alignment Summary'], guidance: 'Summarize technical scope, outcomes, and compliance without commercial pricing.' },
      { key: 'technical_architecture', title: 'Technical Architecture & Security', numberPrefix: '2.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: [], guidance: 'Detail cloud integration, OIDC SSO, and security controls.' },
      { key: 'delivery_methodology', title: 'Delivery Plan, Methodology & Team Governance', numberPrefix: '3.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: ['Milestone Schedule'], guidance: 'Outline phased methodology, team roles, UAT, and SLA governance.' },
      { key: 'technical_assumptions_risks', title: 'Technical Assumptions, Risks & Compliance', numberPrefix: '4.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: [], guidance: 'List scope boundaries, technical risks, mitigations, and compliance traceability.' },
    ],
    appendices: [],
    recurringTables: [{ title: 'Technical Compliance Matrix', columns: ['Requirement ID', 'Requirement', 'Compliance Status', 'Technical Response'] }],
    localWordingNote: 'Technical Proposal template — pricing and commercial unit rates are intentionally excluded unless explicitly enabled.',
  };

  const tplCommConfig = {
    pageSize: 'A4',
    marginsMm: { top: 20, right: 20, bottom: 20, left: 20 },
    fontFamily: 'Helvetica',
    headingStyle: 'numbered_decimal',
    dateFormat: 'DD MMM YYYY',
    currencyDisplay: 'prefix',
    citationStyle: 'endnotes',
    languageMode: 'bilingual',
    sections: [
      { key: 'commercial_pricing_schedule', title: 'Commercial Summary & Pricing Schedule', numberPrefix: '1.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: ['Pricing Schedule'], guidance: 'Summarize fixed/T&M total fee, discounts, VAT profile, and commercial compliance.' },
      { key: 'commercial_rate_breakdown', title: 'Rate Breakdown & Applicable Taxes', numberPrefix: '2.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: ['Rate Breakdown'], guidance: 'Present deterministic rate-card line items and tax disclosure.' },
      { key: 'commercial_payment_milestones', title: 'Payment Milestones & Proposal Validity', numberPrefix: '3.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: ['Payment Schedule'], guidance: 'Specify milestone billing triggers, invoicing cadence, and validity period.' },
      { key: 'commercial_assumptions', title: 'Commercial Terms, Assumptions & Exclusions', numberPrefix: '4.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: [], guidance: 'List explicit pricing assumptions, exclusions, and dependencies requiring finance sign-off.' },
    ],
    appendices: [],
    recurringTables: [{ title: 'Pricing & Payment Schedule', columns: ['Item / Milestone', 'Description', 'Share / Unit', 'Amount (SAR)'] }],
    localWordingNote: 'Commercial Proposal template — technical implementation detail is excluded unless explicitly enabled.',
  };

  await db.execute(
    `INSERT INTO document_templates (id, tenant_id, name, client_segment, industry, proposal_type, document_scope, language_mode, status, is_default, current_version_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ['tpl_demo_tech', tenantA, 'KSA Enterprise IT & SI — Technical Proposal (A4 Bilingual)', 'Enterprise & Public Sector', 'IT & Systems Integration', 'Technical Proposal', 'technical', 'bilingual', 'approved', 1, 'tplv_demo_tech_1', now, now]
  );
  await db.execute(
    `INSERT INTO template_versions (id, tenant_id, template_id, version_number, layout_config_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    ['tplv_demo_tech_1', tenantA, 'tpl_demo_tech', 1, JSON.stringify(tplTechConfig), now]
  );

  await db.execute(
    `INSERT INTO document_templates (id, tenant_id, name, client_segment, industry, proposal_type, document_scope, language_mode, status, is_default, current_version_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ['tpl_demo_comm', tenantA, 'KSA Enterprise SAR — Commercial Proposal (A4 Bilingual)', 'Enterprise & Public Sector', 'IT & Systems Integration', 'Commercial Proposal', 'commercial', 'bilingual', 'approved', 0, 'tplv_demo_comm_1', now, now]
  );
  await db.execute(
    `INSERT INTO template_versions (id, tenant_id, template_id, version_number, layout_config_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    ['tplv_demo_comm_1', tenantA, 'tpl_demo_comm', 1, JSON.stringify(tplCommConfig), now]
  );

  await db.execute(
    `INSERT INTO document_templates (id, tenant_id, name, client_segment, industry, proposal_type, document_scope, language_mode, status, is_default, current_version_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ['tpl_demo_a', tenantA, 'KSA Enterprise Combined Reference (A4 Bilingual)', 'Enterprise & Public Sector', 'IT & Systems Integration', 'Combined Reference', 'both', 'bilingual', 'approved', 0, 'tplv_demo_a_1', now, now]
  );
  await db.execute(
    `INSERT INTO template_versions (id, tenant_id, template_id, version_number, layout_config_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    ['tplv_demo_a_1', tenantA, 'tpl_demo_a', 1, JSON.stringify(tplAConfig), now]
  );

  await db.execute(
    `INSERT INTO document_templates (id, tenant_id, name, client_segment, industry, proposal_type, document_scope, language_mode, status, is_default, current_version_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ['tpl_demo_eng', tenantA, 'Engineering Consultancy Technical Proposal (A4)', 'Infrastructure & Utilities', 'Engineering Consultancy', 'Engineering Technical', 'technical', 'en', 'approved', 0, 'tplv_demo_eng_1', now, now]
  );
  await db.execute(
    `INSERT INTO template_versions (id, tenant_id, template_id, version_number, layout_config_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    ['tplv_demo_eng_1', tenantA, 'tpl_demo_eng', 1, JSON.stringify(tplEngConfig), now]
  );

  await db.execute(
    `INSERT INTO document_templates (id, tenant_id, name, client_segment, industry, proposal_type, document_scope, language_mode, status, is_default, current_version_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ['tpl_demo_ar', tenantA, 'نموذج العرض الموحد العربي (A4 RTL)', 'KSA Government / Semi-Gov', 'Professional Services', 'Arabic RTL Proposal', 'both', 'ar', 'approved', 0, 'tplv_demo_ar_1', now, now]
  );
  await db.execute(
    `INSERT INTO template_versions (id, tenant_id, template_id, version_number, layout_config_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    ['tplv_demo_ar_1', tenantA, 'tpl_demo_ar', 1, JSON.stringify(tplArConfig), now]
  );

  await db.execute(
    `INSERT INTO document_templates (id, tenant_id, name, client_segment, industry, proposal_type, document_scope, language_mode, status, is_default, current_version_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ['tpl_tenant_b', tenantB, 'Tenant B Isolated Template', 'Engineering', 'Engineering', 'Technical', 'both', 'en', 'approved', 1, 'tplv_tenant_b_1', now, now]
  );
  await db.execute(
    `INSERT INTO template_versions (id, tenant_id, template_id, version_number, layout_config_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    ['tplv_tenant_b_1', tenantB, 'tpl_tenant_b', 1, JSON.stringify(tplEngConfig), now]
  );

  // Profile 1 (Primary Enabled Profile — sensitive CR/VAT numbers hidden by default)
  await db.execute(
    `INSERT INTO company_profiles (id, tenant_id, profile_name, legal_name, display_name, registration_id, tax_id, address, contact_email, contact_phone, brand_color, header_text, footer_text, cover_subtitle, show_registration_id, show_tax_id, show_address, show_contact, status, is_default, current_version_id, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'cp_demo_najd',
      tenantA,
      'Najd Systems (Primary KSA Brand)',
      'Najd Systems & Advisory LLC (Synthetic Demo)',
      'Najd Systems',
      'CR-DEMO-1010000001',
      'VAT-DEMO-300000000100003',
      'King Abdullah Financial District, Building 00 (Demo), Riyadh, KSA',
      'proposals@demo-najd.example',
      '+966-11-000-0000',
      '#0f4c81',
      'Najd Systems & Advisory — Governed Proposal Response',
      'Confidential — Demo Synthetic Proposal (Not Legal Advice)',
      'Technical & Commercial Proposal',
      0,
      0,
      1,
      1,
      'enabled',
      1,
      'cpv_demo_najd_1',
      'usr_admin_a',
      now,
      now,
    ]
  );
  await db.execute(
    `INSERT INTO brand_assets (id, tenant_id, company_profile_id, original_name, storage_key, mime_type, sha256_hash, size_bytes, width_px, height_px, scan_status, uploaded_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'ba_demo_najd_1',
      tenantA,
      'cp_demo_najd',
      'demo-najd-logo.png',
      logoStorageKey,
      'image/png',
      sha256Hex(demoPngBytes),
      demoPngBytes.length,
      10,
      10,
      'clean',
      'usr_admin_a',
      now,
    ]
  );
  await db.execute(
    `INSERT INTO company_profile_versions (id, tenant_id, company_profile_id, version_number, brand_asset_id, profile_data_json, content_hash, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'cpv_demo_najd_1',
      tenantA,
      'cp_demo_najd',
      1,
      'ba_demo_najd_1',
      JSON.stringify({ legalName: 'Najd Systems & Advisory LLC (Synthetic Demo)', showRegistrationId: false, showTaxId: false }),
      sha256Hex('cp_demo_najd:v1'),
      'usr_admin_a',
      now,
    ]
  );

  // Profile 2 (Secondary Legal Entity Brand)
  await db.execute(
    `INSERT INTO company_profiles (id, tenant_id, profile_name, legal_name, display_name, registration_id, tax_id, address, contact_email, contact_phone, brand_color, header_text, footer_text, cover_subtitle, show_registration_id, show_tax_id, show_address, show_contact, status, is_default, current_version_id, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'cp_demo_najd_cloud',
      tenantA,
      'Najd Cloud Advisory (Secondary Entity)',
      'Najd Cloud Engineering Co. (Synthetic Demo)',
      'Najd Cloud',
      'CR-DEMO-1010000099',
      'VAT-DEMO-300000000900003',
      'Olaya Towers, Riyadh, KSA (Demo)',
      'cloud-bids@demo-najd.example',
      '+966-11-000-0099',
      '#0369a1',
      'Najd Cloud Engineering — Proposal',
      'Confidential — Najd Cloud Demo Entity',
      'Cloud & Integration Services Proposal',
      0,
      0,
      1,
      1,
      'enabled',
      0,
      'cpv_demo_najd_cloud_1',
      'usr_admin_a',
      now,
      now,
    ]
  );
  await db.execute(
    `INSERT INTO company_profile_versions (id, tenant_id, company_profile_id, version_number, brand_asset_id, profile_data_json, content_hash, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'cpv_demo_najd_cloud_1',
      tenantA,
      'cp_demo_najd_cloud',
      1,
      null,
      JSON.stringify({ legalName: 'Najd Cloud Engineering Co. (Synthetic Demo)', showRegistrationId: false, showTaxId: false }),
      sha256Hex('cp_demo_najd_cloud:v1'),
      'usr_admin_a',
      now,
    ]
  );

  // Tenant B isolated Company Profile
  await db.execute(
    `INSERT INTO company_profiles (id, tenant_id, profile_name, legal_name, display_name, registration_id, tax_id, address, contact_email, contact_phone, brand_color, header_text, footer_text, cover_subtitle, show_registration_id, show_tax_id, show_address, show_contact, status, is_default, current_version_id, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'cp_tenant_b',
      tenantB,
      'Red Sea Engineering Brand',
      'Red Sea Engineering Group (Tenant B Demo)',
      'Red Sea Eng',
      'CR-TENANT-B-SECRET',
      'VAT-TENANT-B-SECRET',
      'Jeddah Corniche (Demo)',
      'bids@demo-redsea.example',
      '',
      '#1e293b',
      'Red Sea Engineering Proposal',
      'Tenant B Confidential',
      'Engineering Consultancy Proposal',
      0,
      0,
      1,
      1,
      'enabled',
      1,
      'cpv_tenant_b_1',
      'usr_owner_b',
      now,
      now,
    ]
  );
  await db.execute(
    `INSERT INTO company_profile_versions (id, tenant_id, company_profile_id, version_number, brand_asset_id, profile_data_json, content_hash, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'cpv_tenant_b_1',
      tenantB,
      'cp_tenant_b',
      1,
      null,
      JSON.stringify({ legalName: 'Red Sea Engineering Group (Tenant B Demo)' }),
      sha256Hex('cp_tenant_b:v1'),
      'usr_owner_b',
      now,
    ]
  );

  // Synthetic Demo Bid for Tenant A + Synthetic Tender File on Disk
  const bidA = 'bid_demo_riyadh_01';
  const bidVerA = 'bv_demo_riyadh_01_1';
  const bidVerAComm = 'bv_demo_riyadh_01_comm_1';
  const sampleTenderText = [
    'SYNTHETIC DEMO TENDER — DO NOT USE FOR REAL PROCUREMENT',
    'RFP Reference: DEMO-KSA-2026-PORTAL-01',
    'Issuing Entity: Riyadh Fictional Municipal Services Authority (Synthetic Demo)',
    'Submission Deadline: 2026-12-20 at 14:00 Riyadh time.',
    '',
    'Key Dates & Terms',
    'Deadline for clarifications: 2026-12-10. Questions are sent through the tender portal only.',
    'Bid opening date: 2026-12-21 at 10:00 Riyadh time.',
    'Tender documents fee: 500 SAR, non-refundable.',
    'Contract duration: 12 months from the kickoff date.',
    'Offers SHALL be submitted in two separate envelopes: a technical offer and a financial offer.',
    'An initial bank guarantee (bid bond) of 2% of the offer value is required, valid for 90 days from the bid opening date.',
    'Offer validity: 90 days from the bid opening date.',
    'Delay penalties of 0.5% per week apply, capped at 10% of the contract value. The vendor accepts unlimited liability for data breaches.',
    '',
    'Section 1: Scope & Architecture Requirements',
    '1.1 The vendor SHALL deliver a cloud-hosted Digital Citizen Services Portal supporting English and Arabic RTL interfaces.',
    '1.2 The platform MUST integrate with an existing OIDC Identity Provider and maintain strict role-based access control.',
    '1.3 All sensitive data MUST be encrypted in transit (TLS 1.2+) and at rest, with immutable audit trails.',
    '',
    'Section 2: Delivery Timeline & Support',
    '2.1 The vendor SHALL complete Phase 1 Core Portal and Identity Integration within 12 weeks of contract kickoff.',
    '2.2 The bidder MUST provide bilingual user training and a 12-month post-go-live support SLA.',
    '',
    'Section 3: Commercial & Compliance Terms',
    '3.1 Pricing MUST be quoted in SAR, clearly separating delivery fees, assumptions, exclusions, and applicable VAT.',
    '3.2 Bidders SHOULD provide verifiable prior experience in enterprise portal integration.',
  ].join('\n');

  const storageDir = path.join(cfg.storageRoot, tenantA, 'sources');
  fs.mkdirSync(storageDir, { recursive: true });
  const storageKey = `${tenantA}/sources/demo-rfp-synthetic.txt`;
  fs.writeFileSync(path.join(cfg.storageRoot, storageKey), sampleTenderText, 'utf8');
  const fileHash = sha256Hex(sampleTenderText);

  await db.execute(
    `INSERT INTO bids (id, tenant_id, title, customer_name, opportunity_code, jurisdiction, deadline, response_language, currency, bid_type, confidentiality, crm_notes, status, technical_status, commercial_status, owner_id, current_version_id, technical_version_id, commercial_version_id, company_profile_id, template_id, technical_template_id, commercial_template_id, is_demo, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      bidA,
      tenantA,
      'DEMO: Digital Citizen Services Portal Modernization',
      'Riyadh Fictional Municipal Services (Demo)',
      'OPP-DEMO-2026-041',
      'KSA',
      '2026-12-20T14:00:00+03:00',
      'bilingual',
      'SAR',
      'IT_SI',
      'confidential',
      'Synthetic CRM note: Customer prioritizes OIDC SSO integration, Arabic RTL UX, and clear SAR milestone pricing.',
      'drafting',
      'drafting',
      'drafting',
      'usr_owner_a',
      bidVerA,
      bidVerA,
      bidVerAComm,
      'cp_demo_najd',
      'tpl_demo_tech',
      'tpl_demo_tech',
      'tpl_demo_comm',
      1,
      now,
      now,
    ]
  );

  await db.execute(
    `INSERT INTO bid_versions (id, tenant_id, bid_id, document_type, version_number, content_hash, summary_note, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [bidVerA, tenantA, bidA, 'technical', 1, sha256Hex('initial-demo-tech-version'), 'Initial Technical Proposal snapshot', 'usr_owner_a', now]
  );

  await db.execute(
    `INSERT INTO bid_versions (id, tenant_id, bid_id, document_type, version_number, content_hash, summary_note, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [bidVerAComm, tenantA, bidA, 'commercial', 1, sha256Hex('initial-demo-comm-version'), 'Initial Commercial Proposal snapshot', 'usr_owner_a', now]
  );

  await db.execute(
    `INSERT INTO source_files (id, tenant_id, bid_id, original_name, storage_key, sha256_hash, mime_type, size_bytes, page_count, scan_status, parse_status, extracted_pages_json, ocr_used, source_type, classification, allowed_reuse, retention_policy_id, uploader_id, version_number, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'sf_demo_01',
      tenantA,
      bidA,
      'DEMO-RFP-Citizen-Portal-2026.txt',
      storageKey,
      fileHash,
      'text/plain',
      Buffer.byteLength(sampleTenderText, 'utf8'),
      1,
      'clean',
      'parsed',
      JSON.stringify([{ page: 1, text: sampleTenderText }]),
      0,
      'rfp',
      'confidential',
      0,
      'ret_demo_a',
      'usr_owner_a',
      1,
      now,
    ]
  );

  // Seed initial extracted requirements from the synthetic RFP with mapped section keys
  const reqs = [
    {
      id: 'req_demo_01',
      code: 'REQ-001',
      text: 'Deliver a cloud-hosted Digital Citizen Services Portal supporting English and Arabic RTL interfaces.',
      cat: 'Technical',
      mandatory: 1,
      mConf: 'high',
      section: 'Section 1.1',
      mappedKey: 'technical_architecture',
      quote: '1.1 The vendor SHALL deliver a cloud-hosted Digital Citizen Services Portal supporting English and Arabic RTL interfaces.',
      status: 'compliant',
      resp: 'Proposed Next.js & responsive UI framework supports English LTR and Arabic RTL logical layouts.',
      risk: 'low',
    },
    {
      id: 'req_demo_02',
      code: 'REQ-002',
      text: 'Integrate with an existing OIDC Identity Provider and maintain strict role-based access control.',
      cat: 'Security',
      mandatory: 1,
      mConf: 'high',
      section: 'Section 1.2',
      mappedKey: 'technical_architecture',
      quote: '1.2 The platform MUST integrate with an existing OIDC Identity Provider and maintain strict role-based access control.',
      status: 'compliant',
      resp: 'Covered using our Zero-Trust Cloud Integration Architecture Pattern (OIDC/SAML + RBAC).',
      risk: 'low',
    },
    {
      id: 'req_demo_03',
      code: 'REQ-003',
      text: 'Complete Phase 1 Core Portal and Identity Integration within 12 weeks of contract kickoff.',
      cat: 'Delivery',
      mandatory: 1,
      mConf: 'high',
      section: 'Section 2.1',
      mappedKey: 'delivery_methodology',
      quote: '2.1 The vendor SHALL complete Phase 1 Core Portal and Identity Integration within 12 weeks of contract kickoff.',
      status: 'unreviewed',
      resp: '',
      risk: 'medium',
    },
    {
      id: 'req_demo_04',
      code: 'REQ-004',
      text: 'Quote pricing in SAR, separating delivery fees, assumptions, exclusions, and applicable VAT.',
      cat: 'Commercial',
      mandatory: 1,
      mConf: 'high',
      section: 'Section 3.1',
      mappedKey: 'commercial_assumptions',
      quote: '3.1 Pricing MUST be quoted in SAR, clearly separating delivery fees, assumptions, exclusions, and applicable VAT.',
      status: 'partial',
      resp: 'Draft SAR estimate populated from demo rate card; tax profile pending finance confirmation.',
      risk: 'medium',
    },
  ];

  for (const r of reqs) {
    const mappedDocType = r.cat === 'Commercial' ? 'commercial' : 'technical';
    await db.execute(
      `INSERT INTO extracted_requirements (id, tenant_id, bid_id, source_file_id, stable_code, text, category, mandatory, mandatory_confidence, deadline, location_page, location_section, citation_quote, confidence, origin_type, review_status, owner_id, response_text, risk_level, stale, mapped_section_key, mapped_document_type, unmapped_review_required, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        r.id,
        tenantA,
        bidA,
        'sf_demo_01',
        r.code,
        r.text,
        r.cat,
        r.mandatory,
        r.mConf,
        '2026-12-20',
        1,
        r.section,
        r.quote,
        0.92,
        'source_extracted',
        r.status,
        'usr_owner_a',
        r.resp,
        r.risk,
        0,
        r.mappedKey,
        mappedDocType,
        0,
        now,
        now,
      ]
    );
  }

  // Tenant B Isolated Bid (must never be visible to Tenant A)
  await db.execute(
    `INSERT INTO bids (id, tenant_id, title, customer_name, opportunity_code, jurisdiction, deadline, response_language, currency, bid_type, confidentiality, crm_notes, status, owner_id, current_version_id, is_demo, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'bid_tenant_b_01',
      tenantB,
      'DEMO TENANT B: Red Sea Substation Engineering Consultancy',
      'Red Sea Fictional Authority (Tenant B)',
      'OPP-RS-2026-999',
      'KSA',
      '2026-12-28T12:00:00+03:00',
      'en',
      'SAR',
      'ENGINEERING',
      'restricted',
      'Tenant B confidential notes — must never leak across tenants.',
      'intake',
      'usr_owner_b',
      null,
      1,
      now,
      now,
    ]
  );

  // Seed initial draft sections for Demo Bid A — strictly separated into Technical Proposal and Commercial Proposal
  const techSections = [
    { id: 'sec_demo_executive_summary', key: 'executive_summary', docType: 'technical', title: 'Executive Summary & Scope Overview', num: '1.', order: 1, dir: 'ltr', opt: 0 },
    { id: 'sec_demo_technical_architecture', key: 'technical_architecture', docType: 'technical', title: 'Technical Architecture & Security', num: '2.', order: 2, dir: 'ltr', opt: 0 },
    { id: 'sec_demo_delivery_methodology', key: 'delivery_methodology', docType: 'technical', title: 'Delivery Plan, Methodology & Team Governance', num: '3.', order: 3, dir: 'ltr', opt: 0 },
    { id: 'sec_demo_technical_assumptions_risks', key: 'technical_assumptions_risks', docType: 'technical', title: 'Technical Assumptions, Risks & Compliance', num: '4.', order: 4, dir: 'ltr', opt: 0 },
  ];

  const commSections = [
    { id: 'sec_demo_commercial_pricing_schedule', key: 'commercial_pricing_schedule', docType: 'commercial', title: 'Commercial Summary & Pricing Schedule', num: '1.', order: 1, dir: 'ltr', opt: 0 },
    { id: 'sec_demo_commercial_rate_breakdown', key: 'commercial_rate_breakdown', docType: 'commercial', title: 'Rate Breakdown & Applicable Taxes', num: '2.', order: 2, dir: 'ltr', opt: 0 },
    { id: 'sec_demo_commercial_payment_milestones', key: 'commercial_payment_milestones', docType: 'commercial', title: 'Payment Milestones & Proposal Validity', num: '3.', order: 3, dir: 'ltr', opt: 0 },
    { id: 'sec_demo_commercial_assumptions', key: 'commercial_assumptions', docType: 'commercial', title: 'Commercial Terms, Assumptions & Exclusions', num: '4.', order: 4, dir: 'ltr', opt: 0 },
  ];

  for (const sec of [...techSections, ...commSections]) {
    await db.execute(
      `INSERT INTO draft_sections (id, tenant_id, bid_id, document_type, section_key, title, section_number, sort_order, current_version_id, is_controlled, is_optional, rtl_direction, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [sec.id, tenantA, bidA, sec.docType, sec.key, sec.title, sec.num, sec.order, null, 1, sec.opt, sec.dir, now]
    );
  }

  // Replace the placeholder snapshot hashes with the real content hash, so the seeded versions
  // are approvable as-is and the export gate sees no drift.
  for (const [versionId, docType] of [
    [bidVerA, 'technical'],
    [bidVerAComm, 'commercial'],
  ] as const) {
    const realHash = await computeBidContentHash(db, tenantA, bidA, docType);
    await db.execute(`UPDATE bid_versions SET content_hash = ? WHERE id = ? AND tenant_id = ?`, [
      realHash,
      versionId,
      tenantA,
    ]);
  }

  await recordAuditEvent(db, {
    tenantId: tenantA,
    actorId: 'usr_admin_a',
    eventType: 'demo.workspace_seeded',
    resourceType: 'tenant',
    resourceId: tenantA,
    metadata: { isDemo: true, syntheticOnly: true },
  });
}

/**
 * Gives the synthetic demo bid one finished run of the three-agent pipeline, so Tender analysis,
 * Clarifications, the Risk register and Review & gaps show real content on a demo server instead
 * of an empty screen. The agents run in built-in rules mode (no model, nothing leaves the server)
 * and the demo bid owner accepts each one, saving no facts and drafting no sections, so the bid's
 * own data is left exactly as seeded. Runs once: a demo bid that already has any pipeline run, or
 * a bid that is not marked as demo, is left alone. Called by the demo server at start-up and by
 * the migrate-and-seed job, after seedDemoDataIfEmpty; tests seed without it so they start clean.
 */
export async function ensureDemoPipelineRun(db: DatabaseAdapter): Promise<void> {
  const tenantId = 'ten_demo_riyadh';
  const bidId = 'bid_demo_riyadh_01';
  const demoBid = await db.queryOne<{ id: string }>(
    // A parameter, not a literal 1: the column is an integer in SQLite and a boolean in PostgreSQL.
    `SELECT id FROM bids WHERE id = ? AND tenant_id = ? AND is_demo = ?`,
    [bidId, tenantId, 1]
  );
  if (!demoBid) return;
  const anyRun = await db.queryOne<{ n: number }>(
    `SELECT COUNT(*) AS n FROM bid_pipeline_runs WHERE tenant_id = ? AND bid_id = ?`,
    [tenantId, bidId]
  );
  if (Number(anyRun?.n ?? 0) > 0) return;
  const owner = await db.queryOne<{ id: string }>(`SELECT id FROM users WHERE id = 'usr_owner_a'`);
  if (!owner) return;

  const { decidePipelineAgent, findPipelineBid, runPipelineAgent, startPipeline } = await import('../services/bid-pipeline');
  const { PIPELINE_AGENT_KEYS, RULES_MODEL_ID } = await import('@/lib/bid-agent/pipeline');
  const bid = await findPipelineBid(db, tenantId, bidId);
  if (!bid) return;
  const ctx = { db, tenantId, userId: owner.id, canSeePrices: true };
  const run = await startPipeline(ctx, bid);
  for (const agent of PIPELINE_AGENT_KEYS) {
    const ran = await runPipelineAgent(ctx, bid, run.id, agent, RULES_MODEL_ID);
    if (!ran.ok) return;
    await decidePipelineAgent(ctx, bid, run.id, agent, {
      action: 'accept',
      note: 'Accepted for the demo workspace.',
      applyFacts: [],
      draftSections: [],
    });
  }
}


/**
 * Idempotent upgrade backfill for an existing local demo database created before dual Technical/Commercial support.
 */
async function backfillDualDocDefaultsIfNeeded(db: DatabaseAdapter): Promise<void> {
  const now = new Date().toISOString();
  const tenantA = 'ten_demo_riyadh';
  const bidA = 'bid_demo_riyadh_01';

  const hasTechTpl = await db.queryOne(`SELECT id FROM document_templates WHERE id = 'tpl_demo_tech'`);
  if (!hasTechTpl) {
    const techCfg = {
      pageSize: 'A4',
      marginsMm: { top: 20, right: 20, bottom: 20, left: 20 },
      fontFamily: 'Helvetica',
      headingStyle: 'numbered_decimal',
      dateFormat: 'DD MMM YYYY',
      currencyDisplay: 'prefix',
      citationStyle: 'endnotes',
      languageMode: 'bilingual',
      sections: [
        { key: 'executive_summary', title: 'Executive Summary & Scope Overview', numberPrefix: '1.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: ['Requirement Alignment Summary'], guidance: 'Summarize technical scope, outcomes, and compliance without commercial pricing.' },
        { key: 'technical_architecture', title: 'Technical Architecture & Security', numberPrefix: '2.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: [], guidance: 'Detail cloud integration, OIDC SSO, and security controls.' },
        { key: 'delivery_methodology', title: 'Delivery Plan, Methodology & Team Governance', numberPrefix: '3.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: ['Milestone Schedule'], guidance: 'Outline phased methodology, team roles, UAT, and SLA governance.' },
        { key: 'technical_assumptions_risks', title: 'Technical Assumptions, Risks & Compliance', numberPrefix: '4.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: [], guidance: 'List scope boundaries, technical risks, mitigations, and compliance traceability.' },
      ],
      appendices: [],
      recurringTables: [{ title: 'Technical Compliance Matrix', columns: ['Requirement ID', 'Requirement', 'Compliance Status', 'Technical Response'] }],
      localWordingNote: 'Technical Proposal template — pricing and commercial unit rates are intentionally excluded unless explicitly enabled.',
    };
    const hasTenant = await db.queryOne(`SELECT id FROM tenants WHERE id = ?`, [tenantA]);
    if (hasTenant) {
      await db.execute(
        `INSERT INTO document_templates (id, tenant_id, name, client_segment, industry, proposal_type, document_scope, language_mode, status, is_default, current_version_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['tpl_demo_tech', tenantA, 'KSA Enterprise IT & SI — Technical Proposal (A4 Bilingual)', 'Enterprise & Public Sector', 'IT & Systems Integration', 'Technical Proposal', 'technical', 'bilingual', 'approved', 1, 'tplv_demo_tech_1', now, now]
      );
      await db.execute(
        `INSERT INTO template_versions (id, tenant_id, template_id, version_number, layout_config_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        ['tplv_demo_tech_1', tenantA, 'tpl_demo_tech', 1, JSON.stringify(techCfg), now]
      );
    }
  }

  const hasCommTpl = await db.queryOne(`SELECT id FROM document_templates WHERE id = 'tpl_demo_comm'`);
  if (!hasCommTpl) {
    const commCfg = {
      pageSize: 'A4',
      marginsMm: { top: 20, right: 20, bottom: 20, left: 20 },
      fontFamily: 'Helvetica',
      headingStyle: 'numbered_decimal',
      dateFormat: 'DD MMM YYYY',
      currencyDisplay: 'prefix',
      citationStyle: 'endnotes',
      languageMode: 'bilingual',
      sections: [
        { key: 'commercial_pricing_schedule', title: 'Commercial Summary & Pricing Schedule', numberPrefix: '1.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: ['Pricing Schedule'], guidance: 'Summarize fixed/T&M total fee, discounts, VAT profile, and commercial compliance.' },
        { key: 'commercial_rate_breakdown', title: 'Rate Breakdown & Applicable Taxes', numberPrefix: '2.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: ['Rate Breakdown'], guidance: 'Present deterministic rate-card line items and tax disclosure.' },
        { key: 'commercial_payment_milestones', title: 'Payment Milestones & Proposal Validity', numberPrefix: '3.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: ['Payment Schedule'], guidance: 'Specify milestone billing triggers, invoicing cadence, and validity period.' },
        { key: 'commercial_assumptions', title: 'Commercial Terms, Assumptions & Exclusions', numberPrefix: '4.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: [], guidance: 'List explicit pricing assumptions, exclusions, and dependencies requiring finance sign-off.' },
      ],
      appendices: [],
      recurringTables: [{ title: 'Pricing & Payment Schedule', columns: ['Item / Milestone', 'Description', 'Share / Unit', 'Amount (SAR)'] }],
      localWordingNote: 'Commercial Proposal template — technical implementation detail is excluded unless explicitly enabled.',
    };
    const hasTenant = await db.queryOne(`SELECT id FROM tenants WHERE id = ?`, [tenantA]);
    if (hasTenant) {
      await db.execute(
        `INSERT INTO document_templates (id, tenant_id, name, client_segment, industry, proposal_type, document_scope, language_mode, status, is_default, current_version_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['tpl_demo_comm', tenantA, 'KSA Enterprise SAR — Commercial Proposal (A4 Bilingual)', 'Enterprise & Public Sector', 'IT & Systems Integration', 'Commercial Proposal', 'commercial', 'bilingual', 'approved', 0, 'tplv_demo_comm_1', now, now]
      );
      await db.execute(
        `INSERT INTO template_versions (id, tenant_id, template_id, version_number, layout_config_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        ['tplv_demo_comm_1', tenantA, 'tpl_demo_comm', 1, JSON.stringify(commCfg), now]
      );
    }
  }

  const demoBid = await db.queryOne<{ id: string; commercial_version_id: string | null }>(
    `SELECT id, commercial_version_id FROM bids WHERE id = ?`,
    [bidA]
  );
  if (demoBid && !demoBid.commercial_version_id) {
    const commVerId = 'bv_demo_riyadh_01_comm_1';
    await db.execute(
      `INSERT INTO bid_versions (id, tenant_id, bid_id, document_type, version_number, content_hash, summary_note, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [commVerId, tenantA, bidA, 'commercial', 1, sha256Hex('initial-demo-comm-version'), 'Initialized Commercial Proposal document', 'usr_owner_a', now]
    );
    await db.execute(
      `UPDATE bids
       SET technical_template_id = COALESCE(technical_template_id, 'tpl_demo_tech'),
           commercial_template_id = COALESCE(commercial_template_id, 'tpl_demo_comm'),
           commercial_version_id = ?,
           technical_status = COALESCE(technical_status, status),
           commercial_status = COALESCE(commercial_status, 'drafting')
       WHERE id = ?`,
      [commVerId, bidA]
    );

    // Ensure Technical has section 4 technical_assumptions_risks instead of commercial_assumptions and Commercial has all 5 sections
    const existingTechAssump = await db.queryOne(`SELECT id FROM draft_sections WHERE bid_id = ? AND document_type = 'technical' AND section_key = 'technical_assumptions_risks'`, [bidA]);
    if (!existingTechAssump) {
      await db.execute(
        `INSERT INTO draft_sections (id, tenant_id, bid_id, document_type, section_key, title, section_number, sort_order, current_version_id, is_controlled, is_optional, rtl_direction, updated_at)
         VALUES (?, ?, ?, 'technical', 'technical_assumptions_risks', 'Technical Assumptions, Risks & Compliance', '4.', 4, NULL, TRUE, FALSE, 'ltr', ?)`,
        ['sec_demo_technical_assumptions_risks', tenantA, bidA, now]
      );
    }

    const commSecs = [
      { id: 'sec_demo_commercial_pricing_schedule', key: 'commercial_pricing_schedule', title: 'Commercial Summary & Pricing Schedule', num: '1.', order: 1, dir: 'ltr', opt: 0 },
      { id: 'sec_demo_commercial_rate_breakdown', key: 'commercial_rate_breakdown', title: 'Rate Breakdown & Applicable Taxes', num: '2.', order: 2, dir: 'ltr', opt: 0 },
      { id: 'sec_demo_commercial_payment_milestones', key: 'commercial_payment_milestones', title: 'Payment Milestones & Proposal Validity', num: '3.', order: 3, dir: 'ltr', opt: 0 },
      { id: 'sec_demo_commercial_assumptions', key: 'commercial_assumptions', title: 'Commercial Terms, Assumptions & Exclusions', num: '4.', order: 4, dir: 'ltr', opt: 0 },
    ];
    for (const s of commSecs) {
      const existsSec = await db.queryOne(
        `SELECT id FROM draft_sections WHERE bid_id = ? AND document_type = 'commercial' AND section_key = ?`,
        [bidA, s.key]
      );
      if (!existsSec) {
        await db.execute(
          `INSERT INTO draft_sections (id, tenant_id, bid_id, document_type, section_key, title, section_number, sort_order, current_version_id, is_controlled, is_optional, rtl_direction, updated_at)
           VALUES (?, ?, ?, 'commercial', ?, ?, ?, ?, NULL, TRUE, ?, ?, ?)`,
          [s.id, tenantA, bidA, s.key, s.title, s.num, s.order, s.opt, s.dir, now]
        );
      }
    }
    await db.execute(
      `UPDATE extracted_requirements SET mapped_document_type = CASE WHEN category = 'Commercial' THEN 'commercial' ELSE 'technical' END WHERE bid_id = ?`,
      [bidA]
    );
  }

  // Clean up legacy Arabic RTL sections from English demo bid if previously seeded
  if (demoBid) {
    await db.execute(
      `UPDATE draft_sections SET current_version_id = NULL WHERE bid_id = ? AND id IN ('sec_demo_arabic_summary', 'sec_demo_arabic_commercial_summary')`,
      [bidA]
    );
    await db.execute(
      `DELETE FROM draft_sections WHERE bid_id = ? AND id IN ('sec_demo_arabic_summary', 'sec_demo_arabic_commercial_summary')`,
      [bidA]
    );
  }

  // Ensure all demo reviewer accounts exist and are active in demo mode so separation-of-duties
  // personas (tech, commercial, executive) can sign in on existing local demo databases.
  const cfg = getConfig();
  if (cfg.enableDemoMode) {
    const hasTenant = await db.queryOne(`SELECT id FROM tenants WHERE id = ?`, [tenantA]);
    if (hasTenant) {
      const demoPasswordHash = hashPassword(cfg.demoUserPassword ?? DEMO_PASSWORD);
      const requiredDemoUsers = [
        { id: 'usr_owner_a', email: 'owner@demo-najd.example', name: 'Tariq Al-Mansoor (Bid Owner)', role: 'bid_owner' },
        { id: 'usr_tech_a', email: 'tech@demo-najd.example', name: 'Noura Al-Harbi (Tech Reviewer)', role: 'technical_reviewer' },
        { id: 'usr_comm_a', email: 'finance@demo-najd.example', name: 'Faisal Al-Qahtani (Commercial Reviewer)', role: 'commercial_reviewer' },
        { id: 'usr_exec_a', email: 'exec@demo-najd.example', name: 'Salma Al-Dosari (Executive Approver)', role: 'executive_approver' },
        { id: 'usr_admin_a', email: 'admin@demo-najd.example', name: 'Khalid Al-Saud (Tenant Admin)', role: 'admin' },
      ];
      for (const u of requiredDemoUsers) {
        const existingUser = await db.queryOne<{ id: string }>(`SELECT id FROM users WHERE email = ?`, [u.email]);
        if (!existingUser) {
          await db.execute(
            `INSERT INTO users (id, email, name, password_hash, mfa_enabled, is_active, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [u.id, u.email, u.name, demoPasswordHash, false, true, now]
          );
          await db.execute(
            `INSERT INTO memberships (id, tenant_id, user_id, role, created_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (id) DO NOTHING`,
            [`mem_${u.id}`, tenantA, u.id, u.role, now]
          );
        } else {
          await db.execute(
            `UPDATE users SET password_hash = ?, is_active = ?, locked_until = NULL, failed_login_count = 0 WHERE id = ?`,
            [demoPasswordHash, true, existingUser.id]
          );
          await db.execute(
            `INSERT INTO memberships (id, tenant_id, user_id, role, created_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (id) DO NOTHING`,
            [`mem_${existingUser.id}`, tenantA, existingUser.id, u.role, now]
          );
        }
      }
    }
  }
}

/**
 * Synthetic subscriptions so the demo shows both cases: Najd on Professional at the launch price
 * with one paid invoice, Red Sea on a Starter trial that ends soon.
 */
async function seedDemoSubscriptions(db: DatabaseAdapter, tenantA: string, tenantB: string, now: Date): Promise<void> {
  const start = addDays(now, -75);
  const end = addCycle(start, 'yearly');
  await db.execute(
    `INSERT INTO tenant_subscriptions (tenant_id, plan_code, status, billing_cycle, trial_ends_at, current_period_start, current_period_end,
       cancel_at_period_end, discount_pct, limit_overrides_json, payment_provider, notes, created_at, updated_at)
     VALUES (?, 'professional', 'active', 'yearly', ?, ?, ?, ?, '0', '{}', 'manual', ?, ?, ?)`,
    [tenantA, addDays(start, -1), start, end, false, 'DEMO: launch price (synthetic).', now.toISOString(), now.toISOString()]
  );
  const amounts = invoiceAmounts(PLANS.professional.yearlyPriceSar, '0');
  await db.execute(
    `INSERT INTO subscription_invoices (id, tenant_id, invoice_number, kind, plan_code, billing_cycle, period_start, period_end, description, currency,
       subtotal_sar, discount_sar, vat_sar, total_sar, status, issued_at, due_at, paid_at, payment_provider, payment_reference, created_at)
     VALUES (?, ?, ?, 'subscription', 'professional', 'yearly', ?, ?, ?, 'SAR', ?, ?, ?, ?, 'paid', ?, ?, ?, 'manual', ?, ?)`,
    [
      'inv_demo_a_1',
      tenantA,
      'BF-DEMO-0001',
      start,
      end,
      `BidForge AI Professional plan, yearly, ${start.slice(0, 10)} to ${end.slice(0, 10)}`,
      amounts.subtotalSar,
      amounts.discountSar,
      amounts.vatSar,
      amounts.totalSar,
      start,
      addDays(start, 14),
      addDays(start, 6),
      'DEMO bank transfer (synthetic)',
      start,
    ]
  );
  await db.execute(
    `INSERT INTO tenant_subscriptions (tenant_id, plan_code, status, billing_cycle, trial_ends_at, cancel_at_period_end, discount_pct,
       limit_overrides_json, payment_provider, notes, created_at, updated_at)
     VALUES (?, 'starter', 'trialing', 'yearly', ?, ?, '0', '{}', 'manual', ?, ?, ?)`,
    [tenantB, addDays(now, 9), false, 'DEMO: free pilot (synthetic).', now.toISOString(), now.toISOString()]
  );
}
