/**
 * @NApiVersion 2.1
 * @NScriptType ClientScript
 * @NModuleScope SameAccount
 * @description UI controller for price injection, global state, and line-level margin rule validation on sale transactions.
 * @author Saul Ivan Angulo Varela
 * @contact saul.angulo98@gmail.com
 * @version 1.1.0
 * @copyright Saul Angulo Development Services
 * @RiotID - ares98
 */

define(['N/ui/dialog', 'N/search', 'N/runtime', './CM_Margin_System_Core', './CM_Surcharge_System_Core', './CM_Nonzero_Sale_Rules',
    './Form_Rule_Exemptions/domain/FRE_Form_Exemption_Rules'],
    (dialog, search, runtime, core, surchargeCore, nonzeroRules, exemptRules) => {

        // Estado global para cachear límites y controlar el flujo de la UI
        const globalState = {
            limiteCliente: 0,
            limiteUsuario: 0,
            reduccionServicioActual: 0,
            nivelesEnvio: { noEnvio: 0, envioHoy: 0, envioDias: 0 },
            isRecalculating: false,
            terminoEntregaAnterior: null,
            configSobrecargos: {},
            esSubsidiaria: false,
            isLoadingCustomer: false
        };

        const getSubsidiaryPriceLevel = () => {
            try {
                const priceLevelId = parseInt(runtime.getCurrentScript().getParameter({
                    name: 'custscript_alm_price_lvl_subsidiaria'
                }), 10);
                return priceLevelId || 6;
            } catch (e) {
                return 6;
            }
        };

        /**
         * Form rule exemptions (FRE-01, slice 2/3): company parameter `custscript_alm_cs_exempt_forms` (JSON array of
         * form IDs) read once per page. Malformed or unreadable → empty list, so no form is exempt (fail closed).
         */
        let exemptFormIdsCache = null;
        const getExemptFormIds = () => {
            if (exemptFormIdsCache) return exemptFormIdsCache;
            let rawValue = '';
            try {
                rawValue = runtime.getCurrentScript().getParameter({ name: exemptRules.CS_PARAMETER });
            } catch (e) {
                console.error(`[CM_ERROR] No se pudo leer ${exemptRules.CS_PARAMETER}; ningún formulario queda exento:`, e);
                exemptFormIdsCache = [];
                return exemptFormIdsCache;
            }
            const parsed = exemptRules.parseExemptFormIds(rawValue);
            if (!parsed.ok) {
                console.error(`[CM_ERROR] ${exemptRules.CS_PARAMETER} inválido (${parsed.error}); ningún formulario queda exento.`);
            }
            exemptFormIdsCache = parsed.ids;
            return exemptFormIdsCache;
        };

        /**
         * True when `customform` is in the exemption list. Only the nonzero-sale check (saveRecord) and the
         * line-amount consistency check (validateLine) read it; every other rule ignores it. Fails closed (false).
         */
        const loggedExemptEntryPoints = {};
        const isRuleExemptForm = (rec, entryPoint) => {
            try {
                const exempt = exemptRules.isExemptForm(getExemptFormIds(), rec.getValue({ fieldId: 'customform' }));
                if (exempt && !loggedExemptEntryPoints[entryPoint]) {
                    loggedExemptEntryPoints[entryPoint] = true;
                    console.log(`[CM_DEBUG] Formulario exento (FRE-01): ${entryPoint} omite su regla (se registra una vez).`);
                }
                return exempt;
            } catch (e) {
                console.error('[CM_ERROR] isRuleExemptForm: no se pudo leer customform; se aplican las reglas:', e);
                return false;
            }
        };

        const isFieldAvailable = (rec, fieldId) => {
            try {
                rec.getField({ fieldId });
                return true;
            } catch (e) {
                return false;
            }
        };

        /**
         * True on Special Quotations forms (Slice 3): `customform` equals the registered special form for the record
         * type (verified readable in the client on Create). The margin system must not calculate, validate or
         * re-price there. Read on every entry point. Fails open (normal behavior) when the form cannot be read.
         * The Invoice line lock (validateInsert/validateDelete, installCopyPreviousBlock) never calls this guard.
         */
        let isSpecialFormReadWarned = false;
        const isSpecialForm = (rec) => {
            try {
                return core.isSpecialQuotationForm({ recordType: rec.type, formId: rec.getValue({ fieldId: 'customform' }) });
            } catch (e) {
                if (!isSpecialFormReadWarned) {
                    isSpecialFormReadWarned = true;
                    console.warn('[CM_WARN] isSpecialForm: no se pudo leer customform; se trata como formulario normal:', e);
                }
                return false;
            }
        };

        /** Logs the bypass once per entry point (fieldChanged, postSourcing and validateLine fire many times). */
        const loggedBypassEntryPoints = {};
        const logSpecialFormBypass = (entryPoint) => {
            if (loggedBypassEntryPoints[entryPoint]) return;
            loggedBypassEntryPoints[entryPoint] = true;
            console.log(`[CM_DEBUG] Formulario especial: ${entryPoint} omitido (se registra una vez por punto de entrada).`);
        };

        /**
         * Special Quotations are for external customers only. Early warning in the UI; the User Event
         * `beforeSubmit` remains the authority (ERR_COTIZACION_ESPECIAL_SUBSIDIARIA).
         * @param {Object} rec - Current record (client-side).
         * @param {boolean} clearOnBlocked - When true, the customer is cleared after the alert (user just picked it).
         */
        const verifySpecialFormCustomer = (rec, clearOnBlocked) => {
            const customerId = rec.getValue({ fieldId: 'entity' });
            if (!customerId) return;

            search.lookupFields.promise({
                type: search.Type.CUSTOMER,
                id: customerId,
                columns: ['custentity_alm_check_intercompania']
            }).then((customerData) => {
                // Ignore a stale answer if the user already picked another customer.
                if (String(rec.getValue({ fieldId: 'entity' })) !== String(customerId)) return;
                const isSubsidiary = core.isSubsidiaryCustomer(customerData);
                console.log(`[CM_DEBUG] verifySpecialFormCustomer: entity=${customerId} | subsidiaria=${isSubsidiary}`);
                if (!isSubsidiary) return;
                dialog.alert({
                    title: 'Cliente no permitido',
                    message: 'Los formularios de Cotizaciones Especiales son solo para clientes externos. No se permite usar una subsidiaria.'
                });
                if (clearOnBlocked) {
                    rec.setValue({ fieldId: 'entity', value: '', ignoreFieldChange: false });
                }
            }).catch((e) => {
                console.error('[CM_ERROR] verifySpecialFormCustomer: no se pudo verificar el cliente:', e);
            });
        };

        /**
         * GATILLO 1: Inicialización de la página. Se lee el estado base inyectado por User Event.
         */
        const pageInit = (context) => {
            // Invoice line lock first: independent of the margin fields checked below and of the special-form bypass.
            installCopyPreviousBlock(context.currentRecord);

            const special = isSpecialForm(context.currentRecord);
            let formId = null;
            try {
                formId = context.currentRecord.getValue({ fieldId: 'customform' });
            } catch (e) { /* already warned by isSpecialForm */ }
            console.log(`[CM_DEBUG] pageInit: recordType=${context.currentRecord.type} | customform=${JSON.stringify(formId)} | especial=${special}`);

            if (special) {
                console.log('[CM_DEBUG] Formulario de Cotizaciones Especiales: sistema de márgenes omitido.');
                verifySpecialFormCustomer(context.currentRecord, false);
                return;
            }

            try {
                const rec = context.currentRecord;

                const requiredBodyFields = [
                    'custbody_curr_user_discount_limit',
                    'custbody_freigth_service_terms',
                    'custbody_curr_cust_discount_limit',
                    'custbody_cust_serv_lvl',
                    'custbody_sang_hidden_surcharge_config'
                ];

                const missingFields = requiredBodyFields.filter((fieldId) => !isFieldAvailable(rec, fieldId));
                if (missingFields.length > 0) {
                    console.warn('[CM_WARN] pageInit: required fields not available on this record:', missingFields.join(', '));
                    return;
                }

                globalState.limiteUsuario = parseFloat(rec.getValue({ fieldId: 'custbody_curr_user_discount_limit' })) || 0;
                globalState.terminoEntregaAnterior = rec.getValue({ fieldId: 'custbody_freigth_service_terms' });
                globalState.limiteCliente = parseFloat(rec.getValue({ fieldId: 'custbody_curr_cust_discount_limit' })) || 0;
                globalState.reduccionServicioActual = parseFloat(rec.getValue({ fieldId: 'custbody_cust_serv_lvl' })) || 0;

                const customerId = rec.getValue({ fieldId: 'entity' });
                if (customerId) {
                    handleCustomerChange(rec);
                }
                
                const injectedConfig = rec.getValue({ fieldId: 'custbody_sang_hidden_surcharge_config' });
                if (injectedConfig) {
                    try {
                        globalState.configSobrecargos = JSON.parse(injectedConfig);
                    } catch (e) {
                        console.error('[CM_ERROR] No se pudo parsear la config de sobrecargos', e);
                    }
                }

                console.log('[CM_DEBUG] pageInit completado. Estado inicial:', JSON.stringify(globalState));
            } catch (e) {
                console.error('[CM_ERROR] Error en pageInit:', e);
            }
        };

        /**
         * GATILLO 2: Manejador central de cambios en cabecera y líneas.
         * EXCLUSIVO para interacciones manuales que NO requieren ir al servidor por datos maestros.
         */
        const fieldChanged = (context) => {
            const { currentRecord: rec, sublistId, fieldId } = context;

            if (isSpecialForm(rec)) {
                logSpecialFormBypass('fieldChanged');
                if (fieldId === 'entity') verifySpecialFormCustomer(rec, true);
                return;
            }

            if (fieldId === 'entity') {
                handleCustomerChange(rec);
                return;
            }

            if (fieldId === 'custbody_freigth_service_terms') {
                handleTermsChange(rec);
                return;
            }

            if (sublistId === 'item') {
                // NUEVO: Agregamos quantity y sobre_cargo a los disparadores
                const validTriggers = ['custcol_mergn_desc_solicitado', 'price', 'quantity', 'custcol_drt_sobre_cargo'];
                if (validTriggers.includes(fieldId)) {
                    evaluateLineRules(rec, fieldId);
                }
            }
        };

        /**
         * GATILLO 3: Ejecutado DESPUÉS de que NetSuite trae datos del servidor (Sourcing).
         * Arquitectura en Cascada: Dejamos que NetSuite termine de popular el Rate tras forzar el Nivel de Precio a 1.
         */
        const postSourcing = (context) => {
            const { currentRecord: rec, sublistId, fieldId } = context;

            if (sublistId !== 'item') return;

            if (isSpecialForm(rec)) {
                logSpecialFormBypass('postSourcing');
                return;
            }

            // Evitar interferir mientras se cargan datos maestros del cliente.
            if (globalState.isLoadingCustomer) {
                console.warn('[CM_WARN] postSourcing ignorado mientras carga datos del cliente.');
                return;
            }

            // RUTA SUBSIDIARIA / INTERCOMPAÑÍA
            if (globalState.esSubsidiaria) {
                if (fieldId === 'item' || fieldId === 'units') {
                    try {
                        const priceLevelSubsidiaria = getSubsidiaryPriceLevel();
                        const currentPriceLvl = rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'price' });
                        if (currentPriceLvl != priceLevelSubsidiaria) {
                            console.log(`[CM_DEBUG] Forzando Nivel de Precio a Subsidiaria (${priceLevelSubsidiaria})...`);
                            rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'price', value: priceLevelSubsidiaria, ignoreFieldChange: false });
                        }
                        // Limpiar residuos de descuento, margen y sobrecargo.
                        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_mergn_desc_solicitado', value: '', ignoreFieldChange: true });
                        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_margen_aplicado', value: '', ignoreFieldChange: true });
                        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_sang_monto_sobrecargo_apli', value: '', ignoreFieldChange: true });
                        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_drt_sobre_cargo', value: false, ignoreFieldChange: true });
                    } catch (e) {
                        console.error('[CM_ERROR] Error en postSourcing para subsidiaria:', e);
                    }
                    return;
                }
                // Cuando NetSuite termina de traer el price level subsidiaria, no hacemos backup ni evaluación.
                if (fieldId === 'price') return;
            }

            // CASO A: Cambia el Artículo o la Unidad de Medida
            if (fieldId === 'item' || fieldId === 'units') {

                try {
                    const idUnidadTransaccion = rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'units' });
                    const idUnidadBase = rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_drt_unidad_stock' });

                    // Extraemos el texto visible y lo pasamos a minúsculas para evitar errores de tipeo (ej. "M", "Mt")
                    const textoUnidad = (rec.getCurrentSublistText({ sublistId: 'item', fieldId: 'units' }) || '').toLowerCase();
                    const unidadesValidasParaCorte = ['m', 'mt', 'mts', 'm2'];

                    // Si las unidades son diferentes Y la nueva unidad es válida para cortes -> Encendemos el check
                    //console.log(`[CM_DEBUG-TRUE] Ud_Trans: '${textoUnidad}' Se activa sobrecargo - Ud_Values: ${idUnidadTransaccion} vs ${idUnidadBase}`);

                    if (idUnidadTransaccion && idUnidadBase && (idUnidadTransaccion !== idUnidadBase) && unidadesValidasParaCorte.includes(textoUnidad)) {
                        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_drt_sobre_cargo', value: true, ignoreFieldChange: true });
                    } else {
                        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_drt_sobre_cargo', value: false, ignoreFieldChange: true });
                    }
                } catch (e) {
                    console.error('[CM_ERROR] Error en postSourcing durante evaluación de sobrecargo:', e);
                }
                try {
                    const currentPriceLvl = rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'price' });

                    // Si el precio está en Custom (-1) o cualquier otro, lo forzamos a Base (1)
                    if (currentPriceLvl != 1) {
                        console.log(`[CM_DEBUG] Forzando Nivel de Precio a 1 debido a cambio en ${fieldId}...`);
                        // Esto disparará una nueva llamada al servidor y volverá a entrar a postSourcing pero con fieldId === 'price'
                        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'price', value: 1, ignoreFieldChange: false });
                        return; // Cortamos la ejecución aquí.
                    } else {
                        // Si ya estaba en 1, el rate es correcto. Procedemos a respaldar.
                        backupBasePrice(rec);
                        evaluateLineRules(rec, fieldId);
                    }
                } catch (e) {
                    console.error('[CM_ERROR] Error en postSourcing durante backup de precio:', e);
                }

            }

            // CASO B: Respondiendo al forzado de Precio a 1 (La "Luz Verde")
            else if (fieldId === 'price') {
                const currentPriceLvl = rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'price' });

                // Si NetSuite ya terminó de cargar el Nivel Base (1), ahora sí el Rate es 100% confiable
                if (currentPriceLvl == 1) {
                    console.log('[CM_DEBUG] Sourcing de Precio terminado. Respaldando Rate...');
                    backupBasePrice(rec);
                    evaluateLineRules(rec, fieldId);
                }
            }
        };

        /**
         * Función Auxiliar para limpiar descuentos y guardar el precio nativo de forma segura.
         */
        const backupBasePrice = (rec) => {
            globalState.isRecalculating = true; // Bloqueamos tus reglas de validación temporales
            try {
                // Ahora este 'rate' es 100% el precio base de la nueva unidad o artículo
                const precioNativoOriginal = parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'rate' })) || 0;

                rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_mergn_desc_solicitado', value: '', ignoreFieldChange: true });
                rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_margen_aplicado', value: '', ignoreFieldChange: true });
                rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_precio_sin_margen', value: precioNativoOriginal, ignoreFieldChange: true });

                console.log(`[CM_DEBUG] Línea reseteada. Nuevo Precio de Respaldo: ${precioNativoOriginal}`);
            } catch (e) {
                console.error('[CM_ERROR] Falla durante el reseteo:', e);
            } finally {
                globalState.isRecalculating = false;
            }
        };

        /**
         * GATILLO 4: Bloqueo final antes de permitir que la línea ingrese al sistema.
         */
        const validateLine = (context) => {
            const { currentRecord: rec, sublistId } = context;

            if (sublistId !== 'item') return true;

            if (isSpecialForm(rec)) {
                logSpecialFormBypass('validateLine');
                return true;
            }

            // Silenciar bloqueos durante el auto-ajuste iterativo
            if (globalState.isRecalculating) return true;

            // Silenciar validación mientras se cargan datos maestros del cliente.
            if (globalState.isLoadingCustomer) return true;

            const itemType = rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'itemtype' });
            if (itemType === 'Group' || itemType === 'Kit' || itemType === 'EndGroup') return true;

            // Consistency guard: applies to every priced line (subsidiary and 0% included), except on forms
            // listed in custscript_alm_cs_exempt_forms (FRE-01). The discount hierarchy below still runs.
            const lineRate = parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'rate' })) || 0;
            const lineAmount = parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'amount' })) || 0;
            const lineQuantity = parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'quantity' })) || 0;
            if (!isRuleExemptForm(rec, 'validateLine')
                && !core.isLineAmountConsistent({ rate: lineRate, amount: lineAmount, quantity: lineQuantity })) {
                dialog.alert({
                    title: 'Inconsistencia de Línea',
                    message: `El subtotal (${lineAmount}) no corresponde a Tarifa (${lineRate}) × Cantidad (${lineQuantity}). Revisa la línea.`
                });
                return false;
            }

            // Las subsidiarias usan su propio price level; no aplican jerarquía de descuentos.
            if (globalState.esSubsidiaria) return true;

            const descSolicitado = parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_mergn_desc_solicitado' })) || 0;
            if (descSolicitado === 0) return true;

            const params = {
                precioBase: parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'rate' })) || 0,
                margenEstandar: parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_margen_estandar' })) || 0,
                descMargenSolicitado: descSolicitado / 100,
                descMargenServicio: globalState.reduccionServicioActual / 100,
                limiteArticulo: (parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_maxdiscount_margin_percent' })) || 0) / 100,
                limiteCliente: globalState.limiteCliente / 100,
                limiteUsuario: globalState.limiteUsuario / 100
            };

            const result = core.validateMarginRule(params);
            

            if (!result.isValid) {
                dialog.alert({
                    title: 'Restricción de Margen Comercial',
                    message: result.errorMessage
                });
                return false;
            
            }

            return true;
        };

        /**
         * Invoice line lock (UI only). The User Event sets the hidden flag `custpage_alm_inv_line_lock`
         * on Invoices created from a Sales Order (CREATE and EDIT); the Client Script blocks the row buttons
         * and the User Event rejects changed lines on EDIT save.
         */
        const isInvoiceLineLockActive = (rec) => {
            try {
                return rec.getValue({ fieldId: 'custpage_alm_inv_line_lock' }) === true;
            } catch (e) {
                return false;
            }
        };

        const notifyInvoiceLineLocked = (message) => {
            dialog.alert({ title: 'Líneas de factura protegidas', message });
        };

        /**
         * Insert / Remove buttons: supported entry points; returning false cancels the action.
         */
        const blockInvoiceLineChange = (context) => {
            if (context.sublistId !== 'item' || !isInvoiceLineLockActive(context.currentRecord)) return true;

            notifyInvoiceLineLocked('Esta factura proviene de una Orden de Venta. No se permite insertar ni eliminar líneas de artículos.');
            return false;
        };

        /**
         * Nonzero-sale warning (Slice 5.2, RN-03): before submit, on every form (normal and special; it never calls
         * isSpecialForm), alert and cancel the save when a committed sellable line has `rate` or `amount` at 0.00.
         * Lines only: header totals can be recalculated after the line commit, so the `subtotal`/`total` check stays
         * in the User Event (assertNonzeroSale), which remains the authority. Fails open (returns true) on any error.
         */
        const saveRecord = (context) => {
            const rec = context.currentRecord;
            try {
                if (!nonzeroRules.isSupportedRecordType(rec.type)) return true;
                // FRE-01: forms listed in custscript_alm_cs_exempt_forms skip the nonzero-sale check.
                if (isRuleExemptForm(rec, 'saveRecord')) return true;

                const lineCount = rec.getLineCount({ sublistId: 'item' });
                const lines = [];
                for (let i = 0; i < lineCount; i++) {
                    lines.push({
                        line: i + 1,
                        itemType: rec.getSublistValue({ sublistId: 'item', fieldId: 'itemtype', line: i }),
                        rate: rec.getSublistValue({ sublistId: 'item', fieldId: 'rate', line: i }),
                        amount: rec.getSublistValue({ sublistId: 'item', fieldId: 'amount', line: i })
                    });
                }

                const zeroLines = nonzeroRules.findZeroValueLines(lines);
                console.log(`[CM_DEBUG] saveRecord: recordType=${rec.type} | lineas=${lineCount} | lineasEnCero=${JSON.stringify(zeroLines)}`);
                if (!zeroLines.length) return true;

                dialog.alert({
                    title: 'Venta en 0.00 no permitida',
                    message: nonzeroRules.buildZeroSaleMessage({ lines: zeroLines })
                });
                return false;
            } catch (e) {
                console.error('[CM_ERROR] saveRecord: no se pudo revisar montos en cero; el servidor valida al guardar:', e);
                return true;
            }
        };

        const validateInsert = (context) => blockInvoiceLineChange(context);

        const validateDelete = (context) => blockInvoiceLineChange(context);

        /**
         * "Copiar anterior" (`#item_copy`, onclick `item_machine.copyline()`) has no SuiteScript entry point.
         * UNSUPPORTED DOM hook: a capture-phase click listener on `document` runs before the button's inline
         * onclick and cancels it. Depends only on the button id; if NetSuite changes that id the hook stops
         * working silently, and the EDIT save guard in the User Event remains as the only protection.
         */
        const COPY_PREVIOUS_BUTTON_SELECTOR = '#item_copy';
        let isCopyPreviousBlockInstalled = false;

        const installCopyPreviousBlock = (rec) => {
            if (isCopyPreviousBlockInstalled || !isInvoiceLineLockActive(rec)) return;

            try {
                if (typeof document === 'undefined') return;

                document.addEventListener('click', (event) => {
                    const button = event.target && event.target.closest
                        ? event.target.closest(COPY_PREVIOUS_BUTTON_SELECTOR)
                        : null;
                    if (!button) return;

                    event.stopImmediatePropagation();
                    event.preventDefault();
                    notifyInvoiceLineLocked('Esta factura proviene de una Orden de Venta. No se permite copiar líneas de artículos.');
                }, true);
                isCopyPreviousBlockInstalled = true;
            } catch (e) {
                console.warn('[CM_WARN] No se pudo instalar el bloqueo de Copiar anterior:', e);
            }
        };

        // ========================================================================
        // FUNCIONES AUXILIARES (HELPERS)
        // ========================================================================

        /**
         * Convierte las líneas existentes al price level apropiado cuando el cliente
         * cambia entre normal y subsidiaria. Limpia campos de descuento/margen/
         * sobrecargo para evitar residuos.
         */
        const convertLinesForCustomerType = (rec, esSubsidiaria) => {
            globalState.isRecalculating = true;
            try {
                const lineCount = rec.getLineCount({ sublistId: 'item' });
                if (lineCount === 0) return;

                const targetPriceLevel = esSubsidiaria ? getSubsidiaryPriceLevel() : 1;
                console.log(`[CM_DEBUG] Convirtiendo ${lineCount} líneas a price level ${targetPriceLevel} (subsidiaria=${esSubsidiaria})`);

                for (let i = 0; i < lineCount; i++) {
                    try {
                        const itemType = rec.getSublistValue({ sublistId: 'item', fieldId: 'itemtype', line: i });
                        if (itemType === 'Group' || itemType === 'Kit' || itemType === 'EndGroup') continue;

                        rec.selectLine({ sublistId: 'item', line: i });

                        // Limpiar residuos de descuento, margen y sobrecargo
                        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_mergn_desc_solicitado', value: '', ignoreFieldChange: true });
                        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_margen_aplicado', value: '', ignoreFieldChange: true });
                        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_sang_monto_sobrecargo_apli', value: '', ignoreFieldChange: true });
                        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_drt_sobre_cargo', value: false, ignoreFieldChange: true });

                        // Forzar el price level destino. ignoreFieldChange=false permite que NetSuite haga sourcing del rate.
                        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'price', value: targetPriceLevel, ignoreFieldChange: false });
                        rec.commitLine({ sublistId: 'item' });
                    } catch (lineError) {
                        console.error(`[CM_ERROR] Error convirtiendo línea ${i}:`, lineError);
                    }
                }
            } catch (e) {
                console.error('[CM_ERROR] Error en convertLinesForCustomerType:', e);
            } finally {
                globalState.isRecalculating = false;
            }
        };

        const handleCustomerChange = (rec) => {
            const customerId = rec.getValue({ fieldId: 'entity' });
            if (!customerId) {
                globalState.limiteCliente = 0;
                globalState.nivelesEnvio = { noEnvio: 0, envioHoy: 0, envioDias: 0 };
                globalState.esSubsidiaria = false;
                return;
            }

            globalState.isLoadingCustomer = true;
            const termsField = rec.getField({ fieldId: 'custbody_freigth_service_terms' });
            if (termsField) termsField.isDisabled = true;

            search.lookupFields.promise({
                type: search.Type.CUSTOMER,
                id: customerId,
                columns: [
                    'custentity_maxdiscount_margin_percent',
                    'custentity_custrec_service_level',
                    'custentity_alm_check_intercompania'
                ]
            }).then((customerData) => {
                const previousEsSubsidiaria = globalState.esSubsidiaria;
                globalState.limiteCliente = parseFloat(customerData.custentity_maxdiscount_margin_percent) || 0;
                globalState.esSubsidiaria = core.isSubsidiaryCustomer(customerData);
                rec.setValue({ fieldId: 'custbody_curr_cust_discount_limit', value: globalState.limiteCliente });

                // Si cambió el tipo de cliente, convertir las líneas existentes al price level apropiado.
                if (previousEsSubsidiaria !== globalState.esSubsidiaria) {
                    convertLinesForCustomerType(rec, globalState.esSubsidiaria);
                }

                const serviceLevelField = customerData.custentity_custrec_service_level;
                const serviceLevelId = (serviceLevelField && serviceLevelField.length > 0)
                    ? serviceLevelField[0].value
                    : null;

                if (!serviceLevelId) {
                    globalState.nivelesEnvio = { noEnvio: 0, envioHoy: 0, envioDias: 0 };
                    console.log('[CM_DEBUG] Cliente sin Nivel de Servicio asignado. Límite de cliente:', globalState.limiteCliente);
                    return Promise.reject('NO_SERVICE_LEVEL');
                }
                rec.setValue({ fieldId: 'custbody_customer_level_service_rec', value: serviceLevelId });

                return search.lookupFields.promise({
                    type: 'customrecord_margin_system_lvl_service',
                    id: serviceLevelId,
                    columns: ['custrecord_serv_lvl_noenvio', 'custrecord_serv_lvl_enviohoy', 'custrecord_serv_lvl_enviodias']
                });

            }).then((serviceData) => {
                if (serviceData) {
                    globalState.nivelesEnvio = {
                        noEnvio: parseFloat(serviceData.custrecord_serv_lvl_noenvio) || 0,
                        envioHoy: parseFloat(serviceData.custrecord_serv_lvl_enviohoy) || 0,
                        envioDias: parseFloat(serviceData.custrecord_serv_lvl_enviodias) || 0
                    };
                    console.log('[CM_DEBUG] Promesas resueltas. Límite Cliente:', globalState.limiteCliente, '| Niveles:', globalState.nivelesEnvio);
                }

            }).catch((e) => {
                if (e !== 'NO_SERVICE_LEVEL') {
                    console.error('Error obteniendo datos del cliente/servicio:', e);
                }
            }).finally(() => {
                globalState.isLoadingCustomer = false;
                if (termsField) termsField.isDisabled = false;
            });
        };

        const handleTermsChange = (rec) => {
            console.log('[CM_DEBUG] Cambio detectado en término de entrega. Evaluando impacto...');
            const terminoSeleccionado = rec.getValue({ fieldId: 'custbody_freigth_service_terms' });
            let nuevaReduccion = 0;

            if (terminoSeleccionado === '1') {
                nuevaReduccion = globalState.nivelesEnvio.envioHoy;
            } else if (terminoSeleccionado === '2') {
                nuevaReduccion = globalState.nivelesEnvio.noEnvio;
            } else if (terminoSeleccionado === '3') {
                nuevaReduccion = globalState.nivelesEnvio.envioDias;
            }

            const lineCount = rec.getLineCount({ sublistId: 'item' });

            if (nuevaReduccion > globalState.reduccionServicioActual && lineCount > 0) {
                console.log(`[CM_DEBUG] Entrada al bloque de recálculo. Reducción vieja: ${globalState.reduccionServicioActual} | Nueva: ${nuevaReduccion}`);

                dialog.confirm({
                    title: 'Cambio de Condiciones',
                    message: 'Este término reduce la capacidad de descuento. Los precios se recalcularán al nuevo límite permitido. ¿Desea continuar?'
                }).then((success) => {
                    if (success) {
                        processLineRecalculation(rec, nuevaReduccion, terminoSeleccionado, lineCount);
                    } else {
                        setTimeout(() => {
                            rec.setValue({
                                fieldId: 'custbody_freigth_service_terms',
                                value: globalState.terminoEntregaAnterior,
                                ignoreFieldChange: true
                            });
                            console.log('[CM_DEBUG] Rollback de término de entrega ejecutado vía setTimeout.');
                        }, 0);
                    }
                });
            }
            else {
                globalState.reduccionServicioActual = nuevaReduccion;
                globalState.terminoEntregaAnterior = terminoSeleccionado;
                rec.setValue({ fieldId: 'custbody_cust_serv_lvl', value: globalState.reduccionServicioActual, ignoreFieldChange: true });
            }
        };

        /**
         * Computes the cutting surcharge for the currently selected item line.
         * Single source for evaluateLineRules and processLineRecalculation.
         * @param {Object} rec - Current record (client-side).
         * @param {number} precioBaseReal - Base unit price before margin discount.
         * @returns {number} Surcharge amount (single fee per line), 0 when it does not apply.
         */
        const computeCutSurcharge = (rec, precioBaseReal) => {
            const idUnidadTransaccion = rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'units' });
            const idUnidadBase = rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_drt_unidad_stock' });
            const textoUnidad = (rec.getCurrentSublistText({ sublistId: 'item', fieldId: 'units' }) || '').toLowerCase();
            const solicitarCorte = rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_sang_item_solicitar_corte' }) === true;
            const aplicaSobreCargo = rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_drt_sobre_cargo' }) === true;

            if (!(aplicaSobreCargo && solicitarCorte && idUnidadTransaccion && idUnidadBase && (idUnidadTransaccion !== idUnidadBase))) {
                console.log('[CM_DEBUG] Unidades base intactas o banderas apagadas. No se requiere sobrecargo.');
                return 0;
            }

            const unidadesValidasParaCorte = ['m', 'mt', 'mts', 'm2'];
            if (!unidadesValidasParaCorte.includes(textoUnidad)) {
                console.log(`[CM_DEBUG] Cambio de unidad a '${textoUnidad}', pero no aplica para cortes. Se omite el motor CM.`);
                return 0;
            }

            const paramsSobrecargo = {
                precioBase: precioBaseReal,
                quantity: parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'quantity' })) || 0,
                largoArticulo: parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_sang_hidden_item_largo' })) || 0,
                solicitarCorte,
                aplicaSobreCargo,
                configSurcharge: globalState.configSobrecargos
            };
            console.log('[CM_DEBUG] Parámetros para cálculo de sobrecargo:', paramsSobrecargo);
            const montoCargo = surchargeCore.calculateSurcharge(paramsSobrecargo);
            console.log(`[CM_DEBUG] Filtros superados. Cargo calculado: $${montoCargo}`);
            return montoCargo;
        };

        const processLineRecalculation = (rec, nuevaReduccion, nuevoTermino, lineCount) => {
            globalState.isRecalculating = true;
            globalState.reduccionServicioActual = nuevaReduccion;
            globalState.terminoEntregaAnterior = nuevoTermino;

            rec.setValue({ fieldId: 'custbody_cust_serv_lvl', value: globalState.reduccionServicioActual, ignoreFieldChange: true });

            for (let i = 0; i < lineCount; i++) {
                const descSolicitado = parseFloat(rec.getSublistValue({ sublistId: 'item', fieldId: 'custcol_mergn_desc_solicitado', line: i })) || 0;
                const limiteArticulo = parseFloat(rec.getSublistValue({ sublistId: 'item', fieldId: 'custcol_maxdiscount_margin_percent', line: i })) || 0;

                // 1. Calculamos el nuevo límite permitido (Matemática de reducción porcentual)
                let limiteClienteReducido = globalState.limiteCliente * (1 - (nuevaReduccion / 100));
                limiteClienteReducido = Math.max(0, parseFloat(limiteClienteReducido.toFixed(2)));

                const nuevoLimitePermitido = Math.min(limiteArticulo, limiteClienteReducido, globalState.limiteUsuario);

                // 2. Evaluamos si la línea necesita intervención
                if (descSolicitado > nuevoLimitePermitido) {
                    rec.selectLine({ sublistId: 'item', line: i });

                    // Seteamos el nuevo límite de descuento SILENCIOSAMENTE
                    rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_mergn_desc_solicitado', value: nuevoLimitePermitido, ignoreFieldChange: true });

                    // 3. Extraemos el Precio Base de Respaldo para garantizar el cálculo correcto
                    const precioRespaldo = parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_precio_sin_margen' }));
                    const precioBaseReal = (precioRespaldo && precioRespaldo > 0)
                        ? precioRespaldo
                        : (parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'rate' })) || 0);

                    // 4. Construimos los parámetros usando el NUEVO límite permitido
                    const params = {
                        precioBase: precioBaseReal,
                        margenEstandar: parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_margen_estandar' })) || 0,
                        descMargenSolicitado: nuevoLimitePermitido / 100, // Inyectamos el límite corregido
                        descMargenServicio: nuevaReduccion / 100,
                        limiteArticulo: limiteArticulo / 100,
                        limiteCliente: globalState.limiteCliente / 100,
                        limiteUsuario: globalState.limiteUsuario / 100
                    };

                    // 5. Calculamos el nuevo Rate de forma sincrónica e inmediata
                    const result = core.validateMarginRule(params);

                    if (result.isValid) {
                        // 6. Seteamos todos los campos monetarios para asegurar congruencia total
                        // (amount = rate * qty, con el sobrecargo de corte cobrado una sola vez por línea).
                        const qty = parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'quantity' })) || 0;
                        const surcharge = computeCutSurcharge(rec, precioBaseReal);

                        const montoTotalFinal = Math.round(((result.finalPrice * qty) + surcharge + Number.EPSILON) * 100) / 100;
                        const rateEquivalente = qty > 0
                            ? Math.round((montoTotalFinal / qty + Number.EPSILON) * 100) / 100
                            : result.finalPrice;

                        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'price', value: -1, ignoreFieldChange: true });
                        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'rate', value: rateEquivalente, ignoreFieldChange: true });
                        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'amount', value: montoTotalFinal, ignoreFieldChange: true });
                        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_margen_aplicado', value: result.appliedMargin, ignoreFieldChange: true });
                        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_sang_monto_sobrecargo_apli', value: surcharge, ignoreFieldChange: true });
                    } else {
                        console.warn(`[CM_WARN] El recálculo de la línea ${i} falló las reglas del core.`);
                    }

                    console.log(`[CM_DEBUG] Línea ${i} commiteada - Descuento: ${nuevoLimitePermitido} | Nuevo Rate: ${result.finalPrice}`);
                    // 7. Guardamos la línea de forma segura
                    rec.commitLine({ sublistId: 'item' });
                }
            }

            globalState.isRecalculating = false;
        };

        /**
         * Aplica reglas de negocio e inyecta precios base y rate al modificar descriptores de margen a nivel línea.
         */
        const evaluateLineRules = (rec, fieldId) => {
            // Las subsidiarias usan su price level calculado; no se recalcula ni descuento ni sobrecargo.
            if (globalState.esSubsidiaria) return;

            const itemType = rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'itemtype' });
            const descSolicitado = parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_mergn_desc_solicitado' })) || 0;

            if (itemType === 'Group' || itemType === 'Kit' || itemType === 'EndGroup') {
                return;
            }

            // CAMBIO : Leer el precio congelado de respaldo. Si por alguna razón está en 0, cae al rate nativo.
            const precioRespaldo = parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_precio_sin_margen' }));
            const precioBaseReal = (precioRespaldo && precioRespaldo > 0)
                ? precioRespaldo
                : (parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'rate' })) || 0);

            const montoCargoFisico = computeCutSurcharge(rec, precioBaseReal);

            if (descSolicitado === 0 && montoCargoFisico === 0) {
                const currentPriceLvl = rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'price' });

                // Si la línea estaba en estado "Inflado/Custom", la regresamos a su estado nativo puro
                if (currentPriceLvl == -1) {
                    const qty = parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'quantity' })) || 0;

                    rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'price', value: 1, ignoreFieldChange: true });
                    rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'rate', value: precioBaseReal, ignoreFieldChange: true });
                    rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'amount', value: (precioBaseReal * qty), ignoreFieldChange: true });
                    rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_margen_aplicado', value: '', ignoreFieldChange: true });
                    rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_sang_monto_sobrecargo_apli', value: '', ignoreFieldChange: true });
                    console.log('[CM_DEBUG] Línea restaurada al Precio Base. Sin descuento y sin cargo.');
                }
                return; // Cortamos la ejecución, ya no es necesario llamar al Motor de Márgenes
            }

            let descuento = descSolicitado / 100;
            let itemLimit = globalState.limiteCliente / 100;
            let userLimit = globalState.limiteUsuario / 100;
            let serviceReduction = globalState.reduccionServicioActual / 100;

            const params = {
                precioBase: precioBaseReal, // <-- Ahora este valor es inmutable ante cambios de descuento consecutivos
                margenEstandar: parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_margen_estandar' })) || 0,
                descMargenSolicitado: descuento,
                descMargenServicio: serviceReduction,
                limiteArticulo: parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_maxdiscount_margin_percent' })) / 100 || 0,
                limiteCliente: itemLimit,
                limiteUsuario: userLimit
            };

            console.log('[CM_DEBUG] Evaluando reglas con Precio Base de Respaldo:', precioBaseReal);
            const result = core.validateMarginRule(params);

            if (result.isValid) {
                const qty = parseFloat(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'quantity' })) || 0;

                // CORRECCIÓN: El sobrecargo (montoCargoFisico) es un cargo GLOBAL por corte,
                // no un cargo por unidad. Antes se sumaba al precio unitario y luego ese precio
                // se multiplicaba por qty, provocando que el sobrecargo se cobrara una vez POR METRO.
                // Ahora se calcula el monto base normal (precio * qty) y el sobrecargo se suma UNA SOLA VEZ.
                const montoBaseTotal = result.finalPrice * qty;
                let montoTotalFinal = montoBaseTotal + montoCargoFisico;
                montoTotalFinal = Math.round((montoTotalFinal + Number.EPSILON) * 100) / 100;

                // El 'rate' se deriva del total solo para que la línea se vea consistente
                // (rate * qty === amount), pero el sobrecargo ya no se multiplica por qty.
                let rateEquivalente = qty > 0 ? (montoTotalFinal / qty) : result.finalPrice;
                rateEquivalente = Math.round((rateEquivalente + Number.EPSILON) * 100) / 100;

                rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'price', value: -1, ignoreFieldChange: true });
                rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'rate', value: rateEquivalente, ignoreFieldChange: true });
                rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'amount', value: montoTotalFinal, ignoreFieldChange: true });
                rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_sang_monto_sobrecargo_apli', value: montoCargoFisico, ignoreFieldChange: true });
                rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_margen_aplicado', value: result.appliedMargin, ignoreFieldChange: true });
            } else {

                dialog.alert({
                    title: 'Restricción Comercial',
                    message: `${result.errorMessage}\n\nEl sistema restablecerá este descuento a 0% para proteger la rentabilidad de la operación.`
                }).then(() => {
                    // Seteamos el campo en vacío (0) y DEJAMOS ignoreFieldChange: false.
                    // Esto hará que el script vuelva a correr mágicamente, borrando el descuento inválido
                    // y auto-restaurando el precio base correcto (con o sin sobrecargo) sin que el usuario haga nada.
                    rec.setCurrentSublistValue({
                        sublistId: 'item',
                        fieldId: 'custcol_mergn_desc_solicitado',
                        value: '',
                        ignoreFieldChange: false
                    });
                });
            }
        };

        return {
            pageInit,
            fieldChanged,
            postSourcing,
            validateLine,
            validateInsert,
            validateDelete,
            saveRecord
        };
    });