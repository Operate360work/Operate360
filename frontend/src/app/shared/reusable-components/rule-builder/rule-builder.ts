
import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal
} from '@angular/core';

import { NgTemplateOutlet } from '@angular/common';

import {
  DynamicFormEngineService
} from '../../../core/services/dynamic-form-engine.service';

import {
  FIELD_REGISTRY
} from '../../../core/registry/dynamic-form-field-registry';

import type {
  FormSchema,
  FormNode,
  FormField,
  FormRule,
  RuleCondition,
  RuleOperand,
  RuleAction,
  FormulaExpression,
  FieldReference,
  NodeReference,
  ValidationValueMap,
  JsonValue
} from '../../../core/models/dynamic-form-schema.model';

import {
  ROOT_CANVAS,
  resolveCanvasPath
} from '../form-canvas/form-canvas';

import type {
  CanvasContainerRef
} from '../form-canvas/form-canvas';


/* ==========================================================
   BUILDER CONTRACTS
   ========================================================== */

export type LogicTarget =
  | 'rules'
  | 'formula'
  | 'groupCondition';


export type RuleScope =
  | {
      kind: 'root';
    }
  | {
      kind: 'template';
      templateId: string;
    };


export type RuleBuilderAction =

  | {
      kind: 'upsertRule';
      scope: RuleScope;
      rule: FormRule;
    }

  | {
      kind: 'removeRule';
      scope: RuleScope;
      ruleId: string;
    }

  | {
      kind: 'updateFormula';
      nodeId: string;
      expression: FormulaExpression | null;
    }

  | {
      kind: 'updateGroupCondition';
      nodeId: string;
      condition: RuleCondition;
    };


/* ==========================================================
   INTERNAL EDITOR TYPES
   ========================================================== */

type ConditionKind = RuleCondition['kind'];

type ComparisonOperator =
  Extract<
    RuleCondition,
    { kind: 'comparison' }
  >['operator'];

type ActionKind = RuleAction['kind'];

type ValidationKey = keyof ValidationValueMap;

type FormulaOperator =
  Extract<
    FormulaExpression,
    { kind: 'binary' }
  >['operator'];


interface ReferenceOption {

  key: string;

  scope: FieldReference['scope'];

  label: string;

  node: FormNode;

}


interface ConditionDraft {

  kind: ConditionKind;

  fieldKey: string;

  operator: ComparisonOperator;

  operandKind: 'literal' | 'field';

  operandValue: string;

  operandFieldKey: string;

  negate: boolean;

  children: ConditionDraft[];

}


interface ActionDraft {

  id: string;

  kind: ActionKind;

  targetKey: string;

  value: string;

  validationKey: string;

  message: string;

}


interface FormulaDraft {

  kind: FormulaExpression['kind'];

  value: string;

  fieldKey: string;

  operator: FormulaOperator;

  children: FormulaDraft[];

}


interface RuleDraft {

  id: string;

  name: string;

  priority: number;

  condition: ConditionDraft;

  then: ActionDraft[];

  otherwise: ActionDraft[];

}


type ActionBranch = 'then' | 'otherwise';


/* ==========================================================
   COMPONENT
   ========================================================== */

@Component({

  selector: 'app-rule-builder',

  standalone: true,

  imports: [
    NgTemplateOutlet
  ],

  templateUrl: './rule-builder.html',

  host: {
    class: 'block w-full min-w-0'
  }

})
export class RuleBuilder {


  /* ========================================================
     DEPENDENCY INJECTION
     ======================================================== */

  private readonly formEngine = inject(
    DynamicFormEngineService
  );


  /* ========================================================
     COMPONENT INPUTS
     ======================================================== */

  readonly schema = input.required<FormSchema>();


  readonly path = input<readonly CanvasContainerRef[]>([
    ROOT_CANVAS
  ]);


  readonly target = input<LogicTarget>('rules');


  readonly nodeId = input<string | null>(null);


  readonly disabled = input(false);
  readonly standaloneEditor = input(false);
  readonly initialRule = input<FormRule | null>(null);


  /* ========================================================
     COMPONENT OUTPUTS
     ======================================================== */

  readonly actionRequested = output<RuleBuilderAction>();


  readonly closeRequested = output<void>();


  /* ========================================================
     EDITOR STATE
     ======================================================== */

  readonly ruleDraft = signal<RuleDraft | null>(null);


  readonly conditionDraft = signal<ConditionDraft | null>(null);


  readonly formulaDraft = signal<FormulaDraft | null>(null);


  readonly error = signal<string | null>(null);


  /* ========================================================
     COMPARISON OPERATORS
     ======================================================== */

  readonly comparisonOperators: {
    value: ComparisonOperator;
    label: string;
  }[] = [

    {
      value: 'equals',
      label: 'Equals'
    },

    {
      value: 'notEquals',
      label: 'Does not equal'
    },

    {
      value: 'greaterThan',
      label: 'Greater than'
    },

    {
      value: 'greaterOrEqual',
      label: 'Greater than or equal'
    },

    {
      value: 'lessThan',
      label: 'Less than'
    },

    {
      value: 'lessOrEqual',
      label: 'Less than or equal'
    },

    {
      value: 'contains',
      label: 'Contains'
    }

  ];


  /* ========================================================
     CONDITION TYPES
     ======================================================== */

  readonly conditionKinds: {
    value: ConditionKind;
    label: string;
  }[] = [

    {
      value: 'comparison',
      label: 'Compare values'
    },

    {
      value: 'empty',
      label: 'Check empty value'
    },

    {
      value: 'all',
      label: 'AND — All conditions'
    },

    {
      value: 'any',
      label: 'OR — Any condition'
    },

    {
      value: 'not',
      label: 'NOT — Reverse condition'
    }

  ];


