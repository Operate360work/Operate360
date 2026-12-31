import type { JsonValue, JsonObject } from '../models/dynamic-form-schema.model';
import { FUNCTIONS, type Expression, type EvaluationContext, type FieldInfo } from '../models/automation-schema.model';
// Decimal arithmetic uses scaled BigInts. Decimal results are canonical strings; no eval or dynamic code.
const DEC = /^-?\d+(?:\.\d+)?$/;
const isNum = (v: unknown): v is string | number => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 100 && DEC.test(v));
function parts(v: unknown): [
    bigint,
    number
] { if (!isNum(v))
    throw new Error('Expected a numeric value.'); let s = String(v); if (typeof v === 'number' && /e/i.test(s)) {
    const [mantissa, exponent] = s.toLowerCase().split('e');
    const exp = Number(exponent), neg = mantissa.startsWith('-'), raw = neg ? mantissa.slice(1) : mantissa;
    const [whole, frac = ''] = raw.split('.');
    const digits = whole + frac, pos = whole.length + exp;
    if (Math.abs(exp) > 100)
        throw new Error('Numeric value outside decimal range.');
    s = (neg ? '-' : '') + (pos <= 0 ? '0.' + '0'.repeat(-pos) + digits : pos >= digits.length ? digits + '0'.repeat(pos - digits.length) : digits.slice(0, pos) + '.' + digits.slice(pos));
} if (!DEC.test(s) || s.length > 100)
    throw new Error('Numeric value outside decimal range.'); const [a, b = ''] = s.split('.'); return [BigInt(a + b), b.length]; }
function decimal(n: bigint, s: number): string { if (s > 100 || n.toString().length > 160)
    throw new Error('Decimal result exceeds permitted precision.'); const neg = n < 0n; const raw = (neg ? -n : n).toString().padStart(s + 1, '0'); const result = s ? raw.slice(0, -s) + '.' + raw.slice(-s) : raw; return (neg ? '-' : '') + result.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''); }
const power = (n: number) => 10n ** BigInt(n);
function align(a: unknown, b: unknown): [
    bigint,
    bigint,
    number
] { const [x, xs] = parts(a), [y, ys] = parts(b), s = Math.max(xs, ys); return [x * power(s - xs), y * power(s - ys), s]; }
function arithmetic(fn: string, a: unknown, b: unknown): string { const [x, y, s] = align(a, b); if (fn === 'ADD')
    return decimal(x + y, s); if (fn === 'SUBTRACT')
    return decimal(x - y, s); if (fn === 'MULTIPLY')
    return decimal(x * y, s * 2); if (y === 0n)
    throw new Error('Division by zero.'); const scale = 12; return decimal(x * power(scale) / y, scale); }
const empty = (x: unknown) => x === null || x === undefined || (typeof x === 'string' && !x.trim()) || (Array.isArray(x) && !x.length);
function bool(v: unknown): boolean { if (typeof v !== 'boolean')
    throw new Error('Expected a boolean condition.'); return v; }
function text(v: unknown): string { if (typeof v !== 'string')
    throw new Error('Expected text.'); return v; }
function compare(a: JsonValue, b: JsonValue): number { if (isNum(a) && isNum(b)) {
    const [x, y] = align(a, b);
    return x < y ? -1 : x > y ? 1 : 0;
} if (typeof a === 'string' && typeof b === 'string')
    return a < b ? -1 : a > b ? 1 : 0; if (a === b)
    return 0; throw new Error('Incompatible comparison operands.'); }
function equals(a: JsonValue, b: JsonValue): boolean { if (typeof a === 'number' && typeof b === 'number')
    return a === b; return JSON.stringify(a) === JSON.stringify(b); }
function date(v: unknown): number { const s = text(v); if (!/^\d{4}-\d{2}-\d{2}$/.test(s))
    throw new Error('Expected YYYY-MM-DD date.'); const n = Date.parse(s + 'T00:00:00Z'); if (!Number.isFinite(n) || new Date(n).toISOString().slice(0, 10) !== s)
    throw new Error('Invalid date.'); return n; }
