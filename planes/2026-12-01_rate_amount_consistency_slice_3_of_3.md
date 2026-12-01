# Slice 3 of 3 — Server-side rate/amount consistency validation

## Control

| Field | Value |
|---|---|
| Date | 2026-12-01 |
| Requirement (parent) | Add consistency validation between Tarifa (`rate`) and Subtotal (`amount`) on the transaction item sublist |
| Slice | 3 of 3 |
| Status | Ready for implementation |
| Project | Almetal Integrated Margin and Cutting Surcharge System |

> **Synthetic Requirement** — a self-contained restatement of the goal, scoped to this slice only, so it can be understood and verified without reading the parent requirement.

## Synthetic Requirement

Add an authoritative server-side guard in `beforeSubmit` that blocks saving a transaction whenever any priced line has an inconsistent `amount` vs `rate × quantity` (beyond tolerance). The guard must cover **all** priced lines — including subsidiary customers — while subsidiary customers remain exempt from the margin-discount hierarchy (which they already are).

## Context (minimum needed)

- **File:** `src/FileCabinet/SuiteScripts/sistema_margenes/UE_Margin_System_Keeper.js`.
- Reuses `core.isLineAmountConsistent` (added in Slice 1); `UE_Margin_System_Keeper.js` already imports `core`.
- Current `beforeSubmit` returns **early** when the customer is subsidiary (`if (esSubsidiaria) return;`), which would skip any consistency check. The line iteration must be moved **before** that early return, with the hierarchy checks still gated per-line by `esSubsidiaria`.
- **Error name (new):** `ERR_INCONSISTENCIA_TARIFA_SUBTOTAL`.

## Changes

Restructure `beforeSubmit` as follows (hierarchy checks A/B/C remain unchanged):

```javascript
const beforeSubmit = (context) => {
    if (context.type !== context.UserEventType.CREATE && context.type !== context.UserEventType.EDIT) return;

    const newRecord = context.newRecord;

    try {
        const limiteUsuario = parseFloat(newRecord.getValue({ fieldId: 'custbody_curr_user_discount_limit' })) || 0;
        let reduccionServicio = parseFloat(newRecord.getValue({ fieldId: 'custbody_cust_serv_lvl' })) || 0;
        if (reduccionServicio > 1) {
            reduccionServicio = reduccionServicio / 100;
        }

        let limiteCliente = 0;
        const customerId = newRecord.getValue({ fieldId: 'entity' });
        let esSubsidiaria = false;
        if (customerId) {
            const customerData = search.lookupFields({
                type: search.Type.CUSTOMER,
                id: customerId,
                columns: ['custentity_maxdiscount_margin_percent', 'custentity_alm_check_intercompania']
            });
            limiteCliente = parseFloat(customerData.custentity_maxdiscount_margin_percent) || 0;
            esSubsidiaria = core.isSubsidiaryCustomer(customerData);
        }

        const lineCount = newRecord.getLineCount({ sublistId: 'item' });

        for (let i = 0; i < lineCount; i++) {
            const itemType = newRecord.getSublistValue({ sublistId: 'item', fieldId: 'itemtype', line: i });
            if (itemType === 'Group' || itemType === 'Kit' || itemType === 'EndGroup') continue;

            // Consistency guard: applies to every priced line, subsidiary included.
            const rate = parseFloat(newRecord.getSublistValue({ sublistId: 'item', fieldId: 'rate', line: i })) || 0;
            const amount = parseFloat(newRecord.getSublistValue({ sublistId: 'item', fieldId: 'amount', line: i })) || 0;
            const quantity = parseFloat(newRecord.getSublistValue({ sublistId: 'item', fieldId: 'quantity', line: i })) || 0;
            if (!core.isLineAmountConsistent({ rate, amount, quantity })) {
                throw error.create({
                    name: 'ERR_INCONSISTENCIA_TARIFA_SUBTOTAL',
                    message: `Línea ${i + 1}: el subtotal (${amount}) no corresponde a Tarifa (${rate}) × Cantidad (${quantity}).`
                });
            }

            if (esSubsidiaria) continue; // subsidiary: consistency only, skip margin hierarchy

            const descSolicitado = (parseFloat(newRecord.getSublistValue({
                sublistId: 'item', fieldId: 'custcol_mergn_desc_solicitado', line: i
            })) || 0) / 100;

            if (descSolicitado === 0) continue;

            const limiteArticulo = (parseFloat(newRecord.getSublistValue({
                sublistId: 'item', fieldId: 'custcol_maxdiscount_margin_percent', line: i
            })) || 0) / 100;

            // ... existing A/B/C hierarchy checks unchanged ...
        }

    } catch (e) {
        if (e.name === 'ERR_CAPACIDAD_ARTICULO_EXCEDIDA' ||
            e.name === 'ERR_LIMITE_CLIENTE_EXCEDIDO' ||
            e.name === 'ERR_LIMITE_USUARIO_EXCEDIDO' ||
            e.name === 'ERR_INCONSISTENCIA_TARIFA_SUBTOTAL') {
            throw e;
        }

        log.error({ title: 'Error crítico en validación beforeSubmit', details: e });
        throw error.create({
            name: 'ERR_SISTEMA_MARGENES',
            message: 'Ocurrió un error al validar los márgenes de la transacción. Detalles: ' + e.message,
            notifyOff: true
        });
    }
};
```

## Acceptance Criteria

- Saving a transaction with any priced line whose `amount` differs from `rate × quantity` (beyond tolerance) is blocked with `ERR_INCONSISTENCIA_TARIFA_SUBTOTAL`.
- Subsidiary transactions are validated for consistency but still skip the margin-discount hierarchy (A/B/C).
- The existing A/B/C error names and `ERR_SISTEMA_MARGENES` wrapper behavior are unchanged.

## Verification

- Re-read `beforeSubmit` (a NetSuite entry point; no internal callers).
- Run `suitecloud project:validate`.

## Out of scope

- Client-side `validateLine` guard — handled in Slice 1.
- `processLineRecalculation` (K4) fix — handled in Slice 2.
- Refactoring `beforeSubmit` to call `core.validateMarginRule` (separate architectural decision).
