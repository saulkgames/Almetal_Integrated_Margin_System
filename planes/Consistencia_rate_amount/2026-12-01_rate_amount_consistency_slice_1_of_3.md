# Slice 1 of 3 — Client-side rate/amount consistency validation

## Control

| Field | Value |
|---|---|
| Date | 2026-12-01 |
| Requirement (parent) | Add consistency validation between Tarifa (`rate`) and Subtotal (`amount`) on the transaction item sublist |
| Slice | 1 of 3 |
| Status | Ready for implementation |
| Project | Almetal Integrated Margin and Cutting Surcharge System |

> **Synthetic Requirement** — a self-contained restatement of the goal, scoped to this slice only, so it can be understood and verified without reading the parent requirement.

## Synthetic Requirement

Provide a single, shared decision helper that tells whether a transaction line's `amount` equals `rate × quantity` within the system's 2-decimal rounding tolerance, and enforce it in the Client Script's `validateLine` so that **no priced line can be committed while inconsistent** (blocked with a user alert). The helper must be the one source of truth for the rule (no duplication).

## Context (minimum needed)

- **Rule:** `|amount − rate × quantity| <= tolerance`, where `tolerance = max(0.01, 0.01 × quantity)`.
  - The `0.01 × quantity` bound absorbs the rounding the margin system already applies to `rate` (`rate = round2(amount / qty)` can drift up to `0.005 × qty`).
  - The `0.01` floor avoids a zero tolerance when `quantity === 0`.
- **Files:**
  - `src/FileCabinet/SuiteScripts/sistema_margenes/CM_Margin_System_Core.js` — pure module already imported by both scripts as `core`.
  - `src/FileCabinet/SuiteScripts/sistema_margenes/CS_Margin_System.js` — `validateLine` entry point.
- **Fields (item sublist):** `rate`, `amount`, `quantity`, `itemtype`.

## Changes

### 1. `CM_Margin_System_Core.js` — add pure helper

Add and export `isLineAmountConsistent`:

```javascript
/**
 * Verifies a transaction line's amount equals rate × quantity within the
 * 2-decimal rounding tolerance the margin system applies to `rate`.
 * @param {Object} params
 * @param {number} params.rate
 * @param {number} params.amount
 * @param {number} params.quantity
 * @returns {boolean} true when the line is consistent.
 */
const isLineAmountConsistent = ({ rate = 0, amount = 0, quantity = 0 } = {}) => {
    const expected = rate * quantity;
    const tolerance = Math.max(0.01, 0.01 * quantity);
    return Math.abs(amount - expected) <= tolerance;
};
```

Change the module return to include it:

```javascript
return { validateMarginRule, isSubsidiaryCustomer, isLineAmountConsistent };
```

### 2. `CS_Margin_System.js` — enforce in `validateLine`

Keep the early `return true` for `sublistId !== 'item'`, `isRecalculating`, and `isLoadingCustomer`. Skip `Group`/`Kit`/`EndGroup`. Then run the consistency guard **before** the margin hierarchy, so it also covers subsidiary and 0%-discount lines:

```javascript
const validateLine = (context) => {
    const { currentRecord: rec, sublistId } = context;

    if (sublistId !== 'item') return true;
    if (globalState.isRecalculating) return true;
    if (globalState.isLoadingCustomer) return true;

    const itemType = rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'itemtype' });
    if (itemType === 'Group' || itemType === 'Kit' || itemType === 'EndGroup') return true;

    // Consistency guard: applies to every priced line (subsidiary and 0% included).
    const rate = parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'rate' })) || 0;
    const amount = parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'amount' })) || 0;
    const quantity = parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'quantity' })) || 0;
    if (!core.isLineAmountConsistent({ rate, amount, quantity })) {
        dialog.alert({
            title: 'Inconsistencia de Línea',
            message: `El subtotal (${amount}) no corresponde a Tarifa (${rate}) × Cantidad (${quantity}). Revisa la línea.`
        });
        return false;
    }

    if (globalState.esSubsidiaria) return true;

    const descSolicitado = parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_mergn_desc_solicitado' })) || 0;
    if (descSolicitado === 0) return true;

    // ... existing margin hierarchy unchanged ...
};
```

## Acceptance Criteria

- A non-Group/Kit/EndGroup line whose `amount` differs from `rate × quantity` by more than the tolerance is blocked on commit with an alert.
- Consistent lines commit normally, including subsidiary lines and 0%-discount lines.
- Group/Kit/EndGroup lines, and lines committed while `isRecalculating` or `isLoadingCustomer` are set, are not affected.

## Verification

- Re-read `validateLine` (a NetSuite entry point; no internal callers).
- Run `suitecloud project:validate`.

## Out of scope

- Server-side (`beforeSubmit`) enforcement — handled in Slice 3.
- Fixing `processLineRecalculation` (K4) — handled in Slice 2.
- Auto-correcting `amount`; the requirement is to block, not repair.
