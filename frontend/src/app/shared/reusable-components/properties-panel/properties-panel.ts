
import {
  Component,
  computed,
  inject,
  input,
  output,
  signal
} from '@angular/core';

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
  GroupNode,
  GroupGeneration,
  FieldReference,
  FieldOption,
  OptionSource,
  ValidationValueMap
} from '../../../core/models/dynamic-form-schema.model';

import {
  ROOT_CANVAS,
  resolveCanvasPath
} from '../form-canvas/form-canvas';

import type {
  CanvasContainerRef
} from '../form-canvas/form-canvas';


/* ==========================================================
   PROPERTIES PANEL TYPES
   ========================================================== */

type PropertiesTab = 'node' | 'form';

type ValidationKey = keyof ValidationValueMap;

/* ==========================================================
   PARENT COMMUNICATION CONTRACT
   ========================================================== */

export type PropertiesAction =

  | {
      kind: 'updateNode';
      nodeId: string;
      node: FormNode;
    }

  | {
      kind: 'updateMetadata';
      patch: Partial<FormSchema['metadata']>;
    }

  | {
      kind: 'updateSettings';
      patch: Partial<FormSchema['settings']>;
    }

  | {
      kind: 'renameTemplate';
      templateId: string;
      name: string;
    };


interface ReferenceOption {

  key: string;

  label: string;

  reference: FieldReference;

}


/* ==========================================================
   VALIDATION CONFIGURATION
   ========================================================== */

const BOOLEAN_VALIDATIONS = new Set<string>([
  'required',
  'mustBeTrue',
  'email'
]);


const INTEGER_VALIDATIONS = new Set<string>([
  'minLength',
  'maxLength',
  'minSelections',
  'maxSelections',
  'minFiles',
  'maxFiles',
  'maxFileSizeBytes'
]);


const NUMBER_VALIDATIONS = new Set<string>([
  ...INTEGER_VALIDATIONS,
  'min',
  'max'
]);


const NUMBER_CONFIGS = new Set<string>([
  'rows',
  'step',
  'precision'
]);


/* ==========================================================
   HUMAN-READABLE PROPERTY LABELS
   ========================================================== */

const PROPERTY_LABELS: Record<string, string> = {

  placeholder: 'Placeholder',

  rows: 'Textarea Rows',

  step: 'Step Size',

  precision: 'Decimal Precision',

  currencyCode: 'Currency Code',

  multiple: 'Allow Multiple Files',

  source: 'Option Source',

  expression: 'Formula Expression',

  required: 'Required',

  mustBeTrue: 'Must Be Checked',

  email: 'Validate Email Format',

  minLength: 'Minimum Length',

  maxLength: 'Maximum Length',

  min: 'Minimum Value',

  max: 'Maximum Value',

  pattern: 'Regular Expression',

  minSelections: 'Minimum Selections',

  maxSelections: 'Maximum Selections',

  minFiles: 'Minimum Files',

  maxFiles: 'Maximum Files',

  maxFileSizeBytes: 'Maximum File Size (Bytes)',

  allowedMimeTypes: 'Allowed MIME Types',

  minAmount: 'Minimum Amount',

  maxAmount: 'Maximum Amount',

  minDate: 'Earliest Date',

  maxDate: 'Latest Date',

  minTime: 'Earliest Time',

  maxTime: 'Latest Time'

};


/* ==========================================================
   COMPONENT
   ========================================================== */

@Component({

  selector: 'app-properties-panel',

  standalone: true,

  imports: [],

  templateUrl: './properties-panel.html',

  host: {

    class: 'block w-full min-w-0'

  }

})
export class PropertiesPanel {


  private readonly formEngine = inject(
    DynamicFormEngineService
  );


  /* ========================================================
     COMPONENT INPUTS
     ======================================================== */

  readonly schema = input.required<FormSchema>();

  readonly selectedNode = input<FormNode | null>(null);

  readonly path = input<readonly CanvasContainerRef[]>([
    ROOT_CANVAS
  ]);

  readonly disabled = input(false);


  /* ========================================================
     COMPONENT OUTPUT
     ======================================================== */

  readonly actionRequested = output<PropertiesAction>();


