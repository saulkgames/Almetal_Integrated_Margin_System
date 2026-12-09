# TESTS.md — Almetal Sales Transaction Customization test log (formerly Almetal Integrated Margin System)

## Purpose
Single record of the tests for the whole project (`src/` SDF project, auth ID `Almetal_PRD_Admin`, from `project.json`): every case proposed for each plan and slice, the cases executed and approved, and the cases dismissed by requirement changes, with the reason. Each implemented slice also records its final risks and its findings (facts learned during implementation or testing).

Status values:

| Status | Meaning |
|---|---|
| `Ok` | Executed and passed: account test reported by the requester, or a local check where the Notes say so (`project:validate`, Jest) |
| `Dismiss` | Removed or not executable; the Notes column gives the reason |
| `Pending` | Proposed but its individual result was never reported (not claimed as passed) |

Sources: requester test reports in the work sessions, README §2 and §8.2, plan files under `planes/`, commit history. Account results are reported by the requester and not independently re-verified.

## How to use this file (rules for any agent)
1. Read the section of the plan/slice you are working on before proposing tests, so cases already run, dismissed or still pending are not lost or duplicated.
2. When a slice is presented for code review, add its section (or sub-section) with every proposed account case: `#`, `Case`, `Expected result`, `Status` = `Pending`, `Notes` (what to look for, log titles, risk the case confirms).
3. When the requester reports results, set each case to `Ok` only for a reported pass. Copy the requester's remarks into `Notes` (e.g. a defect found and fixed during the test). A failed case stays `Pending` with the failure in `Notes` until it is fixed and re-tested.
4. When a requirement change removes or replaces a case, never delete the row: set `Dismiss`, give the reason and the date of the decision, and, if replaced, the new case id (e.g. "Superseded by v2 case 3"). A redesigned case list becomes a new table (`Version 1`, `Version 2`).
5. A case that cannot be executed in the account is `Dismiss` with the reason. A local check (`project:validate`, Jest, scratchpad stubs) may be `Ok` only when the Notes say it is local.
6. Before the slice commit, close the section with `Final risks` (statement, basis, consequence) and `Findings` (verified facts learned: ids, platform behavior, deploy issues). Mark inferences as inferences.
7. Keep README §2 test summaries and this file consistent; if they conflict, ask the requester and fix the wrong one. Do not copy confidential data (RFC, bank data, balances, payroll, customer/vendor data) or real record ids beyond what a test needs.
8. This file is part of the slice commit (AGENTS §1). New plans get their own top-level section in the order of the table below.
9. Cross-cutting rules (README §0) need cases on at least one normal form and one special form, plus one hybrid form once that set exists, and a non-UI channel case when the rule claims or excludes it (e.g. CSV).
10. Plan states in the table below mirror README §9; change both in the same commit (README §1.2).

States mirror README §9 (single status source); update both in the same commit.

| § | Plan | Layer | Location | State |
|---|---|---|---|---|
| 1 | Margin and surcharge system (baseline) | Margin System | Commits 2026-06 to 2026-11 | Closed (in production) |
| 2 | Intercompany (subsidiary customer) support | Margin System | `planes/Soporte_Intercompania/` | Closed |
| 3 | SDF validation fixes | Infrastructure | Commits `8e3fefb`, `c1638d7` | Closed |
| 4 | Rate/amount line consistency (3 slices) | Margin System | `planes/Consistencia_rate_amount/` | Closed |
| 5 | Special Quotations System (9 slices) | Special Quotations | `planes/Cotizaciones_especiales/` | Closed: slices 1–8 delivered; Slice 9 Dismissed |
| 6 | Single-transformation rule | Cross-cutting | `planes/Single_Transformation/` | Draft |
| 7 | Form rule exemptions (`FRE-01`, 3 slices) | Cross-cutting | `planes/Form_Rule_Exemptions/` | Closed 2026-12-08: slices 1/3 (`5734658`), 2/3 (`4c1beb6`) and 3/3 delivered |

---

## 1. Margin and surcharge system (baseline)
Delivered before the slice process (commits `9938692` … `5783017`): discount hierarchy, cutting surcharge, edit-mode state rebuild, amount fix. No test cases were recorded per change; commit `4598ab0` states that the project was deployed and tested on each transaction type, without individual results.

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 1 | Margin flow on each transaction type (Estimate, Sales Order, Invoice, Cash Sale) | Client Script applies the discount hierarchy and surcharge | Pending | Commit `4598ab0` reports tests "en cada tipo de transacción" without case results |
| 2 | Aceros de Guasave line commit keeps the margin rate | Rate not reverted on line commit | Ok | Fixed by deactivating (later deleting) the legacy partner deployments, commit `5783017`; `Margin_System_Diagnostic_Report.md` |
| 3 | Surcharge charged once per line (amount fix) | `amount = finalPrice × qty + surcharge`; `rate = amount / qty` | Pending | Delivered in the baseline (README §8.2 first row); no case result recorded |
| 4 | Edit mode rebuilds `globalState` | Limits and term reloaded on EDIT; recalculation works | Pending | Commit `6f15366`; no case result recorded |
| 5 | Estimate conversion buttons by freight term (VIEW) | Term `2` hides `createsalesord`; terms `1`/`3` hide `createcashsale`, `createinvoice` (README §2.5) | Pending | No case result recorded |

Final risks (open known issues, README §8.1):

