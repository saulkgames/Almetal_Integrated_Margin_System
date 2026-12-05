/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * @description Special Quotations, Slice 7.3 (RN-15): a special Sales Order must be created by transforming a special
 * Estimate, and a special Invoice by transforming a special Sales Order. Direct creation (no `createdfrom`), copies
 * and transforms from any other source are rejected. Slice 8 (RN-09): the source must also be approved.
 * Pure rules, no N/* dependencies.
 */
define([], () => {

    /** Required source record type per special record type. Estimates have no source requirement. */
    const REQUIRED_SOURCE_TYPE = Object.freeze({ salesorder: 'estimate', invoice: 'salesorder' });

    const LABEL = Object.freeze({
        estimate: 'una Cotización especial',
        salesorder: 'una Orden de Venta especial',
        invoice: 'una Factura especial'
    });

    /**
     * @param {string} recordType
     * @returns {boolean} Whether the special record type has an origin requirement.
     */
    const requiresOrigin = (recordType) => Object.prototype.hasOwnProperty.call(REQUIRED_SOURCE_TYPE, recordType);

    /**
     * Origin decision for a special record being created.
     * @param {Object} params
     * @param {string} params.recordType - `salesorder` or `invoice` (others: not applicable).
     * @param {string|number} [params.createdFrom] - `createdfrom` internal id.
     * @param {string} [params.sourceType] - Record type of the source (lookup `recordtype`).
     * @param {boolean} [params.sourceIsSpecial] - The source uses its special form.
     * @param {boolean} [params.sourceLookupFailed] - The source could not be read.
     * @param {boolean} [params.sourceIsPending] - The special source is pending approval (Slice 8).
     * @returns {{allowed: boolean, reason: 'not_applicable'|'ok'|'no_source'|'wrong_type'|'not_special'|'unverified'|'source_pending'}}
     */
    const decideOrigin = ({ recordType, createdFrom, sourceType, sourceIsSpecial, sourceLookupFailed, sourceIsPending } = {}) => {
        if (!requiresOrigin(recordType)) return { allowed: true, reason: 'not_applicable' };
        if (!createdFrom) return { allowed: false, reason: 'no_source' };
        if (sourceLookupFailed) return { allowed: false, reason: 'unverified' };
        if (sourceType !== REQUIRED_SOURCE_TYPE[recordType]) return { allowed: false, reason: 'wrong_type' };
        if (sourceIsSpecial !== true) return { allowed: false, reason: 'not_special' };
        if (sourceIsPending === true) return { allowed: false, reason: 'source_pending' };
        return { allowed: true, reason: 'ok' };
    };

    /**
     * Spanish user message for a rejected origin.
     * @param {string} recordType
     * @param {string} reason
     * @returns {string}
     */
    const buildOriginMessage = (recordType, reason) => {
        const target = LABEL[recordType] || 'este registro especial';
        const source = LABEL[REQUIRED_SOURCE_TYPE[recordType]] || 'su transacción de origen';
        const rule = `Solo se puede crear ${target} transformando ${source}.`;
        if (reason === 'source_pending') return `${rule} La transacción de origen está pendiente de aprobación; debe aprobarse primero.`;
        if (reason === 'unverified') return `${rule} No se pudo verificar la transacción de origen; intente de nuevo.`;
        if (reason === 'wrong_type' || reason === 'not_special') return `${rule} La transacción de origen no cumple.`;
        return `${rule} No se permite crearla directamente ni como copia.`;
    };

    return { REQUIRED_SOURCE_TYPE, requiresOrigin, decideOrigin, buildOriginMessage };
});