  /* ========================================================
     RULE ACTION TYPES
     ======================================================== */

  readonly actionKinds: {
    value: ActionKind;
    label: string;
  }[] = [

    {
      value: 'setVisible',
      label: 'Set Visibility'
    },

    {
      value: 'setRequired',
      label: 'Set Required'
    },

    {
      value: 'setDisabled',
      label: 'Set Disabled'
    },

    {
      value: 'setValue',
      label: 'Set Field Value'
    },

    {
      value: 'clearValue',
      label: 'Clear Field Value'
    },

    {
      value: 'setValidation',
      label: 'Set Validation'
    },

    {
      value: 'blockSubmission',
      label: 'Block Submission'
    }

  ];


  /* ========================================================
     FORMULA OPERATORS
     ======================================================== */

  readonly formulaOperators: {
    value: FormulaOperator;
    label: string;
  }[] = [

    {
      value: 'add',
      label: '+ Addition'
    },

    {
      value: 'subtract',
      label: '− Subtraction'
    },

    {
      value: 'multiply',
      label: '× Multiplication'
    },

    {
      value: 'divide',
      label: '÷ Division'
    }

  ];


  /* ========================================================
     RULE BRANCHES
     ======================================================== */

  readonly branches: {
    key: ActionBranch;
    label: string;
  }[] = [

    {
      key: 'then',
      label: 'THEN — Condition is true'
    },

    {
      key: 'otherwise',
      label: 'OTHERWISE — Condition is false'
    }

  ];


  /* ========================================================
     RESOLVE ACTIVE DESIGN SCOPE
     ======================================================== */

  readonly views = computed(() =>

    resolveCanvasPath(
      this.schema(),
      this.path()
    )

  );


  readonly templateViews = computed(() =>

    this.views().filter(
      view => view.reference.kind === 'template'
    )

  );


  readonly ruleScope = computed<RuleScope>(() => {

    const templates = this.templateViews();

    const current = templates[templates.length - 1];

    if (current?.reference.kind === 'template') {

      return {
        kind: 'template',
        templateId: current.reference.templateId
      };

    }

    return {
      kind: 'root'
    };

  });


  readonly scopeLabel = computed(() => {

    const scope = this.ruleScope();

    if (scope.kind === 'root') {

      return 'Root Form';

    }

    return this.schema()
      .groupTemplates[scope.templateId]?.name
      ?? 'Group Template';

  });


  readonly rules = computed<FormRule[]>(() => {

    const scope = this.ruleScope();

    return scope.kind === 'root'

      ? this.schema().rules

      : this.schema()
          .groupTemplates[scope.templateId]?.rules ?? [];

  });


  /* ========================================================
     SELECTED LOGIC NODE
     ======================================================== */

  readonly selectedLogicNode = computed<FormNode | null>(() => {

    const views = this.views();

    const current = views[views.length - 1];

    return current?.nodes.find(
      node => node.id === this.nodeId()
    ) ?? null;

  });


  /* ========================================================
     COLLECT ACCESSIBLE NODES

     Layout nodes share their owning data scope.
     Group templates have separate runtime scopes.
     ======================================================== */

  private collectNodes(
    nodes: readonly FormNode[]
  ): FormNode[] {

    const result: FormNode[] = [];

    for (const node of nodes) {

      result.push(node);

      if (node.kind === 'layout') {

        result.push(

          ...this.collectNodes(
            node.children ?? []
          )

        );

      }

    }

    return result;

  }


  /* ========================================================
     ACCESSIBLE FIELD AND NODE REFERENCES
     ======================================================== */

  readonly referenceOptions = computed<ReferenceOption[]>(() => {

    const schema = this.schema();

    const templates = this.templateViews();

    const result: ReferenceOption[] = [];


    const addScope = (

      nodes: readonly FormNode[],

      scope: FieldReference['scope'],

      label: string

    ): void => {

      for (const node of this.collectNodes(nodes)) {

        result.push({

          key: `${scope}:${node.id}`,

          scope,

          label: `${label} — ${node.label}`,

          node

        });

      }

    };


    // Root form references.

    addScope(
      schema.nodes,
      'root',
      'Root'
    );


    // Current group and parent group references.

    const current = templates[templates.length - 1];

    const parent = templates[templates.length - 2];


    if (current) {

      addScope(
        current.nodes,
        'currentGroup',
        'Current Group'
      );

    }


    if (parent) {

      addScope(
        parent.nodes,
        'parentGroup',
        'Parent Group'
      );

    }


    return result;

  });


  readonly fieldOptions = computed(() =>

    this.referenceOptions().filter(

      option => option.node.kind === 'field'

    )

  );


  readonly gridSumOptions = computed(() => this.collectNodes(this.schema().nodes).flatMap(g => {
    if(g.kind!=='group') return [];
    return this.collectNodes(this.schema().groupTemplates[g.templateId]?.nodes??[])
      .filter(n=>n.kind==='field' && ['number','currency','percentage','rating','slider','calculated'].includes(n.type))
      .map(n=>({key:`${g.id}:${n.id}`,label:`${g.label} — ${n.label}`}));
  }));
  readonly numericFieldOptions = computed(() =>

    this.fieldOptions().filter(option =>

      option.node.kind === 'field'

      && [

        'number',
        'currency',
        'percentage',

        'rating',

        'slider',

        'calculated'

      ].includes(option.node.type)

      && (

        this.target() !== 'formula'

        || option.node.id !== this.nodeId()

      )

    )

  );


  /* ========================================================
     REFERENCE HELPERS
     ======================================================== */