| Risk | Basis | Consequence |
|---|---|---|
| K1: UE rules B/C compare a decimal discount with `0–100` limits | Code reading | Server validation only blocks when the limit is `0`; the Client Script remains the effective control |
| K3: `custcol_margen_estandar = 0` with a discount or surcharge | Code reading | `MATH_DIV_BY_ZERO_PREVENTION` thrown |
| K5: configured surcharge tier `0` | `||` fallbacks | Falls back to the default factor |
| Duplicated hierarchy logic | UE `beforeSubmit` re-implements the rule inline instead of calling `core.validateMarginRule` (AGENTS §6) | A change in one place and not the other makes client and server disagree |
| User limit not re-queried on save | UE reads `custbody_curr_user_discount_limit` from the record | A limit changed after CREATE is not applied on save |
| `custbody_curr_user_discount_limit` sources from the sales rep in XML, UE overwrites with the current user on CREATE | Field XML vs UE code | The stored limit depends on which path wrote it last |
| Master data prerequisites (README §6) | Empty `custentity_user_margin_limit` rejects any discount; forms missing margin fields make `pageInit` log `[CM_WARN]` and do nothing | Users see no margin behavior or every discount rejected |
| Client-side lookups run with the user's role | README §6 | Without read access to customer fields and `customrecord_margin_system_lvl_service`, limits load empty |

Findings:
- K4 (term-change recalculation left `amount` inconsistent) was found in the baseline and closed by rate/amount slice 2/3 (§4).
- Record `customrecord_sang_conf_sobrecargos` id `1` is hard-coded in the UE.
- The legacy Client Script `drt_ci_costo_venta_cs.js` overwrote `rate`/`price` on line commit; its 4 deployments were deleted in production (2026-11), the deployment block was removed from its XML (2026-11-28) and the script record XML removed from the project (2026-12).

---

## 2. Intercompany (subsidiary customer) support
Reference: `2026-11-24_soporte_intercompania_plan_v2.md` (TC-01..04) and `2026-11-24_plan_refactorizacion_intercompania.md` (TC-01..06). Commits `857911e`, `6ba63d7`.

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| TC-01 | Subsidiary customer, add item | `price` = configured level (default `6`), rate sourced by NetSuite, no discount/surcharge | Pending | No individual account result recorded |
| TC-02 | Normal customer | Margin/surcharge flow unchanged | Pending | No individual account result recorded |
| TC-03a | Normal → subsidiary with existing lines (automatic conversion) | Lines switch to the subsidiary price level; margin fields cleared | Dismiss | Not implemented; recorded as open issue K2 |
| TC-03b | Normal → subsidiary with existing lines (not implemented) | Behavior documented; user re-selects items | Ok | Documented as K2 (README §8.1, AGENTS §7) |
| TC-04 | Save a subsidiary transaction with a manual discount | Saves without margin hierarchy error | Pending | No individual account result recorded |
| TC-05 | Intercompany checkbox returns `"F"` | Customer treated as normal | Ok | Local: Jest `test/CM_Margin_System_Core.test.js` (`isSubsidiaryCustomer`), 14/14 passed on 2026-12-05 |
| TC-06 | Clear the customer after selecting a subsidiary | `globalState.esSubsidiaria` = `false`; next line behaves as normal | Pending | Code present (`CS_Margin_System.js`); no account result recorded |

Final risks:

| Risk | Basis | Consequence |
|---|---|---|
| K2: no re-pricing of existing lines on a switch to a subsidiary customer | TC-03a not implemented | Existing lines keep the normal price until re-selected |
| Async customer lookup race | `handleCustomerChange` is asynchronous | A line added before the lookup resolves may use the previous customer type |

Findings:
- `isSubsidiaryCustomer` accepts only `true`, `'T'`, `'Y'`, `1`, `'1'` (no `!!` coercion), so `"F"` reads as normal.

---

## 3. SDF validation fixes (commits `8e3fefb` slice 1/2, `c1638d7` slice 2/2)

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 1 | `suitecloud project:validate` after clearing the 8 `<audsubsidiary>` `[ACCOUNT_SPECIFIC_VALUE]` placeholders | No account-specific value errors | Ok | Local validation (2026-12-01) |
| 2 | `project:validate` after removing the legacy DRT script record XML | 95/95 steps, 0 errors | Ok | Local validation (2026-12-01) |

Final risks:

| Risk | Basis | Consequence |
|---|---|---|
| Empty `<audsubsidiary>` means all subsidiaries | SDF behavior | Confirm the production audience in the UI before any deploy |

Findings:
- The legacy script record stays untouched in the account; never re-add its XML or deployments.

---

## 4. Rate/amount line consistency (commits `2829053`, `efc47f4`, `952aec8`)
Reference: `planes/Consistencia_rate_amount/2026-12-01_rate_amount_consistency_slice_1..3_of_3.md`. The plans list acceptance criteria and local verification only; no account case results were recorded.

### Slice 1/3 — Client Script `validateLine` guard

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 1 | Line with `amount` ≠ `rate × quantity` beyond tolerance | Blocked on commit with an alert | Pending | No account result recorded |
| 2 | Consistent line, including subsidiary and 0%-discount lines | Commits normally | Pending | No account result recorded |
| 3 | Group/Kit/EndGroup lines; commits during `isRecalculating`/`isLoadingCustomer` | Not affected | Pending | No account result recorded |
| 4 | `project:validate` | 0 errors | Ok | Local verification |

### Slice 2/3 — Fix K4: term-change recalculation

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 1 | Stricter freight term with existing lines, confirm recalculation | Every line satisfies `amount = rate × quantity`; surcharge kept in `amount` and `custcol_sang_monto_sobrecargo_apli` | Pending | No account result recorded |
| 2 | `evaluateLineRules` after refactor to `computeCutSurcharge` | Surcharge and line totals unchanged | Pending | No account result recorded |
| 3 | `project:validate` | 0 errors | Ok | Local verification |

