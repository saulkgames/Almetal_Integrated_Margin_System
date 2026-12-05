# Plan: Special Quotations System — v3

## 0. Control

| Field | Value |
|---|---|
| Date | 2026-12-01 |
| Version | v3 |
| Status | Approved by requester; requester-led implementation |
| Requester | Almetal |
| Affected transactions | Estimate, Sales Order, Invoice; Cash Sale excluded |
| Source reference | Special-quotations requirement and separate general invoice-line-lock requirement in this conversation; no ticket IDs supplied |

Change history:
- v1: initial design and feasibility assessment.
- v2: clarified temporary zero-price behavior, nonzero save requirements, user-owned form setup, JSON approver parameter, shared Logger dependency, PRD-only execution, and TOTP research deliverables.
- v3: accepted that invoices post on save; approval of the source Sales Order is sufficient for its Invoice transform; added a separate, form-independent Invoice item-line mutation lock; restricted special Sales Orders/Invoices to the transform path; narrowed zero checks to priced Inventory Part/Kit components; recorded the locally available SADS Logger module and required deploy/category updates.
- Approval: requester approved v3 on 2026-12-01 and will implement the slices independently.
- Amendment 2026-12-02: RN-03/RN-04 redefined by the requester as a horizontal business rule (every form; Estimate, Sales Order, Invoice and Cash Sale; sellable line types; UI only; CREATE and EDIT). Delivered as Slice 5.0–5.2 in the slice plan.

## 1. Objective

Provide a special transaction flow separate from the margin system: create a special Estimate, transform it to a special Sales Order, approve the Sales Order, then transform it to an Invoice. Direct special Sales Order and Invoice creation is not allowed. Newly added item lines begin at Custom price level with a temporary zero rate so the seller can enter a price. The Invoice posts normally when saved and does not require a separate approval.

Separately, prevent UI users from adding, editing, or deleting item-sublist lines on any Invoice whose `createdfrom` transaction is a Sales Order. This rule applies regardless of custom form; header fields and other sublists remain editable. This is a separate, general Invoice requirement, not limited to Special Quotations.

The initial approval flow will not require TOTP. Its approval action should leave a clear extension point for a future authenticator-code check.

## 2. Scope

### Included

- Special forms for Estimate, Sales Order, and Invoice; Cash Sale is excluded.
- Existing margin Client Script and User Event skip margin behavior only on the special forms.
- General Invoice item-line lock: on every Invoice created from a Sales Order, block adding, editing, or deleting item-sublist lines, regardless of form. Other fields and sublists remain editable.
- New-line temporary initialization to Custom price level (`-1`) and rate `0`.
- Server-side nonzero checks before save for sellable item lines, plus the stated transaction header totals, on every form of Estimate, Sales Order, Invoice and Cash Sale (horizontal business rule, amended 2026-12-02; RN-03/RN-04). Group/EndGroup marker rows are excluded.
- Preserve source line prices and amounts through Estimate → Sales Order → Invoice.
- Approval is required for special Estimates and Sales Orders. The approval of a Sales Order is sufficient for its Invoice transform; the Invoice posts on save and has no separate approval gate in this release.
- Approval allowed to a user ID in the JSON script parameter (Administrator criterion removed by the requester on 2026-12-04). One authorized approver is sufficient; self-approval is allowed.
- Pending special Estimates and Sales Orders cannot be transformed, deleted, or voided. Editing an approved special Estimate or Sales Order resets it to pending.
- Use the shared SADS Logger and add a category for this solution.
- TOTP concept/research Markdown and PDF were generated on another workstation. Do not implement TOTP in this release; importing those files into this repository is not required for code implementation.
- Special-quotation and general Invoice-line-lock enforcement in this release is limited to the NetSuite UI. CSV, web services, and external integrations are out of scope.

### User-owned activities

