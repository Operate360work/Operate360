
/* ==========================================================
   UBOS - DYNAMIC FORM FIELD REGISTRY
   ========================================================== */

import type {

  FieldType,
  FieldValueMap,
  FieldConfigMap,
  FieldConfig,
  FieldValidationKeyMap,
  ValidationKey,
  ConfigKey

} from '../models/dynamic-form-schema.model';


/* ==========================================================
   1. FIELD CATEGORIES
   ========================================================== */

export type FieldCategory =

  | 'basic'

  | 'selection'

  | 'dateTime'

  | 'business'

  | 'advanced'

  | 'system';


/* ==========================================================
   2. FIELD REGISTRY ENTRY
   ========================================================== */

export interface FieldRegistryEntry<
  T extends FieldType
> {

  readonly label: string;

  readonly category: FieldCategory;

  readonly supportedValidations:
    readonly FieldValidationKeyMap[T][];

  readonly supportedConfigKeys:
    readonly (keyof FieldConfigMap[T])[];

  readonly createDefaultValue:
    () => FieldValueMap[T];

  readonly createDefaultConfig:
    () => FieldConfig<T>;

}


/* ==========================================================
   3. STRICT FIELD REGISTRY TYPE
   ========================================================== */

export type FieldRegistry = {

  readonly [T in FieldType]:
    FieldRegistryEntry<T>;

};


/* ==========================================================
   4. REUSABLE VALIDATION COLLECTIONS
   ========================================================== */

const TEXT = [

  'required',
  'minLength',
  'maxLength',
  'pattern'

] as const;


const NUMBER = [

  'required',
  'min',
  'max'

] as const;


const DATE = [

  'required',
  'minDate',
  'maxDate'

] as const;


const BOOLEAN = [

  'required',
  'mustBeTrue'

] as const;


const FILE = [

  'required',
  'maxFileSizeBytes',
  'allowedMimeTypes',
  'minFiles',
  'maxFiles'

] as const;


/* ==========================================================
   5. CENTRAL FIELD REGISTRY
   ========================================================== */