### Slice 3/3 — User Event `beforeSubmit` guard

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 1 | Save with an inconsistent priced line | `ERR_INCONSISTENCIA_TARIFA_SUBTOTAL` | Pending | No account result recorded |
| 2 | Subsidiary transaction | Consistency validated; hierarchy A/B/C skipped | Pending | No account result recorded |
| 3 | Existing A/B/C errors and `ERR_SISTEMA_MARGENES` wrapper | Unchanged | Pending | No account result recorded |
| 4 | `project:validate` | 0 errors | Ok | Local verification |

Final risks:

| Risk | Basis | Consequence |
|---|---|---|
| Tolerance `max(0.01, 0.01 × quantity)` | Design (2-decimal rate rounding) | Differences within tolerance are accepted |
| No account case results recorded | Plans list acceptance criteria and local validation only | Behavior relies on code review and production use |

Findings:
- K4 (term-change recalculation left `amount` inconsistent) closed by slice 2/3.

---

## 5. Special Quotations System
Reference: `planes/Cotizaciones_especiales/2026-12-01_special_quotes_slices.md`, plan v3. Special forms (requester-supplied ids): Estimate `384`, Sales Order `386`, Invoice `385`.

### Slice 1 — User-owned forms and handoff
No code and no account test cases. The requester created the special forms; their ids are requester-supplied and not verified in the account.


### Slice 2 — General Invoice item-line lock (commit `3be249e`)
Reference: RN-14. Plan: `2026-12-01_sales_invoice_line_lock_slice_plan.md` §6.

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 1 | Invoice created from Sales Order, normal form | Item columns read-only; Insert/Remove/Copy Previous blocked | Pending | Columns read-only and Insert/Remove alert reported (2026-12-02); Copy Previous not reported |
| 2 | Invoice created from Sales Order, special form | Same behavior; no special-form bypass | Pending | Not reported |
| 3 | Edit Invoice header field and save | Allowed | Pending | Not reported |
| 4 | Edit a non-item sublist | Allowed | Pending | Not reported |
| 5 | Existing locked Invoice: delete, insert or Copy Previous a line, then save | `ERR_FACTURA_LINEAS_BLOQUEADAS`; nothing persisted | Pending | README §2.7: EDIT save guard still needs the account test |
| 6 | Hidden flag readable by the Client Script | Alert appears on Insert/Remove | Ok | Confirmed 2026-12-02 |
| 7 | Invoice with another or no source | Line behavior unchanged | Pending | Not reported |
| 8 | Cash Sale | Behavior unchanged | Pending | Not reported |
| 9 | Non-UI channel (CSV, web services) | Not covered; documented | Dismiss | Out of scope by design (UI only) |

Final risks:

| Risk | Basis | Consequence |
|---|---|---|
| No server guard on CREATE | No `oldRecord` on CREATE | CREATE relies on `DISABLED` columns and the Client Script |
| Copy Previous hook is an unsupported DOM listener on `#item_copy` | No Client Script entry point for Copy Previous | If NetSuite renames the id, the hook stops silently; only the EDIT save guard remains |
| UI only | Design decision | CSV, web services and scripts can change Invoice lines |

| Client Script can still change lines programmatically on a locked Invoice | `convertLinesForCustomerType`, `processLineRecalculation` (README §2.7) | Opened K6; closed in Slice 6 (special forms bypassed; freight-term field locked manually on the normal Invoice form; subsidiary re-pricing path accepted as a risk) |

Findings:
- `FieldDisplayType.INLINE` hides the item columns on the Invoice form; `DISABLED` keeps them visible and read-only.
- `DISABLED` columns do not remove the native Insert, Remove and Copy Previous buttons; three layers were needed.
- `grossamt` (gross amount) and `tax1amt` (tax amount) column ids confirmed by the requester.
- The UE Invoice deployment runs as ADMINISTRATOR, so the source-type lookup does not depend on the user's role; item columns missing from a form are skipped silently.


### Slice 3 — Isolate the margin system on special forms (commit `9b45a98`)
Reference: Special Quotations plan v3, Slice 3. README §2.8.

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 0 | Console read of `customform` on a new, unsaved Estimate 384 | `384` from every read path | Ok | `N/currentRecord`, `nlapiGetFieldValue`, DOM input and `cf` URL parameter agree (2026-12-02) |
| 1 | New Estimate on form 384, CS `pageInit` | `customform="384"`, `especial=true` | Ok | 2026-12-02 |
| 2 | Save Estimate 384 (EDIT), UE `beforeSubmit` | `source=customform`, `especial=true`; flag persisted | Ok | 2026-12-02 |
| 3 | VIEW of special Estimate | Only the Sales Order button shown | Ok | Resolving `source` not recorded |
| 4 | VIEW of a 384 record without the flag (lookup fallback) | Lookup resolves the special form | Dismiss | Not executable: no unflagged 384 record left |
| 5 | Estimate on normal form 108 | `especial=false`; discount flow unchanged | Ok | 2026-12-02 |
| 6 | Subsidiary customer on form 384 | CS alert and save error | Ok | 2026-12-02 |

Final risks:

