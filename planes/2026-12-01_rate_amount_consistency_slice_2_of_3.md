# Slice 2 of 3 — Fix K4: term-change recalculation produces consistent amount + surcharge

## Control

| Field | Value |
|---|---|
| Date | 2026-12-01 |
| Requirement (parent) | Add consistency validation between Tarifa (`rate`) and Subtotal (`amount`) on the transaction item sublist |
| Slice | 2 of 3 |
| Status | Ready for implementation |
| Project | Almetal Integrated Margin and Cutting Surcharge System |

> **Synthetic Requirement** — a self-contained restatement of the goal, scoped to this slice only, so it can be understood and verified without reading the parent requirement.

## Synthetic Requirement

Make the stricter-delivery-term recalculation (`processLineRecalculation`) produce lines that satisfy `amount = rate × quantity` and **preserve the cutting surcharge**, so a term change never leaves an inconsistent or underpriced line. This closes known issue **K4** and is a prerequisite so that the server-side guard added in Slice 3 does not block a working flow.

## Context (minimum needed)

- **File:** `src/FileCabinet/SuiteScripts/sistema_margenes/CS_Margin_System.js`.
- **Bug (K4):** `processLineRecalculation` sets `price = -1`, `rate = result.finalPrice` and `custcol_margen_aplicado`, but never sets `amount` and ignores the cutting surcharge. After the term change, `amount` is stale and no longer equals `rate × quantity`.
- The surcharge logic is currently inline in `evaluateLineRules` (banderas `custcol_drt_sobre_cargo` / `custcol_sang_item_solicitar_corte`, `units` vs `custcol_drt_unidad_stock`, unit text in `m|mt|mts|m2`, `custcol_sang_hidden_item_largo`, `globalState.configSobrecargos`). It must be reused, not duplicated.

## Changes

### 1. Extract a shared surcharge helper in `CS_Margin_System.js`

```javascript
const computeCutSurcharge = (rec, precioBaseReal) => {
    const idUnidadTransaccion = rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'units' });
    const idUnidadBase = rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_drt_unidad_stock' });
    const textoUnidad = (rec.getCurrentSublistText({ sublistId: 'item', fieldId: 'units' }) || '').toLowerCase();
    const solicitarCorte = rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_sang_item_solicitar_corte' }) === true;
    const aplicaSobreCargo = rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_drt_sobre_cargo' }) === true;

    if (!(aplicaSobreCargo && solicitarCorte && idUnidadTransaccion && idUnidadBase && (idUnidadTransaccion !== idUnidadBase))) {
        return 0;
    }

    const unidadesValidasParaCorte = ['m', 'mt', 'mts', 'm2'];
    if (!unidadesValidasParaCorte.includes(textoUnidad)) {
        return 0;
    }

    return surchargeCore.calculateSurcharge({
        precioBase: precioBaseReal,
        quantity: parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'quantity' })) || 0,
        largoArticulo: parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_sang_hidden_item_largo' })) || 0,
        solicitarCorte,
        aplicaSobreCargo,
        configSurcharge: globalState.configSobrecargos
    });
};
```

### 2. Refactor `evaluateLineRules` to use the helper

Replace the inline surcharge block with:

```javascript
const montoCargoFisico = computeCutSurcharge(rec, precioBaseReal);
```

Behavior is identical except debug logging is consolidated.

### 3. Fix `processLineRecalculation` (inside the `if (result.isValid)` branch)

```javascript
if (result.isValid) {
    const qty = parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'quantity' })) || 0;
    const surcharge = computeCutSurcharge(rec, precioBaseReal);

    const montoTotalFinal = Math.round(((result.finalPrice * qty) + surcharge + Number.EPSILON) * 100) / 100;
    const rateEquivalente = qty > 0
        ? Math.round((montoTotalFinal / qty + Number.EPSILON) * 100) / 100
        : result.finalPrice;

    rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'price', value: -1, ignoreFieldChange: true });
    rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'rate', value: rateEquivalente, ignoreFieldChange: true });
    rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'amount', value: montoTotalFinal, ignoreFieldChange: true });
    rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_margen_aplicado', value: result.appliedMargin, ignoreFieldChange: true });
    rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_sang_monto_sobrecargo_apli', value: surcharge, ignoreFieldChange: true });
}
```

## Acceptance Criteria

- After a stricter-term recalculation, every affected line satisfies `amount = rate × quantity` within tolerance.
- The cutting surcharge is preserved in `amount` and `custcol_sang_monto_sobrecargo_apli`.
- `evaluateLineRules` behavior (surcharge value and final line totals) is unchanged.

## Verification

- Re-read callers: `evaluateLineRules` is called from `fieldChanged` and `postSourcing`; `processLineRecalculation` from `handleTermsChange`.
- Run `suitecloud project:validate`.

## Out of scope

- Server-side validation — handled in Slice 3.
- Client-side `validateLine` guard — handled in Slice 1.
- Changing the surcharge tier math itself (K5 is a separate issue).