The requester will create and configure the three forms, select their visible native mandatory fields, lock the form selection, and provide each form's internal ID. The requester supplied Estimate `384`, Sales Order `386`, and Invoice `385`; these IDs have not been independently queried in the live account. No agent will create or configure the forms.

### Excluded

- Cash Sale.
- Invoice approval separate from its approved source Sales Order.
- Direct creation of special Sales Orders or Invoices; only Estimate → Sales Order → Invoice transformations are allowed.
- Changes to unrelated scripts and workflows.
- TOTP implementation.
- Deployment to production without a separate explicit request.

## 3. Current situation

Verified in the local repository:

- `CS_Margin_System.js` calculates and validates line prices.
- `UE_Margin_System_Keeper.js` injects margin data, carries margin values through transforms, and validates before save.
- Both existing scripts are deployed for Estimate, Sales Order, Invoice, and Cash Sale in their SDF objects.
- `price = -1` is the project's Custom price-level value.
- The project contains `src/Objects/Custom Fields/customrecord_sads_fama_logger.xml`.
- The shared Logger source is present at `src/FileCabinet/SuiteScripts/Facturama_Integration/lib/sads_fama_logger.js`.
- The project contains the Logger record and list XMLs under `src/Objects/Custom Fields/`, including `customlist_sads_fama_module_type`.
- The Logger folder and custom-list XMLs currently appear untracked; `CM_Margin_System_Core.js` has a separate uncommitted modification. Neither was changed by this plan revision; preserve them.
- The current `src/deploy.xml` includes `sistema_margenes/*` and `Objects/*`; it does not explicitly include `Facturama_Integration`.
- The Logger's `MODULE_LABELS` is a closed allowlist ending in `Custom Module`; the requested category must be added both to the list values and the JavaScript allowlist.

Verified in the Facturama project:

- `sads_fama_logger.js` uses `forModule(label)` and has a closed module-label allowlist. Unknown labels fall back to `Custom Module`.
- `customrecord_sads_fama_logger.custrecord_sads_fama_log_module` sources values from `customlist_sads_fama_module_type`.
- Facturama's `deploy.xml` includes its File Cabinet and object trees.

Not verified against the live NetSuite account:

- Live existence/configuration of the three requester-provided special form IDs, actual workflow configuration, and permissions for sales roles 1027 and 1020.
- Runtime resolution and deployment of the locally available shared Logger module from this project's solution folder.
- The exact UI entry-point behavior needed to block Invoice item-line insert, edit, and delete while leaving header and other sublists editable.

## 4. Solution architecture

| Component | Type | Proposed script ID | Trigger | Responsibility |
|---|---|---|---|---|
| Margin-system exception | Existing Client Script | Existing ID; unchanged | Special form UI | Return before margin calculations and validations. |
| Margin-system exception | Existing User Event | Existing ID; unchanged | Special form load/save | Skip margin injection, margin carry-over, and margin validation only. |
| General Invoice line lock | Existing Client Script | `customscriptcs_margin_system` | Invoice UI, `createdfrom` is a Sales Order | Prevent item-line insert, edit, and delete on all forms; leave header and other sublists editable. This guard must run before any special-form margin-system bypass. |
| Special line pricing | Client Script | TBD after design validation | Manual item sourcing on special forms | Set new lines to Custom and zero rate as an editable starting value; do not reset transformed lines. |
| Special transaction rules | User Event | TBD after design validation | Create, edit, transform, delete, void-related edit | Enforce nonzero values, approval state, transform rules, and pending-action blocks. |
| Approval action | Suitelet and/or SuiteFlow | TBD after account proof | Authorized approver action | Check user eligibility and transition a pending transaction to approved. |
| Approval rules | Pure domain module | TBD | Called by entry points | Define eligibility and state transitions without `N/*` dependencies. |
| Shared logging | Existing SADS Logger module | Existing module | Approval and validation events | Persist categorized logs; fall back to native logging if custom logging fails. |

