
import { Injectable } from '@angular/core';

import {
  UntypedFormControl,
  UntypedFormGroup,
  UntypedFormArray,
  ValidationErrors
} from '@angular/forms';

import type { Subscription } from 'rxjs';

import type {
  JsonValue,
  JsonObject,
  FieldType,
  FieldReference,
  NodeReference,
  FormField,
  FormNode,
  FormSchema,
  FormRule,
  RuleCondition,
  RuleAction,
  GroupNode,
  GroupTemplate,
  GroupGeneration,
  LayoutNode,
  FormulaExpression,
  FormSubmission,
  FieldOption,
  OptionSource
} from '../models/dynamic-form-schema.model';

import {
  getFieldRegistryEntry,
  isFieldType,
  supportsValidation,
  supportsConfigKey
} from '../../core/registry/dynamic-form-field-registry';


/* ==========================================================
   1. ENGINE RUNTIME INTERFACES
   ========================================================== */

export interface DynamicFieldRuntime {

  kind: 'field';

  definition: FormField;

  control: UntypedFormControl;

  visible: boolean;

  disabled: boolean;

  validation: Record<string, unknown>;

  /** Effective rule messages are reset on every evaluation pass. */
  validationMessages: Record<string, string>;

  parentLayoutId: string | null;

}


export interface DynamicLayoutRuntime {

  kind: 'layout';

  definition: LayoutNode;

  visible: boolean;

  parentLayoutId: string | null;

}


export interface DynamicGroupRuntime {

  kind: 'group';

  definition: GroupNode;

  visible: boolean;

  parentLayoutId: string | null;

  formArray: UntypedFormArray;

  instances: DynamicFormScope[];

  owner: DynamicFormScope;

}


export type DynamicNodeRuntime =

  | DynamicFieldRuntime

  | DynamicGroupRuntime

  | DynamicLayoutRuntime;


/* ==========================================================
   2. INDEPENDENT FORM / GROUP SCOPE
   ========================================================== */

export interface DynamicFormScope {

  instanceId: string;

  templateId: string | null;

  parent: DynamicFormScope | null;

  container: DynamicGroupRuntime | null;

  formGroup: UntypedFormGroup;

  nodes: Map<string, DynamicNodeRuntime>;

  rules: FormRule[];

}


/* ==========================================================
   3. EXTERNAL DATA INTERFACES

   These interfaces allow the engine to receive data without
   directly performing any HTTP requests.
   ========================================================== */

export interface DynamicFormExternalData {

  /** Optional synchronous lookup/autofill for the root and each detail row. */
  applyAutofill?: (scope: DynamicFormScope) => void;

  resolveOptions?: (

    source: Extract<OptionSource, { kind: 'registered' }>,

    scope: DynamicFormScope

  ) => readonly FieldOption[] | undefined;


  resolveAttachmentMetadata?: (

    attachmentId: string

  ) => {

    sizeBytes: number;

    mimeType: string;

  } | undefined;

}


/* ==========================================================
   4. COMPLETE FORM RUNTIME SESSION
   ========================================================== */

export interface DynamicFormSession {

  id: string;

  schema: FormSchema;

  root: DynamicFormScope;

  form: UntypedFormGroup;

  initialData: JsonObject;

  externalData: DynamicFormExternalData;

  errors: string[];

  subscription?: Subscription;

  processing: boolean;

  disposed: boolean;

}


/* ==========================================================
   5. VALIDATION RESULT
   ========================================================== */

export interface DynamicFormValidationResult {

  valid: boolean;

  errors: string[];

  fieldErrors: Record<string, ValidationErrors>;

}


/* ==========================================================
   6. INTERNAL RESOURCE BUDGET
   ========================================================== */

interface RuntimeBudget {

  used: number;

}


/* ==========================================================
   7. MAIN ENGINE SERVICE
   ========================================================== */

@Injectable({
  providedIn: 'root'
})
export class DynamicFormEngineService {


  /* ========================================================
     ENGINE RESOURCE LIMITS
     ======================================================== */

  private readonly MAX_GROUP_INSTANCES = 100;

  private readonly MAX_RUNTIME_NODES = 5000;

  private readonly MAX_NESTING_DEPTH = 16;

  private readonly MAX_RULE_PASSES = 20;


  /* ========================================================
     8. GENERAL UTILITIES
     ======================================================== */

  private generateId(): string {

    return globalThis.crypto.randomUUID();

  }


  private clone<T>(value: T): T {

    return structuredClone(value);

  }


  private isObject(

    value: unknown

  ): value is Record<string, unknown> {

    return (

      typeof value === 'object'

      && value !== null

      && !Array.isArray(value)

    );

  }


  private hasOwn(

    object: object,

    key: string

  ): boolean {

    return Object.prototype.hasOwnProperty.call(

      object,

      key

    );

  }


