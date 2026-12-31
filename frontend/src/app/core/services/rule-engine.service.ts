import type { JsonObject, JsonValue } from '../models/dynamic-form-schema.model';
import type { RuleDefinition, EvaluationContext, FieldInfo, Trace } from '../models/automation-schema.model';
import { evaluateExpression, validateExpression, typedValue, matchFieldValue } from './expression-engine.service';
export interface RuleResult {
    record: JsonObject;
    blocked: boolean;
    warnings: string[];
    trace: Trace[];
    value?: JsonValue;
    color?: string;
}
export function validateRule(r: RuleDefinition, fields: FieldInfo[], sources: Record<string, FieldInfo[]>): void {
    if (r.schemaVersion !== 1 || !r.name.trim() || !Number.isSafeInteger(r.priority))
        throw new Error('Rule name and integer priority required.');
    if (['form', 'formula', 'group'].includes(r.category)) {
        if (!r.resourceId || !r.formLogic || r.formLogic.kind !== (r.category === 'form' ? 'rules' : r.category === 'group' ? 'groupCondition' : 'formula'))
            throw new Error('Configure and apply the matching form logic first.');
        return;
    }
    if (r.category !== 'expression' && (!r.modelId || !fields.length))
        throw new Error('Select an available published model version.');
    const ids = new Set<string>();
    for (const s of r.sources) {
        if (!s.id || ids.has(s.id) || !sources[s.id]?.some(f => f.id === s.matchFieldId))
            throw new Error('Invalid or duplicate lookup source.');
        ids.add(s.id);
        validateExpression(s.match, fields, {});
    }
    if (r.category === 'expression') {
        validateExpression(r.expression, fields, sources);
        return;
    }
    validateExpression(r.condition, fields, sources);
    if (!r.then.length)
        throw new Error('Add at least one THEN action.');
    for (const a of [...r.then, ...r.otherwise]) {
        if (a.kind === 'set') {
            if (r.category !== 'business' || r.trigger === 'beforeDelete' || !fields.some(f => f.id === a.fieldId))
                throw new Error('Invalid record assignment.');
            validateExpression(a.value, fields, sources);
        }
        else if (a.kind === 'highlight') {
            if (r.category !== 'view')
                throw new Error('Highlight actions require a view rule.');
        }
        else if (a.kind === 'block' || a.kind === 'warn') {
            if (!a.message.trim())
                throw new Error('Enter an action message.');
            if (r.category === 'view' && a.kind === 'block')
                throw new Error('View formatting cannot enforce record security.');
        }
        else
            throw new Error('Unsupported action.');
    }
}
export function executeRule(r: RuleDefinition, context: EvaluationContext, lookupRows: Record<string, JsonObject[]> = {}): RuleResult {
    validateRule(r, context.fields, context.sources);
    const record = structuredClone(context.current);
    const trace: Trace[] = [];
    const warnings: string[] = [];
    const result: RuleResult = { record, trace, warnings, blocked: false };
    if (!r.enabled) {
        trace.push({ step: 'Rule skipped', detail: 'Disabled' });
        return result;
    }
    const c: EvaluationContext = { ...context, current: record, related: { ...context.related }, singleSources: [] };
    for (const s of r.sources) {
        const f = c.sources[s.id].find(v => v.id === s.matchFieldId)!;
        const val = evaluateExpression(s.match, c);
        if (!Array.isArray(lookupRows[s.id]) || lookupRows[s.id].length > 10000 || lookupRows[s.id].some(row => !row || typeof row !== 'object' || Array.isArray(row)))
            throw new Error('Supply bounded sample rows for lookup ' + s.id + '.');
        const matches = lookupRows[s.id].filter(row => matchFieldValue(f, row[f.key], val));
        if (s.mode === 'one' && matches.length > 1)
            throw new Error('Single-record lookup matched multiple records.');
        c.related[s.id] = matches;
        if (s.mode === 'one')
            c.singleSources!.push(s.id);
        trace.push({ step: 'Lookup ' + s.id, detail: matches.length + ' matching rows' });
    }
    if (r.category === 'expression') {
        result.value = evaluateExpression(r.expression, c);
        trace.push({ step: 'Expression', detail: JSON.stringify(result.value) });
        return result;
    }
    const condition = evaluateExpression(r.condition, c);
    if (typeof condition !== 'boolean')
        throw new Error('WHEN must evaluate to true or false.');
    trace.push({ step: 'WHEN', detail: String(condition) });
    for (const a of condition ? r.then : r.otherwise) {
        if (a.kind === 'set') {
            const f = c.fields.find(v => v.id === a.fieldId)!;
            const old = record[f.key];
            record[f.key] = typedValue(f, evaluateExpression(a.value, c));
            trace.push({ step: 'Set ' + f.label, detail: JSON.stringify(old ?? null) + ' → ' + JSON.stringify(record[f.key]) });
        }
        else if (a.kind === 'block') {
            result.blocked = true;
            trace.push({ step: 'Blocked', detail: a.message });
            break;
        }
        else if (a.kind === 'warn') {
            warnings.push(a.message);
            trace.push({ step: 'Warning', detail: a.message });
        }
        else if (a.kind === 'highlight') {
            result.color = a.color;
            trace.push({ step: 'Highlight', detail: a.color });
        }
    }
    if (result.blocked)
        result.record = structuredClone(context.current);
    return result;
}
