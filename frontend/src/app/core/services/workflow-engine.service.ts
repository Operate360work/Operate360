import { outcomes, NODE_LABELS, type WorkflowDefinition, type WorkflowNode, type Outcome, type FieldInfo, type AutomationRecord, type RuleDefinition, type EvaluationContext, type Trace } from '../models/automation-schema.model';
import type { JsonObject, JsonValue } from '../models/dynamic-form-schema.model';
import { evaluateExpression, validateExpression, typedValue, matchFieldValue } from './expression-engine.service';
import { executeRule, validateRule } from './rule-engine.service';
export interface WorkflowResources {
    fields: (id: string, version: number) => FieldInfo[];
    rules: AutomationRecord<RuleDefinition>[];
    formAvailable: (id: string, version: number) => boolean;
}
export interface WorkflowSimulation {
    status: 'running' | 'waiting' | 'completed' | 'failed';
    nodeId: string;
    record: JsonObject;
    previous: JsonObject;
    related: Record<string, JsonObject[]>;
    samples: Record<string, JsonObject[]>;
    created: Record<string, JsonObject[]>;
    trace: Trace[];
    visited: string[];
    waitingFor: string;
    approvedReviewers?: string[];
    error: string;
}
export function getRule(n: WorkflowNode, resources: WorkflowResources): RuleDefinition | undefined { return resources.rules.find(r => r.draft.id === n.ruleId && !r.archived)?.versions.find(v => v.version === n.ruleVersion)?.schema; }
export function lookupFields(w: WorkflowDefinition, res: WorkflowResources): Record<string, FieldInfo[]> { return Object.fromEntries(w.nodes.filter(n => n.kind === 'lookup').map(n => [n.id, res.fields(n.modelId, n.modelVersion)])); }
export function validateWorkflow(w: WorkflowDefinition, res: WorkflowResources): string[] {
    const errors: string[] = [];
    if (w?.schemaVersion !== 1 || typeof w.name !== 'string' || !w.name.trim())
        errors.push('Workflow name is required.');
    if (!Array.isArray(w.nodes) || !Array.isArray(w.edges))
        return [...errors, 'Invalid graph.'];
    if (w.nodes.length > 150 || w.edges.length > 400)
        return [...errors, 'Workflow exceeds graph limits.'];
    const fields = res.fields(w.modelId, w.modelVersion);
    if (!fields.length)
        errors.push('Published source model is unavailable.');
    const lookup = lookupFields(w, res);
    const ids = new Map<string, WorkflowNode>();
    for (const n of w.nodes) {
        if (!n?.id || ids.has(n.id)) {
            errors.push('Missing or duplicate node ID.');
            continue;
        }
        ids.set(n.id, n);
        if (!Object.hasOwn(NODE_LABELS, n.kind) || !n.name?.trim() || !Number.isFinite(n.x) || !Number.isFinite(n.y))
            errors.push('Invalid node definition.');
    }
    const starts = w.nodes.filter(n => n.kind === 'trigger');
    if (starts.length !== 1)
        errors.push('Exactly one trigger is required.');
    if (!w.nodes.some(n => n.kind === 'end'))
        errors.push('Add at least one end node.');
    const edgeIds = new Set<string>(), ports = new Set<string>();
    for (const e of w.edges) {
        const from = ids.get(e.from), to = ids.get(e.to);
        if (!e.id || edgeIds.has(e.id) || !from || !to || from === to || to.kind === 'trigger' || !outcomes(from.kind).includes(e.outcome)) {
            errors.push('Invalid connection.');
            continue;
        }
        edgeIds.add(e.id);
        const key = e.from + ':' + e.outcome;
        if (ports.has(key))
            errors.push('Only one connection is allowed per output.');
        ports.add(key);
    }
    for (const n of w.nodes) {
        if (n.kind !== 'trigger' && !w.edges.some(e => e.to === n.id))
            errors.push(n.name + ': no incoming connection.');
        for (const o of outcomes(n.kind))
            if (!w.edges.some(e => e.from === n.id && e.outcome === o))
                errors.push(n.name + ': connect ' + o + ' output.');
        try {
            switch (n.kind) {
                case 'condition':
                    if (n.ruleId) {
                        const r = getRule(n, res);
                        if (!r?.enabled || r.category !== 'expression' || (r.modelId && (r.modelId !== w.modelId || r.modelVersion !== w.modelVersion)))
                            throw new Error('Select a compatible published expression.');
                        validateRule(r, r.modelId ? fields : [], Object.fromEntries(r.sources.map(s => [s.id, res.fields(s.modelId, s.version)])));
                    }
                    else
                        validateExpression(n.condition, fields, lookup);
                    break;
                case 'rule': {
                    const r = getRule(n, res);
                    if (!r?.enabled || !['business', 'expression'].includes(r.category) || (r.category === 'business' && r.trigger !== 'manual') || (r.modelId && (r.modelId !== w.modelId || r.modelVersion !== w.modelVersion)))
                        throw new Error('Select a compatible published manual business rule or expression.');
                    validateRule(r, r.modelId ? fields : [], Object.fromEntries(r.sources.map(s => [s.id, res.fields(s.modelId, s.version)])));
                    break;
                }
                case 'approval':
                case 'task':
                case 'input':
                    if (!n.assignee.trim())
                        throw new Error('Enter a role or assignee.');
                    if (n.kind === 'approval' && n.additionalApprovers !== undefined && (!Array.isArray(n.additionalApprovers) || n.additionalApprovers.length > 10 || n.additionalApprovers.some(a => typeof a !== 'string' || !a.trim() || a.length > 255) || new Set([n.assignee,...n.additionalApprovers].map(a=>a.trim().toLowerCase())).size !== n.additionalApprovers.length + 1))
                        throw new Error('Enter up to 10 distinct additional approvers.');
                    if (n.kind === 'input' && !res.formAvailable(n.formId, n.formVersion))
                        throw new Error('Select an available published form.');
                    break;
                case 'create':
                case 'update': {
                    const target = n.kind === 'create' ? res.fields(n.modelId, n.modelVersion) : fields;
                    if (!target.length || !Array.isArray(n.assignments) || !n.assignments.length)
                        throw new Error('Configure target model and field assignments.');
                    const used = new Set<string>();
                    for (const a of n.assignments) {
                        if (!target.some(f => f.id === a.fieldId) || used.has(a.fieldId))
                            throw new Error('Invalid or duplicate assignment field.');
                        used.add(a.fieldId);
                        validateExpression(a.value, fields, lookup);
                    }
                    break;
                }
                case 'lookup':
                    if (!lookup[n.id]?.some(f => f.id === n.fieldId))
                        throw new Error('Select lookup model and match field.');
                    validateExpression(n.value, fields, lookup);
                    break;
                case 'notification':
                    if (!n.assignee.trim() || !n.message.trim())
                        throw new Error('Recipient and notification message required.');
                    break;
                case 'delay':
                    if (!Number.isSafeInteger(n.delayMinutes) || n.delayMinutes < 1 || n.delayMinutes > 525600)
                        throw new Error('Delay must be 1–525600 minutes.');
                    break;
            }
        }
        catch (e) {
            errors.push(n.name + ': ' + (e instanceof Error ? e.message : 'Invalid configuration.'));
        }
    }
    const visited = new Set<string>(), active = new Set<string>();
    const visit = (id: string) => { if (active.has(id)) {
        errors.push('Cycles are not supported in v1.');
        return;
    } if (visited.has(id) || !ids.has(id))
        return; visited.add(id); active.add(id); for (const e of w.edges.filter(e => e.from === id))
        visit(e.to); active.delete(id); };
    if (starts[0])
        visit(starts[0].id);
    if (visited.size !== w.nodes.length)
        errors.push('Every node must be reachable from the trigger.');
    return [...new Set(errors)];
}
export function wouldCycle(w: WorkflowDefinition, from: string, to: string): boolean { const seen = new Set<string>(); const visit = (id: string): boolean => id === from || (!seen.has(id) && (seen.add(id), w.edges.filter(e => e.from === id).some(e => visit(e.to)))); return visit(to); }
function ctx(w: WorkflowDefinition, res: WorkflowResources, s: WorkflowSimulation): EvaluationContext { return { current: s.record, previous: s.previous, fields: res.fields(w.modelId, w.modelVersion), sources: lookupFields(w, res), related: s.related }; }
function next(w: WorkflowDefinition, s: WorkflowSimulation, outcome: Outcome) { const e = w.edges.find(e => e.from === s.nodeId && e.outcome === outcome); if (!e)
    throw new Error('Missing ' + outcome + ' connection.'); s.nodeId = e.to; }
