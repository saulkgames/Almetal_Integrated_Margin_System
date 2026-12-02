# Sales Invoice Item-Line Lock — Slice Plan

## Control

| Field | Value |
|---|---|
| Date | 2026-12-01 |
| Status | Approved as part of plan v3; requester-led implementation |
| Source reference | Separate Invoice-line-lock requirement in the current conversation; no ticket ID supplied |
| Related plan | `2026-12-01_special_quotes_plan_v3.md` |
| Related slice index | `2026-12-01_special_quotes_slices.md`, Slice 2 |
| Working account | `Almetal-PR-Saul`, per requester |
| Implementation target | Revised 2026-12-02: `UE_Margin_System_Keeper.js` / `customscriptue_margin_system_keeper` (`beforeLoad` + `beforeSubmit`) and blocking `validateInsert`/`validateDelete` plus a Copy Previous click hook in `CS_Margin_System.js` |
| Revision 2026-12-02 | Client Script `validateLine`/`validateField` lock replaced by `DISABLED` item columns (UE; `INLINE` hides them on the Invoice form) + Insert/Remove/Copy Previous blocks (CS) + save guard (UE). Reason: `createdfrom` may be unset at `pageInit`; `validateLine` can fire accidentally |

This is a distinct, general Invoice UI requirement. It is not limited to Special Quotations or special forms.

## 1. Objective

Prevent users from adding, editing, or deleting item-sublist lines on an Invoice created from a Sales Order. Invoice header fields and sublists other than `item` remain editable.

The Invoice is expected to post when saved. Approval of the source Sales Order is sufficient for its Invoice transform; this slice does not add a separate Invoice approval.

## 2. Scope

### Included

- Every Invoice whose `createdfrom` source record type is Sales Order.
- All custom forms, including the three Special Quotation forms.
- UI line editing prevention (read-only columns), blocking of Insert/Remove/Copy Previous, and rejection on save of an existing Invoice whose item lines changed.
- The guard remains active before/independent of special-form margin-system bypass logic.

### Excluded

- Invoices not created from a Sales Order.
- Header fields and sublists other than `item`.
- Cash Sale and other transaction types.
- CSV, web services, SuiteScript, and other non-UI execution channels.
- Approval state, pricing initialization, nonzero save validation, and Logger behavior.

## 3. Verified local context

- `CS_Margin_System.js` is deployed on Estimate, Sales Order, Invoice, and Cash Sale in `src/Objects/Scripts/customscriptcs_margin_system.xml`.
- The existing Client Script exports `pageInit`, `fieldChanged`, `postSourcing`, and `validateLine` (plus the new blocking `validateInsert` and `validateDelete` and the Copy Previous hook); it has no special-form guard.
- The existing User Event deployment on Invoice (`customdeploy_ue_margyn_system_keeper_inv`) runs as ADMINISTRATOR and includes the `USERINTERFACE` execution context; it is form-independent in the local XML.
- `UE_Margin_System_Keeper.js#carryOverMarginState` reads `createdfrom`, looks up its transaction `recordtype`, and recognizes `salesorder` as a supported source; the lock reuses that lookup pattern.
- The existing Invoice Client Script deployment is `customdeploy_cs_margyn_system_inv`.
- The current `src/deploy.xml` includes `sistema_margenes/*` and `Objects/*`.

These are local repository facts. Invoice UI behavior, the Copy Previous hook (`#item_copy`, unsupported DOM) and `DISABLED` behavior on every form still require a controlled account test. The hidden `custpage` flag was confirmed readable by the Client Script (requester test 2026-12-02).

## 4. Proposed behavior

1. UE `beforeLoad` (CREATE/EDIT, `USER_INTERFACE`): if the Invoice `createdfrom` source is a Sales Order, set the main item columns (`item`, `quantity`, `units`, `price`, `rate`, `amount`, `grossamt`, `tax1amt`, `custcol_mergn_desc_solicitado`) to `DISABLED` and add the hidden checkbox `custpage_alm_inv_line_lock`. Source type resolved server-side; fail closed on lookup error.
2. CS `validateInsert` / `validateDelete` on `item`: when the flag is set (CREATE and EDIT), show an alert and block the action; a capture-phase click listener on `#item_copy` cancels Copy Previous with an alert. No listener on Insert/Remove and no per-line Client Script events.
3. UE `beforeSubmit` (EDIT, `USER_INTERFACE`): compare item lines with `oldRecord` (count and locked columns); any difference blocks the save with `ERR_FACTURA_LINEAS_BLOQUEADAS`. Runs outside the margin `try/catch`.
4. The lock runs first in `beforeLoad` and `beforeSubmit`, before any special-form margin bypass; that bypass must not suppress it.
5. Invoices without a Sales Order source, Cash Sale, header fields and non-item sublists are unchanged.

Known limits: CREATE has no `oldRecord`, so it has no server guard and relies on the DISABLED columns and the Client Script blocks. The Copy Previous hook is an unsupported DOM hook that breaks silently if NetSuite renames the `item_copy` id; then only the EDIT save guard remains. The margin Client Script can still change lines programmatically (`convertLinesForCustomerType`, `processLineRecalculation`) until the Slice 3 bypass; this is recorded for Slice 6.

## 5. Acceptance criteria

- On every form, the main item columns of an Invoice created from a Sales Order are read-only in the UI.
- Insert, Remove and Copy Previous are blocked with an alert on such an Invoice, in CREATE and EDIT.
- An existing such Invoice with added, removed or changed item lines (any locked column) cannot be saved; the error is `ERR_FACTURA_LINEAS_BLOQUEADAS`, not `ERR_SISTEMA_MARGENES`.
- Header fields and non-item sublists remain editable and save normally.
- An Invoice from another source, or with no source, preserves existing line behavior.
- Cash Sale and normal Estimate/Sales Order margin behavior remain unchanged.
- The rule is tested on both normal and Special Quotation Invoice forms.
- The limitations (UI only; no server guard on CREATE; Copy Previous hook depends on the button id) are documented; no protection claim is made for non-UI channels.

## 6. Verification cases

| Case | Expected result |
|---|---|
| Invoice created from Sales Order, normal form | Item columns read-only; Insert/Remove/Copy Previous blocked |
| Invoice created from Sales Order, special form | Same behavior; no special-form bypass |
| Edit Invoice header field and save | Allowed |
| Edit a non-item sublist | Allowed |
| Existing locked Invoice: delete, insert or Copy Previous a line, then save | Save rejected with `ERR_FACTURA_LINEAS_BLOQUEADAS`; nothing persisted |
| Hidden flag readable by the Client Script | Alert appears on Insert/Remove (confirmed) |
| Invoice with a different source or no source | Existing line behavior unchanged |
| Cash Sale | Existing behavior unchanged |
| Non-UI channel (CSV, web services) | Not covered; documented |

Invoice test records post on save; use controlled records and coordinate any account test with the requester/fiscal owner.

## 7. Approval and execution gates

1. Requester approves this slice's scope and acceptance criteria.
2. Implement only this slice; do not combine it with Special Quotation margin bypass or pricing initialization.
3. Re-read all affected callers (UE `beforeLoad`/`beforeSubmit`, Client Script entry points) and verify the source-type resolution and line-action behavior.
4. Run `suitecloud project:validate` if available.
5. User reviews code, then tests and approves the result before the next slice.
6. Do not deploy or perform production account mutations without a separate explicit request.
