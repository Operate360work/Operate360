import { Injectable, signal, inject, computed } from '@angular/core';

import { ApiService } from './api.service';
import { AuthService } from './auth.service';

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

  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly base = '/partner/data-models/';
  private readonly modelState = signal<DataModel[]>([]);
  private readonly owner = signal<ReturnType<AuthService['session']> | null>(null);
  readonly models = computed(() => this.owner() === this.auth.session() ? this.modelState() : []);

  private normalize(model: DataModel): DataModel {
    return {...model, versions: [...model.versions].sort((a,b) => a.version-b.version)};
  }

  private loadedAt = 0;
  private pendingLoad: { session: ReturnType<AuthService['session']>; promise: Promise<void> } | null = null;
  private readonly cacheDuration = 60000;
  private mutationRevision = 0;

  // A dashboard-to-designer transition can reuse the already loaded workspace.
  // Direct links and expired workspaces still fetch from the server.
  async loadDesigner(modelId: string | null, fromDashboard: boolean): Promise<void> {
    const session = this.auth.session();
    if (fromDashboard && session?.authenticated && this.owner() === session &&
        this.loadedAt && Date.now() - this.loadedAt < 300000 &&
        (!modelId || this.modelState().some(m => m.id === modelId && !m.archived))) {
      return;
    }
    await this.load(!!modelId && !this.models().some(m => m.id === modelId));
  }

  readonly modelById = computed(() => new Map(this.models().map(m => [m.id, m])));

  async load(force = false): Promise<void> {
    const session = this.auth.session();
    if (!session?.authenticated) throw new Error('Sign in before opening the engine.');
    if (this.owner() !== session) {
      this.modelState.set([]);
      this.loadedAt = 0;
      this.owner.set(session);
      this.pendingLoad = null;
    }
    if (this.pendingLoad?.session === session) return this.pendingLoad.promise;
    if (!force && this.loadedAt && Date.now() - this.loadedAt < this.cacheDuration) return;
    const revision = this.mutationRevision;
    const promise = (async () => {
      const rows = await this.api.get<DataModel[]>(this.base, 15000);
      if (session !== this.auth.session() || session !== this.owner()) {
        throw new Error('Session changed. Reopen the engine.');
      }
      if (revision !== this.mutationRevision) return;
      this.modelState.set(rows.map(row => this.normalize(row)));
      this.loadedAt = Date.now();
    })();
    this.pendingLoad = {session, promise};
    try { await promise; }
    finally { if (this.pendingLoad?.promise === promise) this.pendingLoad = null; }
  }

  errorMessage(error: unknown): string {
    if (error instanceof Error && error.name === "TimeoutError") return "Loading data models timed out. Check the backend connection and retry.";
    return error instanceof Error && !('status' in error) ? error.message : this.api.getErrorMessage(error, 'Data model request failed.');
  }

  private accept(row: DataModel, session: ReturnType<AuthService['session']>): DataModel {
    if (session !== this.auth.session() || session !== this.owner()) throw new Error('Session changed. Reopen the engine.');
    this.mutationRevision++;
    // Keep the successful server response in the workspace cache.
    // Do not extend the age of the original full collection.
    const saved = this.normalize(row);
    this.modelState.update(rows => [saved, ...rows.filter(item => item.id !== saved.id)]);
    return structuredClone(saved);
  }

  async validateRemote(model: DataModel): Promise<void> {
    await this.api.post(this.base + 'validate/', {schema: this.snapshot(model)});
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

    const model = this.models().find(
      item => item.id === id
    );

    return model
      ? structuredClone(model)
      : undefined;
  }


  // ==========================================
  // SAVE MODEL
  // ==========================================

  async save(model: DataModel): Promise<DataModel> {
    const session = this.auth.session();
    if (session !== this.owner()) throw new Error('Reload the engine first.');
    const schema = this.snapshot(model);
    const row = this.models().some(item => item.id === model.id)
      ? await this.api.patch<DataModel>(`${this.base}${model.id}/`, {schema})
      : await this.api.post<DataModel>(this.base, {schema});
    return this.accept(row, session);
  }

  // ==========================================
  // SCHEMA SNAPSHOT
  // ==========================================

  snapshot(model: DataModel): ModelSchema {

    return structuredClone(this.schemaView(model));
  }

  schemaView(model: DataModel): ModelSchema {
    return {
      name: model.name,
      key: model.key,
      description: model.description,
      strategy: model.strategy,
      fields: model.fields,
      relationships: model.relationships
    };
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

    return this.schemaEquals(latest!.schema, this.snapshot(model))

      ? 'Published'

      : 'Unpublished Changes';
  }


  schemaEquals(a: ModelSchema, b: ModelSchema): boolean {
    const canonical = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(canonical);
      if (value !== null && typeof value === 'object') {
        const obj = value as Record<string, unknown>;
        return Object.fromEntries(Object.keys(obj).sort().map(key => [key, canonical(obj[key])]));
      }
      return value;
    };
    return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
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

  async publish(model: DataModel): Promise<DataModel> {
    const session = this.auth.session();
    const row = await this.api.post<DataModel>(`${this.base}${model.id}/publish/`, {});
    return this.accept(row, session);
  }

  async deleteDraft(id: string): Promise<void> {
    const session = this.auth.session();
    await this.api.delete(`${this.base}${id}/`);
    if (session !== this.auth.session() || session !== this.owner()) throw new Error("Session changed. Reopen the engine.");
    this.mutationRevision++;
    this.modelState.update(rows => rows.filter(row => row.id !== id));
  }

  async archive(id: string): Promise<void> {
    const model = this.getModel(id);
    if (!model) return;
    const session = this.auth.session();
    const action = model.archived ? 'restore' : 'archive';
    this.accept(await this.api.post<DataModel>(`${this.base}${id}/${action}/`, {}), session);
  }
}
