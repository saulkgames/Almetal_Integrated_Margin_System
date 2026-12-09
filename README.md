# Almetal Sales Transaction Customization

Formerly: Almetal Integrated Margin System (renamed 2026-12-07). Only the documented project identity changed. The repository folder, the SDF `<projectname>` in `src/manifest.xml`, the File Cabinet folder `sistema_margenes/` and every script, deployment and field ID keep the historical name; renaming them breaks script records and agent memory.

## Objective
Customize Almetal's standard NetSuite sales transactions so that every sale is priced, validated, approved and transformed under the company's commercial rules, on every form and through every supported creation channel, with server-side enforcement behind every client-side rule.

## Description
NetSuite SuiteCloud Development Framework (SDF) project (`ACCOUNTCUSTOMIZATION`) that extends the sales cycle Estimate → Sales Order → Invoice / Cash Sale. It started as a margin-discount control on sales forms and now groups four capability layers:

1. **Cross-cutting rules**: apply to every form of the covered transactions (nonzero sale, Invoice line lock, single transformation).
2. **Margin System**: discount hierarchy, cutting surcharge, intercompany pricing and rate × quantity = amount consistency on normal forms.
3. **Special Quotations**: special forms with free pricing, approval and controlled transformation.
4. **Automations and hybrid flows**: future capabilities built on layers 1–3 (server-side User Event automations; a hybrid of the Margin System and Special Quotations on its own new forms).

## Scope
| Dimension | In scope | Out of scope |
|---|---|---|
| Transactions | `estimate`, `salesorder`, `invoice`, `cashsale` | Item Fulfillment (only as an unrestricted child), purchasing, inventory, accounting |
| Forms | Normal forms; special forms; future form sets listed explicitly by ID | Forms not listed |
| Channels | UI (client + server); server guards also cover SuiteScript and web services only when the rule says so | CSV import unless a rule states otherwise |
| Data | New and edited records | Cleanup or migration of existing transactions |
| Fiscal | — | CFDI, Carta Porte, SAT logic; Facturama integration (separate project; only its Logger file lives here) |
| Third party | `drt_ci_costo_venta_cs.js`, `src/Objects/Terceros/` (read only) | Modifying them |

Admission rule: the scope must let any agent decide whether a future requirement belongs to this project and in which layer it goes. A requirement belongs here when it changes how a covered sales transaction is priced, validated, approved, transformed or automated. Before slicing, classify it into one layer: cross-cutting (all forms), form-specific (named form set), automation (server-triggered User Event logic), or hybrid (reuses two layers on its own forms). Requirements outside the covered transactions start a separate project.

Status of every initiative: §9.

Agent rules and task routing: see `AGENTS.md`. Test cases and results: see `TESTS.md`. This file is the detailed reference; read only the section you need.

| Section | Content |
|---|---|
| §0 | Capability map and form sets |
| §1 | Repository layout; `planes/` policy (§1.1); documentation ownership and drift check (§1.2); code layout for new capabilities (§1.3) |
| §2 | Business rules |
| §3 | Formulas |
| §4 | Script reference |
| §5 | Object catalog |
| §6 | Master data and role prerequisites |
| §7 | Deployment |
| §8 | Known issues and history |
| §9 | Initiatives (single status source) |
| §10 | Glossary |

---

## 0. Capability map
Where each rule lives, by layer. Status of each initiative: §9. Terms: §10.

| Layer | Capability | README § | Main code | Form set |
|---|---|---|---|---|
| Cross-cutting | Invoice item-line lock (UI only) | §2.7 | UE `lockInvoiceItemColumns`, `assertInvoiceLinesUnchanged`; CS `validateInsert`/`validateDelete`, `installCopyPreviousBlock` | Every Invoice form, Sales Order source |
| Cross-cutting | Nonzero sale | §2.10 | `CM_Nonzero_Sale_Rules.js`; UE `assertNonzeroSale`; CS `saveRecord` | All (forms listed in `custscript_alm_cs_exempt_forms` / `custscript_alm_ue_exempt_forms` skipped, FRE-01) |
| Cross-cutting | Single transformation (planned) | — | — | All (draft plan) |
| Margin System | Discount hierarchy, freight-term penalty | §2.1, §2.2 | `CM_Margin_System_Core.js`; CS `evaluateLineRules`, `validateLine`; UE `beforeSubmit` (inline) | Normal |
| Margin System | Cutting surcharge | §2.3 | `CM_Surcharge_System_Core.js`; CS `computeCutSurcharge` | Normal |
| Margin System | Intercompany pricing | §2.4 | `core.isSubsidiaryCustomer`; CS `postSourcing` | Normal |
| Margin System | Estimate conversion buttons | §2.5 | UE `hideEstimateOnlyButtons` | Normal |
| Margin System | Line-amount consistency | §2.6 | `core.isLineAmountConsistent`; CS `validateLine`; UE `beforeSubmit` | Normal (skipped on special forms, §2.8; forms listed in `custscript_alm_cs_exempt_forms` / `custscript_alm_ue_exempt_forms` skipped, FRE-01) |
| Special Quotations | Margin bypass, subsidiary block | §2.8 | `core.isSpecialQuotationForm`; UE `resolveSpecialForm`; CS `isSpecialForm` | Special |
| Special Quotations | Custom/zero line start | §2.9 | `Sistema_cotizaciones_especiales/entrypoints/CS_Special_Estimates_Line_Pricing.js` | Special Estimate, Sales Order |
| Special Quotations | Approval state and action | §2.11, §2.12 | `domain/SE_Approval_Rules.js`, `entrypoints/SL_Special_Estimates_Approval.js`, `infrastructure/SE_Approval_Gateway.js` | Special Estimate, Sales Order |
| Special Quotations | Transform-only origin; transform only when approved | §2.13, §2.14 | `domain/SE_Origin_Rules.js`; UE `assertSpecialOrigin` | Special Sales Order, Invoice |
| Automation | Pending User Event automations | — | — | To be defined per requirement |
| Hybrid | Margin System + Special Quotations | — | — | Hybrid (new forms) |

Form sets:

| Form set | Estimate | Sales Order | Invoice | Cash Sale |
|---|---|---|---|---|
| Normal | Any form not listed below | Any form not listed below | Any form not listed below | All forms |
| Special | `384` | `386` | `385` | None |
| Hybrid | New form, ID pending | New form, ID pending | New form, ID pending | Not defined |

Special form IDs are hard-coded in `core.isSpecialQuotationForm` and were supplied by the requester (§5.8). A form not in that function is treated as normal: a hybrid form gets the full Margin System until its plan decides otherwise.

---

## 1. Repository layout

```text
.
├── AGENTS.md                         # Agent rules, routing map, gotchas (always loaded)
├── README.md                         # This reference
├── TESTS.md                          # Test log: cases (Ok/Dismiss/Pending), final risks and findings per plan and slice
├── Margin_System_Diagnostic_Report.md# 2026-11-24 diagnosis: legacy CS overwrote rate on line commit
├── planes/                           # Implementation plans, one folder per initiative (§1.1)
│   ├── Soporte_Intercompania/        # historical: 2026-11-24 intercompany refactor plan, plan v2, prompt v1
│   ├── Consistencia_rate_amount/     # historical: 2026-12-01 rate/amount consistency slices 1..3 of 3
│   ├── Cotizaciones_especiales/      # ACTIVE: Special Quotations plan v3, 9-slice index, Slice 2 detail, TOTP research
│   ├── Single_Transformation/        # DRAFT: 2026-12-05 single-transformation rule slice plan (requester review pending)
│   └── Form_Rule_Exemptions/         # CLOSED: 2026-12-08 per-form exemption from nonzero sale and line consistency (FRE-01)
├── .opencode/                        # OpenCode config: commands/, skills/ (generic NetSuite references, ~5 MB)
├── opencode.json                     # OpenCode models and bash permissions
├── package.json, package-lock.json   # Jest dev dependency (`npm test`)
├── jest.config.js                    # Node environment; setup `test/setup/amd-shim.js`
├── test/                             # Jest unit tests (`CM_Margin_System_Core.test.js`) and AMD `define` shim (`setup/`)
├── project.json                      # defaultAuthId = Almetal_PRD_Admin
├── suitecloud.config.js              # defaultProjectFolder = src
└── src/
    ├── deploy.xml                    # Deploy scope
    ├── manifest.xml                  # ACCOUNTCUSTOMIZATION; required features CUSTOMRECORDS, UNITSOFMEASURE, SERVERSIDESCRIPTING
    ├── FileCabinet/SuiteScripts/
    │   ├── drt_ci_costo_venta_cs.js  # Legacy third-party Client Script (DRT). Do not modify; out of deploy scope.
    │   ├── Facturama_Integration/lib/
    │   │   └── sads_fama_logger.js   # Shared SADS Logger module; explicit deploy path required
    │   └── sistema_margenes/
    │       ├── UE_Margin_System_Keeper.js   # User Event: injection, carry-over, buttons, save validation, Invoice line lock
    │       ├── CS_Margin_System.js          # Client Script: UI controller, Invoice row-button blocks
    │       ├── CM_Margin_System_Core.js     # Pure margin math, line-amount consistency + subsidiary detection
    │       ├── CM_Surcharge_System_Core.js  # Pure cutting-surcharge math
    │       ├── CM_Nonzero_Sale_Rules.js     # Pure nonzero-sale rule (all forms, §2.10)
    │       ├── Sistema_cotizaciones_especiales/  # Special Quotations (entrypoints/, domain/, infrastructure/)
    │       └── Form_Rule_Exemptions/domain/      # FRE-01 pure rule: per-form exemption list (§4.10)
    └── Objects/
        ├── Custom Fields/{Custbody,Custcol,Custentity,Custitem}/   # Fields owned by this project
        ├── Scripts/                  # customscriptue_margin_system_keeper, customscriptcs_margin_system, customscript_cs_special_est_pricing, customscript_sl_se_approval
        ├── Terceros/                 # Third-party (DRT) fields (legacy script record XML removed 2026-12)
        └── customlist_* / customrecord_*.xml
```