  private getReferenceOption(
    key: string
  ): ReferenceOption {

    const option = this.referenceOptions().find(
      item => item.key === key
    );

    if (!option) {

      throw new Error(
        'Select an accessible field or element.'
      );

    }

    return option;

  }


  private fieldReference(
    key: string
  ): FieldReference {

    const option = this.getReferenceOption(key);

    if (option.node.kind !== 'field') {

      throw new Error(
        'The reference must point to a field.'
      );

    }

    return {

      scope: option.scope,

      fieldId: option.node.id

    };

  }


  private nodeReference(
    key: string
  ): NodeReference {

    const option = this.getReferenceOption(key);

    return {

      scope: option.scope,

      nodeId: option.node.id

    };

  }


  private fieldReferenceKey(
    reference: FieldReference
  ): string {

    return `${reference.scope}:${reference.fieldId}`;

  }


  private nodeReferenceKey(
    reference: NodeReference
  ): string {

    return `${reference.scope}:${reference.nodeId}`;

  }


  getReferencedField(
    key: string
  ): FormField | null {

    const option = this.referenceOptions().find(
      item => item.key === key
    );

    return option?.node.kind === 'field'

      ? option.node

      : null;

  }


  /* ========================================================
     EDITOR INITIALIZATION
     ======================================================== */

  constructor() {

    effect(() => {

      const target = this.target();

      const node = this.selectedLogicNode();


      // Reinitialize when schema or editing scope changes.

      this.schema();

      this.ruleScope();


      this.ruleDraft.set(null);

      this.conditionDraft.set(null);

      this.formulaDraft.set(null);

      this.error.set(null);
      if (target === 'rules' && this.standaloneEditor()) {
        const initial = this.initialRule();
        if (initial) { this.editRule(initial, true); } else { this.createRule(); }
      }

      /* ==================================================
         FORMULA CONFIGURATION MODE
         ================================================== */

      if (target === 'formula') {

        if (
          node?.kind !== 'field'
          || node.type !== 'calculated'
        ) {

          this.error.set(
            'Select a calculated field first.'
          );

          return;

        }

        this.formulaDraft.set(

          node.config.expression

            ? this.readFormula(
                node.config.expression
              )

            : this.newFormula()

        );

      }


      /* ==================================================
         CONDITIONAL GROUP CONFIGURATION MODE
         ================================================== */

      if (target === 'groupCondition') {

        if (node?.kind !== 'group') {

          this.error.set(
            'Select a reusable group first.'
          );

          return;

        }

        this.conditionDraft.set(

          node.generation.kind === 'conditional'

            ? this.readCondition(
                node.generation.when
              )

            : this.newCondition()

        );

      }

    });

  }


  /* ========================================================
     CREATE CONDITION DRAFT
     ======================================================== */

  private newCondition(
    kind: ConditionKind = 'comparison'
  ): ConditionDraft {

    return {

      kind,

      fieldKey: '',

      operator: 'equals',

      operandKind: 'literal',

      operandValue: 'true',

      operandFieldKey: '',

      negate: false,

      children:

        kind === 'all' || kind === 'any'

          ? [
              this.newCondition(),
              this.newCondition()
            ]

          : kind === 'not'

            ? [
                this.newCondition()
              ]

            : []

    };

  }


  /* ========================================================
     CREATE ACTION DRAFT
     ======================================================== */

  private newAction(
    kind: ActionKind = 'setVisible'
  ): ActionDraft {

    return {

      id: crypto.randomUUID(),

      kind,

      targetKey: '',

      value:

        kind === 'setValue'
        || kind === 'setValidation'

          ? 'null'

          : 'true',

      validationKey: '',

      message: ''

    };

  }


  /* ========================================================
     CREATE FORMULA DRAFT
     ======================================================== */

  private newFormula(
    kind: FormulaDraft['kind'] = 'constant'
  ): FormulaDraft {

    return {

      kind,

      value: '0',

      fieldKey: '',

      operator: 'add',

      children:

        kind === 'binary'

          ? [
              this.newFormula(),
              this.newFormula()
            ]

          : []

    };

  }


  /* ========================================================
     CREATE NEW RULE
     ======================================================== */

  createRule(): void {

    if (this.disabled()) {

      return;

    }

    this.error.set(null);


    this.ruleDraft.set({

      id: crypto.randomUUID(),

      name: 'New Rule',

      priority: 0,

      condition: this.newCondition(),

      then: [
        this.newAction()
      ],

      otherwise: []

    });

  }


  /* ========================================================
     EDIT EXISTING RULE
     ======================================================== */

  editRule(
    rule: FormRule,
    readOnlyInitialization = false
  ): void {

    if (this.disabled() && !readOnlyInitialization) {

      return;

    }

    try {

      this.ruleDraft.set({

        id: rule.id,

        name: rule.name,

        priority: rule.priority,

        condition: this.readCondition(
          rule.when
        ),

        then: rule.then.map(
          action => this.readAction(action)
        ),

        otherwise: (rule.otherwise ?? []).map(
          action => this.readAction(action)
        )

      });

      this.error.set(null);

    } catch (error) {

      this.handleError(error);

    }

  }


  /* ========================================================
     CANCEL RULE EDITING
     ======================================================== */

  cancelRule(): void {

    if (this.standaloneEditor()) {
      const initial = this.initialRule();
      if (initial) this.editRule(initial, true);
      else this.createRule();
      return;
    }
    this.ruleDraft.set(null);

    this.error.set(null);

  }


  /* ========================================================
     UPDATE RULE INFORMATION
     ======================================================== */

  patchRule(
    patch: Partial<Pick<RuleDraft, 'name' | 'priority'>>
  ): void {

    this.changeRule(draft => {

      Object.assign(
        draft,
        patch
      );

    });

  }


