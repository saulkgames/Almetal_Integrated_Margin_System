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

define(['N/search', 'N/runtime', 'N/error', 'N/record', 'N/ui/serverWidget', './CM_Margin_System_Core'], (search, runtime, error, record, serverWidget, core) => {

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
        // Solo validamos cuando se crea o se edita la transacción
        if (context.type !== context.UserEventType.CREATE && context.type !== context.UserEventType.EDIT) return;

        const newRecord = context.newRecord;

        // General Invoice line lock guard: outside the try below so its error is not re-wrapped as ERR_SISTEMA_MARGENES.
        assertInvoiceLinesUnchanged(context);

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

                // Consistency guard: applies to every priced line, subsidiary included.
                const rate = parseFloat(newRecord.getSublistValue({ sublistId: 'item', fieldId: 'rate', line: i })) || 0;
                const amount = parseFloat(newRecord.getSublistValue({ sublistId: 'item', fieldId: 'amount', line: i })) || 0;
                const quantity = parseFloat(newRecord.getSublistValue({ sublistId: 'item', fieldId: 'quantity', line: i })) || 0;
                if (!core.isLineAmountConsistent({ rate, amount, quantity })) {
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