### 1.1 `planes/` usage policy
| Rule | Content |
|---|---|
| One folder per initiative | `planes/<Initiative>/`; no loose files at the root of `planes/`. New folders use English `Pascal_Snake` names (e.g. `Hybrid_Margin_Quotes/`). Existing folders keep their names. |
| File names | `YYYY-MM-DD_<topic>_<type>.md`, `type` ∈ `plan_vN`, `slices`, `slice_N_detail`, `research`, `prompt` |
| Index | Each folder has one `*_slices.md` with a `Control` block: date, status, source reference, layer (§0), TESTS section |
| Status values | `Backlog` (README §9 only, no folder yet), `Draft`, `Approved`, `In progress`, `Closed`, `Dismissed`; the folder index, README §9 and the TESTS plan table always show the same value |
| Versions | One active plan version per folder; superseded versions move to `planes/<Initiative>/archive/` |
| Closing | Set `Closed` or `Dismissed` in the index and README §9; agents skip closed folders by default (AGENTS §3) |
| File types | Only `.md` is tracked (`.gitignore`); a PDF or image needs a `.md` summary beside it (e.g. `2026-12-01_totp_authenticator_research.md` for its untracked `.pdf`) |
| Forbidden | Deployable code; confidential data (RFC, bank accounts, balances, payroll, customer or vendor data) |
| Scope | Applies to folders created or reopened from 2026-12-07; closed historical folders (`Soporte_Intercompania/`, `Consistencia_rate_amount/`, `Cotizaciones_especiales/`) are exempt |

### 1.2 Documentation ownership and drift check
| Fact | Single owner | Other files |
|---|---|---|
| Initiative and slice status | README §9 | Point to it; TESTS plan table mirrors it; plan `Control` block mirrors it |
| Business rules and behavior | README §2, §4 | AGENTS gives a one-line summary with the § |
| Test cases, final risks, findings | `TESTS.md` | README §2 keeps at most a one-line result and the date |
| Agent rules, routing, gotchas | `AGENTS.md` | — |
| Object IDs | README §5 | — |
| Auth ID, deploy scope | `project.json`, `src/deploy.xml` | Docs quote them; on mismatch the file wins |

Drift check (run before every commit that touches code, plans or docs; report mismatches before committing):
1. `project.json` `defaultAuthId` equals the auth ID in README §7, AGENTS §2 and the TESTS purpose.
2. Every repository path quoted in backticks in README, AGENTS and TESTS exists (globs, `N/*` modules and relative `define` paths excepted).
3. Each initiative shows the same status in README §9, the TESTS plan table and its `planes/` `Control` block.
4. Every script object in `src/Objects/Scripts/` appears in README §5.1, and every `.js` under `sistema_margenes/` appears in README §1 or §4.
5. No `.md` file under `src/`.

### 1.3 Code layout for new capabilities
Existing code stays where it is. New capabilities follow the Special Quotations pattern:

```text
src/FileCabinet/SuiteScripts/sistema_margenes/<Capability>/
├── entrypoints/      # Script entry files (UE_, CS_, SL_ ...), one per script object
├── domain/           # Pure rules: no N/* imports, unit-testable with Jest
└── infrastructure/   # NetSuite reads/writes (N/search, N/record, N/config) used by entrypoints
```

`<Capability>` is an English `Pascal_Snake` name matching the initiative (§9). Everything under `sistema_margenes/` is inside the deploy scope (`src/deploy.xml`), subfolders included. Never rename `sistema_margenes/` or an existing script file: script records point to the File Cabinet path.

---

## 2. Business rules

### 2.1 Discount hierarchy (non-subsidiary customers)
A requested margin discount (`custcol_mergn_desc_solicitado`) is valid only if it passes, in order:

| Level | Limit | Source |
|---|---|---|
| 1. Item capacity | `custcol_maxdiscount_margin_percent` | Sourced from `custitem_maxdiscount_margin_percent` |
| 2. Customer limit penalized by freight term | `limiteCliente * (1 - reduccionServicio)` | `custentity_maxdiscount_margin_percent` and `customrecord_margin_system_lvl_service` |
| 3. User authority | `custbody_curr_user_discount_limit` | Injected from `custentity_user_margin_limit` of the current user |

Lines of type `Group`, `Kit`, `EndGroup` and lines with discount `0` are skipped.

### 2.2 Freight service term penalty
`custbody_freigth_service_terms` selects which reduction of the customer's service-level record applies:

| List value | Label | Service-level field |
|---|---|---|
| `1` | HOY | `custrecord_serv_lvl_enviohoy` |
| `2` | SIN ENVIO | `custrecord_serv_lvl_noenvio` |
| `3` | 3 DIAS | `custrecord_serv_lvl_enviodias` |

A stricter term on a transaction with lines asks for confirmation and caps each line's discount to `min(item, reduced customer, user)`. Cancel restores the previous term.

### 2.3 Cutting surcharge
Applies when all are true: `custcol_drt_sobre_cargo` = T, `custcol_sang_item_solicitar_corte` = T, line unit ≠ stock unit (`custcol_drt_unidad_stock`), and unit text in `m`, `mt`, `mts`, `m2`. `postSourcing` sets `custcol_drt_sobre_cargo` automatically on `item`/`units` change.

### 2.4 Intercompany (subsidiary customers)
If the customer has `custentity_alm_check_intercompania` = T:
- CS forces `price` to the script parameter `custscript_alm_price_lvl_subsidiaria` (default `6`, "SUBSIDIARIAS").
- No discount, no surcharge, no margin-hierarchy validation in `validateLine` or `beforeSubmit` (line-amount consistency §2.6 still applies).

### 2.5 Estimate conversion buttons (VIEW mode, estimate only)
| Term | Removed buttons |
|---|---|
| `2` SIN ENVIO | `createsalesord` |
| `1` HOY, `3` 3 DIAS | `createcashsale`, `createinvoice` |

### 2.6 Line-amount consistency (`rate` × `quantity` = `amount`)
Every non-`Group`/`Kit`/`EndGroup` line — including subsidiary and 0%-discount lines — must satisfy `|amount - rate * quantity| <= max(0.01, 0.01 * quantity)`. Enforced in CS `validateLine` (blocks line commit with alert) and in UE `beforeSubmit` (throws `ERR_INCONSISTENCIA_TARIFA_SUBTOTAL`). Form exemption (FRE-01): CS `validateLine` and UE `beforeSubmit` skip this check on forms listed in the company parameters `custscript_alm_cs_exempt_forms` and `custscript_alm_ue_exempt_forms` (JSON arrays of form IDs; malformed = no form exempt); the discount hierarchy still runs. Used for Carta Porte Invoices (one line at rate 0).

### 2.7 Invoice item-line lock (UI only)
Every Invoice whose `createdfrom` is a Sales Order (resolved server-side in UE `beforeLoad` with `search.lookupFields({type:'transaction', columns:['recordtype']})` = `salesorder`), on any custom form, shows the main `item` sublist columns as read-only: `item`, `quantity`, `units`, `price`, `rate`, `amount`, `grossamt` (gross amount), `tax1amt` (tax amount), `custcol_mergn_desc_solicitado` (constant `INVOICE_LOCKED_ITEM_COLUMNS`; `FieldDisplayType.DISABLED`, because `INLINE` hides these columns on the Invoice form). Applies only in CREATE/EDIT and `USER_INTERFACE` execution context. Header fields, other sublists, Invoices with another or no source, and Cash Sale are unchanged. If the source-type lookup throws an error, the Invoice is treated as locked (fail closed). The lock runs first in `beforeLoad`, independent of the margin fields and of any later form-specific bypass. It applies to the three Special Quotation Invoice forms as well (§5.8).

Verification status (reported by the requester from account tests on 2026-12-02; not independently re-verified): the Client Script can read the hidden flag in CREATE (the Insert/Remove alert appeared); `INLINE` made the columns disappear on the Invoice form, `DISABLED` works. Copy Previous blocking and the EDIT save guard still need the account test cases listed in `planes/Cotizaciones_especiales/2026-12-01_sales_invoice_line_lock_slice_plan.md` §6.

Three layers, because `DISABLED` columns do not remove the native Insert, Remove and Copy Previous buttons:
1. UE `beforeLoad` (CREATE and EDIT): columns `DISABLED` and a hidden checkbox `custpage_alm_inv_line_lock` (`T`) for the Client Script.
2. Client Script, only when the flag is set: `validateInsert` / `validateDelete` on the `item` sublist show an alert and **block** the action (return `false`; supported entry points). Copy Previous (`#item_copy`, `onclick="item_machine.copyline()"`) has no entry point, so `pageInit` installs a capture-phase `click` listener on `document` that cancels the click and shows an alert. This listener is an **unsupported DOM hook** that depends only on the button id.
3. UE `beforeSubmit` `assertInvoiceLinesUnchanged` (EDIT, `USER_INTERFACE`, Sales Order source): compares `oldRecord` vs `newRecord` by line index (line count and the `INVOICE_LOCKED_ITEM_COLUMNS` values; numeric columns with tolerance `0.0001`). Any difference blocks the save with `ERR_FACTURA_LINEAS_BLOQUEADAS`. It runs outside the margin `try/catch`, so the error is not re-wrapped as `ERR_SISTEMA_MARGENES`.

Limits: there is no server guard on CREATE (no `oldRecord`); CREATE relies on `DISABLED` columns and the Client Script blocks. If NetSuite changes the `item_copy` button id, the Copy Previous hook stops working silently and only the EDIT save guard remains. CSV, web services, SuiteScript and other non-UI channels are **not** covered. The Client Script can still set line values programmatically on a locked Invoice (e.g. `convertLinesForCustomerType` for subsidiary customers, `processLineRecalculation`); on special forms this stops only after the Slice 3 bypass.

### 2.8 Special Quotations forms: margin system bypass (Slice 3)
On the three special forms (§5.8) the margin system does nothing. Signal: `customform` equal to the form registered for the record type (`core.isSpecialQuotationForm`: `estimate` `384`, `salesorder` `386`, `invoice` `385`; Cash Sale never qualifies). Requester console test on a new, unsaved Estimate (2026-12-02): the Client Script reads `customform` = `384` (`N/currentRecord`, `nlapiGetFieldValue`, DOM input and `cf` URL parameter agree).

| Entry point | How the form is read | Status |
|---|---|---|
| CS `pageInit`, `fieldChanged`, `postSourcing`, `validateLine` (`isSpecialForm`) | `currentRecord.getValue('customform')` | Verified on Create; Edit inferred |
| UE `beforeSubmit` (`resolveSpecialForm`) | `newRecord.getValue('customform')` | Verified on EDIT save of Estimate 384 (log `evento=edit | customform="384" | source=customform | especial=true`); CREATE inferred |
| UE `beforeLoad` CREATE/EDIT | `customform`; if empty, `context.request.parameters.cf` | Inferred; a wrong answer only changes cosmetic injections |
| UE `beforeLoad` VIEW | `customform`; if empty, the flag `custbody_sads_is_special_frm`; if the flag is not checked, `search.lookupFields({type, id, columns:['customform']})` (1 unit) | Result verified (special Estimate VIEW shows only the Sales Order button); the resolving `source` was not recorded. Lookup fallback not verified (no unflagged 384 record left to test) |

