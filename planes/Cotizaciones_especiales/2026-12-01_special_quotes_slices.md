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
- Revision 4 (2026-12-02): Slice 4 implemented in a separate Client Script (`customscript_cs_special_est_pricing`) and account-tested. Slice 5 redefined by the requester as a horizontal business rule ("no item or material may be sold at 0.00"): every form, Estimate, Sales Order, Invoice and Cash Sale, UI only, CREATE and EDIT; server check in the existing margin User Event, UI warning in the existing margin Client Script; split into 5.0 (docs), 5.1 (server) and 5.2 (UI warning). The rule existed before in the legacy DRT Client Script, whose deployments were deleted in 2026-11 because it conflicted with the margin system.
- Revision 5 (2026-12-02): Slices 5.1 and 5.2 implemented. Slice 6 closed without code: transforms keep values natively and the special form by account configuration; approval inheritance moved to Slice 7; K6 closed (special forms have no freight-term field; manual form lock on normal Invoices; subsidiary path accepted).
- Revision 6 (2026-12-04): Slice 7 split into 7.1 (approval state; implemented and account-tested), 7.2 (approval action, approver JSON parameter) and 7.3 (block direct creation of special Sales Orders and Invoices). Estimate state in `custbody_sads_se_approval_status`; Sales Order uses native `orderstatus`; a special Sales Order past Pending Fulfillment cannot be edited.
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
- Out of scope for this slice (recorded for Slice 6; closed there on 2026-12-02 as K6): the margin Client Script can still re-price lines of a locked Invoice on normal forms (convertLinesForCustomerType for subsidiary customers, processLineRecalculation on freight-term change). Slice 3 bypass covers only the three special forms. Para resolver esto editare MANUALMENTE el formulario de facrturas para que el campo Terminos de Entrega no pueda ser editado.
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

**Status (2026-12-02):** implemented and account-tested (commit `e354b5c`). Client Script `customscript_cs_special_est_pricing` (`Sistema_cotizaciones_especiales/entrypoints/CS_Special_Estimates_Line_Pricing.js`, rules in `domain/SE_Line_Pricing_Rules.js`), deployed on Estimate and Sales Order; acts only on forms 384/386, on `postSourcing` of `item`. Group components inserted by the server are not initialized (documented limitation). The script must stay within the first 10 client scripts in Scripted Records (on the Sales Order it did not run until moved up). README §2.9.

**Files:** new Client Script/User Event under `Sistema_cotizaciones_especiales/`.

### Tasks

- On manual addition of a new item line, set price level to Custom (`-1`) and rate to `0` as an editable starting value.
- The gross amount (`grossamt`) and tax amount (`tax1amt`) columns must also be `0`, like rate and subtotal (`amount`); IDs confirmed by the requester on 2026-12-02. Set `rate = 0` first and check whether NetSuite recalculates `amount`, `grossamt` and `tax1amt`; set them explicitly only if they do not update.
- Do not reinitialize lines already present from a transform.
- Permit the seller to enter a nonzero price.

### Acceptance

- Newly added manual item lines begin at Custom/zero (rate, `amount`, `grossamt`, `tax1amt` all `0`) and remain editable.
- A line present during transformation is not reset.

## Slice 5 — Horizontal nonzero-sale validation (redefined 2026-12-02)

**Source reference:** RN-03/RN-04 (amended 2026-12-02). Requester business rule: no item or material may be sold at 0.00. This is a horizontal rule, not limited to the special forms. It existed before in the legacy DRT Client Script (`drt_ci_costo_venta_cs.js`), whose deployments were deleted in 2026-11 because it conflicted with the margin system.

### Scope