| Risk | Basis | Consequence |
|---|---|---|
| Detection fails open | Design (logged) | On a read failure the margin system runs on a special record |
| Form ids not verified in the account | Requester-supplied | A wrong id disables every special rule for that record type |
| Lookup fallback in VIEW untested | Case 4 dismissed | If it fails, all Estimate buttons appear on an unflagged 384 |
| Not tested in this slice: Sales Order 386, Invoice 385, Cash Sale, Estimate CREATE save, Invoice line lock on special forms | README §2.8 | 386 and 385 were exercised later (Slices 4, 6, 7.x); Estimate CREATE save and the lock on 385 have no dedicated case |
| UE `beforeSubmit` verified on EDIT only; CREATE and CS Edit inferred | README §2.8 table | A different read on CREATE would skip the bypass |

Findings:
- A checked default on `custbody_sads_is_special_frm` applied to every sales transaction on Create, whatever the form; the flag is never the primary signal and has no checked default.
- The flag is persisted on save although the form does not show it as editable.
- UE `beforeLoad` VIEW reads `customform` empty; the flag and a `lookupFields` fallback are needed there.
- Special forms reject subsidiary customers (`ERR_COTIZACION_ESPECIAL_SUBSIDIARIA`, fail closed `ERR_COTIZACION_ESPECIAL_CLIENTE_NO_VERIFICADO`).


### Slice 4 — Custom/zero starting price for entered lines (commit `e354b5c`)
Reference: Slice 4, RN-02. README §2.9. Individual console values were not reported.

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 1 | Estimate 384: add a new line | `price=-1`, `rate`, `amount`, `grossamt`, `tax1amt` = 0; rate editable | Ok | 2026-12-02 |
| 2 | Estimate 384: change the item of a line | Line restarts at Custom/0 | Ok | 2026-12-02 |
| 3 | Estimate 384 → Sales Order 386 transform | Inherited lines keep their values | Ok | 2026-12-02 |
| 4 | Sales Order 386: add a new line | Line starts at Custom/0 | Ok | Failed first ("no se setea ni el nivel de precio ni los campos en $0"); passed after moving the script up in Scripted Records > Sales Order |
| 5 | Normal form 108 | Behavior unchanged | Ok | 2026-12-02 |
| 6 | Group item | Components inserted by the server keep their list price (documented limitation) | Ok | Behavior as documented |

Final risks:

| Risk | Basis | Consequence |
|---|---|---|
| Client script order | Only the first 10 record-level client scripts run (platform limit) | If scripts are added or reordered, lines stop starting at zero without an error |
| Group components not initialized | No client `postSourcing` for server-inserted lines | Components keep the list price |
| Zero save depends on Slice 5.1 | Margin validation is bypassed on special forms | Without `assertNonzeroSale`, a zero line could be saved (gap live between the Slice 4 and Slice 5.1 deploys) |
| Skipped `itemtype` values not confirmed in the console | README §2.9 | An unexpected value could be initialized or skipped wrongly |
| A `units` change does not reset the line | Trigger is `postSourcing` of `item` only | A unit change keeps the entered rate (by design) |
| Fails open | Design | On error the line keeps the sourced price (`[CM_ERROR] SE postSourcing`) |

Findings:
- On the Sales Order the script did not run until moved up in Scripted Records; no error is shown, and on non-special forms it logs nothing by design.
- Lines inherited through a transform are not sourced client-side and keep their values.
- Invoice 385 is not covered: Insert is blocked by the Slice 2 lock.


### Slice 5.1 — Nonzero-sale rule, User Event (commit `62e087e`)
Reference: RN-03 amended 2026-12-02. README §2.10.

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 1 | Estimate on normal form 108 with a zero line | `ERR_VENTA_MONTO_CERO` | Dismiss | Not executable: normal forms lock the price level, so a zero line cannot be entered. Rule kept on normal forms as a precaution (requester) |
| 2 | Estimate 384: line left at 0 (Slice 4), save | Blocked | Ok | 2026-12-02 |
| 3 | Cash Sale with a zero line | Blocked | Ok | 2026-12-02 |
| 4 | Group with a zero component | Component line blocked, not the Group | Ok | 2026-12-02 |
| 5 | Transaction with prices > 0 | Saved; log shows `subtotal` and `total` | Ok | Closes R4 for `beforeSubmit` |
| 6 | Header-only edit of a historical transaction with a zero line | Blocked | Ok | Accepted risk R1 |
| 7 | CSV import with a zero line | Not blocked | Ok | UI only by design |

Final risks:

| Risk | Basis | Consequence |
|---|---|---|
| R1: historical records with zero lines | Rule applies to every UI save, header-only edits included | Any UI edit of such a record, including posted Invoices, is blocked |
| Invoice from a Sales Order with zero lines | Lines locked by Slice 2 | The Invoice cannot be saved until the Sales Order is fixed |
| `itemtype` values not individually confirmed | Not reported from account logs | An unexpected value is not checked |
| UI only | RN-12 | CSV, web services and scripts not covered |

Findings:
- `subtotal` and `total` are readable in `beforeSubmit` (case 5).


### Slice 5.2 — Nonzero-sale warning, Client Script `saveRecord` (commit `39c6a10`)
Reference: RN-03. README §2.10. The requester approved the slice; individual case results were not reported.

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 1 | Estimate 384: committed zero line, save | Alert; save cancelled; data kept | Pending | Slice approved; individual result not reported |
| 2 | Same as 1 with the zero line still in edit | Record whether the alert or the UE error page appears | Pending | Outcome not reported (risk 1 open) |
| 3 | Cash Sale with a zero line | Alert | Pending | Individual result not reported |
| 4 | Group with a zero component | Alert names only the component line | Pending | Individual result not reported |
| 5 | Transaction with prices > 0 | Saved; console `lineasEnCero=[]` | Pending | Individual result not reported |
| 6 | Invoice 385 from a Sales Order with prices > 0 | Saved; line lock unchanged | Pending | Individual result not reported |