  /* ========================================================
     IMMUTABLE RULE DRAFT UPDATE
     ======================================================== */

  private changeRule(
    update: (draft: RuleDraft) => void
  ): void {

    if (this.disabled()) {

      return;

    }

    const current = this.ruleDraft();

    if (!current) {

      return;

    }


    const draft = structuredClone(current);

    update(draft);

    this.ruleDraft.set(draft);

    this.error.set(null);

  }


  /* ========================================================
     DELETE RULE REQUEST
     ======================================================== */

  requestDeleteRule(
    ruleId: string
  ): void {

    if (

      this.disabled()

      || !this.rules().some(
        rule => rule.id === ruleId
      )

    ) {

      return;

    }


    this.actionRequested.emit({

      kind: 'removeRule',

      scope: this.ruleScope(),

      ruleId

    });


    if (this.ruleDraft()?.id === ruleId) {

      this.cancelRule();

    }

  }


  /* ========================================================
     ACTIVE CONDITION
     ======================================================== */

  readonly activeCondition = computed(() =>

    this.target() === 'groupCondition'

      ? this.conditionDraft()

      : this.ruleDraft()?.condition ?? null

  );


  /* ========================================================
     UPDATE NESTED CONDITION
     ======================================================== */

  private updateConditionAt(

    path: readonly number[],

    update: (node: ConditionDraft) => void

  ): void {

    if (this.disabled()) {

      return;

    }

    const current = this.activeCondition();

    if (!current) {

      return;

    }


    const root = structuredClone(current);

    let node = root;


    for (const index of path) {

      if (!node.children[index]) {

        return;

      }

      node = node.children[index];

    }


    update(node);


    if (this.target() === 'groupCondition') {

      this.conditionDraft.set(root);

    } else {

      this.changeRule(draft => {

        draft.condition = root;

      });

    }


    this.error.set(null);

  }


  /* ========================================================
     CHANGE CONDITION TYPE
     ======================================================== */

  setConditionKind(

    path: readonly number[],

    kind: string

  ): void {

    const option = this.conditionKinds.find(
      item => item.value === kind
    );

    if (!option) {

      return;

    }


    if (

      path.length >= 8

      && [

        'all',

        'any',

        'not'

      ].includes(option.value)

    ) {

      return;

    }


    this.updateConditionAt(path, node => {

      Object.assign(

        node,

        this.newCondition(option.value)

      );

    });

  }


  /* ========================================================
     PATCH CONDITION
     ======================================================== */

  patchCondition(

    path: readonly number[],

    patch: Partial<
      Omit<
        ConditionDraft,
        'kind' | 'children'
      >
    >

  ): void {

    this.updateConditionAt(path, node => {

      Object.assign(node, patch);

    });

  }


  /* ========================================================
     CHANGE COMPARISON OPERATOR
     ======================================================== */

  setConditionOperator(

    path: readonly number[],

    value: string

  ): void {

    const option = this.comparisonOperators.find(
      item => item.value === value
    );

    if (option) {

      this.patchCondition(path, {

        operator: option.value

      });

    }

  }


  /* ========================================================
     ADD NESTED CONDITION
     ======================================================== */

  addCondition(
    path: readonly number[]
  ): void {

    this.updateConditionAt(path, node => {

      if (

        (

          node.kind === 'all'

          || node.kind === 'any'

        )

        && path.length < 8

        && node.children.length < 20

      ) {

        node.children.push(

          this.newCondition()

        );

      }

    });

  }


  /* ========================================================
     REMOVE NESTED CONDITION
     ======================================================== */

  removeCondition(

    parentPath: readonly number[],

    index: number

  ): void {

    this.updateConditionAt(parentPath, node => {

      if (

        (

          node.kind === 'all'

          || node.kind === 'any'

        )

        && node.children.length > 1

        && index >= 0

        && index < node.children.length

      ) {

        node.children.splice(index, 1);

      }

    });

  }


  /* ========================================================
     ADD RULE ACTION
     ======================================================== */

  addAction(
    branch: ActionBranch
  ): void {

    this.changeRule(draft => {

      if (draft[branch].length < 30) {

        draft[branch].push(

          this.newAction()

        );

      }

    });

  }


  /* ========================================================
     REMOVE RULE ACTION
     ======================================================== */

  removeAction(

    branch: ActionBranch,

    index: number

  ): void {

    this.changeRule(draft => {

      if (
        index >= 0
        && index < draft[branch].length
      ) {

        draft[branch].splice(index, 1);

      }

    });

  }


  /* ========================================================
     PATCH RULE ACTION
     ======================================================== */

  patchAction(

    branch: ActionBranch,

    index: number,

    patch: Partial<
      Omit<ActionDraft, 'id' | 'kind'>
    >

  ): void {

    this.changeRule(draft => {

      const action = draft[branch][index];

      if (action) {

        Object.assign(
          action,
          patch
        );

      }

    });

  }


  /* ========================================================
     CHANGE ACTION TYPE
     ======================================================== */

  setActionKind(

    branch: ActionBranch,

    index: number,

    kind: string

  ): void {

    const option = this.actionKinds.find(
      item => item.value === kind
    );

    if (!option) {

      return;

    }


    this.changeRule(draft => {

      const previous = draft[branch][index];

      if (previous) {

        draft[branch][index] = {

          ...this.newAction(option.value),

          id: previous.id

        };

      }

    });

  }


  /* ========================================================
     SELECT ACTION TARGET
     ======================================================== */

