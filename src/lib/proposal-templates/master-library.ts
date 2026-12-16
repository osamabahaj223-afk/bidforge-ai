import type { ProposalDocumentType } from '@/lib/types';

export type TocClassification = 'mandatory' | 'optional' | 'conditional';

export interface MasterSectionDef {
  key: string;
  masterOrder: number;
  group: string;
  title: string;
  documentType: ProposalDocumentType;
  description: string;
  defaultClassification: TocClassification;
  coreDefault: boolean;
  evidenceRequired: string;
  matchKeywords: string[];
}

function tech(
  masterOrder: number,
  group: string,
  key: string,
  title: string,
  description: string,
  defaultClassification: TocClassification,
  coreDefault: boolean,
  evidenceRequired: string,
  matchKeywords: string[]
): MasterSectionDef {
  return {
    key,
    masterOrder,
    group,
    title,
    documentType: 'technical',
    description,
    defaultClassification,
    coreDefault,
    evidenceRequired,
    matchKeywords,
  };
}

function comm(
  masterOrder: number,
  group: string,
  key: string,
  title: string,
  description: string,
  defaultClassification: TocClassification,
  coreDefault: boolean,
  evidenceRequired: string,
  matchKeywords: string[]
): MasterSectionDef {
  return {
    key,
    masterOrder,
    group,
    title,
    documentType: 'commercial',
    description,
    defaultClassification,
    coreDefault,
    evidenceRequired,
    matchKeywords,
  };
}

/**
 * 53-section Technical Proposal Master Library (Sections A–E).
 * Used as a configurable library—never dumped wholesale into a tender.
 */
