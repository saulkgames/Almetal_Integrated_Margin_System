# AGENTS.md

Always-loaded context for AI agents. Keep it short. Full object catalog, math and deployment details live in `README.md` (read only the section you need).

## 1. Rules
- **Language**: Reply to the user in Spanish (Mexico). Code, JSDoc, comments, file names and documentation stay in English.
- **Safety**: Never run `suitecloud project:deploy` or `suitecloud file:upload` unless the user explicitly asks. `suitecloud project:validate` is allowed.
- **Source of truth**: `.js` files and `src/Objects/**/*.xml` win over any `.md` (including this file). If they conflict, trust the code and fix the doc.
- **Scope**: Do not modify `drt_ci_costo_venta_cs.js` or `src/Objects/Terceros/*` logic unless asked. Do not rename field IDs (typos are real IDs).
- **Rigor**: Distinguish verified facts (read in code/XML) from inferences. No invented internal IDs, price levels or record IDs.
- **Development slices**: Every change starts from a reference (functional requirement, bug, error or ticket). No code without one.
  - A slice is the smallest deliverable that solves one verifiable part of the reference, has an explicit acceptance criterion and can be tested on its own.
  - If the reference does not fit in one slice, decompose it into slices before writing any code and present the numbered slice plan to the user.
  - Implement one slice at a time. Close each slice with **Verification** and check it against its acceptance criterion before starting the next one.
  - Stay inside the active slice. Do not merge slices, and do not change the architecture or module responsibilities as part of a slice. If a slice needs an out-of-scope change, stop and report it.
  - One commit per slice, created only after both user approvals, in this order: (1) the user approves the code, (2) the user tests the slice and approves the results. The commit message must cite the source reference (ticket, bug or requirement ID). If the reference was split into several slices, the message must also state the slice number and the total (e.g. `slice 2/4`). Never commit unapproved, untested or partial slices. Do not push or deploy after committing unless the user explicitly asks.
- **Test log**: `TESTS.md` (repo root) is the single record of account and local test cases for every plan and slice. Read the relevant section before proposing tests; add every proposed case as `Pending` when a slice goes to review; set `Ok` only for a reported pass, `Dismiss` with reason and date for removed or non-executable cases (never delete rows); close the section with `Final risks` and `Findings` before the slice commit, and include `TESTS.md` in that commit. Usage rules: `TESTS.md` "How to use this file".
- **Requirement intake**: Before slicing a new requirement, check it against the README admission rule and classify it into one layer (README §0: cross-cutting, Margin System, Special Quotations, automation, hybrid). Cross-cutting rules run before any form-specific guard. Hybrid and automation code reuses existing `domain/` modules instead of copying them.
- **Docs sync** (README, AGENTS, TESTS, `planes/`): each fact has one owner (README §1.2). In the same commit as the change: slice to review → TESTS cases `Pending` + README §9 status; slice commit → README §2/§4/§5/§8.2, TESTS risks and findings, AGENTS §3/§6 if routes or gotchas changed; plan created, approved, closed or dismissed → README §9, TESTS plan table, plan `Control` block; file or folder renamed → search the old name in the three files and `.opencode/commands/`. Before proposing any commit, run the drift check (README §1.2) and report every mismatch.
- **Verification**: After a code change, re-read every caller of the changed function (see §3) and run `suitecloud project:validate` if the CLI is available.

## 2. Project snapshot
- NetSuite SDF `ACCOUNTCUSTOMIZATION`. SDF root `src/` (`suitecloud.config.js`). Auth ID `Almetal_PRD_Admin` (`project.json` `defaultAuthId`, production; `project.json` wins over any doc).
- Project: **Almetal Sales Transaction Customization** (formerly Almetal Integrated Margin System; folder, `<projectname>`, `sistema_margenes/` and all IDs keep the old name). Objective, description, scope and admission rule: README top sections.
- Layers: (1) cross-cutting rules on every form; (2) Margin System on normal forms; (3) Special Quotations on special forms; (4) automations (User Event) and hybrid flows (new forms). Covered records: `estimate`, `salesorder`, `invoice`, `cashsale`.
- Status of every initiative: README §9 (single source; do not repeat status here). Layers, rules by layer and form sets (normal, special `384`/`386`/`385`, hybrid pending): README §0.
- `src/deploy.xml` scope: `~/FileCabinet/SuiteScripts/sistema_margenes/*`, `~/Objects/*`. Legacy `drt_ci_costo_venta_cs.js` stays in the repo but is out of deploy scope.
- All active code lives in `src/FileCabinet/SuiteScripts/sistema_margenes/` (5 root modules: `UE_Margin_System_Keeper.js`, `CS_Margin_System.js`, `CM_Margin_System_Core.js`, `CM_Surcharge_System_Core.js`, `CM_Nonzero_Sale_Rules.js`; plus `Sistema_cotizaciones_especiales/{entrypoints,domain,infrastructure}/` for Special Quotations). Jest tests in `test/` (`npm test`).