Script-written flag `custbody_sads_is_special_frm` (§5.5): default unchecked. A checked default applied to every sales transaction on Create regardless of the form (requester test, 2026-12-02), so the flag is never the primary signal. UE `beforeSubmit` `syncSpecialFlag` sets it to match the `customform` classification (`true` on special forms, `false` when it was checked on another form); a `setValue` failure is logged and never blocks the save. Its only reader is UE `beforeLoad` VIEW. Verified: the flag is persisted on save although the form does not show it as editable.

Behavior on special transactions: CS `pageInit` (after `installCopyPreviousBlock`), `fieldChanged`, `postSourcing` and `validateLine` return early (`validateLine` returns `true`). UE `beforeLoad` (after the Invoice lock) skips injections, carry-over and `hideEstimateOnlyButtons`; on VIEW of the special Estimate `hideSpecialEstimateButtons` removes `createcashsale` and `createinvoice` regardless of the freight term and keeps `createsalesord`. UE `beforeSubmit` (after `assertInvoiceLinesUnchanged`) skips line-consistency and hierarchy validation.

Subsidiary block: special forms are for external customers. UE `beforeSubmit` `assertSpecialFormCustomerAllowed` (any execution context, outside the margin `try/catch`) throws `ERR_COTIZACION_ESPECIAL_SUBSIDIARIA` when `custentity_alm_check_intercompania` is truthy, and `ERR_COTIZACION_ESPECIAL_CLIENTE_NO_VERIFICADO` when the customer cannot be read (fail closed). CS `verifySpecialFormCustomer` warns earlier with an alert and clears `entity` when the user just picked a subsidiary.

Diagnostic traces: UE `log.debug` `[CM_DEBUG] isSpecialFormRecord` (record type, id, event, `customform`, `cf`, flag, lookup, `source`, result) on every classification; `syncSpecialFlag`, `assertSpecialFormCustomerAllowed` and button removal traces; `log.audit` `[CM_WARN]` per subsidiary block; `[CM_ERROR]` when a value cannot be read or written. CS `console.log` `[CM_DEBUG] pageInit` (record type, `customform`, special) and one line per bypassed entry point; one-time `[CM_WARN]` if `customform` cannot be read.

Unchanged on special forms: the Invoice line lock (§2.7). Non-special forms and Cash Sale keep their current behavior. Detection fails open (normal behavior, logged). The form ids come from the requester and are not verified against the live account. Transforms keep the special form by account configuration (§6); a transformed special Sales Order or Invoice without `customform`/`cf` in `beforeLoad` only affects cosmetic injections, and the save path reads `customform` (closed in Slice 6).

Account test results (requester, 2026-12-02):

| Case | Result |
|---|---|
| New Estimate on form 384, CS `pageInit` | Passed: `customform="384" | especial=true` |
| Save Estimate 384 (EDIT), UE `beforeSubmit` | Passed: `source=customform | especial=true`; flag persisted as checked |
| VIEW of special Estimate | Passed: only the Sales Order button is shown |
| VIEW of a 384 record without the flag (lookup fallback) | Not tested: no such record left. Risk: if the lookup fails, all buttons appear and `[CM_ERROR] resolveSpecialForm - lookupFields customform` is logged; saving the record from the UI sets the flag |
| Estimate on normal form 108 | Passed: `especial=false`; discount flow unchanged |
| Subsidiary customer on form 384 | Passed: CS alert and save error |

Not tested in the account: Sales Order 386, Invoice 385, Cash Sale, Estimate CREATE save, and the Invoice line lock on special forms.

### 2.9 Special Quotations: Custom/zero starting price for entered lines (Slice 4)
On the special Estimate (`384`) and Sales Order (`386`), when the seller picks or changes the item of a line, the line starts at `price = -1` (Custom) and `rate = 0`; the rate stays editable. Implemented in a separate Client Script (`customscript_cs_special_est_pricing`, §4.7), not in the margin Client Script, so a failure never affects normal forms.

- Trigger: client `postSourcing` with `fieldId = 'item'` only. A `units` change does not reset the line.
- Lines inherited through a transform are not sourced client-side and keep their values (to be confirmed in the account).
- After `rate = 0`, `amount`, `grossamt` and `tax1amt` are set to `0` explicitly only when NetSuite did not recalculate them (logged as `[CM_DEBUG] SE postSourcing: <field>=... no se recalculó a 0`).
- Skipped item types (`itemtype`): `Group`, `EndGroup`, `Description`, `Subtotal`, `Discount`, `Markup`, `Payment` (values to be confirmed in the console).
- Limitation: components that the server inserts for a Group item are not sourced client-side and keep their list price.
- Fails open: on error the line keeps the sourced price (`[CM_ERROR] SE postSourcing`). When the form is not special, the script exits without any console trace.
- Script order: NetSuite runs only the first 10 record-level client scripts per record type (standard platform limit, not verified in this account). In the account test the script did not run on the Sales Order until it was moved up in Customization > Scripting > Scripted Records > Sales Order. If client scripts are added or reordered, the line stops starting at zero without an error.
- Saving zero values is still allowed until Slice 5 (nonzero save validation). Slice 4 is deployed (requester, 2026-12-02), so this gap is live until Slice 5 is deployed.
- Not covered: Invoice `385` (Insert is blocked by §2.7), Cash Sale, normal forms.

Account test results (requester, 2026-12-02): all Slice 4 cases passed (Estimate 384 new line and item change, Estimate 384 → Sales Order 386 transform keeps inherited lines, manual line on Sales Order 386 after moving the script up in Scripted Records, normal form 108 unchanged, Group item behavior as documented). Individual console values were not reported.

### 2.10 Nonzero-sale rule (Slice 5.1, all forms)
Business rule: no item or material may be sold at 0.00. It applies to Estimate, Sales Order, Invoice and Cash Sale on every form (normal and special 384/385/386), on UI saves only (CREATE and EDIT, header-only edits included). It replaces the rule of the legacy DRT Client Script (deployments deleted 2026-11).

| Check | Condition | Blocks |
|---|---|---|
| Lines | Sellable `itemtype` (`InvtPart`, `NonInvtPart`, `Service`, `OthCharge`, `Assembly`, `Kit`) with `rate` or `amount` = 0 after rounding to 2 decimals (empty counts as 0) | Yes |
| Header | Body `subtotal` or `total` = 0 | Yes; an empty read is skipped and logged in the debug trace (R4) |
| Not checked | `Group`, `EndGroup`, `Description`, `Subtotal`, `Discount`, `Markup`, `Payment`, unknown types; `grossamt`, `tax1amt` | — |

Server authority: UE `beforeSubmit` `assertNonzeroSale`, after `assertInvoiceLinesUnchanged` and before the special-form early return, outside the margin `try/catch`; error `ERR_VENTA_MONTO_CERO` with the line numbers and fields. Pure rule: `CM_Nonzero_Sale_Rules.js` (§4.8). Traces: `log.debug` `[CM_DEBUG] assertNonzeroSale` on every UI save (record type, item types, totals, findings); `log.audit` `[CM_WARN]` per block.

Accepted risks (requester, 2026-12-02): any UI edit of a historical transaction with a zero-value line is blocked, including posted Invoices; an Invoice created from a Sales Order with zero-value lines cannot be saved until the Sales Order is fixed (the lines are locked by §2.7). Not covered: CSV, web services, scripts. The `itemtype` values of the closed list were not individually reported from the account logs. UI warning before submit (Slice 5.2): CS `saveRecord`, on every form (it never calls `isSpecialForm`), checks committed sellable lines only and, when one is at 0.00, shows an alert with the same message and cancels the save, keeping the entered data. The header totals check stays server-side (they can be recalculated after the line commit). Fails open (`[CM_ERROR] saveRecord`); the User Event remains the authority. Trace: `[CM_DEBUG] saveRecord` in the console. Depends on the margin CS position in Scripted Records (level 1 per requester). Form exemption (FRE-01): on forms listed in `custscript_alm_cs_exempt_forms` CS `saveRecord` returns `true` without checking lines (console `[CM_DEBUG] Formulario exento (FRE-01): saveRecord`); on forms listed in `custscript_alm_ue_exempt_forms` UE `beforeSubmit` does not call `assertNonzeroSale` (log `[CM_DEBUG] Formulario exento (FRE-01)`). Both lists must match: a form only in the CS list is still blocked by the server. Malformed list → no form exempt (`[CM_ERROR]`). A special form ID listed by mistake removes the only stop for special lines left at rate 0 (§2.9).

Account test results (requester, 2026-12-02):

| Case | Result |
|---|---|
| Normal form (108) with a zero-value line | Not executed: normal forms lock the price level, so a zero line cannot be entered there. The rule is applied to normal forms as a precaution |
| Special Estimate 384, line left at 0 (Slice 4) | Passed: blocked |
| Cash Sale with a zero-value line | Passed: blocked |
| Group with a zero-value component | Passed: the component line is blocked, not the Group marker |
| Transaction with prices > 0 | Passed: saved; header totals readable (R4 closed for `beforeSubmit`) |
| Header-only edit of a historical transaction with a zero line | Passed: blocked (accepted risk R1) |
| CSV import with a zero-value line | Passed: not blocked (UI only) |

### 2.11 Special Quotations: approval state (Slice 7.1)
Applies only to special forms (Estimate `384`, Sales Order `386`), on UI saves (CREATE, EDIT and XEDIT). Approval itself (who approves and how) is Slice 7.2.

| Record | State storage | Save behavior |
|---|---|---|
| Estimate 384 | `custbody_sads_se_approval_status` (→ `customlist_sads_se_approval_status`: `Pendiente`, `Aprobada`); empty = pending (historical records) | Every UI save sets `Pendiente` |
| Sales Order 386 | Native `orderstatus` (`A` Pending Approval, `B` Pending Fulfillment) | CREATE (incl. transform from 384) → `A`: approval is not inherited from the Estimate. EDIT/XEDIT from empty, `A` or `B` → `A`. Any later status (fulfilled, billed, closed) → blocked with `ERR_OV_ESPECIAL_NO_EDITABLE` |

Implementation: pure rules `Sistema_cotizaciones_especiales/domain/SE_Approval_Rules.js` (`decideEstimateStatusOnSave`, `decideSalesOrderStatusOnSave`); UE `beforeSubmit` `applySpecialApprovalState` in the special-form branch after `assertSpecialFormCustomerAllowed`; XEDIT goes only through `handleSpecialInlineEdit` (special form read from `oldRecord` `customform`, since `newRecord` holds only the changed fields). List value ids are resolved by name (`resolveEstimateStatusId`, cached per execution); on failure the field stays empty (reads as pending) and `[CM_ERROR] resolveEstimateStatusId` is logged. Never rename the list values.

Consequence: the approval action (Slice 7.2) must write the state outside the UI context, or the UE resets it. Until 7.2, the native Sales Order Approve button is governed only by role permission.

