import { Injectable, computed, inject, signal } from '@angular/core';
import { AuthService } from './auth.service';
import { DataModel, ModelField, ModelVersion } from './data-models.service';
import { PreviewRecord, ViewDefinition, ViewSchema, ViewType, ViewColumn } from '../models/dynamic-view-schema.model';
import { modelFields } from './engine-binding.service';

// TODO(BACKEND-INTEGRATION): replace ONLY this mock repository with the agreed
// view-definition and business-record APIs. Existing form/data-model/auth APIs are untouched.
// In-memory sample records are NOT database records. Never use this for production authorization.
export const DEMO_MODEL_ID = 'preview-work-items';
export const DEMO_FORM_ID = 'preview-work-item-form';
const field=(id:string,label:string,type:ModelField['type'], required=false):ModelField=>({id,key:id,label,type,storage:'column',primaryKey:false,required,unique:false,indexed:false,system:false,deprecated:false});
const today = new Date();
const dateAt = (offset:number) => {const d=new Date(today);d.setDate(d.getDate()+offset);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const demoFields=[field('title','Work item','text',true),field('status','Status','text',true),field('owner','Assigned to','text'),field('due_date','Due date','date',true),field('priority','Priority','text')];
const demoSchema={name:'Work Items (demo)',key:'work_items_demo',description:'Local sample; not a server model',strategy:'hybrid' as const,fields:demoFields,relationships:[]};
export const DEMO_MODEL:DataModel={...demoSchema,id:DEMO_MODEL_ID,archived:false,updatedAt:today.toISOString(),versions:[{version:1,publishedAt:today.toISOString(),schema:demoSchema}]};
export function defaultColumn(f:ModelField):ViewColumn {return {fieldId:f.id,label:f.label||f.key,width:180,align:['integer','decimal'].includes(f.type)?'right':'left',format:f.type==='date'||f.type==='datetime'?'date':'plain',searchable:true,sortable:true,filterable:true};}
export function newView(model:DataModel,version:ModelVersion,type:ViewType='table',name=''):ViewSchema {
  const fields=modelFields(version), text=fields.filter(f=>f.type==='text'), date=fields.find(f=>f.type==='date'||f.type==='datetime');
  const group=text.find(f=>f.key==='status')??text[0]; const title=text.find(f=>f.key==='title')??text[0]??fields[0];
  return {schemaVersion:1,id:crypto.randomUUID(),name:name||`${version.schema.name} ${type==='table'?'register':type==='kanban'?'board':'calendar'}`,description:'',modelId:model.id,modelVersion:version.version,type,columns:fields.map(defaultColumn),settings:{search:true,sort:true,filter:true,pagination:true,pageSize:10,density:'comfortable',stripe:false,csv:true,delete:false},actions:{create:'',edit:'',details:''},kanban:{groupFieldId:group?.id??'',titleFieldId:title?.id??'',cardFieldIds:fields.slice(0,4).map(f=>f.id),groups:model.id===DEMO_MODEL_ID?['To do','In progress','Done']:[],movable:true},calendar:{dateFieldId:date?.id??'',titleFieldId:title?.id??'',colorFieldId:group?.id??''},conditional:{fieldId:'',equals:'',color:'amber'}};
}
interface Workspace { views:ViewDefinition[]; records:Record<string,PreviewRecord[]>; }
@Injectable({providedIn:'root'})
export class ViewPreviewRepository {
  private readonly auth=inject(AuthService);
  private readonly state=signal<Record<string,Workspace>>({});
  private key():string {const s=this.auth.session();if(!s?.authenticated||s.scope!=='partner'||!s.user?.id||!s.organization?.id||s.organization.status!=='Active')throw new Error('Active client required.');return JSON.stringify([s.user.id,s.partnerId??'legacy',s.organization.id]);}
  private readonly empty:Workspace={views:[],records:{}};
  readonly workspace=computed(()=>{try{return this.state()[this.key()]??this.empty;}catch{return this.empty;}});
  readonly views=computed(()=>this.workspace().views);
  private change(fn:(w:Workspace)=>Workspace){const key=this.key();this.state.update(all=>({...all,[key]:fn(all[key]??this.empty)}));}
  ensureDemo():void {
    this.change(w=>{if(Object.hasOwn(w.records,DEMO_MODEL_ID))return w;
      const views=(['table','kanban','calendar'] as ViewType[]).map(type=>{const v=newView(DEMO_MODEL,DEMO_MODEL.versions[0],type);v.actions={create:DEMO_FORM_ID,edit:DEMO_FORM_ID,details:DEMO_FORM_ID};v.settings.delete=true;return {draft:v,published:structuredClone(v),version:1,archived:false,updatedAt:today.toISOString()};});
      return {views:[...w.views,...views],records:{...w.records,[DEMO_MODEL_ID]:[{id:'demo-1',title:'Prepare supplier checklist',status:'To do',owner:'Asha',due_date:dateAt(0),priority:'High'},{id:'demo-2',title:'Review delivery schedule',status:'In progress',owner:'Rohan',due_date:dateAt(3),priority:'Normal'}]}};
    });
  }
  rows(modelId:string):PreviewRecord[]{return this.workspace().records[modelId]??[];}
  save(schema:ViewSchema,publish=false):ViewDefinition {let result!:ViewDefinition;this.change(w=>{const old=w.views.find(v=>v.draft.id===schema.id);result={draft:structuredClone(schema),published:publish?structuredClone(schema):old?.published??null,version:publish?(old?.version??0)+1:old?.version??0,archived:old?.archived??false,updatedAt:new Date().toISOString()};return {...w,views:[result,...w.views.filter(v=>v.draft.id!==schema.id)]};});return result;}
  archive(id:string,archived:boolean){this.change(w=>({...w,views:w.views.map(v=>v.draft.id===id?{...v,archived}:v)}));}
  remove(id:string){this.change(w=>({...w,views:w.views.filter(v=>v.draft.id!==id)}));}
  upsert(modelId:string,record:PreviewRecord){this.change(w=>{const rows=w.records[modelId]??[];return {...w,records:{...w.records,[modelId]:rows.some(r=>r.id===record.id)?rows.map(r=>r.id===record.id?structuredClone(record):r):[...rows,structuredClone(record)]}};});}
  deleteRecord(modelId:string,id:string){this.change(w=>({...w,records:{...w.records,[modelId]:(w.records[modelId]??[]).filter(r=>r.id!==id)}}));}
}
