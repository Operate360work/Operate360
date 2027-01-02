
/* ==========================================================
   UBOS - DYNAMIC FORM SCHEMA MODEL
   ========================================================== */


/* ==========================================================
   1. JSON COMPATIBLE DATA TYPES
   ========================================================== */

export type JsonPrimitive =
  | string
  | number
  | boolean
  | null;

export type JsonValue =
  | JsonPrimitive
  | JsonObject
  | JsonValue[];

export type JsonObject = {
  [key: string]: JsonValue;
};


/* ==========================================================
   2. SPECIAL FIELD VALUES
   ========================================================== */

export type AttachmentRef = {
  id: string;
  name: string;
};

export type DateRangeValue = {
  start: string;
  end: string;
};


/* ==========================================================
   3. FIELD VALUE TYPE MAPPING
   ========================================================== */

export interface FieldValueMap {

  text: string;
  textarea: string;
  email: string;
  phone: string;
  url: string;

  number: number | null;

  // Decimal strings avoid floating-point money storage.
  currency: string | null;

  percentage: number | null;

  date: string | null;
  time: string | null;
  datetime: string | null;
  dateRange: DateRangeValue | null;

  select: string | null;
  multiSelect: string[];
  radio: string | null;

  checkbox: boolean;
  toggle: boolean;

  file: AttachmentRef[];
  image: AttachmentRef[];
  signature: AttachmentRef | null;

  rating: number | null;
  slider: number | null;

  hidden: JsonPrimitive;
  calculated: number | null;

}

export type FieldType = keyof FieldValueMap;

export type FieldValue = FieldValueMap[FieldType];


/* ==========================================================
   4. VALIDATION VALUE TYPES
   ========================================================== */

export interface ValidationValueMap {

  required: boolean;

  minLength: number;
  maxLength: number;

  pattern: string;
  email: true;

  min: number;
  max: number;

  minAmount: string;
  maxAmount: string;

  minDate: string;
  maxDate: string;

  minTime: string;
  maxTime: string;

  minSelections: number;
  maxSelections: number;

  mustBeTrue: boolean;

  maxFileSizeBytes: number;
  allowedMimeTypes: string[];

  minFiles: number;
  maxFiles: number;

}

export type ValidationKey = keyof ValidationValueMap;


/* ==========================================================
   5. FIELD-SPECIFIC VALIDATION GROUPS
   ========================================================== */

type TextRules =
  | 'required'
  | 'minLength'
  | 'maxLength'
  | 'pattern';

type NumberRules =
  | 'required'
  | 'min'
  | 'max';

type DateRules =
  | 'required'
  | 'minDate'
  | 'maxDate';

type BooleanRules =
  | 'required'
  | 'mustBeTrue';

type FileRules =
  | 'required'
  | 'maxFileSizeBytes'
  | 'allowedMimeTypes'
  | 'minFiles'
  | 'maxFiles';


/* ==========================================================
   6. FIELD VALIDATION COMPATIBILITY MAP
   ========================================================== */

export interface FieldValidationKeyMap {

  text: TextRules;

  textarea: TextRules;

  email: TextRules | 'email';

  phone: TextRules;

  url: TextRules;

  number: NumberRules;

  currency:
    | 'required'
    | 'minAmount'
    | 'maxAmount';

  percentage: NumberRules;

  date: DateRules;

  time:
    | 'required'
    | 'minTime'
    | 'maxTime';

  datetime: DateRules;

  dateRange: DateRules;

  select: 'required';

  multiSelect:
    | 'required'
    | 'minSelections'
    | 'maxSelections';

  radio: 'required';

  checkbox: BooleanRules;

  toggle: BooleanRules;

  file: FileRules;

  image: FileRules;

  signature:
    | 'required'
    | 'maxFileSizeBytes'
    | 'allowedMimeTypes';

  rating: NumberRules;

  slider: NumberRules;

  hidden: 'required';

  calculated: NumberRules;

}


/* ==========================================================
   7. STRICT FIELD VALIDATION TYPE
   ========================================================== */

export type FieldValidation<T extends FieldType> =

  Partial<
    Pick<
      ValidationValueMap,
      FieldValidationKeyMap[T]
    >
  >

  &

  Partial<
    Record<
      Exclude<
        ValidationKey,
        FieldValidationKeyMap[T]
      >,
      never
    >
  >;


/* ==========================================================
   8. FIELD VALIDATION ERROR MESSAGES
   ========================================================== */

export type FieldErrorMessages<T extends FieldType> =

  Partial<
    Record<
      FieldValidationKeyMap[T],
      string
    >
  >

  &

  Partial<
    Record<
      Exclude<
        ValidationKey,
        FieldValidationKeyMap[T]
      >,
      never
    >
  >;


/* ==========================================================
   9. FIELD OPTIONS
   ========================================================== */

export interface FieldOption {

  label: string;

  value: string;

}


/* ==========================================================
   10. FIELD REFERENCES
   ========================================================== */

