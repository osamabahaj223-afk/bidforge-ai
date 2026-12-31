import { z } from 'zod';
import { BUYER_SECTORS, OIL_GAS_BUYERS } from './bid-sector/sectors';
import { normalizeSectionTitle } from './commercial/boq-sections';

export const ROLES = [
  'admin',
  'bid_owner',
  'contributor',
  'technical_reviewer',
  'commercial_reviewer',
  'executive_approver',
  'auditor',
] as const;

export type Role = (typeof ROLES)[number];

export const DOCUMENT_TYPES = ['technical', 'commercial'] as const;
export type ProposalDocumentType = (typeof DOCUMENT_TYPES)[number];

export const DOCUMENT_SCOPES = ['technical', 'commercial', 'both'] as const;
export type DocumentScope = (typeof DOCUMENT_SCOPES)[number];

export const BID_STATUSES = [
  'intake',
  'drafting',
  'in_review',
  'approved',
  'exported',
  'archived',
] as const;
export type BidStatus = (typeof BID_STATUSES)[number];

export const REQUIREMENT_STATUSES = [
  'unreviewed',
  'compliant',
  'partial',
  'exception',
  'clarification',
  'not_applicable',
] as const;
export type RequirementStatus = (typeof REQUIREMENT_STATUSES)[number];

export const KNOWLEDGE_LIFECYCLE = ['draft', 'review', 'approved', 'retired'] as const;
export type KnowledgeLifecycle = (typeof KNOWLEDGE_LIFECYCLE)[number];

export const APPROVAL_STAGES = [
  'bid_owner',
  'technical_reviewer',
  'commercial_reviewer',
  'executive_approver',
] as const;
export type ApprovalStage = (typeof APPROVAL_STAGES)[number];

export const APPROVAL_DECISIONS = [
  'pending',
  'approved',
  'rejected',
  'changes_requested',
  'invalidated',
] as const;
export type ApprovalDecision = (typeof APPROVAL_DECISIONS)[number];

export const CreateBidSchema = z.object({
  title: z.string().trim().min(3).max(200),
  customerName: z.string().trim().min(2).max(200),
  opportunityCode: z.string().trim().min(2).max(80),
  jurisdiction: z.string().trim().min(2).max(80).default('KSA'),
  deadline: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}/)),
  responseLanguage: z.enum(['en', 'ar', 'bilingual']).default('en'),
  currency: z.string().trim().min(3).max(8).default('SAR'),
  bidType: z.string().trim().min(2).max(60).default('IT_SI'),
  confidentiality: z.enum(['internal', 'confidential', 'restricted']).default('confidential'),
  crmNotes: z.string().max(5000).default(''),
  referenceNumber: z.string().trim().max(80).default(''),
  clientDepartment: z.string().trim().max(200).default(''),
  /** Who the bid is for. Left out: oil and gas when the customer name points to one, else government. */
  buyerSector: z.enum(BUYER_SECTORS).optional(),
  /** The oil and gas buyer; kept only when buyerSector is oil_gas. */
  oilGasBuyer: z.enum(OIL_GAS_BUYERS).nullable().optional(),
  companyProfileId: z.string().min(1).nullable().optional(),
  templateId: z.string().min(1).nullable().optional(),
  technicalTemplateId: z.string().min(1).nullable().optional(),
  commercialTemplateId: z.string().min(1).nullable().optional(),
});

export const UpdateRequirementSchema = z.object({
  reviewStatus: z.enum(REQUIREMENT_STATUSES).optional(),
  ownerId: z.string().nullable().optional(),
  responseText: z.string().max(8000).optional(),
  riskLevel: z.enum(['low', 'medium', 'high']).optional(),
  mandatory: z.boolean().optional(),
  mappedSectionKey: z.string().max(100).nullable().optional(),
  mappedDocumentType: z.enum(['technical', 'commercial', 'both']).optional(),
  // Tracing fields (migration 0019). The trace code itself never changes once given.
  requirementType: z.enum(['technical', 'commercial', 'legal', 'administrative']).optional(),
  responsibleAgent: z.enum(['technical', 'commercial', 'compliance']).optional(),
  clauseRef: z.string().trim().max(40).nullable().optional(),
  interpretation: z.string().max(4000).nullable().optional(),
  evidenceText: z.string().max(4000).nullable().optional(),
});