## 3. Context routing (read only what the task needs)
Grouped by layer (README §0). Status of any initiative: README §9.

| Task | Read | Also update |
|---|---|---|
| **Project and process** | | |
| New requirement: does it belong, which layer, which folder | README "Scope" (admission rule), §0, §9, §1.1 | README §9 and a new `planes/<Initiative>/` folder when a plan starts |
| Test cases, results, final risks and findings (any plan) | `TESTS.md` (section of the plan/slice) | Update on review and after the requester's results |
| Docs alignment before a commit | README §1.2 (owners and drift check) | Every mismatch reported to the user |
| **Cross-cutting (every form)** | | |
| Sales-Order-created Invoice item-line lock (UI only) | `UE_Margin_System_Keeper.js` (`lockInvoiceItemColumns`, `INVOICE_LOCKED_ITEM_COLUMNS`) | `UE_Margin_System_Keeper.js` `assertInvoiceLinesUnchanged` (`beforeSubmit`); `CS_Margin_System.js` `validateInsert`/`validateDelete`; README §2.7 and §4.1; keep this guard ahead of form-specific margin bypasses |
| Nonzero-sale rule (all forms, Slice 5.1/5.2) | `CM_Nonzero_Sale_Rules.js`, UE `assertNonzeroSale`, CS `saveRecord` (lines only) | README §2.10, §4.8; keep both ahead of any special-form guard |
| Form rule exemptions (FRE-01, closed): skip nonzero sale and line consistency on listed forms | `Form_Rule_Exemptions/domain/FRE_Form_Exemption_Rules.js`, CS `getExemptFormIds`/`isRuleExemptForm`, UE `isRuleExemptForm` | README §2.6, §2.10, §4.10, §5.1; params `custscript_alm_cs_exempt_forms` and `custscript_alm_ue_exempt_forms` |
| Single-transformation rule (Draft, no code) | `planes/Single_Transformation/2026-12-05_single_transformation_slices.md` | TESTS §6; add code routes here when the plan is approved |
| **Margin System (normal forms)** | | |
| Discount math / hierarchy rule / line consistency | `CM_Margin_System_Core.js` | Duplicated inline hierarchy rule in `UE_Margin_System_Keeper.js` `beforeSubmit`; callers in `CS_Margin_System.js` (`validateLine`, `evaluateLineRules`, `processLineRecalculation`) and UE `beforeSubmit` (`isLineAmountConsistent`) |
| Cutting surcharge tiers / minimum | `CM_Surcharge_System_Core.js` | `CS_Margin_System.js` `computeCutSurcharge` (used by `evaluateLineRules` and `processLineRecalculation`); tier config injection in UE `beforeLoad` |
| UI behavior, price level forcing, dialogs | `CS_Margin_System.js` | — |
| Save-time validation, field injection, transform carry-over, Estimate buttons | `UE_Margin_System_Keeper.js` | — |
| Intercompany / subsidiary flow | `CM_Margin_System_Core.js#isSubsidiaryCustomer`, CS (`globalState.esSubsidiaria`, `postSourcing`), UE `beforeSubmit` | `src/Objects/Scripts/customscriptcs_margin_system.xml` (param `custscript_alm_price_lvl_subsidiaria`) |
| Freight levels / surcharge config records | `src/Objects/customrecord_*.xml`, `customlist_freigth_level_service.xml` | — |
| **Special Quotations (forms 384/386/385; initiative closed)** | | |
| Special-form margin bypass (forms 384/385/386) | `CM_Margin_System_Core.js#isSpecialQuotationForm`, then `UE_Margin_System_Keeper.js` (`resolveSpecialForm`, `syncSpecialFlag`, `assertSpecialFormCustomerAllowed`, `hideSpecialEstimateButtons`) and `CS_Margin_System.js` (`isSpecialForm`, `verifySpecialFormCustomer`) | README §2.8; every new margin entry point needs the guard |
| Special-form Custom/zero line start (Slice 4) | `Sistema_cotizaciones_especiales/entrypoints/CS_Special_Estimates_Line_Pricing.js`, `domain/SE_Line_Pricing_Rules.js`, `src/Objects/Scripts/customscript_cs_special_est_pricing.xml` | README §2.9, §4.7 |
| Special approval state (Slice 7.1) | `Sistema_cotizaciones_especiales/domain/SE_Approval_Rules.js`, UE `applySpecialApprovalState`, `handleSpecialInlineEdit` | README §2.11, §4.1, §5.2, §5.5 |
| Special approval action (Slice 7.2) | `Sistema_cotizaciones_especiales/entrypoints/SL_Special_Estimates_Approval.js`, `infrastructure/SE_Approval_Gateway.js`, UE `applySpecialApprovalButtons`, `assertNoNativeSpecialApproval`, `src/Objects/Scripts/customscript_sl_se_approval.xml` | README §2.12, §4.7, §5.1 |
| Special transform-only origin (Slice 7.3) | `Sistema_cotizaciones_especiales/domain/SE_Origin_Rules.js`, UE `assertSpecialOrigin` | README §2.13, §4.1 |
| Special transform only when approved (Slice 8) | `Sistema_cotizaciones_especiales/domain/SE_Origin_Rules.js` (`source_pending`), UE `assertSpecialOrigin`, `readSourcePending`, `hideSpecialPendingTransformButtons` | README §2.14, §4.1 |
| Special Quotations plan history (base for the hybrid) | `planes/Cotizaciones_especiales/2026-12-01_special_quotes_slices.md`, then `..._plan_v3.md` | Only when a new slice builds on it |
| **Automation and hybrid (backlog)** | | |
| New User Event automation | README §0, §1.3 (code layout), §4.9 (UE convention), §4.1 (existing UE guards) | New `src/Objects/Scripts/*.xml`; README §4, §5.1; Scripted Records order vs `customscriptue_margin_system_keeper` |
| Hybrid Margin System + Special Quotations (new forms) | README §0 (form sets), §2.8, Special Quotations rows above | `core.isSpecialQuotationForm` (hard-coded form IDs) and every margin entry point guard |
| **Infrastructure** | | |
| Field definition / sourcing / type | `src/Objects/Custom Fields/{Custbody,Custcol,Custentity,Custitem}/<id>.xml` | README §5 catalog |
| Script deployments / params | `src/Objects/Scripts/*.xml` | — |
| Legacy conflict analysis | `Margin_System_Diagnostic_Report.md`, `drt_ci_costo_venta_cs.js` | — |