Prerequisite (account): the field is added to form 384 by the requester. Deployment note: the list must exist in the account before the field (the first combined deploy failed resolving `selectrecordtype`; deployed in two passes, list first).

Account test results (requester, 2026-12-04): all passed — Estimate 384 create → `Pendiente`; manually approved 384 edited → `Pendiente`; 384 → 386 transform → Pending Approval; natively approved 386 edited → Pending Approval; 386 with an Invoice edited → `ERR_OV_ESPECIAL_NO_EDITABLE`; inline edit of 384/386 from a list → reset to pending; normal forms unchanged. Not tested: the native Close action on a later-status 386 (if it fires EDIT, it is blocked).

### 2.12 Special Quotations: approval action (Slice 7.2)
One approval path for special Estimates (384) and Sales Orders (386): the `Aprobar` button and the Suitelet `customscript_sl_se_approval`. RN-05, RN-06, RN-11.

| Step | Where | Behavior |
|---|---|---|
| Button | UE `beforeLoad` VIEW, special form, UI (`applySpecialApprovalButtons`) | Sales Order: native `approve` button removed always. Pending record and authorized user → button `Aprobar` (`custpage_sads_se_approve`) that opens the Suitelet. Visibility only; not a security control |
| Confirmation | Suitelet GET | Re-checks authorization, special form and pending state; shows folio, customer and total with `Confirmar aprobación` |
| Approval | Suitelet POST | Re-checks everything; Estimate → `custbody_sads_se_approval_status` = `Aprobada` (list id by name); Sales Order → `orderstatus` = `B`; `record.save` in the SUITELET context (the Slice 7.1 UI reset does not run); redirect to the record |
| Native approval guard | UE `beforeSubmit` APPROVE, Sales Order, UI (`assertNoNativeSpecialApproval`) | Special form → `ERR_OV_ESPECIAL_APROBACION_NATIVA` (record button and native approval list) |

Authorization (`SE_Approval_Gateway.evaluateCurrentUser`, pure rule `canApprove`): only a user id listed in `custscript_sads_se_approvers` (RN-06 amended by the requester, 2026-12-04: no Administrator exception). Roles are never read; the Suitelet and the User Event run as Administrator, so the session role would not be reliable anyway. Self-approval allowed. Parameter (Suitelet, Company setting, TEXT, default `["1828"]`): strict JSON array of digit strings (`parseApproverIds`); malformed JSON, non-array, number, blank or non-numeric entry → the whole list is invalid and authorizes nobody; empty → nobody can approve. Either case stops all approvals until the value is fixed in Setup > Company > General Preferences > Custom Preferences. The Suitelet reads it with `getParameter`; the User Event reads it from company preferences (`N/config` `COMPANY_PREFERENCES`); if that read fails, the button is shown to nobody (the Suitelet URL still works for listed users).

Audit: `log.audit` on every Suitelet request (`[CM_DEBUG] SL_Special_Estimates_Approval - GET/POST`, user, reason, record, result) and on approval (`... - APROBADA`). The shared Logger (Slice 9) was dismissed; native `N/log` stays. Extension point: a future authenticator (TOTP) code goes on the confirmation page and is checked on POST.

Verified by the requester (2026-12-04): the native Sales Order Approve button is `<input id="approve" name="approve">`; `orderstatus` reads `A` in VIEW and EDIT through `N/currentRecord` in the browser console (client side; the server `beforeLoad` read keeps the `statusref` fallback); `form.addButton` renders `functionName` as `onclick="require([], function(){ <functionName>(); })"`, so the button handler is a function expression `(function(){window.location.href='<url>'})` (`buildRedirectHandler`). The Suitelet and the approver parameter `N/config` read are confirmed indirectly by the button showing for a listed user. Unverified until the account test: `N/config` reading of a script parameter; whether the Suitelet save to `B` fires EDIT or APPROVE (either way the guard ignores the SUITELET context); the Suitelet re-runs the native approval rules (credit hold, etc.) on save.

Account test results (requester, 2026-12-04): all 8 cases passed — listed user approves Estimate 384 (`Aprobada`) and Sales Order 386 (Pending Fulfillment, native Approve button hidden); unlisted user sees no button and the Suitelet URL answers "No está autorizado"; approved record shows no button and the URL answers "no está pendiente"; native approval of a special 386 blocked (`ERR_OV_ESPECIAL_APROBACION_NATIVA`), normal Sales Order approves; malformed JSON blocks every approval; editing an approved record resets it to pending; normal forms unchanged. Fixes during the test: button handler as function expression (NetSuite appends `()`); confirmation-page total formatted as currency (`N/format`, e.g. `$1,740.00`).

### 2.13 Special Quotations: transform-only origin (Slice 7.3)
RN-15. On CREATE in the UI, a special record must come from the right special source:

| Special record | Required `createdfrom` | Rejected |
|---|---|---|
| Sales Order 386 | Estimate on form 384 | New with form 386, Make Copy (no `createdfrom`), Estimate on another form, any other source type |
| Invoice 385 | Sales Order on form 386 | New with form 385, Make Copy, Sales Order on another form, Estimate (also when its hidden Create Invoice button is bypassed by URL) |

Implementation: pure rules `Sistema_cotizaciones_especiales/domain/SE_Origin_Rules.js` (`decideOrigin`, `buildOriginMessage`); UE `assertSpecialOrigin` in the special-form branch of `beforeLoad` (error page before data entry) and of `beforeSubmit` (authority, after `assertSpecialFormCustomerAllowed`, before `applySpecialApprovalState`). Source read with one `lookupFields` on `transaction`: `recordtype`, `customform` and the flag `custbody_sads_is_special_frm` (special if the form or the flag says so). Errors: `ERR_ESPECIAL_ORIGEN_INVALIDO`; lookup failure fails closed with `ERR_ESPECIAL_ORIGEN_NO_VERIFICADO`. In `beforeLoad`, a transform request (`transform` URL parameter) whose `createdfrom` is not readable yet is let through to `beforeSubmit`. Approval of the source is checked since Slice 8 (§2.14). UI only (requester decision, 2026-12-04): CSV, web services and scripts can still create a special Sales Order or Invoice directly (accepted risk).

Account test (2026-12-05, 7/7 cases passed): Estimate 384 → Sales Order 386 and Sales Order 386 → Invoice 385 transforms open and save; new Sales Order 386 and new Invoice 385 are rejected; Make Copy of a 386 and of a 385 is rejected; normal forms unchanged. Not established by the test: whether `beforeLoad` read `createdfrom` directly or took the `transform` parameter fallback (check the `assertSpecialOrigin` log), and whether Make Copy stops at load or at save.

### 2.14 Special Quotations: transform only when approved (Slice 8)
RN-09 (amended by the requester, 2026-12-05). A special Estimate 384 or Sales Order 386 can be transformed to its special target only when approved. Delete, void (Anular) and Cancel Order are not restricted by this system.

| Pending special source | Blocked target | Control | Error |
|---|---|---|---|
| Estimate 384 | Sales Order 386 | VIEW removes `createsalesord` (`hideSpecialPendingTransformButtons`); `assertSpecialOrigin` (`beforeLoad` and `beforeSubmit` CREATE) rejects a URL transform | `ERR_ESPECIAL_ORIGEN_PENDIENTE` |
| Sales Order 386 | Invoice 385 | `assertSpecialOrigin`; no button change (NetSuite shows no billing button while pending — inference) | `ERR_ESPECIAL_ORIGEN_PENDIENTE` |

Source approval (`readSourcePending`, one extra lookup only when the source is otherwise valid): Estimate → `custbody_sads_se_approval_status` vs the `Aprobada` list id (empty or unresolved = pending; lookup failure fails closed as `ERR_ESPECIAL_ORIGEN_NO_VERIFICADO`); Sales Order → `statusref` = `pendingApproval`; a failed Sales Order lookup is only logged and allowed (inference: NetSuite does not bill a Sales Order pending approval). Pure rule: `SE_Origin_Rules.js` reason `source_pending`.

Scope limits (requester decisions, 2026-12-05): only special targets are checked; a Cash Sale or a normal-form Invoice/Sales Order created by URL from a pending special record is not blocked (the special Estimate hides `createcashsale` and `createinvoice`). UI only (RN-12): CSV, web services and scripts are not covered.

Account test (2026-12-05, 7/7 cases passed): pending Estimate 384 hides `createsalesord`; URL transform of the pending Estimate to a Sales Order is rejected; approved Estimate → Sales Order 386 works; URL Invoice of a pending Sales Order 386 is rejected; approved Sales Order → Invoice 385 works; delete/void/cancel of pending special records behave natively; normal forms unchanged. Not established by the test: whether the pending Sales Order → Invoice rejection came from `assertSpecialOrigin` (`statusref`) or from NetSuite itself (check the `readSourcePending` log).

---

## 3. Formulas

### 3.1 Margin (`CM_Margin_System_Core.validateMarginRule`)
```text
costo           = precioBase * (100 - margenEstandar) / 100
margenAplicado  = margenEstandar - margenEstandar * descMargenSolicitado
precioFinal     = round2( costo * 100 / (100 - margenAplicado) )
```
- `margenEstandar` and `margenAplicado` are `0–100`. Discount and limits are decimals.
- `margenAplicado <= 0` throws `MATH_DIV_BY_ZERO_PREVENTION`.
- Invalid result returns `{ isValid: false, errorMessage, appliedMargin: 0, finalPrice: precioBase }` and writes `log.audit`.

### 3.2 Surcharge (`CM_Surcharge_System_Core.calculateSurcharge`)
```text
ratio = quantity / largoArticulo            (largoArticulo = custcol_sang_hidden_item_largo)
factor: ratio < 0.20 -> rango1 (default 0.20)
        ratio < 0.40 -> rango2 (default 0.15)
        ratio < 0.60 -> rango3 (default 0.10)
        ratio >= 0.60 -> rango4 (default 0.05)
surcharge = precioBase * factor; if 0 < surcharge < 15 then surcharge = 15 (MXN)
```

### 3.3 Line totals (`CS_Margin_System.evaluateLineRules`, `processLineRecalculation`) and consistency (`CM_Margin_System_Core.isLineAmountConsistent`)
```text
amount    = round2( precioFinal * quantity + surcharge )   # surcharge charged once per line (via computeCutSurcharge)
rate      = round2( amount / quantity )
price     = -1 (Custom)
tolerance = max(0.01, 0.01 * quantity)
consistent iff |amount - rate * quantity| <= tolerance
```
If discount and surcharge are both `0` and the line is Custom, `evaluateLineRules` returns the line to `price = 1`, `rate = custcol_precio_sin_margen`.

