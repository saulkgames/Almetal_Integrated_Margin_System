# Special Quotations System — Slice Plan (revision 2)

## Control

- Date: 2026-12-01
- Related plan: `2026-12-01_special_quotes_plan_v3.md`
- Source reference: special-quotations requirement and separate general Invoice line-lock requirement in this conversation; no ticket IDs supplied
- Status: approved by requester; requester-led implementation

## Revision history

- Revision 1: initial five-slice plan.
- Revision 2: added the separate general Invoice line-lock requirement; clarified that Invoice posting on save is expected and approval of its source Sales Order is sufficient; split pricing initialization, nonzero validation, and transformation preservation; recorded the locally available Logger dependency and TOTP documents generated outside this repository.
- Revision 3 (2026-12-02): Slice 3 detection by `customform` (verified readable in the Client Script on Create); the flag `custbody_sads_is_special_frm` is script-written (default unchecked) and read only in UE `beforeLoad` VIEW, with a `lookupFields` fallback; a checked default was rejected because it applied to every transaction. Added the subsidiary-customer block on special forms (requester rule).
- Approval: requester approved v3 and this slice order on 2026-12-01; requester will implement the slices independently.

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

- Three forms exist and cannot be switched by the transaction user.
- The requester supplied form IDs: Estimate `384`, Sales Order `386`, Invoice `385`; the IDs are not independently live-account-verified in this session.
- The fields needed for item entry and editable price are available to the seller.

## Slice 2 — General Invoice item-line lock

**Source reference:** Separate general Invoice requirement in the current conversation; no ticket ID supplied.
**Detailed plan:** `2026-12-01_sales_invoice_line_lock_slice_plan.md`
**Implementation target (revised 2026-12-02):** Existing `UE_Margin_System_Keeper.js` (`beforeLoad` and `beforeSubmit`, `customscriptue_margin_system_keeper`) plus blocking entry points in `CS_Margin_System.js` (`validateInsert`, `validateDelete`, and a Copy Previous click hook). The lock runs first in `beforeLoad` and `beforeSubmit`, ahead of any special-form margin bypass. The earlier Client Script `validateLine`/`validateField` design was dropped: `createdfrom` may not be set at `pageInit` and `validateLine` can fire accidentally.

### Tasks

- Apply to every Invoice whose `createdfrom` source is a Sales Order, regardless of `customform`.
- In `beforeLoad` (CREATE/EDIT, UI context), set the main item columns (`item`, `quantity`, `units`, `price`, `rate`, `amount`, `grossamt`, `tax1amt`, `custcol_mergn_desc_solicitado`) to `DISABLED` (`INLINE` hides them on the Invoice form) and add the hidden flag `custpage_alm_inv_line_lock`.
- In the Client Script, when the flag is set (CREATE and EDIT): `validateInsert` and `validateDelete` on the `item` sublist show an alert and block the action; a capture-phase click listener on `#item_copy` (Copy Previous, unsupported DOM hook) cancels the click with an alert. No listener on Insert/Remove.
- In `beforeSubmit` (EDIT, UI context), block the save with `ERR_FACTURA_LINEAS_BLOQUEADAS` when item lines were added, removed or changed versus `oldRecord`.
- Leave Invoice header fields and other sublists editable.
- Keep the control active even when special-form logic bypasses margin behavior.
- Do not change invoices from other source types or Cash Sales.

### Acceptance

- On any form, the main item columns of a Sales-Order-created Invoice are read-only in the UI.
- Insert, Remove and Copy Previous are blocked with an alert on such an Invoice, in CREATE and EDIT; an existing Invoice with added, removed or changed item lines cannot be saved.
- Header fields and non-item sublists remain editable.
- Other Invoice origins and Cash Sale retain their existing behavior.
- Documented limits: CSV, web services and other non-UI paths are out of scope; CREATE has no server guard (it relies on the DISABLED columns and the Client Script blocks); the Copy Previous hook depends on the `item_copy` button id and breaks silently if NetSuite renames it; the margin Client Script can still change lines programmatically until the special-form bypass of Slice 3.