function invoke(w: WorkflowDefinition, n: WorkflowNode, res: WorkflowResources, s: WorkflowSimulation) { const r = getRule(n, res); if (!r)
    throw new Error('Published rule is unavailable.'); const c = ctx(w, res, s); const sources = Object.fromEntries(r.sources.map(l => [l.id, res.fields(l.modelId, l.version)])); const samples = Object.fromEntries(r.sources.map(l => [l.id, s.samples[l.modelId] ?? []])); const result = executeRule(r, { ...c, fields: r.modelId ? c.fields : [], sources }, samples); s.trace.push(...result.trace.map(t => ({ step: n.name + ' / ' + t.step, detail: t.detail }))); if (result.blocked)
    throw new Error('Rule blocked simulated transaction.'); s.record = result.record; return result.value; }
function advance(w: WorkflowDefinition, res: WorkflowResources, s: WorkflowSimulation): WorkflowSimulation { try {
    for (let i = 0; i <= w.nodes.length; i++) {
        const n = w.nodes.find(n => n.id === s.nodeId);
        if (!n || s.visited.includes(n.id))
            throw new Error('Invalid or cyclic execution path.');
        s.visited.push(n.id);
        const c = ctx(w, res, s);
        let out: Outcome = 'next';
        switch (n.kind) {
            case 'trigger':
                s.trace.push({ step: n.name, detail: 'Simulated ' + w.trigger + ' event' });
                break;
            case 'condition': {
                const v = n.ruleId ? invoke(w, n, res, s) : evaluateExpression(n.condition, c);
                if (typeof v !== 'boolean')
                    throw new Error('Condition must return true or false.');
                out = v ? 'true' : 'false';
                s.trace.push({ step: n.name, detail: 'Condition = ' + v });
                break;
            }
            case 'rule': {
                const value = invoke(w, n, res, s);
                s.trace.push({ step: n.name, detail: 'Rule evaluated' + (value !== undefined ? ': ' + JSON.stringify(value) : '') });
                break;
            }
            case 'approval':
            case 'task':
            case 'input':
            case 'delay':
                s.status = 'waiting';
                s.waitingFor = n.kind;
                if (n.kind === 'approval') s.approvedReviewers = [];
                s.trace.push({ step: n.name, detail: n.kind === 'delay' ? `Simulated wait of ${n.delayMinutes} minutes` : 'Waiting for ' + n.assignee });
                return s;
            case 'lookup': {
                const fields = res.fields(n.modelId, n.modelVersion), f = fields.find(f => f.id === n.fieldId)!;
                const val = evaluateExpression(n.value, c);
                const rows = s.samples[n.modelId] ?? [];
                s.related[n.id] = rows.filter(r => matchFieldValue(f, r[f.key], val));
                s.trace.push({ step: n.name, detail: s.related[n.id].length + ' matching sample rows' });
                break;
            }
            case 'update':
            case 'create': {
                const target = n.kind === 'update' ? s.record : {};
                const fields = n.kind === 'update' ? c.fields : res.fields(n.modelId, n.modelVersion);
                const values = Object.fromEntries(n.assignments.map(a => { const f = fields.find(f => f.id === a.fieldId)!; return [f.key, typedValue(f, evaluateExpression(a.value, c))]; }));
                Object.assign(target, values);
                if (n.kind === 'create')
                    (s.created[n.modelId] ??= []).push(target);
                s.trace.push({ step: n.name, detail: 'Simulated ' + n.kind + ': ' + JSON.stringify(values) });
                break;
            }
            case 'notification':
                s.trace.push({ step: n.name, detail: 'Simulated notification to ' + n.assignee + ': ' + n.message });
                break;
            case 'merge':
                s.trace.push({ step: n.name, detail: 'Alternative path merged' });
                break;
            case 'end':
                s.status = 'completed';
                s.trace.push({ step: n.name, detail: 'Workflow completed (simulation only)' });
                return s;
        }
        next(w, s, out);
    }
    throw new Error('Execution limit exceeded.');
}
catch (e) {
    s.status = 'failed';
    s.error = e instanceof Error ? e.message : 'Simulation failed.';
    s.trace.push({ step: 'Execution failed', detail: s.error });
    return s;
} }
export function startSimulation(w: WorkflowDefinition, res: WorkflowResources, current: JsonObject, previous: JsonObject, samples: Record<string, JsonObject[]>): WorkflowSimulation { const errors = validateWorkflow(w, res); if (errors.length)
    throw new Error(errors.join('\n')); if (Object.values(samples).some(v => !Array.isArray(v) || v.length > 10000 || v.some(r => !r || typeof r !== 'object' || Array.isArray(r))))
    throw new Error('Sample models must contain bounded arrays of JSON records.'); const start = w.nodes.find(n => n.kind === 'trigger')!; return advance(w, res, { status: 'running', nodeId: start.id, record: structuredClone(current), previous: structuredClone(previous), related: {}, samples: structuredClone(samples), created: {}, trace: [], visited: [], waitingFor: '', error: '' }); }