Preferred approval design: use native approval status/SuiteFlow where possible for special Estimates and Sales Orders. The requester confirms that Invoice posting on save is expected; an Invoice transformed from an approved Sales Order relies on that Sales Order approval and has no separate pending approval in this release. A Suitelet will provide the controlled approval action and evaluate the configured user allowlist. Confirm the selected state authority and transform lifecycle before implementation.

### 4.1 Architecture level

**Level 2.** Multiple transaction types, Client/User Event/Suitelet entry points, shared rules, approval state, and an external-in-project shared module dependency justify application/domain separation without introducing a reusable cross-project framework.

### 4.2 Use cases and ports

| Use case | Business intent | Input | Output | Rules |
|---|---|---|---|---|
| Add special item line | Provide an editable price-entry starting point | Transaction type, form ID, item-sourcing event | Custom price level, zero initial rate | RN-01, RN-02 |
| Save special transaction | Prevent zero-priced saved sales | Transaction header and item lines | Save or fail-fast error | RN-03, RN-04 |
| Approve special transaction | Allow one authorized user to approve | Transaction identity, current user, status | Approved status and audit entry | RN-05, RN-06 |
| Transform transaction | Continue the approved chain without losing prices | Approved source transaction | Special Sales Order child pending approval, or Invoice child relying on approved Sales Order | RN-07–RN-10 |
| Enforce pending actions | Prevent premature void/delete/transform | Current transaction and requested action | Allow or block | RN-09 |

| Port | Operations | Batch | Adapter | NetSuite modules |
|---|---|---:|---|---|
| Special transaction state | Read and update approval state | No | SuiteFlow and/or record adapter | `N/record`, `N/runtime` |
| Approver policy | Read JSON parameter and evaluate current user | No | Approval entry point | `N/runtime` |
| Audit logging | Write categorized event | No | SADS Logger | Existing logger module |

### 4.3 Patterns

| Pattern | Where | Variation addressed | Alternative rejected |
|---|---|---|---|
| State | Approval lifecycle | Pending/approved for special Estimates and Sales Orders, reset-on-edit, pending transformed Sales Order | Independent ad hoc booleans |
| Guard Clause | Existing margin scripts | Isolate the special form without changing normal forms | Global deactivation of margin scripts |
| Adapter | NetSuite record/workflow/logger access | Keep business rules independent from platform details | Direct `N/*` calls in domain rules |

### 4.4 File structure

New solution files belong under:

```text
src/FileCabinet/SuiteScripts/sistema_margenes/Sistema_cotizaciones_especiales/
```

Possible layout, subject to SDF module-path validation:

```text
Sistema_cotizaciones_especiales/
├── entrypoints/
├── application/
├── domain/
└── infrastructure/
```

Keep all existing entry-point paths unchanged. Update or verify `src/deploy.xml` so the new nested files are included.

## 5. Data model

### 5.1 Existing data

| Record | Field/ID | Type/use | Status |
|---|---|---|---|
| Transaction | `customform` | Selects the special form; the requester locks it in form setup | Standard field; IDs supplied by requester (384/386/385), not live-verified |
| Item line | `price` | Price level; `-1` means Custom in this project | Verified in project context |
| Item line | `rate`, `amount` | Unit rate and line amount | Standard fields; confirm account behavior |
| Transaction body | `subtotal`, `total` | Header amount checks | Standard fields; confirm values and timing in account |
| Logger record | `customrecord_sads_fama_logger` | Shared custom log record | XML present locally |
| Logger module list | `customlist_sads_fama_module_type` | Category selection | Defined in Facturama project |
| Shared Logger module | `Facturama_Integration/lib/sads_fama_logger.js` | `forModule()` uses a closed label allowlist; the new category must be added both to the list XML and `MODULE_LABELS` |

### 5.2 New configuration and objects