Final risks:

| Risk | Basis | Consequence |
|---|---|---|
| Open line not committed before `saveRecord` | Not confirmed in the account | A zero line still in edit gets the UE error page instead of the alert |
| Fails open | Design | On error the save proceeds; the UE blocks it |
| Depends on the margin CS position in Scripted Records | Platform limit of 10 client scripts | If moved down, the warning stops (position level 1 per requester) |

Findings:
- Header totals stay a server-only check; they can be recalculated after the line commit.


### Slice 6 — Preserve values through transformations (commit `f96b4c1`, no code)

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 1 | Estimate 384 → Sales Order 386 | Price level, rate and amount preserved; special form kept | Ok | Verified with the Slice 4 tests |
| 2 | Sales Order 386 → Invoice 385 | Values consistent; special form kept | Ok | Requester, 2026-12-02 |

Final risks:

| Risk | Basis | Consequence |
|---|---|---|
| Special form on transforms is account configuration | Inline, non-editable form field (README §6) | If the configuration changes, special rules stop applying to transformed records |

| Subsidiary re-pricing path on a locked normal Invoice | `convertLinesForCustomerType` (K6 closure) | Accepted risk |
| Normal Invoice form freight-term field locked manually | Account configuration (README §6) | If unlocked, the margin Client Script can re-price a locked Invoice |

Findings:
- Transforms keep values natively; no code needed.
- Special forms have no freight-term field, which closes K6 on special forms.


### Slice 7.1 — Approval state (commit `02dea50`)
Reference: RN-05, RN-07, RN-08. README §2.11.

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 1 | Create Estimate 384 | Status `Pendiente` | Ok | 2026-12-04 |
| 2 | Set a 384 to `Aprobada` manually, edit and save | Back to `Pendiente` | Ok | 2026-12-04 |
| 3 | Transform 384 → 386 | Sales Order Pending Approval | Ok | Confirms R1 |
| 4 | Approve the 386 natively, then edit | Back to Pending Approval | Ok | Confirms R1 |
| 5 | Edit a 386 that has an Invoice | `ERR_OV_ESPECIAL_NO_EDITABLE` | Ok | 2026-12-04 |
| 6 | Inline edit of a 384/386 from a list | Back to pending | Ok | Confirms R2 |
| 7 | Estimate/Sales Order on a normal form | No change | Ok | 2026-12-04 |

Final risks:

| Risk | Basis | Consequence |
|---|---|---|
| Native Close on a later-status 386 untested | If Close fires EDIT, the guard blocks it | Closing a fulfilled/billed special Sales Order could be blocked |
| List values matched by name | No hard-coded ids | Renaming `Pendiente`/`Aprobada` breaks the approval state |
| Any UI save resets to pending | RN-07 | The approval action must run outside the UI context (Slice 7.2) |
| List value id resolution failure | `resolveEstimateStatusId` by name, cached per execution | The field stays empty (reads as pending) and `[CM_ERROR] resolveEstimateStatusId` is logged |
| Field must be on form 384 | Account prerequisite | Without it, the state is not visible to users |

Findings:
- SDF: displaytype `INLINE` is invalid for the field; `LOCKED` used.
- SDF: list name limited to 30 characters ("Aprobación Cotiz. Especial").
- SDF: the first deploy could not resolve the field's `selectrecordtype` to the new list in the same deploy; fixed with a two-pass deploy (list first).
- The project's own objects must not be listed as manifest dependencies.
- The 7.1 docs were left out of `02dea50` and committed with 7.2.


### Slice 7.2 — Approval action, Suitelet (commit `13d78ba`)
Reference: RN-05, RN-06 (amended 2026-12-04), RN-11. README §2.12.

Version 1 (Administrator criterion included):

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 1 | User 1828 (not Administrator) approves a pending 384 | `Aprobada`; button disappears | Dismiss | Superseded by v2 case 1 |
| 2 | Same with a pending 386 | Pending Fulfillment; native Approve hidden | Dismiss | Superseded by v2 case 2 |
| 3 | User not listed and not Administrator | No button; URL says "No está autorizado" | Dismiss | Superseded by v2 case 3 (now includes Administrators) |
| 4 | User with Administrator role | Sees the button and can approve | Dismiss | Administrator criterion removed by the requester (2026-12-04) |
| 5 | Record already approved | No button; URL says "no está pendiente" | Dismiss | Superseded by v2 case 4 |
| 6 | Approve a 386 from the native approval list | `ERR_OV_ESPECIAL_APROBACION_NATIVA`; normal SO approves | Dismiss | Superseded by v2 case 5 |
| 7 | Malformed JSON parameter | 1828 cannot approve; an Administrator can | Dismiss | Administrator criterion removed; replaced by v2 case 6 |
| 8 | Edit an approved record | Back to pending | Dismiss | Superseded by v2 case 7 |
| 9 | Normal-form Estimate/Sales Order | No button; native approval unchanged | Dismiss | Superseded by v2 case 8 |