export const TECHNICAL_MASTER_LIBRARY: MasterSectionDef[] = [
  // A. Front Matter (1–8)
  tech(1, 'A. Front Matter', 'tech_cover_page', 'Cover Page', 'Branded technical proposal cover page with tender reference, client, and submission date.', 'mandatory', true, 'Approved company profile & brand logo', ['cover']),
  tech(2, 'A. Front Matter', 'tech_confidentiality', 'Confidentiality Statement', 'Standard confidentiality and intellectual property notice for the technical submission.', 'optional', false, 'Approved legal confidentiality notice', ['confidential', 'nda', 'proprietary']),
  tech(3, 'A. Front Matter', 'tech_submission_letter', 'Technical Submission Letter', 'Formal transmittal letter signed by an authorized representative without commercial pricing.', 'mandatory', true, 'Authorized signatory profile', ['submission letter', 'cover letter', 'transmittal', 'etimad']),
  tech(4, 'A. Front Matter', 'tech_toc', 'Table of Contents', 'Auto-generated table of contents with section numbers and page references.', 'mandatory', true, 'Generated at export time', ['table of contents', 'toc']),
  tech(5, 'A. Front Matter', 'tech_list_tables_figures', 'List of Tables and Figures', 'Index of technical compliance tables, schedules, and architecture diagrams.', 'optional', false, 'Generated from included tables/figures', ['list of tables', 'list of figures']),
  tech(6, 'A. Front Matter', 'tech_abbreviations', 'Abbreviations and Definitions', 'Glossary of technical, regulatory, and tender-specific acronyms.', 'optional', false, 'Verified glossary terms', ['abbreviations', 'acronyms', 'definitions', 'glossary']),
  tech(7, 'A. Front Matter', 'executive_summary', 'Executive Summary', 'High-level technical overview, value proposition, and scope alignment without pricing.', 'mandatory', true, 'Tender scope & approved capability summary', ['executive summary', 'overview']),
  tech(8, 'A. Front Matter', 'bidder_profile', 'Bidder Profile and Company Information', 'Legal entity details, contact information, and core capabilities.', 'mandatory', true, 'Approved company profile', ['bidder profile', 'company information', 'organization profile']),

  // B. Company Qualifications (9–21)
  tech(9, 'B. Company Qualifications', 'company_overview', 'Company Overview', 'Corporate history, core business lines, and organizational capacity.', 'conditional', false, 'Approved company overview asset', ['company overview', 'corporate background']),
  tech(10, 'B. Company Qualifications', 'saudi_presence', 'Legal Registration and Saudi Presence', 'Commercial Registration (CR), MISA/ZATCA/GOSI/Chamber of Commerce standing where applicable.', 'conditional', false, 'Verified CR & Saudi registration documents', ['commercial registration', 'cr', 'saudi presence', 'etimad', 'chamber of commerce', 'misa', 'zatca', 'gosi', 'gtpl']),
  tech(11, 'B. Company Qualifications', 'licenses_certifications', 'Licenses, Registrations and Certifications', 'Contractor classification, engineering licenses (SCE), ISO, or sector permits where required.', 'conditional', false, 'Current verified certificates/licenses', ['license', 'certification', 'iso', 'classification', 'sce', 'momrah', 'permit', 'accreditation']),
  tech(12, 'B. Company Qualifications', 'saudization_nitaqat', 'Saudization / Nitaqat Information', 'Saudization compliance band (Nitaqat) and nationalization commitments where applicable.', 'conditional', false, 'Current Nitaqat certificate', ['saudization', 'nitaqat', 'saudi nationals', 'توطين', 'نطاقات']),
  tech(13, 'B. Company Qualifications', 'local_content', 'Local Content Information and Commitments', 'LCGPA local content baseline score or commitment plan where applicable.', 'conditional', false, 'LCGPA local content certificate / plan', ['local content', 'lcgpa', 'المحتوى المحلي']),
  tech(14, 'B. Company Qualifications', 'qms_system', 'Quality Management System', 'Corporate QMS framework (e.g., ISO 9001 where certified) and governance.', 'conditional', false, 'Verified QMS policy / certificate', ['quality management', 'qms', 'iso 9001']),
  tech(15, 'B. Company Qualifications', 'hse_system', 'Health, Safety and Environment Management System', 'Corporate HSE policy, safety record, and regulatory compliance framework.', 'conditional', false, 'Verified HSE policy & safety record', ['hse', 'health and safety', 'iso 45001', 'iso 14001', 'osha', 'safety']),
  tech(16, 'B. Company Qualifications', 'infosec_cybersecurity', 'Information Security and Cybersecurity', 'Cybersecurity controls, NCA ECC/CCC or ISO 27001/PDPL alignment where applicable.', 'conditional', false, 'Verified security policy / attestation', ['cybersecurity', 'nca', 'ecc', 'ccc', 'pdpl', 'iso 27001', 'security', 'zero-trust', 'oidc']),
  tech(17, 'B. Company Qualifications', 'relevant_experience', 'Relevant Project Experience', 'Summary table of comparable completed projects in KSA/GCC or the target sector.', 'conditional', true, 'Approved project reference register', ['experience', 'track record', 'similar projects', 'past performance']),
  tech(18, 'B. Company Qualifications', 'case_studies', 'Similar Project Case Studies', 'Detailed case studies showing scope, deliverables, and measurable outcomes.', 'conditional', false, 'Approved client case studies', ['case study', 'case studies', 'reference project']),
  tech(19, 'B. Company Qualifications', 'client_references', 'Client References', 'Contactable or anonymized client references and completion certificates.', 'conditional', false, 'Approved client reference letters', ['client reference', 'completion certificate', 'testimonial']),
  tech(20, 'B. Company Qualifications', 'key_personnel_cvs', 'Key Personnel CVs and Qualifications', 'Proposed key team roles, qualifications, certifications, and CVs.', 'conditional', true, 'Approved personnel CVs & certificates', ['cv', 'curriculum vitae', 'key personnel', 'staff qualifications', 'team lead', 'engineer', 'architect']),
  tech(21, 'B. Company Qualifications', 'partners_oem', 'Partners, Subcontractors and OEM Authorizations', 'Approved subcontractors, technology partners, and manufacturer authorization letters (MAFs).', 'conditional', false, 'Signed partner / OEM authorization letters', ['subcontractor', 'partner', 'oem', 'maf', 'manufacturer authorization', 'vendor']),

  // C. Technical Understanding and Compliance (22–29)
  tech(22, 'C. Technical Understanding and Compliance', 'objectives_understanding', 'Understanding of Project Objectives', 'Articulation of client business drivers, operational goals, and success criteria.', 'mandatory', true, 'Tender RFP/SOW citations', ['objectives', 'vision', 'project goals']),
  tech(23, 'C. Technical Understanding and Compliance', 'sow_understanding', 'Scope of Work Understanding', 'Structured breakdown of the Scope of Work, boundaries, and interfaces.', 'mandatory', true, 'SOW & technical specification citations', ['scope of work', 'sow', 'technical scope']),
  tech(24, 'C. Technical Understanding and Compliance', 'compliance_matrix', 'Technical Requirements Compliance Matrix', 'Line-by-line compliance mapping against all mandatory and optional technical requirements.', 'mandatory', true, 'Verified requirement matrix', ['compliance matrix', 'requirement matrix', 'mandatory requirements', 'specifications']),
  tech(25, 'C. Technical Understanding and Compliance', 'deliverables_matrix', 'Deliverables and Scope Coverage Matrix', 'Mapping of every tender deliverable to workstreams, milestones, and acceptance criteria.', 'conditional', true, 'Deliverables register', ['deliverable', 'milestone', 'acceptance criteria']),
  tech(26, 'C. Technical Understanding and Compliance', 'technical_deviations', 'Technical Deviations and Exceptions', 'Explicit register of any technical deviations, clarifications, or alternative proposals.', 'conditional', false, 'Approved technical exception log', ['deviation', 'exception', 'clarification', 'alternative']),
  tech(27, 'C. Technical Understanding and Compliance', 'clarifications_responses', 'Clarifications and Responses', 'Record of tender Q&A, client clarifications, and addenda incorporated.', 'conditional', false, 'Client clarification & addendum records', ['clarification', 'addendum', 'addenda', 'q&a']),
  tech(28, 'C. Technical Understanding and Compliance', 'technical_assumptions_risks', 'Assumptions and Dependencies', 'Explicit technical assumptions, client dependencies, and responsibility boundaries.', 'mandatory', true, 'Reviewed technical assumptions', ['assumption', 'dependency', 'prerequisites']),
  tech(29, 'C. Technical Understanding and Compliance', 'technical_risks', 'Technical Risks and Mitigation Measures', 'Technical risk register with likelihood, impact, and concrete mitigation controls.', 'conditional', true, 'Technical risk assessment', ['risk', 'mitigation', 'contingency']),

  // D. Technical Execution and Delivery (30–46)
  tech(30, 'D. Technical Execution and Delivery', 'technical_architecture', 'Proposed Technical Solution', 'End-to-end technical solution design, architecture, and functional/engineering approach.', 'mandatory', true, 'Approved solution architecture & datasheets', ['technical solution', 'architecture', 'design', 'integration', 'engineering', 'portal', 'system']),
  tech(31, 'D. Technical Execution and Delivery', 'delivery_methodology', 'Project Execution Methodology', 'Phased execution methodology, governance cadence, and change control.', 'mandatory', true, 'Approved delivery methodology', ['methodology', 'execution plan', 'approach', 'agile', 'pmbok', 'prince2']),
  tech(32, 'D. Technical Execution and Delivery', 'wbs', 'Work Breakdown Structure (WBS)', 'Hierarchical WBS decomposing work packages and deliverables.', 'conditional', false, 'Approved WBS structure', ['wbs', 'work breakdown', 'work package']),
  tech(33, 'D. Technical Execution and Delivery', 'mobilization_plan', 'Mobilization and Implementation Plan', 'Site/team mobilization steps, kickoff readiness, and onboarding timeline.', 'conditional', false, 'Mobilization schedule', ['mobilization', 'onboarding', 'kickoff', 'transition']),
  tech(34, 'D. Technical Execution and Delivery', 'project_schedule', 'Project Schedule and Milestones', 'Phased timeline, critical path milestones, and duration commitments.', 'mandatory', true, 'Reviewed milestone schedule', ['schedule', 'timeline', 'gantt', 'milestones', 'weeks', 'months']),
  tech(35, 'D. Technical Execution and Delivery', 'org_chart', 'Project Organization Chart', 'Governance hierarchy, reporting lines, and escalation paths.', 'conditional', false, 'Project org chart', ['organization chart', 'org chart', 'governance', 'escalation']),
  tech(36, 'D. Technical Execution and Delivery', 'manpower_plan', 'Manpower and Resource Deployment Plan', 'Staffing histogram, role allocation, and backfill/replacement plan (non-priced).', 'conditional', false, 'Resource deployment schedule', ['manpower', 'staffing', 'resource plan', 'deployment', 'backfill']),
  tech(37, 'D. Technical Execution and Delivery', 'equipment_materials', 'Equipment, Tools and Materials', 'Technical schedule of equipment, tools, infrastructure, or materials (quantities/specs only, no prices).', 'conditional', false, 'Technical equipment/material schedule', ['equipment', 'materials', 'tools', 'hardware', 'machinery', 'boq']),
  tech(38, 'D. Technical Execution and Delivery', 'procurement_supply_chain', 'Procurement and Supply Chain Plan', 'Vendor qualification, long-lead item management, and logistics execution.', 'conditional', false, 'Procurement & vendor plan', ['procurement', 'supply chain', 'long-lead', 'vendor management', 'logistics']),
  tech(39, 'D. Technical Execution and Delivery', 'qa_qc_plan', 'Quality Assurance and Quality Control (QA/QC)', 'Inspection and Test Plans (ITP), peer reviews, and defect management.', 'conditional', false, 'Approved QA/QC & ITP procedures', ['qa/qc', 'quality assurance', 'quality control', 'itp', 'inspection']),
  tech(40, 'D. Technical Execution and Delivery', 'hse_execution_plan', 'Health, Safety and Environment Execution Plan', 'Site-specific HSE execution controls, PPE, permits-to-work, and incident reporting.', 'conditional', false, 'Site HSE execution plan', ['hse plan', 'site safety', 'ppe', 'permit to work', 'environmental']),
  tech(41, 'D. Technical Execution and Delivery', 'testing_commissioning', 'Testing, Inspection and Commissioning', 'FAT/SAT, UAT, performance testing, and commissioning acceptance procedures.', 'conditional', false, 'Test & commissioning protocol', ['testing', 'uat', 'fat', 'sat', 'commissioning', 'inspection']),
  tech(42, 'D. Technical Execution and Delivery', 'training_transfer', 'Training and Knowledge Transfer', 'End-user, administrator, and operations training curriculum and knowledge transfer plan.', 'conditional', false, 'Training & handover plan', ['training', 'knowledge transfer', 'capacity building', 'workshop']),
  tech(43, 'D. Technical Execution and Delivery', 'handover_documentation', 'Handover and Documentation', 'As-built / technical documentation, user manuals, and formal project closeout.', 'conditional', false, 'Documentation deliverables checklist', ['handover', 'as-built', 'documentation', 'closeout', 'manuals']),
  tech(44, 'D. Technical Execution and Delivery', 'warranty_maintenance', 'Warranty and Maintenance', 'Defects Liability Period (DLP), warranty coverage, and preventive/corrective maintenance scope.', 'conditional', false, 'Warranty & maintenance terms (non-priced)', ['warranty', 'maintenance', 'dlp', 'defects liability', 'support']),
  tech(45, 'D. Technical Execution and Delivery', 'sla_governance', 'Service Level Agreement (SLA)', 'Response/resolution targets, availability commitments, and incident severity tiers.', 'conditional', false, 'Approved SLA schedule', ['sla', 'service level', 'uptime', 'availability', 'response time']),
  tech(46, 'D. Technical Execution and Delivery', 'kpis_performance', 'Performance Indicators and KPIs', 'Operational KPIs, measurement cadence, and governance reporting.', 'conditional', false, 'KPI definition table', ['kpi', 'performance indicator', 'metrics', 'reporting']),

  // E. Technical Appendices (47–53)
  tech(47, 'E. Technical Appendices', 'app_datasheets', 'Technical Datasheets', 'OEM product datasheets and technical specification sheets.', 'conditional', false, 'Approved OEM datasheets', ['datasheet', 'catalogue', 'brochure']),
  tech(48, 'E. Technical Appendices', 'app_product_specs', 'Product Specifications', 'Detailed hardware/software/material specification compliance sheets.', 'conditional', false, 'Approved product specifications', ['product spec', 'material spec', 'technical spec']),
  tech(49, 'E. Technical Appendices', 'app_method_statements', 'Method Statements', 'Detailed engineering or construction method statements.', 'conditional', false, 'Approved method statements', ['method statement', 'sop', 'work procedure']),
  tech(50, 'E. Technical Appendices', 'app_drawings_diagrams', 'Drawings and Technical Diagrams', 'Architecture diagrams, network topologies, or engineering drawings.', 'conditional', false, 'Reviewed technical drawings/diagrams', ['drawing', 'diagram', 'topology', 'cad', 'layout', 'blueprint']),
  tech(51, 'E. Technical Appendices', 'app_certificates', 'Technical Certificates', 'Copies of ISO, product, quality, and compliance certificates.', 'conditional', false, 'Valid certificate copies', ['certificate', 'accreditation', 'compliance doc']),
  tech(52, 'E. Technical Appendices', 'app_personnel_docs', 'Personnel Supporting Documents', 'CVs, academic degrees, and professional certifications (e.g., PMP, SCE).', 'conditional', false, 'Verified CVs & credentials', ['cv', 'degree', 'credential', 'sce', 'pmp']),
  tech(53, 'E. Technical Appendices', 'app_other_attachments', 'Other Tender-Specific Attachments', 'Any additional forms or schedules mandated by the tender booklet.', 'conditional', false, 'Tender-specified attachments', ['attachment', 'annex', 'appendix', 'form']),
];

