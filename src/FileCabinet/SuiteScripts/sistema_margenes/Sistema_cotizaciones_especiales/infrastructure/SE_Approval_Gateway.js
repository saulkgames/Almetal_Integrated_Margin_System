/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * @description Special Quotations, Slice 7.2: NetSuite adapter for the approver policy and the Estimate approval
 * list. Used by the approval Suitelet (authority) and by the margin User Event (button visibility only).
 * Every read fails closed: an unreadable value never authorizes anyone.
 */
define(['N/search', 'N/runtime', 'N/config', '../domain/SE_Approval_Rules'], (search, runtime, config, approvalRules) => {

    /**
     * Raw approver parameter. In the Suitelet (owner of the parameter) it is read from the current script; any other
     * script reads it from the company preferences (the parameter has the Company setting). Returns null when it
     * cannot be read; null parses as an invalid list (fail closed).
     * @param {Object} [options]
     * @param {boolean} [options.fromCurrentScript=false]
     * @returns {string|null}
     */
    const readApproverParameter = ({ fromCurrentScript = false } = {}) => {
        try {
            if (fromCurrentScript) {
                return runtime.getCurrentScript().getParameter({ name: approvalRules.APPROVERS_PARAMETER });
            }
            const preferences = config.load({ type: config.Type.COMPANY_PREFERENCES });
            return preferences.getValue({ fieldId: approvalRules.APPROVERS_PARAMETER });
        } catch (e) {
            log.error({ title: '[CM_ERROR] SE_Approval_Gateway.readApproverParameter', details: e.message });
            return null;
        }
    };

    /**
     * Authorization of the current user (RN-06 amended: allowlist only, RN-11). The session role is never read.
     * @param {Object} [options]
     * @param {boolean} [options.fromCurrentScript=false]
     * @returns {{userId: string, allowed: boolean, reason: string, listError: string}}
     */
    const evaluateCurrentUser = ({ fromCurrentScript = false } = {}) => {
        const userId = String(runtime.getCurrentUser().id);
        const raw = readApproverParameter({ fromCurrentScript });
        const approvers = raw === null
            ? { ok: false, ids: [], error: 'Parámetro de aprobadores no legible' }
            : approvalRules.parseApproverIds(raw);
        if (!approvers.ok) {
            log.error({ title: '[CM_ERROR] SE_Approval_Gateway - lista de aprobadores inválida', details: approvers.error });
        }
        const decision = approvalRules.canApprove({ userId, approvers });
        return { userId, allowed: decision.allowed, reason: decision.reason, listError: approvers.ok ? '' : approvers.error };
    };

    /**
     * Internal id of a value of `customlist_sads_se_approval_status`, searched by name. '' when not found.
     * @param {string} statusName
     * @returns {string}
     */
    const resolveEstimateStatusId = (statusName) => {
        try {
            const results = search.create({
                type: approvalRules.ESTIMATE_APPROVAL_LIST,
                filters: [['name', 'is', statusName]],
                columns: ['internalid']
            }).run().getRange({ start: 0, end: 1 });
            return results.length ? String(results[0].id) : '';
        } catch (e) {
            log.error({ title: '[CM_ERROR] SE_Approval_Gateway.resolveEstimateStatusId', details: `${statusName} | ${e.message}` });
            return '';
        }
    };

    return { readApproverParameter, evaluateCurrentUser, resolveEstimateStatusId };
});