export type FieldReference = {

  scope:
    | 'root'
    | 'currentGroup'
    | 'parentGroup';

  fieldId: string;

};


/* ==========================================================
   11. STATIC AND DYNAMIC OPTION SOURCES
   ========================================================== */

export type OptionSource =

  | {
      kind: 'static';

      options: FieldOption[];
    }

  | {
      kind: 'dependent';
      parent: FieldReference;
      /** Parent stored value -> options for this field. */
      cases: Record<string, FieldOption[]>;
    }
  | {
      kind: 'registered';

      sourceId: string;

      parameters?: Record<
        string,
        FieldReference
      >;
    };


/* ==========================================================
   12. SAFE FORMULA EXPRESSIONS
   ========================================================== */

export type FormulaExpression =

  | {
      kind: 'constant';

      value: number;
    }

  | {
      kind: 'field';

      reference: FieldReference;
    }

  | {
      kind: 'sum';
      groupId: string;
      fieldId: string;
    }

  | {
      kind: 'binary';

      operator:
        | 'add'
        | 'subtract'
        | 'multiply'
        | 'divide';

      left: FormulaExpression;

      right: FormulaExpression;
    };


/* ==========================================================
   13. COMMON FIELD CONFIGURATIONS
   ========================================================== */

interface TextConfig {

  placeholder?: string;

}

interface NumericConfig {

  placeholder?: string;

  step?: number;

  precision?: number;

}

interface SelectionConfig {

  source: OptionSource;

  placeholder?: string;

}

interface FileConfig {

  multiple: boolean;

}


/* ==========================================================
   14. FIELD-SPECIFIC CONFIGURATION MAP
   ========================================================== */

export interface FieldConfigMap {

  text: TextConfig;

  textarea: TextConfig & {
    rows?: number;
  };

  email: TextConfig;

  phone: TextConfig;

  url: TextConfig;

  number: NumericConfig;

  currency: NumericConfig & {
    currencyCode?: string;
  };

  percentage: NumericConfig;

  date: Record<never, never>;

  time: Record<never, never>;

  datetime: Record<never, never>;

  dateRange: Record<never, never>;

  select: SelectionConfig;

  multiSelect: SelectionConfig;

  radio: {
    source: OptionSource;
  };

  checkbox: Record<never, never>;

  toggle: Record<never, never>;

  file: FileConfig;

  image: FileConfig;

  signature: Record<never, never>;

  rating: {
    step?: number;
  };

  slider: {
    step?: number;
  };

  hidden: Record<never, never>;

  calculated: {
    expression: FormulaExpression | null;
  };

}

export type ConfigKey = {

  [T in FieldType]: keyof FieldConfigMap[T];

}[FieldType];


/* ==========================================================
   15. STRICT FIELD CONFIGURATION TYPE
   ========================================================== */

export type FieldConfig<T extends FieldType> =

  FieldConfigMap[T]

  &

  Partial<
    Record<
      Exclude<
        ConfigKey,
        keyof FieldConfigMap[T]
      >,
      never
    >
  >;


/* ==========================================================
   16. NODE LAYOUT
   ========================================================== */

export interface NodeLayout {

  columnSpan?: number;

}


/* ==========================================================
   17. COMMON BASE NODE
   ========================================================== */

interface BaseNode {

  id: string;

  label: string;

  hidden?: boolean;

  layout?: NodeLayout;

}


/* ==========================================================
   18. DYNAMIC FORM FIELD
   ========================================================== */

export type FormField<
  T extends FieldType = FieldType
> = {

  [K in T]: BaseNode & {

    kind: 'field';

    key: string;

    type: K;

    config: FieldConfig<K>;

    defaultValue?: FieldValueMap[K];

    validation?: FieldValidation<K>;

    errorMessages?: FieldErrorMessages<K>;

    description?: string;

    disabled?: boolean;

    readOnly?: boolean;

  };

}[T];


/* ==========================================================
   19. RUNTIME GROUP GENERATION MODES
   ========================================================== */

export type GroupGeneration =

  // A single group instance
  | {
      kind: 'single';
    }

  // Generate a group based on a condition
  | {
      kind: 'conditional';

      when: RuleCondition;
    }

  // Allow users to add or remove groups
  | {
      kind: 'manual';

      minInstances: number;

      maxInstances: number;

      initialInstances: number;

      allowAdd: boolean;

      allowRemove: boolean;
    }

  // Generate groups based on another field's value
  | {
      kind: 'count';

      countField: FieldReference;

      minInstances: number;

      maxInstances: number;
    };


/* ==========================================================
   20. GROUP NODE
   ========================================================== */

export interface GroupNode extends BaseNode {

  kind: 'group';

  presentation?: 'table';

  key: string;

  templateId: string;

  generation: GroupGeneration;

}


/* ==========================================================
   21. LAYOUT NODE
   ========================================================== */

export interface LayoutNode extends BaseNode {

  kind: 'layout';

