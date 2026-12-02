# Special Quotations System — Slice Plan

## Control

- Date: 2026-12-01
- Related plan: `2026-12-01_special_quotes_plan_v2.md`
- Source reference: user requirement in this conversation; no ticket ID supplied
- Status: draft; implementation and production tests require explicit approval

## Delivery rule

Implement one slice at a time. Close each slice with verification against its acceptance criteria before starting the next. The user creates/configures all three forms. No agent creates the forms. No PRD deployment occurs without a separate explicit request.

## Slice 1 — User-owned forms and handoff

**Owner:** Requester  
**Changes by agent:** None.

### Tasks

- Create special Estimate, Sales Order, and Invoice forms; exclude Cash Sale.
- Keep only native mandatory transaction fields plus the needed approval action.
- Lock the form selector.
- Record each form's internal ID and provide screenshots showing the final layout and lock.

### Acceptance

- Three forms exist in PRD and cannot be switched by the transaction user.
- The requester provides the exact form IDs by transaction type.
- The fields needed for item entry and editable price are available to the seller.

## Slice 2 — Isolate the margin system

**Files:** existing margin Client Script/User Event and their SDF objects, only as needed.

### Tasks

- Identify special forms by the verified `customform` IDs.
- Make the current margin Client Script return before its calculations/validations on those forms.
- Make the current margin User Event skip margin injections, carry-over, and margin validation on those forms.
- Leave every non-special form and Cash Sale behavior unchanged.

### Acceptance

- A special-form transaction does not execute margin calculations or margin validation.
- Existing forms preserve current behavior.
- Cash Sale is unchanged.

## Slice 3 — Temporary zero pricing and nonzero save guard

**Files:** new Client Script/User Event under `Sistema_cotizaciones_especiales/`.

### Tasks

- On manual addition of a new item line, set price level to Custom (`-1`) and rate to `0` as an editable starting value.
- Do not reinitialize lines already present from a transform.
- Permit the seller to enter a nonzero price.
- Reject save if any priced sales item line has rate or amount equal to zero, or if transaction subtotal or total equals zero.
- Preserve source line price level, rate, and amount through both supported transforms.

### Acceptance

- Newly added manual item lines begin at Custom/zero and remain editable.
- Zero-valued lines and zero subtotal/total cannot be saved.
- Estimate → Sales Order and Sales Order → Invoice preserve the entered source values and do not reset them to zero.
- Test coverage includes the account's actual item types, kits, groups, currency precision, and amount fields.

## Slice 4 — Approval lifecycle, restrictions, and shared Logger

**Files:** new approval entry points/domain module; Logger dependency and category list/allowlist updates as verified.

### Tasks

- Use native approval status/SuiteFlow if PRD testing confirms pending Invoice does not post; otherwise present the documented fallback before coding the alternate.
- Start every special transaction pending.
- Authorize one approval by an Administrator or an approver ID from the JSON parameter. Initial parameter value: `["1828"]`.
- Permit self-approval.
- Reset approved transactions to pending on edit.
- Require a fresh approval for every transformed child.
- While pending, block transform, delete, and void. Preserve the Estimate → Sales Order → Invoice path only.
- Hide the pending Anular button using the verified `void` button ID and enforce the void block on the server.
- Import the approved shared SADS Logger module, add `Módulo de Cotizaciones Especiales` to its list and allowlist, and test roles 1027 and 1020.

### Acceptance

- Eligible approvers can approve; unlisted non-Administrators cannot.
- The JSON parameter is parsed strictly; malformed JSON fails closed.
- A pending record cannot be transformed, deleted, or voided.
- An edit to an approved record returns it to pending.
- Each transformed child is pending and carries the correct values/form.
- Pending Invoice posting behavior is proven in PRD before release.
- Logger calls persist under the new category for authorized execution roles.
- Any production log-write test has separate explicit authorization.

## Slice 5 — TOTP research package (no implementation)

**Owner:** Agent prepares the explanatory deliverables; requester/customer decides whether to add a future TOTP implementation slice.

### Deliverables

- Markdown research note.
- Print-ready PDF using Letter page size unless the requester specifies A4.
- Both documents use the same content and citations.

### Required content

- What authenticator/TOTP apps are and how the shared-secret/time-window model works.
- A simple enrollment and approval example with no real secret or operational code.
- Difference between login MFA and a per-approval step-up challenge.
- NetSuite dependencies: `N/crypto` HMAC, individual enrollment, secure secret storage, permissions, QR generation, attempts/replay controls, clock drift, recovery, audit, and support.
- Benefits, limitations, risks, and customer decision questions.
- Explicit recommendation to keep TOTP out of the initial product until the customer requests it and storage/enrollment/recovery are designed.

### Acceptance

- The Markdown and PDF are consistent, sourced, and understandable to a non-developer.
- The PDF is readable on printed pages and has no clipped text/tables.
- No TOTP code, secret provisioning, custom record, or production configuration is added in this slice.

## Verification gates

1. User approves the slice plan.
2. User completes Slice 1 and supplies form IDs.
3. Before any PRD implementation, verify role/workflow/Logger prerequisites and agree on controlled test records.
4. For each code slice, user reviews the code before testing.
5. User tests the slice and approves results before the next slice.
6. Do not commit or deploy without the approvals required by project instructions and a separate explicit deployment request.
