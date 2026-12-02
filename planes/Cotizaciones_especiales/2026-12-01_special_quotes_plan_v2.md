# Plan: Special Quotations System — v2

## 0. Control

| Field | Value |
|---|---|
| Date | 2026-12-01 |
| Version | v2 |
| Status | Draft for review |
| Requester | Almetal |
| Affected transactions | Estimate, Sales Order, Invoice; Cash Sale excluded |
| Source reference | User requirement in this conversation; no ticket ID supplied |

Change history:
- v1: initial design and feasibility assessment.
- v2: clarified temporary zero-price behavior, nonzero save requirements, user-owned form setup, JSON approver parameter, shared Logger dependency, PRD-only execution, and TOTP research deliverables.

## 1. Objective

Provide a special transaction flow separate from the margin system. Newly added item lines begin at Custom price level with a temporary zero rate so the seller can enter a price. No transaction may be saved with a zero item-line rate or amount, zero subtotal, or zero total. Transformations preserve the entered values and require approval again on each new transaction.

The initial approval flow will not require TOTP. Its approval action should leave a clear extension point for a future authenticator-code check.

## 2. Scope

### Included

- Special forms for Estimate, Sales Order, and Invoice; Cash Sale is excluded.
- Existing margin Client Script and User Event skip only the special forms.
- New-line temporary initialization to Custom price level (`-1`) and rate `0`.
- Server-side nonzero checks before save.
- Preserve source line prices and amounts through Estimate → Sales Order → Invoice.
- One approval per transaction, including each transformed child.
- Approval allowed to an Administrator role or a user ID in the JSON script parameter. One authorized approver is sufficient; self-approval is allowed.
- Pending transactions cannot be transformed, deleted, or voided. Editing an approved transaction resets it to pending.
- Use the shared SADS Logger and add a category for this solution.
- Produce a TOTP concept/research note as Markdown and a print-ready PDF. Do not implement TOTP in this release.
- Initial enforcement is limited to the NetSuite UI. CSV, web services, and external integrations are out of scope.

### User-owned activities

The requester will create and configure the three forms, select their visible native mandatory fields, lock the form selection, and provide each form's internal ID. No agent will create or configure the forms.

### Excluded

- Cash Sale.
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

Verified in the Facturama project:

- `sads_fama_logger.js` uses `forModule(label)` and has a closed module-label allowlist. Unknown labels fall back to `Custom Module`.
- `customrecord_sads_fama_logger.custrecord_sads_fama_log_module` sources values from `customlist_sads_fama_module_type`.
- Facturama's `deploy.xml` includes its File Cabinet and object trees.

Not verified against the live NetSuite account:

- Special form IDs, actual workflow configuration, permissions for sales roles 1027 and 1020, and Invoice posting behavior while pending.
- Runtime resolution of the shared Logger module from this project's new subfolder.

## 4. Solution architecture

| Component | Type | Proposed script ID | Trigger | Responsibility |
|---|---|---|---|---|
| Margin-system exception | Existing Client Script | Existing ID; unchanged | Special form UI | Return before margin calculations and validations. |
| Margin-system exception | Existing User Event | Existing ID; unchanged | Special form load/save | Skip margin injection, margin carry-over, and margin validation only. |
| Special line pricing | Client Script | TBD after design validation | Manual item sourcing on special forms | Set new lines to Custom and zero rate as an editable starting value; do not reset transformed lines. |
| Special transaction rules | User Event | TBD after design validation | Create, edit, transform, delete, void-related edit | Enforce nonzero values, approval state, transform rules, and pending-action blocks. |
| Approval action | Suitelet and/or SuiteFlow | TBD after account proof | Authorized approver action | Check user eligibility and transition a pending transaction to approved. |
| Approval rules | Pure domain module | TBD | Called by entry points | Define eligibility and state transitions without `N/*` dependencies. |
| Shared logging | Existing SADS Logger module | Existing module | Approval and validation events | Persist categorized logs; fall back to native logging if custom logging fails. |

