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
  details?: Record<string, DetailBinding>;
}
export interface DetailBinding { modelId:string; modelVersion:number; relationshipId:string; fields:Record<string,string|null>; }
export function detailGroups(nodes:FormNode[]): import('../models/dynamic-form-schema.model').GroupNode[] { return nodes.flatMap(n=>n.kind==='group'?[n]:n.kind==='layout'?detailGroups(n.children??[]):[]); }
export function formFields(nodes: FormNode[]): FormField[] {
  return nodes.flatMap(n => n.kind === 'field' ? [n] : n.kind === 'layout' ? formFields(n.children ?? []) : []);
}
export function compatible(field: FormField, model: ModelField): boolean {
  const types: Record<ModelField['type'], FieldType[]> = {
    uuid: ['text','select'], text: ['text','textarea','email','phone','url','select','radio'],
    integer: ['number','slider','rating','select','radio'], decimal: ['number','currency','percentage','calculated'],
    boolean: ['checkbox','toggle'], date: ['date'], datetime: ['datetime']
  };
  return types[model.type].includes(field.type);
}
export function autoUuid(field: ModelField, version: ModelVersion): boolean {
  return field.type === 'uuid' && !field.system && !field.deprecated &&
    !version.schema.relationships.some(r => r.fieldId === field.id);
}
export function modelFields(version: ModelVersion): ModelField[] {
  return version.schema.fields.filter(f => !f.system && !f.deprecated && !(f.primaryKey && autoUuid(f, version)));
}
export function publishedVersion(model: DataModel | undefined, version?: number): ModelVersion | undefined {
  return model && !model.archived ? (version === undefined ? model.versions.at(-1) : model.versions.find(v => v.version === version)) : undefined;
}

@Injectable({providedIn:'root'})
export class EngineBindingService {
  private readonly auth = inject(AuthService);
  private readonly engine = inject(DynamicFormEngineService);

  // Legacy local binding reader retained only for migration on re-save of an old form.
  // Server schema.modelBinding is authoritative for new forms and publications.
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
  generate(schema: FormSchema, version: ModelVersion, modelId: string, selectedIds?: ReadonlySet<string>): {schema: FormSchema; binding: FormBinding} {
    const next = this.engine.cloneSchema(schema);
    const binding: FormBinding = {modelId, modelVersion:version.version, fields:{}};
    const controls: Record<ModelField['type'], FieldType> = {uuid:'text',text:'text',integer:'number',decimal:'currency',boolean:'toggle',date:'date',datetime:'datetime'};
    for (const f of modelFields(version)) {
      if (selectedIds && !selectedIds.has(f.id)) continue;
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
    for (const g of detailGroups(schema.nodes)) {
      const d=binding.details?.[g.id];
      const v=publishedVersion(models.find(m=>m.id===d?.modelId),d?.modelVersion);
      const rel=v?.schema.relationships.find(r=>r.id===d?.relationshipId && r.targetModelId===binding.modelId && r.type==='many-to-one');
      if (!d || !v || !rel) {errors.push(`${g.label}: select a child model relationship.`);continue;}
      const childNodes=schema.groupTemplates[g.templateId]?.nodes??[];
      if(nested(childNodes)) errors.push('Nested detail groups are not supported.');
      const seenChild=new Set<string>();
      for(const node of formFields(childNodes)) {
        const id=d.fields[node.id]; if(id===null) continue;
        const target=modelFields(v).find(f=>f.id===id&&f.id!==rel.fieldId);
        if(!target||!compatible(node,target)||seenChild.has(target.id)) errors.push(`${g.label}: invalid mapping for ${node.label}.`);
        else seenChild.add(target.id);
      }
      for(const field of modelFields(v)) if(field.required&&field.id!==rel.fieldId&&!seenChild.has(field.id)&&!autoUuid(field,v)) errors.push(`${g.label}: ${field.label} must be mapped or made optional in the model.`);
    }
    if (mode==='create') for (const f of fields) if(f.required&&!seen.has(f.id)&&!autoUuid(f,version)) errors.push(`Required model field ${f.label || f.key} must be mapped or made optional in the model.`);
    return errors;
  }
  initialData(schema: FormSchema, binding: FormBinding, version: ModelVersion, record: JsonObject, models: DataModel[] = []): JsonObject {
    const result: JsonObject = {};
    for (const field of formFields(schema.nodes)) {
      const model = modelFields(version).find(f=>f.id===binding.fields[field.id]);
      if (!model || !Object.hasOwn(record,model.key)) continue;
      const value = record[model.key];
      if (value === null && ['text','textarea','email','phone','url'].includes(field.type)) { result[field.key] = ''; continue; }
      result[field.key] = ['currency','select','radio'].includes(field.type) && value!==null ? String(value) : ['number','percentage','slider','rating','calculated'].includes(field.type) && value!==null ? Number(value) : value;
    }
    const details=record['__details'];
    if(details && typeof details==='object' && !Array.isArray(details)) for(const g of detailGroups(schema.nodes)) {
      const d=binding.details?.[g.id], rows=details[g.id];
      const v=publishedVersion(models.find(m=>m.id===d?.modelId),d?.modelVersion);
      if(!d || !v || !Array.isArray(rows)) continue;
      result[g.key]=rows.map(row=>{
        const item:JsonObject={};
        if(row && typeof row==='object' && !Array.isArray(row)) {
          item['instanceId']=row['instanceId'];
          for(const node of formFields(schema.groupTemplates[g.templateId].nodes)) {
            const value=row[node.id]; if(value===undefined) continue;
            item[node.key]=value===null && ['text','textarea','email','phone','url'].includes(node.type) ? '' : value!==null && ['number','percentage','slider','rating','calculated'].includes(node.type) ? Number(value) : ['currency','select','radio'].includes(node.type) && value!==null ? String(value) : value;
          }
        }
        return item;
      });
    }
    return result;
  }
  toRecord(schema: FormSchema,binding:FormBinding,version:ModelVersion,data:JsonObject):JsonObject {
    const result: JsonObject={};
    for(const field of formFields(schema.nodes)) {
      const target=modelFields(version).find(f=>f.id===binding.fields[field.id]);
      if(target && Object.hasOwn(data,field.key)) result[target.key]=data[field.key];
    }
    if(binding.details && Object.keys(binding.details).length) {
      const details:JsonObject={};
      for(const g of detailGroups(schema.nodes)) if(binding.details[g.id]) {
        const rows=data[g.key];
        if(Array.isArray(rows)) details[g.id]=rows.map(row=>{
          const values:JsonObject={};
          if(row && typeof row==='object' && !Array.isArray(row) && typeof row['instanceId']==='string') values['instanceId']=row['instanceId'];
          if(row && typeof row==='object' && !Array.isArray(row)) for(const node of formFields(schema.groupTemplates[g.templateId].nodes)) if(Object.hasOwn(row,node.key)) values[node.id]=row[node.key];
          return values;
        });
      }
      result['__details']=details;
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

      if (f.required && !(v === undefined && autoUuid(f, version))) {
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
          (r['_record_id'] ?? r['id']) !== (record['_record_id'] ?? record['id']) &&
          String(r[f.key]) === String(v)
      )
    ) {
      errors.push(`${f.label} must be unique.`);
    }

  }

  return errors;

}
}
