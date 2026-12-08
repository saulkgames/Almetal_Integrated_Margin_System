/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * @description Form rule exemptions (FRE-01): parses the per-script JSON list of transaction form internal IDs that are
 * exempt from the nonzero-sale rule (README §2.10) and the line-amount consistency check (README §2.6). Only those two
 * rules are skipped on a listed form; every other rule keeps running. Pure rules, no N/* dependencies. Used by the
 * margin Client Script (slice 2/3) and the margin User Event (slice 3/3).
 */
define([], () => {

    /** Company-level script parameter of `customscriptcs_margin_system`. */
    const CS_PARAMETER = 'custscript_alm_cs_exempt_forms';

    /** Company-level script parameter of `customscriptue_margin_system_keeper`. */
    const UE_PARAMETER = 'custscript_alm_ue_exempt_forms';

    /** Rules skipped on a listed form (documentation and log labels only). */
    const EXEMPTED_RULES = Object.freeze(['nonzero_sale', 'line_amount_consistency']);

    const FORM_ID_PATTERN = /^[1-9]\d*$/;

    /**
     * Normalizes one list entry: a digit string or a positive integer. Returns null when the entry is not valid.
     * @param {*} entry
     * @returns {string|null}
     */
    const normalizeEntry = (entry) => {
        if (typeof entry === 'number') {
            return Number.isInteger(entry) && entry > 0 ? String(entry) : null;
        }
        if (typeof entry === 'string') {
            const text = entry.trim();
            return FORM_ID_PATTERN.test(text) ? text : null;
        }
        return null;
    };

    /**
     * Strict parse of the exemption parameter: JSON array of form internal IDs (digit strings or positive integers).
     * An empty or blank value is a valid empty list. Malformed JSON, a non-array value or any invalid entry makes the
     * whole list invalid (`ok: false`, `ids: []`), so the rules keep applying on every form (fail closed).
     * Duplicates are removed. No form ID gets special handling.
     * @param {*} rawValue - Parameter value as returned by `getParameter`.
     * @returns {{ok: boolean, ids: string[], error?: string}}
     */
    const parseExemptFormIds = (rawValue) => {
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
            const id = normalizeEntry(parsed[i]);
            if (id === null) {
                return { ok: false, ids: [], error: `Entrada ${i + 1} inválida: ${JSON.stringify(parsed[i])}` };
            }
            if (!ids.includes(id)) ids.push(id);
        }
        return { ok: true, ids };
    };

    /**
     * True when `formId` is in the exempt list. Accepts a string, a number or the `lookupFields` select shape
     * `[{ value, text }]`. An empty form never matches.
     * @param {string[]} exemptIds - `ids` from `parseExemptFormIds`.
     * @param {*} formId - `customform` value.
     * @returns {boolean}
     */
    const isExemptForm = (exemptIds, formId) => {
        if (!Array.isArray(exemptIds) || !exemptIds.length) return false;
        let value = formId;
        if (Array.isArray(value)) value = value.length && value[0] ? value[0].value : '';
        if (value === null || value === undefined) return false;
        const text = String(value).trim();
        return text !== '' && exemptIds.includes(text);
    };

    return {
        CS_PARAMETER,
        UE_PARAMETER,
        EXEMPTED_RULES,
        parseExemptFormIds,
        isExemptForm
    };
});
