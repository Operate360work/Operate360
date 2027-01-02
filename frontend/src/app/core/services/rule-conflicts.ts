import type { RuleDefinition } from '../models/automation-schema.model';

export interface RuleConflict { ruleId: string; ruleName: string; fields: string[]; samePriority: boolean; }
/** Conservative warning only: conditions may be mutually exclusive. Compare published rules of the same model/version/trigger. */
export function findRuleConflicts(draft: RuleDefinition, others: RuleDefinition[]): RuleConflict[] {
  if (!draft.enabled || draft.category !== 'business') return [];
  const assigned = (rule: RuleDefinition) => new Set([...rule.then, ...rule.otherwise].flatMap(a => a.kind === 'set' ? [a.fieldId] : []));
  const own = assigned(draft);
  return others.filter(r => r.id !== draft.id && r.enabled && r.category === 'business' && r.modelId === draft.modelId && r.modelVersion === draft.modelVersion && r.trigger === draft.trigger)
    .flatMap(r => {
      const fields = [...assigned(r)].filter(id => own.has(id));
      return fields.length ? [{ruleId:r.id, ruleName:r.name, fields, samePriority:r.priority === draft.priority}] : [];
    });
}