  setActionTarget(

    branch: ActionBranch,

    index: number,

    key: string

  ): void {

    this.patchAction(branch, index, {

      targetKey: key,

      validationKey: ''

    });

  }


  /* ========================================================
     GET SUPPORTED ACTION TARGETS
     ======================================================== */

  getActionTargets(
    action: ActionDraft
  ): ReferenceOption[] {

    if (action.kind === 'setVisible') {

      return this.referenceOptions();

    }


    return this.fieldOptions().filter(option => {

      const field = option.node;

      if (field.kind !== 'field') {

        return false;

      }


      if (

        action.kind === 'setValue'

        || action.kind === 'clearValue'

      ) {

        return field.type !== 'calculated';

      }


      if (action.kind === 'setRequired') {

        return FIELD_REGISTRY[field.type]
          .supportedValidations
          .some(
            (            key: string) => key === 'required'
          );

      }


      return true;

    });

  }


  /* ========================================================
     SUPPORTED VALIDATION KEYS
     ======================================================== */

  getValidationKeys(
    action: ActionDraft
  ): readonly ValidationKey[] {

    const field = this.getReferencedField(
      action.targetKey
    );

    return field

      ? FIELD_REGISTRY[field.type].supportedValidations

      : [];

  }


  /* ========================================================
     BOOLEAN ACTION CHECK
     ======================================================== */

  isBooleanAction(
    kind: ActionKind
  ): boolean {

    return [

      'setVisible',

      'setRequired',

      'setDisabled'

    ].includes(kind);

  }


  /* ========================================================
     UPDATE NESTED FORMULA EXPRESSION

     Formula trees contain structured expressions.
     No eval() or arbitrary JavaScript is used.
     ======================================================== */

  private updateFormulaAt(

    path: readonly number[],

    update: (node: FormulaDraft) => void

  ): void {

    if (this.disabled()) {

      return;

    }

    const current = this.formulaDraft();

    if (!current) {

      return;

    }


    const root = structuredClone(current);

    let node = root;


    for (const index of path) {

      if (!node.children[index]) {

        return;

      }

      node = node.children[index];

    }


    update(node);

    this.formulaDraft.set(root);

    this.error.set(null);

  }


  /* ========================================================
     CHANGE FORMULA EXPRESSION TYPE
     ======================================================== */

  setFormulaKind(

    path: readonly number[],

    kind: string

  ): void {

    if (

      kind !== 'constant'

      && kind !== 'field'

      && kind !== 'binary'
      && kind !== 'sum'

    ) {

      return;

    }


    if (

      kind === 'binary'

      && path.length >= 8

    ) {

      return;

    }


    this.updateFormulaAt(path, node => {

      Object.assign(

        node,

        this.newFormula(kind)

      );

    });

  }


  /* ========================================================
     PATCH FORMULA EXPRESSION
     ======================================================== */

  patchFormula(

    path: readonly number[],

    patch: Partial<
      Pick<
        FormulaDraft,
        'value' | 'fieldKey'
      >
    >

  ): void {

    this.updateFormulaAt(path, node => {

      Object.assign(
        node,
        patch
      );

    });

  }


  /* ========================================================
     CHANGE FORMULA OPERATOR
     ======================================================== */

  setFormulaOperator(

    path: readonly number[],

    value: string

  ): void {

    const option = this.formulaOperators.find(
      item => item.value === value
    );

    if (option) {

      this.updateFormulaAt(path, node => {

        node.operator = option.value;

      });

    }

  }


  /* ========================================================
     JSON VALUE PARSER
     ======================================================== */

  private parseJson(
    raw: string
  ): JsonValue {

    if (!raw.trim()) {

      throw new Error(
        'Enter a JSON value.'
      );

    }


    try {

      return JSON.parse(raw) as JsonValue;

    } catch {

      throw new Error(

        'Invalid JSON. Use quotes for text, '
        + 'or enter a number, true, false or null.'

      );

    }

  }


  /* ========================================================
     BOOLEAN VALUE PARSER
     ======================================================== */

  private parseBoolean(
    raw: string
  ): boolean {

    if (

      raw !== 'true'

      && raw !== 'false'

    ) {

      throw new Error(
        'Select true or false.'
      );

    }

    return raw === 'true';

  }


  /* ========================================================
     JSON DISPLAY HELPER
     ======================================================== */

  private jsonText(
    value: JsonValue
  ): string {

    return JSON.stringify(value);

  }


  /* ========================================================
     BUILD CONDITION

     Convert editor draft into actual schema RuleCondition.
     ======================================================== */

  private buildCondition(

    draft: ConditionDraft,

    depth = 0

  ): RuleCondition {

    if (depth > 8) {

      throw new Error(
        'Maximum condition nesting depth exceeded.'
      );

    }


    switch (draft.kind) {


      /* ==================================================
         COMPARISON CONDITION
         ================================================== */

      case 'comparison': {

        const operand: RuleOperand =

          draft.operandKind === 'literal'

            ? {

                kind: 'literal',

                value: this.parseJson(
                  draft.operandValue
                )

              }

            : {

                kind: 'field',

                reference: this.fieldReference(
                  draft.operandFieldKey
                )

              };


        return {

          kind: 'comparison',

          field: this.fieldReference(
            draft.fieldKey
          ),

          operator: draft.operator,

          operand

        };

      }


      /* ==================================================
         EMPTY CONDITION
         ================================================== */

      case 'empty':

        return {

          kind: 'empty',

          field: this.fieldReference(
            draft.fieldKey
          ),

          negate: draft.negate

        };


      /* ==================================================
         AND / OR CONDITIONS
         ================================================== */

      case 'all':
      case 'any':

        if (draft.children.length === 0) {

          throw new Error(
            'Add at least one child condition.'
          );

        }

        return {

          kind: draft.kind,

          conditions: draft.children.map(

            child => this.buildCondition(
              child,
              depth + 1
            )

          )

        };


      /* ==================================================
         NOT CONDITION
         ================================================== */

      case 'not':

        if (draft.children.length !== 1) {

          throw new Error(
            'NOT requires one child condition.'
          );

        }

        return {

          kind: 'not',

          condition: this.buildCondition(

            draft.children[0],

            depth + 1

          )

        };

    }

  }