export const TemplateSectionDefSchema = z.object({
  key: z.string().trim().min(1).max(80),
  title: z.string().trim().min(2).max(180),
  numberPrefix: z.string().trim().max(20).default(''),
  required: z.boolean().default(true),
  optional: z.boolean().default(false),
  rtlDirection: z.enum(['ltr', 'rtl']).default('ltr'),
  expectedTables: z.array(z.string().max(120)).default([]),
  guidance: z.string().max(500).default(''),
});

export const TemplateConfigSchema = z.object({
  pageSize: z.enum(['A4', 'Letter']).default('A4'),
  marginsMm: z
    .object({
      top: z.number().min(10).max(50).default(20),
      right: z.number().min(10).max(50).default(20),
      bottom: z.number().min(10).max(50).default(20),
      left: z.number().min(10).max(50).default(20),
    })
    .default({ top: 20, right: 20, bottom: 20, left: 20 }),
  fontFamily: z.string().trim().min(2).max(80).default('Helvetica'),
  headingStyle: z.enum(['numbered_decimal', 'section_prefix', 'unnumbered']).default('numbered_decimal'),
  dateFormat: z.enum(['DD MMM YYYY', 'YYYY-MM-DD', 'DD/MM/YYYY']).default('DD MMM YYYY'),
  currencyDisplay: z.enum(['prefix', 'suffix']).default('prefix'),
  citationStyle: z.enum(['footnotes', 'endnotes', 'source_section']).default('endnotes'),
  languageMode: z.enum(['en', 'ar', 'bilingual']).default('bilingual'),
  sections: z.array(TemplateSectionDefSchema).min(1).max(30),
  appendices: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(80),
        title: z.string().trim().min(2).max(180),
        rtlDirection: z.enum(['ltr', 'rtl']).default('ltr'),
      })
    )
    .default([]),
  recurringTables: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(160),
        columns: z.array(z.string().trim().min(1).max(80)).min(1).max(12),
      })
    )
    .default([]),
  localWordingNote: z
    .string()
    .max(500)
    .default('Configurable local layout and wording; subject to authorized reviewer confirmation.'),
});

export type TemplateConfig = z.infer<typeof TemplateConfigSchema>;
export type TemplateSectionDef = z.infer<typeof TemplateSectionDefSchema>;

export const DocumentTemplateInputSchema = z.object({
  name: z.string().trim().min(3).max(180),
  clientSegment: z.string().trim().min(2).max(100).default('General'),
  industry: z.string().trim().min(2).max(100).default('IT & Systems Integration'),
  proposalType: z.string().trim().min(2).max(100).default('Technical Proposal'),
  documentScope: z.enum(DOCUMENT_SCOPES).default('both'),
  languageMode: z.enum(['en', 'ar', 'bilingual']).default('bilingual'),
  status: z.enum(['draft', 'approved', 'retired']).default('draft'),
  isDefault: z.boolean().default(false),
  sourceDocxName: z.string().max(200).nullable().optional(),
  layoutConfig: TemplateConfigSchema,
});

export const CompanyProfileInputSchema = z.object({
  profileName: z.string().trim().min(2).max(120),
  legalName: z.string().trim().min(2).max(200),
  displayName: z.string().trim().min(2).max(200),
  registrationId: z.string().trim().max(80).default(''),
  taxId: z.string().trim().max(80).default(''),
  address: z.string().trim().max(400).default(''),
  contactEmail: z.string().trim().email().or(z.literal('')).default(''),
  contactPhone: z.string().trim().max(60).default(''),
  brandColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Brand color must be a 6-digit hex color')
    .default('#0f4c81'),
  headerText: z.string().trim().max(200).default(''),
  footerText: z.string().trim().max(200).default(''),
  coverSubtitle: z.string().trim().max(200).default('Technical & Commercial Proposal'),
  showRegistrationId: z.boolean().default(false),
  showTaxId: z.boolean().default(false),
  showAddress: z.boolean().default(true),
  showContact: z.boolean().default(true),
  status: z.enum(['draft', 'enabled', 'retired']).default('draft'),
  isDefault: z.boolean().default(false),
});

// UpdateRequirementSchema merged above