  /* ========================================================
     LOCAL UI STATE
     ======================================================== */

  readonly activeTab = signal<PropertiesTab>('node');

  private readonly localError = signal<{
    nodeId: string | null;
    message: string;
  } | null>(null);


  readonly error = computed(() => {

    const error = this.localError();

    const nodeId = this.selectedNode()?.id ?? null;

    return error?.nodeId === nodeId
      ? error.message
      : null;

  });


  readonly columnOptions = [
    1, 2, 3, 4, 5, 6,
    7, 8, 9, 10, 11, 12
  ];


  readonly generationModes: {
    value: GroupGeneration['kind'];
    label: string;
    description: string;
  }[] = [

    {
      value: 'single',
      label: 'Single Instance',
      description: 'Always generate one group instance.'
    },

    {
      value: 'manual',
      label: 'Manual',
      description: 'Allow users to add or remove instances.'
    },

    {
      value: 'count',
      label: 'Count Driven',
      description: 'Generate instances from a numeric field.'
    },

  ];


  /* ========================================================
     SELECTED FIELD
     ======================================================== */

  readonly selectedField = computed<FormField | null>(() => {

    const node = this.selectedNode();

    return node?.kind === 'field' ? node : null;

  });


  /* ========================================================
     REGISTRY-DRIVEN CONFIGURATION
     ======================================================== */

  readonly configKeys = computed<readonly string[]>(() => {

    const field = this.selectedField();

    return field
      ? FIELD_REGISTRY[field.type].supportedConfigKeys
      : [];

  });


  readonly validationKeys = computed<readonly ValidationKey[]>(() => {

    const field = this.selectedField();

    return field
      ? FIELD_REGISTRY[field.type].supportedValidations
      : [];

  });


  /* ========================================================
     COMMON ACTION EMITTER
     ======================================================== */

  private emitAction(action: PropertiesAction): void {

    if (this.disabled()) {
      return;
    }

    this.localError.set(null);

    this.actionRequested.emit(action);

  }


  private fail(message: string): void {

    this.localError.set({

      nodeId: this.selectedNode()?.id ?? null,

      message

    });

  }


  clearError(): void {

    this.localError.set(null);

  }


  /* ========================================================
     IMMUTABLE NODE UPDATE

     Clone only the selected node and emit its replacement.
     The parent owns schema history and dependency checks.
     ======================================================== */

  private updateNode(
    update: (draft: FormNode) => void
  ): void {

    const current = this.selectedNode();

    if (!current || this.disabled()) {
      return;
    }

    const draft = structuredClone(current);

    update(draft);

    this.emitAction({

      kind: 'updateNode',

      nodeId: current.id,

      node: draft

    });

  }


  private updateField(
    update: (field: FormField) => void
  ): void {

    this.updateNode(node => {

      if (node.kind === 'field') {

        update(node);

      }

    });

  }


  private updateGroup(
    update: (group: GroupNode) => void
  ): void {

    this.updateNode(node => {

      if (node.kind === 'group') {

        update(node);

      }

    });

  }


  /* ========================================================
     GENERAL DISPLAY HELPERS
     ======================================================== */

  getPropertyLabel(key: string): string {

    return PROPERTY_LABELS[key]

      ?? key.replace(/([A-Z])/g, ' $1');

  }


  getNodeTypeLabel(node: FormNode): string {

    if (node.kind === 'field') {

      return FIELD_REGISTRY[node.type].label;

    }

    if (node.kind === 'group') {

      return 'Reusable Group';

    }

    return node.type.charAt(0).toUpperCase()
      + node.type.slice(1);

  }


  /* ========================================================
     GENERAL NODE PROPERTIES
     ======================================================== */

  setLabel(value: string): void {

    const label = value.trim();

    if (!label) {

      this.fail('The label cannot be empty.');

      return;

    }

    this.updateNode(node => {
      node.label = label;
    });

  }


  setKey(value: string): void {

    const key = value.trim();

    const reservedKeys = [
      '__proto__',
      'prototype',
      'constructor',
      'instanceId'
    ];

    if (
      !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key)
      || reservedKeys.includes(key)
    ) {

      this.fail(
        'Enter a valid data key using letters, '
        + 'numbers and underscores.'
      );

      return;

    }

