/**
 * @NApiVersion 2.1
 * @NScriptType ClientScript
 * @NModuleScope SameAccount
 * @description Special Quotations, Slice 4 (RN-02): when the seller picks an item on a special Estimate (384) or
 * Sales Order (386), the line starts at Custom price level (-1) and rate 0 and stays editable. Lines inherited by
 * transform are not sourced client-side and are left untouched. Fails open: on error the line keeps the price
 * NetSuite sourced and the error is logged. Saving zero values is blocked later by Slice 5, not here.
 */
define(['../../CM_Margin_System_Core', '../domain/SE_Line_Pricing_Rules'], (core, rules) => {

    const SUBLIST = 'item';

    /** Line totals that must follow rate 0. Set explicitly only when NetSuite did not recalculate them. */
    const DERIVED_AMOUNT_FIELDS = ['amount', 'grossamt', 'tax1amt'];

    const isSpecialForm = (rec) => {
        try {
            return core.isSpecialQuotationForm({ recordType: rec.type, formId: rec.getValue({ fieldId: 'customform' }) });
        } catch (e) {
            console.warn('[CM_WARN] SE isSpecialForm: no se pudo leer customform; no se inicializa la línea:', e);
            return false;
        }
    };

    const readLine = (rec, fieldId) => {
        try {
            return rec.getCurrentSublistValue({ sublistId: SUBLIST, fieldId });
        } catch (e) {
            return undefined;
        }
    };

    /**
     * Forces any derived total that is still nonzero after `rate = 0`. Each field is independent: a field that is
     * not on the form (or not editable, e.g. `grossamt` without gross pricing) is logged and skipped.
     * @param {Object} rec
     */
    const zeroDerivedAmounts = (rec) => {
        DERIVED_AMOUNT_FIELDS.forEach((fieldId) => {
            const current = readLine(rec, fieldId);
            if (!rules.isNonZeroAmount(current)) return;
            try {
                console.log(`[CM_DEBUG] SE postSourcing: ${fieldId}=${current} no se recalculó a 0; se fuerza.`);
                rec.setCurrentSublistValue({ sublistId: SUBLIST, fieldId, value: 0, ignoreFieldChange: false });
            } catch (e) {
                console.error(`[CM_ERROR] SE postSourcing: no se pudo poner ${fieldId} en 0:`, e);
            }
        });
    };

    /**
     * Item sourcing finished: initialize the line to Custom / 0.
     * @param {Object} context
     */
    const postSourcing = (context) => {
        const { currentRecord: rec, sublistId, fieldId } = context;
        if (sublistId !== SUBLIST || fieldId !== 'item') return;

        const isSpecial = isSpecialForm(rec);
        const itemType = readLine(rec, 'itemtype');
        const initialize = rules.shouldInitializeLine({ isSpecial, recordType: rec.type, sublistId, fieldId, itemType });
        if (!initialize) {
            if (isSpecial) console.log(`[CM_DEBUG] SE postSourcing: línea no inicializada | itemtype=${itemType}`);
            return;
        }

        try {
            rec.setCurrentSublistValue({ sublistId: SUBLIST, fieldId: 'price', value: rules.CUSTOM_PRICE_LEVEL, ignoreFieldChange: false });
            rec.setCurrentSublistValue({ sublistId: SUBLIST, fieldId: 'rate', value: rules.INITIAL_RATE, ignoreFieldChange: false });
            zeroDerivedAmounts(rec);
            console.log(`[CM_DEBUG] SE postSourcing: línea inicializada | recordType=${rec.type} | itemtype=${itemType}`
                + ` | price=${readLine(rec, 'price')} | rate=${readLine(rec, 'rate')} | amount=${readLine(rec, 'amount')}`
                + ` | grossamt=${readLine(rec, 'grossamt')} | tax1amt=${readLine(rec, 'tax1amt')}`);
        } catch (e) {
            console.error('[CM_ERROR] SE postSourcing: no se pudo inicializar la línea en Custom/0:', e);
        }
    };

    return { postSourcing };
});