  /* ========================================================
     READ EXISTING CONDITION

     Convert schema RuleCondition into editor draft.
     ======================================================== */

  private readCondition(
    condition: RuleCondition
  ): ConditionDraft {

    const draft = this.newCondition(
      condition.kind
    );


    switch (condition.kind) {


      case 'comparison':

        draft.fieldKey = this.fieldReferenceKey(
          condition.field
        );

        draft.operator = condition.operator;

        draft.operandKind = condition.operand.kind;


        if (condition.operand.kind === 'literal') {

          draft.operandValue = this.jsonText(
            condition.operand.value
          );

        } else {

          draft.operandFieldKey = this.fieldReferenceKey(
            condition.operand.reference
          );

        }

        break;


      case 'empty':

        draft.fieldKey = this.fieldReferenceKey(
          condition.field
        );

        draft.negate = condition.negate ?? false;

        break;


      case 'all':
      case 'any':

        draft.children = condition.conditions.map(

          child => this.readCondition(child)

        );

        break;


      case 'not':

        draft.children = [

          this.readCondition(
            condition.condition
          )

        ];

        break;

    }


    return draft;

  }


  /* ========================================================
     VALIDATE DYNAMIC VALIDATION VALUE

     Ensures that the supplied value matches the selected
     validation type before constructing a RuleAction.
     ======================================================== */

