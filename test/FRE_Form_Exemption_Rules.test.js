const path = require('path');

const rulesPath = path.join(
    __dirname,
    '..',
    'src',
    'FileCabinet',
    'SuiteScripts',
    'sistema_margenes',
    'Form_Rule_Exemptions',
    'domain',
    'FRE_Form_Exemption_Rules.js'
);

require(rulesPath);

const { CS_PARAMETER, UE_PARAMETER, parseExemptFormIds, isExemptForm } = global.amdModule;

describe('FRE_Form_Exemption_Rules', () => {
    describe('parameter ids', () => {
        it('exposes the CS and UE parameter ids', () => {
            expect(CS_PARAMETER).toBe('custscript_alm_cs_exempt_forms');
            expect(UE_PARAMETER).toBe('custscript_alm_ue_exempt_forms');
        });
    });

    describe('parseExemptFormIds', () => {
        it.each([null, undefined, '', '   '])('returns a valid empty list for %p', (raw) => {
            expect(parseExemptFormIds(raw)).toEqual({ ok: true, ids: [] });
        });

        it('returns a valid empty list for an empty JSON array', () => {
            expect(parseExemptFormIds('[]')).toEqual({ ok: true, ids: [] });
        });

        it('accepts digit strings and positive integers as strings', () => {
            expect(parseExemptFormIds('["123", 456]')).toEqual({ ok: true, ids: ['123', '456'] });
        });

        it('trims string entries and removes duplicates', () => {
            expect(parseExemptFormIds('[" 123 ", "123", 123]')).toEqual({ ok: true, ids: ['123'] });
        });

        it('does not filter any form id', () => {
            expect(parseExemptFormIds('["384", "385", "386"]')).toEqual({ ok: true, ids: ['384', '385', '386'] });
        });

        it.each([
            ['malformed JSON', '[123'],
            ['a JSON object', '{"a": "123"}'],
            ['a JSON number', '123'],
            ['a JSON string', '"123"'],
            ['a non-numeric entry', '["abc"]'],
            ['a negative number', '[-1]'],
            ['a decimal number', '[1.5]'],
            ['zero', '[0]'],
            ['a blank entry', '[""]'],
            ['a null entry', '[null]'],
            ['a nested array', '[["123"]]'],
            ['one bad entry among good ones', '["123", "x"]']
        ])('invalidates the whole list for %s', (label, raw) => {
            const result = parseExemptFormIds(raw);
            expect(result.ok).toBe(false);
            expect(result.ids).toEqual([]);
            expect(typeof result.error).toBe('string');
        });
    });

    describe('isExemptForm', () => {
        const ids = ['123', '456'];

        it('matches a string form id', () => {
            expect(isExemptForm(ids, '123')).toBe(true);
        });

        it('matches a numeric form id', () => {
            expect(isExemptForm(ids, 456)).toBe(true);
        });

        it('matches the lookupFields select shape', () => {
            expect(isExemptForm(ids, [{ value: '123', text: 'Form' }])).toBe(true);
        });

        it('does not match an unlisted form', () => {
            expect(isExemptForm(ids, '789')).toBe(false);
        });

        it.each([null, undefined, '', [], [null]])('returns false for an empty form %p', (formId) => {
            expect(isExemptForm(ids, formId)).toBe(false);
        });

        it('returns false when the list is empty or not an array', () => {
            expect(isExemptForm([], '123')).toBe(false);
            expect(isExemptForm(null, '123')).toBe(false);
        });
    });
});
