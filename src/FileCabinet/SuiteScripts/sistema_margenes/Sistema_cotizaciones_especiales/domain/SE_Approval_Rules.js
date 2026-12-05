/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * @description Special Quotations approval rules. Pure rules, no N/* dependencies.
 * Slice 7.1 (RN-05, RN-07, RN-08): approval state on save for special Estimates (custom list field) and special
 * Sales Orders (native `orderstatus`).
 * Slice 7.2 (RN-06 amended 2026-12-04, RN-11): approver policy (strict JSON allowlist only) and the pending → approved
 * transition used by the approval Suitelet.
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

    /** Approver allowlist script parameter (Suitelet, company preference). Initial value: `["1828"]`. */
    const APPROVERS_PARAMETER = 'custscript_sads_se_approvers';

    /** Approval Suitelet and its request parameters. */
    const APPROVAL_SUITELET = Object.freeze({
        scriptId: 'customscript_sl_se_approval',
        deploymentId: 'customdeploy_sl_se_approval',
        recordTypeParam: 'sads_rectype',
        recordIdParam: 'sads_recid'
    });

    const SUPPORTED_APPROVAL_TYPES = Object.freeze(['estimate', 'salesorder']);

    const USER_ID_PATTERN = /^[1-9][0-9]*$/;

    /**
     * Strict parse of the approver parameter (RN-11): JSON only, an array of user internal ids written as strings of
     * digits. Malformed JSON, a non-array value, a blank, non-string or non-numeric entry makes the whole list invalid
     * (fail closed: nobody is authorized by the list). An empty parameter is a valid empty list. No CSV fallback.
     * @param {string} rawValue
     * @returns {{ok: boolean, ids: string[], error?: string}}
     */
    const parseApproverIds = (rawValue) => {
        const text = rawValue === null || rawValue === undefined ? '' : String(rawValue).trim();
        if (!text) return { ok: true, ids: [] };
        let parsed;
        try {
            parsed = JSON.parse(text);
        } catch (e) {
            return { ok: false, ids: [], error: 'JSON inválido' };
        }
        if (!Array.isArray(parsed)) return { ok: false, ids: [], error: 'El valor no es un arreglo JSON' };
        const ids = [];
        for (let i = 0; i < parsed.length; i++) {
            const entry = parsed[i];
            if (typeof entry !== 'string' || !USER_ID_PATTERN.test(entry.trim())) {
                return { ok: false, ids: [], error: `Entrada ${i + 1} inválida: ${JSON.stringify(entry)}` };
            }
            const id = entry.trim();
            if (!ids.includes(id)) ids.push(id);
        }
        return { ok: true, ids };
    };

    /**
     * RN-06 (amended by the requester, 2026-12-04): only a user in the allowlist may approve; roles are not
     * considered (no Administrator exception). Self-approval is allowed. An invalid or empty list authorizes nobody.
     * @param {Object} params
     * @param {string|number} params.userId
     * @param {{ok: boolean, ids: string[]}} params.approvers - Result of `parseApproverIds`.
     * @returns {{allowed: boolean, reason: 'allowlist'|'not_listed'|'invalid_list'}}
     */
    const canApprove = ({ userId, approvers } = {}) => {
        if (!approvers || !approvers.ok) return { allowed: false, reason: 'invalid_list' };
        const allowed = approvers.ids.includes(String(userId));
        return { allowed, reason: allowed ? 'allowlist' : 'not_listed' };
    };

    /**
     * Whether a special record is pending approval. Estimate: the list value name (empty = pending). Sales Order:
     * native `orderstatus` `A`.
     * @param {Object} params
     * @param {string} params.recordType - `estimate` or `salesorder`.
     * @param {string} [params.estimateStatusName] - Text of `custbody_sads_se_approval_status`.
     * @param {string} [params.orderStatus] - `orderstatus` value.
     * @returns {boolean}
     */
    const isPendingApproval = ({ recordType, estimateStatusName, orderStatus } = {}) => {
        if (recordType === 'estimate') return (estimateStatusName || '') !== ESTIMATE_STATUS.APPROVED;
        if (recordType === 'salesorder') return orderStatus === SO_STATUS.PENDING_APPROVAL;
        return false;
    };

    /**
     * Value written by the approval action: Estimate → `Aprobada` (list value name), Sales Order → `orderstatus` `B`.
     * @param {string} recordType
     * @returns {{fieldId: string, value: string}|null}
     */
    const approvedStateFor = (recordType) => {
        if (recordType === 'estimate') return { fieldId: ESTIMATE_APPROVAL_FIELD, value: ESTIMATE_STATUS.APPROVED };
        if (recordType === 'salesorder') return { fieldId: 'orderstatus', value: SO_STATUS.PENDING_FULFILLMENT };
        return null;
    };

    return {
        EVENT,
        APPROVERS_PARAMETER,
        APPROVAL_SUITELET,
        SUPPORTED_APPROVAL_TYPES,
        parseApproverIds,
        canApprove,
        isPendingApproval,
        approvedStateFor,
        ESTIMATE_APPROVAL_FIELD,
        ESTIMATE_APPROVAL_LIST,
        ESTIMATE_STATUS,
        SO_STATUS,
        SO_RESETTABLE_STATUSES,
        decideEstimateStatusOnSave,
        decideSalesOrderStatusOnSave
    };
});
