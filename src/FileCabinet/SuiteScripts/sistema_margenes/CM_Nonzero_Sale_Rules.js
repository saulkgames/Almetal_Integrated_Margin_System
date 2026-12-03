/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * @description Horizontal nonzero-sale rule (Special Quotations Slice 5, RN-03/RN-04 amended 2026-12-02): no item or
 * material may be sold at 0.00. Pure rules, no N/* dependencies. Shared by the margin User Event (server authority,
 * Slice 5.1) and the margin Client Script (UI warning, Slice 5.2).
 */
define([], () => {

    /** Transaction types under the rule. */
    const SUPPORTED_RECORD_TYPES = Object.freeze(['estimate', 'salesorder', 'invoice', 'cashsale']);

    /**
     * Sellable `itemtype` values checked by the rule (closed list). Any other type (Group, EndGroup, Description,
     * Subtotal, Discount, Markup, Payment, unknown) is not checked. Group components are ordinary lines and are
     * checked by their own type; Kit components are not transaction lines, so the Kit line itself is checked.
     * Exact values to be confirmed in the account (Slice 5.1 test plan).
     */
    const SELLABLE_ITEM_TYPES = Object.freeze(['InvtPart', 'NonInvtPart', 'Service', 'OthCharge', 'Assembly', 'Kit']);

    /** Body totals checked server-side only (native NetSuite totals). */
    const HEADER_TOTAL_FIELDS = Object.freeze(['subtotal', 'total']);

    /**
     * True when the value is zero after rounding to 2 decimals. Empty or non-numeric counts as zero.
     * @param {*} value
     * @returns {boolean}
     */
    const isZeroAmount = (value) => {
        const parsed = parseFloat(value);
        if (!Number.isFinite(parsed)) return true;
        return Math.round(parsed * 100) === 0;
    };

    /**
     * @param {string} recordType
     * @returns {boolean}
     */
    const isSupportedRecordType = (recordType) => SUPPORTED_RECORD_TYPES.includes(recordType);

    /**
     * @param {string} itemType - Line `itemtype`.
     * @returns {boolean}
     */
    const isSellableItemType = (itemType) => SELLABLE_ITEM_TYPES.includes(itemType);

    /**
     * Sellable lines whose `rate` or `amount` is zero.
     * @param {Array<{line: number, itemType: string, rate: *, amount: *}>} lines - `line` is the 1-based line number.
     * @returns {Array<{line: number, fields: string[]}>}
     */
    const findZeroValueLines = (lines = []) => lines.reduce((found, { line, itemType, rate, amount }) => {
        if (!isSellableItemType(itemType)) return found;
        const fields = [];
        if (isZeroAmount(rate)) fields.push('rate');
        if (isZeroAmount(amount)) fields.push('amount');
        if (fields.length) found.push({ line, fields });
        return found;
    }, []);

    /**
     * Header totals equal to zero. A total that is empty (`null`, `undefined`, `''`) is treated as not readable and
     * skipped, so an unexpected empty read cannot block every save; the line check remains the main guard.
     * @param {Object<string, *>} totals - e.g. `{ subtotal, total }`.
     * @returns {string[]} Field ids equal to zero.
     */
    const findZeroHeaderTotals = (totals = {}) => HEADER_TOTAL_FIELDS.filter((fieldId) => {
        const value = totals[fieldId];
        if (value === null || value === undefined || value === '') return false;
        return isZeroAmount(value);
    });

    const FIELD_LABELS = Object.freeze({ rate: 'Tarifa', amount: 'Importe', subtotal: 'Subtotal', total: 'Total' });

    /**
     * User-facing message (Spanish) listing the zero-value lines and header totals.
     * @param {Object} params
     * @param {Array<{line: number, fields: string[]}>} [params.lines]
     * @param {string[]} [params.headerFields]
     * @returns {string} Empty when there is nothing to report.
     */
    const buildZeroSaleMessage = ({ lines = [], headerFields = [] } = {}) => {
        const parts = [];
        if (lines.length) {
            const detail = lines
                .map(({ line, fields }) => `línea ${line} (${fields.map((f) => FIELD_LABELS[f] || f).join(', ')})`)
                .join('; ');
            parts.push(`Artículos con valor en 0.00: ${detail}.`);
        }
        if (headerFields.length) {
            parts.push(`Totales de la transacción en 0.00: ${headerFields.map((f) => FIELD_LABELS[f] || f).join(', ')}.`);
        }
        if (!parts.length) return '';
        return `No se permite vender en 0.00. ${parts.join(' ')} Capture un precio mayor a cero.`;
    };

    return {
        SUPPORTED_RECORD_TYPES,
        SELLABLE_ITEM_TYPES,
        HEADER_TOTAL_FIELDS,
        isZeroAmount,
        isSupportedRecordType,
        isSellableItemType,
        findZeroValueLines,
        findZeroHeaderTotals,
        buildZeroSaleMessage
    };
});
