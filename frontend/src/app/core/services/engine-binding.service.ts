import { Injectable, inject } from '@angular/core';
import { AuthService } from './auth.service';
import { DataModel, ModelField, ModelVersion } from './data-models.service';
import { DynamicFormEngineService } from './dynamic-form-engine.service';
import { FieldType, FormField, FormNode, FormSchema, JsonObject, JsonValue } from '../models/dynamic-form-schema.model';

export interface FormBinding {
  modelId: string;
  modelVersion: number;
  /** Form node ID -> stable model field ID; null means explicitly temporary. */
  fields: Record<string, string | null>;
}
export function formFields(nodes: FormNode[]): FormField[] {
  return nodes.flatMap(n => n.kind === 'field' ? [n] : n.kind === 'layout' ? formFields(n.children ?? []) : []);
}
export function compatible(field: FormField, model: ModelField): boolean {
  const types: Record<ModelField['type'], FieldType[]> = {
    uuid: ['text'], text: ['text','textarea','email','phone','url','select','radio'],
    integer: ['number','slider','rating'], decimal: ['number','currency','percentage','calculated'],
    boolean: ['checkbox','toggle'], date: ['date'], datetime: ['datetime']
  };
  return types[model.type].includes(field.type);
}
export function modelFields(version: ModelVersion): ModelField[] {
  return version.schema.fields.filter(f => !f.system && !f.deprecated);
}
export function publishedVersion(model: DataModel | undefined, version?: number): ModelVersion | undefined {
  return model && !model.archived ? (version === undefined ? model.versions.at(-1) : model.versions.find(v => v.version === version)) : undefined;
}

@Injectable({providedIn:'root'})
export class EngineBindingService {
  private readonly auth = inject(AuthService);
  private readonly engine = inject(DynamicFormEngineService);