| Topic | Decision |
|---|---|
| Transactions | Estimate, Sales Order, Invoice, Cash Sale |
| Forms | Every form: normal forms and special forms 384/385/386 |
| Execution context | UI only (RN-12); CSV, web services, scripts and integrations are not blocked |
| Events | CREATE and EDIT, always (header-only edits included) |
| Line types checked | Sellable types, closed list: `InvtPart`, `NonInvtPart`, `Service`, `OthCharge`, `Assembly`, `Kit` (exact `itemtype` values to be confirmed in the account in 5.1) |
| Line types not checked | `Group`, `EndGroup`, `Description`, `Subtotal`, `Discount`, `Markup`, `Payment`, and any type not in the closed list |
| Line condition | `rate` or `amount` equal to 0 after rounding to 2 decimals |
| Header condition | Body `subtotal` or `total` equal to 0 (native NetSuite totals; `amount` is the line field) |
| Not checked | `grossamt` and `tax1amt` (derived; a 0% tax code can legitimately make `tax1amt` zero) |

Group components are ordinary lines (for example `InvtPart`) and are checked; Kit components are not separate transaction lines, so the Kit line itself is checked.

### Sub-slices

| # | Deliverable | Files |
|---|---|---|
| 5.0 | Documentation of the redefined reference (this section, plan v3 RN-03/RN-04, AGENTS routing). No code. | `planes/Cotizaciones_especiales/*`, `AGENTS.md` |
| 5.1 | Server authority: pure rule module plus the check in the existing margin User Event `beforeSubmit`, after `assertInvoiceLinesUnchanged` and before the special-form early return, outside the margin `try/catch`. Error `ERR_VENTA_MONTO_CERO` listing the offending lines and/or header totals. | New `sistema_margenes/CM_Nonzero_Sale_Rules.js` (no `N/*`); `UE_Margin_System_Keeper.js` |
| 5.2 | UI warning: `saveRecord` in the existing margin Client Script, run before the special-form guard; alert listing the offending lines, keeps the entered data. Checks committed lines only; the header check stays server-side (see R4). | `CS_Margin_System.js` (reuses `CM_Nonzero_Sale_Rules.js`) |

The existing margin User Event and Client Script are used instead of new scripts so the rule does not depend on a new script's position in Scripted Records. The requester reports that the margin Client Script is at level 1.

### Acceptance

- 5.1: On any form of the four transaction types, saving from the UI with a sellable line at `rate` or `amount` 0, or with `subtotal` or `total` 0, is blocked with `ERR_VENTA_MONTO_CERO`. `Group`, `EndGroup` and `Description` rows do not trigger the block. Non-UI saves are not blocked. Normal margin and special-form behavior is otherwise unchanged.
- 5.2: Before submit, the UI shows an alert listing the zero-value lines and the page keeps the entered data; the save is not sent. Applies to normal and special forms.

### Risks

| ID | Statement | Status |
|---|---|---|
| R1 | Any UI edit of a historical transaction with a zero-value line is blocked, including posted Invoices (header-only edits included). | Accepted by requester |
| R2 | An Invoice created from a Sales Order with zero-value lines cannot be saved; its lines are locked (Slice 2), so the Sales Order must be fixed first. | Accepted by requester |
| R3 | No legitimate zero-value sale exists under the business rule. A saved search would only find past errors; it does not change the design. | Accepted by requester |
| R4 | Body `subtotal`/`total` are computed natively. In `beforeSubmit` they are taken as final (to confirm in the 5.1 account test). In the Client Script, header totals and legacy tax can be recalculated after the line commit, so reading them in `saveRecord` could give a stale value. | Mitigated: the Client Script checks lines only; the header check is server-side only |
| R5 | `saveRecord` depends on the margin Client Script position in Scripted Records (limit of 10 client scripts per record type). | Covered: margin Client Script is at level 1 (requester) |

## Slice 6 — Preserve values through transformations

**Status (2026-12-02):** closed as verification and documentation only; no code. Approved by the requester.