### 3.4 Unit conventions
| Value | Scale at read time |
|---|---|
| PERCENT field via `getValue` / `getCurrentSublistValue` | `0–100` |
| PERCENT field via `search.lookupFields` + `parseFloat` | `0–100` |
| `custrecord_sang_sc_rango1..4` (FLOAT) | `0–100`, divided by 100 in UE before JSON injection |
| `custcol_margen_estandar`, `custcol_margen_aplicado` (FLOAT) | `0–100` |

---

## 4. Script reference

### 4.1 `UE_Margin_System_Keeper.js` — User Event 2.1
Imports: `N/search`, `N/runtime`, `N/error`, `N/record`, `N/url`, `N/ui/serverWidget`, `./CM_Margin_System_Core`, `./CM_Nonzero_Sale_Rules`, `./Sistema_cotizaciones_especiales/domain/SE_Approval_Rules`, `./Sistema_cotizaciones_especiales/infrastructure/SE_Approval_Gateway`, `./Sistema_cotizaciones_especiales/domain/SE_Origin_Rules`, `./Form_Rule_Exemptions/domain/FRE_Form_Exemption_Rules`.

| Entry / function | Trigger | Behavior | Governance (approx.) |
|---|---|---|---|
| `beforeLoad` | CREATE / EDIT | First calls `lockInvoiceItemColumns` for sourced Invoices; on CREATE injects user limit and surcharge JSON and calls `carryOverMarginState` | 1 employee + 1 surcharge lookup on CREATE; source-type lookup and `record.load` on supported transforms; lock adds 1 source lookup for UI Invoices with `createdfrom` |
| `lockInvoiceItemColumns` | `beforeLoad` CREATE / EDIT, Invoice, UI context | Sales Order source → `INVOICE_LOCKED_ITEM_COLUMNS` set to `DISABLED` and hidden flag `custpage_alm_inv_line_lock` added (§2.7); runs before the margin injections | 1 lookup when the Invoice has `createdfrom` |
| `isSalesOrderSourcedInvoice` | helper | Invoice + `createdfrom` + `lookupFields` `recordtype` = `salesorder`; fails closed on lookup error; shared by `beforeLoad` and `beforeSubmit` | 1 lookup |
| `assertInvoiceLinesUnchanged` | `beforeSubmit` EDIT, UI context | Blocks the save (`ERR_FACTURA_LINEAS_BLOQUEADAS`) when a Sales-Order-created Invoice has added, removed or changed item lines vs `oldRecord` (§2.7) | 1 lookup (+ 0 loads) |
| `carryOverMarginState` | CREATE with `createdfrom` of type `estimate`/`salesorder` | Copies header `custbody_cust_serv_lvl`, `custbody_curr_cust_discount_limit`, `custbody_customer_level_service_rec`, `custbody_freigth_service_terms` and line `custcol_precio_sin_margen`, `custcol_mergn_desc_solicitado`, `custcol_margen_aplicado`, `custcol_sang_monto_sobrecargo_apli`, `custcol_drt_sobre_cargo` by line index | included above |
| `hideEstimateOnlyButtons` | VIEW, estimate only, non-special forms | §2.5 | 0 |
| `resolveSpecialForm` | `beforeLoad` and `beforeSubmit`, after the Invoice lock | Special Quotations classification by `customform` with `cf`, flag and VIEW lookup fallbacks (§2.8); special → early return | 0; 1 lookup only on VIEW when `customform` and the flag are empty |
| `hideSpecialEstimateButtons` | VIEW, special Estimate | Removes `createcashsale`, `createinvoice`; keeps `createsalesord` (§2.8) | 0 |
| `syncSpecialFlag` | `beforeSubmit` | Writes `custbody_sads_is_special_frm` to match the classification; never blocks | 0 |
| `isRuleExemptForm` | `beforeSubmit` CREATE / EDIT, after `assertInvoiceLinesUnchanged` | FRE-01: reads `custscript_alm_ue_exempt_forms` and compares `newRecord` `customform` (verified on CREATE and EDIT); malformed list, unreadable parameter or empty form → `false` (`[CM_ERROR]`) | 0 |
| `assertNonzeroSale` | `beforeSubmit` CREATE / EDIT, UI context, all forms except exempt forms (FRE-01) | Blocks zero-value sellable lines and zero `subtotal`/`total` (`ERR_VENTA_MONTO_CERO`, §2.10); runs before the special-form early return | 0 |
| `assertSpecialFormCustomerAllowed` | `beforeSubmit`, special forms | Blocks subsidiary customers (`ERR_COTIZACION_ESPECIAL_SUBSIDIARIA`; fail closed `ERR_COTIZACION_ESPECIAL_CLIENTE_NO_VERIFICADO`) | 1 lookup |
| `applySpecialApprovalState` | `beforeSubmit` CREATE / EDIT, UI context, special Estimate/Sales Order | Estimate → `Pendiente`; Sales Order → `orderstatus` `A`, or `ERR_OV_ESPECIAL_NO_EDITABLE` past `B` (§2.11) | 1 list search per execution (Estimate) |
| `assertSpecialOrigin` | `beforeLoad` and `beforeSubmit` CREATE, special Sales Order/Invoice, UI | Source must be a special Estimate (SO) / special Sales Order (Invoice); `ERR_ESPECIAL_ORIGEN_INVALIDO`, fail closed `ERR_ESPECIAL_ORIGEN_NO_VERIFICADO` (§2.13); pending source `ERR_ESPECIAL_ORIGEN_PENDIENTE` via `readSourcePending` (§2.14) | 1 lookup + 1 when the source is valid (+ 1 list search for an Estimate source) |
| `hideSpecialPendingTransformButtons` | `beforeLoad` VIEW, special Estimate, UI | Pending → removes `createsalesord` (§2.14) | 1 list search per execution |
| `applySpecialApprovalButtons` | `beforeLoad` VIEW, special Estimate/Sales Order, UI | Removes native `approve` on the Sales Order; adds `Aprobar` for pending records and authorized users (§2.12) | 1 list search (Estimate) or 0–1 lookup (Sales Order) + company preferences load |
| `assertNoNativeSpecialApproval` | `beforeSubmit` APPROVE, Sales Order, UI | Special form → `ERR_OV_ESPECIAL_APROBACION_NATIVA` (§2.12) | 0–1 lookup |
| `handleSpecialInlineEdit` | `beforeSubmit` XEDIT, UI context | Special form from `oldRecord`; calls `applySpecialApprovalState`; the rest of `beforeSubmit` is skipped on XEDIT | 0–1 |
| `beforeSubmit` | CREATE / EDIT | First `assertInvoiceLinesUnchanged` (outside the `try/catch`); then customer lookup (limit + intercompany flag); validates `core.isLineAmountConsistent` per priced line (subsidiary included; skipped on exempt forms, FRE-01); skips margin hierarchy if subsidiary, otherwise inline hierarchy validation per line | 1 lookup |

Errors thrown: `ERR_FACTURA_LINEAS_BLOQUEADAS` (Invoice line lock, EDIT), `ERR_VENTA_MONTO_CERO` (nonzero-sale rule, all forms), `ERR_COTIZACION_ESPECIAL_SUBSIDIARIA` and `ERR_COTIZACION_ESPECIAL_CLIENTE_NO_VERIFICADO` and `ERR_OV_ESPECIAL_NO_EDITABLE`, `ERR_OV_ESPECIAL_APROBACION_NATIVA`, `ERR_ESPECIAL_ORIGEN_INVALIDO`, `ERR_ESPECIAL_ORIGEN_NO_VERIFICADO` and `ERR_ESPECIAL_ORIGEN_PENDIENTE` (special forms), `ERR_INCONSISTENCIA_TARIFA_SUBTOTAL`, `ERR_CAPACIDAD_ARTICULO_EXCEDIDA`, `ERR_LIMITE_CLIENTE_EXCEDIDO`, `ERR_LIMITE_USUARIO_EXCEDIDO`; any other exception is wrapped as `ERR_SISTEMA_MARGENES`.

### 4.2 `CS_Margin_System.js` — Client Script 2.1
Imports: `N/ui/dialog`, `N/search`, `N/runtime`, `./CM_Margin_System_Core`, `./CM_Surcharge_System_Core`, `./CM_Nonzero_Sale_Rules`, `./Form_Rule_Exemptions/domain/FRE_Form_Exemption_Rules`. Entry points: `pageInit`, `fieldChanged`, `postSourcing`, `validateLine`, `validateInsert`, `validateDelete`, `saveRecord`.

`globalState`: `limiteCliente`, `limiteUsuario`, `reduccionServicioActual`, `nivelesEnvio {noEnvio, envioHoy, envioDias}`, `isRecalculating`, `terminoEntregaAnterior`, `configSobrecargos`, `esSubsidiaria`, `isLoadingCustomer`.

| Function | Trigger | Behavior |
|---|---|---|
| `pageInit` | load | First `installCopyPreviousBlock` (§2.7); then checks required body fields; loads limits, term and surcharge JSON; calls `handleCustomerChange` if `entity` set |
| `fieldChanged` | `entity` | `handleCustomerChange` |
| `fieldChanged` | `custbody_freigth_service_terms` | `handleTermsChange` |
| `fieldChanged` | line `custcol_mergn_desc_solicitado`, `price`, `quantity`, `custcol_drt_sobre_cargo` | `evaluateLineRules` |
| `postSourcing` | line `item` / `units` | Subsidiary: force price level param. Else: toggle surcharge flag, force `price = 1` (or backup + evaluate if already `1`) |
| `postSourcing` | line `price` = `1` | `backupBasePrice` then `evaluateLineRules` |
| `backupBasePrice` | helper | Clears discount and applied margin; `rate` → `custcol_precio_sin_margen` |
| `validateInsert` / `validateDelete` | `item` sublist Insert / Remove | When hidden flag `custpage_alm_inv_line_lock` is set (Sales-Order-created Invoice): alert and `false` (action cancelled); otherwise `true` (§2.7) |
| `installCopyPreviousBlock` | `pageInit` (first, before the required-field check) | When the flag is set: capture-phase `click` listener on `document` cancels clicks on `#item_copy` with an alert; unsupported DOM hook (§2.7) |
| `saveRecord` | Save, every form (no special-form guard) | Skipped on exempt forms (`isRuleExemptForm`, FRE-01). Otherwise alert and cancel when a committed sellable line has `rate` or `amount` at 0.00 (§2.10); lines only; fails open |
| `validateLine` | line commit | Blocks when `isLineAmountConsistent` fails (all priced lines; skipped on exempt forms, FRE-01) or when `validateMarginRule` fails (non-subsidiary with discount > 0) |
| `handleCustomerChange` | helper | Promise chain: customer → service-level record; sets `custbody_curr_cust_discount_limit`, `custbody_customer_level_service_rec`, `globalState` |
| `handleTermsChange` | Freight-term change | §2.2; can trigger programmatic line recalculation even when UE displays Invoice columns as `DISABLED` |
| `convertLinesForCustomerType` | Customer-type change | Converts existing lines to the appropriate price level; this programmatic path is not blocked by the UE's `DISABLED` display type (§2.7) |
| `computeCutSurcharge` | helper | Single-source cutting surcharge evaluation for the selected line; used by `evaluateLineRules` and `processLineRecalculation` |
| `processLineRecalculation` | helper | Caps discount, recomputes surcharge (`computeCutSurcharge`), `amount`, `rate`, margin fields, and commits lines; the UE's `DISABLED` display type does not block this programmatic Client Script path (§2.7) |
| `evaluateLineRules` | helper | §3.3 |
| `getSubsidiaryPriceLevel` | helper | Reads `custscript_alm_price_lvl_subsidiaria`, default `6` |
| `getExemptFormIds` / `isRuleExemptForm` | helper | FRE-01: reads `custscript_alm_cs_exempt_forms` once per page (malformed → `[CM_ERROR]`, no form exempt); compares `customform`; fails closed (`false`). Read only by `saveRecord` and the consistency check of `validateLine` |