  // TODO(BACKEND-INTEGRATION): replace this local-only binding adapter with server-side
  // versioned binding metadata. Do NOT change existing form API payloads until backend supports it.
  // No business records or credentials are stored here. Scoped to the authenticated user/client.
  private storageKey(formId: string, version: number | 'draft'): string {
    const s = this.auth.session();
    if (!s?.authenticated || s.scope !== 'partner' || !s.organization?.id || !s.user?.id) throw new Error('Select an active client.');
    return `operate360.binding.v1:${s.partnerId ?? 'legacy'}:${s.user.id}:${s.organization.id}:${formId}:${version}`;
  }
  read(formId: string, version: number | 'draft' = 'draft'): FormBinding | null {
    if (!formId) return null;
    const raw = localStorage.getItem(this.storageKey(formId, version));
    if (!raw) return null;
    const b = JSON.parse(raw) as FormBinding;
    if (!b || typeof b.modelId !== 'string' || !Number.isInteger(b.modelVersion) || !b.fields || typeof b.fields !== 'object') throw new Error('Invalid local binding metadata. Reconnect the form.');
    return b;
  }
  write(formId: string, binding: FormBinding | null, version: number | 'draft' = 'draft'): void {
    const key = this.storageKey(formId, version);
    if (binding) localStorage.setItem(key, JSON.stringify(binding)); else localStorage.removeItem(key);
  }
  generate(schema: FormSchema, version: ModelVersion, modelId: string): {schema: FormSchema; binding: FormBinding} {
    const next = this.engine.cloneSchema(schema);
    const binding: FormBinding = {modelId, modelVersion:version.version, fields:{}};
    const controls: Record<ModelField['type'], FieldType> = {uuid:'text',text:'text',integer:'number',decimal:'currency',boolean:'toggle',date:'date',datetime:'datetime'};
    for (const f of modelFields(version)) {
      const node = this.engine.createField(controls[f.type], f.label || f.key);
      node.key = f.key;
      if (f.required && f.type !== 'boolean') node.validation = { ...node.validation, required:true };
      next.nodes.push(node);
      binding.fields[node.id] = f.id;
    }
    return {schema:next,binding};
  }
  validate(schema: FormSchema, binding: FormBinding | null, models: DataModel[], mode: 'create'|'edit'|'details' = 'create'): string[] {
    if (!binding) return [];
    const version = publishedVersion(models.find(m=>m.id===binding.modelId),binding.modelVersion);
    if (!version) return ['The bound published model version is unavailable or archived.'];
    const fields = modelFields(version), seen = new Set<string>(), errors: string[] = [];
    for (const field of formFields(schema.nodes)) {
      if (!Object.hasOwn(binding.fields,field.id)) { errors.push(`${field.label}: bind to a model field or mark temporary.`); continue; }
      const id = binding.fields[field.id];
      if (id === null) continue;
      const target = fields.find(f=>f.id===id);
      if (!target) {errors.push(`${field.label}: model field is missing or deprecated.`);continue;}
      if (!compatible(field,target)) errors.push(`${field.label}: incompatible with ${target.type}.`);
      if (seen.has(id)) errors.push(`${field.label}: duplicate model binding.`);
      seen.add(id);
    }
    // Repeating groups require multi-entity transactions, not flat record mappings.
    const nested = (nodes:FormNode[]):boolean => nodes.some(n=>n.kind==='group'||(n.kind==='layout'&&nested(n.children??[])));
    if (nested(schema.nodes)) errors.push('Bound forms currently support flat fields and layouts only; repeating groups require a future relationship/record adapter.');
    if (mode==='create') for (const f of fields) if(f.required&&!seen.has(f.id)) errors.push(`Required model field ${f.label || f.key} is not mapped.`);
    return errors;
  }
  initialData(schema: FormSchema, binding: FormBinding, version: ModelVersion, record: JsonObject): JsonObject {
    const result: JsonObject = {};
    for (const field of formFields(schema.nodes)) {
      const model = modelFields(version).find(f=>f.id===binding.fields[field.id]);
      if (!model || !Object.hasOwn(record,model.key)) continue;
      const value = record[model.key];
      if (value === null && ['text','textarea','email','phone','url'].includes(field.type)) { result[field.key] = ''; continue; }
      result[field.key] = field.type==='currency' && value!==null ? String(value) : ['number','percentage','slider','rating','calculated'].includes(field.type) && value!==null ? Number(value) : value;
    }
    return result;
  }
  toRecord(schema: FormSchema,binding:FormBinding,version:ModelVersion,data:JsonObject):JsonObject {
    const result: JsonObject={};
    for(const field of formFields(schema.nodes)) {
      const target=modelFields(version).find(f=>f.id===binding.fields[field.id]);
      if(target && Object.hasOwn(data,field.key)) result[target.key]=data[field.key];
    }
    return result;
  }
validateRecord(
  version: ModelVersion,
  record: JsonObject,
  others: JsonObject[]
): string[] {

  const errors: string[] = [];

  for (const f of modelFields(version)) {

    const v: JsonValue | undefined = record[f.key];

    // ==========================================
    // REQUIRED FIELD VALIDATION
    // ==========================================

    if (v === undefined || v === null || v === '') {

      if (f.required) {
        errors.push(`${f.label} is required.`);
      }

      continue;

    }

    // ==========================================
    // DATA TYPE VALIDATION
    // ==========================================

    const ok =
      f.type === 'text'
        ? typeof v === 'string'

        : f.type === 'uuid'
          ? typeof v === 'string' &&
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)

        : f.type === 'integer'
          ? typeof v === 'number' &&
            Number.isSafeInteger(v)

        : f.type === 'decimal'
          ? (
              typeof v === 'number' &&
              Number.isFinite(v)
            ) ||
            (
              typeof v === 'string' &&
              /^-?\d+(\.\d+)?$/.test(v)
            )

        : f.type === 'boolean'
          ? typeof v === 'boolean'

        : typeof v === 'string' &&
          !Number.isNaN(Date.parse(v)) &&
          (
            f.type !== 'date' ||
            /^\d{4}-\d{2}-\d{2}$/.test(v)
          );

    if (!ok) {
      errors.push(`${f.label}: invalid ${f.type} value.`);
    }

    // ==========================================
    // UNIQUE FIELD VALIDATION
    // ==========================================

    if (
      f.unique &&
      others.some(
        r =>
          r['id'] !== record['id'] &&
          String(r[f.key]) === String(v)
      )
    ) {
      errors.push(`${f.label} must be unique.`);
    }

  }

  return errors;

}
}