export const CreateKnowledgeAssetSchema = z.object({
  title: z.string().trim().min(3).max(200),
  category: z.string().trim().min(2).max(80),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  confidentiality: z.enum(['internal', 'confidential', 'restricted']).default('internal'),
  allowedUse: z.string().trim().min(2).max(120).default('proposal_evidence'),
  expiryDate: z.string().nullable().optional(),
  conflictGroup: z.string().trim().max(80).nullable().optional(),
  content: z.string().trim().min(10).max(20000),
  sourceProvenance: z.string().trim().min(3).max(300),
});

export const UpdateKnowledgeAssetSchema = z.object({
  lifecycleStatus: z.enum(KNOWLEDGE_LIFECYCLE).optional(),
  content: z.string().trim().min(10).max(20000).optional(),
  sourceProvenance: z.string().trim().min(3).max(300).optional(),
  expiryDate: z.string().nullable().optional(),
});

export const EstimateLineItemSchema = z.object({
  id: z.string().min(1),
  roleCode: z.string().min(1).max(60),
  roleName: z.string().min(1).max(120),
  quantity: z.string().regex(/^\d+(\.\d{1,4})?$/),
  unit: z.enum(['day', 'hour', 'unit', 'milestone']).default('day'),
  unitSellRate: z.string().regex(/^\d+(\.\d{1,4})?$/),
  unitCostRate: z.string().regex(/^\d+(\.\d{1,4})?$/),
  discountPct: z.string().regex(/^\d+(\.\d{1,4})?$/).default('0'),
  sourceRef: z.string().max(200).default('Manual scope input'),
  /** The stored supplier quote this line is priced from. The server takes the line's cost from it. */
  supplierQuoteId: z.string().min(1).max(60).nullable().optional(),
  /** Title of the BOQ section the line sits under (D-047). A heading, not a price: totals ignore it. */
  section: z
    .string()
    .max(400)
    .optional()
    .transform((v) => normalizeSectionTitle(v) || undefined),
});

export const SaveEstimateSchema = z.object({
  rateCardVersionId: z.string().nullable().optional(),
  taxProfileId: z.string().nullable().optional(),
  overallDiscountPct: z.string().regex(/^\d+(\.\d{1,4})?$/).default('0'),
  assumptions: z.string().max(5000).default(''),
  exclusions: z.string().max(5000).default(''),
  lineItems: z.array(EstimateLineItemSchema).min(1).max(200),
});

export const ApprovalDecisionSchema = z.object({
  documentType: z.enum(DOCUMENT_TYPES).default('technical'),
  stage: z.enum(APPROVAL_STAGES),
  decision: z.enum(['approved', 'rejected', 'changes_requested']),
  reason: z.string().trim().min(3).max(2000),
  isExceptionApproval: z.boolean().default(false),
  bidVersionId: z.string().min(1),
  versionHash: z.string().min(8),
});

export const ExportRequestSchema = z.object({
  documentType: z.enum(DOCUMENT_TYPES).default('technical'),
  format: z.enum(['pdf', 'docx']),
  mode: z.enum(['final', 'draft_preview']).default('final'),
});

export const DraftRunSchema = z.object({
  documentType: z.enum(['technical', 'commercial', 'all']).default('all'),
  sectionKeys: z.array(z.string().min(1).max(80)).min(1).max(25).optional(),
});

export const EditSectionSchema = z.object({
  content: z.string().min(1).max(40000),
  rtlDirection: z.enum(['ltr', 'rtl']).optional(),
});

export interface SessionContext {
  userId: string;
  email: string;
  name: string;
  tenantId: string;
  tenantName: string;
  role: Role;
  isDemoTenant: boolean;
  preferredLanguage?: 'en' | 'ar';
  mfaEnabled?: boolean;
  mfaRequired?: boolean;
  mustChangePassword?: boolean;
  /** A workspace admin listed in PLATFORM_OWNER_EMAILS: manages every company's subscription. */
  isPlatformOwner?: boolean;
}

/**
 * For PATCH bodies validated with `Schema.partial()`: keeps only the keys the caller actually
 * sent. Zod 4 fills in a field's `.default()` even when the key is absent from a partial object,
 * which would silently reset every field the caller did not mention.
 */
export function onlyProvidedKeys<T extends Record<string, unknown>>(parsed: T, rawBody: unknown): T {
  const sent = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {};
  return Object.fromEntries(Object.entries(parsed).filter(([key]) => key in sent)) as T;
}
