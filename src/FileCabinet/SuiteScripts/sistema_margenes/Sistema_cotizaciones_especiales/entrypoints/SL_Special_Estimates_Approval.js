/**
 * @NApiVersion 2.1
 * @NScriptType Suitelet
 * @NModuleScope SameAccount
 * @description Special Quotations, Slice 7.2 (RN-05, RN-06, RN-11): approval action for special Estimates (384) and
 * special Sales Orders (386).
 * GET shows a confirmation page; POST re-validates everything and writes the approved state:
 * Estimate → `custbody_sads_se_approval_status` = `Aprobada`; Sales Order → native `orderstatus` = `B`.
 * The save runs in the SUITELET context, so the UI-only reset of Slice 7.1 does not revert it.
 * Authority: only a user in the JSON parameter `custscript_sads_se_approvers` (no role exception; requester decision
 * 2026-12-04). Self-approval is allowed. Audit through N/log until the Logger slice.
 */
define([
    'N/record',
    'N/redirect',
    'N/url',
    'N/format',
    'N/ui/serverWidget',
    '../../CM_Margin_System_Core',
    '../domain/SE_Approval_Rules',
    '../infrastructure/SE_Approval_Gateway'
], (record, redirect, url, format, serverWidget, core, approvalRules, gateway) => {

    const PARAMS = approvalRules.APPROVAL_SUITELET;
    const RECORD_LABEL = Object.freeze({ estimate: 'Cotización especial', salesorder: 'Orden de Venta especial' });

    const escapeHtml = (value) => String(value === null || value === undefined ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    /**
     * Money for display: `$` + the user's currency format (e.g. `$1,740.00`). Falls back to 2 decimals with
     * thousands separators if N/format fails.
     */
    const formatMoney = (value) => {
        const amount = Number(value) || 0;
        try {
            return `$${format.format({ value: amount, type: format.Type.CURRENCY })}`;
        } catch (e) {
            return `$${amount.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
        }
    };

    const recordLink = (recordType, recordId) => {
        try {
            return url.resolveRecord({ recordType, recordId, isEditMode: false });
        } catch (e) {
            return '';
        }
    };

    /**
     * Full server-side check, run on GET and again on POST. Never trusts the request beyond type and id.
     * @returns {{ok: true, rec: record.Record, auth: Object}|{ok: false, message: string}}
     */
    const validateRequest = (recordType, recordId, auth) => {
        if (!approvalRules.SUPPORTED_APPROVAL_TYPES.includes(recordType) || !/^[1-9][0-9]*$/.test(recordId || '')) {
            return { ok: false, message: 'Solicitud inválida: tipo o número de registro no reconocido.' };
        }
        if (!auth.allowed) {
            const detail = auth.reason === 'invalid_list'
                ? ' La lista de aprobadores está mal configurada; avise al administrador.'
                : '';
            return { ok: false, message: `No está autorizado para aprobar ${RECORD_LABEL[recordType]}s.${detail}` };
        }

        let rec;
        try {
            rec = record.load({ type: recordType, id: recordId, isDynamic: false });
        } catch (e) {
            log.error({ title: '[CM_ERROR] SL_Special_Estimates_Approval - carga', details: `${recordType} ${recordId} | ${e.message}` });
            return { ok: false, message: 'No se pudo cargar el registro.' };
        }

        const formId = rec.getValue({ fieldId: 'customform' });
        const isSpecial = formId
            ? core.isSpecialQuotationForm({ recordType, formId })
            : rec.getValue({ fieldId: core.SPECIAL_FORM_FLAG_FIELD }) === true;
        if (!isSpecial) {
            return { ok: false, message: 'El registro no usa un formulario especial; no aplica esta aprobación.' };
        }

        const pending = approvalRules.isPendingApproval({
            recordType,
            estimateStatusName: recordType === 'estimate' ? rec.getText({ fieldId: approvalRules.ESTIMATE_APPROVAL_FIELD }) : '',
            orderStatus: recordType === 'salesorder' ? rec.getValue({ fieldId: 'orderstatus' }) : ''
        });
        if (!pending) {
            return { ok: false, message: `La ${RECORD_LABEL[recordType]} no está pendiente de aprobación.` };
        }
        return { ok: true, rec };
    };

    const writeMessagePage = (response, recordType, recordId, message) => {
        const form = serverWidget.createForm({ title: 'Aprobación de transacción especial' });
        const link = recordId && approvalRules.SUPPORTED_APPROVAL_TYPES.includes(recordType) ? recordLink(recordType, recordId) : '';
        form.addField({ id: 'custpage_sads_se_msg', type: serverWidget.FieldType.INLINEHTML, label: ' ' })
            .defaultValue = `<p style="font-size:14px">${escapeHtml(message)}</p>`
                + (link ? `<p><a href="${escapeHtml(link)}">Regresar al registro</a></p>` : '');
        response.writePage(form);
    };

    const writeConfirmationPage = (response, recordType, recordId, rec) => {
        const form = serverWidget.createForm({ title: `Aprobar ${RECORD_LABEL[recordType]}` });
        const summary = [
            ['Folio', rec.getValue({ fieldId: 'tranid' })],
            ['Cliente', rec.getText({ fieldId: 'entity' })],
            ['Total', formatMoney(rec.getValue({ fieldId: 'total' }))]
        ].map(([label, value]) => `<tr><td style="padding:2px 12px 2px 0"><b>${label}</b></td><td>${escapeHtml(value)}</td></tr>`).join('');
        const link = recordLink(recordType, recordId);

        form.addField({ id: 'custpage_sads_se_summary', type: serverWidget.FieldType.INLINEHTML, label: ' ' })
            .defaultValue = `<table style="font-size:14px">${summary}</table>`
                + '<p style="font-size:14px">Al confirmar, la transacción queda aprobada. Cualquier edición posterior la regresa a pendiente.</p>'
                + (link ? `<p><a href="${escapeHtml(link)}">Cancelar y regresar</a></p>` : '');
        // Future extension point (plan v3): an authenticator (TOTP) code field goes here and is checked on POST.
        const typeField = form.addField({ id: PARAMS.recordTypeParam, type: serverWidget.FieldType.TEXT, label: 'Tipo' });
        typeField.defaultValue = recordType;
        typeField.updateDisplayType({ displayType: serverWidget.FieldDisplayType.HIDDEN });
        const idField = form.addField({ id: PARAMS.recordIdParam, type: serverWidget.FieldType.TEXT, label: 'Registro' });
        idField.defaultValue = recordId;
        idField.updateDisplayType({ displayType: serverWidget.FieldDisplayType.HIDDEN });
        form.addSubmitButton({ label: 'Confirmar aprobación' });
        response.writePage(form);
    };

    /**
     * Writes the approved state and saves. Estimate list value resolved by name; never hard-coded.
     */
    const approve = (rec, recordType) => {
        const target = approvalRules.approvedStateFor(recordType);
        let value = target.value;
        if (recordType === 'estimate') {
            value = gateway.resolveEstimateStatusId(approvalRules.ESTIMATE_STATUS.APPROVED);
            if (!value) throw new Error('No se encontró el valor "Aprobada" en la lista de estados.');
        }
        rec.setValue({ fieldId: target.fieldId, value });
        rec.save({ enableSourcing: false, ignoreMandatoryFields: true });
    };

    const onRequest = (context) => {
        const { request, response } = context;
        const params = request.parameters || {};
        const recordType = String(params[PARAMS.recordTypeParam] || '');
        const recordId = String(params[PARAMS.recordIdParam] || '');
        const isPost = request.method === 'POST';

        const auth = gateway.evaluateCurrentUser({ fromCurrentScript: true });
        const check = validateRequest(recordType, recordId, auth);
        log.audit({
            title: `[CM_DEBUG] SL_Special_Estimates_Approval - ${isPost ? 'POST' : 'GET'}`,
            details: `usuario=${auth.userId} | autorizado=${auth.allowed} (${auth.reason}) | ${recordType} ${recordId} | valido=${check.ok}${check.ok ? '' : ` | ${check.message}`}`
        });

        if (!check.ok) {
            writeMessagePage(response, recordType, recordId, check.message);
            return;
        }
        if (!isPost) {
            writeConfirmationPage(response, recordType, recordId, check.rec);
            return;
        }

        try {
            approve(check.rec, recordType);
        } catch (e) {
            log.error({ title: '[CM_ERROR] SL_Special_Estimates_Approval - aprobación', details: `usuario=${auth.userId} | ${recordType} ${recordId} | ${e.name || ''} ${e.message}` });
            writeMessagePage(response, recordType, recordId, `No se pudo aprobar: ${e.message}`);
            return;
        }
        log.audit({
            title: '[CM_DEBUG] SL_Special_Estimates_Approval - APROBADA',
            details: `usuario=${auth.userId} | motivo=${auth.reason} | ${recordType} ${recordId}`
        });
        redirect.toRecord({ type: recordType, id: recordId });
    };

    return { onRequest };
});