/**
 * 36-section Commercial Proposal Master Library (Sections A–D).
 * Client-facing selling prices only; never exposes internal costs, salaries, or margins.
 */
export const COMMERCIAL_MASTER_LIBRARY: MasterSectionDef[] = [
  // A. Front Matter (1–5)
  comm(1, 'A. Front Matter', 'comm_cover_page', 'Commercial Proposal Cover Page', 'Branded commercial envelope cover page with tender reference and submission date.', 'mandatory', true, 'Approved company profile & brand logo', ['cover']),
  comm(2, 'A. Front Matter', 'comm_submission_letter', 'Commercial Submission Letter', 'Formal financial offer transmittal letter stating total offer and validity.', 'mandatory', true, 'Authorized commercial signatory', ['submission letter', 'offer letter', 'transmittal', 'etimad']),
  comm(3, 'A. Front Matter', 'comm_toc', 'Table of Contents', 'Auto-generated commercial table of contents with section numbers and page references.', 'mandatory', true, 'Generated at export time', ['table of contents', 'toc']),
  comm(4, 'A. Front Matter', 'commercial_pricing_schedule', 'Commercial Executive Summary', 'High-level summary of the financial offer, pricing structure, and VAT treatment.', 'mandatory', true, 'Deterministic estimate totals', ['executive summary', 'financial summary', 'commercial summary']),
  comm(5, 'A. Front Matter', 'comm_bidder_ref', 'Bidder and Tender Reference Details', 'Legal bidder entity, VAT/ZATCA registration, tender number, and currency.', 'mandatory', true, 'Approved company profile & tax ID', ['bidder details', 'zatca', 'vat registration', 'tender reference']),

  // B. Financial Offer (6–15)
  comm(6, 'B. Financial Offer', 'comm_offer_summary', 'Summary of Financial Offer', 'Consolidated summary table of total bid price, discounts, and 15% VAT.', 'mandatory', true, 'Deterministic estimate summary', ['summary of offer', 'financial offer', 'total price', 'lump sum']),
  comm(7, 'B. Financial Offer', 'comm_price_schedule', 'Detailed Price Schedule', 'Itemized client-facing price schedule aligned with deliverables/phases.', 'mandatory', true, 'Approved client-facing estimate lines', ['price schedule', 'pricing schedule', 'fee schedule']),
  comm(8, 'B. Financial Offer', 'comm_priced_boq', 'Priced Bill of Quantities (BOQ)', 'BOQ pricing schedule with quantities, unit selling rates, and extended prices.', 'conditional', false, 'Normalized BOQ pricing lines', ['boq', 'bill of quantities', 'quantity', 'schedule of rates', 'جدول الكميات']),
  comm(9, 'B. Financial Offer', 'commercial_rate_breakdown', 'Unit Rates and Extended Prices', 'Client-facing unit rate schedule for T&M, change orders, or unit-rate contracts.', 'conditional', true, 'Approved rate card selling rates', ['unit rate', 'rate card', 'rate breakdown', 'man-day', 'hourly rate']),
  comm(10, 'B. Financial Offer', 'comm_materials_equipment', 'Materials and Equipment Pricing', 'Selling prices for hardware, licenses, equipment, and materials.', 'conditional', false, 'Approved equipment/material pricing lines', ['material', 'equipment', 'hardware', 'licensing', 'subscription']),
  comm(11, 'B. Financial Offer', 'comm_manpower_pricing', 'Manpower and Labor Pricing', 'Client-facing monthly/daily billing rates for proposed roles (never internal salaries).', 'conditional', false, 'Approved role billing rates', ['manpower', 'labor', 'staffing', 'monthly rate', 'deployment']),
  comm(12, 'B. Financial Offer', 'comm_mobilization', 'Mobilization and Demobilization Charges', 'Fixed or milestone charges for initial mobilization and closeout demobilization.', 'conditional', false, 'Mobilization pricing line items', ['mobilization', 'demobilization', 'site setup']),
  comm(13, 'B. Financial Offer', 'comm_optional_items', 'Optional Items and Alternative Offers', 'Separately priced optional enhancements or alternative technical/commercial offers.', 'conditional', false, 'Separately flagged optional line items', ['optional', 'alternative offer', 'add-on']),
  comm(14, 'B. Financial Offer', 'comm_provisional_sums', 'Provisional Sums and Allowances', 'Client-directed provisional sums, prime cost items, and reimbursable allowances.', 'conditional', false, 'Tender-specified provisional sums', ['provisional sum', 'allowance', 'prime cost', 'reimbursable']),
  comm(15, 'B. Financial Offer', 'comm_subcontractor_costs', 'Subcontractor and Third-Party Costs', 'Client-facing pass-through or bundled third-party service charges (no raw vendor margin disclosure).', 'conditional', false, 'Approved client-facing third-party pricing', ['subcontractor', 'third-party', 'pass-through']),

  // C. Commercial Terms and Conditions (16–30)
  comm(16, 'C. Commercial Terms and Conditions', 'comm_currency_basis', 'Currency and Pricing Basis', 'Currency (SAR default), fixed vs. remeasured basis, and exchange rate assumptions.', 'mandatory', true, 'Bid currency & pricing basis', ['currency', 'sar', 'usd', 'fixed price', 'lump sum', 'remeasurement']),
  comm(17, 'C. Commercial Terms and Conditions', 'comm_vat_taxes', 'VAT and Applicable Taxes', 'ZATCA 15% VAT treatment, withholding tax notes, and customs/duties responsibility.', 'mandatory', true, 'Configured tax profile (Pending Authorized Review)', ['vat', 'zatca', 'tax', 'withholding', 'customs', 'ضريبة']),
  comm(18, 'C. Commercial Terms and Conditions', 'commercial_payment_milestones', 'Payment Terms and Milestones', 'Milestone-based invoicing schedule, payment window (e.g., 30/45/60 days), and Etimad billing notes.', 'mandatory', true, 'Approved milestone payment schedule', ['payment terms', 'payment milestone', 'invoicing', 'progress payment']),
  comm(19, 'C. Commercial Terms and Conditions', 'comm_validity_period', 'Price Validity Period', 'Offer validity period (e.g., 90 or 120 days from bid opening per tender terms).', 'mandatory', true, 'Tender validity requirement', ['validity', 'valid for', '90 days', '120 days', 'offer validity']),
  comm(20, 'C. Commercial Terms and Conditions', 'comm_delivery_period', 'Delivery and Completion Period', 'Commercial alignment with contract duration and delivery milestones.', 'mandatory', true, 'Aligned project schedule duration', ['delivery period', 'completion period', 'contract duration']),
  comm(21, 'C. Commercial Terms and Conditions', 'comm_advance_payment', 'Advance Payment Conditions', 'Advance payment percentage and bank guarantee conditions where permitted.', 'conditional', false, 'Advance payment guarantee terms', ['advance payment', 'down payment', 'mobilization advance']),
  comm(22, 'C. Commercial Terms and Conditions', 'comm_bonds_guarantees', 'Bid Bond and Performance Bond', 'Initial Bid Bond (1–2%) and Final Performance Bond (5%) commitments where required.', 'conditional', false, 'Bank guarantee / bond confirmation', ['bid bond', 'initial guarantee', 'performance bond', 'final guarantee', 'bank guarantee', 'ضمان ابتدائي', 'ضمان نهائي']),
  comm(23, 'C. Commercial Terms and Conditions', 'comm_warranty_terms', 'Warranty and Maintenance Commercial Terms', 'Commercial coverage of warranty/DLP and post-warranty support pricing.', 'conditional', false, 'Warranty & SLA commercial terms', ['warranty', 'maintenance', 'dlp', 'support fee']),
  comm(24, 'C. Commercial Terms and Conditions', 'comm_retention_deductions', 'Retention and Contractual Deductions', 'Retention percentage, release conditions, and statutory deductions.', 'conditional', false, 'Contractual retention terms', ['retention', 'deduction', 'holdback']),
  comm(25, 'C. Commercial Terms and Conditions', 'comm_liquidated_damages', 'Liquidated Damages and Penalties', 'Delay penalties / SLA service credit caps per tender terms (flagged for legal/finance review).', 'conditional', false, 'Legal & finance review sign-off', ['liquidated damages', 'penalty', 'penalties', 'delay fine', 'غرامة']),
  comm(26, 'C. Commercial Terms and Conditions', 'comm_price_escalation', 'Price Escalation and Adjustment Conditions', 'Indexation, variation order rules, and statutory fee adjustment clauses.', 'conditional', false, 'Commercial escalation clause review', ['escalation', 'price adjustment', 'variation', 'change order']),
  comm(27, 'C. Commercial Terms and Conditions', 'commercial_assumptions', 'Commercial Assumptions', 'Explicit commercial assumptions underlying the quoted price.', 'mandatory', true, 'Reviewed commercial assumptions', ['assumption', 'commercial basis']),
  comm(28, 'C. Commercial Terms and Conditions', 'comm_exclusions', 'Commercial Exclusions', 'Explicitly excluded items, taxes, permits, or client-supplied items.', 'mandatory', true, 'Reviewed commercial exclusions', ['exclusion', 'out of scope', 'excluded']),
  comm(29, 'C. Commercial Terms and Conditions', 'comm_deviations', 'Commercial Deviations and Qualifications', 'Register of any commercial or contractual qualifications/exceptions.', 'conditional', false, 'Legal & executive approved exceptions', ['deviation', 'qualification', 'exception', 'reservation']),
  comm(30, 'C. Commercial Terms and Conditions', 'comm_authorized_signature', 'Final Commercial Offer and Authorized Signature', 'Final offer declaration and authorized signatory block.', 'mandatory', true, 'Authorized signatory & stamp', ['signature', 'authorized signatory', 'declaration']),

  // D. Commercial Appendices (31–36)
  comm(31, 'D. Commercial Appendices', 'comm_app_detailed_boq', 'Detailed BOQ', 'Full priced BOQ workbook reference or appendix.', 'conditional', false, 'Verified XLSX/PDF BOQ schedule', ['boq', 'bill of quantities', 'detailed boq']),
  comm(32, 'D. Commercial Appendices', 'comm_app_breakdown', 'Pricing Breakdown Schedules', 'Client-facing cost/price breakdown by phase, discipline, or location.', 'conditional', false, 'Approved breakdown schedules', ['breakdown', 'phase pricing', 'discipline pricing']),
  comm(33, 'D. Commercial Appendices', 'comm_app_supplier_quotes', 'Supplier Quotations', 'Client-facing OEM/vendor quotations where explicitly permitted and redacted for internal margin.', 'conditional', false, 'Permitted client-facing supplier quote', ['supplier quote', 'vendor quote', 'oem quote']),
  comm(34, 'D. Commercial Appendices', 'comm_app_payment_schedule', 'Delivery and Payment Schedule', 'Consolidated milestone delivery and billing schedule.', 'conditional', false, 'Aligned milestone & payment schedule', ['payment schedule', 'billing schedule']),
  comm(35, 'D. Commercial Appendices', 'comm_app_tax_docs', 'VAT and Tax Supporting Documents', 'ZATCA VAT registration certificate and tax compliance attachments.', 'conditional', false, 'Valid ZATCA VAT certificate', ['vat certificate', 'zatca', 'tax certificate']),
  comm(36, 'D. Commercial Appendices', 'comm_app_other', 'Other Required Financial Attachments', 'Bank letters, financial statements, or tender-specific commercial forms.', 'conditional', false, 'Tender-specified financial forms', ['financial statement', 'audited accounts', 'bank letter', 'form']),
];

export const ALL_MASTER_SECTIONS: MasterSectionDef[] = [
  ...TECHNICAL_MASTER_LIBRARY,
  ...COMMERCIAL_MASTER_LIBRARY,
];

export function findMasterSection(key: string): MasterSectionDef | undefined {
  return ALL_MASTER_SECTIONS.find((s) => s.key === key);
}