| Object | Proposed purpose | ID/status |
|---|---|---|
| Three transaction forms | Special Estimate, Sales Order, Invoice forms | Created by requester; IDs supplied (384/386/385), live status not verified |
| Approver script parameter | JSON array of user IDs represented as strings | Initial value: `["1828"]`; parameter ID/type TBD |
| Approval state/audit | Prefer native approval state plus audit; add hidden custom data only if required by the verified design | TBD |
| Logger category | `Módulo de Cotizaciones Especiales` | Add to `customlist_sads_fama_module_type` and the Logger's `MODULE_LABELS` allowlist |

Do not invent internal IDs. Resolve required IDs from the live account or the SDF object definitions before coding.

## 6. Business logic

### Rules

- **RN-01:** Identify a special transaction by its `customform` ID, mapped by transaction type. The form field is locked by the requester. Where `customform` is not readable (User Event `beforeLoad` VIEW), use the script-written flag `custbody_sads_is_special_frm` (default unchecked, set on save from `customform`) or a `customform` lookup (amended 2026-12-02).
- **RN-02:** Only a manually added new item line starts at `price = -1` and `rate = 0`. The seller can edit the rate. Do not apply this initializer to lines inherited through transformation.
- **RN-03 (amended 2026-12-02):** Horizontal business rule: no item or material may be sold at 0.00. Before a UI save (CREATE and EDIT), on every form (normal and special) of Estimate, Sales Order, Invoice and Cash Sale, reject the transaction if a sellable line (`InvtPart`, `NonInvtPart`, `Service`, `OthCharge`, `Assembly`, `Kit`; closed list, exact values confirmed in the account) has `rate` or `amount` equal to 0 after rounding to 2 decimals. Group, EndGroup, Description, Subtotal, Discount, Markup, Payment and unknown types are not checked; Group components are checked as ordinary lines. The rule existed before in the legacy DRT Client Script, whose deployments were deleted in 2026-11 because it conflicted with the margin system.
- **RN-04 (amended 2026-12-02):** Same scope as RN-03. Before save, reject if body `subtotal = 0` or `total = 0` (native totals). Server-side only; the Client Script warning checks lines only because header totals can be recalculated after the line commit. Do not assume negative values are invalid; the stated rule is specifically about zero.
- **RN-05:** A new special Estimate or Sales Order starts pending approval. An Invoice transformed from an approved Sales Order posts on save and does not require separate Invoice approval in this release.
- **RN-06:** One approval by a user in the configured JSON list is sufficient (amended 2026-12-04: no Administrator exception). Self-approval is allowed.
- **RN-07:** Editing an approved special Estimate or Sales Order resets approval to pending. Editing an already-pending special Estimate or Sales Order keeps it pending.
- **RN-08:** Transformations preserve the source line's entered price level, rate, and amount. Approval status and approval evidence are not inherited to a transformed special Sales Order. An Invoice transformed from an approved Sales Order relies on the source Sales Order approval.
- **RN-09 (amended 2026-12-05):** Pending special Estimates and Sales Orders cannot be transformed to their special target; delete and void are not restricted (requester decision). The Estimate path allows only Sales Order; an approved Sales Order may transform to Invoice.
- **RN-10:** A transformed special Sales Order requires its own approval before transforming to Invoice. An Invoice from an approved Sales Order does not require another approval.
- **RN-11:** Parse the approver parameter as JSON only. Reject malformed JSON, non-array values, blank entries, or invalid user IDs; do not fall back to CSV.
- **RN-12:** Initial enforcement is UI-only. Non-UI creation/update paths are explicitly out of scope.
- **RN-13:** Never write OTP values, shared TOTP secrets, or credentials to the Logger.
- **RN-14:** On every Invoice whose `createdfrom` source is a Sales Order, block UI insertion, editing, and deletion of item-sublist rows, regardless of custom form. Header and other sublists remain editable. This general control must not be bypassed by special-form guards.
- **RN-15:** A special Sales Order must be created by transforming a special Estimate, and a special Invoice must be created by transforming an approved special Sales Order. Reject direct creation of a special Sales Order or Invoice.

