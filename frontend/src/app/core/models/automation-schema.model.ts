import type { FormRule, FormulaExpression, RuleCondition, JsonValue, JsonObject } from './dynamic-form-schema.model';
import type { CanvasContainerRef } from '../../shared/reusable-components/form-canvas/form-canvas';
export type RuleCategory = 'form' | 'formula' | 'group' | 'business' | 'expression' | 'view';
export type RecordTrigger = 'beforeCreate' | 'beforeUpdate' | 'beforeDelete' | 'manual';
export type Expression = {
    kind: 'literal';
    value: JsonValue;
} | {
    kind: 'field';
    source: string;
    fieldId: string;
} | {
    kind: 'call';
    fn: FunctionName;
    args: Expression[];
};
export const FUNCTIONS = ['ADD', 'SUBTRACT', 'MULTIPLY', 'DIVIDE', 'ROUND', 'ABS', 'EQ', 'NE', 'GT', 'GTE', 'LT', 'LTE', 'AND', 'OR', 'NOT', 'EMPTY', 'CONTAINS', 'IF', 'COALESCE', 'CONCAT', 'TRIM', 'UPPER', 'LOWER', 'LENGTH', 'DATE_DIFF', 'DATE_ADD', 'SUM', 'COUNT', 'AVG', 'MIN', 'MAX'] as const;
export type FunctionName = typeof FUNCTIONS[number];
export interface FieldInfo {
    id: string;
    key: string;
    label: string;
    type: string;
}
export interface DataSource {
    id: string;
    modelId: string;
    version: number;
    matchFieldId: string;
    match: Expression;
    mode: 'one' | 'many';
}
export type BusinessAction = {
    kind: 'set';
    fieldId: string;
    value: Expression;
} | {
    kind: 'block' | 'warn';
    message: string;
} | {
    kind: 'highlight';
    color: 'amber' | 'green' | 'red' | 'blue';
};
export type FormLogic = {
    kind: 'rules';
    path: CanvasContainerRef[];
    rule: FormRule;
} | {
    kind: 'formula';
    path: CanvasContainerRef[];
    nodeId: string;
    expression: FormulaExpression | null;
} | {
    kind: 'groupCondition';
    path: CanvasContainerRef[];
    nodeId: string;
    condition: RuleCondition;
};
export interface RuleDefinition {
    schemaVersion: 1;
    id: string;
    name: string;
    description: string;
    category: RuleCategory;
    resourceId: string;
    resourceVersion: number;
    modelId: string;
    modelVersion: number;
    enabled: boolean;
    priority: number;
    trigger: RecordTrigger | 'reactive' | 'render';
    formLogic: FormLogic | null;
    sources: DataSource[];
    condition: Expression;
    then: BusinessAction[];
    otherwise: BusinessAction[];
    expression: Expression;
}
export type NodeKind = 'trigger' | 'condition' | 'rule' | 'approval' | 'task' | 'input' | 'create' | 'update' | 'lookup' | 'notification' | 'delay' | 'merge' | 'end';
export type Outcome = 'next' | 'true' | 'false' | 'approved' | 'rejected' | 'completed';
export interface WorkflowNode {
    id: string;
    kind: NodeKind;
    name: string;
    x: number;
    y: number;
    condition: Expression;
    ruleId: string;
    ruleVersion: number;
    assignee: string;
    /** Optional additional reviewers; approval simulation requires every reviewer. */
    additionalApprovers?: string[];
    message: string;
    formId: string;
    formVersion: number;
    modelId: string;
    modelVersion: number;
    fieldId: string;
    value: Expression;
    assignments: {
        fieldId: string;
        value: Expression;
    }[];
    delayMinutes: number;
}
export interface WorkflowEdge {
    id: string;
    from: string;
    to: string;
    outcome: Outcome;
}
export interface WorkflowDefinition {
    schemaVersion: 1;
    id: string;
    name: string;
    description: string;
    modelId: string;
    modelVersion: number;
    trigger: 'created' | 'updated' | 'manual';
    nodes: WorkflowNode[];
    edges: WorkflowEdge[];
}
export interface Version<T> {
    version: number;
    publishedAt: string;
    schema: T;
}
export interface AutomationRecord<T> {
    draft: T;
    versions: Version<T>[];
    archived: boolean;
    updatedAt: string;
}
export interface EvaluationContext {
    current: JsonObject;
    previous: JsonObject;
    related: Record<string, JsonObject[]>;
    fields: FieldInfo[];
    sources: Record<string, FieldInfo[]>;
    singleSources?: string[];
}
export interface Trace {
    step: string;
    detail: string;
}
export const literal = (value: JsonValue): Expression => ({ kind: 'literal', value });
export const outcomes = (kind: NodeKind): Outcome[] => kind === 'end' ? [] : kind === 'condition' ? ['true', 'false'] : kind === 'approval' ? ['approved', 'rejected'] : kind === 'task' || kind === 'input' ? ['completed'] : ['next'];
export const NODE_LABELS: Record<NodeKind, string> = { trigger: 'Trigger', condition: 'Condition', rule: 'Execute rule', approval: 'Approval', task: 'Assign task', input: 'User input', create: 'Create record', update: 'Update record', lookup: 'Data lookup', notification: 'Notification', delay: 'Wait / delay', merge: 'Merge', end: 'End' };
export function newNode(kind: NodeKind, x = 80, y = 60): WorkflowNode { return { id: crypto.randomUUID(), kind, name: NODE_LABELS[kind], x, y, condition: literal(true), ruleId: '', ruleVersion: 0, assignee: '', message: '', formId: '', formVersion: 0, modelId: '', modelVersion: 0, fieldId: '', value: literal(null), assignments: [], delayMinutes: 60 }; }
export function newRule(category: RuleCategory, name: string, resourceId: string, resourceVersion: number, modelId = '', modelVersion = 0): RuleDefinition { return { schemaVersion: 1, id: crypto.randomUUID(), name, description: '', category, resourceId, resourceVersion, modelId, modelVersion, enabled: true, priority: 0, trigger: category === 'business' ? 'beforeCreate' : category === 'expression' ? 'manual' : category === 'view' ? 'render' : 'reactive', formLogic: null, sources: [], condition: literal(true), then: [], otherwise: [], expression: literal(null) }; }
export function newWorkflow(name: string, modelId: string, modelVersion: number, trigger: WorkflowDefinition['trigger']): WorkflowDefinition { const start = newNode('trigger', 90, 40), end = newNode('end', 90, 240); return { schemaVersion: 1, id: crypto.randomUUID(), name, description: '', modelId, modelVersion, trigger, nodes: [start, end], edges: [{ id: crypto.randomUUID(), from: start.id, to: end.id, outcome: 'next' }] }; }
