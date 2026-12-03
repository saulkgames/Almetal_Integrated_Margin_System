/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * @description Special Quotations, Slice 4 (RN-02): pure rules for the temporary Custom/zero starting price of
 * item lines entered by the seller on special forms. No N/* dependencies.
 */
define([], () => {

    /** Custom price level in this project (see AGENTS.md §5). */
    const CUSTOM_PRICE_LEVEL = -1;

    /** Editable starting rate for a manually entered line. */
    const INITIAL_RATE = 0;

    /** Record types where the initializer runs. Invoice is excluded: Slice 2 blocks Insert on Sales-Order-created Invoices. */
    const SUPPORTED_RECORD_TYPES = Object.freeze(['estimate', 'salesorder']);

    /**
     * Client-side `itemtype` values that have no editable price or are structural markers.
     * Exact values to be confirmed in the account console (Slice 4 test plan).
     */
    const EXCLUDED_ITEM_TYPES = Object.freeze(['Group', 'EndGroup', 'Description', 'Subtotal', 'Discount', 'Markup', 'Payment']);

    /**
     * True when the current item line must start at Custom price level and rate 0.
     * Trigger is the client `postSourcing` of `item` (seller picked or changed the item). Lines inherited through a
     * transform never pass here because the client does not source them.
     * An empty `itemType` is treated as initializable; the entry point catches a failed set.
     * @param {Object} params
     * @param {boolean} params.isSpecial - Record is on its special Quotations form.
     * @param {string} params.recordType - `estimate`, `salesorder`, ...
     * @param {string} params.sublistId
     * @param {string} params.fieldId - Field whose sourcing finished.
     * @param {string} [params.itemType] - Line `itemtype`.
     * @returns {boolean}
     */
    const shouldInitializeLine = ({ isSpecial, recordType, sublistId, fieldId, itemType } = {}) => {
        if (isSpecial !== true) return false;
        if (!SUPPORTED_RECORD_TYPES.includes(recordType)) return false;
        if (sublistId !== 'item' || fieldId !== 'item') return false;
        if (itemType && EXCLUDED_ITEM_TYPES.includes(itemType)) return false;
        return true;
    };

    /**
     * True when a numeric line value is not zero after rounding to 2 decimals (empty counts as zero).
     * @param {*} value
     * @returns {boolean}
     */
    const isNonZeroAmount = (value) => {
        const parsed = parseFloat(value);
        if (!Number.isFinite(parsed)) return false;
        return Math.round(parsed * 100) !== 0;
    };

    return {
        CUSTOM_PRICE_LEVEL,
        INITIAL_RATE,
        SUPPORTED_RECORD_TYPES,
        EXCLUDED_ITEM_TYPES,
        shouldInitializeLine,
        isNonZeroAmount
    };
});
