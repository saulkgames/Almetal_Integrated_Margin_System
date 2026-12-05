# Single-Transformation Rule — Slice Plan

## Control

- Date: 2026-12-05
- Status: Draft; requester review pending
- Source reference: requester requirement in this conversation; no ticket ID supplied
- Scope: normal and special sales transactions; cross-cutting requirement, separate from the Special Quotations plan

## Requirement

A source transaction may have at most one valid downstream transaction of the specified types:

- An Estimate may have at most one child in total among Sales Order, Cash Sale, and Invoice. It cannot have one child of each type.
- A Sales Order may have at most one Invoice.
- Multiple Item Fulfillments from a Sales Order remain allowed; they are not restricted by this requirement.
- The rule applies to normal and special forms. Existing special-transaction origin and approval rules remain in force.
- The rule applies to all supported creation channels except CSV import. CSV is explicitly out of scope and may still create duplicates.
- If competing requests attempt a transformation concurrently, at most one may succeed.
- Deleting a child preserves current native NetSuite behavior. The Estimate remains processed after its child is deleted. After an Invoice is deleted, the Sales Order follows its current native billing-status and re-invoicing behavior.
- Existing transactions are not modified or cleaned up. Any existing duplicates remain as they are; the rule prevents additional transformations.

This requirement means at most one current valid child according to the source record's native state, not necessarily one transformation historically forever. A permanent reservation must not prevent a transformation that native NetSuite behavior currently allows after deletion.

## Delivery rule

Implement one slice at a time. Verify each slice against its acceptance criteria before starting the next. Do not deploy to production without separate explicit authorization.

## Slice 1 — Verify concurrency-safe reservation

**Scope:** Verify a server-side mechanism that allows only one competing transformation to claim a source, including concurrent requests. Verify recovery when a claim is made but the transaction save fails, and when a child is deleted. This is a technical validation only; it must not change production behavior.

### Tasks

- Confirm which server execution contexts cover every supported creation channel except CSV.
- Test whether the proposed reservation/uniqueness mechanism prevents competing requests atomically; a search for existing children alone is insufficient to prove race safety.
- Define how an unsuccessful transaction save releases or reconciles its claim.
- Verify how claim state follows the current native deletion behavior for Estimate children and Sales Order Invoices.

### Acceptance

- In a controlled sandbox test, two concurrent attempts from one Estimate to different target types cannot both succeed.
- In a controlled sandbox test, two concurrent attempts to invoice one Sales Order cannot both succeed.
- A failed save or deleted child does not leave a permanent custom block that contradicts the defined native deletion behavior.
- CSV remains outside the enforcement scope.
- No production behavior changes in this slice.

## Slice 2 — Restrict Estimate transformations

**Scope:** Enforce one child total per Estimate across Sales Order, Cash Sale, and Invoice, for normal and special transactions, in every supported channel except CSV.

### Tasks

- Use the concurrency-safe mechanism verified in Slice 1.
- Treat the Estimate as one source regardless of which of the three target transaction types is requested.
- Preserve the existing special-form origin and approval requirements.
- Do not modify existing transactions or attempt duplicate cleanup.

### Acceptance

- An Estimate with an existing valid child cannot create another child of any of the three target types.
- Competing concurrent attempts to different target types allow at most one child to be saved.
- After deleting a child, the Estimate retains its current native processed behavior.
- Existing transactions remain unchanged.

## Slice 3 — Restrict Sales Order invoice transformations

**Scope:** Enforce at most one Invoice per Sales Order, for normal and special transactions, in every supported channel except CSV. Item Fulfillments are not restricted.

### Tasks

- Use the concurrency-safe mechanism verified in Slice 1.
- Preserve the existing special-form origin and approval requirements.
- Do not modify existing transactions or attempt duplicate cleanup.

### Acceptance

- A Sales Order with an existing valid Invoice cannot create another Invoice.
- Competing concurrent invoice attempts allow at most one Invoice to be saved.
- Multiple Item Fulfillments from the Sales Order remain possible.
- After an Invoice is deleted, the Sales Order follows its current native billing-status and re-invoicing behavior.
- Existing transactions remain unchanged.

## Verification gates

1. Requester approves this plan before implementation.
2. Slice 1 concurrency and recovery tests run in a controlled sandbox with records approved for testing.
3. For each implementation slice, verify normal and special transaction paths, all supported non-CSV creation channels, sequential attempts, and concurrent attempts.
4. Verify that pending special transactions remain subject to the existing special approval/origin rules.
5. Verify CSV is not accidentally represented as protected by this requirement.
6. Requester reviews the code before testing each implementation slice and approves test results before the next slice.
7. Do not commit or deploy without the approvals required by project instructions and a separate explicit deployment request.