  type:
    | 'heading'
    | 'paragraph'
    | 'divider'
    | 'section'
    | 'columns';

  content?: string;

  columns?: number;

  children?: FormNode[];

}


/* ==========================================================
   22. UNIVERSAL FORM NODE
   ========================================================== */

export type FormNode =

  | FormField

  | GroupNode

  | LayoutNode;


/* ==========================================================
   23. RULE OPERANDS
   ========================================================== */

export type RuleOperand =

  | {
      kind: 'literal';

      value: JsonValue;
    }

  | {
      kind: 'field';

      reference: FieldReference;
    };


/* ==========================================================
   24. CONDITIONAL RULE STRUCTURE
   ========================================================== */

export type RuleCondition =

  // Compare a field against a value or another field
  | {
      kind: 'comparison';

      field: FieldReference;

      operator:
        | 'equals'
        | 'notEquals'
        | 'greaterThan'
        | 'greaterOrEqual'
        | 'lessThan'
        | 'lessOrEqual'
        | 'contains';

      operand: RuleOperand;
    }

  // Check whether a value is empty
  | {
      kind: 'empty';

      field: FieldReference;

      negate?: boolean;
    }

  // AND / OR conditions
  | {
      kind: 'all' | 'any';

      conditions: RuleCondition[];
    }

  // Reverse a condition
  | {
      kind: 'not';

      condition: RuleCondition;
    };


/* ==========================================================
   25. NODE REFERENCES
   ========================================================== */

export type NodeReference = {

  scope: FieldReference['scope'];

  nodeId: string;

};


/* ==========================================================
   26. STRICT VALIDATION RULE ACTION
   ========================================================== */

export type SetValidationAction = {

  [K in ValidationKey]: {

    kind: 'setValidation';

    target: FieldReference;

    validation: K;

    value: ValidationValueMap[K] | null;

    // Optional custom message for the effective conditional validation.
    message?: string;

  };

}[ValidationKey];


/* ==========================================================
   27. SUPPORTED RULE ACTIONS
   ========================================================== */

export type RuleAction =

  | {
      kind: 'setVisible';

      target: NodeReference;

      value: boolean;
    }

  | {
      kind:
        | 'setRequired'
        | 'setDisabled';

      target: FieldReference;

      value: boolean;
    }

  | {
      kind: 'setValue';

      target: FieldReference;

      value: JsonValue;
    }

  | {
      kind: 'clearValue';

      target: FieldReference;
    }

  | {
      kind: 'blockSubmission';

      message: string;
    }

  | SetValidationAction;


/* ==========================================================
   28. FORM RULE DEFINITION
   ========================================================== */

export interface FormRule {

  id: string;

  name: string;

  priority: number;

  when: RuleCondition;

  then: RuleAction[];

  otherwise?: RuleAction[];

}


/* ==========================================================
   29. REUSABLE GROUP TEMPLATE
   ========================================================== */

export interface GroupTemplate {

  id: string;

  name: string;

  nodes: FormNode[];

  rules: FormRule[];

}


/* ==========================================================
   30. MASTER FORM SCHEMA

   This complete definition will be stored as JSONB.
   ========================================================== */

export interface FormSchema {

  /** Versioned server-side model binding. Null denotes a standalone form. */
  modelBinding?: { modelId:string; modelVersion:number; fields:Record<string,string|null>; details?: Record<string,{modelId:string;modelVersion:number;relationshipId:string;fields:Record<string,string|null>}> } | null;

  schemaVersion: 1;

  metadata: {

    name: string;

    code: string;

    description?: string;

    moduleCode?: string;

  };

  settings: {

    submitLabel: string;

    successMessage?: string;

    columns: number;
    /** Render visible root sections as steps without changing data scopes. */
    stepSections?: boolean;

    hiddenValuePolicy:
      | 'exclude'
      | 'retain';

  };

  nodes: FormNode[];

  groupTemplates: Record<
    string,
    GroupTemplate
  >;

  rules: FormRule[];

}


/* ==========================================================
   31. RUNTIME GROUP INSTANCE

   Each generated group maintains its own identity.
   ========================================================== */

export interface RuntimeGroupInstance {

  instanceId: string;

  groupNodeId: string;

  templateId: string;

  parentInstanceId: string | null;

}


/* ==========================================================
   32. INDEPENDENT RUNTIME FIELD STATE
   ========================================================== */

export type RuntimeFieldState<
  T extends FieldType = FieldType
> = {

  [K in T]: {

    fieldId: string;

    type: K;

    instancePath: string[];

    value: FieldValueMap[K];

    visible: boolean;

    disabled: boolean;

    required: boolean;

    dirty: boolean;

    touched: boolean;

    errors: string[];

  };

}[T];


/* ==========================================================
   33. FORM SUBMISSION

   Submitted data is stored separately from the schema.
   ========================================================== */

export interface FormSubmission {

  formId: string;

  formVersionId: string;

  data: JsonObject;

}