Skip by default (large or historical): `.opencode/skills/**` (5 MB of generic NetSuite references; open a single reference file only when needed), `planes/**` folders whose initiative is `Closed` or `Dismissed` in README §9 (open one only when the task builds on it, e.g. the hybrid on `Cotizaciones_especiales/`), `src/manifest.xml`, `src/Objects/Terceros/**`.

## 4. Execution flow (summary; details in README §4)
1. **UE `beforeLoad` CREATE/EDIT**: first `lockInvoiceItemColumns()` (Invoice with `createdfrom` = Sales Order, UI context → main `item` columns `DISABLED` + hidden flag `custpage_alm_inv_line_lock`; README §2.7). On CREATE: injects current user's `custentity_user_margin_limit` into `custbody_curr_user_discount_limit`; injects `customrecord_sang_conf_sobrecargos` ID `1` tiers (÷100) as JSON into `custbody_sang_hidden_surcharge_config`; `carryOverMarginState()` copies header/line margin fields from `createdfrom` (`estimate`/`salesorder`) by line index.
2. **UE `beforeLoad` VIEW**: `hideEstimateOnlyButtons()` (estimate only): term `2` hides `createsalesord`; terms `1`/`3` hide `createcashsale` and `createinvoice`.
3. **CS `pageInit`**: first `installCopyPreviousBlock()` (flag `custpage_alm_inv_line_lock` set → capture-phase click listener cancels `#item_copy`); then aborts if required body fields are missing (`isFieldAvailable`); loads limits into `globalState`; calls `handleCustomerChange` if `entity` is set.
4. **CS `handleCustomerChange`**: async lookup of customer limit, service-level record and `custentity_alm_check_intercompania`; sets `globalState.esSubsidiaria`; disables `custbody_freigth_service_terms` until resolved.
5. **CS `postSourcing`** (`item`/`units`): subsidiary → force `price` = script param (default `6`) and stop. Otherwise toggle `custcol_drt_sobre_cargo`, force `price` = `1`, wait for `price` sourcing, `backupBasePrice()` (rate → `custcol_precio_sin_margen`), then `evaluateLineRules`.
6. **CS `evaluateLineRules`**: base = `custcol_precio_sin_margen` (fallback `rate`); surcharge once per line via `computeCutSurcharge`; sets `price` = `-1`, `rate`, `amount`, `custcol_margen_aplicado`, `custcol_sang_monto_sobrecargo_apli`. Invalid → alert and clear discount.
7. **CS `validateLine`**: skipped when `isRecalculating`, `isLoadingCustomer`, or `Group`/`Kit`/`EndGroup`. Blocks any priced line (including subsidiary and 0% discount) if `core.isLineAmountConsistent` fails (skipped on FRE-01 exempt forms); then blocks non-subsidiary lines with discount > 0 if `core.validateMarginRule` fails.
8. **CS `saveRecord`** (every form, before any special-form logic): committed sellable line with `rate`/`amount` = 0 → alert and cancel (README §2.10); skipped on FRE-01 exempt forms; fails open.
8b. **CS `handleTermsChange`**: stricter freight term + lines → confirm → `processLineRecalculation` (recomputes `rate`, `amount` and surcharge via `computeCutSurcharge`); cancel → `setTimeout` rollback.
9. **UE `beforeSubmit`** XEDIT: only `handleSpecialInlineEdit()` (special form read from `oldRecord`; approval reset, README §2.11), then return. APPROVE: only `assertNoNativeSpecialApproval()`. CREATE/EDIT: first `assertInvoiceLinesUnchanged()` (EDIT, UI, Sales Order source: any added/removed/changed locked-column line vs `oldRecord` → `ERR_FACTURA_LINEAS_BLOQUEADAS`, outside the margin `try/catch`); then `isRuleExemptForm()` (FRE-01); then, unless exempt, `assertNonzeroSale()` (UI, every form: sellable line `rate`/`amount` = 0 or body `subtotal`/`total` = 0 → `ERR_VENTA_MONTO_CERO`, README §2.10); then the special-form branch (`assertSpecialFormCustomerAllowed`, `assertSpecialOrigin` on CREATE incl. source approval, `applySpecialApprovalState`, early return); then on every non `Group`/`Kit`/`EndGroup` line (including subsidiary customers), validates `core.isLineAmountConsistent` unless exempt (`ERR_INCONSISTENCIA_TARIFA_SUBTOTAL`); then for non-subsidiary lines with discount > 0 validates the hierarchy (`ERR_CAPACIDAD_ARTICULO_EXCEDIDA`, `ERR_LIMITE_CLIENTE_EXCEDIDO`, `ERR_LIMITE_USUARIO_EXCEDIDO`), wrapper `ERR_SISTEMA_MARGENES`.