| Item | Resolution |
|---|---|
| Line price level, rate, amount through Estimate → Sales Order and Sales Order → Invoice | Native transform. Account tests: 384 → 386 passed (Slice 4 tests); 386 → 385 values consistent (requester, 2026-12-02) |
| Special form on each transform | Account configuration: the transform keeps special → special and normal → normal; the form field is inline and cannot be edited. Prerequisite recorded in README §6 |
| Approval not inherited by a transformed special Sales Order; Invoice relies on Sales Order approval | Moved to Slice 7 (needs the approval lifecycle) |
| K6 (margin Client Script re-pricing lines of a locked Invoice) | Closed. Special forms: Slice 3 bypass, and the freight-term field is not on the special forms. Normal forms: the requester locks the freight-term field on the Invoice form manually; the subsidiary-customer path (`convertLinesForCustomerType`) is an accepted risk |
| `beforeLoad` classification of a transformed special Sales Order/Invoice without `customform`/`cf` | Closed: covered by the Slice 3 save-path verification; any `beforeLoad` effect is cosmetic |

### Acceptance

- Both supported transforms preserve price level, rate and amount, and stay on the special form (verified).
- No code change; no new deployment.

## Slice 7 — Approval lifecycle for special Estimates and Sales Orders

**Files:** new approval entry points/domain module.

### Tasks

- Use native approval status/SuiteFlow for special Estimates and Sales Orders if PRD testing confirms the required lifecycle; otherwise present the documented fallback before coding the alternate.
- Reject direct creation of special Sales Orders and Invoices; only Estimate → Sales Order → Invoice transformations are allowed.
- Start every special Estimate and Sales Order pending.
- Authorize one approval by an approver ID from the JSON parameter (Administrator criterion removed by the requester on 2026-12-04). Initial parameter value: `["1828"]`.
- Permit self-approval.
- Reset approved transactions to pending on edit.
- Editing an approved special Estimate or Sales Order resets it to pending; an already-pending record stays pending.
- A transformed special Sales Order requires its own approval before transforming to Invoice.
- Approval of the source Sales Order is sufficient for its Invoice transform; the Invoice posts on save and has no separate approval gate.
- Moved from Slice 6: do not transfer approval state to a transformed special Sales Order (it begins pending).

### Acceptance

- Listed approvers can approve; unlisted users cannot, whatever their role.
- The JSON parameter is parsed strictly; malformed JSON fails closed.
- A special Estimate/Sales Order starts pending, an authorized user can approve it, and an edit resets an approved record to pending.
- A transformed special Sales Order is pending and cannot transform to Invoice until approved.
- Direct special Sales Order or Invoice creation is blocked.
- Invoice posting is normal; it relies on approval of its source Sales Order and is not held pending.

## Slice 8 — Restrict pending special transactions

**Files:** approval User Event and UI action controls; exact implementation depends on verified platform behavior.

### Tasks

- Block transform of pending special Estimates and Sales Orders to their special target in the supported NetSuite UI flow.
- Preserve the Estimate → Sales Order → Invoice path for approved transactions.
- Amended by the requester (2026-12-05): delete and void (Anular) of pending special records are not restricted; Cancel Order stays native.
- Ensure any server-side guard is limited to the agreed UI execution context; non-UI channels remain out of scope.

### Acceptance

- Pending special Estimates/Sales Orders cannot transform to their special target in the supported UI flow (delete/void not restricted, requester 2026-12-05).
- Approved Estimate → Sales Order and approved Sales Order → Invoice paths remain available.
- The general Invoice item-line lock remains active on all Sales-Order-created Invoices, including special forms.

## Slice 9 — Shared Logger integration

**Status (2026-12-05):** dismissed by the requester (2026-12-05): not to be implemented. Tasks and acceptance below are kept for history only.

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
4. Verify one representative Group/Kit structure to ensure RN-03 checks sellable lines (Group components and Kit lines) and skips Group/EndGroup markers, on a normal form and a special form.
5. Verify the general Invoice line lock on all forms and ensure special-form bypass logic never disables it.
6. Before account runtime tests, verify role/workflow/Logger prerequisites and agree on controlled records that may post.
7. For each code slice, user reviews the code before testing.
8. User tests the slice and approves results before the next slice.
9. Do not commit or deploy without the approvals required by project instructions and a separate explicit deployment request.