Design notes (moved from the deleted release notes `sistema_margenes/*.md` on 2026-12-07; each item checked against the code that day):

| Note | Status |
|---|---|
| `handleCustomerChange` disables `custbody_freigth_service_terms` while the customer lookup promise runs and re-enables it on resolve or reject, so the user cannot change the term before the limits load | Verified in code |
| `processLineRecalculation` reads each line with `getSublistValue` and runs `selectLine` → `commitLine` only for lines whose discount exceeds the new limit | Verified in code |
| The freight-term rollback after a rejected confirmation runs inside `setTimeout(…, 0)`; the original reason was a UI "ghost" value when the rollback ran synchronously | Code verified; reason reported, not re-tested |
| Risk: on very large transactions (original estimate: more than 300 item lines needing recalculation) the commit loop can freeze the browser; the suggested remedy was moving heavy recalculation to the User Event | Inference from the original notes; not measured |

Discarded from the release notes: field IDs that do not exist (`custcol_margen_desc_solicitado`, `custbody_hidden_serv_lvl_reduction`), the file name `CM_CS_Margin_System.js`, a `SuiteScripts/Modules` path, the claim that the core catches its own exceptions (no `try/catch` in `CM_Margin_System_Core.js`) and the claim that the UE re-reads the user limit on save (it reads the record field; AGENTS §6).

### 4.3 `CM_Margin_System_Core.js` — Custom Module 2.1
Imports: `N/error`, `N/log`. Exports `validateMarginRule(params)`, `isSubsidiaryCustomer(customerData)` (truthy `custentity_alm_check_intercompania`), `isSpecialQuotationForm({ recordType, formId })` (Slice 3 signal; accepts string, number or lookup `[{ value }]`), `getSpecialQuotationFormId(recordType)`, `normalizeFormId(formId)`, the constant `SPECIAL_FORM_FLAG_FIELD` (§2.8), and `isLineAmountConsistent({ rate, amount, quantity })`. 0 governance. `validateMarginRule` rounds `precioFinal` with `Math.round((x + Number.EPSILON) * 100) / 100` so currency fields accept the value.

### 4.4 `CM_Surcharge_System_Core.js` — Custom Module 2.1
No imports. Exports `calculateSurcharge(params)`. 0 governance.

### 4.5 `sads_fama_logger.js` — shared Custom Module 2.1
Path: `src/FileCabinet/SuiteScripts/Facturama_Integration/lib/sads_fama_logger.js`. Imports `N/record`, `N/log`, and `N/file`; exports `forModule(label)` and `recordTypeLabelFor(nsRecordType)`.

`forModule` returns `debug`, `error`, and `success` methods that write to `customrecord_sads_fama_logger`. The module label must match both `customlist_sads_fama_module_type` and the closed `MODULE_LABELS` allowlist; an unknown label silently falls back to `Custom Module`. Messages longer than 3,900 characters overflow to a File Cabinet file in folder `-15`, attached to the custom log record. Logger failures fall back to native `N/log`.

`Facturama_Integration` is outside the current `sistema_margenes/*` File Cabinet deploy path. Add/verify an explicit deploy path for this module before relying on it in account deployments. The `Módulo de Cotizaciones Especiales` category is not present in the local list or Logger allowlist; Special Quotations Slice 9 (Logger integration) was dismissed by the requester (2026-12-05). Verified 2026-12-07: no project script imports this module; it is kept only for a future slice that adopts it.

### 4.6 `drt_ci_costo_venta_cs.js` — legacy Client Script 2.x (third party)
Imports `N/runtime`, `N/search`, `N/ui/message`, `N/ui/dialog`. Entry points `validateLine`, `fieldChanged`, `postSourcing`. Uses `custcol_drt_rate_backup`, `custcol_drt_rate_block`, `custcol_pfpdescuento_`, `custcol_drt_descuento_maximo_art`, `custentity_drt_descuento_maxio`, `custentity_drt_modificacion_importe`. Contains 3 `debugger;` statements. Conflicted with the margin system (see `Margin_System_Diagnostic_Report.md`); its deployments were deleted in production. The script record XML was removed from the project (2026-12); the file stays in the repo, out of deploy scope.

### 4.7 Special Quotations line pricing (Slice 4) — `Sistema_cotizaciones_especiales/`
| File | Type | Role |
|---|---|---|
| `entrypoints/CS_Special_Estimates_Line_Pricing.js` | Client Script 2.1, entry point `postSourcing` only | Special-form guard (`core.isSpecialQuotationForm`), then `price = -1`, `rate = 0`, derived totals to `0` if still nonzero (§2.9) |
| `domain/SE_Line_Pricing_Rules.js` | Custom Module 2.1, no `N/*` | `shouldInitializeLine`, `isNonZeroAmount`, constants `CUSTOM_PRICE_LEVEL`, `INITIAL_RATE`, `SUPPORTED_RECORD_TYPES`, `EXCLUDED_ITEM_TYPES` |

Imports `../../CM_Margin_System_Core` (read-only reuse). 0 governance.

Approval (Slice 7.1/7.2, §2.11, §2.12):

| File | Type | Role |
|---|---|---|
| `entrypoints/SL_Special_Estimates_Approval.js` | Suitelet 2.1 (`customscript_sl_se_approval`) | GET confirmation, POST approval; full server re-check on both |
| `domain/SE_Approval_Rules.js` | Custom Module 2.1, no `N/*` | Save-state rules (7.1), `parseApproverIds`, `canApprove`, `isPendingApproval`, `approvedStateFor`, constants `APPROVERS_PARAMETER`, `APPROVAL_SUITELET` |
| `domain/SE_Origin_Rules.js` | Custom Module 2.1, no `N/*` | Slice 7.3 origin rule: `REQUIRED_SOURCE_TYPE`, `requiresOrigin`, `decideOrigin` (Slice 8 reason `source_pending`), `buildOriginMessage` (§2.13, §2.14) |
| `infrastructure/SE_Approval_Gateway.js` | Custom Module 2.1 (`N/search`, `N/runtime`, `N/config`) | `readApproverParameter`, `evaluateCurrentUser`, `resolveEstimateStatusId`; every read fails closed |

### 4.8 `CM_Nonzero_Sale_Rules.js` — Custom Module 2.1
No imports. Exports `SUPPORTED_RECORD_TYPES`, `SELLABLE_ITEM_TYPES`, `HEADER_TOTAL_FIELDS`, `isZeroAmount`, `isSupportedRecordType`, `isSellableItemType`, `findZeroValueLines(lines)` (1-based `line`), `findZeroHeaderTotals(totals)` (empty values skipped) and `buildZeroSaleMessage({ lines, headerFields })` (Spanish message). Used by UE `assertNonzeroSale` and CS `saveRecord` (§2.10). 0 governance.

### 4.9 Convention for new User Event scripts (automations, hybrid)
- File: `sistema_margenes/<Capability>/entrypoints/UE_<Name>.js`; rules in `domain/` (no `N/*`), NetSuite reads and writes in `infrastructure/` (§1.3).
- Object: `src/Objects/Scripts/customscript_ue_<name>.xml`; list it in §5.1 with deployments and parameters.
- Order: several User Events on the same record run in the order set in Scripted Records. Document where the new script sits relative to `customscriptue_margin_system_keeper`, whose `beforeSubmit` guards (Invoice lock, nonzero sale, special origin and approval) must keep running first.
- Context: state which execution contexts the script handles (UI only or also CSV, web services, scripts) and whether each read fails open or closed.
- Governance: record the approximate units per entry point, as in §4.1.

### 4.10 `Form_Rule_Exemptions/domain/FRE_Form_Exemption_Rules.js` — Custom Module 2.1
No imports. Exports `CS_PARAMETER` (`custscript_alm_cs_exempt_forms`), `UE_PARAMETER` (`custscript_alm_ue_exempt_forms`), `EXEMPTED_RULES`, `parseExemptFormIds(raw)` (strict JSON array of form IDs as digit strings or positive integers; empty = `[]`; any invalid entry invalidates the whole list, so no form is exempt) and `isExemptForm(ids, formId)` (string, number or `[{ value }]`). 0 governance. Used by CS `getExemptFormIds`/`isRuleExemptForm` (`saveRecord`, `validateLine`) and UE `isRuleExemptForm` (`beforeSubmit`).

---

## 5. Object catalog

### 5.1 Script objects (`src/Objects/Scripts/`, `src/Objects/Terceros/`)
| Script ID | Type | Deployments (record) | Notes |
|---|---|---|---|
| `customscriptue_margin_system_keeper` | usereventscript | `customdeploy_ue_margyn_system_keeper` (ESTIMATE), `_so`, `_inv`, `_cs` | `runasrole=ADMINISTRATOR`, `allroles=T`; the `_inv` deployment also applies the general UI-only Invoice item-line lock (§2.7). Param `custscript_alm_ue_exempt_forms` (TEXT, COMPANY, empty; FRE-01 JSON array of exempt form IDs) |
| `customscriptcs_margin_system` | clientscript | `customdeploy_cs_margyn_system` (ESTIMATE), `_so`, `_inv`, `_cs` | Params `custscript_alm_price_lvl_subsidiaria` (INTEGER, COMPANY, default `6`), `custscript_alm_cs_exempt_forms` (TEXT, COMPANY, empty; FRE-01 JSON array of exempt form IDs) |
| `customscript_cs_special_est_pricing` | clientscript | `customdeploy_cs_se_pricing_est` (ESTIMATE), `customdeploy_cs_se_pricing_so` (SALESORDER) | Slice 4 (§2.9); execution context `USERINTERFACE`; acts only on forms 384/386; must stay within the first 10 client scripts in Scripted Records |
| `customscript_sl_se_approval` | suitelet | `customdeploy_sl_se_approval` | Slice 7.2 (§2.12); `runasrole=ADMINISTRATOR`, `allroles=T` (authorization in code); param `custscript_sads_se_approvers` (TEXT, Company, default `["1828"]`) |
| `customscript_drt_ci_costo_venta_cs` | clientscript (legacy) | None (former `customdeploy_drt_ci_costo_venta_cs`, `_in_cs`, `_cs_cs`, `_es_cs` deleted) | Script record XML removed from the project (2026-12); the record remains in the account. Its `.js` stays in the repo, out of deploy scope |

