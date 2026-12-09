/**
 * @NApiVersion 2.1
 * @NScriptType UserEventScript
 * @description Server guardian for user discount limit injection and margin rule validation across sale transactions.
 * @author Saul Ivan Angulo Varela
 * @contact saul.angulo98@gmail.com
 * @version 1.1.0
 * @copyright Saul Angulo Development Services
 * @description - Este script implementa una lógica de validación en cascada para asegurar que los descuentos aplicados en las transacciones de ventas no excedan ni la autoridad del usuario ni la capacidad del artículo, 
 * considerando también penalizaciones por nivel de servicio. La inyección del límite del usuario se realiza al cargar la pantalla para optimizar la experiencia y evitar búsquedas repetitivas.
 * @RiotID - ares98
 */

define(['N/search', 'N/runtime', 'N/error', 'N/record', 'N/url', 'N/ui/serverWidget', './CM_Margin_System_Core', './CM_Nonzero_Sale_Rules', './Sistema_cotizaciones_especiales/domain/SE_Approval_Rules', './Sistema_cotizaciones_especiales/infrastructure/SE_Approval_Gateway', './Sistema_cotizaciones_especiales/domain/SE_Origin_Rules', './Form_Rule_Exemptions/domain/FRE_Form_Exemption_Rules'], (search, runtime, error, record, url, serverWidget, core, nonzeroRules, approvalRules, approvalGateway, originRules, exemptRules) => {

    /**
     * Item-sublist columns shown read-only on Sales-Order-created Invoices.
     * Standard ids are the native item-line columns (`grossamt` = gross amount, `tax1amt` = tax amount, ids
     * confirmed by the requester); the custom id is the only user-editable margin column.
     */
    const INVOICE_LOCKED_ITEM_COLUMNS = [
        'item',
        'quantity',
        'units',
        'price',
        'rate',
        'amount',
        'grossamt',
        'tax1amt',
        'custcol_mergn_desc_solicitado'
    ];

    /** Hidden flag added by beforeLoad so the Client Script reads the server decision without any lookup. */
    const INVOICE_LOCK_FLAG_FIELD = 'custpage_alm_inv_line_lock';

    /** Numeric item columns compared with a tolerance in the save guard; the rest compare as strings. */
    const INVOICE_NUMERIC_COLUMNS = ['quantity', 'rate', 'amount', 'grossamt', 'tax1amt', 'custcol_mergn_desc_solicitado'];

    /**
     * True when the record is an Invoice whose `createdfrom` source is a Sales Order.
     * Fails closed: if a source exists but its type cannot be resolved, the Invoice is treated as locked.
     */
    const isSalesOrderSourcedInvoice = (newRecord) => {
        if (newRecord.type !== 'invoice') return false;

        const createdFrom = newRecord.getValue({ fieldId: 'createdfrom' });
        if (!createdFrom) return false;

        try {
            const sourceTypeData = search.lookupFields({
                type: 'transaction',
                id: createdFrom,
                columns: ['recordtype']
            });
            return sourceTypeData.recordtype === 'salesorder';
        } catch (e) {
            log.error({ title: '[CM_ERROR] isSalesOrderSourcedInvoice - tipo de origen no resuelto', details: e.message });
            return true;
        }
    };

    /**
     * General Invoice item-line lock (UI only): sets the main item-sublist columns to DISABLED on every Invoice
     * whose `createdfrom` source is a Sales Order, on any custom form, and adds a hidden flag for the Client Script.
     * It does not depend on the margin fields and must run before any form-specific margin bypass.
     * Header fields and other sublists stay editable. DISABLED is used because INLINE hides these columns on the
     * Invoice form. It does not remove the native Insert/Remove/Copy Previous buttons: the Client Script blocks them
     * (CREATE and EDIT) and assertInvoiceLinesUnchanged rejects changed lines on EDIT save. CSV, web services and
     * SuiteScript are not covered.
     */
    const lockInvoiceItemColumns = (context) => {
        const { newRecord, form } = context;

        if (!form) return;
        if (runtime.executionContext !== runtime.ContextType.USER_INTERFACE) return;
        if (!isSalesOrderSourcedInvoice(newRecord)) return;

        try {
            const lockFlag = form.addField({
                id: INVOICE_LOCK_FLAG_FIELD,
                type: serverWidget.FieldType.CHECKBOX,
                label: 'Invoice line lock'
            });
            lockFlag.updateDisplayType({ displayType: serverWidget.FieldDisplayType.HIDDEN });
            lockFlag.defaultValue = 'T';
        } catch (e) {
            log.error({ title: 'Error en lockInvoiceItemColumns - campo bandera', details: e.message });
        }

        const itemSublist = form.getSublist({ id: 'item' });
        if (!itemSublist) return;

        INVOICE_LOCKED_ITEM_COLUMNS.forEach((fieldId) => {
            try {
                const column = itemSublist.getField({ id: fieldId });
                // getField returns null when the column is not on the form.
                if (column) column.updateDisplayType({ displayType: serverWidget.FieldDisplayType.DISABLED });
            } catch (e) {
                log.error({ title: `Error en lockInvoiceItemColumns - columna ${fieldId}`, details: e.message });
            }
        });
    };

    const readInvoiceLineValue = (rec, fieldId, line) => {
        try {
            return rec.getSublistValue({ sublistId: 'item', fieldId, line });
        } catch (e) {
            return '';
        }
    };

    const isSameInvoiceLineValue = (fieldId, oldValue, newValue) => {
        if (INVOICE_NUMERIC_COLUMNS.includes(fieldId)) {
            return Math.abs((parseFloat(oldValue) || 0) - (parseFloat(newValue) || 0)) <= 0.0001;
        }
        const normalize = (value) => (value === null || value === undefined ? '' : String(value));
        return normalize(oldValue) === normalize(newValue);
    };

    /**
     * Save guard for the general Invoice item-line lock (UI only, EDIT only).
     * Rejects the save when an existing Sales-Order-created Invoice has added, removed or changed item lines
     * versus the stored record. Second line of defense behind the Client Script button blocks.
     * Not covered here: CREATE (no oldRecord; there the Client Script blocks Insert/Remove/Copy Previous and the
     * columns are DISABLED) and any non-UI channel. Must run before the margin validation try/catch, which
     * re-wraps unknown errors.
     */
    const assertInvoiceLinesUnchanged = (context) => {
        const { newRecord, oldRecord } = context;

        if (context.type !== context.UserEventType.EDIT || !oldRecord) return;
        if (runtime.executionContext !== runtime.ContextType.USER_INTERFACE) return;
        if (!isSalesOrderSourcedInvoice(newRecord)) return;

        const oldCount = oldRecord.getLineCount({ sublistId: 'item' });
        const newCount = newRecord.getLineCount({ sublistId: 'item' });
        if (oldCount !== newCount) {
            throw error.create({
                name: 'ERR_FACTURA_LINEAS_BLOQUEADAS',
                message: `Esta factura proviene de una Orden de Venta: no se permite agregar ni eliminar líneas (antes ${oldCount}, ahora ${newCount}).`,
                notifyOff: true
            });
        }

        for (let i = 0; i < newCount; i++) {
            for (const fieldId of INVOICE_LOCKED_ITEM_COLUMNS) {
                if (!isSameInvoiceLineValue(fieldId, readInvoiceLineValue(oldRecord, fieldId, i), readInvoiceLineValue(newRecord, fieldId, i))) {
                    throw error.create({
                        name: 'ERR_FACTURA_LINEAS_BLOQUEADAS',
                        message: `Línea ${i + 1}: esta factura proviene de una Orden de Venta y no se permite modificar la columna ${fieldId}.`,
                        notifyOff: true
                    });
                }
            }
        }
    };

    /**
     * Horizontal nonzero-sale rule (Slice 5.1, RN-03/RN-04): on every form of Estimate, Sales Order, Invoice and
     * Cash Sale, a UI save (CREATE or EDIT, header-only edits included) is rejected when a sellable line has `rate`
     * or `amount` at 0.00, or when body `subtotal` or `total` is 0.00. Applies to normal and special forms, so it
     * must run before the special-form early return, and outside the margin try/catch so the error name is kept.
     * Non-UI channels (CSV, web services, scripts) are not covered (RN-12).
     */
    const assertNonzeroSale = (context) => {
        const { newRecord } = context;

        if (runtime.executionContext !== runtime.ContextType.USER_INTERFACE) return;
        if (!nonzeroRules.isSupportedRecordType(newRecord.type)) return;

        const lineCount = newRecord.getLineCount({ sublistId: 'item' });
        const lines = [];
        for (let i = 0; i < lineCount; i++) {
            lines.push({
                line: i + 1,
                itemType: newRecord.getSublistValue({ sublistId: 'item', fieldId: 'itemtype', line: i }),
                rate: newRecord.getSublistValue({ sublistId: 'item', fieldId: 'rate', line: i }),
                amount: newRecord.getSublistValue({ sublistId: 'item', fieldId: 'amount', line: i })
            });
        }

        const totals = {};
        nonzeroRules.HEADER_TOTAL_FIELDS.forEach((fieldId) => {
            try {
                totals[fieldId] = newRecord.getValue({ fieldId });
            } catch (e) {
                log.error({ title: `[CM_ERROR] assertNonzeroSale - ${fieldId} no legible`, details: e.message });
            }
        });

        const zeroLines = nonzeroRules.findZeroValueLines(lines);
        const zeroHeaderFields = nonzeroRules.findZeroHeaderTotals(totals);

        log.debug({
            title: '[CM_DEBUG] assertNonzeroSale',
            details: `recordType=${newRecord.type} | id=${newRecord.id || ''} | evento=${context.type} | lineas=${lineCount}`
                + ` | itemtypes=${JSON.stringify(lines.map((l) => l.itemType))} | subtotal=${JSON.stringify(totals.subtotal)}`
                + ` | total=${JSON.stringify(totals.total)} | lineasEnCero=${JSON.stringify(zeroLines)} | totalesEnCero=${JSON.stringify(zeroHeaderFields)}`
        });

        if (!zeroLines.length && !zeroHeaderFields.length) return;

        log.audit({
            title: '[CM_WARN] assertNonzeroSale - guardado bloqueado',
            details: `recordType=${newRecord.type} | id=${newRecord.id || ''} | lineasEnCero=${JSON.stringify(zeroLines)} | totalesEnCero=${JSON.stringify(zeroHeaderFields)}`
        });
        throw error.create({
            name: 'ERR_VENTA_MONTO_CERO',
            message: nonzeroRules.buildZeroSaleMessage({ lines: zeroLines, headerFields: zeroHeaderFields }),
            notifyOff: true
        });
    };

    /**
     * Form rule exemptions (FRE-01, slice 3/3): true when `customform` of the record being saved is listed in the
     * company parameter `custscript_alm_ue_exempt_forms` (JSON array of form IDs). Only `assertNonzeroSale` and the
     * line-amount consistency check of `beforeSubmit` read it. Malformed list, unreadable parameter or empty form →
     * false (fail closed: the rules apply).
     */
    const isRuleExemptForm = (newRecord) => {
        let rawValue = '';
        try {
            rawValue = runtime.getCurrentScript().getParameter({ name: exemptRules.UE_PARAMETER });
        } catch (e) {
            log.error({ title: `[CM_ERROR] No se pudo leer ${exemptRules.UE_PARAMETER}; ningún formulario queda exento`, details: e.message });
            return false;
        }
        const parsed = exemptRules.parseExemptFormIds(rawValue);
        if (!parsed.ok) {
            log.error({ title: `[CM_ERROR] ${exemptRules.UE_PARAMETER} inválido; ningún formulario queda exento`, details: parsed.error });
            return false;
        }
        let formId = '';
        try {
            formId = newRecord.getValue({ fieldId: 'customform' });
        } catch (e) {
            log.error({ title: '[CM_ERROR] isRuleExemptForm - customform no legible; se aplican las reglas', details: e.message });
            return false;
        }
        const exempt = exemptRules.isExemptForm(parsed.ids, formId);
        if (exempt) {
            log.debug({
                title: '[CM_DEBUG] Formulario exento (FRE-01)',
                details: `recordType=${newRecord.type} | id=${newRecord.id || ''} | customform=${formId} | se omiten venta en 0.00 y consistencia tarifa x cantidad`
            });
        }
        return exempt;
    };

    const isEmptyValue = (value) => value === null || value === undefined || value === '' ||
        (Array.isArray(value) && value.length === 0);

    const readBodyValue = (rec, fieldId) => {
        try {
            return rec.getValue({ fieldId });
        } catch (e) {
            log.error({ title: `[CM_ERROR] resolveSpecialForm - ${fieldId} no legible`, details: e.message });
            return null;
        }
    };

    /**
     * Special Quotations classification (Slice 3). `customform` is the signal. Fallbacks, in order, only when
     * `customform` reads empty: the `cf` request parameter (UI create/edit), the script-written flag
     * `custbody_sads_is_special_frm` (persisted by beforeSubmit) and, on VIEW of a saved record, a
     * `search.lookupFields` of `customform` (1 governance unit). Cash Sale is never special. Fails open (logged).
     * @param {Object} context - User Event context (newRecord, type, request).
     * @returns {{special: boolean, source: string}}
     */
    const resolveSpecialForm = (context) => {
        const { newRecord } = context;
        const recordType = newRecord.type;
        const trace = { customform: null, cf: null, flag: null, lookup: null };
        let result = { special: false, source: 'none' };

        try {
            if (core.getSpecialQuotationFormId(recordType) === null) {
                log.debug(`[CM_DEBUG] isSpecialFormRecord: ${recordType} no admite formulario especial.`);
                return { special: false, source: 'type' };
            }

            trace.customform = readBodyValue(newRecord, 'customform');
            if (!isEmptyValue(trace.customform)) {
                result = { special: core.isSpecialQuotationForm({ recordType, formId: trace.customform }), source: 'customform' };
            } else {
                const params = context.request && context.request.parameters;
                trace.cf = params ? params.cf : null;
                if (!isEmptyValue(trace.cf)) {
                    result = { special: core.isSpecialQuotationForm({ recordType, formId: trace.cf }), source: 'cf' };
                } else {
                    trace.flag = readBodyValue(newRecord, core.SPECIAL_FORM_FLAG_FIELD);
                    if (trace.flag === true || trace.flag === 'T') {
                        result = { special: true, source: 'flag' };
                    } else if (context.type === context.UserEventType.VIEW && newRecord.id) {
                        try {
                            trace.lookup = search.lookupFields({ type: recordType, id: newRecord.id, columns: ['customform'] }).customform;
                            result = { special: core.isSpecialQuotationForm({ recordType, formId: trace.lookup }), source: 'lookup' };
                        } catch (lookupError) {
                            log.error({ title: '[CM_ERROR] resolveSpecialForm - lookupFields customform', details: lookupError.message });
                        }
                    }
                }
            }
        } catch (e) {
            log.error({ title: '[CM_ERROR] resolveSpecialForm', details: e.message });
            result = { special: false, source: 'error' };
        }

        log.debug({
            title: '[CM_DEBUG] isSpecialFormRecord',
            details: `recordType=${recordType} | id=${newRecord.id} | evento=${context.type} | customform=${JSON.stringify(trace.customform)} | cf=${JSON.stringify(trace.cf)} | flag=${JSON.stringify(trace.flag)} | lookup=${JSON.stringify(trace.lookup)} | source=${result.source} | especial=${result.special}`
        });
        return result;
    };

    /**
     * Keeps the script-written flag in line with `customform` (beforeSubmit only), so VIEW can read it when
     * `customform` is not readable there. Never blocks the save.
     */
    const syncSpecialFlag = (newRecord, isSpecial) => {
        if (core.getSpecialQuotationFormId(newRecord.type) === null) return;
        try {
            const current = newRecord.getValue({ fieldId: core.SPECIAL_FORM_FLAG_FIELD });
            const currentChecked = current === true || current === 'T';
            if (currentChecked === isSpecial) return;
            newRecord.setValue({ fieldId: core.SPECIAL_FORM_FLAG_FIELD, value: isSpecial });
            log.debug(`[CM_DEBUG] syncSpecialFlag: ${core.SPECIAL_FORM_FLAG_FIELD}=${isSpecial} (recordType=${newRecord.type}, id=${newRecord.id}).`);
        } catch (e) {
            log.error({ title: '[CM_ERROR] syncSpecialFlag - no se pudo escribir el flag', details: e.message });
        }
    };

    /**
     * Special Quotations business rule: these forms are for external customers, never for subsidiaries
     * (intercompany customers). Server-side authority; the Client Script only warns earlier.
     * Fails closed: if the customer cannot be read, the save is blocked because the rule cannot be verified.
     * Applies in every execution context. Must run outside the margin try/catch so its errors are not
     * re-wrapped as ERR_SISTEMA_MARGENES.
     */
    const assertSpecialFormCustomerAllowed = (newRecord) => {
        const customerId = newRecord.getValue({ fieldId: 'entity' });
        if (!customerId) {
            log.debug('[CM_DEBUG] assertSpecialFormCustomerAllowed: sin cliente, no se valida.');
            return;
        }

        let customerData;
        try {
            customerData = search.lookupFields({
                type: search.Type.CUSTOMER,
                id: customerId,
                columns: ['custentity_alm_check_intercompania']
            });
        } catch (e) {
            log.error({ title: '[CM_ERROR] assertSpecialFormCustomerAllowed - cliente no legible', details: `entity=${customerId} | ${e.message}` });
            throw error.create({
                name: 'ERR_COTIZACION_ESPECIAL_CLIENTE_NO_VERIFICADO',
                message: 'No se pudo verificar si el cliente es una subsidiaria. Intente guardar de nuevo.',
                notifyOff: true
            });
        }

        const isSubsidiary = core.isSubsidiaryCustomer(customerData);
        log.debug(`[CM_DEBUG] assertSpecialFormCustomerAllowed: entity=${customerId} | intercompania=${JSON.stringify(customerData.custentity_alm_check_intercompania)} | subsidiaria=${isSubsidiary}`);
        if (isSubsidiary) {
            log.audit({ title: '[CM_WARN] Subsidiaria bloqueada en formulario especial', details: `recordType=${newRecord.type} | id=${newRecord.id} | entity=${customerId}` });
            throw error.create({
                name: 'ERR_COTIZACION_ESPECIAL_SUBSIDIARIA',
                message: 'Los formularios de Cotizaciones Especiales son solo para clientes externos. No se permite usar una subsidiaria.',
                notifyOff: true
            });
        }
    };

    /**
     * Special Quotations origin rule (Slice 7.3, RN-15), UI only, CREATE only: a special Sales Order (386) must be
     * created by transforming a special Estimate (384) and a special Invoice (385) by transforming a special Sales
     * Order (386). Direct creation and "Make Copy" (no `createdfrom`) are rejected, as are other sources.
     * Source checked by one lookup: `recordtype`, `customform` and the script-written flag (special if either the
     * form or the flag says so). Lookup failure fails closed. Called from beforeLoad (early error page) and
     * beforeSubmit (authority). In beforeLoad, a transform request whose `createdfrom` is not yet readable is let
     * through and left to beforeSubmit. Slice 8 (RN-09): a valid special source must also be approved
     * (`readSourcePending`); a pending source is rejected with ERR_ESPECIAL_ORIGEN_PENDIENTE.
     * Must run outside the margin try/catch.
     * @param {Object} context - User Event context.
     * @param {'beforeLoad'|'beforeSubmit'} stage
     */
    const assertSpecialOrigin = (context, stage) => {
        const { newRecord } = context;
        if (context.type !== context.UserEventType.CREATE) return;
        if (!originRules.requiresOrigin(newRecord.type)) return;
        if (runtime.executionContext !== runtime.ContextType.USER_INTERFACE) return;

        const createdFrom = readBodyValue(newRecord, 'createdfrom');
        const params = (context.request && context.request.parameters) || {};
        if (!createdFrom && stage === 'beforeLoad' && params.transform) {
            log.debug({ title: '[CM_DEBUG] assertSpecialOrigin - transformación sin createdfrom en beforeLoad', details: `${newRecord.type} | transform=${params.transform} | id=${params.id || ''}` });
            return;
        }

        const input = { recordType: newRecord.type, createdFrom };
        if (createdFrom) {
            try {
                const source = search.lookupFields({
                    type: 'transaction',
                    id: createdFrom,
                    columns: ['recordtype', 'customform', core.SPECIAL_FORM_FLAG_FIELD]
                });
                input.sourceType = source.recordtype;
                input.sourceIsSpecial = core.isSpecialQuotationForm({ recordType: source.recordtype, formId: source.customform })
                    || source[core.SPECIAL_FORM_FLAG_FIELD] === true;
                input.sourceForm = source.customform;
            } catch (e) {
                log.error({ title: '[CM_ERROR] assertSpecialOrigin - origen no legible', details: `createdfrom=${createdFrom} | ${e.message}` });
                input.sourceLookupFailed = true;
            }
        }

        let decision = originRules.decideOrigin(input);
        if (decision.allowed && decision.reason === 'ok') {
            const pending = readSourcePending(input.sourceType, createdFrom);
            input.sourceIsPending = pending.pending;
            if (pending.failed) input.sourceLookupFailed = true;
            decision = originRules.decideOrigin(input);
        }
        log.debug({
            title: `[CM_DEBUG] assertSpecialOrigin (${stage})`,
            details: `${newRecord.type} | createdfrom=${JSON.stringify(createdFrom)} | origen=${input.sourceType || ''} | form=${JSON.stringify(input.sourceForm)} | especial=${input.sourceIsSpecial} | pendiente=${input.sourceIsPending} | ${decision.reason}`
        });
        if (decision.allowed) return;

        log.audit({ title: '[CM_WARN] assertSpecialOrigin - bloqueada', details: `${newRecord.type} | etapa=${stage} | motivo=${decision.reason} | createdfrom=${JSON.stringify(createdFrom)} | usuario=${runtime.getCurrentUser().id}` });
        const errorName = { unverified: 'ERR_ESPECIAL_ORIGEN_NO_VERIFICADO', source_pending: 'ERR_ESPECIAL_ORIGEN_PENDIENTE' }[decision.reason]
            || 'ERR_ESPECIAL_ORIGEN_INVALIDO';
        throw error.create({
            name: errorName,
            message: originRules.buildOriginMessage(newRecord.type, decision.reason),
            notifyOff: true
        });
    };

    /** Internal ids of the approval list values, resolved by name once per execution. */
    const estimateStatusIdCache = {};

    /**
     * Internal id of a value of `customlist_sads_se_approval_status`, searched by name (the list ids are assigned by
     * the account, so none is hard-coded). Returns '' when it cannot be resolved; '' reads as pending.
     * @param {string} statusName - `Pendiente` or `Aprobada`.
     * @returns {string}
     */
    const resolveEstimateStatusId = (statusName) => {
        if (Object.prototype.hasOwnProperty.call(estimateStatusIdCache, statusName)) return estimateStatusIdCache[statusName];
        let id = '';
        try {
            const results = search.create({
                type: approvalRules.ESTIMATE_APPROVAL_LIST,
                filters: [['name', 'is', statusName]],
                columns: ['internalid']
            }).run().getRange({ start: 0, end: 1 });
            id = results.length ? String(results[0].id) : '';
        } catch (e) {
            log.error({ title: '[CM_ERROR] resolveEstimateStatusId', details: `${statusName} | ${e.message}` });
        }
        if (!id) log.error({ title: '[CM_ERROR] resolveEstimateStatusId - valor no encontrado', details: statusName });
        estimateStatusIdCache[statusName] = id;
        return id;
    };

    /**
     * Special Quotations approval state on save (Slice 7.1, RN-05/RN-07/RN-08), UI only, special forms only:
     * Estimate 384 → custom field to `Pendiente` on create, edit and inline edit (empty also reads as pending);
     * Sales Order 386 → native `orderstatus` `A` on create (approval not inherited) and on edit/inline edit from
     * `A`/`B`; any later status blocks the edit (ERR_OV_ESPECIAL_NO_EDITABLE). The approval action is Slice 7.2 and
     * runs outside the UI context, so it never resets the state. Native APPROVE events are not handled here.
     * Must run outside the margin try/catch.
     * @param {Object} context - User Event context.
     */
    const applySpecialApprovalState = (context) => {
        if (runtime.executionContext !== runtime.ContextType.USER_INTERFACE) return;

        const { newRecord, oldRecord } = context;
        const eventType = context.type;

        if (newRecord.type === 'estimate') {
            const decision = approvalRules.decideEstimateStatusOnSave({ eventType });
            if (decision.action !== 'set') return;
            const statusId = resolveEstimateStatusId(decision.status);
            newRecord.setValue({ fieldId: approvalRules.ESTIMATE_APPROVAL_FIELD, value: statusId });
            log.audit({
                title: '[CM_DEBUG] applySpecialApprovalState - cotización',
                details: `id=${newRecord.id || ''} | evento=${eventType} | estado=${decision.status} | valor=${JSON.stringify(statusId)}`
            });
            return;
        }

        if (newRecord.type === 'salesorder') {
            const previousStatus = eventType === approvalRules.EVENT.CREATE || !oldRecord
                ? ''
                : oldRecord.getValue({ fieldId: 'orderstatus' });
            const decision = approvalRules.decideSalesOrderStatusOnSave({ eventType, previousStatus });
            if (decision.action === 'block') {
                log.audit({ title: '[CM_WARN] applySpecialApprovalState - OV no editable', details: `id=${newRecord.id} | evento=${eventType} | orderstatus=${previousStatus}` });
                throw error.create({
                    name: 'ERR_OV_ESPECIAL_NO_EDITABLE',
                    message: `Esta Orden de Venta especial ya tiene cumplimiento o facturación (estado ${previousStatus}). No se permite editarla.`,
                    notifyOff: true
                });
            }
            if (decision.action !== 'set') return;
            newRecord.setValue({ fieldId: 'orderstatus', value: decision.status });
            log.audit({
                title: '[CM_DEBUG] applySpecialApprovalState - orden de venta',
                details: `id=${newRecord.id || ''} | evento=${eventType} | orderstatusAnterior=${JSON.stringify(previousStatus)} | orderstatus=${decision.status}`
            });
        }
    };

    /**
     * Inline edit (XEDIT) from a list in the UI: `newRecord` holds only the changed fields, so the special form is
     * read from `oldRecord`. Only the approval reset applies here (Slice 7.1); no other rule runs on XEDIT.
     * @param {Object} context - User Event context.
     */
    const handleSpecialInlineEdit = (context) => {
        const { newRecord, oldRecord } = context;
        if (!oldRecord) return;
        if (runtime.executionContext !== runtime.ContextType.USER_INTERFACE) return;
        const isSpecial = core.isSpecialQuotationForm({ recordType: newRecord.type, formId: readBodyValue(oldRecord, 'customform') });
        log.debug({ title: '[CM_DEBUG] handleSpecialInlineEdit', details: `recordType=${newRecord.type} | id=${newRecord.id} | especial=${isSpecial}` });
        if (isSpecial) applySpecialApprovalState(context);
    };

    /** First value of a lookupFields select/list result (array of {value, text}) or the scalar itself. */
    const lookupValue = (raw) => (Array.isArray(raw) ? (raw.length ? raw[0].value : '') : raw);

    /**
     * Approval state of a special transform source (Slice 8, RN-09), read by lookup.
     * Estimate: approval field vs the `Aprobada` list id (empty or unresolved reads as pending); lookup failure fails
     * closed (`failed`). Sales Order: `statusref` = `pendingApproval`; lookup failure is only logged (fails open:
     * NetSuite itself does not bill a Sales Order pending approval — inference, not verified in the account).
     * @param {string} sourceType - `estimate` or `salesorder`.
     * @param {string|number} sourceId
     * @returns {{pending: boolean, failed: boolean}}
     */
    const readSourcePending = (sourceType, sourceId) => {
        if (sourceType === 'estimate') {
            try {
                const raw = search.lookupFields({ type: 'estimate', id: sourceId, columns: [approvalRules.ESTIMATE_APPROVAL_FIELD] })[approvalRules.ESTIMATE_APPROVAL_FIELD];
                const approvedId = resolveEstimateStatusId(approvalRules.ESTIMATE_STATUS.APPROVED);
                const value = String(lookupValue(raw) || '');
                return { pending: !(approvedId && value === approvedId), failed: false };
            } catch (e) {
                log.error({ title: '[CM_ERROR] readSourcePending - cotización', details: `id=${sourceId} | ${e.message}` });
                return { pending: true, failed: true };
            }
        }
        if (sourceType === 'salesorder') {
            try {
                const ref = String(lookupValue(search.lookupFields({ type: 'salesorder', id: sourceId, columns: ['statusref'] }).statusref) || '');
                log.debug({ title: '[CM_DEBUG] readSourcePending - orden de venta', details: `id=${sourceId} | statusref=${JSON.stringify(ref)}` });
                return { pending: ref === 'pendingApproval', failed: false };
            } catch (e) {
                log.error({ title: '[CM_ERROR] readSourcePending - orden de venta (se permite)', details: `id=${sourceId} | ${e.message}` });
                return { pending: false, failed: false };
            }
        }
        return { pending: false, failed: false };
    };

    /**
     * Pending state of a special record shown in VIEW (Slice 7.2). Estimate: field value vs the `Aprobada` list id.
     * Sales Order: `orderstatus`; if it reads empty in VIEW, `statusref` by lookup (`pendingApproval` = `A`).
     * @returns {boolean}
     */
    const isSpecialRecordPending = (newRecord) => {
        if (newRecord.type === 'estimate') {
            const approvedId = resolveEstimateStatusId(approvalRules.ESTIMATE_STATUS.APPROVED);
            const value = String(readBodyValue(newRecord, approvalRules.ESTIMATE_APPROVAL_FIELD) || '');
            const statusName = approvedId && value === approvedId ? approvalRules.ESTIMATE_STATUS.APPROVED : '';
            return approvalRules.isPendingApproval({ recordType: 'estimate', estimateStatusName: statusName });
        }
        let orderStatus = readBodyValue(newRecord, 'orderstatus');
        if (!orderStatus && newRecord.id) {
            try {
                const ref = search.lookupFields({ type: newRecord.type, id: newRecord.id, columns: ['statusref'] }).statusref;
                const refValue = Array.isArray(ref) && ref.length ? ref[0].value : ref;
                orderStatus = refValue === 'pendingApproval' ? approvalRules.SO_STATUS.PENDING_APPROVAL : String(refValue || '');
            } catch (e) {
                log.error({ title: '[CM_ERROR] isSpecialRecordPending - statusref', details: e.message });
            }
        }
        return approvalRules.isPendingApproval({ recordType: 'salesorder', orderStatus });
    };

    /**
     * Inline click handler for `form.addButton` (no client script module): navigates the current tab to `target`.
     * NetSuite renders functionName as `onclick="require([], function(){ <functionName>(); }); return false;"`
     * (verified in the account, 2026-12-04): it appends `()`, so the value must be a function expression. No
     * semicolons and single quotes only; a URL with quotes, backslashes or angle brackets is rejected.
     * @param {string} target - URL from `url.resolveScript`.
     * @returns {string}
     */
    const buildRedirectHandler = (target) => {
        if (/["'\\<>;]/.test(target)) throw new Error(`URL del Suitelet con caracteres no permitidos: ${target}`);
        return `(function(){window.location.href='${target}'})`;
    };

    /**
     * Special Estimate/Sales Order VIEW (Slice 7.2, UI affordance only; the Suitelet is the authority):
     * removes the native Sales Order Approve button (the only approval path is the Suitelet) and, when the record
     * is pending and the user is authorized, adds the `Aprobar` button that opens the approval Suitelet.
     */
    const applySpecialApprovalButtons = (context) => {
        const { newRecord, form } = context;
        if (!form || !newRecord.id || !approvalRules.SUPPORTED_APPROVAL_TYPES.includes(newRecord.type)) return;
        if (runtime.executionContext !== runtime.ContextType.USER_INTERFACE) return;

        if (newRecord.type === 'salesorder') {
            try {
                form.removeButton({ id: 'approve' });
            } catch (e) {
                log.error({ title: '[CM_ERROR] applySpecialApprovalButtons - quitar approve nativo', details: e.message });
            }
        }

        try {
            if (!isSpecialRecordPending(newRecord)) return;
            const auth = approvalGateway.evaluateCurrentUser();
            log.debug({
                title: '[CM_DEBUG] applySpecialApprovalButtons',
                details: `${newRecord.type} ${newRecord.id} | usuario=${auth.userId} | autorizado=${auth.allowed} (${auth.reason})`
            });
            if (!auth.allowed) return;
            const target = url.resolveScript({
                scriptId: approvalRules.APPROVAL_SUITELET.scriptId,
                deploymentId: approvalRules.APPROVAL_SUITELET.deploymentId,
                params: {
                    [approvalRules.APPROVAL_SUITELET.recordTypeParam]: newRecord.type,
                    [approvalRules.APPROVAL_SUITELET.recordIdParam]: String(newRecord.id)
                }
            });
            form.addButton({
                id: 'custpage_sads_se_approve',
                label: 'Aprobar',
                // NetSuite calls functionName as a function (appends `()`); see buildRedirectHandler.
                functionName: buildRedirectHandler(target)
            });
        } catch (e) {
            log.error({ title: '[CM_ERROR] applySpecialApprovalButtons', details: e.message });
        }
    };

    /**
     * Native Sales Order approval (APPROVE event, Slice 7.2): blocked on special forms in the UI context (record
     * button and the native approval list), so the Suitelet is the only approval path. The Suitelet saves in the
     * SUITELET context and is not affected. Form from newRecord, then oldRecord, then the special flag, then a lookup.
     * Must run outside the margin try/catch.
     */
    const assertNoNativeSpecialApproval = (context) => {
        const { newRecord, oldRecord } = context;
        if (newRecord.type !== 'salesorder') return;
        if (runtime.executionContext !== runtime.ContextType.USER_INTERFACE) return;

        let formId = readBodyValue(newRecord, 'customform') || (oldRecord ? readBodyValue(oldRecord, 'customform') : null);
        let isSpecial = formId ? core.isSpecialQuotationForm({ recordType: newRecord.type, formId }) : false;
        if (!formId && oldRecord) isSpecial = readBodyValue(oldRecord, core.SPECIAL_FORM_FLAG_FIELD) === true;
        if (!formId && !isSpecial && newRecord.id) {
            try {
                formId = search.lookupFields({ type: newRecord.type, id: newRecord.id, columns: ['customform'] }).customform;
                isSpecial = core.isSpecialQuotationForm({ recordType: newRecord.type, formId });
            } catch (e) {
                log.error({ title: '[CM_ERROR] assertNoNativeSpecialApproval - lookup', details: e.message });
            }
        }
        log.debug({ title: '[CM_DEBUG] assertNoNativeSpecialApproval', details: `id=${newRecord.id} | customform=${JSON.stringify(formId)} | especial=${isSpecial}` });
        if (!isSpecial) return;

        log.audit({ title: '[CM_WARN] assertNoNativeSpecialApproval - bloqueada', details: `id=${newRecord.id} | usuario=${runtime.getCurrentUser().id}` });
        throw error.create({
            name: 'ERR_OV_ESPECIAL_APROBACION_NATIVA',
            message: 'Las Órdenes de Venta especiales se aprueban solo con el botón "Aprobar" del sistema de cotizaciones especiales.',
            notifyOff: true
        });
    };

    /**
     * Pending special Estimate VIEW (Slice 8, RN-09, UI affordance only; `assertSpecialOrigin` is the authority):
     * removes the native `createsalesord` until the Estimate is approved. Sales Order: no change (NetSuite shows no
     * billing button while pending — inference). Delete, void and cancel are not restricted (requester, 2026-12-05).
     */
    const hideSpecialPendingTransformButtons = (context) => {
        const { newRecord, form } = context;
        if (!form || !newRecord.id || newRecord.type !== 'estimate') return;
        if (runtime.executionContext !== runtime.ContextType.USER_INTERFACE) return;
        try {
            if (!isSpecialRecordPending(newRecord)) return;
            form.removeButton({ id: 'createsalesord' });
            log.debug({ title: '[CM_DEBUG] hideSpecialPendingTransformButtons', details: `estimate ${newRecord.id} | createsalesord removido (pendiente)` });
        } catch (e) {
            log.error({ title: '[CM_ERROR] hideSpecialPendingTransformButtons', details: e.message });
        }
    };

    /**
     * Special Estimate VIEW: only the native Sales Order conversion stays, regardless of freight term.
     * UI affordance only; server-side rules remain the authority.
     */
    const hideSpecialEstimateButtons = (context) => {
        const { newRecord, form } = context;
        if (newRecord.type !== 'estimate' || !form) return;
        ['createcashsale', 'createinvoice'].forEach((id) => {
            try {
                form.removeButton({ id });
                log.debug(`[CM_DEBUG] hideSpecialEstimateButtons: botón ${id} removido.`);
            } catch (e) {
                log.error({ title: `[CM_ERROR] hideSpecialEstimateButtons - ${id}`, details: e.message });
            }
        });
    };

    /**
     * Hides native conversion buttons exclusively on the Estimate record.
     * This logic is NOT replicated on salesorder, invoice, or cashsale.
     */
    const hideEstimateOnlyButtons = (context) => {
        const { newRecord, form } = context;

        if (newRecord.type !== 'estimate') return;

        try {
            const terminos = newRecord.getValue({ fieldId: 'custbody_freigth_service_terms' });

            // 2 = SIN ENVIO
            if (terminos === '2') {
                log.debug('[CM_DEBUG] Condición de envío: SIN ENVÍO. Bloqueando Orden de Venta.');
                form.removeButton({ id: 'createsalesord' });
            }
            // 1 = HOY, 3 = 3 DIAS
            else if (terminos === '1' || terminos === '3') {
                log.debug('[CM_DEBUG] Condición de envío: CON ENVÍO. Permitiendo creación de transacciones.');
                form.removeButton({ id: 'createcashsale' });
                form.removeButton({ id: 'createinvoice' });
            }
        } catch (e) {
            log.error({ title: 'Error en hideEstimateOnlyButtons', details: e.message });
        }
    };

    /**
     * Carries margin/surcharge state from the source transaction into the target
     * transaction during native transforms (estimate → salesorder, estimate → invoice,
     * estimate → cashsale, salesorder → invoice, salesorder → cashsale).
     * Runs in beforeLoad CREATE so the Client Script sees the correct seeded values.
     */
    const carryOverMarginState = (newRecord) => {
        const createdFrom = newRecord.getValue({ fieldId: 'createdfrom' });
        if (!createdFrom) return;

        try {
            const sourceTypeData = search.lookupFields({
                type: 'transaction',
                id: createdFrom,
                columns: ['recordtype']
            });
            const sourceType = sourceTypeData.recordtype;

            if (!sourceType || !['estimate', 'salesorder'].includes(sourceType)) return;

            const sourceRecord = record.load({
                type: sourceType,
                id: createdFrom
            });

            // Header fields carried from source
            const headerFields = [
                'custbody_cust_serv_lvl',
                'custbody_curr_cust_discount_limit',
                'custbody_customer_level_service_rec',
                'custbody_freigth_service_terms'
            ];

            headerFields.forEach((fieldId) => {
                try {
                    const value = sourceRecord.getValue({ fieldId });
                    if (value !== null && value !== undefined && value !== '') {
                        newRecord.setValue({ fieldId, value, ignoreFieldChange: true });
                    }
                } catch (e) {
                    log.error({ title: `Error carry-over header ${fieldId}`, details: e.message });
                }
            });

            // Line fields carried from source. Matching uses line index because
            // NetSuite native transform preserves line order.
            const lineFields = [
                'custcol_precio_sin_margen',
                'custcol_mergn_desc_solicitado',
                'custcol_margen_aplicado',
                'custcol_sang_monto_sobrecargo_apli',
                'custcol_drt_sobre_cargo'
            ];

            const sourceLineCount = sourceRecord.getLineCount({ sublistId: 'item' });
            const targetLineCount = newRecord.getLineCount({ sublistId: 'item' });
            const linesToProcess = Math.min(sourceLineCount, targetLineCount);

            for (let i = 0; i < linesToProcess; i++) {
                lineFields.forEach((fieldId) => {
                    try {
                        const value = sourceRecord.getSublistValue({
                            sublistId: 'item',
                            fieldId,
                            line: i
                        });
                        if (value !== null && value !== undefined && value !== '') {
                            newRecord.setSublistValue({
                                sublistId: 'item',
                                fieldId,
                                line: i,
                                value,
                                ignoreFieldChange: true
                            });
                        }
                    } catch (e) {
                        log.error({ title: `Error carry-over line ${fieldId}:${i}`, details: e.message });
                    }
                });
            }
        } catch (e) {
            log.error({ title: 'Error en carryOverMarginState', details: e.message });
        }
    };

    /**
     * Trigger 1: User limit and surcharge config injection, plus state carry-over
     * from source transaction on native transforms.
     */
    const beforeLoad = (context) => {
        const newRecord = context.newRecord;

        // General Invoice line lock first: independent of the margin injections and of any later form bypass.
        if (context.type === context.UserEventType.CREATE || context.type === context.UserEventType.EDIT) {
            try {
                lockInvoiceItemColumns(context);
            } catch (e) {
                log.error({ title: 'Error en beforeLoad - Invoice line lock', details: e.message });
            }
        }

        // Special Quotations forms (Slice 3): no margin injections, carry-over or freight-term buttons.
        // Placed after the Invoice line lock so the lock is never bypassed.
        if (resolveSpecialForm(context).special) {
            log.debug(`[CM_DEBUG] beforeLoad: formulario especial (${context.type}). Se omiten inyecciones y carry-over del sistema de márgenes.`);
            if (context.type === context.UserEventType.VIEW) {
                hideSpecialEstimateButtons(context);
                applySpecialApprovalButtons(context);
                // Slice 8: a pending special Estimate cannot be transformed.
                hideSpecialPendingTransformButtons(context);
            }
            // Slice 7.3: direct creation of a special Sales Order / Invoice stops at load (error page).
            assertSpecialOrigin(context, 'beforeLoad');
            return;
        }

        // Only run on create or edit to initialize data
        if (context.type === context.UserEventType.CREATE || context.type === context.UserEventType.EDIT) {
            try {
                const user = runtime.getCurrentUser();

                const employeeData = search.lookupFields({
                    type: search.Type.EMPLOYEE,
                    id: user.id,
                    columns: ['custentity_user_margin_limit']
                });

                const limiteUsuario = parseFloat(employeeData.custentity_user_margin_limit) || 0;
                log.debug('Limite de usuario: ', limiteUsuario);
                newRecord.setValue({
                    fieldId: 'custbody_curr_user_discount_limit',
                    value: limiteUsuario
                });

                const configRecord = search.lookupFields({
                    type: 'customrecord_sang_conf_sobrecargos',
                    id: 1,
                    columns: ['custrecord_sang_sc_rango1', 'custrecord_sang_sc_rango2', 'custrecord_sang_sc_rango3', 'custrecord_sang_sc_rango4']
                });

                // Convert native text percentages to decimal and pack as JSON
                const surchargeConfigJSON = {
                    rango1: (parseFloat(configRecord.custrecord_sang_sc_rango1) || 0) / 100,
                    rango2: (parseFloat(configRecord.custrecord_sang_sc_rango2) || 0) / 100,
                    rango3: (parseFloat(configRecord.custrecord_sang_sc_rango3) || 0) / 100,
                    rango4: (parseFloat(configRecord.custrecord_sang_sc_rango4) || 0) / 100
                };

                newRecord.setValue({
                    fieldId: 'custbody_sang_hidden_surcharge_config',
                    value: JSON.stringify(surchargeConfigJSON)
                });

            } catch (e) {
                log.error({ title: 'Error en beforeLoad - Inyecciones', details: e.message });
                // Do not block load; just log the error
            }

            // Carry margin state from source transaction on native transform
            carryOverMarginState(newRecord);
        }

        if (context.type === context.UserEventType.VIEW) {
            hideEstimateOnlyButtons(context);
        }
    };

    /**
     * Guardián Final: Validación en cascada antes de guardar en Base de Datos.
     */
    const beforeSubmit = (context) => {
        // Inline edit from a list (Slice 7.1): only the Special Quotations approval reset applies.
        if (context.type === context.UserEventType.XEDIT) {
            handleSpecialInlineEdit(context);
            return;
        }

        // Native Sales Order approval (Slice 7.2): special forms approve only through the approval Suitelet.
        if (context.type === context.UserEventType.APPROVE) {
            assertNoNativeSpecialApproval(context);
            return;
        }

        // Solo validamos cuando se crea o se edita la transacción
        if (context.type !== context.UserEventType.CREATE && context.type !== context.UserEventType.EDIT) return;

        const newRecord = context.newRecord;

        // General Invoice line lock guard: outside the try below so its error is not re-wrapped as ERR_SISTEMA_MARGENES.
        assertInvoiceLinesUnchanged(context);

        // Form rule exemptions (FRE-01): listed forms skip only the nonzero-sale rule and the line-amount
        // consistency check. The Invoice line lock above and every other rule below keep running.
        const isExemptForm = isRuleExemptForm(newRecord);

        // Horizontal nonzero-sale rule (Slice 5.1): every form, normal and special; before the special-form early
        // return and outside the margin try/catch so ERR_VENTA_MONTO_CERO is not re-wrapped.
        if (!isExemptForm) assertNonzeroSale(context);

        // Special Quotations forms (Slice 3): after the Invoice line lock guard, outside the margin try/catch so
        // the error names are preserved. No margin or line-consistency validation; subsidiary customers rejected.
        const isSpecial = resolveSpecialForm(context).special;
        syncSpecialFlag(newRecord, isSpecial);
        if (isSpecial) {
            assertSpecialFormCustomerAllowed(newRecord);
            assertSpecialOrigin(context, 'beforeSubmit');
            applySpecialApprovalState(context);
            log.debug(`[CM_DEBUG] beforeSubmit: formulario especial (${context.type}) validado. Se omite la validación del sistema de márgenes.`);
            return;
        }

        try {
            // 1. Obtener variables de cabecera en memoria (Ajustar ID de campos)
            const limiteUsuario = parseFloat(newRecord.getValue({ fieldId: 'custbody_curr_user_discount_limit' })) || 0;
            let reduccionServicio = parseFloat(newRecord.getValue({ fieldId: 'custbody_cust_serv_lvl' })) || 0;

            // Normalización de seguridad: Si viene como entero (ej. 20 para 20%), lo pasamos a decimal (0.20)
            // Si ya viene como decimal (0.20), lo dejamos intacto.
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

            // Las subsidiarias usan el price level "SUBSIDIARIAS" ya calculado;
            // no se valida jerarquía de descuentos ni se aplica sobrecargo,
            // pero sí se valida la consistencia Tarifa/Subtotal de cada línea.
            if (esSubsidiaria) {
                log.debug('[CM_DEBUG] Cliente subsidiaria detectado. Se omite validación de márgenes (se valida consistencia).');
            }

            const lineCount = newRecord.getLineCount({ sublistId: 'item' });

            // 2. Iterar sobre las líneas para validar la matriz matemática
            for (let i = 0; i < lineCount; i++) {
                const itemType = newRecord.getSublistValue({ sublistId: 'item', fieldId: 'itemtype', line: i });

                if (itemType === 'Group' || itemType === 'Kit' || itemType === 'EndGroup') continue;

                // Consistency guard: applies to every priced line, subsidiary included; skipped on exempt forms (FRE-01).
                const rate = parseFloat(newRecord.getSublistValue({ sublistId: 'item', fieldId: 'rate', line: i })) || 0;
                const amount = parseFloat(newRecord.getSublistValue({ sublistId: 'item', fieldId: 'amount', line: i })) || 0;
                const quantity = parseFloat(newRecord.getSublistValue({ sublistId: 'item', fieldId: 'quantity', line: i })) || 0;
                if (!isExemptForm && !core.isLineAmountConsistent({ rate, amount, quantity })) {
                    throw error.create({
                        name: 'ERR_INCONSISTENCIA_TARIFA_SUBTOTAL',
                        message: `Línea ${i + 1}: el subtotal (${amount}) no corresponde a Tarifa (${rate}) × Cantidad (${quantity}).`
                    });
                }

                if (esSubsidiaria) continue; // subsidiary: consistency only, skip margin hierarchy

                const descSolicitado = (parseFloat(newRecord.getSublistValue({
                    sublistId: 'item',
                    fieldId: 'custcol_mergn_desc_solicitado',
                    line: i
                })) || 0) / 100;

                if (descSolicitado === 0) continue;

                // Límite máximo del artículo
                const limiteArticulo = (parseFloat(newRecord.getSublistValue({
                    sublistId: 'item',
                    fieldId: 'custcol_maxdiscount_margin_percent',
                    line: i
                })) || 0) / 100;

                // --- MATEMÁTICA Y VALIDACIÓN EN CASCADA ---

                if (descSolicitado > limiteArticulo) {
                    throw error.create({
                        name: 'ERR_CAPACIDAD_ARTICULO_EXCEDIDA',
                        message: `Línea ${i + 1}: El descuento (${(descSolicitado * 100).toFixed(2)}%) supera la capacidad máxima de este artículo.`,
                    });
                }

                // Regla B: Validamos contra el Límite del Cliente
                const limiteClienteReducido = limiteCliente * (1 - reduccionServicio);
                if (descSolicitado > limiteClienteReducido) {
                    throw error.create({
                        name: 'ERR_LIMITE_CLIENTE_EXCEDIDO',
                        message: `Línea ${i + 1}: El descuento supera el límite del cliente permitido por las condiciones de envío (${(limiteClienteReducido * 100).toFixed(2)}%).`,
                    });
                }

                // Regla C: Validamos contra la Autoridad Personal del Vendedor (Usuario)
                if (descSolicitado > limiteUsuario) {
                    throw error.create({
                        name: 'ERR_LIMITE_USUARIO_EXCEDIDO',
                        message: `Línea ${i + 1}: El descuento (${(descSolicitado * 100).toFixed(2)}%) excede tu límite de autorización personal (${(limiteUsuario * 100).toFixed(2)}%).`,
                    });
                }
            }

        } catch (e) {
            // Re-lanzamos nuestros errores de validación de negocio para bloquear el guardado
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

    return {
        beforeLoad: beforeLoad,
        beforeSubmit: beforeSubmit
    };
});