export function resumeSimulation(w: WorkflowDefinition, res: WorkflowResources, state: WorkflowSimulation, outcome: Outcome, data?: JsonObject, reviewer?: string): WorkflowSimulation { const s = structuredClone(state), n = w.nodes.find(n => n.id === s.nodeId); if (s.status !== 'waiting' || !n || !outcomes(n.kind).includes(outcome))
    throw new Error('Invalid simulated task decision.');
if (n.kind === 'approval' && n.additionalApprovers?.length) {
    const reviewers = [n.assignee, ...n.additionalApprovers];
    const approved = s.approvedReviewers ?? [];
    if (!reviewer || !reviewers.includes(reviewer) || approved.includes(reviewer)) throw new Error('Select a pending reviewer.');
    s.trace.push({step:n.name, detail:`${reviewer}: ${outcome} (simulated)`});
    if (outcome === 'approved') {
        s.approvedReviewers = [...approved, reviewer];
        if (s.approvedReviewers.length < reviewers.length) return s;
    }
}
if (n.kind === 'input' && data) {
    const fields = res.fields(w.modelId, w.modelVersion);
    for (const f of fields)
        if (Object.hasOwn(data, f.key))
            s.record[f.key] = typedValue(f, data[f.key]);
} s.trace.push({ step: n.name, detail: 'Simulated decision: ' + outcome }); s.status = 'running'; s.waitingFor = ''; next(w, s, outcome); return advance(w, res, s); }