Version 2 (approvers = JSON list only):

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 1 | User 1828 opens a pending 384 → Aprobar → Confirm | `Aprobada`; button disappears | Ok | First run: button did nothing and the direct URL showed "Solicitud inválida…"; fixed (see findings). Note: the confirmation-page Total showed "1740" instead of currency; fixed to `$1,740.00` |
| 2 | Same with a pending 386 | Pending Fulfillment; native Approve hidden | Ok | 2026-12-04 |
| 3 | User not in the list, Administrator included | No button; URL says "No está autorizado" | Ok | 2026-12-04 |
| 4 | Record already approved | No button; URL says "no está pendiente" | Ok | 2026-12-04 |
| 5 | Approve a 386 from the native approval list | `ERR_OV_ESPECIAL_APROBACION_NATIVA`; normal SO approves | Ok | 2026-12-04 |
| 6 | Parameter set to `["1828"` (malformed JSON) | Nobody can approve; value restored afterwards | Ok | 2026-12-04 |
| 7 | Edit an approved record | Back to pending | Ok | 2026-12-04 |
| 8 | Normal-form Estimate/Sales Order | No button; native approval unchanged | Ok | 2026-12-04 |

Final risks:

| Risk | Basis | Consequence |
|---|---|---|
| Empty or malformed approver list | Strict JSON, no fallback (RN-11) | Nobody can approve until fixed in Custom Preferences |
| Suitelet failure blocks all special Sales Order approvals | Native approval is blocked on special forms | Rollback: redeploy the UE from `02dea50` |
| Native approval rules re-run on save to `B` | Platform behavior (credit hold, etc.) | Approval rejected; the Suitelet shows the NetSuite error |
| UE reads the list through `N/config` company preferences | Confirmed indirectly (button shown to a listed user) | If it fails, nobody sees the button; the Suitelet URL still works for listed users |
| Whether the Suitelet save to `B` fires EDIT or APPROVE | Not established | No effect: both guards ignore the SUITELET context |
| Server `beforeLoad` read of `orderstatus` in VIEW | Browser read verified; server keeps the `statusref` fallback | If both fail, the `Aprobar` button does not appear on the Sales Order |

Findings:
- `form.addButton` renders `functionName` as `onclick="require([], function(){ <functionName>(); })"`: NetSuite appends `()`, so the handler must be a function expression (`buildRedirectHandler`). A first diagnosis based on quotes was wrong.
- The direct Suitelet URL without `sads_rectype`/`sads_recid` answers "Solicitud inválida…" (expected).
- Native Sales Order Approve button: `id="approve"` (verified HTML).
- `orderstatus` reads `A` in VIEW and EDIT in the browser; `getText` returns `"A"` in VIEW.
- With `runasrole` ADMINISTRATOR, `runtime.getCurrentUser().role` may report the execution role; roles are never used for authorization.
- `form.removeButton` gives no error for an unknown id, so a wrong id leaves no trace in the log.
- Self-approval is allowed; the approver parameter default is `["1828"]` (Company setting, Setup > Company > General Preferences > Custom Preferences).


### Slice 7.3 — Transform-only origin (commit `c86d176`)
Reference: RN-15. README §2.13.

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 1 | Approved 384 → Create Sales Order | 386 opens and saves, Pending Approval | Ok | 2026-12-05 |
| 2 | Approved 386 → Bill | 385 opens and saves | Ok | 2026-12-05 |
| 3 | New Sales Order on form 386 (or URL `cf=386`) | Error page `ERR_ESPECIAL_ORIGEN_INVALIDO` | Ok | 2026-12-05 |
| 4 | New Invoice on form 385 | Same error, Invoice text | Ok | 2026-12-05 |
| 5 | Make Copy of a 386 | Error at load or save | Ok | Stage (load or save) not recorded |
| 6 | Make Copy of a 385 | Error | Ok | Stage not recorded |
| 7 | Normal-form Sales Order and Invoice, new and transformed | No change | Ok | 2026-12-05 |

Final risks:

| Risk | Basis | Consequence |
|---|---|---|
| R1: `createdfrom` in `beforeLoad` on transforms | Not established which path ran (direct read or `transform` parameter fallback) | Behavior correct either way; check the `assertSpecialOrigin` log |
| R4: UI only | Requester decision 2026-12-04 | CSV, web services and scripts can create a special Sales Order or Invoice directly |

Findings: none beyond the risks above.


### Slice 8 — Transform only when approved (commit `2a92ae1`)
Reference: RN-09 (amended by the requester, 2026-12-05). README §2.14.

Version 1 (transform, delete and void blocked):

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 1 | VIEW of a pending 384 | No "Crear orden de venta"; "Aprobar" visible for authorized users | Dismiss | Superseded by v2 case 1 |
| 2 | URL transform of the pending 384 to a Sales Order | `ERR_ESPECIAL_ORIGEN_PENDIENTE` | Dismiss | Superseded by v2 case 2 |
| 3 | Approve the 384 and create the 386 | Works as in 7.3 | Dismiss | Superseded by v2 case 3 |
| 4 | Edit the pending 386 | No "Anular" button | Dismiss | Void restriction removed by the requester (2026-12-05) |
| 5 | Delete the pending 386 and the pending 384 | `ERR_ESPECIAL_PENDIENTE_ACCION` | Dismiss | Delete restriction removed by the requester (2026-12-05) |
| 6 | Cancel Order on the pending 386 | Allowed | Dismiss | Superseded by v2 case 6 (no code involved) |
| 7 | Approve the 386 and bill it | Works; log shows `statusref` | Dismiss | Superseded by v2 case 5 |
| 8 | Edit an approved Sales Order/Estimate | "Anular" visible; `voided` logged | Dismiss | Void detection removed by the requester (2026-12-05) |
| 9 | Normal forms: view, edit, delete, void, transform | No change | Dismiss | Superseded by v2 case 7 |