Preferred approval design: use native approval status/SuiteFlow where possible, especially to keep Invoice pending from posting. A Suitelet will provide the controlled approval action and evaluate the configured user allowlist. Confirm this combination in PRD before selecting the final state authority; if it cannot support the required lifecycle consistently, document a custom-state fallback.

### 4.1 Architecture level

**Level 2.** Multiple transaction types, Client/User Event/Suitelet entry points, shared rules, approval state, and an external-in-project shared module dependency justify application/domain separation without introducing a reusable cross-project framework.

### 4.2 Use cases and ports

| Use case | Business intent | Input | Output | Rules |
|---|---|---|---|---|
| Add special item line | Provide an editable price-entry starting point | Transaction type, form ID, item-sourcing event | Custom price level, zero initial rate | RN-01, RN-02 |
| Save special transaction | Prevent zero-priced saved sales | Transaction header and item lines | Save or fail-fast error | RN-03, RN-04 |
| Approve special transaction | Allow one authorized user to approve | Transaction identity, current user, status | Approved status and audit entry | RN-05, RN-06 |
| Transform transaction | Continue the approved chain without losing prices | Approved source transaction | New special child, pending approval | RN-07, RN-08 |
| Enforce pending actions | Prevent premature void/delete/transform | Current transaction and requested action | Allow or block | RN-09 |

| Port | Operations | Batch | Adapter | NetSuite modules |
|---|---|---:|---|---|
| Special transaction state | Read and update approval state | No | SuiteFlow and/or record adapter | `N/record`, `N/runtime` |
| Approver policy | Read JSON parameter and evaluate current user | No | Approval entry point | `N/runtime` |
| Audit logging | Write categorized event | No | SADS Logger | Existing logger module |

### 4.3 Patterns

| Pattern | Where | Variation addressed | Alternative rejected |
|---|---|---|---|
| State | Approval lifecycle | Pending, approved, reset-on-edit, new-child-pending | Independent ad hoc booleans |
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
| Transaction | `customform` | Selects the special form; the requester locks it in form setup | Standard field; special form IDs pending |
| Item line | `price` | Price level; `-1` means Custom in this project | Verified in project context |
| Item line | `rate`, `amount` | Unit rate and line amount | Standard fields; confirm account behavior |
| Transaction body | `subtotal`, `total` | Header amount checks | Standard fields; confirm values and timing in account |
| Logger record | `customrecord_sads_fama_logger` | Shared custom log record | XML present locally |
| Logger module list | `customlist_sads_fama_module_type` | Category selection | Defined in Facturama project |

### 5.2 New configuration and objects

| Object | Proposed purpose | ID/status |
|---|---|---|
| Three transaction forms | Special Estimate, Sales Order, Invoice forms | Created by requester; IDs pending |
| Approver script parameter | JSON array of user IDs represented as strings | Initial value: `["1828"]`; parameter ID/type TBD |
| Approval state/audit | Prefer native approval state plus audit; add hidden custom data only if required by the verified design | TBD |
| Logger category | `Módulo de Cotizaciones Especiales` | Add to module list and logger allowlist |

Do not invent internal IDs. Resolve required IDs from the live account or the SDF object definitions before coding.

## 6. Business logic

### Rules

