# Runbook: data-subject request

For a tenant admin. Whether a request is valid, how identity is verified and the deadline for answering
are legal questions: **Requires Authorized Review**. `[OWNER TO PROVIDE: privacy contact / DPO]`

The product acts on **account holders** (people with a user account in the workspace). It cannot search
inside uploaded documents for a person.

## 1. Verify and log

Verify the requester's identity through your own process first. Then log the request (Admin → requests
register, or the API; admin role required):

```http
POST /api/admin/dsr
{ "recordType": "dsr_export", "subjectRef": "person@example.com", "notes": "Received by email 2026-11-26" }
```

`recordType` is `dsr_export`, `dsr_delete` or `incident`. `subjectRef` is the account's email or user ID.
The response gives the request `id` and `status`. An erasure request logged while legal hold is on gets
status `blocked_legal_hold`.

## 2. Fulfil

```http
PATCH /api/admin/dsr
{ "id": "<request id>", "action": "fulfil", "resolutionNote": "Identity verified by ..." }
```

- **Export request:** the response contains `export`: the account record, role, bids owned, approvals
  given and the user's activity log, as JSON. Save it and deliver it to the requester securely. The
  request is marked `completed`.
- **Erasure request:** the account is anonymised (name and email replaced, password destroyed, account
  deactivated, sessions ended) and the request's subject reference is replaced. This cannot be undone.
  Records the person created (approvals, audit entries) remain but no longer name them.

Responses you may get:

| Status | Meaning | What to do |
|---|---|---|
| 404 | No account in this workspace matches | The person has no account. See §3. |
| 409 "legal hold" | Erasure blocked | Do not proceed until legal lifts the hold (Admin → retention). |
| 409 "own account" | You cannot erase yourself | Another admin must do it. |
| 409 "another workspace" | The account is shared with another workspace, so nothing was erased | Ask the platform operator to remove it from the other workspaces first, then fulfil again. |
| 409 "already ..." | Request is already closed | Nothing to do. |

## 3. Personal data inside documents

If the person appears in tender files, knowledge assets or draft text (for example a CV), find and remove
that content by hand: replace the file with a redacted version, retire or edit the knowledge asset, edit
the section. Then record what you did:

```http
PATCH /api/admin/dsr
{ "id": "<request id>", "action": "closed", "resolutionNote": "Removed CV from knowledge asset X; redacted tender file Y" }
```

Other actions: `in_progress` (work started) and `rejected` (with the reason).

Copies in backups are not removed; they age out with the backup retention period.

## 4. Close

Tell the requester the outcome. Every step above is written to the audit log
(`privacy.dsr_or_incident_logged`, `privacy.dsr_or_incident_updated`).