Version 2 (transform only):

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 1 | VIEW of a pending 384 | No "Crear orden de venta" | Ok | 2026-12-05 |
| 2 | URL transform of the pending 384 to a Sales Order | Error page `ERR_ESPECIAL_ORIGEN_PENDIENTE` | Ok | Tested with a real pending Estimate via `salesord.nl?transform=estimate&id=…&e=T&memdoc=0` |
| 3 | Approve the 384 and create the 386 | Works | Ok | 2026-12-05 |
| 4 | URL Invoice of a pending 386 | `ERR_ESPECIAL_ORIGEN_PENDIENTE`, or NetSuite refuses natively | Ok | Which control rejected it was not recorded |
| 5 | Approve the 386 and bill it (385) | Works | Ok | `statusref` value from `readSourcePending` log not reported |
| 6 | Delete, void and cancel pending special records | Native behavior | Ok | 2026-12-05 |
| 7 | Normal forms | No change | Ok | 2026-12-05 |

Final risks:

| Risk | Basis | Consequence |
|---|---|---|
| `statusref` lookup on the Sales Order source not confirmed | Case 4 did not record which control rejected | If the lookup fails, the Invoice is allowed (logged) and protection relies on NetSuite not billing a pending Sales Order |
| Special targets only | Requester decision 2026-12-05 | A Cash Sale or normal-form Invoice/Sales Order created by URL from a pending special record is not blocked |
| Delete and void not restricted | RN-09 amended | A pending special record can be deleted or voided |
| UI only | RN-12 | CSV, web services and scripts not covered |

Findings:
- The native Anular button is `id="void"` (`onclick="return(doVoid(false));"`) and exists only in edit mode (requester).
- No User Event VOID type exists; void detection was never tested because the requirement was removed.
- If version 1 was deployed, `SE_Pending_Action_Rules.js` may remain in the File Cabinet (a deploy does not delete files); no script loads it.
- Transform URLs used for testing: `salesord.nl?transform=estimate&id=<estimate>&e=T&memdoc=0` and `custinvc.nl?transform=salesord&id=<salesorder>&e=T&memdoc=0` (NetSuite pattern; confirm against the native button URL).


### Slice 9 — Shared Logger integration (Dismissed)
Slice dismissed by the requester (2026-12-05): not to be implemented. No code, no account cases. The Special Quotations scripts keep native `N/log` (`log.audit`/`log.debug` with the `[CM_*]` prefixes).

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 1 | Logger calls persist under `Módulo de Cotizaciones Especiales` for the execution roles | Log records created with the new category | Dismiss | Slice dismissed by the requester (2026-12-05) |
| 2 | Unknown label does not fall back silently to `Custom Module` | Category resolved | Dismiss | Slice dismissed by the requester (2026-12-05) |
| 3 | Logger record and File Cabinet overflow permissions for roles 1027 and 1020 | Writes succeed | Dismiss | Slice dismissed by the requester (2026-12-05) |

Findings recorded before the dismissal (README §4.5, §5.2):
- The category `Módulo de Cotizaciones Especiales` is not yet in `customlist_sads_fama_module_type` nor in the Logger `MODULE_LABELS` allowlist; an unknown label silently falls back to `Custom Module`.
- `Facturama_Integration/` is outside the `sistema_margenes/*` deploy path; the Logger file needs an explicit deploy path.
- Messages over 3,900 characters overflow to a File Cabinet file in folder `-15`; Logger failures fall back to `N/log`.

---

## 6. Single-transformation rule
Reference: `planes/Single_Transformation/2026-12-05_single_transformation_slices.md`. Draft; requester review pending. No cases yet.

---

## 7. Form rule exemptions (FRE-01)
Reference: `planes/Form_Rule_Exemptions/2026-12-08_form_rule_exemptions_slices.md`. Approved and closed 2026-12-08.

### Slice 1/3 — Pure rule and Jest (commit `5734658`)
| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 1 | Empty, blank, `null`, `[]` parameter | `{ ok: true, ids: [] }` | Ok | Local Jest, 2026-12-08 |
| 2 | `["123", 456]` | `['123','456']` | Ok | Local Jest, 2026-12-08 |
| 3 | Trimmed entries and duplicates | Single `'123'` | Ok | Local Jest, 2026-12-08 |
| 4 | `["384","385","386"]` | Kept as listed (no ID filter, requester decision) | Ok | Local Jest, 2026-12-08 |
| 5 | Malformed JSON, object, number, string, `"abc"`, `-1`, `1.5`, `0`, blank, `null`, nested array, one bad entry | `ok: false`, `ids: []`, error text | Ok | Local Jest, 2026-12-08 |
| 6 | `isExemptForm` with string, number, `[{value}]`, unlisted, empty form, empty list | Match only listed non-empty forms | Ok | Local Jest, 2026-12-08 |

Final risks:

| Risk | Basis | Consequence |
|---|---|---|
| Local tests only | Pure module, not called by any script yet | Account behavior is tested in slices 2/3 and 3/3 |
| No ID filter | Requester decision, 2026-12-08 | A special form ID listed by mistake is exempt as written |

Findings:
- Parsing is strict and fails closed: one invalid entry voids the whole list.

