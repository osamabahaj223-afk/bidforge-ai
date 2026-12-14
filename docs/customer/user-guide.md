# User guide

BidForge AI helps a bid team turn a tender pack into two documents, a **Technical Proposal** and a
**Commercial Proposal**, with every statement traceable to a source. It prepares drafts; people decide
what is submitted. It never submits anything to a customer or portal.

## The workflow

1. **Create the bid.** Enter the customer, opportunity reference, deadline, response language and
   currency. Choose the company profile (logo and legal details) and the document templates.
2. **Upload the tender files.** PDF, Word (`.docx`), Excel (`.xlsx`) or text files, up to 10 MB each by
   default. Then process each file to extract requirements.
   - Uploading a file with the same name creates a new version and marks the requirements from the old
     version as **stale**, so you re-check them.
   - Scanned pages without a text layer cannot be read. They are flagged; transcribe them or upload a
     text-based copy.
3. **Review the requirement matrix.** Extraction is rule-based: it picks up sentences with words like
   "shall", "must" and "required". It can miss requirements that are phrased differently, and it keeps
   at most 200 per file (you are warned if more were found). Read the tender yourself and treat the
   matrix as a starting list. For each requirement confirm whether it is mandatory, set its status, assign
   an owner and write the agreed response.
4. **Draft the sections.** "Generate draft" builds each section from the requirement matrix and your
   approved knowledge library. If your administrator has connected a model, technical sections may be
   written by it; each section shows how it was produced.
   - Text in square brackets like `[ka_...]` or `[Source: ...]` is a citation. Keep it next to the
     statement it supports.
   - **`[NEEDS CONFIRMATION]`** marks a statement with no evidence behind it. Confirm it and add a
     citation, rewrite it, or delete it. You cannot export the final document while any remain.
   - You may only cite approved knowledge assets and files uploaded to this bid.
5. **Build the estimate** (Commercial Proposal). Pick roles from the approved rate card and enter
   quantities and sell rates. Cost rates come from the rate card and cannot be changed in the estimate.
   A line that is not on the rate card is allowed but is flagged as a manual cost and needs an executive
   exception. Totals, tax and margin are calculated by the system.
6. **Check compliance.** The check lists blockers (must be fixed) and warnings.
7. **Approve.** Each document needs four approvals: bid owner, technical reviewer, commercial reviewer and
   executive approver. Each must be a different person. Any later change to the content cancels the
   approvals and they must be given again.
8. **Export.** A draft preview (watermarked) is available at any time. The final PDF or Word file is
   available only when every blocker is cleared and all approvals are in place.

## What blocks a final export

- A missing approval, or content that changed after approval.
- A mandatory requirement that has not been reviewed.
- A section with no content.
- Any remaining `[NEEDS CONFIRMATION]` marker.
- Commercial only: no saved estimate; margin below the floor or a manual cost line, without a signed
  executive exception.

## Good practice

- Tax rates, payment terms, validity periods and anything legal are **Requires Authorized Review**: have
  finance and legal confirm them for each tender.
- Have a native Arabic reviewer check Arabic sections before submission.
- Keep the knowledge library current. If you edit an approved asset it goes back to review and is not
  used until a reviewer approves it again.