## 5. Invariants and unit conventions
- `getValue` on PERCENT fields and `parseFloat(lookupFields(...))` both yield `0–100` (e.g. `15`). Callers divide by 100 before calling the core.
- `validateMarginRule` inputs: `descMargenSolicitado`, `descMargenServicio`, `limiteArticulo`, `limiteCliente`, `limiteUsuario` are decimals (`0.15`); `margenEstandar` stays `0–100`; output `appliedMargin` is `0–100`.
- Hierarchy order: (1) item `limiteArticulo`, (2) customer `limiteCliente * (1 - descMargenServicio)`, (3) user `limiteUsuario`.
- `margenAplicado <= 0` throws `MATH_DIV_BY_ZERO_PREVENTION` (uncaught in CS `fieldChanged`/`validateLine`).
- Price levels: `1` = Base, `-1` = Custom (set by margin logic), `6` = SUBSIDIARIAS (param default).
- Surcharge is a single fee per line: `amount = finalPrice * qty + surcharge`; `rate = amount / qty` (2 decimals).
- Line-amount consistency (`core.isLineAmountConsistent`): `|amount - rate * quantity| <= max(0.01, 0.01 * quantity)` on all priced lines (CS `validateLine` and UE `beforeSubmit`, including subsidiary and 0%-discount lines), except on FRE-01 exempt forms.
- `globalState.isRecalculating = true` must wrap any automated line reset to avoid `validateLine` blocking.
- Freight list values: `1` = HOY, `2` = SIN ENVIO, `3` = 3 DIAS.
- Log prefixes for searching: `[CM_DEBUG]`, `[CM_WARN]`, `[CM_ERROR]`.