### 5.2 Custom records and lists
| ID | Fields | Notes |
|---|---|---|
| `customrecord_margin_system_lvl_service` | `custrecord_client_serv_lvl` (customer), `custrecord_serv_lvl_noenvio`, `custrecord_serv_lvl_enviohoy`, `custrecord_serv_lvl_enviodias` (PERCENT) | Freight penalty per customer |
| `customrecord_sang_conf_sobrecargos` | `custrecord_sang_sc_rango1..4` (FLOAT `0–100`) | Record ID `1` is hard-coded in UE |
| `customrecord_sang_clasificacion_clientes` | `custrecord_sang_categoria_clasi_cli` (→ `customlist_sang_list_clasifi_client`), `custrecord_sang_porcent_desc_cat` (PERCENT) | Feeds `custentity_maxdiscount_margin_percent` by sourcing |
| `customlist_freigth_level_service` | `1` HOY, `2` SIN ENVIO, `3` 3 DIAS | |
| `customrecord_sads_fama_logger` | `custrecord_sads_fama_log_title` (TEXT), `custrecord_sads_fama_log_message` (CLOBTEXT), `custrecord_sads_fama_log_message_2` and `custrecord_sads_fama_log_message_3` (TEXTAREA), `custrecord_sads_fama_log_type` (SELECT), `custrecord_sads_fama_log_module` (SELECT), `custrecord_sads_fama_log_rec_type` (SELECT) | Shared SADS Logger record; SELECT fields source the lists below |
| `customlist_sads_fama_log_type` | `Debug`, `Error`, `Exito` | Logger classification |
| `customlist_sads_fama_module_type` | `Módulo de Cancelación`, `Módulo de Factura Global`, `Módulo de Complemento de Pago`, `Módulo de Complemento Carta Porte`, `Módulo del PlugIn Connector`, `Custom Module` | Must stay aligned with the Logger `MODULE_LABELS` allowlist; no special-quotations category (Slice 9 dismissed) |
| `customlist_sads_se_approval_status` | `Pendiente` (`val_sads_se_pending`), `Aprobada` (`val_sads_se_approved`) | Special Estimate approval state (§2.11); values matched by name in UE |
| `customlist_sads_fama_record_type` | `Factura`, `Venta al Contado`, `Nota de Crédito`, `Pago de Cliente`, `Comprobante de Traslado`, `Remolque Carta Porte`, `Configuración PAC`, `Reembolso de Venta de Contado`, `Otro Registro Custom` | Logger record-type labels |

### 5.3 Entity fields
| ID | Applies to | Type | Notes |
|---|---|---|---|
| `custentity_user_margin_limit` | Employee | PERCENT, LOCKED | User authority |
| `custentity_maxdiscount_margin_percent` | Customer | PERCENT | Sourced from classification via `custentity_sang_clasi_cliente_ventas` |
| `custentity_custrec_service_level` | Customer | SELECT → `customrecord_margin_system_lvl_service` | |
| `custentity_alm_check_intercompania` | Customer, Vendor | CHECKBOX | Intercompany flag |

### 5.4 Item fields
| ID | Type | Used by scripts |
|---|---|---|
| `custitem_maxdiscount_margin_percent` | PERCENT | Via `custcol_maxdiscount_margin_percent` |
| `custitem_min_margin_value` | FLOAT | Via `custcol_margen_minimo_item` (not read by scripts) |
| `custitem_alm_preciofinal_cargos` | CURRENCY | No |

### 5.5 Transaction body fields
| ID | Type / display | Written by |
|---|---|---|
| `custbody_curr_user_discount_limit` | PERCENT, LOCKED, sources sales rep `custentity_user_margin_limit` | UE `beforeLoad` CREATE (current user) |
| `custbody_curr_cust_discount_limit` | PERCENT, LOCKED | CS `handleCustomerChange` |
| `custbody_cust_serv_lvl` | PERCENT, LOCKED | CS `handleTermsChange` / `processLineRecalculation` |
| `custbody_customer_level_service_rec` | TEXT, LOCKED | CS `handleCustomerChange` |
| `custbody_sang_hidden_surcharge_config` | TEXTAREA, HIDDEN | UE `beforeLoad` CREATE |
| `custbody_freigth_service_terms` | SELECT → `customlist_freigth_level_service`, mandatory | User |
| `custbody_sads_se_approval_status` | SELECT → `customlist_sads_se_approval_status`, `LOCKED`, stored, `bodysale`; SDF `src/Objects/Custom Fields/Custbody/custbody_sads_se_approval_status.xml` | Written by UE `applySpecialApprovalState` on special Estimates; empty = pending (§2.11); must be on form 384 |
| `custbody_sads_is_special_frm` | CHECKBOX, `STATICTEXT`, default unchecked, stored, `bodysale`; SDF `src/Objects/Custom Fields/Custbody/custbody_sads_is_special_frm.xml` | UE `beforeSubmit` `syncSpecialFlag` from `customform`; read only by UE `beforeLoad` VIEW (§2.8) |
| `custpage_alm_inv_line_lock` | CHECKBOX, HIDDEN; runtime-only field added with `form.addField` (not an SDF object, not stored) | UE `beforeLoad` (`lockInvoiceItemColumns`), read by CS (§2.7) |

### 5.6 Transaction line fields
| ID | Type / display | Source / writer |
|---|---|---|
| `custcol_mergn_desc_solicitado` | PERCENT | User |
| `custcol_precio_sin_margen` | CURRENCY, LOCKED | CS `backupBasePrice`, UE carry-over (no XML sourcing) |
| `custcol_maxdiscount_margin_percent` | PERCENT, LOCKED | Sourced `custitem_maxdiscount_margin_percent` |
| `custcol_margen_estandar` | FLOAT, LOCKED | Sourced `custitem_drt_ci_margen_para_venta` |
| `custcol_margen_minimo_item` | FLOAT, LOCKED | Sourced `custitem_min_margin_value` |
| `custcol_margen_aplicado` | FLOAT, LOCKED | CS |
| `custcol_sang_item_solicitar_corte` | CHECKBOX, LOCKED | Sourced `custitem_drt_nc_solicitar_corte` |
| `custcol_sang_hidden_item_largo` | FLOAT, HIDDEN | Sourced `custitem_drt_cp_largo` |
| `custcol_sang_monto_sobrecargo_apli` | CURRENCY, LOCKED | CS |
| `custcol_pfpdescuento_` | PERCENT | Legacy script only |

### 5.7 Third-party objects (`src/Objects/Terceros/`, read-only)
`custcol_drt_sobre_cargo` (CHECKBOX, surcharge toggle), `custcol_drt_unidad_stock` (SELECT, sourced stock unit), `custcol_drt_rate_backup`, `custcol_drt_rate_block`, `custcol_drt_descuento_maximo_art`, `custentity_drt_descuento_maxio`, `custentity_drt_modificacion_importe`, `custentitydrt_descuieno_maxcustomoe`, `custitem_drt_ci_margen_para_venta`, `custitem_drt_cp_largo`, `custitem_drt_nc_solicitar_corte`. The legacy script record `customscript_drt_ci_costo_venta_cs` was removed from the project on 2026-12; the record remains in the account.

Manifest dependencies not in the repo: `customlist_sang_list_clasifi_client` (+ values), `custentity_sang_clasi_cliente_ventas`, `customrecord_pfp_fammargenes_.custrecord_drt_ci_m_margen`, `custitem_pfp_fammargenes_`, `custitem_drt_descuento_maximo`.

### 5.8 Account-managed transaction forms (not represented by SDF form XML)
| Transaction | Form name | Internal ID | Status |
|---|---|---:|---|
| Estimate | `PFP - Cotizacion Especial` | `384` | Supplied by requester; live account configuration not independently queried |
| Sales Order | `ALMETAL - Orden de venta Especial` | `386` | Supplied by requester; live account configuration not independently queried |
| Invoice | `ALMETAL - Factura de venta Especial` | `385` | Supplied by requester; live account configuration not independently queried |

---

## 6. Master data and role prerequisites
- Every sales employee has `custentity_user_margin_limit`; empty means any discount is rejected.
- Customers have `custentity_maxdiscount_margin_percent` (via classification) and `custentity_custrec_service_level`.
- `customrecord_sang_conf_sobrecargos` record ID `1` exists with the four tiers.
- Intercompany customers have `custentity_alm_check_intercompania` = T, and price level ID `6` (or the parameter value) has prices.
- Account feature Multiple Prices enabled; forms expose Price Level and Rate on the item sublist.
- Client-side lookups run with the user's role: the role needs read access to customer custom fields and `customrecord_margin_system_lvl_service`.
- Transaction forms include all margin body and line fields; otherwise `pageInit` logs `[CM_WARN]` and the CS does nothing on load (the Invoice Copy Previous block still installs, because it runs first).
- Special Quotations forms (§2.8): account configuration keeps transforms on the same form family (Estimate 384 → Sales Order 386 → Invoice 385; normal → normal), and the form field is inline and not editable. The freight-term field is not on the special forms. If this configuration changes, the special rules stop applying to the transformed record (Slice 6).
- Normal Invoice form: the freight-term field is locked manually by the requester so the margin Client Script cannot re-price lines of a locked Invoice (closes K6).
- Invoice line lock (§2.7): the UE deployment on Invoice runs as ADMINISTRATOR, so the source-type lookup does not depend on the user's role. Item columns that are not on a form are skipped silently; `grossamt` and `tax1amt` IDs were confirmed by the requester.

---

## 7. Deployment
```bash
suitecloud project:validate
```
```bash
suitecloud project:deploy
```
```bash
suitecloud file:upload --paths "/SuiteScripts/sistema_margenes/CS_Margin_System.js"
```
- Deploy target: `Almetal_PRD_Admin` (`project.json` `defaultAuthId`; production). Prefer a sandbox auth ID for tests.
- The `.md` release notes formerly in `sistema_margenes/` were removed from the repository on 2026-12-07 (content moved to §4.2). Earlier deploys uploaded them; a deploy does not delete files, so they remain in the File Cabinet until deleted manually. No script loads them.
- Keep documentation out of `src/`: everything under `sistema_margenes/*` is uploaded on deploy.

