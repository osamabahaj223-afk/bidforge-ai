# Administrator guide

For the person with the **admin** role in a workspace.

## 1. Users

Admin → Users.

- **Add a user:** enter name, work email and role. The system shows a temporary password **once**. Pass it
  to the user through a secure channel.
- **Roles:** `admin`, `bid_owner`, `contributor`, `technical_reviewer`, `commercial_reviewer`,
  `executive_approver`, `auditor`. Give each person the least they need. Approvals need four different
  people, so make sure each approval role has someone.
- **Deactivate, change role, reset password:** each of these signs the user out everywhere immediately.
- **Unlock:** an account locks for 15 minutes after 5 wrong passwords; you can unlock it sooner.
- A workspace always keeps at least one active admin, and you cannot remove your own admin access.

There is no single sign-on, multi-factor authentication or self-service password reset in this version.

## 2. Company profiles and templates

- Create a profile per legal entity: names, registration and tax identifiers, address, contact, brand
  colour, header and footer text. Registration and tax identifiers are hidden on documents unless you
  switch them on.
- Logos: PNG, JPEG or SVG up to 2 MB. SVG files containing scripts or external links are refused.
- A profile must be **enabled** before bids can use it.
- Templates define page layout and the section list for each document. You can analyse a reference
  `.docx` to propose a section structure. Publishing a new template version cancels approvals on bids
  that use it.

## 3. Rate cards and tax profile

- Rate cards hold sell and cost rates per role. A new version must be **approved** before estimates can
  use it. Estimates always take cost rates from the approved card.
- The tax profile and procurement rules shipped with the demo are examples. Treat every value as
  **Requires Authorized Review** until your finance and legal owners confirm it.
- **Margin floor:** estimates below it, and estimates containing manually costed lines, cannot be
  exported without a signed executive exception. You can disallow exceptions entirely.

## 4. Drafting engine

Admin → provider settings.

| Option | Meaning |
|---|---|
| Template engine (default) | No model is used. Drafts are assembled from your data. |
| Local model | A model server run inside your deployment. Content does not leave it. Available only if your operator configured one. |
| External provider | Tender content is sent to a third party. Requires your operator to enable it **and** your explicit consent here. Confirm provider, region and terms first: **Requires Authorized Review**. |

A model only ever drafts technical sections. Prices are never produced by a model.

The **kill switch** stops all extraction and drafting for the workspace at once.

## 5. Retention and legal hold

- Set how long exports and superseded upload versions are kept. Your operator runs the purge job; ask
  them whether it is scheduled. "Derived data" days are recorded but not enforced in this version.
- **Legal hold** stops all purging and blocks erasure requests.
- Retention periods are a legal decision: **Requires Authorized Review**.

## 6. Privacy requests and incidents

Admin → requests register.

- Log an export request, an erasure request or an incident.
- **Fulfil** an export request to download the account holder's data; fulfil an erasure request to
  anonymise the account. Both apply to people with a user account in your workspace. An account that
  also belongs to another workspace is not erased; ask your operator.
- Personal data inside uploaded documents is not searchable per person: delete or replace the file and
  note it on the request.
- Verify the requester's identity before acting.

## 7. Audit

Admin → Audit shows recent events and whether the audit chain verifies. A failed verification means
records were altered outside the application: contact your operator immediately.