## Slice 3 — Isolate the margin system

**Files:** existing margin Client Script/User Event and their SDF objects, only as needed.

### Tasks
- Out of scope for this slice (record for Slice 6): the margin Client Script can still re-price lines of a locked Invoice on normal forms (convertLinesForCustomerType for subsidiary customers, processLineRecalculation on freight-term change). Slice 3 bypass covers only the three special forms. Para resolver esto editare MANUALMENTE el formulario de facrturas para que el campo Terminos de Entrega no pueda ser editado.
- Identify special forms by `customform` (CS verified on Create). UE `beforeLoad` VIEW falls back to the script-written flag `custbody_sads_is_special_frm` (default unchecked, set by `beforeSubmit`) and to a `customform` lookup.
- Reject subsidiary customers (`custentity_alm_check_intercompania`) on special forms: UE `beforeSubmit` authority, CS early alert.
- Make the current margin Client Script return before its calculations/validations on those forms.
- Ensure the Invoice item-line lock from Slice 2 runs before any special-form bypass.
- Make the current margin User Event skip margin injections, carry-over, and margin validation on those forms.
- On VIEW of the special Estimate form, remove `createcashsale` and `createinvoice` regardless of freight term, while leaving `createsalesord` available. Do not run the standard freight-term `hideEstimateOnlyButtons` behavior for that special form.
- Keep server-side source/approval rules as the authority; the visible buttons are only a UI affordance.
- Leave every non-special form and Cash Sale behavior unchanged.

### Acceptance

- A special-form transaction does not execute margin calculations or margin validation.
- A special Estimate shows only the native Sales Order conversion button for freight terms `1`, `2`, and `3`.
- Existing forms preserve current behavior.
- Cash Sale is unchanged.
- A subsidiary customer cannot be saved on a special form.

## Slice 4 — Temporary zero pricing for manually added lines

**Files:** new Client Script/User Event under `Sistema_cotizaciones_especiales/`.

### Tasks

- On manual addition of a new item line, set price level to Custom (`-1`) and rate to `0` as an editable starting value.
- The gross amount (`grossamt`) and tax amount (`tax1amt`) columns must also be `0`, like rate and subtotal (`amount`); IDs confirmed by the requester on 2026-12-02. Set `rate = 0` first and check whether NetSuite recalculates `amount`, `grossamt` and `tax1amt`; set them explicitly only if they do not update.
- Do not reinitialize lines already present from a transform.
- Permit the seller to enter a nonzero price.

### Acceptance

- Newly added manual item lines begin at Custom/zero (rate, `amount`, `grossamt`, `tax1amt` all `0`) and remain editable.
- A line present during transformation is not reset.

## Slice 5 — Nonzero save validation

**Files:** new User Event/domain logic under `Sistema_cotizaciones_especiales/`.

### Tasks

- Reject save when a priced Inventory Part or Kit component row has rate or amount equal to zero.
- Reject save when transaction subtotal or total equals zero.
- `grossamt` and `tax1amt` are derived from rate and tax code and are not validated individually (a 0% tax rate can legitimately make `tax1amt` zero); confirm with the requester before adding them.
- Exclude Group/EndGroup marker rows and validate their priced Inventory Part/Kit components instead.
- Exclude other item row types unless separately approved.

### Acceptance

- A zero rate or amount on a priced Inventory Part/Kit component blocks save.
- Zero subtotal or total blocks save.
- Group/EndGroup marker rows do not trigger the zero guard.

## Slice 6 — Preserve values through transformations

**Files:** new User Event/domain logic under `Sistema_cotizaciones_especiales/`.

### Tasks

- Preserve source line price level, rate, and amount through Estimate → Sales Order and Sales Order → Invoice.
- Preserve the special form on each supported transformation.
- Do not transfer approval state to a transformed special Sales Order.
- An Invoice from an approved Sales Order relies on the source Sales Order approval and posts on save; it has no separate approval gate in this release.

### Acceptance

- Both supported transforms preserve the stated source values and special form.
- A transformed special Sales Order begins pending.
- A Sales-Order-created Invoice posts normally and requires no separate Invoice approval.