- **RN-01:** Identify a special transaction by its `customform` ID, mapped by transaction type. The form field is locked by the requester.
- **RN-02:** Only a manually added new item line starts at `price = -1` and `rate = 0`. The seller can edit the rate. Do not apply this initializer to lines inherited through transformation.
- **RN-03:** Before save, reject a transaction if any priced sales item line has `rate = 0` or `amount = 0`.
- **RN-04:** Before save, reject if transaction `subtotal = 0` or `total = 0`. Confirm currency rounding and applicable line types in PRD. Do not assume negative values are invalid; the stated rule is specifically about zero.
- **RN-05:** A new special transaction starts pending approval.
- **RN-06:** One approval by an Administrator or a user in the configured JSON list is sufficient. Self-approval is allowed.
- **RN-07:** Editing an approved transaction resets approval to pending. Editing an already-pending transaction keeps it pending.
- **RN-08:** Transformations preserve the source line's entered price level, rate, and amount. Approval status and approval evidence are not inherited.
- **RN-09:** Pending transactions cannot be transformed, deleted, or voided. The Estimate path allows only Sales Order; an approved Sales Order may transform to Invoice.
- **RN-10:** Each transformed child requires a new approval before its next business action.
- **RN-11:** Parse the approver parameter as JSON only. Reject malformed JSON, non-array values, blank entries, or invalid user IDs; do not fall back to CSV.
- **RN-12:** Initial enforcement is UI-only. Non-UI creation/update paths are explicitly out of scope.
- **RN-13:** Never write OTP values, shared TOTP secrets, or credentials to the Logger.

### Approval and void handling

The supplied screenshot shows the native Anular button with DOM `id="void"` and `name="void"`. Remove the UI button for pending records using the verified platform button identifier. Server-side handling must also cover delete and transform events, and the void path detected through edit/voided-state indicators. Oracle's User Event documentation does not define a dedicated VOID event; behavior must be tested in PRD.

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

## 7. Governance and performance

Execution is per transaction; no batch processing is planned. The exact governance estimate depends on the selected SuiteFlow/custom-state implementation and Logger module resolution. Count record reads/writes and any source-record lookup before finalizing. User Event execution limits must be checked against current Oracle documentation and the chosen entry points.

## 8. Error handling and logging

- Use the shared Logger category `Módulo de Cotizaciones Especiales`.
- Log approval, reset, transform, blocked-action, configuration, and validation events without secrets.
- The Logger catches its own persistence errors and falls back to native `N/log`; the business validation must still fail closed when required.
- Verify the shared module's SDF import path and category whitelist.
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

Invoice approval must prevent posting while pending; confirm this with the actual PRD workflow/preferences before implementation. Consult the account's fiscal owner before creating any invoice test that could post, send email, or trigger E-Documents/CFDI automation. No fiscal-compliance claim is made by this plan.

## 11. Risks

| ID | Statement | Basis | Consequence | Mitigation |
|---|---|---|---|---|
| R1 | Users could switch away from a special form | `customform` is the routing signal | Margin logic or special rules may not run as intended | Requester locks the form; server checks form ID |
| R2 | Non-UI channels are outside scope | Accepted UI-only requirement | CSV/API/script paths may bypass the first release | Document the limitation; do not advertise global enforcement |
| R3 | UI void-button hiding alone is insufficient | Screenshot confirms button ID `void`; no dedicated UE VOID event | Direct UI request could still void a pending transaction | Hide button and enforce server-side void detection in edit path |
| R4 | Zero initialization could run during transform | Item sourcing may occur in transformed records | Source values could be overwritten | Detect transform/source context; test all transformations |
| R5 | Zero line or header amounts could persist | Temporary zero is allowed during entry | Invalid sales transaction could be saved | Server-side nonzero validation before save |
| R6 | Invoice could post before approval | Invoice is a posting transaction | Premature accounting/fiscal side effect | Confirm native approval hold in PRD before approval slice |
| R7 | Logger category could silently fall back | Logger has a closed module-label allowlist | Logs lose the intended category | Update module list and Logger allowlist; validate with a controlled test |

All R1–R7 mitigations have been approved by the requester.

## 12. Test plan