---

## 8. Known issues and history

### 8.1 Open issues (from code reading; confirm in sandbox)
| ID | Issue | Location |
|---|---|---|
| K1 | Rules B/C in `beforeSubmit` compare a decimal discount with `0–100` limits; they only block when the limit is `0`. | `UE_Margin_System_Keeper.js` |
| K2 | Changing to a subsidiary customer does not re-price existing lines. | `CS_Margin_System.js` `handleCustomerChange` |
| K3 | `custcol_margen_estandar = 0` with a discount or surcharge throws `MATH_DIV_BY_ZERO_PREVENTION`. | `CM_Margin_System_Core.js` |
| K5 | Configured tier `0` falls back to the default factor. | `CM_Surcharge_System_Core.js` |

### 8.2 History
| Date | Change |
|---|---|
| — | Surcharge v1 and validations; edit-mode state rebuild; amount fix (surcharge charged once per line) |
| 2026-11-24 | Intercompany support (`custentity_alm_check_intercompania`, price level param) — `planes/Soporte_Intercompania/2026-11-24_soporte_intercompania_plan_v2.md` |
| 2026-11-24 | Legacy partner deployments deactivated, later deleted, in production to fix Aceros de Guasave line-commit revert — `Margin_System_Diagnostic_Report.md` |
| 2026-11-28 | Legacy deployment block removed from `customscript_drt_ci_costo_venta_cs.xml`; `node_modules/` added to `.gitignore` |
| 2026-12-01 | `project:validate` green again (95/95): 8 `<audsubsidiary>` `[ACCOUNT_SPECIFIC_VALUE]` placeholders cleared; legacy script record XML removed from the project (record untouched in the account); docs aligned to auth `Almetal-PR-Saul` |
| 2026-12-01 | Rate/amount line consistency validation + K4 fix across 3 slices: (1/3 `2829053`) `core.isLineAmountConsistent` + CS `validateLine` guard; (2/3 `efc47f4`) `computeCutSurcharge` helper and `processLineRecalculation` setting `amount` + surcharge (closes K4); (3/3 `952aec8`) UE `beforeSubmit` guard (`ERR_INCONSISTENCIA_TARIFA_SUBTOTAL`, covers subsidiary lines) — `planes/Consistencia_rate_amount/2026-12-01_rate_amount_consistency_slice_1..3_of_3.md` |
| 2026-12-01 | Special Quotations System plan v3 and 9-slice index; Slice 2 detailed plan — `planes/Cotizaciones_especiales/` |
| 2026-12-02 | Special Quotations slice 2/9: general Invoice item-line lock for Sales-Order-created Invoices (UE `beforeLoad` `DISABLED` columns + hidden flag, UE `beforeSubmit` `assertInvoiceLinesUnchanged`, CS Insert/Remove/Copy Previous blocks); opens K6 — §2.7, `planes/Cotizaciones_especiales/2026-12-01_sales_invoice_line_lock_slice_plan.md` |
| 2026-12-02 | Special Quotations slice 3/9: margin system bypass on special forms 384/385/386 by `customform` (CS early returns; UE `beforeLoad`/`beforeSubmit` guards after the Invoice lock; VIEW fallbacks: script-written flag `custbody_sads_is_special_frm`, default unchecked, and `customform` lookup); special Estimate VIEW keeps only `createsalesord`; subsidiary customers blocked (`ERR_COTIZACION_ESPECIAL_SUBSIDIARIA`); closes K6 on special forms; account-tested on Estimate 384 and normal form 108 (lookup fallback, 386 and 385 not tested) — §2.8 |
| 2026-12-02 | Special Quotations slice 4/9: new Client Script `customscript_cs_special_est_pricing` (Estimate, Sales Order) sets Custom price level and rate `0` when the seller picks an item on forms 384/386; pure rules in `Sistema_cotizaciones_especiales/domain/`; deployed and account-tested (Sales Order case passed after moving the script up in Scripted Records); zero-value saves stay possible until Slice 5 — §2.9, §4.7 |
| 2026-12-02 | Slice 5 redefined as a horizontal nonzero-sale rule (slice 5.0, docs). Slice 5.1: `CM_Nonzero_Sale_Rules.js` and UE `beforeSubmit` `assertNonzeroSale` (`ERR_VENTA_MONTO_CERO`) on every form of Estimate, Sales Order, Invoice and Cash Sale, UI only; account-tested (special forms, Cash Sale, Group, CSV; normal-form case not executable because the price level is locked) — §2.10, §4.8 |
| 2026-12-02 | Slice 5.2: CS `saveRecord` warns and cancels the save when a committed sellable line is at 0.00, on every form; lines only; approved and committed by the requester (`39c6a10`); individual case results, including a zero line still in edit, were not reported — §2.10, §4.2 |
| 2026-12-02 | Slice 6/9 closed without code: transforms keep price level, rate and amount natively (384 → 386 and 386 → 385 verified) and the special form by account configuration (§6); approval inheritance moved to Slice 7; K6 closed (no freight-term field on special forms, manual lock on the normal Invoice form, subsidiary re-pricing path accepted as a risk) |
| 2026-12-04 | Special Quotations slice 7.1 (slice 7/9): approval state on special forms — Estimate 384 field `custbody_sads_se_approval_status` (new list `customlist_sads_se_approval_status`), Sales Order 386 native `orderstatus`; every UI save (incl. XEDIT) resets to pending; 386 past Pending Fulfillment not editable (`ERR_OV_ESPECIAL_NO_EDITABLE`); deployed in two passes and account-tested (7/7 cases) — §2.11 |
| 2026-12-04 | Special Quotations slice 7.2 (slice 7/9): approval Suitelet `customscript_sl_se_approval` (confirmation page, server re-check, Estimate → `Aprobada`, Sales Order → `orderstatus` `B`), `Aprobar` button for authorized users, native Sales Order approval removed and blocked on special forms (`ERR_OV_ESPECIAL_APROBACION_NATIVA`); approvers: only users in the strict JSON parameter `custscript_sads_se_approvers` (Administrator criterion removed by the requester); deployed and account-tested (8/8 cases) — §2.12 |
| 2026-12-04 | Special Quotations slice 7.3 (slice 7/9): special Sales Order 386 only from a special Estimate 384 and special Invoice 385 only from a special Sales Order 386 (UE `assertSpecialOrigin` in `beforeLoad` and `beforeSubmit` CREATE, UI only; direct creation and Make Copy rejected; `ERR_ESPECIAL_ORIGEN_INVALIDO`, `ERR_ESPECIAL_ORIGEN_NO_VERIFICADO`); deployed and account-tested (7/7 cases) — §2.13 |
| 2026-12-05 | Special Quotations slice 8 (slice 8/9): a pending special Estimate/Sales Order cannot transform to its special target (`ERR_ESPECIAL_ORIGEN_PENDIENTE`, source approval in `assertSpecialOrigin`); `createsalesord` removed in VIEW while the special Estimate is pending; delete/void/cancel not restricted (RN-09 amended by the requester); UI only, special targets only; deployed and account-tested (7/7 cases) — §2.14 |
| 2026-12-07 | Documentation restructure (7 steps): project renamed to Almetal Sales Transaction Customization (paths and IDs unchanged); objective, scope and admission rule; capability map §0, initiatives §9, glossary §10; auth ID `Almetal_PRD_Admin`; stale `sistema_margenes/*.md` removed (verified notes in §4.2); `planes/` policy §1.1, docs ownership and drift check §1.2, code layout §1.3, User Event convention §4.9; `.opencode/commands/sync-agents.md` runs the drift check |
| 2026-12-08 | Form rule exemptions (`FRE-01`): slice 1/3 pure rule `FRE_Form_Exemption_Rules.js` (`5734658`); slice 2/3 CS `saveRecord` and `validateLine` skip the nonzero-sale and consistency checks on forms listed in `custscript_alm_cs_exempt_forms` (`4c1beb6`; 7 Ok, 1 dismissed); slice 3/3 UE `beforeSubmit` skips `assertNonzeroSale` and the consistency check on forms listed in `custscript_alm_ue_exempt_forms` (8/8 Ok); plan closed — §2.6, §2.10, §4.1, §4.2, §4.10 |

---

## 9. Initiatives
Single source of status. Other files point here. Status values and folder rules: §1.1.

| # | Initiative | Layer | Plan folder | TESTS § | Status |
|---|---|---|---|---|---|
| 1 | Margin and surcharge system (baseline) | Margin System | — (commits 2026-06 to 2026-11) | §1 | Closed (in production) |
| 2 | Intercompany (subsidiary customer) support | Margin System | `planes/Soporte_Intercompania/` | §2 | Closed |
| 3 | SDF validation fixes | Infrastructure | — (commits `8e3fefb`, `c1638d7`) | §3 | Closed |
| 4 | Rate/amount line consistency (3 slices) | Margin System | `planes/Consistencia_rate_amount/` | §4 | Closed |
| 5 | Special Quotations System (9 slices) | Special Quotations (slices 2 and 5 cross-cutting) | `planes/Cotizaciones_especiales/` | §5 | Closed: slices 1–8 delivered; Slice 9 (shared Logger) Dismissed 2026-12-05 |
| 6 | Single-transformation rule | Cross-cutting | `planes/Single_Transformation/` | §6 | Draft (requester review pending) |
| 7 | User Event automations | Automation | Not created | — | Backlog |
| 8 | Hybrid Margin System + Special Quotations | Hybrid | Not created | — | Backlog |
| 9 | Form rule exemptions (`FRE-01`, 3 slices) | Cross-cutting | `planes/Form_Rule_Exemptions/` | §7 | Closed 2026-12-08: slices 1/3 (`5734658`), 2/3 (`4c1beb6`) and 3/3 delivered |

---

## 10. Glossary
| Term | Meaning |
|---|---|
| Normal form | Any sales form outside the Special and Hybrid sets (§0); the Margin System applies |
| Special form | Estimate `384`, Sales Order `386`, Invoice `385`; the Margin System is bypassed (§2.8) |
| Hybrid form | Future form set combining Margin System and Special Quotations rules; IDs pending |
| Source / child transaction | The record a transform starts from (`createdfrom`) and the record it creates |
| Cross-cutting rule | Rule that applies to every form of the covered transactions; runs before any form-specific guard |
| UI only | Enforced only in the `USER_INTERFACE` execution context; CSV, web services and scripts are not covered |
| Fail open / fail closed | On a read error the rule lets the action through (open) or blocks it (closed) |
| Slice | Smallest deliverable with its own acceptance criterion, tested and committed alone (AGENTS §1) |
| Initiative | One requirement and its plan folder, tracked in §9 |
