/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * @description Special Quotations, Slice 7.1 (RN-05, RN-07, RN-08): approval state on save for special Estimates
 * (custom list field) and special Sales Orders (native `orderstatus`). Pure rules, no N/* dependencies.
 * The approval action itself (who can approve) is Slice 7.2.
 */
define([], () => {

    /** User Event types handled here (values of `context.UserEventType`). */
    const EVENT = Object.freeze({ CREATE: 'create', EDIT: 'edit', XEDIT: 'xedit' });

    /** Special Estimate approval field and its list values (matched by name; internal ids resolved at runtime). */
    const ESTIMATE_APPROVAL_FIELD = 'custbody_sads_se_approval_status';
    const ESTIMATE_APPROVAL_LIST = 'customlist_sads_se_approval_status';
    const ESTIMATE_STATUS = Object.freeze({ PENDING: 'Pendiente', APPROVED: 'Aprobada' });

    /** Native Sales Order `orderstatus` values used by the rule. */
    const SO_STATUS = Object.freeze({ PENDING_APPROVAL: 'A', PENDING_FULFILLMENT: 'B' });

    /**
     * Statuses from which an edited special Sales Order can go back to pending approval. Any later status
     * (partially fulfilled, pending billing, billed, closed, cancelled) means documents were already issued: the
     * edit is blocked (requester decision, 2026-12-02).
     */
    const SO_RESETTABLE_STATUSES = Object.freeze([SO_STATUS.PENDING_APPROVAL, SO_STATUS.PENDING_FULFILLMENT]);

    const SAVE_EVENTS = Object.freeze([EVENT.CREATE, EVENT.EDIT, EVENT.XEDIT]);

    /**
     * Special Estimate: every UI save (create, edit, inline edit) leaves the record pending. Editing an approved
     * Estimate resets it; a pending one stays pending. An empty value is read as pending (historical records).
     * @param {Object} params
     * @param {string} params.eventType
     * @returns {{action: 'set'|'none', status?: string}}
     */
    const decideEstimateStatusOnSave = ({ eventType } = {}) => {
        if (!SAVE_EVENTS.includes(eventType)) return { action: 'none' };
        return { action: 'set', status: ESTIMATE_STATUS.PENDING };
    };

    /**
     * Special Sales Order: created pending approval (`A`, approval not inherited from the Estimate). On edit or
     * inline edit, `A`/`B` go back to `A`; any other previous status blocks the edit. An unreadable previous status
     * (empty) is treated as resettable; NetSuite rejects the change if the order cannot return to `A`.
     * @param {Object} params
     * @param {string} params.eventType
     * @param {string} [params.previousStatus] - `orderstatus` of the stored record (edit / inline edit).
     * @returns {{action: 'set'|'block'|'none', status?: string}}
     */
    const decideSalesOrderStatusOnSave = ({ eventType, previousStatus } = {}) => {
        if (eventType === EVENT.CREATE) return { action: 'set', status: SO_STATUS.PENDING_APPROVAL };
        if (eventType !== EVENT.EDIT && eventType !== EVENT.XEDIT) return { action: 'none' };
        if (!previousStatus || SO_RESETTABLE_STATUSES.includes(previousStatus)) {
            return { action: 'set', status: SO_STATUS.PENDING_APPROVAL };
        }
        return { action: 'block' };
    };

    return {
        EVENT,
        ESTIMATE_APPROVAL_FIELD,
        ESTIMATE_APPROVAL_LIST,
        ESTIMATE_STATUS,
        SO_STATUS,
        SO_RESETTABLE_STATUSES,
        decideEstimateStatusOnSave,
        decideSalesOrderStatusOnSave
    };
});