  private isSafeKey(key: string): boolean {

    return (

      /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key)

      && ![

        '__proto__',

        'prototype',

        'constructor',

        'instanceId'

      ].includes(key)

    );

  }


  private isEmpty(value: unknown): boolean {

    return (

      value === null

      || value === undefined

      || (

        typeof value === 'string'

        && value.trim() === ''

      )

      || (

        Array.isArray(value)

        && value.length === 0

      )

    );

  }


  private isFiniteNumber(

    value: unknown

  ): value is number {

    return (

      typeof value === 'number'

      && Number.isFinite(value)

    );

  }


  private isNonNegativeInteger(

    value: unknown

  ): value is number {

    return (

      typeof value === 'number'

      && Number.isInteger(value)

      && value >= 0

    );

  }


  private isDecimal(

    value: unknown

  ): value is string {

    return (

      typeof value === 'string'

      && value.length <= 100

      && /^-?\d+(?:\.\d+)?$/.test(value)

    );

  }


  private isAttachment(value: unknown): boolean {

    return (

      this.isObject(value)

      && typeof value['id'] === 'string'

      && value['id'].trim() !== ''

      && typeof value['name'] === 'string'

      && value['name'].trim() !== ''

      && Object.keys(value).every(

        key => ['id', 'name'].includes(key)

      )

    );

  }


  private isJsonValue(

    value: unknown,

    depth = 0

  ): value is JsonValue {

    if (depth > 64) {

      return false;

    }

    if (

      value === null

      || typeof value === 'string'

      || typeof value === 'boolean'

      || this.isFiniteNumber(value)

    ) {

      return true;

    }

    if (Array.isArray(value)) {

      return value.every(

        item => this.isJsonValue(item, depth + 1)

      );

    }

    if (this.isObject(value)) {

      const prototype = Object.getPrototypeOf(value);

      if (

        prototype !== Object.prototype

        && prototype !== null

      ) {

        return false;

      }

      return Object.values(value).every(

        item => this.isJsonValue(item, depth + 1)

      );

    }

    return false;

  }


  /* ========================================================
     9. CREATE EMPTY FORM SCHEMA
     ======================================================== */

  createEmptySchema(

    name = 'Untitled Form',

    code = 'untitled_form'

  ): FormSchema {

    return {

      schemaVersion: 1,

      metadata: {

        name,

        code

      },

      settings: {

        submitLabel: 'Submit',

        successMessage: 'Form submitted successfully.',

        columns: 1,

        hiddenValuePolicy: 'exclude'

      },

      nodes: [],

      groupTemplates: {},

      rules: []

    };

  }


  /* ========================================================
     10. CLONE FORM SCHEMA
     ======================================================== */

  cloneSchema(schema: FormSchema): FormSchema {

    return this.clone(schema);

  }


  /* ========================================================
     11. DYNAMIC FIELD FACTORY
     ======================================================== */

  createField<T extends FieldType>(

    type: T,

    label?: string

  ): FormField<T> {

    if (!isFieldType(type)) {

      throw new Error(`Unsupported field type: ${type}`);

    }

    const registry = getFieldRegistryEntry(type);

    const id = this.generateId();

    const field = {

      kind: 'field',

      id,

      key: `${type}_${id.replace(/-/g, '')}`,

      type,

      label: label ?? registry.label,

      config: registry.createDefaultConfig(),

      defaultValue: registry.createDefaultValue(),

      validation: {},

      hidden: false,

      disabled: false,

      readOnly: type === 'calculated',

      layout: {

        columnSpan: 1

      }

    };

    return field as unknown as FormField<T>;

  }


  /* ========================================================
     12. REUSABLE GROUP TEMPLATE FACTORY
     ======================================================== */

  createGroupTemplate(

    name = 'New Group'

  ): GroupTemplate {

    return {

      id: this.generateId(),

      name,

      nodes: [],

      rules: []

    };

  }


  /* ========================================================
     13. GROUP NODE FACTORY
     ======================================================== */

  createGroupNode(

    templateId: string,

    label = 'New Group',

    generation: GroupGeneration = {

      kind: 'manual',

      minInstances: 1,

      maxInstances: 20,

      initialInstances: 1,

      allowAdd: true,

      allowRemove: true

    }

  ): GroupNode {

    const id = this.generateId();

    return {

      kind: 'group',

      id,

      key: `group_${id.replace(/-/g, '')}`,

      label,

      templateId,

      generation: this.clone(generation),

      hidden: false,

      layout: {

        columnSpan: 1

      }

    };

  }


  /* ========================================================
     14. LAYOUT NODE FACTORY
     ======================================================== */

  createLayoutNode(

    type: LayoutNode['type'],

    label?: string

  ): LayoutNode {

    const node: LayoutNode = {

      kind: 'layout',

      id: this.generateId(),

      type,

      label: label ?? type,

      hidden: false

    };

    if (

      type === 'section'

      || type === 'columns'

    ) {

      node.children = [];

    }

    if (type === 'columns') {

      node.columns = 2;

    }

    return node;

  }


  /* ========================================================
     15. FIELD REGISTRY CAPABILITY HELPERS
     ======================================================== */

  getSupportedValidations(type: FieldType) {

    return [

      ...getFieldRegistryEntry(type).supportedValidations

    ];

  }


  getSupportedConfigKeys(type: FieldType) {

    return [

      ...getFieldRegistryEntry(type).supportedConfigKeys

    ];

  }


  getDefaultValue(type: FieldType) {

    return getFieldRegistryEntry(type).createDefaultValue();

  }


  /* ========================================================
     16. FIND SCHEMA NODE
     ======================================================== */

  findNode(

    schema: FormSchema,

    nodeId: string

  ): FormNode | undefined {

    const search = (

      nodes: FormNode[]

    ): FormNode | undefined => {

      for (const node of nodes) {

        if (node.id === nodeId) {

          return node;

        }

        if (

          node.kind === 'layout'

          && node.children

        ) {

          const child = search(node.children);

          if (child) {

            return child;

          }

        }

      }

      return undefined;

    };

    const rootNode = search(schema.nodes);

    if (rootNode) {

      return rootNode;

    }

    for (

      const template of Object.values(schema.groupTemplates)

    ) {

      const node = search(template.nodes);

      if (node) {

        return node;

      }

    }

    return undefined;

  }


  /* ========================================================
     17. STRICT RUNTIME FIELD VALUE TYPE CHECKING
     ======================================================== */

  isValidFieldValue(

    type: FieldType,

    value: unknown

  ): boolean {

    switch (type) {

      case 'text':

      case 'textarea':

      case 'email':

      case 'phone':

      case 'url':

        return typeof value === 'string';


      case 'number':

      case 'percentage':

      case 'rating':

      case 'slider':

      case 'calculated':

        return (

          value === null

          || this.isFiniteNumber(value)

        );


      case 'currency':

        return (

          value === null

          || this.isDecimal(value)

        );


      case 'date':

      case 'time':

      case 'datetime':

      case 'select':

      case 'radio':

        return (

          value === null

          || typeof value === 'string'

        );


      case 'multiSelect':

        return (

          Array.isArray(value)

          && value.every(

            item => typeof item === 'string'

          )

          && new Set(value).size === value.length

        );


      case 'checkbox':

      case 'toggle':

        return typeof value === 'boolean';


      case 'dateRange':

        return (

          value === null

          || (

            this.isObject(value)

            && typeof value['start'] === 'string'

            && typeof value['end'] === 'string'

            && Object.keys(value).every(

              key => ['start', 'end'].includes(key)

            )

          )

        );


      case 'file':

      case 'image':

        return (

          Array.isArray(value)

          && value.every(

            item => this.isAttachment(item)

          )

        );


      case 'signature':

        return (

          value === null

          || this.isAttachment(value)

        );


      case 'hidden':

        return (

          value === null

          || typeof value === 'string'

          || typeof value === 'boolean'

          || this.isFiniteNumber(value)

        );


      default:

        return false;

    }

  }


  /* ========================================================
     18. DATE AND TIME VALIDATION HELPERS
     ======================================================== */

  private isValidDate(value: unknown): value is string {

    if (

      typeof value !== 'string'

      || !/^\d{4}-\d{2}-\d{2}$/.test(value)

    ) {

      return false;

    }

    const parsed = new Date(`${value}T00:00:00Z`);

    return (

      !Number.isNaN(parsed.getTime())

      && parsed.toISOString().slice(0, 10) === value

    );

  }


  private isValidTime(value: unknown): value is string {

    return (

      typeof value === 'string'

      && /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/

        .test(value)

    );

  }


  private isValidDateTime(value: unknown): boolean {

    if (typeof value !== 'string') {

      return false;

    }

    const parts = value.split('T');

    return (

      parts.length === 2

      && this.isValidDate(parts[0])

      && this.isValidTime(parts[1])

    );

  }


  /* ========================================================
     19. EXACT DECIMAL COMPARISON

     Currency values remain strings instead of being
     converted to floating-point numbers.
     ======================================================== */

  private compareDecimals(

    left: string,

    right: string

  ): number {

    const leftFraction = left.split('.')[1] ?? '';

    const rightFraction = right.split('.')[1] ?? '';

    const scale = Math.max(

      leftFraction.length,

      rightFraction.length

    );

    const normalize = (value: string): bigint => {

      const negative = value.startsWith('-');

      const unsigned = negative

        ? value.slice(1)

        : value;

      const [integer = '0', fraction = ''] =

        unsigned.split('.');

      const digits =

        integer + fraction.padEnd(scale, '0');

      const result = BigInt(digits);

      return negative ? -result : result;

    };

    const a = normalize(left);

    const b = normalize(right);

    return a < b ? -1 : a > b ? 1 : 0;

  }


  /* ========================================================
     20. VALIDATION RULE VALUE CHECKING
     ======================================================== */

  private isValidValidationValue(

    key: string,

    value: unknown

  ): boolean {

    switch (key) {

      case 'required':

      case 'mustBeTrue':

        return typeof value === 'boolean';


      case 'email':

        return value === true;


      case 'minLength':

      case 'maxLength':

      case 'minSelections':

      case 'maxSelections':

      case 'minFiles':

      case 'maxFiles':

        return this.isNonNegativeInteger(value);


      case 'maxFileSizeBytes':

        return (

          this.isNonNegativeInteger(value)

          && value > 0

        );


      case 'min':

      case 'max':

        return this.isFiniteNumber(value);


      case 'minAmount':

      case 'maxAmount':

        return this.isDecimal(value);


      case 'minDate':

      case 'maxDate':

        return this.isValidDate(value);


      case 'minTime':

      case 'maxTime':

        return this.isValidTime(value);


      case 'allowedMimeTypes':

        return (

          Array.isArray(value)

          && value.length > 0

          && value.every(

            item => (

              typeof item === 'string'

              && item.includes('/')

            )

          )

        );


      case 'pattern':

        if (

          typeof value !== 'string'

          || value.length > 256

        ) {

          return false;

        }

        try {

          new RegExp(value);

          return true;

        } catch {

          return false;

        }


      default:

        return false;

    }

  }


  /* ========================================================
     21. VALIDATION RANGE CONSISTENCY
     ======================================================== */

  private validateRanges(

    validation: Record<string, unknown>

  ): string[] {

    const errors: string[] = [];

    const numericPairs = [

      ['min', 'max'],

      ['minLength', 'maxLength'],

      ['minSelections', 'maxSelections'],

      ['minFiles', 'maxFiles']

    ] as const;

    for (const [minKey, maxKey] of numericPairs) {

      const min = validation[minKey];

      const max = validation[maxKey];

      if (

        this.isFiniteNumber(min)

        && this.isFiniteNumber(max)

        && min > max

      ) {

        errors.push(

          `${minKey} cannot exceed ${maxKey}.`

        );

      }

    }

    const minAmount = validation['minAmount'];

    const maxAmount = validation['maxAmount'];

    if (

      this.isDecimal(minAmount)

      && this.isDecimal(maxAmount)

      && this.compareDecimals(minAmount, maxAmount) > 0

    ) {

      errors.push('minAmount cannot exceed maxAmount.');

    }

    const datePairs = [

      ['minDate', 'maxDate'],

      ['minTime', 'maxTime']

    ] as const;

    for (const [minKey, maxKey] of datePairs) {

      const min = validation[minKey];

      const max = validation[maxKey];

      if (

        typeof min === 'string'

        && typeof max === 'string'

        && min > max

      ) {

        errors.push(

          `${minKey} cannot exceed ${maxKey}.`

        );

      }

    }

    return errors;

  }


  /* ========================================================
     22. FIELD DEFINITION VALIDATION
     ======================================================== */

  validateFieldDefinition(

    field: FormField

  ): string[] {

    const errors: string[] = [];

    if (!isFieldType(field.type)) {

      return [

        `Unsupported field type: ${field.type}`

      ];

    }

    if (

      typeof field.key !== 'string'

      || !this.isSafeKey(field.key)

    ) {

      errors.push(

        `Invalid field key: ${field.key}`

      );

    }

    if (!this.isObject(field.config)) {

      errors.push('Field configuration must be an object.');

    } else {

      for (const key of Object.keys(field.config)) {

        if (!supportsConfigKey(field.type, key)) {

          errors.push(

            `${key} is not supported by ${field.type}.`

          );

        }

      }

      const config = field.config as Record<string, unknown>;

      if (

        config['placeholder'] !== undefined

        && typeof config['placeholder'] !== 'string'

      ) {

        errors.push('Placeholder must be a string.');

      }

      if (

        config['step'] !== undefined

        && (

          !this.isFiniteNumber(config['step'])

          || config['step'] <= 0

        )

      ) {

        errors.push('Step must be greater than zero.');

      }

      if (

        config['precision'] !== undefined

        && !this.isNonNegativeInteger(config['precision'])

      ) {

        errors.push('Precision must be a non-negative integer.');

      }

      if (

        config['rows'] !== undefined

        && (

          !this.isNonNegativeInteger(config['rows'])

          || config['rows'] === 0

        )

      ) {

        errors.push('Rows must be a positive integer.');

      }

    }


    // Check field-specific validations.

    if (field.validation !== undefined) {

      if (!this.isObject(field.validation)) {

        errors.push('Validation must be an object.');

      } else {

        for (

          const [key, value] of Object.entries(field.validation)

        ) {

          if (!supportsValidation(field.type, key)) {

            errors.push(

              `${key} validation is not supported by ${field.type}.`

            );

          } else if (

            !this.isValidValidationValue(key, value)

          ) {

            errors.push(

              `Invalid value for validation: ${key}`

            );

          }

        }

        errors.push(

          ...this.validateRanges(field.validation)

        );

      }

    }


    // Check the default value type.

    if (

      field.defaultValue !== undefined

      && !this.isValidFieldValue(

        field.type,

        field.defaultValue

      )

    ) {

      errors.push(

        `Invalid default value for ${field.type}.`

      );

    }


    // Check selection sources.

    if (

      field.type === 'select'

      || field.type === 'multiSelect'

      || field.type === 'radio'

    ) {

      const source = field.config?.source;

      if (!source) {

        errors.push('Selection field requires an option source.');

      } else if (source.kind === 'static') {

        if (!Array.isArray(source.options)) {

          errors.push('Static options must be an array.');

        } else {

          const values = new Set<string>();

          for (const option of source.options) {

            if (

              !option

              || typeof option.label !== 'string'

              || typeof option.value !== 'string'

              || option.value === ''

            ) {

              errors.push('Invalid selection option.');

              continue;

            }

            if (values.has(option.value)) {

              errors.push(

                `Duplicate option value: ${option.value}`

              );

            }

            values.add(option.value);

          }

        }

      } else if (source.kind === 'dependent') {
        if (!source.parent || !['root','currentGroup','parentGroup'].includes(source.parent.scope) || typeof source.parent.fieldId !== 'string' || !source.parent.fieldId.trim() || source.parent.fieldId === field.id) errors.push('Select a different parent field for dependent options.');
        if (!source.cases || typeof source.cases !== 'object' || Array.isArray(source.cases) || Object.keys(source.cases).length > 200 || Object.keys(source.cases).length === 0) errors.push('Configure 1–200 dependent option cases.');
        else for (const [key, options] of Object.entries(source.cases)) {
          if (!key || ['__proto__','constructor','prototype'].includes(key) || !Array.isArray(options) || options.length > 200 || options.some(o=>!o || typeof o.label !== 'string' || typeof o.value !== 'string' || !o.value) || new Set(options.map(o=>o.value)).size !== options.length) errors.push('Invalid or duplicate dependent options for ' + key);
        }
      } else if (source.kind === 'registered') {

        if (

          typeof source.sourceId !== 'string'

          || !source.sourceId.trim()

        ) {

          errors.push('Registered source requires a source ID.');

        }

      } else {

        errors.push('Unsupported option source.');

      }

    }


    // Check custom error messages.

    if (field.errorMessages) {

      for (

        const [key, message] of Object.entries(field.errorMessages)

      ) {

        if (

          !supportsValidation(field.type, key)

          || typeof message !== 'string'

        ) {

          errors.push(

            `Invalid error message configuration: ${key}`

          );

        }

      }

    }

    return errors;

  }


  /* ========================================================
     23. GROUP GENERATION VALIDATION
     ======================================================== */

  private validateGroupGeneration(

    generation: GroupGeneration

  ): string[] {

    const errors: string[] = [];

    switch (generation.kind) {

      case 'single':

      case 'conditional':

        break;


      case 'manual':

      case 'count':

        if (

          !this.isNonNegativeInteger(generation.minInstances)

          || !this.isNonNegativeInteger(generation.maxInstances)

        ) {

          errors.push('Invalid group instance limits.');

        }

        if (

          generation.minInstances > generation.maxInstances

        ) {

          errors.push('Minimum instances exceed maximum instances.');

        }

        if (

          generation.maxInstances > this.MAX_GROUP_INSTANCES

        ) {

          errors.push(

            `Maximum permitted group instances: ${this.MAX_GROUP_INSTANCES}`

          );

        }

        if (generation.kind === 'manual') {

          if (

            !this.isNonNegativeInteger(generation.initialInstances)

            || generation.initialInstances < generation.minInstances

            || generation.initialInstances > generation.maxInstances

          ) {

            errors.push('Invalid initial group instance count.');

          }

          if (

            typeof generation.allowAdd !== 'boolean'

            || typeof generation.allowRemove !== 'boolean'

          ) {

            errors.push('Invalid group permissions.');

          }

        }

        break;


      default:

        errors.push('Unsupported group generation mode.');

    }

    return errors;

  }


  /* ========================================================
     24. MASTER SCHEMA VALIDATION
     ======================================================== */

  validateSchema(schema: FormSchema): string[] {

    const errors: string[] = [];

    const ids = new Set<string>();

    let definitionCount = 0;

    if (!this.isJsonValue(schema)) {

      return ['Schema must contain JSON-compatible data.'];

    }

    if (schema.schemaVersion !== 1) {

      errors.push('Unsupported schema version.');

    }

    if (

      !schema.metadata

      || typeof schema.metadata.name !== 'string'

      || !schema.metadata.name.trim()

      || typeof schema.metadata.code !== 'string'

      || !schema.metadata.code.trim()

    ) {

      errors.push('Form name and code are required.');

    }

    if (

      !schema.settings

      || !Number.isInteger(schema.settings.columns)

      || schema.settings.columns < 1

      || schema.settings.columns > 12

      || !['exclude', 'retain'].includes(

        schema.settings.hiddenValuePolicy

      )

    ) {

      errors.push('Invalid form settings.');

    }

    if (

      !Array.isArray(schema.nodes)

      || !this.isObject(schema.groupTemplates)

      || !Array.isArray(schema.rules)

    ) {

      return [

        ...errors,

        'Invalid master schema structure.'

      ];

    }


    const inspectNodes = (

      nodes: FormNode[],

      keys: Set<string>,

      depth: number

    ): void => {

      if (depth > this.MAX_NESTING_DEPTH) {

        errors.push('Maximum schema nesting depth exceeded.');

        return;

      }

      for (const node of nodes) {

        definitionCount++;

        if (definitionCount > this.MAX_RUNTIME_NODES) {

          errors.push('Maximum schema node limit exceeded.');

          return;

        }

        if (

          !node

          || typeof node.id !== 'string'

          || !node.id.trim()

        ) {

          errors.push('Every node requires a valid ID.');

          continue;

        }

        if (ids.has(node.id)) {

          errors.push(`Duplicate node ID: ${node.id}`);

        }

        ids.add(node.id);

        if (typeof node.label !== 'string') {

          errors.push(`Invalid node label: ${node.id}`);

        }

        if (node.kind === 'field' || node.kind === 'group') {

          if (

            typeof node.key !== 'string'

            || !this.isSafeKey(node.key)

          ) {

            errors.push(`Invalid node key: ${node.key}`);

          }

          if (keys.has(node.key)) {

            errors.push(`Duplicate field or group key: ${node.key}`);

          }

          keys.add(node.key);

        }


        switch (node.kind) {

          case 'field':

            errors.push(

              ...this.validateFieldDefinition(node).map(

                error => `${node.label}: ${error}`

              )

            );

            break;


          case 'group':

            if (

              !this.hasOwn(

                schema.groupTemplates,

                node.templateId

              )

            ) {

              errors.push(

                `Group template not found: ${node.templateId}`

              );

            }

            if (!node.generation) {

              errors.push('Missing group generation configuration.');

            } else {

              errors.push(

                ...this.validateGroupGeneration(node.generation)

              );

            }

            break;


          case 'layout':

            if (node.children !== undefined) {

              if (!Array.isArray(node.children)) {

                errors.push('Layout children must be an array.');

              } else {

                inspectNodes(

                  node.children,

                  keys,

                  depth + 1

                );

              }

            }

            break;


          default:

            errors.push('Unknown schema node type.');

        }

      }

    };


    try {

      inspectNodes(schema.nodes, new Set(), 0);

      for (

        const [templateId, template] of

        Object.entries(schema.groupTemplates)

      ) {

        if (

          !template

          || template.id !== templateId

          || !Array.isArray(template.nodes)

          || !Array.isArray(template.rules)

        ) {

          errors.push(

            `Invalid group template: ${templateId}`

          );

          continue;

        }

        inspectNodes(

          template.nodes,

          new Set(),

          0

        );

      }

      errors.push(

        ...this.detectTemplateCycles(schema)

      );

    } catch (error) {

      errors.push(

        error instanceof Error

          ? error.message

          : 'Invalid schema definition.'

      );

    }

    return [...new Set(errors)];

  }


  /* ========================================================
     25. CIRCULAR GROUP TEMPLATE DETECTION
     ======================================================== */

  private detectTemplateCycles(

    schema: FormSchema

  ): string[] {

    const errors: string[] = [];

    const visited = new Set<string>();

    const active = new Set<string>();


    const inspect = (nodes: FormNode[]): void => {

      for (const node of nodes) {

        if (node.kind === 'group') {

          visitTemplate(node.templateId);

        }

        if (

          node.kind === 'layout'

          && node.children

        ) {

          inspect(node.children);

        }

      }

    };


    const visitTemplate = (id: string): void => {

      if (active.has(id)) {

        errors.push(

          `Circular group template reference: ${id}`

        );

        return;

      }

      if (visited.has(id)) {

        return;

      }

      if (

        !this.hasOwn(schema.groupTemplates, id)

      ) {

        return;

      }

      const template = schema.groupTemplates[id];

      if (!template) {

        return;

      }

      active.add(id);

      inspect(template.nodes);

      active.delete(id);

      visited.add(id);

    };


    inspect(schema.nodes);

    for (const id of Object.keys(schema.groupTemplates)) {

      visitTemplate(id);

    }

    return errors;

  }


  /* ========================================================
     26. CREATE INDIVIDUAL REACTIVE FORM CONTROL
     ======================================================== */

  createFormControl(

    field: FormField,

    initialValue?: unknown

  ): UntypedFormControl {

    const errors = this.validateFieldDefinition(field);

    if (errors.length > 0) {

      throw new Error(errors.join('\n'));

    }

    const value = initialValue !== undefined

      ? initialValue

      : field.defaultValue !== undefined

        ? field.defaultValue

        : this.getDefaultValue(field.type);

    if (!this.isValidFieldValue(field.type, value)) {

      throw new Error(

        `Invalid initial value for ${field.label}.`

      );

    }

    return new UntypedFormControl({

      value: this.clone(value),

      disabled: field.disabled === true

    });

  }


  /* ========================================================
     27. BUILD COMPLETE FORM SESSION
     ======================================================== */

  buildForm(

    schema: FormSchema,

    initialData: JsonObject = {},

    externalData: DynamicFormExternalData = {}

  ): DynamicFormSession {

    const schemaErrors = this.validateSchema(schema);

    if (schemaErrors.length > 0) {

      throw new Error(schemaErrors.join('\n'));

    }

    const schemaCopy = this.cloneSchema(schema);

    const dataCopy = this.clone(initialData);

    const budget: RuntimeBudget = {

      used: 0

    };

    const root = this.buildScope(

      schemaCopy,

      schemaCopy.nodes,

      schemaCopy.rules,

      null,

      null,

      dataCopy,

      budget

    );

    const session: DynamicFormSession = {

      id: this.generateId(),

      schema: schemaCopy,

      root,

      form: root.formGroup,

      initialData: dataCopy,

      externalData,

      errors: [],

      processing: false,

      disposed: false

    };


    // Execute initial runtime conditions.

    this.refresh(session);


    // Automatically execute rules whenever input values change.

    session.subscription =

      session.form.valueChanges.subscribe(() => {

        this.refresh(session);

      });

    return session;

  }


  /* ========================================================
     28. BUILD AN INDEPENDENT FORM OR GROUP SCOPE
     ======================================================== */

  private buildScope(

    schema: FormSchema,

    nodes: FormNode[],

    rules: FormRule[],

    parent: DynamicFormScope | null,

    container: DynamicGroupRuntime | null,

    data: JsonObject,

    budget: RuntimeBudget

  ): DynamicFormScope {

    if (!this.isObject(data)) {

      throw new Error('Invalid runtime group data.');

    }

    let depth = 0;

    let ancestor = parent;

    while (ancestor) {

      depth++;

      ancestor = ancestor.parent;

    }

    if (depth > this.MAX_NESTING_DEPTH) {

      throw new Error('Maximum runtime nesting depth exceeded.');

    }

    budget.used++;

    if (budget.used > this.MAX_RUNTIME_NODES) {

      throw new Error('Maximum runtime node limit exceeded.');

    }

    const scope: DynamicFormScope = {

      instanceId:

        typeof data['instanceId'] === 'string'

        && data['instanceId'].trim()

          ? data['instanceId']

          : this.generateId(),

      templateId: container?.definition.templateId ?? null,

      parent,

      container,

      formGroup: new UntypedFormGroup({}),

      nodes: new Map(),

      rules

    };


    const addNodes = (

      definitions: FormNode[],

      parentLayoutId: string | null

    ): void => {

      for (const definition of definitions) {

        budget.used++;

        if (budget.used > this.MAX_RUNTIME_NODES) {

          throw new Error('Maximum runtime node limit exceeded.');

        }


        /* Individual input field */

        if (definition.kind === 'field') {

          const initialValue = this.hasOwn(

            data,

            definition.key

          )

            ? data[definition.key]

            : undefined;

          const control = this.createFormControl(

            definition,

            initialValue

          );

          const runtime: DynamicFieldRuntime = {

            kind: 'field',

            definition,

            control,

            visible: definition.hidden !== true,

            disabled: definition.disabled === true,

            validation: {

              ...definition.validation

            },
            validationMessages: {...definition.errorMessages} as Record<string,string>,

            parentLayoutId

          };

          scope.nodes.set(definition.id, runtime);

          scope.formGroup.addControl(

            definition.key,

            control,

            { emitEvent: false }

          );

        }


        /* Layout element */

        else if (definition.kind === 'layout') {

          const runtime: DynamicLayoutRuntime = {

            kind: 'layout',

            definition,

            visible: definition.hidden !== true,

            parentLayoutId

          };

          scope.nodes.set(definition.id, runtime);

          if (definition.children) {

            addNodes(

              definition.children,

              definition.id

            );

          }

        }


        /* Reusable group */

        else if (definition.kind === 'group') {

          const group: DynamicGroupRuntime = {

            kind: 'group',

            definition,

            visible: definition.hidden !== true,

            parentLayoutId,

            formArray: new UntypedFormArray([]),

            instances: [],

            owner: scope

          };

          scope.nodes.set(definition.id, group);

          scope.formGroup.addControl(

            definition.key,

            group.formArray,

            { emitEvent: false }

          );

          const existing = data[definition.key];

          if (

            existing !== undefined

            && !Array.isArray(existing)

          ) {

            throw new Error(

              `Invalid group data: ${definition.key}`

            );

          }

          const count = Array.isArray(existing)

            ? existing.length

            : this.getInitialGroupCount(definition.generation);

          const maximum = this.getMaximumGroupCount(

            definition.generation

          );

          if (count > maximum) {

            throw new Error(

              `Too many instances for ${definition.label}.`

            );

          }

          for (let index = 0; index < count; index++) {

            const item = Array.isArray(existing)

              ? existing[index]

              : {};

            if (

              !this.isObject(item)

              || !this.isJsonValue(item)

            ) {

              throw new Error('Invalid group instance data.');

            }

            this.appendGroupInstance(

              schema,

              group,

              item as JsonObject,

              budget

            );

          }

          if (definition.generation.kind === 'manual') {

            while (

              group.instances.length

              < definition.generation.minInstances

            ) {

              this.appendGroupInstance(

                schema,

                group,

                {},

                budget

              );

            }

          }

        }

      }

    };


    addNodes(nodes, null);

    return scope;

  }


  /* ========================================================
     29. GROUP COUNT HELPERS
     ======================================================== */

  private getInitialGroupCount(

    generation: GroupGeneration

  ): number {

    switch (generation.kind) {

      case 'single':

        return 1;

      case 'conditional':

        return 0;

      case 'manual':

        return generation.initialInstances;

      case 'count':

        return generation.minInstances;

    }

  }


  private getMaximumGroupCount(

    generation: GroupGeneration

  ): number {

    switch (generation.kind) {

      case 'single':

      case 'conditional':

        return 1;

      case 'manual':

      case 'count':

        return generation.maxInstances;

    }

  }


  /* ========================================================
     30. INTERNAL GROUP INSTANCE FACTORY
     ======================================================== */

  private appendGroupInstance(

    schema: FormSchema,

    group: DynamicGroupRuntime,

    data: JsonObject,

    budget: RuntimeBudget

  ): DynamicFormScope {

    const template = schema.groupTemplates[

      group.definition.templateId

    ];

    if (!template) {

      throw new Error('Group template does not exist.');

    }

    if (

      group.instances.length

      >= this.getMaximumGroupCount(

        group.definition.generation

      )

    ) {

      throw new Error('Maximum group instance count reached.');

    }

    const instance = this.buildScope(

      schema,

      template.nodes,

      template.rules,

      group.owner,

      group,

      data,

      budget

    );

    if (

      group.instances.some(

        existing => existing.instanceId === instance.instanceId

      )

    ) {

      throw new Error('Duplicate group instance ID.');

    }

    group.instances.push(instance);

    group.formArray.push(

      instance.formGroup,

      { emitEvent: false }

    );

    return instance;

  }


  /* ========================================================
     31. GET ALL ACTIVE FORM SCOPES
     ======================================================== */

  getAllScopes(

    root: DynamicFormScope

  ): DynamicFormScope[] {

    const scopes: DynamicFormScope[] = [];

    const visit = (scope: DynamicFormScope): void => {

      scopes.push(scope);

      for (const node of scope.nodes.values()) {

        if (node.kind === 'group') {

          for (const instance of node.instances) {

            visit(instance);

          }

        }

      }

    };

    visit(root);

    return scopes;

  }


  private getRuntimeBudget(

    session: DynamicFormSession

  ): RuntimeBudget {

    const used = this.getAllScopes(session.root).reduce(

      (total, scope) => total + scope.nodes.size + 1,

      0

    );

    return { used };

  }


  private assertActiveSession(

    session: DynamicFormSession

  ): void {

    if (session.disposed) {

      throw new Error('Form session has been disposed.');

    }

  }


  private assertActiveScope(

    session: DynamicFormSession,

    scope: DynamicFormScope

  ): void {

    this.assertActiveSession(session);

    if (!this.getAllScopes(session.root).includes(scope)) {

      throw new Error('Scope does not belong to this form session.');

    }

  }


  /* ========================================================
     32. MANUALLY ADD GROUP INSTANCE
     ======================================================== */

  addGroupInstance(

    session: DynamicFormSession,

    scope: DynamicFormScope,

    groupNodeId: string,

    data: JsonObject = {}

  ): DynamicFormScope {

    this.assertActiveScope(session, scope);

    const node = scope.nodes.get(groupNodeId);

    if (!node || node.kind !== 'group') {

      throw new Error('Group not found.');

    }

    const generation = node.definition.generation;

    if (

      generation.kind !== 'manual'

      || !generation.allowAdd

    ) {

      throw new Error('Manual group addition is not allowed.');

    }

    const instance = this.appendGroupInstance(

      session.schema,

      node,

      data,

      this.getRuntimeBudget(session)

    );

    this.refresh(session);

    return instance;

  }


  /* ========================================================
     33. MANUALLY REMOVE GROUP INSTANCE
     ======================================================== */

  removeGroupInstance(

    session: DynamicFormSession,

    scope: DynamicFormScope,

    groupNodeId: string,

    instanceId: string

  ): void {

    this.assertActiveScope(session, scope);

    const node = scope.nodes.get(groupNodeId);

    if (!node || node.kind !== 'group') {

      throw new Error('Group not found.');

    }

    const generation = node.definition.generation;

    if (

      generation.kind !== 'manual'

      || !generation.allowRemove

    ) {

      throw new Error('Manual group removal is not allowed.');

    }

    if (

      node.instances.length <= generation.minInstances

    ) {

      throw new Error('Minimum group instance count reached.');

    }

    const index = node.instances.findIndex(

      instance => instance.instanceId === instanceId

    );

    if (index < 0) {

      throw new Error('Group instance not found.');

    }

    node.instances.splice(index, 1);

    node.formArray.removeAt(

      index,

      { emitEvent: false }

    );

    this.refresh(session);

  }


  /* ========================================================
     34. FIELD AND NODE REFERENCE RESOLUTION
     ======================================================== */

  private resolveScope(

    scope: DynamicFormScope,

    referenceScope: FieldReference['scope']

  ): DynamicFormScope {

    switch (referenceScope) {

      case 'root': {

        let root = scope;

        while (root.parent) {

          root = root.parent;

        }

        return root;

      }

      case 'currentGroup':

        return scope;

      case 'parentGroup':

        if (!scope.parent) {

          throw new Error('Parent group is not available.');

        }

        return scope.parent;

      default:

        throw new Error('Unsupported reference scope.');

    }

  }


  resolveFieldReference(

    scope: DynamicFormScope,

    reference: FieldReference

  ): DynamicFieldRuntime {

    const targetScope = this.resolveScope(

      scope,

      reference.scope

    );

    const node = targetScope.nodes.get(

      reference.fieldId

    );

    if (!node || node.kind !== 'field') {

      throw new Error(

        `Invalid field reference: ${reference.fieldId}`

      );

    }

    return node;

  }


  private resolveNodeReference(

    scope: DynamicFormScope,

    reference: NodeReference

  ): DynamicNodeRuntime {

    const targetScope = this.resolveScope(

      scope,

      reference.scope

    );

    const node = targetScope.nodes.get(

      reference.nodeId

    );

    if (!node) {

      throw new Error(

        `Invalid node reference: ${reference.nodeId}`

      );

    }

    return node;

  }


  getFieldValue(

    scope: DynamicFormScope,

    reference: FieldReference

  ): unknown {

    return this.resolveFieldReference(

      scope,

      reference

    ).control.value;

  }


  /* ========================================================
     35. DYNAMIC FIELD VALUE UPDATE
     ======================================================== */

  setFieldValue(

    session: DynamicFormSession,

    scope: DynamicFormScope,

    fieldId: string,

    value: unknown

  ): void {

    this.assertActiveScope(session, scope);

    const field = scope.nodes.get(fieldId);

    if (!field || field.kind !== 'field') {

      throw new Error('Field not found.');

    }

    if (

      field.definition.readOnly

      || field.definition.type === 'calculated'

      || field.disabled

      || !this.isNodeVisible(scope, field)

    ) {

      throw new Error('Field cannot be modified.');

    }

    if (

      !this.isValidFieldValue(

        field.definition.type,

        value

      )

    ) {

      throw new Error('Invalid field value type.');

    }

    field.control.setValue(

      this.clone(value)

    );

    field.control.markAsDirty();

  }


  /* ========================================================
     36. SAFE CONDITION EVALUATION
     ======================================================== */

  evaluateCondition(

    scope: DynamicFormScope,

    condition: RuleCondition

  ): boolean {

    switch (condition.kind) {

      case 'empty': {

        const value = this.getFieldValue(

          scope,

          condition.field

        );

        const empty = this.isEmpty(value);

        return condition.negate ? !empty : empty;

      }


      case 'all':

        return condition.conditions.every(

          child => this.evaluateCondition(scope, child)

        );


      case 'any':

        return condition.conditions.some(

          child => this.evaluateCondition(scope, child)

        );


      case 'not':

        return !this.evaluateCondition(

          scope,

          condition.condition

        );


      case 'comparison': {

        const left = this.getFieldValue(

          scope,

          condition.field

        );

        const right = condition.operand.kind === 'literal'

          ? condition.operand.value

          : this.getFieldValue(

              scope,

              condition.operand.reference

            );

        switch (condition.operator) {

          case 'equals':

            return this.valuesEqual(left, right);


          case 'notEquals':

            return !this.valuesEqual(left, right);


          case 'contains':

            if (

              typeof left === 'string'

              && typeof right === 'string'

            ) {

              return left.includes(right);

            }

            if (Array.isArray(left)) {

              return left.some(

                item => this.valuesEqual(item, right)

              );

            }

            return false;


          case 'greaterThan':

          case 'greaterOrEqual':

          case 'lessThan':

          case 'lessOrEqual': {

            const comparison = this.compareValues(

              left,

              right

            );

            if (comparison === null) {

              return false;

            }

            switch (condition.operator) {

              case 'greaterThan':

                return comparison > 0;

              case 'greaterOrEqual':

                return comparison >= 0;

              case 'lessThan':

                return comparison < 0;

              case 'lessOrEqual':

                return comparison <= 0;

            }

          }

          default:

            throw new Error('Unsupported comparison operator.');

        }

      }

      default:

        throw new Error('Unsupported condition type.');

    }

  }


  private valuesEqual(

    left: unknown,

    right: unknown

  ): boolean {

    if (left === right) {

      return true;

    }

    if (

      Array.isArray(left)

      && Array.isArray(right)

    ) {

      return (

        left.length === right.length

        && left.every(

          (value, index) =>

            this.valuesEqual(value, right[index])

        )

      );

    }

    if (

      this.isObject(left)

      && this.isObject(right)

    ) {

      const keys = Object.keys(left);

      return (

        keys.length === Object.keys(right).length

        && keys.every(

          key => this.hasOwn(right, key)

            && this.valuesEqual(left[key], right[key])

        )

      );

    }

    return false;

  }


  private compareValues(

    left: unknown,

    right: unknown

  ): number | null {

    if (

      this.isFiniteNumber(left)

      && this.isFiniteNumber(right)

    ) {

      return left < right ? -1 : left > right ? 1 : 0;

    }

    if (

      this.isDecimal(left)

      && this.isDecimal(right)

    ) {

      return this.compareDecimals(left, right);

    }

    if (

      typeof left === 'string'

      && typeof right === 'string'

    ) {

      return left < right ? -1 : left > right ? 1 : 0;

    }

    return null;

  }


  /* ========================================================
     37. RESET EFFECTIVE RUNTIME PROPERTIES

     Every rule pass starts from the original definition.
     This prevents conditional state from becoming permanent.
     ======================================================== */

  private resetEffectiveProperties(

    scopes: DynamicFormScope[]

  ): void {

    for (const scope of scopes) {

      for (const node of scope.nodes.values()) {

        node.visible = node.definition.hidden !== true;

        if (node.kind === 'field') {

          node.disabled =

            node.definition.disabled === true;

          node.validation = {

            ...node.definition.validation

          };
          node.validationMessages = {...node.definition.errorMessages} as Record<string,string>;

        }

      }

    }

  }


  /* ========================================================
     38. EXECUTE DECLARATIVE RULE ACTIONS
     ======================================================== */

  private executeRuleAction(

    scope: DynamicFormScope,

    action: RuleAction,

    errors: string[]

  ): void {

    switch (action.kind) {

      case 'setVisible':

        this.resolveNodeReference(

          scope,

          action.target

        ).visible = action.value;

        break;


      case 'setRequired':

        this.resolveFieldReference(

          scope,

          action.target

        ).validation['required'] = action.value;

        break;


      case 'setDisabled':

        this.resolveFieldReference(

          scope,

          action.target

        ).disabled = action.value;

        break;


      case 'setValue': {

        const field = this.resolveFieldReference(

          scope,

          action.target

        );

        if (field.definition.type === 'calculated') {

          throw new Error(

            'Calculated fields must be updated through expressions.'

          );

        }

        if (

          !this.isValidFieldValue(

            field.definition.type,

            action.value

          )

        ) {

          throw new Error(

            `Rule contains an invalid value for ${field.definition.label}.`

          );

        }

        field.control.setValue(

          this.clone(action.value),

          { emitEvent: false }

        );

        break;

      }


      case 'clearValue': {

        const field = this.resolveFieldReference(

          scope,

          action.target

        );

        field.control.setValue(

          this.getDefaultValue(field.definition.type),

          { emitEvent: false }

        );

        break;

      }


      case 'setValidation': {

        const field = this.resolveFieldReference(

          scope,

          action.target

        );

        if (

          !supportsValidation(

            field.definition.type,

            action.validation

          )

        ) {

          throw new Error(

            `${action.validation} is incompatible with ${field.definition.type}.`

          );

        }

        if (action.value === null) {

          delete field.validation[action.validation];
          delete field.validationMessages[action.validation];

        } else {

          if (

            !this.isValidValidationValue(

              action.validation,

              action.value

            )

          ) {

            throw new Error('Invalid conditional validation value.');

          }

          field.validation[action.validation] =

            this.clone(action.value);
          if (typeof action.message === 'string' && action.message.trim()) {
            field.validationMessages[action.validation] = action.message.trim();
          } else {
            const original = (field.definition.errorMessages as Record<string,string> | undefined)?.[action.validation];
            if (original === undefined) delete field.validationMessages[action.validation];
            else field.validationMessages[action.validation] = original;
          }

        }

        break;

      }


      case 'blockSubmission':

        errors.push(action.message);

        break;


      default:

        throw new Error('Unsupported rule action.');

    }

  }


  /* ========================================================
     39. EXECUTE FORM AND GROUP RULES

     Higher numerical priority is applied later.
     ======================================================== */

  private executeRules(

    scopes: DynamicFormScope[],

    errors: string[]

  ): void {

    const scheduled = scopes.flatMap(

      scope => scope.rules.map(

        rule => ({ scope, rule })

      )

    );

    scheduled.sort(

      (a, b) => a.rule.priority - b.rule.priority

    );

    const matchedActions = scheduled.map(

      ({ scope, rule }) => ({

        scope,

        actions: this.evaluateCondition(

          scope,

          rule.when

        )

          ? rule.then

          : rule.otherwise ?? []

      })

    );

    for (const { scope, actions } of matchedActions) {

      for (const action of actions) {

        this.executeRuleAction(

          scope,

          action,

          errors

        );

      }

    }

  }


  /* ========================================================
     40. SAFE MATHEMATICAL EXPRESSION EVALUATION

     No eval() or executable user-provided code.
     ======================================================== */

  evaluateExpression(

    scope: DynamicFormScope,

    expression: FormulaExpression

  ): number | null {

    switch (expression.kind) {

      case 'constant':

        return this.isFiniteNumber(expression.value)

          ? expression.value

          : null;


      case 'field': {

        const value = this.getFieldValue(

          scope,

          expression.reference

        );

        return this.isFiniteNumber(value)

          ? value

          : null;

      }


      case 'sum': {
        // Resolve the nearest owning scope, then read every active row.
        // The group ID identifies the group node, not the group template.
        let owner: DynamicFormScope | null = scope;
        while (owner && !owner.nodes.has(expression.groupId)) {
          owner = owner.parent;
        }
        const group = owner?.nodes.get(expression.groupId);
        if (!group || group.kind !== 'group') {
          throw new Error(`Invalid SUM group: ${expression.groupId}`);
        }
        let total = 0;
        for (const row of group.instances) {
          const field = row.nodes.get(expression.fieldId);
          if (!field || field.kind !== 'field') {
            throw new Error(`Invalid SUM field: ${expression.fieldId}`);
          }
          const value: unknown = field.control.value;
          if (value === null || value === undefined || value === '') {
            continue;
          }
          if (!this.isFiniteNumber(value)) {
            throw new Error('SUM requires numeric row values.');
          }
          total += value;
          if (!Number.isFinite(total)) {
            throw new Error('Invalid SUM result.');
          }
        }
        return total;
      }


      case 'binary': {

        const left = this.evaluateExpression(

          scope,

          expression.left

        );

        const right = this.evaluateExpression(

          scope,

          expression.right

        );

        if (left === null || right === null) {

          return null;

        }

        let result: number;

        switch (expression.operator) {

          case 'add':

            result = left + right;

            break;

          case 'subtract':

            result = left - right;

            break;

          case 'multiply':

            result = left * right;

            break;

          case 'divide':

            if (right === 0) {

              throw new Error('Division by zero is not allowed.');

            }

            result = left / right;

            break;

          default:

            throw new Error('Unsupported mathematical operator.');

        }

        if (!Number.isFinite(result)) {

          throw new Error('Invalid calculation result.');

        }

        return result;

      }

      default:

        throw new Error('Unsupported expression.');

    }

  }


  private executeCalculations(

    scopes: DynamicFormScope[]

  ): void {

    for (const scope of scopes) {

      for (const node of scope.nodes.values()) {

        if (

          node.kind !== 'field'

          || node.definition.type !== 'calculated'

        ) {

          continue;

        }

        const expression =

          node.definition.config.expression;

        const value = expression

          ? this.evaluateExpression(scope, expression)

          : null;

        node.control.setValue(

          value,

          { emitEvent: false }

        );

      }

    }

  }


  /* ========================================================
     41. AUTOMATIC RUNTIME GROUP GENERATION
     ======================================================== */

  private synchronizeGroups(

    session: DynamicFormSession,

    errors: string[]

  ): boolean {

    let changed = false;

    const scopes = this.getAllScopes(session.root);

    const budget = this.getRuntimeBudget(session);

    for (const scope of scopes) {

      // A previous resize may have removed this scope.

      if (!this.getAllScopes(session.root).includes(scope)) {

        continue;

      }

      for (const node of scope.nodes.values()) {

        if (node.kind !== 'group') {

          continue;

        }

        const generation = node.definition.generation;

        let desiredCount = node.instances.length;

        switch (generation.kind) {

          case 'single':

            desiredCount = 1;

            break;


          case 'conditional':

            desiredCount = this.evaluateCondition(

              scope,

              generation.when

            )

              ? 1

              : 0;

            break;


          case 'manual':

            continue;


          case 'count': {

            const count = this.getFieldValue(

              scope,

              generation.countField

            );

            if (count === null || count === '') {

              desiredCount = generation.minInstances;

              break;

            }

            if (

              !this.isNonNegativeInteger(count)

              || count < generation.minInstances

              || count > generation.maxInstances

            ) {

              errors.push(

                `${node.definition.label}: invalid instance count.`

              );

              continue;

            }

            desiredCount = count;

            break;

          }

        }


        // Generate additional group instances.

        while (node.instances.length < desiredCount) {

          this.appendGroupInstance(

            session.schema,

            node,

            {},

            budget

          );

          changed = true;

        }


        // Remove excess group instances.

        while (node.instances.length > desiredCount) {

          const index = node.instances.length - 1;

          node.instances.splice(index, 1);

          node.formArray.removeAt(

            index,

            { emitEvent: false }

          );

          changed = true;

        }

      }

    }

    return changed;

  }


  /* ========================================================
     42. EFFECTIVE VISIBILITY CHECKING

     Includes parent layouts and parent group visibility.
     ======================================================== */

  isNodeVisible(

    scope: DynamicFormScope,

    node: DynamicNodeRuntime

  ): boolean {

    if (!node.visible) {

      return false;

    }

    let layoutId = node.parentLayoutId;

    while (layoutId) {

      const layout = scope.nodes.get(layoutId);

      if (!layout || !layout.visible) {

        return false;

      }

      layoutId = layout.parentLayoutId;

    }

    if (scope.container && scope.parent) {

      return this.isNodeVisible(

        scope.parent,

        scope.container

      );

    }

    return true;

  }


  /* ========================================================
     43. RESOLVE AVAILABLE SELECTION OPTIONS
     ======================================================== */

  getFieldOptions(

    session: DynamicFormSession,

    scope: DynamicFormScope,

    field: FormField

  ): readonly FieldOption[] | undefined {

    if (

      field.type !== 'select'

      && field.type !== 'multiSelect'

      && field.type !== 'radio'

    ) {

      return undefined;

    }

    const source = field.config.source;

    if (source.kind === 'static') {

      return source.options;

    }

    if (source.kind === 'dependent') {
      const value = this.getFieldValue(scope, source.parent);
      if (value === null || value === undefined || typeof value === 'object') return [];
      const key = String(value);
      return Object.hasOwn(source.cases, key) ? source.cases[key] : [];
    }

    return session.externalData.resolveOptions?.(

      source,

      scope

    );

  }


  /* ========================================================
     44. FIELD VALUE VALIDATION
     ======================================================== */

  validateFieldValue(

    field: FormField,

    value: unknown,

    validation: Record<string, unknown> = {

      ...field.validation

    },

    options?: readonly FieldOption[],

    externalData: DynamicFormExternalData = {},
    effectiveMessages?: Record<string,string>

  ): ValidationErrors | null {

    const errors: ValidationErrors = {};

    const customMessages = effectiveMessages ?? (field.errorMessages as Record<string,string> | undefined);


    const addError = (

      key: string,

      message: string

    ): void => {

      errors[key] = customMessages?.[key] ?? message;

    };


    // Strict data type validation.

    if (!this.isValidFieldValue(field.type, value)) {

      addError(

        'invalidType',

        `Invalid value type for ${field.label}.`

      );

      return errors;

    }


    // Required validation.

    if (

      validation['required'] === true

      && this.isEmpty(value)

    ) {

      addError(

        'required',

        `${field.label} is required.`

      );

    }


    if (

      validation['mustBeTrue'] === true

      && value !== true

    ) {

      addError(

        'mustBeTrue',

        `${field.label} must be checked.`

      );

    }


    if (this.isEmpty(value)) {

      return Object.keys(errors).length

        ? errors

        : null;

    }


    /* ------------------------------------------------------
       STRING VALIDATIONS
       ------------------------------------------------------ */

    if (typeof value === 'string') {

      const minLength = validation['minLength'];

      const maxLength = validation['maxLength'];

      const pattern = validation['pattern'];

      if (

        typeof minLength === 'number'

        && value.length < minLength

      ) {

        addError(

          'minLength',

          `Minimum length is ${minLength} characters.`

        );

      }

      if (

        typeof maxLength === 'number'

        && value.length > maxLength

      ) {

        addError(

          'maxLength',

          `Maximum length is ${maxLength} characters.`

        );

      }

      if (typeof pattern === 'string') {

        try {

          if (

            value.length > 4096

            || !new RegExp(pattern).test(value)

          ) {

            addError(

              'pattern',

              'Value does not match the required format.'

            );

          }

        } catch {

          addError('pattern', 'Invalid pattern configuration.');

        }

      }


      // Email format.

      if (

        (

          field.type === 'email'

          || validation['email'] === true

        )

        && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)

      ) {

        addError('email', 'Enter a valid email address.');

      }


      // URL format.

      if (field.type === 'url') {

        try {

          const url = new URL(value);

          if (

            url.protocol !== 'https:'

            && url.protocol !== 'http:'

          ) {

            addError('url', 'Enter a valid HTTP or HTTPS URL.');

          }

        } catch {

          addError('url', 'Enter a valid URL.');

        }

      }

    }


    /* ------------------------------------------------------
       NUMERIC VALIDATIONS
       ------------------------------------------------------ */

    if (typeof value === 'number') {

      const min = validation['min'];

      const max = validation['max'];

      if (

        typeof min === 'number'

        && value < min

      ) {

        addError(

          'min',

          `Minimum permitted value is ${min}.`

        );

      }

      if (

        typeof max === 'number'

        && value > max

      ) {

        addError(

          'max',

          `Maximum permitted value is ${max}.`

        );

      }

    }


    /* ------------------------------------------------------
       CURRENCY VALIDATIONS
       ------------------------------------------------------ */

    if (

      field.type === 'currency'

      && this.isDecimal(value)

    ) {

      const min = validation['minAmount'];

      const max = validation['maxAmount'];

      if (

        this.isDecimal(min)

        && this.compareDecimals(value, min) < 0

      ) {

        addError(

          'minAmount',

          `Minimum permitted amount is ${min}.`

        );

      }

      if (

        this.isDecimal(max)

        && this.compareDecimals(value, max) > 0

      ) {

        addError(

          'maxAmount',

          `Maximum permitted amount is ${max}.`

        );

      }

    }


    /* ------------------------------------------------------
       DATE VALIDATIONS
       ------------------------------------------------------ */

    const validateDateBounds = (date: string): void => {

      const minDate = validation['minDate'];

      const maxDate = validation['maxDate'];

      if (

        typeof minDate === 'string'

        && date < minDate

      ) {

        addError(

          'minDate',

          `Date cannot be before ${minDate}.`

        );

      }

      if (

        typeof maxDate === 'string'

        && date > maxDate

      ) {

        addError(

          'maxDate',

          `Date cannot be after ${maxDate}.`

        );

      }

    };


    if (field.type === 'date') {

      if (!this.isValidDate(value)) {

        addError('invalidDate', 'Invalid date.');

      } else {

        validateDateBounds(value);

      }

    }


    if (field.type === 'datetime') {

      if (!this.isValidDateTime(value)) {

        addError('invalidDateTime', 'Invalid date and time.');

      } else if (typeof value === 'string') {

        validateDateBounds(value.slice(0, 10));

      }

    }


    if (field.type === 'dateRange' && this.isObject(value)) {

      const start = value['start'];

      const end = value['end'];

      if (

        !this.isValidDate(start)

        || !this.isValidDate(end)

      ) {

        addError('invalidDateRange', 'Invalid date range.');

      } else {

        if (start > end) {

          addError(

            'invalidDateRange',

            'End date cannot be before start date.'

          );

        }

        validateDateBounds(start);

        validateDateBounds(end);

      }

    }


    /* ------------------------------------------------------
       TIME VALIDATIONS
       ------------------------------------------------------ */

    if (field.type === 'time') {

      if (!this.isValidTime(value)) {

        addError('invalidTime', 'Invalid time.');

      } else {

        const normalize = (time: string) =>

          time.length === 5 ? `${time}:00` : time;

        const min = validation['minTime'];

        const max = validation['maxTime'];

        if (

          typeof min === 'string'

          && normalize(value) < normalize(min)

        ) {

          addError('minTime', `Time cannot be before ${min}.`);

        }

        if (

          typeof max === 'string'

          && normalize(value) > normalize(max)

        ) {

          addError('maxTime', `Time cannot be after ${max}.`);

        }

      }

    }


    /* ------------------------------------------------------
       SELECTION VALIDATIONS
       ------------------------------------------------------ */

    if (

      field.type === 'select'

      || field.type === 'radio'

      || field.type === 'multiSelect'

    ) {

      const selected = Array.isArray(value)

        ? value

        : [value];

      const available = options

        ?? (

          field.config.source.kind === 'static'

            ? field.config.source.options

            : undefined

        );

      if (!available) {

        addError(

          'optionsUnavailable',

          'Selection options are not available for validation.'

        );

      } else {

        const allowed = new Set(

          available.map(option => option.value)

        );

        if (

          selected.some(item => !allowed.has(item))

        ) {

          addError(

            'invalidOption',

            'One or more selected options are invalid.'

          );

        }

      }

      const min = validation['minSelections'];

      const max = validation['maxSelections'];

      if (

        typeof min === 'number'

        && selected.length < min

      ) {

        addError(

          'minSelections',

          `Select at least ${min} options.`

        );

      }

      if (

        typeof max === 'number'

        && selected.length > max

      ) {

        addError(

          'maxSelections',

          `Select no more than ${max} options.`

        );

      }

    }


    /* ------------------------------------------------------
       ATTACHMENT VALIDATIONS
       ------------------------------------------------------ */

    if (

      field.type === 'file'

      || field.type === 'image'

      || field.type === 'signature'

    ) {

      const files = Array.isArray(value)

        ? value

        : [value];

      const minFiles = validation['minFiles'];

      const maxFiles = validation['maxFiles'];

      const maxSize = validation['maxFileSizeBytes'];

      const mimeTypes = validation['allowedMimeTypes'];

      if (

        (

          field.type === 'file'

          || field.type === 'image'

        )

        && !field.config.multiple

        && files.length > 1

      ) {

        addError(

          'multipleFiles',

          'Only one attachment is allowed.'

        );

      }

      if (

        typeof minFiles === 'number'

        && files.length < minFiles

      ) {

        addError(

          'minFiles',

          `At least ${minFiles} files are required.`

        );

      }

      if (

        typeof maxFiles === 'number'

        && files.length > maxFiles

      ) {

        addError(

          'maxFiles',

          `Maximum ${maxFiles} files are permitted.`

        );

      }

      for (const file of files) {

        if (

          !this.isObject(file)

          || typeof file['id'] !== 'string'

        ) {

          continue;

        }

        const requiresMetadata =

          typeof maxSize === 'number'

          || Array.isArray(mimeTypes)

          || field.type === 'image';

        if (!requiresMetadata) {

          continue;

        }

        const metadata =

          externalData.resolveAttachmentMetadata?.(

            file['id']

          );

        if (!metadata) {

          addError(

            'attachmentMetadataUnavailable',

            'Attachment metadata is not available for validation.'

          );

          continue;

        }

        if (

          typeof maxSize === 'number'

          && metadata.sizeBytes > maxSize

        ) {

          addError(

            'maxFileSizeBytes',

            'Attachment exceeds the permitted file size.'

          );

        }

        if (

          Array.isArray(mimeTypes)

          && !mimeTypes.includes(metadata.mimeType)

        ) {

          addError(

            'allowedMimeTypes',

            'Attachment type is not permitted.'

          );

        }

        if (

          field.type === 'image'

          && !metadata.mimeType.startsWith('image/')

        ) {

          addError('invalidImage', 'Attachment must be an image.');

        }

      }

    }


    return Object.keys(errors).length

      ? errors

      : null;

  }


  /* ========================================================
     45. APPLY EFFECTIVE ANGULAR VALIDATORS
     ======================================================== */

  private applyValidators(

    session: DynamicFormSession

  ): void {

    const scopes = this.getAllScopes(session.root);

    for (const scope of scopes) {

      for (const node of scope.nodes.values()) {

        if (node.kind !== 'field') {

          continue;

        }

        const visible = this.isNodeVisible(scope, node);

        const inactive = node.disabled || !visible;

        if (inactive) {

          node.control.disable({

            emitEvent: false

          });

          continue;

        }

        if (node.control.disabled) {

          node.control.enable({

            emitEvent: false

          });

        }

        const rangeErrors = this.validateRanges(

          node.validation

        );

        node.control.setValidators(control => {

          if (rangeErrors.length) {

            return {

              invalidValidationConfiguration: rangeErrors

            };

          }

          return this.validateFieldValue(

            node.definition,

            control.value,

            node.validation,

            this.getFieldOptions(

              session,

              scope,

              node.definition

            ),

            session.externalData,
            node.validationMessages

          );

        });

        node.control.updateValueAndValidity({

          emitEvent: false

        });

      }

    }

    session.form.updateValueAndValidity({

      emitEvent: false

    });

  }


  /* ========================================================
     46. MAIN RUNTIME EXECUTION CYCLE

     1. Restore baseline properties
     2. Evaluate conditional rules
     3. Evaluate calculations
     4. Synchronize generated groups
     5. Apply effective validation

     Repeat until the runtime becomes stable.
     ======================================================== */

  refresh(session: DynamicFormSession): void {

    this.assertActiveSession(session);

    if (session.processing) {

      return;

    }

    session.processing = true;

    session.errors = [];

    try {

      let stable = false;

      const seen = new Set<string>();

      for (

        let pass = 0;

        pass < this.MAX_RULE_PASSES;

        pass++

      ) {

        const before = JSON.stringify(

          session.form.getRawValue()

        );

        if (seen.has(before)) {

          throw new Error(

            'Circular or unstable runtime rule execution detected.'

          );

        }

        seen.add(before);

        const errors: string[] = [];

        const scopes = this.getAllScopes(session.root);

        this.resetEffectiveProperties(scopes);

        // Resolve lookup-derived values before dependent rules and formulas.
        // The existing runtime stability loop handles generated detail rows.
        if (session.externalData.applyAutofill) {
          for (const scope of scopes) {
            session.externalData.applyAutofill(scope);
          }
        }

        this.executeRules(scopes, errors);

        this.executeCalculations(scopes);

        const groupsChanged = this.synchronizeGroups(

          session,

          errors

        );

        const after = JSON.stringify(

          session.form.getRawValue()

        );

        session.errors = [...new Set(errors)];

        if (

          before === after

          && !groupsChanged

        ) {

          stable = true;

          break;

        }

      }

      if (!stable) {

        throw new Error(

          'Runtime did not stabilize within the permitted rule passes.'

        );

      }

    } catch (error) {

      session.errors.push(

        error instanceof Error

          ? error.message

          : 'Unexpected form execution error.'

      );

    } finally {

      try {

        this.applyValidators(session);

      } catch (error) {

        session.errors.push(

          error instanceof Error

            ? error.message

            : 'Form validation execution failed.'

        );

      } finally {

        session.processing = false;

      }

    }

  }


  /* ========================================================
     47. FIELD ERROR COLLECTION
     ======================================================== */

  private getScopePath(

    scope: DynamicFormScope

  ): string {

    const parts: string[] = [];

    let current: DynamicFormScope | null = scope;

    while (current?.container) {

      parts.unshift(

        `${current.container.definition.key}[${current.instanceId}]`

      );

      current = current.parent;

    }

    return parts.join('.');

  }


  validateForm(

    session: DynamicFormSession

  ): DynamicFormValidationResult {

    this.assertActiveSession(session);

    this.refresh(session);

    const fieldErrors: Record<string, ValidationErrors> = {};

    for (

      const scope of this.getAllScopes(session.root)

    ) {

      const scopePath = this.getScopePath(scope);

      for (const node of scope.nodes.values()) {

        if (

          node.kind !== 'field'

          || node.control.disabled

        ) {

          continue;

        }

        if (node.control.errors) {

          const key = scopePath

            ? `${scopePath}.${node.definition.key}`

            : node.definition.key;

          fieldErrors[key] = node.control.errors;

        }

      }

    }

    return {

      valid:

        session.errors.length === 0

        && Object.keys(fieldErrors).length === 0

        && !session.form.pending

        && !session.form.invalid,

      errors: [...session.errors],

      fieldErrors

    };

  }


  /* ========================================================
     48. JSON SERIALIZATION

     Layout nodes are excluded.
     Repeating groups become nested JSON arrays.
     ======================================================== */

  private serializeScope(

    session: DynamicFormSession,

    scope: DynamicFormScope,

    includeInstanceId: boolean

  ): JsonObject {

    const result: JsonObject = {};

    if (includeInstanceId) {

      result['instanceId'] = scope.instanceId;

    }

    for (const node of scope.nodes.values()) {

      if (node.kind === 'layout') {

        continue;

      }

      const visible = this.isNodeVisible(

        scope,

        node

      );

      if (

        !visible

        && session.schema.settings.hiddenValuePolicy === 'exclude'

      ) {

        continue;

      }

      if (node.kind === 'field') {

        // Explicitly disabled fields are not submitted.

        if (node.disabled) {

          continue;

        }

        const value: unknown = node.control.value;

        if (

          !this.isValidFieldValue(

            node.definition.type,

            value

          )

          || !this.isJsonValue(value)

        ) {

          throw new Error(

            `Cannot serialize ${node.definition.label}.`

          );

        }

        result[node.definition.key] = this.clone(value);

      }


      if (node.kind === 'group') {

        result[node.definition.key] =

          node.instances.map(

            instance => this.serializeScope(

              session,

              instance,

              true

            )

          );

      }

    }

    return result;

  }


  serializeForm(

    session: DynamicFormSession

  ): JsonObject {

    this.assertActiveSession(session);

    return this.serializeScope(

      session,

      session.root,

      false

    );

  }


  /* ========================================================
     49. PREPARE VALIDATED FORM SUBMISSION

     Only creates the submission object.
     Does not perform an HTTP request.
     ======================================================== */

  prepareSubmission(

    session: DynamicFormSession,

    formId: string,

    formVersionId: string

  ): FormSubmission {

    session.form.markAllAsTouched();

    const validation = this.validateForm(session);

    if (!validation.valid) {

      throw new Error('Form contains validation errors.');

    }

    return {

      formId,

      formVersionId,

      data: this.serializeForm(session)

    };

  }


  /* ========================================================
     50. RESET FORM SESSION
     ======================================================== */

  resetForm(

    session: DynamicFormSession

  ): DynamicFormSession {

    this.assertActiveSession(session);

    const replacement = this.buildForm(

      session.schema,

      session.initialData,

      session.externalData

    );

    this.disposeForm(session);

    return replacement;

  }


  /* ========================================================
     51. CLEAN UP FORM SESSION

     Prevent memory leaks when a dynamic form is destroyed.
     ======================================================== */

  disposeForm(

    session: DynamicFormSession

  ): void {

    session.subscription?.unsubscribe();

    session.disposed = true;

  }

}