## Slice 7 — Approval lifecycle for special Estimates and Sales Orders

**Files:** new approval entry points/domain module.

### Tasks

- Use native approval status/SuiteFlow for special Estimates and Sales Orders if PRD testing confirms the required lifecycle; otherwise present the documented fallback before coding the alternate.
- Reject direct creation of special Sales Orders and Invoices; only Estimate → Sales Order → Invoice transformations are allowed.
- Start every special Estimate and Sales Order pending.
- Authorize one approval by an Administrator or an approver ID from the JSON parameter. Initial parameter value: `["1828"]`.
- Permit self-approval.
- Reset approved transactions to pending on edit.
- Editing an approved special Estimate or Sales Order resets it to pending; an already-pending record stays pending.
- A transformed special Sales Order requires its own approval before transforming to Invoice.
- Approval of the source Sales Order is sufficient for its Invoice transform; the Invoice posts on save and has no separate approval gate.

### Acceptance

- Eligible approvers can approve; unlisted non-Administrators cannot.
- The JSON parameter is parsed strictly; malformed JSON fails closed.
- A special Estimate/Sales Order starts pending, an authorized user can approve it, and an edit resets an approved record to pending.
- A transformed special Sales Order is pending and cannot transform to Invoice until approved.
- Direct special Sales Order or Invoice creation is blocked.
- Invoice posting is normal; it relies on approval of its source Sales Order and is not held pending.

## Slice 8 — Restrict pending special transactions

**Files:** approval User Event and UI action controls; exact implementation depends on verified platform behavior.

### Tasks

- Block transform, delete, and void for pending special Estimates and Sales Orders in the supported NetSuite UI flow.
- Preserve the Estimate → Sales Order → Invoice path for approved transactions.
- Hide the pending Anular button using the verified platform button identifier.
- Ensure any server-side guard is limited to the agreed UI execution context; non-UI channels remain out of scope.

### Acceptance

- Pending special Estimates/Sales Orders cannot transform, delete, or void in the supported UI flow.
- Approved Estimate → Sales Order and approved Sales Order → Invoice paths remain available.
- The general Invoice item-line lock remains active on all Sales-Order-created Invoices, including special forms.

## Slice 9 — Shared Logger integration

**Files:** `Facturama_Integration/lib/sads_fama_logger.js`, SDF deploy scope, Logger list/module objects.

### Tasks

- Include the shared Logger file in deployment scope and validate its AMD module path from the new entry points.
- Add `Módulo de Cotizaciones Especiales` to `customlist_sads_fama_module_type` and the Logger's closed `MODULE_LABELS` allowlist.
- Verify Logger record and File Cabinet overflow permissions for roles 1027 and 1020.

### Acceptance

- Logger calls persist under the new category for authorized execution roles.
- The Logger's own fallback does not silently classify this solution as `Custom Module`.
- Any production log-write test has separate explicit authorization.

## TOTP research package — generated externally; no implementation

**Status:** Requester reports the Markdown and PDF were generated on another workstation. The research Markdown is present locally; the PDF is not tracked in this repository. No TOTP implementation is included.

No agent action is required unless the requester asks to add the external PDF to this repository. If imported later, account for the repository's current file-type allowlist in `.gitignore`.

## Verification gates

1. User approves the slice plan.
2. User confirms the three forms are active/locked and supplies screenshots; IDs 384/386/385 have been supplied but not independently account-verified.
3. Use only the approved special transform path; direct special Sales Order/Invoice creation is disallowed.
4. Verify one representative Group/Kit structure to ensure RN-03 checks priced components and skips Group/EndGroup markers.
5. Verify the general Invoice line lock on all forms and ensure special-form bypass logic never disables it.
6. Before account runtime tests, verify role/workflow/Logger prerequisites and agree on controlled records that may post.
7. For each code slice, user reviews the code before testing.
8. User tests the slice and approves results before the next slice.
9. Do not commit or deploy without the approvals required by project instructions and a separate explicit deployment request.