| Case | Rule | Expected result | Type |
|---|---|---|---|
| Normal form transaction | RN-01 | Existing margin behavior unchanged | Regression |
| Special form, manually add item | RN-02 | Custom price and zero starting rate; rate remains editable | Happy path |
| Save line with zero rate or amount | RN-03 | Save blocked | Error |
| Save zero subtotal or total | RN-04 | Save blocked | Error |
| Estimate → Sales Order | RN-08/09 | Values and special form preserved; child pending | Transform |
| Sales Order → Invoice | RN-08/09 | Values and special form preserved; child pending | Transform |
| Edit approved transaction | RN-07 | Approval resets to pending | State transition |
| Unauthorized approval attempt | RN-06 | Approval denied | Access control |
| Authorized self-approval | RN-06 | One authorized user can approve | Happy path |
| Pending delete/void/transform | RN-09 | Action blocked in UI and server | Boundary |
| Logger permissions as role 1027/1020 | §8/9 | Custom categorized log persists; no fallback | Permission |
| Cash Sale | Scope | Existing behavior unchanged | Regression |
| Non-UI execution | RN-12 | Documented as out of scope | Limitation |

Production tests must use controlled records and be scheduled outside business hours. Do not test an Invoice until the requester confirms how to avoid posting or external fiscal processing.

## 13. Deployment and rollback

- Keep all new scripts under `src/FileCabinet/SuiteScripts/sistema_margenes/Sistema_cotizaciones_especiales/`.
- Update/verify `src/deploy.xml` for nested files and manifest dependencies for the shared Logger/list objects.
- Validate SDF locally before any account operation.
- Deploy and runtime-test one approved slice at a time. Never deploy to PRD without a separate explicit request.
- Rollback must restore the prior script/configuration behavior and remove or disable only the new deployments; do not deactivate existing margin deployments globally.

## 14. Open decisions and prerequisites

| ID | Item | Owner | Blocking |
|---|---|---|---|
| D1 | Create forms, lock form selection, return Estimate/Sales Order/Invoice internal IDs and screenshots | Requester | Yes |
| D2 | Confirm whether direct creation of special Sales Orders/Invoices is allowed or only parent transforms | Requester | Yes |
| D3 | Confirm whether an explicit reject/return action is required | Requester | No for basic approve/pending flow |
| D4 | Verify native approval state/SuiteFlow prevents pending Invoice posting in PRD | Requester/technical test | Yes |
| D5 | Verify item types and amount fields included in zero checks, including kits/groups | Requester/technical test | Yes |
| D6 | Verify roles 1027/1020 can create Logger entries and overflow files | Technical test | Yes |
| D7 | Validate shared Logger module resolution and SDF dependencies | Technical validation | Yes |
| D8 | Authorize one production Logger write test, if needed | Requester | Yes for runtime test |
| D9 | Choose destination folder and Letter/A4 page size for the TOTP PDF | Requester | No; default Letter |

## 15. Assumptions and sources

### Assumptions

1. The user requirement in this conversation is the source reference; no ticket number has been supplied.
2. The special-form signal is each form's verified `customform` internal ID.
3. The first approver parameter value is the JSON string array `["1828"]`.
4. IDs 1027 and 1020 identify sales roles to test for Logger access; they are not approver IDs.
5. The requester owns all special-form creation and setup.
6. Initial scope is production-only, UI-only, and outside business hours; side effects still require control.
7. New special forms inherit on transformations; approval state does not.

### Sources reviewed

- Local `AGENTS.md`, `README.md`, `CS_Margin_System.js`, `UE_Margin_System_Keeper.js`, and script deployment XML.
- Local `customrecord_sads_fama_logger.xml`.
- Facturama project `AGENTS.md`, `CLAUDE.md`, `README.md`, `sads_fama_logger.js`, module-type list XML, and `deploy.xml`.
- Oracle documentation for SuiteScript `N/crypto`, SuiteFlow approvals, and User Event types.
- RFC 6238, TOTP.
- Requester's screenshot identifying the Anular button as `id="void"`.
- No NetSuite MCP/account query was available; PRD facts remain unverified unless explicitly confirmed by the requester.
