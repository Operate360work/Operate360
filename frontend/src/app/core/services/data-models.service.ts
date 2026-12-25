import { Injectable, signal } from '@angular/core';

export type StorageStrategy = 'strict' | 'jsonb' | 'hybrid';

export type FieldType =
  | 'uuid'
  | 'text'
  | 'integer'
  | 'decimal'
  | 'boolean'
  | 'date'
  | 'datetime';

export interface ModelField {
  id: string;
  label: string;
  key: string;
  type: FieldType;
  storage: 'column' | 'jsonb';

  primaryKey: boolean;
  required: boolean;
  unique: boolean;
  indexed: boolean;

  system: boolean;
  deprecated: boolean;
}

export interface ModelRelationship {
  id: string;
  fieldId: string;
  targetModelId: string;
  targetFieldId: string;
  type: 'many-to-one' | 'one-to-one';
}

export interface ModelSchema {
  name: string;
  key: string;
  description: string;
  strategy: StorageStrategy;
  fields: ModelField[];
  relationships: ModelRelationship[];
}

export interface ModelVersion {
  version: number;
  publishedAt: string;
  schema: ModelSchema;
}

export interface DataModel extends ModelSchema {
  id: string;
  archived: boolean;
  updatedAt: string;
  versions: ModelVersion[];
}

@Injectable({
  providedIn: 'root'
})
export class DataModelService {

  private readonly modelState = signal<DataModel[]>([]);

  readonly models = this.modelState.asReadonly();

  constructor() {

    const category = this.createModel();

    category.name = 'Product Category';
    category.key = 'categories';

    category.fields.push({
      ...this.createField(),
      label: 'Category Name',
      key: 'category_name',
      required: true
    });

    this.publish(category);

    const product = this.createModel();

    product.name = 'Product Master';
    product.key = 'products';

    product.fields.push(
      {
        ...this.createField(),
        label: 'Product Name',
        key: 'product_name',
        required: true
      },
      {
        ...this.createField(),
        label: 'Product Code',
        key: 'product_code',
        unique: true
      },
      {
        ...this.createField(),
        label: 'GSM',
        key: 'gsm',
        type: 'integer',
        storage: 'jsonb'
      }
    );

    this.publish(product);
  }


  // ==========================================
  // FIELD CREATION
  // ==========================================

  createField(
    storage: 'column' | 'jsonb' = 'column'
  ): ModelField {

    return {
      id: crypto.randomUUID(),
      label: '',
      key: '',
      type: 'text',
      storage,

      primaryKey: false,
      required: false,
      unique: false,
      indexed: false,

      system: false,
      deprecated: false
    };
  }


  // ==========================================
  // MODEL CREATION
  // ==========================================

  createModel(): DataModel {

    return {
      id: crypto.randomUUID(),
      name: '',
      key: '',
      description: '',
      strategy: 'hybrid',
      archived: false,
      updatedAt: new Date().toISOString(),

      versions: [],
      relationships: [],

      fields: [
        {
          ...this.createField(),
          label: 'ID',
          key: 'id',
          type: 'uuid',
          primaryKey: true,
          required: true,
          unique: true,
          indexed: true,
          system: true
        },
        {
          ...this.createField(),
          label: 'Organization ID',
          key: 'organization_id',
          type: 'uuid',
          required: true,
          indexed: true,
          system: true
        }
      ]
    };
  }


  // ==========================================
  // MODEL RETRIEVAL
  // ==========================================

  getModel(id: string): DataModel | undefined {

    const model = this.modelState().find(
      item => item.id === id
    );

    return model
      ? structuredClone(model)
      : undefined;
  }


  // ==========================================
  // SAVE MODEL
  // ==========================================

  save(model: DataModel): DataModel {

    const copy = structuredClone(model);

    copy.updatedAt = new Date().toISOString();

    this.modelState.update(models => {

      const exists = models.some(
        item => item.id === copy.id
      );

      return exists
        ? models.map(
            item => item.id === copy.id
              ? copy
              : item
          )
        : [copy, ...models];
    });

    return structuredClone(copy);
  }


  // ==========================================
  // SCHEMA SNAPSHOT
  // ==========================================

  snapshot(model: DataModel): ModelSchema {

    return structuredClone({
      name: model.name,
      key: model.key,
      description: model.description,
      strategy: model.strategy,
      fields: model.fields,
      relationships: model.relationships
    });
  }


  // ==========================================
  // MODEL STATUS
  // ==========================================

  getStatus(model: DataModel): string {

    if (model.archived) {
      return 'Archived';
    }

    if (!model.versions.length) {
      return 'Draft';
    }

    const latest = model.versions.at(-1);

    return JSON.stringify(latest?.schema) ===
      JSON.stringify(this.snapshot(model))

      ? 'Published'

      : 'Unpublished Changes';
  }


  // ==========================================
  // PRIMARY KEY MANAGEMENT
  // ==========================================

  getPrimaryKeys(model: ModelSchema): ModelField[] {

    return model.fields.filter(
      field =>
        field.primaryKey &&
        !field.deprecated
    );
  }