## 6. Critical gotchas
- **Exact IDs with typos**: `custbody_freigth_service_terms`, `customlist_freigth_level_service`, `custcol_mergn_desc_solicitado`, deployment IDs `customdeploy_*_margyn_*`.
- **Duplicated hierarchy logic**: UE `beforeSubmit` does not call `core.validateMarginRule`; it re-implements the rule inline. Change both or refactor.
- **User limit on save is not re-queried**: UE `beforeSubmit` reads `custbody_curr_user_discount_limit` from the record; only the customer is re-queried.
- **`custbody_curr_user_discount_limit` XML sources from the sales rep** (`STDBODYEMPLOYEE`), while UE overwrites it with the current user on CREATE.
- **`custcol_precio_sin_margen` has no sourcing in XML**; it is written only by CS `backupBasePrice()` and UE carry-over. `custitem_alm_preciofinal_cargos` is not read by any script.
- **`custentity_maxdiscount_margin_percent` is sourced** from `customrecord_sang_clasificacion_clientes.custrecord_sang_porcent_desc_cat` via `custentity_sang_clasi_cliente_ventas`.
- **Legacy conflict**: `drt_ci_costo_venta_cs.js` `validateLine` overwrites `rate`/`price` on line commit. Its 4 deployments were deleted in production (user-confirmed, 2026-11); the whole script record XML was removed from the project (2026-12) — the record remains untouched in the account. Never re-add the XML, its deployments, or a deploy-scope path for its file.
- **Audience placeholders**: the 8 margin script deployments keep `<audsubsidiary>` empty (empty = all subsidiaries). Confirm the production audience in the UI before any deploy.
- `deploy.xml` uploads everything under `sistema_margenes/*`: never put documentation in `src/`. The old release-note `.md` files were removed from the repo (2026-12-07) but stay in the File Cabinet until deleted manually (README §7).
- **Invoice item-line lock is UI-only, three layers**: (1) UE `beforeLoad` sets the main `item` columns (incl. `grossamt`, `tax1amt`) to `DISABLED` (`INLINE` hides them on the Invoice) and adds hidden flag `custpage_alm_inv_line_lock` for Sales Order sources (fail closed on lookup error); (2) CS `validateInsert`/`validateDelete` block with an alert, and `installCopyPreviousBlock` cancels clicks on `#item_copy` via a capture-phase listener (unsupported DOM hook; breaks silently if NetSuite renames the id); (3) UE `beforeSubmit` `assertInvoiceLinesUnchanged` blocks EDIT saves with `ERR_FACTURA_LINEAS_BLOQUEADAS` (outside the margin `try/catch`). No server guard on CREATE; CS programmatic line changes are not stopped; CSV, web services and SuiteScript are not covered. Keep the lock call first in `beforeLoad`, ahead of any form-specific bypass.
- **Special-form bypass (Slice 3)**: signal = `customform` equal to 384 (estimate) / 386 (salesorder) / 385 (invoice); Cash Sale never special. CS reads it directly (verified on Create). UE `beforeLoad` falls back to `cf`, then (VIEW only, where `customform` reads empty) to the script-written flag `custbody_sads_is_special_frm` and a `lookupFields` of `customform`. Never give the flag a checked default: a default applies to every sales transaction on Create, whatever the form. `beforeSubmit` `syncSpecialFlag` keeps it in line; failure only logged. Guards run after the Invoice lock; special forms reject subsidiary customers (`ERR_COTIZACION_ESPECIAL_SUBSIDIARIA`, fail closed). Detection fails open (logged). Details README §2.8.
- **Slice 4 zero start depends on Slice 5.1**: on special forms the margin CS `validateLine` and margin UE validation are bypassed; only `assertNonzeroSale` (all forms, UI only; deployed and account-tested) stops a line left at rate `0`. Group components inserted by the server are not initialized (no client `postSourcing`).
- **Form rule exemptions (FRE-01)**: `custscript_alm_cs_exempt_forms` and `custscript_alm_ue_exempt_forms` are independent company preferences and must hold the same form IDs; a form in only one list is still blocked by the other side. Malformed JSON → no form exempt. No ID filter: listing a special form (384/385/386) disables the nonzero-sale rule that Slice 4 depends on. Only nonzero sale and line consistency are skipped; the Invoice line lock and the hierarchy still run.
- **Client script order (Slice 4)**: `customscript_cs_special_est_pricing` must stay within the first 10 client scripts in Scripted Records for Estimate and Sales Order. On the Sales Order it did not run until moved up; no error is shown, and on non-special forms it logs nothing by design.
- **Special form on transforms is account configuration, not code (Slice 6)**: forms keep 384 → 386 → 385 (and normal → normal) with an inline, non-editable form field; special forms have no freight-term field. If that configuration changes, special rules stop applying to transformed records. README §6.
- **Approval state (Slice 7.1)**: Estimate uses `custbody_sads_se_approval_status` (empty = pending; list values matched by name, never rename `Pendiente`/`Aprobada`); Sales Order uses native `orderstatus`. Any UI save of a special record (incl. XEDIT) resets to pending, so the approval action must run outside the UI context. Slice 7.2: the only approval path is the Suitelet `customscript_sl_se_approval` (native SO `approve` removed in VIEW and the APPROVE event blocked in UI on special forms). Approvers = users in the JSON list only (no Administrator exception; roles never read, the Suitelet and the UE run as Administrator). Empty or malformed list blocks every approval. The approver list lives only in the Suitelet parameter `custscript_sads_se_approvers`; the UE reads it through company preferences (button visibility only).
- **Shared SADS Logger is unused**: no project script imports `sads_fama_logger.js` (Slice 9 dismissed, 2026-12-05). Read README §4.5 only if a future slice adopts it: its module label must exist in both `customlist_sads_fama_module_type` and `MODULE_LABELS`, and `Facturama_Integration/` needs an explicit deploy path.
- `.gitignore` whitelists only `*.js`, `*.md`, `*.json`, `*.html`, `*.xml`, `.gitignore`. Other file types are silently untracked. `node_modules/` is excluded by the last rule; any new ignore must go after the `!` exceptions.

