# Form Rule Exemptions — Slice Plan

## Control

- Date: 2026-12-08
- Status: Closed (2026-12-08)
- Source reference: `FRE-01` (requester requirement, 2026-12-08; no external ticket)
- Layer: Cross-cutting (README §0): configurable exception to the nonzero-sale rule (§2.10) and to the Margin System line-amount consistency (§2.6)
- TESTS section: §7

## Requirement (FRE-01)

Carta Porte invoices carry two lines (Carta Porte breakdown and invoice breakdown); one of them has rate 0. The nonzero-sale rule and the rate × quantity consistency check block that workflow.

- One script parameter on `customscriptcs_margin_system` and one on `customscriptue_margin_system_keeper`, each holding a JSON array of transaction form internal IDs.
- On a listed form, only two rules are skipped, client and server: nonzero sale (CS `saveRecord`, UE `assertNonzeroSale`) and line-amount consistency (CS `validateLine`, UE `beforeSubmit` line loop).
- Everything else keeps running on listed forms: Invoice item-line lock (§2.7), discount hierarchy, pricing, intercompany, injections, buttons, Special Quotations rules.
- The list is applied as written; no form ID gets special handling (requester decision, 2026-12-08).
- Parameter level: company preference (Setup > Company > General Preferences > Custom Preferences).

## Design

| Item | Definition |
|---|---|
| CS parameter | `custscript_alm_cs_exempt_forms`, TEXT, COMPANY, empty default |
| UE parameter | `custscript_alm_ue_exempt_forms`, TEXT, COMPANY, empty default |
| Format | JSON array of form IDs, e.g. `["123","456"]`; digit strings or positive integers; empty = no exemptions |
| Failure | Malformed JSON, non-array or non-numeric entry → the whole list is invalid, no exemptions (rules apply), `[CM_ERROR]` log |
| Form signal | CS `currentRecord.getValue('customform')`; UE `beforeSubmit` `newRecord.getValue('customform')`; empty → not exempt |
| Pure module | `src/FileCabinet/SuiteScripts/sistema_margenes/Form_Rule_Exemptions/domain/FRE_Form_Exemption_Rules.js` (no `N/*`): `CS_PARAMETER`, `UE_PARAMETER`, `parseExemptFormIds(raw)`, `isExemptForm(ids, formId)` |

`parseApproverIds` (Special Quotations) has the same format but is not reused, to keep the exemption independent of Special Quotations.

## Slices

| # | Slice | Acceptance | Status |
|---|---|---|---|
| 0 | Plan, README §9, TESTS §7 (docs only) | Drift check clean | Delivered (with slice 1/3, commit `5734658`) |
| 1/3 | Pure rule + Jest | `npm test` green: empty/blank → `[]`; `["123", 456]` → `['123','456']`; duplicates removed; malformed JSON, object, `"abc"`, `-1`, `1.5` → `ok:false`; `isExemptForm` with string, number and `[{value}]`; empty form → `false` | Delivered (commit `5734658`) |
| 2/3 | Client: `CS_Margin_System.js` + CS parameter | On a listed form a zero or inconsistent line commits and the client does not cancel the save; the server still blocks until slice 3; unlisted forms unchanged | Delivered (commit `4c1beb6`) |
| 3/3 | Server: `UE_Margin_System_Keeper.js` + UE parameter | On a listed form an Invoice with a zero line saves; unlisted forms blocked as today; malformed JSON → blocked | Tested and approved (2026-12-08, 8/8) |

Order: client before server, so the server stays the authority while slice 2 is tested. One commit per slice after code and test approval; message cites `FRE-01, slice N/3`.

## Risks

| Statement | Basis | Consequence |
|---|---|---|
| A rate 0 typed by hand on a normal form can still be reverted | CS `evaluateLineRules` restores the base price when `price = -1` with no discount or surcharge (README §2.10) | If the Carta Porte zero line is typed by hand, the exemption is not enough; confirmed in the slice 2 test; a fix needs a new slice |
| Listed forms accept 0.00 sales and inconsistent lines in the UI | Rules §2.10 and §2.6 no longer apply to those IDs | Entry errors reach the record; control falls to the user and to external stamping validations (not verified here) |
| A special form ID (384/386) listed by mistake | No ID filter (requester decision); on special forms the nonzero rule is the only stop for lines that start at rate 0 (§2.9) | Special Estimates/Sales Orders could save at 0.00 |
| Two independent parameters | Requester requirement | CS exempt and UE not → server blocks (safe); UE exempt and CS not → client blocks |
| Invoice from a Sales Order with a zero line | §2.7 locks the lines; §2.10 applies to the Sales Order | The source Sales Order form must also be listed |
| Carta Porte form IDs | Not in the repository | Entered by the requester in company preferences; never hard-coded |
