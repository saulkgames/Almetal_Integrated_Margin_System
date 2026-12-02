/**
 * @NApiVersion 2.1
 * @NModuleScope Public
 *
 * Módulo: Logger centralizado. Persiste los logs en un Custom Record y desborda a archivo
 * cuando el contenido excede el límite de texto. Cada log queda clasificado por Tipo de Log,
 * Tipo de Módulo y (opcionalmente) Tipo de Registro, usando las listas cerradas definidas en
 * customlist_sads_fama_log_type, customlist_sads_fama_module_type y
 * customlist_sads_fama_record_type.
 */
define(['N/record', 'N/log', 'N/file'], function(record, log, file) {
    'use strict';

    var CONSTANTS = {
        RECORD_TYPE: 'customrecord_sads_fama_logger',
        FLD_TITLE: 'custrecord_sads_fama_log_title',
        FLD_MESSAGE: 'custrecord_sads_fama_log_message',
        FLD_LOG_TYPE: 'custrecord_sads_fama_log_type',
        FLD_MODULE: 'custrecord_sads_fama_log_module',
        FLD_REC_TYPE: 'custrecord_sads_fama_log_rec_type',
        FOLDER_ID: -15, // TODO: idealmente debería venir de sads_fama_config a futuro
        MAX_CHAR_LIMIT: 3900
    };

    // Espejo en JS de customlist_sads_fama_log_type. Siempre asignado internamente por
    // debug/error/success, nunca a partir de texto externo.
    var LOG_TYPES = {
        DEBUG: 'Debug',
        ERROR: 'Error',
        SUCCESS: 'Exito'
    };

    // Espejo en JS de customlist_sads_fama_module_type. El último valor es el catch-all.
    var MODULE_LABELS = [
        'Módulo de Cancelación',
        'Módulo de Factura Global',
        'Módulo de Complemento de Pago',
        'Módulo de Complemento Carta Porte',
        'Módulo del PlugIn Connector',
        'Custom Module'
    ];
    var DEFAULT_MODULE_LABEL = 'Custom Module';

    // Espejo en JS de customlist_sads_fama_record_type. Agregar un tipo de transacción nuevo a
    // la integración implica agregar su valor aquí y en el customlist, en el mismo cambio.
    var RECORD_TYPE_LABELS = [
        'Factura',
        'Venta al Contado',
        'Nota de Crédito',
        'Pago de Cliente',
        'Comprobante de Traslado',
        'Reembolso de Venta de Contado',
        'Remolque Carta Porte',
        'Configuración PAC',
        'Otro Registro Custom'
    ];

    // Traduce el id interno de record type de NetSuite (N/record.Type, en minúsculas) al label
    // de customlist_sads_fama_record_type correspondiente. Cubre únicamente los tipos de
    // transacción que esta integración confirmadamente toca (ver customscript_sads_fama_cancel_ue).
    var NS_RECORD_TYPE_TO_LABEL = {
        invoice: 'Factura',
        cashsale: 'Venta al Contado',
        creditmemo: 'Nota de Crédito',
        customerpayment: 'Pago de Cliente',
        itemfulfillment: 'Comprobante de Traslado',
        cashrefund: 'Reembolso de Venta de Contado'
    };

    /**
     * Traduce un record type interno de NetSuite (ej. 'customerpayment') al label cerrado de
     * customlist_sads_fama_record_type correspondiente. Si no hay mapeo conocido, devuelve
     * 'Otro Registro Custom' en vez de propagar un valor arbitrario al campo LIST.
     * @param {string} nsRecordType - Record type interno (N/record.Type), p.ej. 'invoice'.
     * @returns {string} Uno de RECORD_TYPE_LABELS.
     */
    function recordTypeLabelFor(nsRecordType) {
        var key = String(nsRecordType || '').toLowerCase();
        return NS_RECORD_TYPE_TO_LABEL[key] || 'Otro Registro Custom';
    }

    /**
     * Vincula un logger a un módulo funcional fijo, para que ningún call site tenga que repetir
     * (ni pueda equivocar) el Tipo de Módulo. Si el valor no está en la lista cerrada, cae de
     * forma silenciosa a "Custom Module" — nunca lanza.
     * @param {string} moduleLabel - Uno de los valores de customlist_sads_fama_module_type.
     * @returns {{debug: Function, error: Function, success: Function}}
     */
    function forModule(moduleLabel) {
        var safeModule = MODULE_LABELS.indexOf(moduleLabel) !== -1 ? moduleLabel : DEFAULT_MODULE_LABEL;

        return {
            /**
             * @param {string} title - Título del log.
             * @param {string|Object|null} messageData - Contenido a registrar.
             * @param {string} [recordType] - Uno de los valores de customlist_sads_fama_record_type.
             * @returns {number|null} ID interno del Custom Record creado, o null si el logger cayó al fallback nativo.
             */
            debug: function(title, messageData, recordType) {
                return _persist(title, messageData, LOG_TYPES.DEBUG, safeModule, recordType);
            },
            /**
             * @param {string} title - Título del log.
             * @param {string|Object|null} messageData - Contenido a registrar.
             * @param {string} [recordType] - Uno de los valores de customlist_sads_fama_record_type.
             * @returns {number|null} ID interno del Custom Record creado, o null si el logger cayó al fallback nativo.
             */
            error: function(title, messageData, recordType) {
                return _persist(title, messageData, LOG_TYPES.ERROR, safeModule, recordType);
            },
            /**
             * @param {string} title - Título del log.
             * @param {string|Object|null} messageData - Contenido a registrar.
             * @param {string} [recordType] - Uno de los valores de customlist_sads_fama_record_type.
             * @returns {number|null} ID interno del Custom Record creado, o null si el logger cayó al fallback nativo.
             */
            success: function(title, messageData, recordType) {
                return _persist(title, messageData, LOG_TYPES.SUCCESS, safeModule, recordType);
            }
        };
    }

    /**
     * Persiste un log ya clasificado. Si el contenido excede el límite de caracteres, lo guarda
     * como archivo adjunto y deja una referencia en el registro. Nunca propaga una excepción:
     * si el logger mismo falla, hace fallback al log nativo de NetSuite.
     * @private
     * @param {string} title - Título del log (se trunca a 300 caracteres).
     * @param {string|Object|null} messageData - Contenido a registrar (texto u objeto).
     * @param {string} logType - Uno de LOG_TYPES.
     * @param {string} moduleType - Uno de MODULE_LABELS, ya validado por forModule.
     * @param {string} [recordType] - Uno de RECORD_TYPE_LABELS; si no coincide, se deja en blanco.
     * @returns {number|null} ID interno del Custom Record creado, o null si el logger cayó al fallback nativo.
     */
    function _persist(title, messageData, logType, moduleType, recordType) {
        try {
            var safeTitle = _sanitizeTitle(title);
            var parsedMessage = _safeStringify(messageData);

            var fileId = null;
            var finalMessage = parsedMessage;

            // Desbordamiento a archivo cuando el mensaje excede el límite
            if (parsedMessage.length > CONSTANTS.MAX_CHAR_LIMIT) {
                var isJsonObj = typeof messageData === 'object' && messageData !== null;
                fileId = _createLogAttachment(safeTitle, parsedMessage, isJsonObj);

                finalMessage = 'El contenido excede el límite de caracteres (' + parsedMessage.length +
                               ' chars).\n\nSe ha generado un archivo adjunto con ID interno: ' + fileId;
            }

            var safeRecordType = RECORD_TYPE_LABELS.indexOf(recordType) !== -1 ? recordType : null;

            var logInternalId = _createCustomRecord(safeTitle, finalMessage, logType, moduleType, safeRecordType);

            if (fileId) {
                _attachFile(fileId, logInternalId);
            }

            return logInternalId;

        } catch (e) {
            // Fallback absoluto: si el logger custom falla, no se puede perder el error crítico,
            // así que se delega al log nativo de NetSuite. No hay Custom Record que enlazar.
            var errorStack = e.stack || (typeof e.getStackTrace === 'function' ? e.getStackTrace().join('\n') : 'Sin stack trace');
            log.error({
                title: 'CRÍTICO: Fallo en Custom Logger (' + (title || 'Sin Título') + ')',
                details: e.message + '\n' + errorStack
            });
            return null;
        }
    }

    /**
     * Sanitiza el título para que cumpla con los límites de la base de datos.
     * @private
     * @param {string} title - Título original enviado al logger.
     * @returns {string} Título sanitizado y truncado a 300 caracteres.
     */
    function _sanitizeTitle(title) {
        return (title || 'Log sin título').substring(0, 300);
    }

    /**
     * Serializa de forma segura, previniendo colapsos por referencias circulares comunes en
     * objetos nativos de JS o NetSuite.
     * @private
     * @param {*} data - Cualquier dato que se intente registrar.
     * @returns {string} Representación segura en cadena del dato.
     */
    function _safeStringify(data) {
        if (data === null) return 'null';
        if (data === undefined) return 'undefined';
        if (typeof data !== 'object') return String(data);

        try {
            // Caché para detectar referencias circulares
            var cache = [];
            var result = JSON.stringify(data, function(key, value) {
                if (typeof value === 'object' && value !== null) {
                    if (cache.indexOf(value) !== -1) {
                        return '[Referencia Circular Detectada]';
                    }
                    cache.push(value);
                }
                return value;
            }, 2);
            cache = null;
            return result;
        } catch (e) {
            return 'Objeto no parseable (Fallo de serialización estricta): ' + e.message;
        }
    }

    /**
     * Crea un archivo en el File Cabinet cuando el log excede el límite de texto.
     * @private
     * @param {string} title - Título base para nombrar el archivo.
     * @param {string} content - Contenido extenso a guardar.
     * @param {boolean} isJson - Indica si se guarda con extensión .json o .txt.
     * @returns {number} ID interno del archivo generado.
     */
    function _createLogAttachment(title, content, isJson) {
        var timestamp = new Date().getTime();
        var safeFileName = title.replace(/[^a-z0-9]/gi, '_').substring(0, 50);
        var extension = isJson ? '.json' : '.txt';
        var fileName = 'Log_' + safeFileName + '_' + timestamp + extension;

        var logFile = file.create({
            name: fileName,
            fileType: isJson ? file.Type.JSON : file.Type.PLAINTEXT,
            contents: content,
            folder: CONSTANTS.FOLDER_ID
        });

        return logFile.save();
    }

    /**
     * Crea el Custom Record que indexa el log en la base de datos, con su clasificación.
     * @private
     * @param {string} title - Título sanitizado del log.
     * @param {string} message - Mensaje o aviso de desbordamiento.
     * @param {string} logType - Uno de LOG_TYPES.
     * @param {string} moduleType - Uno de MODULE_LABELS.
     * @param {string|null} recordType - Uno de RECORD_TYPE_LABELS, o null si no aplica.
     * @returns {number} ID interno del Custom Record creado.
     */
    function _createCustomRecord(title, message, logType, moduleType, recordType) {
        var logRecord = record.create({ type: CONSTANTS.RECORD_TYPE });
        logRecord.setValue({ fieldId: CONSTANTS.FLD_TITLE, value: title });
        logRecord.setValue({ fieldId: CONSTANTS.FLD_MESSAGE, value: message });
        // Campos LIST: se resuelven por etiqueta (setText), no por ID interno (setValue) — el ID
        // interno de un valor de customlist no es estable entre sandbox y producción.
        logRecord.setText({ fieldId: CONSTANTS.FLD_LOG_TYPE, text: logType });
        logRecord.setText({ fieldId: CONSTANTS.FLD_MODULE, text: moduleType });
        if (recordType) {
            logRecord.setText({ fieldId: CONSTANTS.FLD_REC_TYPE, text: recordType });
        }

        return logRecord.save({ ignoreMandatoryFields: true });
    }

    /**
     * Vincula un archivo del File Cabinet al Custom Record del log.
     * @private
     * @param {number} fileId - ID interno del archivo generado.
     * @param {number} logId - ID interno del Custom Record.
     * @returns {void}
     */
    function _attachFile(fileId, logId) {
        record.attach({
            record: { type: 'file', id: fileId },
            to: { type: CONSTANTS.RECORD_TYPE, id: logId }
        });
    }

    return { forModule: forModule, recordTypeLabelFor: recordTypeLabelFor };
});