    this.updateNode(node => {

      if (node.kind !== 'layout') {

        node.key = key;

      }

    });

  }


  setDescription(value: string): void {

    this.updateField(field => {

      field.description = value;

    });

  }


  setHidden(value: boolean): void {

    this.updateNode(node => {

      node.hidden = value;

    });

  }


  setDisabled(value: boolean): void {

    this.updateField(field => {

      field.disabled = value;

    });

  }


  setReadOnly(value: boolean): void {

    this.updateField(field => {

      field.readOnly = field.type === 'calculated'
        ? true
        : value;

    });

  }


  setColumnSpan(value: string): void {

    const span = Number(value);

    if (
      !Number.isInteger(span)
      || span < 1
      || span > 12
    ) {

      this.fail('Column span must be between 1 and 12.');

      return;

    }

    this.updateNode(node => {

      node.layout = {

        ...node.layout,

        columnSpan: span

      };

    });

  }


  /* ========================================================
     GENERIC FIELD CONFIGURATION

     Dynamic keys are restricted to those supported by
     the field registry.
     ======================================================== */

  getConfigValue(
    field: FormField,
    key: string
  ): unknown {

    return (
      field.config as unknown as Record<string, unknown>
    )[key];

  }


  getConfigText(field: FormField, key: string): string {

    const value = this.getConfigValue(field, key);

    return value === undefined || value === null
      ? ''
      : String(value);

  }


  isNumericConfig(key: string): boolean {

    return NUMBER_CONFIGS.has(key);

  }


  setConfig(
    key: string,
    raw: string | boolean
  ): void {

    if (!this.configKeys().includes(key)) {

      this.fail('This configuration is not supported.');

      return;

    }

    // Complex configurations have dedicated editors.

    if (key === 'source' || key === 'expression') {
      return;
    }

    let value: string | number | boolean | undefined;


    if (key === 'multiple') {

      if (typeof raw !== 'boolean') {
        return;
      }

      value = raw;

    } else {

      if (typeof raw !== 'string') {
        return;
      }

      const text = raw.trim();

      if (!text) {

        value = undefined;

      } else if (NUMBER_CONFIGS.has(key)) {

        const numeric = Number(text);

        if (!Number.isFinite(numeric)) {

          this.fail('Enter a valid number.');

          return;

        }

        if (
          key === 'rows'
          && (
            !Number.isInteger(numeric)
            || numeric < 1
            || numeric > 30
          )
        ) {

          this.fail('Rows must be between 1 and 30.');

          return;

        }

        if (
          key === 'precision'
          && (
            !Number.isInteger(numeric)
            || numeric < 0
            || numeric > 12
          )
        ) {

          this.fail('Precision must be between 0 and 12.');

          return;

        }

        if (key === 'step' && numeric <= 0) {

          this.fail('Step size must be greater than zero.');

          return;

        }

        value = numeric;

      } else if (key === 'currencyCode') {

        const code = text.toUpperCase();

        if (!/^[A-Z]{3}$/.test(code)) {

          this.fail('Enter a three-letter currency code.');

          return;

        }

        value = code;

      } else {

        value = raw;

      }

    }


    this.updateField(field => {

      const config = field.config as unknown as Record<string, unknown>;

      if (value === undefined) {

        delete config[key];

      } else {

        config[key] = value;

      }

    });

  }


  /* ========================================================
     DEFAULT VALUE CONFIGURATION

     JSON preserves the correct data types:
     strings, numbers, booleans, arrays, objects and null.
     ======================================================== */

  getDefaultValueJson(field: FormField): string {

    if (field.defaultValue === undefined) {

      return '';

    }

    return JSON.stringify(field.defaultValue, null, 2) ?? '';

  }


  setDefaultValue(raw: string): void {

    const field = this.selectedField();

    if (!field || this.disabled()) {
      return;
    }

    if (!raw.trim()) {

      this.updateField(draft => {

        delete draft.defaultValue;

      });

      return;

    }

    try {

      const value: unknown = JSON.parse(raw);

      if (!this.formEngine.isValidFieldValue(field.type, value)) {

        this.fail(
          'The default value does not match '
          + 'the selected field type.'
        );

        return;

      }

      this.updateField(draft => {

        Object.assign(draft, {

          defaultValue: value

        });

      });

    } catch {

      this.fail(
        'Enter a valid JSON value. '
        + 'Text values must be enclosed in double quotes.'
      );

    }

  }


  /* ========================================================
     DEFAULT VALUE EXAMPLES
     ======================================================== */

  getDefaultValueExample(field: FormField): string {

    switch (field.type) {

      case 'number':
      case 'percentage':
      case 'rating':
      case 'slider':
      case 'calculated':
        return '10 or null';

      case 'checkbox':
      case 'toggle':
        return 'true or false';

      case 'multiSelect':
        return '["option_1", "option_2"]';

      case 'file':
      case 'image':
        return '[]';

      case 'signature':
        return 'null';

      case 'currency':
        return '"1500.00" or null';

      case 'date':
        return '"2026-12-01" or null';

      case 'time':
        return '"09:30" or null';

      case 'datetime':
        return '"2026-12-01T09:30" or null';

      case 'dateRange':
        return '{"start":"2026-12-01","end":"2026-12-31"}';

      case 'select':
      case 'radio':
        return '"option_1" or null';

      case 'hidden':
        return '"system_value"';

      default:
        return '"Default text"';

    }

  }


  /* ========================================================
     OPTION SOURCE CONFIGURATION

     Applicable to dropdown, multi-select and radio fields.
     ======================================================== */

  getOptionSource(field: FormField): OptionSource | null {

    if (
      field.type === 'select'
      || field.type === 'multiSelect'
      || field.type === 'radio'
    ) {

      return field.config.source;

    }

    return null;

  }


  private updateOptionSource(
    update: (source: OptionSource) => OptionSource
  ): void {

    this.updateField(field => {

      if (
        field.type === 'select'
        || field.type === 'multiSelect'
        || field.type === 'radio'
      ) {

        field.config.source = update(field.config.source);

      }

    });

  }


  setOptionSourceKind(kind: string): void {

    if (kind !== 'static' && kind !== 'registered' && kind !== 'dependent') {
      return;
    }

    this.updateOptionSource(source => {

      if (source.kind === kind) {
        return source;
      }

      if(kind==='dependent') return {kind:'dependent',parent:this.dependentParents()[0]?.reference ?? {scope:'root',fieldId:''},cases:{}};
      return kind === 'static'

        ? {

            kind: 'static',

            options: []

          }

        : {

            kind: 'registered',

            sourceId: '',

            parameters: {}

          };

    });

  }


  /* ========================================================
     STATIC OPTION MANAGEMENT
     ======================================================== */

  addOption(): void {

    this.updateOptionSource(source => {

      if (source.kind !== 'static') {
        return source;
      }

      let index = source.options.length + 1;

      while (
        source.options.some(
          option => option.value === `option_${index}`
        )
      ) {

        index++;

      }

      source.options.push({

        label: `Option ${index}`,

        value: `option_${index}`

      });

      return source;

    });

  }


  updateOption(
    index: number,
    property: keyof FieldOption,
    value: string
  ): void {

    const field = this.selectedField();

    if (!field) {
      return;
    }

    const source = this.getOptionSource(field);

    if (
      source?.kind !== 'static'
      || !source.options[index]
    ) {
      return;
    }

    const text = value.trim();

    if (!text) {

      this.fail('Option labels and values cannot be empty.');

      return;

    }

    if (
      property === 'value'
      && source.options.some(
        (option, position) =>
          position !== index && option.value === text
      )
    ) {

      this.fail('Each option must have a unique value.');

      return;

    }

    this.updateOptionSource(draft => {

      if (draft.kind === 'static') {

        draft.options[index][property] = text;

      }

      return draft;

    });

  }


  removeOption(index: number): void {

    this.updateOptionSource(source => {

      if (
        source.kind === 'static'
        && source.options[index]
      ) {

        source.options.splice(index, 1);

      }

      return source;

    });

  }


  /* ========================================================
     REGISTERED OPTION SOURCE
     ======================================================== */

  setRegisteredSourceId(value: string): void {

    this.updateOptionSource(source => {

      if (source.kind === 'registered') {

        source.sourceId = value.trim();

      }

      return source;

    });

  }


  readonly dependentParents = computed<ReferenceOption[]>(() => {
    const schema=this.schema(), views=resolveCanvasPath(schema,this.path()).filter(v=>v.reference.kind==='template');
    const result:ReferenceOption[]=[];
    const add=(nodes:FormNode[], scope:FieldReference['scope'], label:string)=>{
      for(const f of this.collectFields(nodes)) if(f.id!==this.selectedNode()?.id && ['select','radio','text','number','checkbox','toggle'].includes(f.type)){
        const reference:FieldReference={scope,fieldId:f.id};result.push({key:this.referenceKey(reference),label:label+' — '+f.label,reference});
      }
    };
    add(schema.nodes,'root','Root form');
    const current=views.at(-1), parent=views.at(-2);
    if(current) add(current.nodes,'currentGroup','Current group');
    if(parent) add(parent.nodes,'parentGroup','Parent group');
    return result;
  });
  dependentParentKey(source:OptionSource){return source.kind==='dependent'?this.referenceKey(source.parent):'';}
  setDependentParent(key:string){const ref=this.dependentParents().find(p=>p.key===key)?.reference;if(ref)this.updateOptionSource(s=>s.kind==='dependent'?{...s,parent:ref}:s);}
  dependentCasesJson(source:OptionSource){return source.kind==='dependent'?JSON.stringify(source.cases,null,2):'{}';}
  setDependentCases(raw:string){
    try{
      const cases=JSON.parse(raw) as Record<string,{label:string;value:string}[]>;
      if(!cases||typeof cases!=='object'||Array.isArray(cases)||Object.keys(cases).length>200)throw new Error('Use a JSON object with up to 200 parent values.');
      for(const [key,options] of Object.entries(cases))if(!key||['__proto__','constructor','prototype'].includes(key)||!Array.isArray(options)||options.length>200||options.some(o=>!o||typeof o.label!=='string'||typeof o.value!=='string'||!o.value)||new Set(options.map(o=>o.value)).size!==options.length)throw new Error('Invalid or duplicate options for '+key);
      this.updateOptionSource(s=>s.kind==='dependent'?{...s,cases}:s);
    }catch(e){this.fail(e instanceof Error?e.message:'Invalid option cases.');}
  }
  getParametersJson(source: OptionSource): string {

    return source.kind === 'registered'

      ? JSON.stringify(source.parameters ?? {}, null, 2)

      : '{}';

  }


  setRegisteredParameters(raw: string): void {

    try {

      const parsed: unknown = JSON.parse(raw.trim() || '{}');

      if (
        typeof parsed !== 'object'
        || parsed === null
        || Array.isArray(parsed)
      ) {

        throw new Error('Parameters must be a JSON object.');

      }

      for (const [key, value] of Object.entries(parsed)) {

        if (
          ['__proto__', 'constructor', 'prototype'].includes(key)
          || typeof value !== 'object'
          || value === null
          || Array.isArray(value)
        ) {

          throw new Error('Invalid parameter reference.');

        }

        const reference = value as Record<string, unknown>;

        if (
          typeof reference['scope'] !== 'string'
          || ![
            'root',
            'currentGroup',
            'parentGroup'
          ].includes(reference['scope'])
          || typeof reference['fieldId'] !== 'string'
          || !reference['fieldId'].trim()
        ) {

          throw new Error(
            'Every parameter needs a valid scope and fieldId.'
          );

        }

      }

      this.updateOptionSource(source => {

        if (source.kind === 'registered') {

          source.parameters =
            parsed as Record<string, FieldReference>;

        }

        return source;

      });

    } catch (error) {

      this.fail(

        error instanceof Error
          ? error.message
          : 'Invalid parameter configuration.'

      );

    }

  }


  /* ========================================================
     VALIDATION DISPLAY
     ======================================================== */

  isBooleanValidation(key: string): boolean {

    return BOOLEAN_VALIDATIONS.has(key);

  }


  getValidationInputType(key: string): string {

    if (NUMBER_VALIDATIONS.has(key)) {
      return 'number';
    }

    if (key === 'minDate' || key === 'maxDate') {
      return 'date';
    }

    if (key === 'minTime' || key === 'maxTime') {
      return 'time';
    }

    return 'text';

  }


  getValidationValue(
    field: FormField,
    key: ValidationKey
  ): unknown {

    const validation = (field.validation ?? {}) as unknown as Record<string, unknown>;

    return validation[key];

  }


  getValidationText(
    field: FormField,
    key: ValidationKey
  ): string {

    const value = this.getValidationValue(field, key);

    if (Array.isArray(value)) {

      return value.join(', ');

    }

    return value === undefined || value === null
      ? ''
      : String(value);

  }


  isValidationConfigured(
    field: FormField,
    key: ValidationKey
  ): boolean {

    const value = this.getValidationValue(field, key);

    return (
      value !== undefined
      && value !== null
      && value !== false
    );

  }


  /* ========================================================
     UPDATE VALIDATION
     ======================================================== */

  setValidation(
    key: ValidationKey,
    raw: string | boolean
  ): void {

    if (!this.validationKeys().includes(key)) {

      this.fail('This validation is not supported.');

      return;

    }

    let value: unknown;


    if (BOOLEAN_VALIDATIONS.has(key)) {

      if (typeof raw !== 'boolean') {
        return;
      }

      // Removing the property disables the validation.
      // This also supports email, whose enabled value is true.

      value = raw ? true : undefined;

    } else {

      if (typeof raw !== 'string') {
        return;
      }

      const text = raw.trim();

      if (!text) {

        value = undefined;

      } else if (NUMBER_VALIDATIONS.has(key)) {

        const number = Number(text);

        if (!Number.isFinite(number)) {

          this.fail('Enter a valid numeric limit.');

          return;

        }

        if (
          INTEGER_VALIDATIONS.has(key)
          && (
            !Number.isInteger(number)
            || number < 0
          )
        ) {

          this.fail('Enter a non-negative whole number.');

          return;

        }

        value = number;

      } else if (key === 'allowedMimeTypes') {

        value = [...new Set(

          text.split(',')

            .map(item => item.trim())

            .filter(Boolean)

        )];

      } else if (key === 'pattern') {

        try {

          // Check syntax only. The pattern is not executed here.

          new RegExp(text);

        } catch {

          this.fail('Invalid regular expression.');

          return;

        }

        value = text;

      } else if (
        key === 'minAmount'
        || key === 'maxAmount'
      ) {

        if (!/^-?\d+(\.\d+)?$/.test(text)) {

          this.fail('Enter a valid decimal amount.');

          return;

        }

        // Currency amounts remain strings for decimal precision.

        value = text;

      } else {

        value = text;

      }

    }


    this.updateField(field => {

      const validation = {

        ...field.validation

      } as Record<string, unknown>;

      if (value === undefined) {

        delete validation[key];

      } else {

        validation[key] = value;

      }

      Object.assign(field, {

        validation

      });

    });

  }


  /* ========================================================
     CUSTOM VALIDATION ERROR MESSAGES
     ======================================================== */

  getValidationMessage(
    field: FormField,
    key: ValidationKey
  ): string {

    const messages = (field.errorMessages ?? {}) as unknown as Record<string, string>;

    return messages[key] ?? '';

  }


  setValidationMessage(
    key: ValidationKey,
    message: string
  ): void {

    if (!this.validationKeys().includes(key)) {
      return;
    }

    this.updateField(field => {

      const messages = {

        ...field.errorMessages

      } as Record<string, string>;

      if (message.trim()) {

        messages[key] = message.trim();

      } else {

        delete messages[key];

      }

      Object.assign(field, {

        errorMessages: messages

      });

    });

  }


  /* ========================================================
     FIELD REFERENCES FOR COUNT-DRIVEN GROUPS

     Layouts do not create separate data scopes.
     Group templates do.
     ======================================================== */

  private collectFields(
    nodes: readonly FormNode[]
  ): FormField[] {

    const fields: FormField[] = [];

    for (const node of nodes) {

      if (node.kind === 'field') {

        fields.push(node);

      } else if (node.kind === 'layout') {

        fields.push(

          ...this.collectFields(node.children ?? [])

        );

      }

    }

    return fields;

  }


  private referenceKey(reference: FieldReference): string {

    return `${reference.scope}:${reference.fieldId}`;

  }


  readonly countFieldOptions = computed<ReferenceOption[]>(() => {

    const schema = this.schema();

    const views = resolveCanvasPath(schema, this.path());

    const templateViews = views.filter(

      view => view.reference.kind === 'template'

    );

    const result: ReferenceOption[] = [];


    const addFields = (
      nodes: readonly FormNode[],
      scope: FieldReference['scope'],
      scopeLabel: string
    ): void => {

      for (const field of this.collectFields(nodes)) {

        // Restrict the initial count-field editor to
        // numeric inputs and calculated numeric fields.

        if (
          field.type !== 'number'
          && field.type !== 'calculated'
        ) {
          continue;
        }

        const reference: FieldReference = {

          scope,

          fieldId: field.id

        };

        result.push({

          key: this.referenceKey(reference),

          label: `${scopeLabel} — ${field.label} (${field.key})`,

          reference

        });

      }

    };


    addFields(schema.nodes, 'root', 'Root Form');


    const currentTemplate =

      templateViews[templateViews.length - 1];


    if (currentTemplate) {

      addFields(

        currentTemplate.nodes,

        'currentGroup',

        'Current Group'

      );


      const parentTemplate =

        templateViews[templateViews.length - 2];


      if (parentTemplate) {

        addFields(

          parentTemplate.nodes,

          'parentGroup',

          'Parent Group'

        );

      }

    }

    return result;

  });


  /* ========================================================
     GROUP TEMPLATE PROPERTIES
     ======================================================== */

  getTemplateName(group: GroupNode): string {

    return this.schema()
      .groupTemplates[group.templateId]?.name ?? '';

  }


  renameTemplate(
    group: GroupNode,
    raw: string
  ): void {

    const name = raw.trim();

    if (!name) {

      this.fail('The template name cannot be empty.');

      return;

    }

    this.emitAction({

      kind: 'renameTemplate',

      templateId: group.templateId,

      name

    });

  }


  /* ========================================================
     GROUP GENERATION MODE
     ======================================================== */

  setGroupMode(mode: GroupGeneration['kind']): void {

    const group = this.selectedNode();

    if (
      group?.kind !== 'group'
      || this.disabled()
      || group.generation.kind === mode
    ) {
      return;
    }


    if (mode === 'conditional') {

      // RuleBuilder will construct the actual condition.
      // Do not generate an incomplete conditional definition.

      this.fail('Configure conditional generation in the Rule Engine.');

      return;

    }


    if (mode === 'count') {

      const option = this.countFieldOptions()[0];

      if (!option) {

        this.fail(
          'Add an accessible numeric field before '
          + 'configuring count-driven generation.'
        );

        return;

      }

      this.updateGroup(draft => {

        draft.generation = {

          kind: 'count',

          countField: option.reference,

          minInstances: 0,

          maxInstances: 20

        };

      });

      return;

    }


    this.updateGroup(draft => {

      draft.generation = mode === 'single'

        ? {

            kind: 'single'

          }

        : {

            kind: 'manual',

            minInstances: 1,

            maxInstances: 20,

            initialInstances: 1,

            allowAdd: true,

            allowRemove: true

          };

    });

  }


  /* ========================================================
     COUNT FIELD REFERENCE
     ======================================================== */

  getCountFieldKey(group: GroupNode): string {

    return group.generation.kind === 'count'

      ? this.referenceKey(group.generation.countField)

      : '';

  }


  setCountField(key: string): void {

    const option = this.countFieldOptions().find(
      item => item.key === key
    );

    if (!option) {

      this.fail('Select a valid numeric field.');

      return;

    }

    this.updateGroup(group => {

      if (group.generation.kind === 'count') {

        group.generation.countField = option.reference;

      }

    });

  }


  /* ========================================================
     INSTANCE LIMITS
     ======================================================== */

  setGroupLimit(
    key: 'minInstances' | 'maxInstances' | 'initialInstances',
    raw: string
  ): void {

    const group = this.selectedNode();

    if (
      group?.kind !== 'group'
      || (
        group.generation.kind !== 'manual'
        && group.generation.kind !== 'count'
      )
    ) {
      return;
    }

    const value = Number(raw);

    if (
      !raw.trim()
      || !Number.isInteger(value)
      || value < 0
      || value > 100
    ) {

      this.fail(
        'Instance limits must be whole numbers between 0 and 100.'
      );

      return;

    }

    const generation = group.generation;

    const minimum = key === 'minInstances'
      ? value
      : generation.minInstances;

    const maximum = key === 'maxInstances'
      ? value
      : generation.maxInstances;


    if (minimum > maximum) {

      this.fail('Minimum instances cannot exceed maximum instances.');

      return;

    }


    if (
      key === 'initialInstances'
      && (
        generation.kind !== 'manual'
        || value < minimum
        || value > maximum
      )
    ) {

      this.fail(
        'Initial instances must be within the configured limits.'
      );

      return;

    }


    this.updateGroup(draft => {

      const config = draft.generation;

      if (
        config.kind !== 'manual'
        && config.kind !== 'count'
      ) {
        return;
      }

      config.minInstances = minimum;

      config.maxInstances = maximum;


      if (config.kind === 'manual') {

        config.initialInstances = key === 'initialInstances'

          ? value

          : Math.max(

              minimum,

              Math.min(maximum, config.initialInstances)

            );

      }

    });

  }


  setManualPermission(
    key: 'allowAdd' | 'allowRemove',
    value: boolean
  ): void {

    this.updateGroup(group => {

      if (group.generation.kind === 'manual') {

        group.generation[key] = value;

      }

    });

  }


  /* ========================================================
     LAYOUT CONFIGURATION
     ======================================================== */

  setLayoutContent(value: string): void {

    this.updateNode(node => {

      if (node.kind === 'layout') {

        node.content = value;

      }

    });

  }


  setLayoutColumns(raw: string): void {

    const columns = Number(raw);

    if (
      !Number.isInteger(columns)
      || columns < 1
      || columns > 12
    ) {

      this.fail('Select between 1 and 12 columns.');

      return;

    }

    this.updateNode(node => {

      if (
        node.kind === 'layout'
        && node.type === 'columns'
      ) {

        node.columns = columns;

      }

    });

  }


  /* ========================================================
     GLOBAL FORM METADATA
     ======================================================== */

  updateMetadata(
    property: 'name' | 'code' | 'description' | 'moduleCode',
    value: string
  ): void {

    const text = value.trim();

    if (
      property === 'name'
      && !text
    ) {

      this.fail('The form name cannot be empty.');

      return;

    }

    if (
      property === 'code'
      && !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(text)
    ) {

      this.fail(
        'Use a valid form code containing '
        + 'letters, numbers and underscores.'
      );

      return;

    }

    this.emitAction({

      kind: 'updateMetadata',

      patch: {

        [property]: text

      }

    });

  }


  /* ========================================================
     GLOBAL FORM SETTINGS
     ======================================================== */

  setFormColumns(raw: string): void {

    const columns = Number(raw);

    if (
      !Number.isInteger(columns)
      || columns < 1
      || columns > 12
    ) {

      this.fail('Select between 1 and 12 columns.');

      return;

    }

    this.emitAction({

      kind: 'updateSettings',

      patch: { columns }

    });

  }


  setSubmitLabel(value: string): void {

    if (!value.trim()) {

      this.fail('The submit label cannot be empty.');

      return;

    }

    this.emitAction({

      kind: 'updateSettings',

      patch: {

        submitLabel: value.trim()

      }

    });

  }


  setSuccessMessage(value: string): void {

    this.emitAction({

      kind: 'updateSettings',

      patch: {

        successMessage: value

      }

    });

  }


  setHiddenValuePolicy(value: string): void {

    if (value !== 'exclude' && value !== 'retain') {
      return;
    }

    this.emitAction({

      kind: 'updateSettings',

      patch: {

        hiddenValuePolicy: value

      }

    });

  }

}
