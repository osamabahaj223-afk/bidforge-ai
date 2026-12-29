import type { TemplateConfig } from '@/lib/types';

export interface AuditRow {
  id: string;
  event_type: string;
  actor_id: string | null;
  actor_email?: string | null;
  resource_type: string;
  resource_id: string;
  event_hash: string;
  created_at: string;
}

export interface AuditIntegrity {
  valid: boolean;
  totalEvents: number;
  reason?: string;
}

export interface ProviderConfigRow {
  provider_type: string;
  model_name: string;
  data_region: string;
  endpoint_url: string | null;
  allow_external_inference: number | boolean;
  training_opt_out: number | boolean;
  max_tokens_per_run: number;
  kill_switch: number | boolean;
}

export interface ApprovalPolicyRow {
  margin_floor_pct: string;
  allow_exception: number | boolean;
}

export interface RetentionPolicyRow {
  source_days: number;
  derived_days: number;
  export_days: number;
  legal_hold: number | boolean;
}

export interface DsrRow {
  id: string;
  record_type: string;
  subject_ref: string;
  status: string;
  created_at?: string;
  due_at?: string | null;
  detected_at?: string | null;
  authority_notified_at?: string | null;
  subjects_notified_at?: string | null;
  raised_by_subject?: number | boolean | null;
}

export interface CompanyProfileRow {
  id: string;
  profile_name: string;
  legal_name: string;
  display_name: string;
  registration_id: string;
  tax_id: string;
  address: string;
  contact_email: string;
  contact_phone: string;
  brand_color: string;
  header_text: string;
  footer_text: string;
  cover_subtitle: string;
  show_registration_id: number | boolean;
  show_tax_id: number | boolean;
  show_address: number | boolean;
  show_contact: number | boolean;
  status: string;
  is_default: number | boolean;
  version_number?: number;
  logo_name?: string | null;
}

export interface TemplateRow {
  id: string;
  name: string;
  client_segment: string;
  industry: string;
  proposal_type: string;
  document_scope?: 'technical' | 'commercial' | 'both';
  language_mode: string;
  status: string;
  is_default: number | boolean;
  source_docx_name: string | null;
  version_number?: number;
  layout_config_json?: string;
}

export interface AdminSettingsBundle {
  providerConfig: ProviderConfigRow | null;
  approvalPolicy: ApprovalPolicyRow | null;
  retentionPolicy: RetentionPolicyRow | null;
}

export interface AnalyzedTemplateDraft {
  name: string;
  clientSegment: string;
  industry: string;
  proposalType: string;
  documentScope: 'technical' | 'commercial' | 'both';
  sourceDocxName: string | null;
  config: TemplateConfig;
}

export const OFFLINE_MESSAGE = 'We couldn’t reach the server. Check your connection and try again.';