  private validateValidationValue(

    key: ValidationKey,

    value: JsonValue

  ): void {


    // Null removes the effective validation.

    if (value === null) {

      return;

    }


    /* ======================================================
       BOOLEAN VALIDATIONS
       ====================================================== */

    if (

      key === 'required'

      || key === 'mustBeTrue'

    ) {

      if (typeof value !== 'boolean') {

        throw new Error(
          `${key} requires a boolean value.`
        );

      }

      return;

    }


    /* ======================================================
       EMAIL VALIDATION
       ====================================================== */

    if (key === 'email') {

      if (value !== true) {

        throw new Error(
          'Email validation requires true or null.'
        );

      }

      return;

    }


    /* ======================================================
       MIME TYPE VALIDATION
       ====================================================== */

    if (key === 'allowedMimeTypes') {

      if (

        !Array.isArray(value)

        || !value.every(
          item => typeof item === 'string'
        )

      ) {

        throw new Error(
          'MIME types must be an array of strings.'
        );

      }

      return;

    }


    /* ======================================================
       INTEGER VALIDATIONS
       ====================================================== */

    if (

      [

        'minLength',

        'maxLength',

        'minSelections',

        'maxSelections',

        'minFileSizeBytes',

        'maxFileSizeBytes',

        'minFiles',

        'maxFiles'

      ].includes(key)

    ) {

      if (

        typeof value !== 'number'

        || !Number.isInteger(value)

        || value < 0

      ) {

        throw new Error(
          `${key} requires a non-negative integer.`
        );

      }

      return;

    }


    /* ======================================================
       NUMERIC VALIDATIONS
       ====================================================== */

    if (

      key === 'min'

      || key === 'max'

    ) {

      if (

        typeof value !== 'number'

        || !Number.isFinite(value)

      ) {

        throw new Error(
          `${key} requires a number.`
        );

      }

      return;

    }


    /* ======================================================
       STRING-BASED VALIDATIONS
       ====================================================== */

    if (typeof value !== 'string') {

      throw new Error(
        `${key} requires a string value.`
      );

    }


    /* ======================================================
       DECIMAL CURRENCY VALIDATIONS
       ====================================================== */

    if (

      (

        key === 'minAmount'

        || key === 'maxAmount'

      )

      && !/^-?\d+(\.\d+)?$/.test(value)

    ) {

      throw new Error(
        'Enter a decimal amount as a JSON string.'
      );

    }


    /* ======================================================
       REGULAR EXPRESSION VALIDATION
       ====================================================== */

    if (key === 'pattern') {

      try {

        // Checks syntax without executing the expression.

        new RegExp(value);

      } catch {

        throw new Error(
          'Invalid regular expression.'
        );

      }

    }


    /* ======================================================
       DATE VALIDATIONS
       ====================================================== */

    if (

      (

        key === 'minDate'

        || key === 'maxDate'

      )

      && !/^\d{4}-\d{2}-\d{2}$/.test(value)

    ) {

      throw new Error(
        'Use YYYY-MM-DD for date limits.'
      );

    }


    /* ======================================================
       TIME VALIDATIONS
       ====================================================== */

    if (

      (

        key === 'minTime'

        || key === 'maxTime'

      )

      && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)

    ) {

      throw new Error(
        'Use HH:mm for time limits.'
      );

    }

  }


  /* ========================================================
     BUILD RULE ACTION

     Converts an editor ActionDraft into the actual
     RuleAction supported by our schema model.
     ======================================================== */

  private buildAction(
    draft: ActionDraft
  ): RuleAction {

    switch (draft.kind) {


      /* ==================================================
         SET VISIBILITY
         ================================================== */

      case 'setVisible':

        return {

          kind: 'setVisible',

          target: this.nodeReference(
            draft.targetKey
          ),

          value: this.parseBoolean(
            draft.value
          )

        };


      /* ==================================================
         SET REQUIRED
         ================================================== */

      case 'setRequired': {

        const field = this.getReferencedField(
          draft.targetKey
        );


        if (

          !field

          || !FIELD_REGISTRY[field.type]
            .supportedValidations
            .some(
              (              key: string) => key === 'required'
            )

        ) {

          throw new Error(

            'The field does not support required validation.'

          );

        }


        return {

          kind: 'setRequired',

          target: this.fieldReference(
            draft.targetKey
          ),

          value: this.parseBoolean(
            draft.value
          )

        };

      }


      /* ==================================================
         SET DISABLED
         ================================================== */

      case 'setDisabled':

        return {

          kind: 'setDisabled',

          target: this.fieldReference(
            draft.targetKey
          ),

          value: this.parseBoolean(
            draft.value
          )

        };


      /* ==================================================
         SET FIELD VALUE
         ================================================== */

      case 'setValue': {

        const field = this.getReferencedField(
          draft.targetKey
        );

        const value = this.parseJson(
          draft.value
        );


        if (

          !field

          || field.type === 'calculated'

        ) {

          throw new Error(
            'Select a non-calculated target field.'
          );

        }


        if (

          !this.formEngine.isValidFieldValue(
            field.type,
            value
          )

        ) {

          throw new Error(

            `The supplied value does not match ${field.label}.`

          );

        }


        return {

          kind: 'setValue',

          target: this.fieldReference(
            draft.targetKey
          ),

          value

        };

      }


      /* ==================================================
         CLEAR FIELD VALUE
         ================================================== */

      case 'clearValue': {

        const field = this.getReferencedField(
          draft.targetKey
        );


        if (

          !field

          || field.type === 'calculated'

        ) {

          throw new Error(
            'Select a non-calculated target field.'
          );

        }


        return {

          kind: 'clearValue',

          target: this.fieldReference(
            draft.targetKey
          )

        };

      }


      /* ==================================================
         SET VALIDATION

         CORRECTED:
         The schema property is "validation", not "key".
         ================================================== */

      case 'setValidation': {

        const key = this.getValidationKeys(draft).find(

          item => item === draft.validationKey

        );


        if (!key) {

          throw new Error(
            'Select a supported validation.'
          );

        }


        const value = this.parseJson(
          draft.value
        );


        this.validateValidationValue(
          key,
          value
        );


        // Runtime validation above verifies key/value
        // compatibility before constructing the action.

        return {

          kind: 'setValidation',

          target: this.fieldReference(
            draft.targetKey
          ),

          validation: key,

          value,
          ...(draft.message.trim() && value !== null ? {message:draft.message.trim()} : {})

        } as RuleAction;

      }


      /* ==================================================
         BLOCK SUBMISSION
         ================================================== */

      case 'blockSubmission':

        if (!draft.message.trim()) {

          throw new Error(

            'Enter a submission blocking message.'

          );

        }

        return {

          kind: 'blockSubmission',

          message: draft.message.trim()

        };

    }

  }


  /* ========================================================
     READ EXISTING RULE ACTION

     Converts an existing schema RuleAction back into
     its editable ActionDraft representation.
     ======================================================== */

  private readAction(
    action: RuleAction
  ): ActionDraft {

    const draft = this.newAction(
      action.kind
    );


    switch (action.kind) {


      case 'setVisible':

        draft.targetKey = this.nodeReferenceKey(
          action.target
        );

        draft.value = String(
          action.value
        );

        break;


      case 'setRequired':
      case 'setDisabled':

        draft.targetKey = this.fieldReferenceKey(
          action.target
        );

        draft.value = String(
          action.value
        );

        break;


      case 'setValue':

        draft.targetKey = this.fieldReferenceKey(
          action.target
        );

        draft.value = this.jsonText(
          action.value
        );

        break;


      case 'clearValue':

        draft.targetKey = this.fieldReferenceKey(
          action.target
        );

        break;


      /* ==================================================
         CORRECTED VALIDATION ACTION

         Read action.validation instead of action.key.
         ================================================== */

      case 'setValidation':

        draft.targetKey = this.fieldReferenceKey(
          action.target
        );

        draft.validationKey = action.validation;
        draft.message = action.message ?? '';

        draft.value = this.jsonText(
          action.value
        );

        break;


      case 'blockSubmission':

        draft.message = action.message;

        break;

    }


    return draft;

  }


  /* ========================================================
     BUILD FORMULA EXPRESSION
     ======================================================== */

  private buildFormula(

    draft: FormulaDraft,

    depth = 0

  ): FormulaExpression {

    if (depth > 8) {

      throw new Error(
        'Maximum formula nesting depth exceeded.'
      );

    }


    switch (draft.kind) {
      case 'sum': {
        if(!this.gridSumOptions().some(o=>o.key===draft.fieldKey)) throw new Error('Select a numeric grid column.');
        const [groupId,fieldId]=draft.fieldKey.split(':');
        return {kind:'sum',groupId,fieldId};
      }

      /* ==================================================
         NUMERIC CONSTANT
         ================================================== */

      case 'constant': {

        const value = Number(
          draft.value
        );


        if (

          !draft.value.trim()

          || !Number.isFinite(value)

        ) {

          throw new Error(
            'Enter a valid numeric constant.'
          );

        }


        return {

          kind: 'constant',

          value

        };

      }


      /* ==================================================
         FIELD REFERENCE
         ================================================== */

      case 'field':

        if (

          !this.numericFieldOptions().some(

            option => option.key === draft.fieldKey

          )

        ) {

          throw new Error(
            'Select an accessible numeric field.'
          );

        }

        return {

          kind: 'field',

          reference: this.fieldReference(
            draft.fieldKey
          )

        };


      /* ==================================================
         BINARY ARITHMETIC EXPRESSION
         ================================================== */

      case 'binary': {

        if (draft.children.length !== 2) {

          throw new Error(
            'An operation requires two operands.'
          );

        }


        const left = this.buildFormula(

          draft.children[0],

          depth + 1

        );


        const right = this.buildFormula(

          draft.children[1],

          depth + 1

        );


        if (

          draft.operator === 'divide'

          && right.kind === 'constant'

          && right.value === 0

        ) {

          throw new Error(
            'Division by zero is not allowed.'
          );

        }


        return {

          kind: 'binary',

          operator: draft.operator,

          left,

          right

        };

      }

    }

  }


  /* ========================================================
     READ EXISTING FORMULA EXPRESSION
     ======================================================== */

  private readFormula(
    expression: FormulaExpression
  ): FormulaDraft {

    const draft = this.newFormula(
      expression.kind
    );


    switch (expression.kind) {
      case 'sum': draft.fieldKey=`${expression.groupId}:${expression.fieldId}`; break;
      case 'constant':

        draft.value = String(
          expression.value
        );

        break;


      case 'field':

        draft.fieldKey = this.fieldReferenceKey(
          expression.reference
        );

        break;


      case 'binary':

        draft.operator = expression.operator;

        draft.children = [

          this.readFormula(
            expression.left
          ),

          this.readFormula(
            expression.right
          )

        ];

        break;

    }


    return draft;

  }


  /* ========================================================
     APPLY RULE

     Validates the local draft and emits a complete
     FormRule to the parent FormBuilder.
     ======================================================== */

  applyRule(): void {

    if (this.disabled()) {

      return;

    }


    const draft = this.ruleDraft();

    if (!draft) {

      return;

    }


    try {


      /* ==================================================
         VALIDATE RULE NAME
         ================================================== */

      if (!draft.name.trim()) {

        throw new Error(
          'Enter a rule name.'
        );

      }


      /* ==================================================
         VALIDATE PRIORITY
         ================================================== */

      if (!Number.isSafeInteger(draft.priority)) {

        throw new Error(
          'Priority must be a whole number.'
        );

      }


      /* ==================================================
         VALIDATE THEN ACTIONS
         ================================================== */

      if (draft.then.length === 0) {

        throw new Error(
          'Add at least one THEN action.'
        );

      }


      /* ==================================================
         CONSTRUCT COMPLETE FORM RULE
         ================================================== */

      const rule: FormRule = {

        id: draft.id,

        name: draft.name.trim(),

        priority: draft.priority,

        when: this.buildCondition(
          draft.condition
        ),

        then: draft.then.map(

          action => this.buildAction(action)

        ),

        ...(draft.otherwise.length > 0

          ? {

              otherwise: draft.otherwise.map(

                action => this.buildAction(action)

              )

            }

          : {})

      };


      this.error.set(null);


      /* ==================================================
         EMIT RULE TO FORM BUILDER
         ================================================== */

      this.actionRequested.emit({

        kind: 'upsertRule',

        scope: this.ruleScope(),

        rule

      });


    } catch (error) {

      this.handleError(error);

    }

  }


  /* ========================================================
     APPLY CONDITIONAL GROUP GENERATION
     ======================================================== */

  applyGroupCondition(): void {

    if (this.disabled()) {

      return;

    }


    const node = this.selectedLogicNode();

    const draft = this.conditionDraft();


    if (

      node?.kind !== 'group'

      || !draft

    ) {

      return;

    }


    try {

      const condition = this.buildCondition(
        draft
      );

      this.error.set(null);


      this.actionRequested.emit({

        kind: 'updateGroupCondition',

        nodeId: node.id,

        condition

      });


    } catch (error) {

      this.handleError(error);

    }

  }


  /* ========================================================
     APPLY CALCULATED FORMULA
     ======================================================== */

  applyFormula(): void {

    if (this.disabled()) {

      return;

    }


    const node = this.selectedLogicNode();

    const draft = this.formulaDraft();


    if (

      node?.kind !== 'field'

      || node.type !== 'calculated'

      || !draft

    ) {

      return;

    }


    try {

      const expression = this.buildFormula(
        draft
      );

      this.error.set(null);


      this.actionRequested.emit({

        kind: 'updateFormula',

        nodeId: node.id,

        expression

      });


    } catch (error) {

      this.handleError(error);

    }

  }


  /* ========================================================
     CLEAR CALCULATED FORMULA
     ======================================================== */

  clearFormula(): void {

    const node = this.selectedLogicNode();


    if (

      this.disabled()

      || node?.kind !== 'field'

      || node.type !== 'calculated'

    ) {

      return;

    }


    this.error.set(null);


    this.actionRequested.emit({

      kind: 'updateFormula',

      nodeId: node.id,

      expression: null

    });

  }


  /* ========================================================
     ACTION DISPLAY LABEL
     ======================================================== */

  getActionLabel(
    kind: ActionKind
  ): string {

    return this.actionKinds.find(

      item => item.value === kind

    )?.label ?? kind;

  }


  /* ========================================================
     BUILDER TITLE
     ======================================================== */

  getTitle(): string {

    switch (this.target()) {

      case 'formula':

        return 'Formula Builder';


      case 'groupCondition':

        return 'Group Generation Condition';


      default:

        return 'Rule Builder';

    }

  }


  /* ========================================================
     ERROR HANDLING
     ======================================================== */

  private handleError(
    error: unknown
  ): void {

    this.error.set(

      error instanceof Error

        ? error.message

        : 'Unable to prepare the logic configuration.'

    );

  }

}
