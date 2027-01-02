import { Injectable, computed, inject, signal } from '@angular/core';
import { AuthService } from './auth.service';
import { ApiService } from './api.service';
import { DataModel, ModelField, ModelVersion } from './data-models.service';
import { PreviewRecord, ViewDefinition, ViewSchema, ViewType, ViewColumn, ViewVersionRecord } from '../models/dynamic-view-schema.model';
import { JsonObject } from '../models/dynamic-form-schema.model';
import { modelFields } from './engine-binding.service';

export function defaultColumn(f:ModelField):ViewColumn {return {fieldId:f.id,label:f.label||f.key,width:180,align:['integer','decimal'].includes(f.type)?'right':'left',format:f.type==='date'||f.type==='datetime'?'date':'plain',searchable:true,sortable:true,filterable:true};}
export function newView(model:DataModel,version:ModelVersion,type:ViewType='table',name=''):ViewSchema {
  const fields=modelFields(version), text=fields.filter(f=>f.type==='text'), date=fields.find(f=>f.type==='date'||f.type==='datetime');
  const group=text.find(f=>f.key==='status')??text[0]; const title=text.find(f=>f.key==='title')??text[0]??fields[0];
  return {schemaVersion:1,id:crypto.randomUUID(),name:name||`${version.schema.name} ${type==='table'?'register':type==='kanban'?'board':'calendar'}`,description:'',modelId:model.id,modelVersion:version.version,type,columns:fields.map(defaultColumn),settings:{search:true,sort:true,filter:true,pagination:true,pageSize:10,density:'comfortable',stripe:false,csv:true,delete:false},actions:{create:'',edit:'',details:''},kanban:{groupFieldId:group?.id??'',titleFieldId:title?.id??'',cardFieldIds:fields.slice(0,4).map(f=>f.id),groups:[],movable:true},calendar:{dateFieldId:date?.id??'',titleFieldId:title?.id??'',colorFieldId:group?.id??''},conditional:{fieldId:'',equals:'',color:'amber'}};
}
// Repository is scoped to the studio and to its authenticated client session.
@Injectable()
export class ViewPreviewRepository {
  private readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly session = this.auth.session();
  private readonly base = '/partner/views/';
  private readonly state = signal<ViewDefinition[]>([]);
  private readonly records = signal<{modelId:string; rows:PreviewRecord[]; truncated:boolean}|null>(null);
  private loadRevision = 0;
  readonly views = computed(() => this.auth.session() === this.session ? this.state() : []);
  readonly truncated = computed(() => this.auth.session() === this.session && !!this.records()?.truncated);
  private assertSession() {
    if (this.auth.session() !== this.session || !this.session?.authenticated || this.session.scope !== 'partner' || this.session.organization?.status !== 'Active')
      throw new Error('Client context changed. Reopen View Builder.');
  }
  errorMessage(error:unknown) { return error instanceof Error && !('status' in error) ? error.message : this.api.getErrorMessage(error, 'View operation failed. Check access and backend connectivity.'); }
  private accept(result:ViewDefinition) { this.assertSession(); this.state.update(all => [result,...all.filter(v=>v.draft.id!==result.draft.id)]); return result; }
  async load() { this.assertSession(); const result=await this.api.get<ViewDefinition[]>(this.base,15000); this.assertSession(); this.state.set(result); }
  async save(schema:ViewSchema, publish=false) {
    this.assertSession();
    const existing=this.views().find(v=>v.draft.id===schema.id);
    if(publish) { await this.api.post(`${this.base}validate/`,{schema}); this.assertSession(); }
    const result=existing ? await this.api.patch<ViewDefinition>(`${this.base}${schema.id}/`,{schema,updatedAt:existing.updatedAt}) : await this.api.post<ViewDefinition>(this.base,{schema});
    this.accept(result);
    if(publish) return this.accept(await this.api.post<ViewDefinition>(`${this.base}${schema.id}/publish/`,{expectedDraft:schema}));
    return result;
  }
  async archive(id:string, archived:boolean) { this.assertSession(); return this.accept(await this.api.post<ViewDefinition>(`${this.base}${id}/${archived?'archive':'restore'}/`,{})); }
  async remove(id:string) { this.assertSession(); await this.api.delete(`${this.base}${id}/`); this.assertSession(); this.state.update(all=>all.filter(v=>v.draft.id!==id)); }
  async versions(id:string) { this.assertSession(); const result=await this.api.get<ViewVersionRecord[]>(`${this.base}${id}/versions/`,15000); this.assertSession(); return result; }
  rows(modelId:string):PreviewRecord[] { const r=this.records(); return this.auth.session()===this.session && r?.modelId===modelId ? r.rows : []; }
  clearRows() { this.loadRevision++; this.records.set(null); }
  // PostgreSQL record API returns physical columns plus JSONB data. Flatten only declared fields.
  private flatten(raw:PreviewRecord, fields:ModelField[]):PreviewRecord {
    const row:PreviewRecord={_record_id: String(raw._record_id ?? raw['id'])};
    const json=raw['data'];
    for(const f of fields) {
      const value=f.storage==='jsonb' && json && typeof json==='object' && !Array.isArray(json) ? json[f.key] : raw[f.key];
      row[f.key]=value??null;
    }
    return row;
  }
  async loadRows(schema:ViewSchema, fields:ModelField[], publication:number|null=null) {
    this.assertSession(); const revision=++this.loadRevision; this.records.set(null);
    const base=publication!==null?`${this.base}${schema.id}/records/`:`/partner/data-models/${schema.modelId}/records/`;
    const result:PreviewRecord[]=[]; const limit=200; const cap=2000;
    for(let offset=0;offset<=cap;offset+=limit) {
      const batch=await this.api.get<PreviewRecord[]>(`${base}?limit=${offset===cap?1:limit}&offset=${offset}${publication!==null?`&version=${publication}`:''}`,15000);
      this.assertSession(); if(revision!==this.loadRevision)return;
      if(offset===cap){this.records.set({modelId:schema.modelId,rows:result,truncated:batch.length>0});return;}
      result.push(...batch.map(r=>this.flatten(r,fields)));
      if(batch.length<limit){this.records.set({modelId:schema.modelId,rows:result,truncated:false});return;}
    }
  }
  async formRecord(schema:ViewSchema, publication:number, id:string, action:'edit'|'details', fields:ModelField[]):Promise<JsonObject> {
    this.assertSession(); const raw=await this.api.get<PreviewRecord>(`${this.base}${schema.id}/records/${id}/?version=${publication}&formAction=${action}`,15000); this.assertSession();
    return {...this.flatten(raw,fields),...(raw['__details']?{__details:raw['__details']}:{})};
  }
  async upsert(schema:ViewSchema,version:number,values:JsonObject,id?:string,move=false) {
    this.assertSession(); const base=`${this.base}${schema.id}/records/`; const body={version,values,...(move?{operation:'move'}:{})};
    if(id) await this.api.patch<PreviewRecord>(`${base}${id}/`,body); else await this.api.post<PreviewRecord>(base,body);
    this.assertSession();
  }
  async deleteRecord(schema:ViewSchema,version:number,id:string) { this.assertSession(); await this.api.delete(`${this.base}${schema.id}/records/${id}/?version=${version}`); this.assertSession(); }
}
