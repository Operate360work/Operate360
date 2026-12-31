import type { FormSchema, FormNode } from '../models/dynamic-form-schema.model';
import type { FormLogic } from '../models/automation-schema.model';
import { resolveCanvasPath } from '../../shared/reusable-components/form-canvas/form-canvas';
// Materialize a form-only definition into the existing schema contract. Does not change the original.
export function applyFormLogic(schema: FormSchema, logic: FormLogic): FormSchema {
    const copy = structuredClone(schema), views = resolveCanvasPath(copy, logic.path);
    if (views.length !== logic.path.length)
        throw new Error('Form scope no longer exists.');
    const active = views.at(-1)!;
    if (logic.kind === 'rules') {
        const template = [...views].reverse().find(v => v.reference.kind === 'template')?.reference;
        const rules = template?.kind === 'template' ? copy.groupTemplates[template.templateId].rules : copy.rules;
        const idx = rules.findIndex(r => r.id === logic.rule.id);
        if (idx >= 0)
            rules[idx] = structuredClone(logic.rule);
        else
            rules.push(structuredClone(logic.rule));
    }
    else {
        const node: FormNode | undefined = active.nodes.find(n => n.id === logic.nodeId);
        if (logic.kind === 'formula') {
            if (node?.kind !== 'field' || node.type !== 'calculated')
                throw new Error('Calculated field missing.');
            node.config.expression = structuredClone(logic.expression);
            node.readOnly = true;
        }
        else {
            if (node?.kind !== 'group')
                throw new Error('Group missing.');
            node.generation = { kind: 'conditional', when: structuredClone(logic.condition) };
        }
    }
    return copy;
}
