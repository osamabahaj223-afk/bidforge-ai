/** Shapes of the rows returned by GET /api/bids/[id] (and the server page that mirrors it). */

export type DocType = 'technical' | 'commercial';
export type StepKey =
  | 'overview'
  | 'intake'
  | 'agents'
  | 'analysis'
  | 'requirements'
  | 'compliance'
  | 'clarifications'
  | 'estimate'
  | 'technical'
  | 'commercial'
  | 'epc'
  | 'review';
export type Flag = number | boolean;

export interface BidRecord {
  id: string;
  title: string;
  customer_name: string;
  opportunity_code: string;
  jurisdiction: string;
  deadline: string;
  response_language: string;
  currency: string;
  bid_type: string;
  confidentiality: string;
  crm_notes: string;
  status: string;
  company_profile_id?: string | null;
  template_id?: string | null;
  technical_template_id?: string | null;
  commercial_template_id?: string | null;
  reference_number?: string | null;
  client_department?: string | null;
  tender_fee?: string | null;
  contract_duration?: string | null;
  /** Who the bid is for (migration 0030): government, private or oil_gas. */
  buyer_sector?: string | null;
  oil_gas_buyer?: string | null;
}

export interface VersionRow {
  id: string;
  version_number: number;
  content_hash: string;
  document_type?: DocType;
}

export interface SourceFileRow {
  id: string;
  original_name: string;
  sha256_hash: string;
  size_bytes: number;
  page_count: number;
  scan_status: string;
  /** JSON set when the upload check changed the file, e.g. {"removed":["javascript"]}. */
  scan_note?: string | null;
  parse_status: string;
  parse_error: string | null;
  ocr_used: Flag;
  /** How the pages were read, when OCR was used or some pages need checking. */
  ocr_summary?: {
    ocrPages: number;
    lowConfidencePages: number[];
    unreadablePages: number[];
    lowestConfidence: number | null;
    provider: string | null;
  } | null;
  version_number: number;
  superseded_by: string | null;
  created_at: string;
  /** Suggested document class (rfp, boq, contract, addendum...) and how sure the reader was. */
  doc_class?: string | null;
  doc_class_confidence?: string | null;
  /** Set when the same content was already uploaded under another name. */
  duplicate_of?: string | null;
}

export interface RequirementRow {
  id: string;
  stable_code: string;
  text: string;
  category: string;
  mandatory: Flag;
  origin_type: string;
  location_page: number;
  location_section: string;
  source_file_id: string;
  citation_quote: string;
  review_status: string;
  response_text: string;
  stale: Flag;
  mapped_section_key: string | null;
  mapped_document_type?: DocType | 'both' | null;
  suggested_section_title: string | null;
  unmapped_review_required: Flag;
  /** Typed trace code (TR-, CR-, LG-, AD-); null on requirements made before migration 0019. */
  trace_code?: string | null;
  requirement_type?: 'technical' | 'commercial' | 'legal' | 'administrative' | null;
  clause_ref?: string | null;
  responsible_agent?: 'technical' | 'commercial' | 'compliance' | null;
  interpretation?: string | null;
  evidence_text?: string | null;
}

export interface SectionRow {
  id: string;
  section_key: string;
  title: string;
  section_number?: string;
  document_type?: DocType;
  is_optional?: Flag;
  rtl_direction: 'ltr' | 'rtl';
  version_number: number | null;
  content: string | null;
  needs_confirmation_count: number | null;
  is_demo_output: Flag | null;
  model_provider: string | null;
  model_name: string | null;
}