export function typedValue(field: FieldInfo, value: JsonValue): JsonValue { if (value === null)
    return null; switch (field.type) {
    case 'integer': {
        const n = Number(value);
        if (!isNum(value) || !Number.isSafeInteger(n) || (() => { const [d, s] = parts(value); return d % power(s) !== 0n; })())
            throw new Error(`${field.label}: expected safe integer.`);
        return n;
    }
    case 'decimal': {
        const [n, s] = parts(value);
        return decimal(n, s);
    }
    case 'boolean': return bool(value);
    case 'uuid':
        if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))
            throw new Error('Invalid UUID.');
        return value;
    case 'date':
        date(value);
        return value;
    case 'datetime':
        if (typeof value !== 'string' || !Number.isFinite(Date.parse(value)))
            throw new Error('Invalid datetime.');
        return value;
    default: return text(value);
} }
const ARITY: Record<string, [
    number,
    number
]> = { ADD: [2, 2], SUBTRACT: [2, 2], MULTIPLY: [2, 2], DIVIDE: [2, 2], ROUND: [2, 2], ABS: [1, 1], EQ: [2, 2], NE: [2, 2], GT: [2, 2], GTE: [2, 2], LT: [2, 2], LTE: [2, 2], AND: [2, 20], OR: [2, 20], NOT: [1, 1], EMPTY: [1, 1], CONTAINS: [2, 2], IF: [3, 3], COALESCE: [1, 20], CONCAT: [1, 20], TRIM: [1, 1], UPPER: [1, 1], LOWER: [1, 1], LENGTH: [1, 1], DATE_DIFF: [2, 2], DATE_ADD: [2, 2], SUM: [1, 1], COUNT: [1, 1], AVG: [1, 1], MIN: [1, 1], MAX: [1, 1] };
export function validateExpression(e: Expression, fields: FieldInfo[], sources: Record<string, FieldInfo[]> = {}, depth = 0, budget = { n: 0 }): void { if (!e || typeof e !== 'object' || depth > 12 || ++budget.n > 500)
    throw new Error('Invalid or excessive expression tree.'); switch (e.kind) {
    case 'literal':
        assertJson(e.value);
        if (e.value === undefined || JSON.stringify(e.value).length > 20000)
            throw new Error('Invalid literal.');
        return;
    case 'field':
        if (!(e.source === 'current' || e.source === 'previous' ? fields : sources[e.source])?.some(f => f.id === e.fieldId))
            throw new Error('Missing expression field reference.');
        return;
    case 'call': {
        const arity = ARITY[e.fn];
        if (!FUNCTIONS.includes(e.fn) || !arity || !Array.isArray(e.args) || e.args.length < arity[0] || e.args.length > arity[1])
            throw new Error('Invalid function or argument count.');
        e.args.forEach(a => validateExpression(a, fields, sources, depth + 1, budget));
        return;
    }
    default: throw new Error('Unsupported expression.');
} }
export function evaluateExpression(e: Expression, c: EvaluationContext): JsonValue {
    validateExpression(e, c.fields, c.sources);
    const run = (x: Expression): JsonValue => {
        if (x.kind === 'literal')
            return x.value;
        if (x.kind === 'field') {
            const fields = x.source === 'current' || x.source === 'previous' ? c.fields : c.sources[x.source];
            const f = fields?.find(v => v.id === x.fieldId);
            if (!f)
                throw new Error('Field unavailable.');
            if (x.source === 'current' || x.source === 'previous')
                return (x.source === 'current' ? c.current : c.previous)[f.key] ?? null;
            const rows = c.related[x.source];
            if (!rows)
                throw new Error('Lookup data unavailable.');
            return c.singleSources?.includes(x.source) ? (rows[0]?.[f.key] ?? null) : rows.map(r => r[f.key] ?? null);
        }
        const a = x.args, fn = x.fn;
        if (fn === 'IF')
            return bool(run(a[0])) ? run(a[1]) : run(a[2]);
        if (fn === 'AND')
            return a.every(v => bool(run(v)));
        if (fn === 'OR')
            return a.some(v => bool(run(v)));
        if (fn === 'COALESCE') {
            for (const v of a) {
                const r = run(v);
                if (!empty(r))
                    return r;
            }
            return null;
        }
        const v = a.map(run), p = v[0], q = v[1];
        switch (fn) {
            case 'ADD':
            case 'SUBTRACT':
            case 'MULTIPLY':
            case 'DIVIDE': return arithmetic(fn, p, q);
            case 'ROUND': {
                const [n, s] = parts(p);
                const scale = Number(q);
                if (!Number.isInteger(scale) || scale < 0 || scale > 20)
                    throw new Error('Round precision must be 0–20.');
                if (scale >= s)
                    return decimal(n, s);
                const div = power(s - scale), abs = n < 0n ? -n : n;
                return decimal((n < 0n ? -1n : 1n) * ((abs + div / 2n) / div), scale);
            }
            case 'ABS': {
                const [n, s] = parts(p);
                return decimal(n < 0n ? -n : n, s);
            }
            case 'EQ': return equals(p, q);
            case 'NE': return !equals(p, q);
            case 'GT': return compare(p, q) > 0;
            case 'GTE': return compare(p, q) >= 0;
            case 'LT': return compare(p, q) < 0;
            case 'LTE': return compare(p, q) <= 0;
            case 'NOT': return !bool(p);
            case 'EMPTY': return empty(p);
            case 'CONTAINS': return Array.isArray(p) ? p.some(z => equals(z, q)) : text(p).includes(text(q));
            case 'CONCAT': return v.map(text).join('');
            case 'TRIM': return text(p).trim();
            case 'UPPER': return text(p).toUpperCase();
            case 'LOWER': return text(p).toLowerCase();
            case 'LENGTH': return Array.isArray(p) ? p.length : text(p).length;
            case 'DATE_DIFF': return (date(p) - date(q)) / 86400000;
            case 'DATE_ADD': {
                const d = Number(q);
                if (!Number.isSafeInteger(d) || Math.abs(d) > 365000)
                    throw new Error('Invalid day count.');
                return new Date(date(p) + d * 86400000).toISOString().slice(0, 10);
            }
            case 'COUNT':
            case 'SUM':
            case 'AVG':
            case 'MIN':
            case 'MAX': {
                if (!Array.isArray(p) || p.length > 10000)
                    throw new Error('Expected a bounded list.');
                const arr = p.filter(z => z !== null);
                if (fn === 'COUNT')
                    return arr.length;
                if (fn === 'SUM' || fn === 'AVG') {
                    const sum = arr.reduce<string>((acc, z) => arithmetic('ADD', acc, z), '0');
                    return fn === 'SUM' ? sum : arr.length ? arithmetic('DIVIDE', sum, arr.length) : null;
                }
                if (!arr.length)
                    return null;
                return arr.reduce((acc, z) => ((fn === 'MIN' ? compare(z, acc) < 0 : compare(z, acc) > 0) ? z : acc));
            }
            default: throw new Error('Unknown function.');
        }
    };
    return run(e);
}
export function assertJson(value: unknown, depth = 0, budget = { n: 0 }): void { if (depth > 40 || ++budget.n > 100000)
    throw new Error('JSON resource limit exceeded.'); if (value === null || typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)))
    return; if (Array.isArray(value)) {
    value.forEach(v => assertJson(v, depth + 1, budget));
    return;
} if (value && typeof value === 'object') {
    for (const [key, v] of Object.entries(value)) {
        if (['__proto__', 'constructor', 'prototype'].includes(key))
            throw new Error('Reserved JSON key: ' + key);
        assertJson(v, depth + 1, budget);
    }
    return;
} throw new Error('Invalid JSON value.'); }
export function parseObject(raw: string): JsonObject { if (raw.length > 1000000)
    throw new Error('Expected a JSON object (max 1 MB).'); const v: unknown = JSON.parse(raw); if (!v || typeof v !== 'object' || Array.isArray(v))
    throw new Error('Expected a JSON object.'); assertJson(v); return v as JsonObject; }
export function matchFieldValue(field: FieldInfo, left: JsonValue | undefined, right: JsonValue): boolean { if (left === undefined || left === null || right === null)
    return false; try {
    return JSON.stringify(typedValue(field, left)) === JSON.stringify(typedValue(field, right));
}
catch {
    return false;
} }
