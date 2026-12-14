# Privacy: data inventory and what the product does

> **Requires Authorized Review.** This is an engineering inventory. It is not legal advice and does not
> establish compliance with the Saudi Personal Data Protection Law (PDPL), its implementing or transfer
> regulations, or any other law. Qualified counsel must determine roles, legal bases, retention periods
> and transfer mechanisms and complete the placeholders below.

## 1. Roles

To be confirmed in each customer agreement: `[OWNER TO PROVIDE: controller/processor roles per customer DPA]`.

## 2. Data the system holds

| Category | Examples | Where | Removal |
|---|---|---|---|
| Accounts | Name, work email, role, password hash, lockout state | `users`, `memberships` | Erasure request (pseudonymisation), see §4 |
| Tender documents | Uploaded files and their extracted text | Storage volume; `source_files` | Superseded versions purged after `source_days`; current files are not auto-purged |
| Requirements and drafts | Extracted requirements, draft section versions, model run records | `extracted_requirements`, `draft_versions`, `ai_runs`, `retrieval_events` | Not auto-purged (see §5) |
| Commercial data | Rate cards, estimates | `rate_versions`, `estimates` | Not auto-purged |
| Knowledge library | Approved company content | `knowledge_assets`, `asset_versions` | Retire or delete by the tenant |
| Exports | Generated PDF/DOCX | Storage volume; `export_artifacts` | Purged after `export_days` |
| Audit trail | Actor ID, event type, resource ID, limited metadata, hashes | `audit_events` | Not purged; contains IDs, not document bodies |
| Requests and incidents | Data-subject requests, incident records | `incidents_dsr` | Subject reference replaced after erasure |

Tender documents and knowledge assets may contain personal data (for example staff CVs). **The system
does not index documents by person.** It cannot find "everything about one individual" inside files.

## 3. Where data is sent

- By default, nowhere outside the deployment. No model is called.
- With a **local model** configured, tender-derived text is sent to a model server inside the deployment.
- With an **external provider** enabled (deployment flag and tenant setting both required), the bid
  title, customer name, the section's requirements (with reviewer responses) and matched knowledge assets
  are sent to that provider. Provider, region,
  retention and training terms: `[OWNER TO PROVIDE: external AI provider and transfer assessment, if used]`.
- Hosting, backup location and support access: `[OWNER TO PROVIDE: hosting provider, region and backup location]`.

No analytics, tracking or third-party scripts are loaded by the application.

## 4. Data-subject requests

Handled by a tenant admin in Admin, or via `/api/admin/dsr` (see [RUNBOOKS/data-subject-request.md](RUNBOOKS/data-subject-request.md)).

- **Scope: account holders.** A request is matched to a user account in the tenant by email or user ID.
- **Export** returns the account record, role, bids owned, approvals given and the user's audit activity
  as JSON.
- **Erasure** is irreversible pseudonymisation: email and name are replaced, the password is destroyed,
  the account is deactivated and all sessions are revoked. Records that other data and the audit chain
  refer to are kept but no longer identify the person. The request record's subject reference is
  replaced too.
- **Legal hold** on the tenant blocks erasure.
- For personal data **inside documents**, the admin deletes or replaces the file or asset and records
  that on the request manually. There is no automated search.
- Identity verification of the requester, statutory deadlines and responses are process matters outside
  the product: **Requires Authorized Review**.

## 5. Retention

Tenant admins set `source_days`, `derived_days` and `export_days`. The values shipped in the demo data
are examples, not recommendations: `[OWNER TO PROVIDE: retention periods approved by counsel]`.

What the purge job (`npm run retention:purge -- --apply`) enforces today is described exactly in
[DATA_RETENTION_AND_DELETION.md](DATA_RETENTION_AND_DELETION.md). In short: expired exports and expired
**superseded** source-file versions. `derived_days` is stored but not yet enforced.

## 6. Open items for counsel

- Roles, legal bases and records of processing.
- Impact assessment before processing real tenders containing personal data.
- Cross-border transfer assessment if any external provider or non-local hosting is used.
- Breach notification procedure and contacts: `[OWNER TO PROVIDE: privacy contact / DPO]`.