### Approval and void handling

The supplied screenshot shows the native Anular button with DOM `id="void"` and `name="void"`. Remove the UI button for pending special Estimates and Sales Orders using the verified platform button identifier. Server-side handling must also cover delete and transform events, and the void path detected through edit/voided-state indicators. Oracle's User Event documentation does not define a dedicated VOID event; behavior must be tested in PRD. RN-14 is an additional general Client Script control for item-line changes on Sales-Order-created Invoices; it does not make the entire Invoice record read-only.

### Functions (signatures only)

| Function | Inputs | Outputs/responsibility |
|---|---|---|
| `isSpecialForm` | Record type, `customform` ID, configured form map | Boolean classification |
| `initializeNewItemLine` | Form ID, record mode, line sourcing context | Set initial Custom/zero values only for manually added lines |
| `validateNonzeroTransaction` | Header amount values and item-line DTOs | Validation result; reject zero values |
| `parseApproverIds` | JSON parameter string | Normalized user-ID list or configuration error |
| `canApprove` | Current user/role, approver list | Authorization result |
| `evaluateApprovalTransition` | Current state, event, source transaction | Next state or blocked action |
| `writeApprovalAudit` | Event type, transaction identity, actor | Logger call with special-quotes category |
| `isSalesOrderCreatedInvoice` | Current Invoice and source-type lookup | Boolean classification for RN-14 |
| `blockInvoiceItemLineMutation` | Current Invoice, UI line action, source type | Allow/block item-line insert, edit, or delete |

## 7. Governance and performance

Execution is per transaction; no batch processing is planned. The exact governance estimate depends on the selected SuiteFlow/custom-state implementation and Logger module resolution. Count record reads/writes and any source-record lookup before finalizing. User Event execution limits must be checked against current Oracle documentation and the chosen entry points.

## 8. Error handling and logging

- Use the shared Logger category `Módulo de Cotizaciones Especiales`.
- Log approval, reset, transform, blocked-action, configuration, and validation events without secrets.
- The Logger catches its own persistence errors and falls back to native `N/log`; the business validation must still fail closed when required.
- The Logger source is present locally at `src/FileCabinet/SuiteScripts/Facturama_Integration/lib/sads_fama_logger.js`; the current `src/deploy.xml` does not include that folder, and the category is not yet in the list/allowlist. Resolve the module path, deploy scope, and matching category entries before the Logger slice.
- Roles 1027 and 1020 are candidates for permission tests, not approver IDs.
- A production log-write test is a separate side effect and requires explicit authorization.

## 9. Security and permissions

- Validate the current user on the server-side approval action, not only by button visibility.
- Restrict the approver parameter and approval state to administrative configuration.
- Keep the form selector locked and verify the server recognizes only configured special form IDs.
- Verify custom Logger record-create access for roles 1027 and 1020. Verify File Cabinet permissions for Logger overflow files.
- The UI-only scope is a known limitation; do not claim protection against CSV, web services, or integrations.
- TOTP is not part of this release.

## 10. Fiscal considerations

Invoice posting on save is expected. Approval of the source Sales Order is sufficient for its Invoice transform; do not claim or implement a separate pre-posting Invoice approval gate in this release. Consult the account's fiscal owner before creating any Invoice test that could post, send email, or trigger E-Documents/CFDI automation. No fiscal-compliance claim is made by this plan.

## 11. Risks