### Slice 2/3 — Client, `CS_Margin_System.js` `saveRecord` and `validateLine` (commit `4c1beb6`)
Reference: FRE-01. Parameter `custscript_alm_cs_exempt_forms` (company preference). Until slice 3/3 the server still blocks the save on listed forms (`ERR_VENTA_MONTO_CERO`, `ERR_INCONSISTENCIA_TARIFA_SUBTOTAL`); that is expected.

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 1 | Parameter empty; Invoice on the Carta Porte form with a rate 0 line | Client alert "Venta en 0.00 no permitida"; save cancelled (current behavior) | Ok | Requester, 2026-12-08 |
| 2 | Parameter `["<Carta Porte form ID>"]`; same Invoice, save | No client alert; console `[CM_DEBUG] Formulario exento (FRE-01): saveRecord ...`; server error page `ERR_VENTA_MONTO_CERO` | Ok | Requester, 2026-12-08 |
| 3 | Listed form: line with amount ≠ rate × qty, commit the line | No "Inconsistencia de Línea" alert; line commits | Ok | Requester, 2026-12-08 |
| 4 | Listed form: rate 0 typed by hand on a line | Record whether the rate stays 0 or reverts to the base price | Ok | Requester, 2026-12-08; reported Ok, no revert to the base price reported |
| 5 | Listed form: discount above the limits | "Restricción de Margen Comercial" alert still blocks | Dismiss | 2026-12-08: discounts do not apply on the Carta Porte form (requester); hierarchy unchanged in code |
| 6 | Unlisted normal form: rate 0 line and inconsistent line | Both alerts as today | Ok | Requester, 2026-12-08 |
| 7 | Parameter `["abc"]` or malformed JSON; Carta Porte form | Rules apply (alerts as case 1); console `[CM_ERROR] custscript_alm_cs_exempt_forms inválido` | Ok | Requester, 2026-12-08 |
| 8 | Listed Invoice created from a Sales Order | Insert/remove line and "Copy previous" still blocked (§2.7) | Ok | Requester, 2026-12-08 |

Final risks:

| Risk | Basis | Consequence |
|---|---|---|
| Server still blocks listed forms | Slice 3/3 pending | Carta Porte Invoices with a zero line cannot be saved until slice 3/3 is deployed |
| Two independent parameters | Design (requester) | The CS and UE lists must match; a CS-only entry leaves the server blocking |
| Listed forms accept 0.00 and inconsistent lines in the client | Requirement FRE-01 | The client no longer catches entry errors on those forms |
| Case 4 reported as Ok without detail | Requester report | No revert reported; not confirmed on other price levels |

Findings:
- The Carta Porte form has no discounts, so the hierarchy case was not executable there.
- A malformed parameter fails closed in the account (case 7).

### Slice 3/3 — Server, `UE_Margin_System_Keeper.js` `beforeSubmit` (tested 2026-12-08)
Reference: FRE-01. Parameter `custscript_alm_ue_exempt_forms` (company preference); keep it equal to `custscript_alm_cs_exempt_forms`. Execution log titles: `[CM_DEBUG] Formulario exento (FRE-01)`, `[CM_ERROR] custscript_alm_ue_exempt_forms inválido`.

| # | Case | Expected result | Status | Notes |
|---|---|---|---|---|
| 1 | Both parameters `["<Carta Porte form ID>"]`; new Invoice (CREATE) on that form with a rate 0 line, save | Saved; log `[CM_DEBUG] Formulario exento (FRE-01)` | Ok | Requester, 2026-12-08; Confirms `customform` is readable on CREATE |
| 2 | Same, EDIT an existing Carta Porte Invoice with a zero line, save | Saved | Ok | Requester, 2026-12-08 |
| 3 | Listed form: line with amount ≠ rate × qty, save | Saved; no `ERR_INCONSISTENCIA_TARIFA_SUBTOTAL` | Ok | Requester, 2026-12-08 |
| 4 | Unlisted normal form with a zero line | `ERR_VENTA_MONTO_CERO` as today | Ok | Requester, 2026-12-08; Rate 0 may not be enterable on normal forms (Slice 5.1 case 1) |
| 5 | UE parameter `["abc"]`, CS parameter valid; Carta Porte Invoice with a zero line | No client alert; server `ERR_VENTA_MONTO_CERO`; log `[CM_ERROR] custscript_alm_ue_exempt_forms inválido` | Ok | Requester, 2026-12-08; Fails closed |
| 6 | UE parameter empty, CS parameter listed | Server `ERR_VENTA_MONTO_CERO` | Ok | Requester, 2026-12-08; Mismatched parameters |
| 7 | Listed Invoice created from a Sales Order: edit and remove a line, save | `ERR_FACTURA_LINEAS_BLOQUEADAS` (§2.7 still first) | Ok | Requester, 2026-12-08 |
| 8 | Listed Invoice created from a Sales Order on a normal form with a zero line | Record the result: the source Sales Order form must also be listed for the Sales Order itself to save | Ok | Requester, 2026-12-08; Plan risk 5 |

Final risks:

| Risk | Basis | Consequence |
|---|---|---|
| Listed forms accept 0.00 sales and inconsistent lines in the UI | Requirement FRE-01 | Entry errors reach the record; control falls to the user and to external stamping validations (not verified in this project) |
| Two independent parameters | Requester requirement | A form only in the CS list is blocked by the server; a form only in the UE list is blocked by the client |
| A special form ID listed by mistake | No ID filter (requester decision) | Special Estimates/Sales Orders could save at 0.00 (§2.9 depends on the nonzero rule) |
| Case 8 reported as passed without detail | Requester report | Source Sales Order behavior with a zero line not recorded |
| UI and non-UI | `assertNonzeroSale` was UI only; the consistency check had no context filter | On listed forms CSV, web services and scripts also skip the consistency check |

Findings:
- `customform` is readable in UE `beforeSubmit` on CREATE and EDIT (cases 1 and 2).
- The Invoice line lock (§2.7) still runs first on listed forms (case 7).
- `src/deploy.xml` was committed in `4c1beb6` with a single object path; per-slice deploy scopes must not be committed.