export interface EstimateLine {
  id: string;
  roleCode: string;
  roleName: string;
  quantity: string;
  unit: string;
  unitSellRate: string;
  unitCostRate: string;
  discountPct: string;
  sourceRef: string;
  /** Set by the server on save: where the cost rate came from. */
  costSource?: 'rate_card' | 'supplier_quote' | 'manual';
  /** The uploaded supplier quote line this estimate line is priced from. */
  supplierQuoteId?: string | null;
  /** Title of the BOQ section this line sits under; '' or absent for none (D-047). */
  section?: string;
  /** Set by the server on save: the line's priced amounts, rounded to the cent. */
  grossSell?: string;
  netSell?: string;
  lineCost?: string;
}

export interface RateRole {
  roleCode: string;
  roleName: string;
  unit?: string;
  unitSellRate: string;
  unitCostRate: string;
}

export interface EstimateRow {
  line_items_json: string | EstimateLine[];
  overall_discount_pct: string;
  assumptions: string;
  exclusions: string;
  subtotal: string;
  discount_total: string;
  taxable_amount: string;
  tax_amount: string;
  total_price: string;
  delivery_cost: string;
  gross_margin_pct: string;
  markup_pct: string;
  margin_floor_pct: string;
  below_floor: Flag;
  requires_confirmation: Flag;
  updated_at: string;
}

export interface ApprovalRow {
  id: string;
  bid_version_id: string;
  version_hash: string;
  document_type?: DocType;
  stage: string;
  decision: string;
  reason: string;
  is_exception_approval: Flag;
  decided_at: string;
  reviewer_id?: string;
  reviewer_name: string | null;
}

export interface FindingRow {
  id: string;
  severity: string;
  category: string;
  title: string;
  rationale: string;
  source_ref: string;
  document_type?: DocType | null;
}

export interface ExportRow {
  id: string;
  document_type?: DocType;
  format: string;
  is_draft_watermark: Flag;
  created_at: string;
}

export interface ExportGate {
  documentType: DocType;
  canExportFinal: boolean;
  reasons: string[];
  requiredStages: string[];
  approvedStages: string[];
  missingStages: string[];
  belowFloor: boolean;
  hasSignedMarginException: boolean;
  currentBidVersionId: string | null;
  currentVersionHash: string | null;
}

export interface TemplateOption {
  id: string;
  name: string;
  industry: string;
  language_mode: string;
  document_scope?: string;
}

export interface CompanyProfileOption {
  id: string;
  profile_name: string;
  display_name: string;
}

export interface KnowledgeAsset {
  id: string;
  title: string;
  category?: string;
  lifecycle_status: string;
  expiry_date: string | null;
  conflict_group: string | null;
}

export interface WorkspaceData {
  bid: BidRecord;
  versions?: VersionRow[];
  sourceFiles?: SourceFileRow[];
  requirements?: RequirementRow[];
  sections?: SectionRow[];
  estimate?: EstimateRow | null;
  derivedBoqItems?: EstimateLine[];
  approvals?: ApprovalRow[];
  findings?: FindingRow[];
  exports?: ExportRow[];
  disabledAssetIds?: string[];
  rateVersions?: Array<{ id: string; roles_json: string | RateRole[]; rate_card_name?: string }>;
  ruleVersions?: Array<{ id: string; rule_set_name?: string }>;
  approvalPolicy?: { margin_floor_pct?: string } | null;
  exportGate?: ExportGate;
  technicalExportGate?: ExportGate;
  commercialExportGate?: ExportGate;
  companyProfiles?: CompanyProfileOption[];
  brandingSnapshot?: { snapshot_hash: string } | null;
  templates?: TemplateOption[];
}

export const DOC_LABEL: Record<DocType, string> = {
  technical: 'Technical proposal',
  commercial: 'Commercial proposal',
};

export const STAGE_LABEL: Record<string, string> = {
  bid_owner: 'Bid owner',
  technical_reviewer: 'Technical reviewer',
  commercial_reviewer: 'Commercial reviewer',
  executive_approver: 'Executive approver',
};

export function docTypeOf(row: { document_type?: string | null }): DocType {
  return row.document_type === 'commercial' ? 'commercial' : 'technical';
}

export function parseJsonArray<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}