| ID | Statement | Basis | Consequence | Mitigation |
|---|---|---|---|---|
| R1 | Users could switch away from a special form | `customform` is the routing signal | Margin logic or special rules may not run as intended | Requester locks the form; server checks form ID |
| R2 | Non-UI channels are outside scope | Accepted UI-only requirement | CSV/API/script paths may bypass the first release | Document the limitation; do not advertise global enforcement |
| R3 | UI void-button hiding alone is insufficient | Screenshot confirms button ID `void`; no dedicated UE VOID event | Direct UI request could still void a pending transaction | Hide button and enforce server-side void detection in edit path |
| R4 | Zero initialization could run during transform | Item sourcing may occur in transformed records | Source values could be overwritten | Detect transform/source context; test all transformations |
| R5 | Zero line or header amounts could persist | Temporary zero is allowed during entry | Invalid sales transaction could be saved | Server-side nonzero validation before save |
| R6 | Invoice posts on save and has no separate approval in this release | Requester confirmed standard Invoice posting behavior and Sales Order approval sufficiency | Invoice lines must not be changed after creation from Sales Order | RN-14 blocks UI item-line insert/edit/delete on every Invoice from Sales Order; other channels remain out of scope |
| R7 | Logger category could silently fall back | Logger has a closed module-label allowlist | Logs lose the intended category | Update module list and Logger allowlist; include the Logger file in deploy scope and validate with a controlled test |
| R8 | Group marker rows may not carry their own price | Group/EndGroup rows are structural; priced components carry amounts | A blanket check could reject valid groups or miss a zero-priced component | Exclude Group/EndGroup markers and validate each sellable line (Group components and Kit lines) |

The requester approved this v3 plan and the slice breakdown on 2026-12-01. Implementation will be requester-led.

## 12. Test plan

| Case | Rule | Expected result | Type |
|---|---|---|---|
| Normal form transaction | RN-01 | Existing margin behavior unchanged | Regression |
| Special form, manually add item | RN-02 | Custom price and zero starting rate; rate remains editable | Happy path |
| Save sellable line with zero rate or amount, special form | RN-03 | Save blocked; Group/EndGroup markers are not evaluated | Error |
| Save sellable line with zero rate or amount, normal form (e.g. 108) | RN-03 | Save blocked (horizontal rule) | Error |
| Save Cash Sale with a zero-value sellable line | RN-03 | Save blocked | Error |
| Kit/group with priced components | RN-03 | Validate Group components and Kit lines; skip Group/EndGroup markers | Boundary |
| Save zero subtotal or total | RN-04 | Save blocked | Error |
| CSV or other non-UI save with a zero-value line | RN-03/RN-12 | Not blocked (UI only) | Limitation |
| Estimate → Sales Order | RN-08/09 | Values and special form preserved; transformed Sales Order is pending | Transform |
| Sales Order → Invoice | RN-08/10 | Values and special form preserved; approved source Sales Order is sufficient; Invoice posts on save | Transform |
| Direct special Sales Order creation | RN-15 | Save blocked; special Sales Order must come from Estimate transform | Boundary |
| Direct special Invoice creation | RN-15 | Save blocked; Invoice must come from approved Sales Order transform | Boundary |
| Edit approved transaction | RN-07 | Approval resets to pending | State transition |
| Unauthorized approval attempt | RN-06 | Approval denied | Access control |
| Authorized self-approval | RN-06 | One authorized user can approve | Happy path |
| Pending delete/void/transform | RN-09 | Action blocked in UI and server | Boundary |
| Invoice created from Sales Order, any form | RN-14 | Cannot add, edit, or delete item lines; header/other sublists remain editable | General UI restriction |
| Invoice not created from Sales Order | RN-14 | Existing line behavior unchanged | Regression |
| Logger permissions as role 1027/1020 | §8/9 | Custom categorized log persists; no fallback | Permission |
| Cash Sale | Scope | Existing behavior unchanged | Regression |
| Non-UI execution | RN-12 | Documented as out of scope | Limitation |

The requester chose `Almetal-PR-Saul` as the working account. Any deployment or production-side test still requires the separate explicit authorization required by `AGENTS.md`. Invoice tests must use controlled records and be scheduled with the fiscal owner because saving posts the Invoice and may trigger email or E-Documents/CFDI automation.

## 13. Deployment and rollback