  isUniqueKey(
    model: ModelSchema,
    field: ModelField
  ): boolean {

    const primaryKeys = this.getPrimaryKeys(model);

    return (
      !field.deprecated &&
      field.storage === 'column' &&
      (
        field.unique ||
        (
          field.primaryKey &&
          primaryKeys.length === 1
        )
      )
    );
  }


  // ==========================================
  // RELATIONSHIP TARGET FIELDS
  // ==========================================

  getReferenceFields(modelId: string): ModelField[] {

    const model = this.models().find(
      item =>
        item.id === modelId &&
        !item.archived &&
        item.versions.length > 0
    );

    const schema = model?.versions.at(-1)?.schema;

    if (!schema) {
      return [];
    }

    return schema.fields.filter(
      field => this.isUniqueKey(schema, field)
    );
  }


  // ==========================================
  // DATA TYPE COMPATIBILITY
  // ==========================================

  areCompatibleFields(
    source: ModelField,
    target: ModelField
  ): boolean {

    return (
      !source.deprecated &&
      !target.deprecated &&
      source.storage === 'column' &&
      target.storage === 'column' &&
      source.type === target.type
    );
  }


  // ==========================================
  // MODEL VALIDATION
  // ==========================================

  validate(model: DataModel): string[] {

    const errors: string[] = [];

    const keyPattern = /^[a-z][a-z0-9_]{0,62}$/;

    const fieldKeys = new Set<string>();

    const activeFields = model.fields.filter(
      field => !field.deprecated
    );

    const primaryKeys = this.getPrimaryKeys(model);


    // ----------------------------------------
    // MODEL VALIDATION
    // ----------------------------------------

    if (model.archived) {
      errors.push('Archived models cannot be published.');
    }

    if (!model.name.trim()) {
      errors.push('Model name is required.');
    }

    if (!keyPattern.test(model.key)) {
      errors.push('Enter a valid model key.');
    }

    if (
      this.models().some(item =>
        item.id !== model.id &&
        item.key === model.key
      )
    ) {
      errors.push('Model key already exists.');
    }


    // ----------------------------------------
    // SYSTEM FIELD VALIDATION
    // ----------------------------------------

    const systemId = activeFields.find(
      field => field.system && field.key === 'id'
    );

    const organizationId = activeFields.find(
      field =>
        field.system &&
        field.key === 'organization_id'
    );

    if (
      !systemId ||
      systemId.type !== 'uuid' ||
      systemId.storage !== 'column' ||
      !systemId.required ||
      !systemId.unique
    ) {

      errors.push(
        'The system ID must remain a required, unique UUID column.'
      );
    }

    if (
      !organizationId ||
      organizationId.type !== 'uuid' ||
      organizationId.storage !== 'column' ||
      !organizationId.required ||
      !organizationId.indexed ||
      organizationId.primaryKey
    ) {

      errors.push(
        'Organization ID must remain a protected, indexed UUID column.'
      );
    }


    // ----------------------------------------
    // FIELD VALIDATION
    // ----------------------------------------

    for (const field of model.fields) {

      if (!field.label.trim()) {

        errors.push(
          'Every field requires a label.'
        );
      }

      if (!keyPattern.test(field.key)) {

        errors.push(
          `Invalid field key: ${field.key || 'Empty'}`
        );
      }

      if (fieldKeys.has(field.key)) {

        errors.push(
          `Duplicate field: ${field.key}`
        );
      }

      fieldKeys.add(field.key);

      if (field.primaryKey && field.deprecated) {

        errors.push(
          `${field.key}: Primary key cannot be deprecated.`
        );
      }

      if (field.deprecated) {
        continue;
      }

      if (field.primaryKey) {

        if (!field.required) {

          errors.push(
            `${field.key}: Primary key must be required.`
          );
        }

        if (field.storage !== 'column') {

          errors.push(
            `${field.key}: Primary key requires physical column storage.`
          );
        }
      }

      if (field.system) {
        continue;
      }

      if (
        model.strategy === 'strict' &&
        field.storage !== 'column'
      ) {

        errors.push(
          `${field.key} must use physical storage.`
        );
      }

      if (
        model.strategy === 'jsonb' &&
        field.storage !== 'jsonb'
      ) {

        errors.push(
          `${field.key} must use JSONB storage.`
        );
      }
    }


    // ----------------------------------------
    // PRIMARY KEY VALIDATION
    // ----------------------------------------

    if (!primaryKeys.length) {

      errors.push(
        'At least one primary key field is required.'
      );
    }


    // ----------------------------------------
    // RELATIONSHIP VALIDATION
    // ----------------------------------------

    const relationshipFields = new Set<string>();

    for (const relationship of model.relationships) {

      const source = activeFields.find(
        field => field.id === relationship.fieldId
      );

      const targetModel = this.models().find(
        item =>
          item.id === relationship.targetModelId &&
          !item.archived &&
          item.versions.length > 0
      );

      const targetSchema =
        targetModel?.versions.at(-1)?.schema;

      const targetField = targetSchema?.fields.find(
        field => field.id === relationship.targetFieldId
      );

      if (
        !source ||
        source.system ||
        source.storage !== 'column'
      ) {

        errors.push(
          'Relationships require an active non-system physical field.'
        );
      }

      if (!targetModel || !targetSchema) {

        errors.push(
          'Select a published relationship target.'
        );
      }

      if (relationship.targetModelId === model.id) {

        errors.push(
          'Self-referencing relationships are not supported yet.'
        );
      }

      if (!targetField) {

        errors.push(
          'Select a valid target field.'
        );
      }

      if (
        targetField &&
        targetSchema &&
        !this.isUniqueKey(targetSchema, targetField)
      ) {

        errors.push(
          `${targetField.key}: Target must be individually unique or a single-column primary key.`
        );
      }

      if (
        source &&
        targetField &&
        !this.areCompatibleFields(source, targetField)
      ) {

        errors.push(
          `${source.key} and ${targetField.key} must have matching data types and physical storage.`
        );
      }

      if (
        source &&
        relationship.type === 'one-to-one' &&
        !this.isUniqueKey(model, source)
      ) {

        errors.push(
          `${source.key} must be individually unique for a one-to-one relationship.`
        );
      }

      if (
        relationshipFields.has(relationship.fieldId)
      ) {

        errors.push(
          'A field can have only one relationship.'
        );
      }

      relationshipFields.add(
        relationship.fieldId
      );
    }


    // ----------------------------------------
    // PUBLISHED VERSION VALIDATION
    // ----------------------------------------

    const previous = model.versions.at(-1)?.schema;

    if (previous) {

      if (previous.key !== model.key) {

        errors.push(
          'Published model key cannot be changed.'
        );
      }

      if (previous.strategy !== model.strategy) {

        errors.push(
          'Changing a published storage strategy requires migration.'
        );
      }

      const oldPrimaryKeys = this.getPrimaryKeys(previous)
        .map(field => field.id)
        .sort();

      const newPrimaryKeys = primaryKeys
        .map(field => field.id)
        .sort();

      if (
        JSON.stringify(oldPrimaryKeys) !==
        JSON.stringify(newPrimaryKeys)
      ) {

        errors.push(
          'Changing a published primary key requires a database migration.'
        );
      }

      for (const oldField of previous.fields) {

        const current = model.fields.find(
          field => field.id === oldField.id
        );

        if (
          !current ||
          current.key !== oldField.key ||
          current.type !== oldField.type ||
          current.storage !== oldField.storage
        ) {

          errors.push(
            `Published field ${oldField.key} cannot be removed or structurally changed.`
          );
        }

        if (
          current &&
          !oldField.required &&
          current.required
        ) {

          errors.push(
            `${current.key} requires a data migration before becoming mandatory.`
          );
        }

        if (
          current &&
          !oldField.unique &&
          current.unique
        ) {

          errors.push(
            `${current.key} requires a uniqueness check against existing records.`
          );
        }
      }

      for (const field of activeFields) {

        const existed = previous.fields.some(
          oldField => oldField.id === field.id
        );

        if (!existed && field.required) {

          errors.push(
            `New field ${field.key} must remain optional until existing data is migrated.`
          );
        }
      }
    }


    // ----------------------------------------
    // INCOMING RELATIONSHIP PROTECTION
    // ----------------------------------------

    for (const dependent of this.models()) {

      if (
        dependent.id === model.id ||
        dependent.archived
      ) {
        continue;
      }

      const relationships = [
        ...dependent.relationships,
        ...(dependent.versions.at(-1)?.schema.relationships ?? [])
      ];

      for (const relationship of relationships) {

        if (
          relationship.targetModelId !== model.id
        ) {
          continue;
        }

        const target = activeFields.find(
          field =>
            field.id === relationship.targetFieldId
        );

        if (
          !target ||
          !this.isUniqueKey(model, target)
        ) {

          errors.push(
            `Cannot remove a referenced key used by ${dependent.name}.`
          );
        }
      }
    }

    return [...new Set(errors)];
  }


  // ==========================================
  // PUBLISH MODEL
  // ==========================================

  publish(model: DataModel): DataModel {

    const errors = this.validate(model);

    if (errors.length) {

      throw new Error(
        errors.join('\n')
      );
    }

    const copy = structuredClone(model);

    if (this.getStatus(copy) !== 'Published') {

      copy.versions.push({
        version: copy.versions.length + 1,
        publishedAt: new Date().toISOString(),
        schema: this.snapshot(copy)
      });
    }

    return this.save(copy);
  }


  // ==========================================
  // ARCHIVE / RESTORE
  // ==========================================

  archive(id: string): void {

    const model = this.getModel(id);

    if (!model) {
      return;
    }

    if (!model.archived) {

      const referenced = this.models().some(item =>

        item.id !== id &&
        !item.archived &&

        [
          ...item.relationships,
          ...(item.versions.at(-1)?.schema.relationships ?? [])
        ].some(
          relationship =>
            relationship.targetModelId === id
        )
      );

      if (referenced) {

        throw new Error(
          'Another model depends on this data model.'
        );
      }
    }

    model.archived = !model.archived;

    this.save(model);
  }
}