## 7. Known open issues (from code reading; confirm in sandbox before fixing)
| ID | Issue | Location |
|---|---|---|
| K1 | UE rules B/C compare a decimal discount (`0.15`) against `0–100` limits (`15`); they only block when the limit is `0`. CS enforces correctly. | `UE_Margin_System_Keeper.js` `beforeSubmit` |
| K2 | Switching an existing transaction to a subsidiary customer does not re-price existing lines (plan TC-03). | `CS_Margin_System.js` `handleCustomerChange` |
| K3 | Lines with `custcol_margen_estandar = 0` and any discount or surcharge throw `MATH_DIV_BY_ZERO_PREVENTION`. | `CM_Margin_System_Core.js` |
| K5 | Surcharge tiers use `||` fallbacks, so a configured `0` becomes the default (0.20/0.15/0.10/0.05). | `CM_Surcharge_System_Core.js` |

## 8. Commands
- `suitecloud project:validate` — validate manifest, objects and dependencies.
- `suitecloud project:deploy` — full deploy to `Almetal_PRD_Admin` (explicit request only).
- `suitecloud file:upload --paths "/SuiteScripts/sistema_margenes/<file>.js"` — single-file upload (explicit request only).
- OpenCode commands: `.opencode/commands/validate-ns.md`, `.opencode/commands/sync-agents.md`.

## 9. Maintenance of this file
- Keep under 150 lines. Add new field/object IDs to README §5, not here, unless they are a gotcha.
- When a known issue is fixed, remove its row from §7 and update README §8.