export const FIELD_REGISTRY: FieldRegistry = {


  /* ========================================================
     BASIC - TEXT INPUT
     ======================================================== */

  text: {

    label: 'Text Input',

    category: 'basic',

    supportedValidations: TEXT,

    supportedConfigKeys: [

      'placeholder'

    ],

    createDefaultValue: () => '',

    createDefaultConfig: () => ({})

  },


  /* ========================================================
     BASIC - TEXT AREA
     ======================================================== */

  textarea: {

    label: 'Text Area',

    category: 'basic',

    supportedValidations: TEXT,

    supportedConfigKeys: [

      'placeholder',
      'rows'

    ],

    createDefaultValue: () => '',

    createDefaultConfig: () => ({

      rows: 3

    })

  },


  /* ========================================================
     BASIC - EMAIL
     ======================================================== */

  email: {

    label: 'Email',

    category: 'basic',

    supportedValidations: [

      ...TEXT,
      'email'

    ],

    supportedConfigKeys: [

      'placeholder'

    ],

    createDefaultValue: () => '',

    createDefaultConfig: () => ({})

  },


  /* ========================================================
     BASIC - PHONE NUMBER
     ======================================================== */

  phone: {

    label: 'Phone Number',

    category: 'basic',

    supportedValidations: TEXT,

    supportedConfigKeys: [

      'placeholder'

    ],

    createDefaultValue: () => '',

    createDefaultConfig: () => ({})

  },


  /* ========================================================
     BASIC - URL
     ======================================================== */

  url: {

    label: 'URL',

    category: 'basic',

    supportedValidations: TEXT,

    supportedConfigKeys: [

      'placeholder'

    ],

    createDefaultValue: () => '',

    createDefaultConfig: () => ({})

  },


  /* ========================================================
     BASIC - NUMBER
     ======================================================== */

  number: {

    label: 'Number',

    category: 'basic',

    supportedValidations: NUMBER,

    supportedConfigKeys: [

      'placeholder',
      'step',
      'precision'

    ],

    createDefaultValue: () => null,

    createDefaultConfig: () => ({})

  },


  /* ========================================================
     BUSINESS - CURRENCY
     ======================================================== */

  currency: {

    label: 'Currency',

    category: 'business',

    supportedValidations: [

      'required',
      'minAmount',
      'maxAmount'

    ],

    supportedConfigKeys: [

      'placeholder',
      'step',
      'precision',
      'currencyCode'

    ],

    createDefaultValue: () => null,

    createDefaultConfig: () => ({

      precision: 2

    })

  },


  /* ========================================================
     BUSINESS - PERCENTAGE
     ======================================================== */

  percentage: {

    label: 'Percentage',

    category: 'business',

    supportedValidations: NUMBER,

    supportedConfigKeys: [

      'placeholder',
      'step',
      'precision'

    ],

    createDefaultValue: () => null,

    createDefaultConfig: () => ({})

  },


  /* ========================================================
     DATE AND TIME - DATE PICKER
     ======================================================== */

  date: {

    label: 'Date',

    category: 'dateTime',

    supportedValidations: DATE,

    supportedConfigKeys: [],

    createDefaultValue: () => null,

    createDefaultConfig: () => ({})

  },


  /* ========================================================
     DATE AND TIME - TIME PICKER
     ======================================================== */

  time: {

    label: 'Time',

    category: 'dateTime',

    supportedValidations: [

      'required',
      'minTime',
      'maxTime'

    ],

    supportedConfigKeys: [],

    createDefaultValue: () => null,

    createDefaultConfig: () => ({})

  },


  /* ========================================================
     DATE AND TIME - DATETIME
     ======================================================== */

  datetime: {

    label: 'Date and Time',

    category: 'dateTime',

    supportedValidations: DATE,

    supportedConfigKeys: [],

    createDefaultValue: () => null,

    createDefaultConfig: () => ({})

  },


  /* ========================================================
     DATE AND TIME - DATE RANGE
     ======================================================== */

  dateRange: {

    label: 'Date Range',

    category: 'dateTime',

    supportedValidations: DATE,

    supportedConfigKeys: [],

    createDefaultValue: () => null,

    createDefaultConfig: () => ({})

  },


  /* ========================================================
     SELECTION - DROPDOWN
     ======================================================== */

  select: {

    label: 'Dropdown',

    category: 'selection',

    supportedValidations: [

      'required'

    ],

    supportedConfigKeys: [

      'source',
      'placeholder'

    ],

    createDefaultValue: () => null,

    createDefaultConfig: () => ({

      source: {

        kind: 'static',

        options: []

      }

    })

  },


  /* ========================================================
     SELECTION - MULTI SELECT
     ======================================================== */

  multiSelect: {

    label: 'Multi-select',

    category: 'selection',

    supportedValidations: [

      'required',
      'minSelections',
      'maxSelections'

    ],

    supportedConfigKeys: [

      'source',
      'placeholder'

    ],

    createDefaultValue: () => [],

    createDefaultConfig: () => ({

      source: {

        kind: 'static',

        options: []

      }

    })

  },


  /* ========================================================
     SELECTION - RADIO BUTTONS
     ======================================================== */

  radio: {

    label: 'Radio Buttons',

    category: 'selection',

    supportedValidations: [

      'required'

    ],

    supportedConfigKeys: [

      'source'

    ],

    createDefaultValue: () => null,

    createDefaultConfig: () => ({

      source: {

        kind: 'static',

        options: []

      }

    })

  },


  /* ========================================================
     SELECTION - CHECKBOX
     ======================================================== */

  checkbox: {

    label: 'Checkbox',

    category: 'selection',

    supportedValidations: BOOLEAN,

    supportedConfigKeys: [],

    createDefaultValue: () => false,

    createDefaultConfig: () => ({})

  },


  /* ========================================================
     SELECTION - TOGGLE
     ======================================================== */

  toggle: {

    label: 'Toggle',

    category: 'selection',

    supportedValidations: BOOLEAN,

    supportedConfigKeys: [],

    createDefaultValue: () => false,

    createDefaultConfig: () => ({})

  },


  /* ========================================================
     ADVANCED - FILE UPLOAD
     ======================================================== */

  file: {

    label: 'File Upload',

    category: 'advanced',

    supportedValidations: FILE,

    supportedConfigKeys: [

      'multiple'

    ],

    createDefaultValue: () => [],

    createDefaultConfig: () => ({

      multiple: false

    })

  },


  /* ========================================================
     ADVANCED - IMAGE UPLOAD
     ======================================================== */

  image: {

    label: 'Image Upload',

    category: 'advanced',

    supportedValidations: FILE,

    supportedConfigKeys: [

      'multiple'

    ],

    createDefaultValue: () => [],

    createDefaultConfig: () => ({

      multiple: false

    })

  },


  /* ========================================================
     ADVANCED - SIGNATURE
     ======================================================== */

  signature: {

    label: 'Signature',

    category: 'advanced',

    supportedValidations: [

      'required',
      'maxFileSizeBytes',
      'allowedMimeTypes'

    ],

    supportedConfigKeys: [],

    createDefaultValue: () => null,

    createDefaultConfig: () => ({})

  },


  /* ========================================================
     ADVANCED - RATING
     ======================================================== */

  rating: {

    label: 'Rating',

    category: 'advanced',

    supportedValidations: NUMBER,

    supportedConfigKeys: [

      'step'

    ],

    createDefaultValue: () => null,

    createDefaultConfig: () => ({

      step: 1

    })

  },


  /* ========================================================
     ADVANCED - SLIDER
     ======================================================== */

  slider: {

    label: 'Slider',

    category: 'advanced',

    supportedValidations: NUMBER,

    supportedConfigKeys: [

      'step'

    ],

    createDefaultValue: () => null,

    createDefaultConfig: () => ({

      step: 1

    })

  },


  /* ========================================================
     SYSTEM - HIDDEN FIELD
     ======================================================== */

  hidden: {

    label: 'Hidden Field',

    category: 'system',

    supportedValidations: [

      'required'

    ],

    supportedConfigKeys: [],

    createDefaultValue: () => null,

    createDefaultConfig: () => ({})

  },


  /* ========================================================
     SYSTEM - CALCULATED FIELD
     ======================================================== */

  calculated: {

    label: 'Calculated Field',

    category: 'system',

    supportedValidations: NUMBER,

    supportedConfigKeys: [

      'expression'

    ],

    createDefaultValue: () => null,

    createDefaultConfig: () => ({

      expression: null

    })

  }

};


/* ==========================================================
   6. CHECK WHETHER A FIELD TYPE IS SUPPORTED
   ========================================================== */

export function isFieldType(

  value: unknown

): value is FieldType {

  return (

    typeof value === 'string'

    &&

    Object.prototype.hasOwnProperty.call(

      FIELD_REGISTRY,

      value

    )

  );

}


/* ==========================================================
   7. GET FIELD REGISTRY ENTRY
   ========================================================== */

export function getFieldRegistryEntry<
  T extends FieldType
>(

  type: T

): FieldRegistry[T] {

  return FIELD_REGISTRY[type];

}


/* ==========================================================
   8. CHECK VALIDATION COMPATIBILITY
   ========================================================== */

export function supportsValidation(

  type: FieldType,

  key: string

): key is ValidationKey {

  const keys: readonly string[] =

    FIELD_REGISTRY[type].supportedValidations;

  return keys.includes(key);

}


/* ==========================================================
   9. CHECK CONFIGURATION COMPATIBILITY
   ========================================================== */

export function supportsConfigKey(

  type: FieldType,

  key: string

): key is ConfigKey {

  const keys: readonly string[] =

    FIELD_REGISTRY[type].supportedConfigKeys;

  return keys.includes(key);

}