- Keep all new special-quotation scripts under `src/FileCabinet/SuiteScripts/sistema_margenes/Sistema_cotizaciones_especiales/`.
- Add/verify the shared Logger file path in `src/deploy.xml`; verify the nested special-quotation files are included by the deploy scope.
- Update/verify `src/deploy.xml` and SDF dependencies for the shared Logger and list objects.
- Validate SDF locally before any account operation.
- Working auth is `Almetal-PR-Saul` per requester. A separate explicit request is still required before any deployment or PRD-side account mutation.
- Deploy and runtime-test one approved slice at a time. Never deploy to PRD without a separate explicit request.
- Rollback must restore the prior script/configuration behavior and remove or disable only the new deployments; do not deactivate existing margin deployments globally.

## 14. Open decisions and prerequisites

| ID | Item | Owner | Blocking |
|---|---|---|---|
| D1 | Confirm requester-created forms are active/locked and provide screenshots; IDs supplied: Estimate 384, Sales Order 386, Invoice 385 | Requester | Yes |
| D2 | Direct special Sales Order/Invoice creation is disallowed; only Estimate → Sales Order → Invoice transforms are permitted | Requester | Resolved |
| D3 | Confirm whether an explicit reject/return action is required | Requester | No for basic approve/pending flow |
| D4 | Verify the Client Script can identify Sales-Order-created Invoices and block item-line insert/edit/delete on all forms without blocking header/other sublist edits | Technical test | Yes |
| D5 | RN-03 scope amended 2026-12-02: horizontal rule on every form of Estimate, Sales Order, Invoice and Cash Sale; sellable line types (closed list); Group/EndGroup marker rows excluded; UI only; CREATE and EDIT. Verify representative examples during Slice 5.1. | Requester/technical test | Resolved; acceptance test only |
| D6 | Verify roles 1027/1020 can create Logger entries and overflow files | Technical test | Yes |
| D7 | Validate shared Logger module resolution and SDF dependencies | Technical validation | Yes |
| D8 | Authorize one production Logger write test, if needed | Requester | Yes for runtime test |

## 15. Assumptions and sources

### Assumptions

1. The user requirements in this conversation are the source references; no ticket numbers have been supplied.
2. The form IDs `384`, `386`, and `385` were supplied by the requester and have not been independently queried in the live account.
3. The special-form signal is each form's `customform` internal ID.
4. The first approver parameter value is the JSON string array `["1828"]`.
5. IDs 1027 and 1020 identify sales roles to test for Logger access; they are not approver IDs.
6. The requester owns all special-form creation and setup.
7. Initial special-quotation and Invoice line-lock enforcement is UI-only.
8. The Invoice line lock applies to every Invoice whose `createdfrom` is a Sales Order, regardless of form; header and other sublists remain editable.
9. The source Sales Order must be approved before its Invoice transform; the Invoice posts on save and has no separate approval in this release.
10. Direct special Sales Order and Invoice creation are not allowed; only the approved transform path is supported.
11. Approval state does not transfer to a transformed special Sales Order.

### Sources reviewed

- Local `AGENTS.md`, `README.md`, `CS_Margin_System.js`, `UE_Margin_System_Keeper.js`, and script deployment XML.
- Local `customrecord_sads_fama_logger.xml`.
- Local SADS Logger module `src/FileCabinet/SuiteScripts/Facturama_Integration/lib/sads_fama_logger.js` and custom-list XML files under `src/Objects/Custom Fields/`.
- Facturama project `AGENTS.md`, `CLAUDE.md`, `README.md`, `sads_fama_logger.js`, module-type list XML, and `deploy.xml`.
- Oracle documentation for SuiteScript `N/crypto`, SuiteFlow approvals, and User Event types.
- RFC 6238, TOTP.
- Requester's screenshot identifying the Anular button as `id="void"`.
- No NetSuite MCP/account query was available; PRD facts remain unverified unless explicitly confirmed by the requester.
