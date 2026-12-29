import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../../../core/services/auth.service';
import { DataModel, DataModelService, ModelField } from '../../../../core/services/data-models.service';
import { FormRepositoryService } from '../../../../core/services/form-repository.service';
import { EngineBindingService, FormBinding, formFields, modelFields, publishedVersion } from '../../../../core/services/engine-binding.service';
import { DynamicFormEngineService } from '../../../../core/services/dynamic-form-engine.service';
import { DEMO_MODEL, DEMO_MODEL_ID, DEMO_FORM_ID, ViewPreviewRepository, newView, defaultColumn } from '../../../../core/services/view-preview-repository.service';
import { PreviewRecord, ViewAction, ViewColumn, ViewDefinition, ViewSchema, ViewType } from '../../../../core/models/dynamic-view-schema.model';
import { FormSchema, JsonObject } from '../../../../core/models/dynamic-form-schema.model';
import { DynamicForm } from '../../../../shared/reusable-components/dynamic-form/dynamic-form';

type Tab='source'|'columns'|'behaviour'|'actions'|'appearance';
type Modal={action:ViewAction; record:PreviewRecord|null; schema:FormSchema; binding:FormBinding; initial:JsonObject};
@Component({selector:'app-view-builder-studio',standalone:true,imports:[FormsModule,RouterLink,DynamicForm],templateUrl:'./view-builder-studio.html',styleUrl:'./view-builder-studio.css'})
export class ViewBuilderStudio {
  private auth=inject(AuthService); private modelsService=inject(DataModelService); private formsRepo=inject(FormRepositoryService); private bindings=inject(EngineBindingService); private engine=inject(DynamicFormEngineService); readonly repo=inject(ViewPreviewRepository);
  readonly client=this.auth.currentOrganization;
  readonly models=computed(()=>[DEMO_MODEL,...this.modelsService.models().filter(m=>!m.archived&&m.versions.length)]);
  readonly forms=signal<{id:string;name:string;schema:FormSchema;binding:FormBinding;version:number}[]>([]);
  readonly loading=signal(true); readonly error=signal('');readonly notice=signal('');
  readonly screen=signal<'dashboard'|'designer'|'runtime'>('dashboard'); readonly tab=signal<Tab>('source');
  readonly tabs: {id:Tab;label:string}[]=[{id:'source',label:'Data source'},{id:'columns',label:'Columns & layout'},{id:'behaviour',label:'Search, filters & sorting'},{id:'actions',label:'Form & action bindings'},{id:'appearance',label:'Appearance'}];
  readonly types:ViewType[]=['table','kanban','calendar']; readonly actionTypes:ViewAction[]=['create','edit','details'];
  readonly draft=signal<ViewSchema|null>(null); readonly selectedModel=signal(DEMO_MODEL_ID); readonly selectedType=signal<ViewType>('table'); readonly newName=signal(''); readonly createOpen=signal(false);readonly dashboardSearch=signal('');readonly showArchived=signal(false);
  readonly query=signal('');readonly filterField=signal('');readonly filterValue=signal('');readonly sortField=signal('');readonly ascending=signal(true);readonly page=signal(1); readonly month=signal(new Date(new Date().getFullYear(),new Date().getMonth(),1));
  readonly activeColumn=signal(''); readonly modal=signal<Modal|null>(null);readonly modalError=signal(''); readonly modalBusy=signal(false); readonly groupInput=signal('');
  private draggedColumn='';private draggedRecord='';private modalRequest=0; private session=this.auth.session();
  readonly model=computed(()=>this.models().find(m=>m.id===this.draft()?.modelId)); readonly version=computed(()=>publishedVersion(this.model(),this.draft()?.modelVersion));
  readonly fields=computed(()=>{const v=this.version();return v?modelFields(v):[];});
  readonly currentColumn=computed(()=>this.draft()?.columns.find(c=>c.fieldId===this.activeColumn()));
  readonly matches=computed(()=>this.repo.views().filter(v=>v.archived===this.showArchived()&&`${v.draft.name} ${v.draft.type}`.toLowerCase().includes(this.dashboardSearch().toLowerCase())));
  readonly rows=computed(()=>this.repo.rows(this.draft()?.modelId??''));
  readonly formOptions=computed(()=>this.forms().filter(f=>f.binding.modelId===this.draft()?.modelId&&f.binding.modelVersion===this.draft()?.modelVersion));
  readonly filtered=computed(()=>{const d=this.draft();if(!d)return [];let rows=[...this.rows()];const q=this.query().trim().toLowerCase();if(d.settings.search&&q)rows=rows.filter(r=>d.columns.filter(c=>c.searchable).some(c=>String(this.value(r,c.fieldId)??'').toLowerCase().includes(q)));if(d.settings.filter&&this.filterField()&&this.filterValue())rows=rows.filter(r=>String(this.value(r,this.filterField())??'')===this.filterValue());if(d.settings.sort&&this.sortField())rows.sort((a,b)=>{const x=this.value(a,this.sortField()),y=this.value(b,this.sortField());return (typeof x==='number'&&typeof y==='number'?x-y:String(x??'').localeCompare(String(y??''),undefined,{numeric:true}))*(this.ascending()?1:-1);});return rows;});
  readonly pageCount=computed(()=>Math.max(1,Math.ceil(this.filtered().length/(this.draft()?.settings.pageSize||10))));
  readonly pageRows=computed(()=>{const s=this.draft()?.settings;if(!s?.pagination)return this.filtered();const p=Math.min(this.page(),this.pageCount());return this.filtered().slice((p-1)*s.pageSize,p*s.pageSize);});
  readonly filterValues=computed(()=>[...new Set(this.rows().map(r=>String(this.value(r,this.filterField())??'')).filter(Boolean))]);
  readonly groups=computed(()=>{const k=this.draft()?.kanban;if(!k)return [];return [...new Set([...k.groups,...this.rows().map(r=>String(this.value(r,k.groupFieldId)??'')||'(Unassigned)')])];});
  readonly monthLabel=computed(()=>this.month().toLocaleDateString(undefined,{month:'long',year:'numeric'}));
  readonly days=computed(()=>{const m=this.month();const start=new Date(m.getFullYear(),m.getMonth(),1);start.setDate(1-start.getDay());return Array.from({length:42},(_,i)=>{const d=new Date(start);d.setDate(start.getDate()+i);return {key:this.dateKey(d),day:d.getDate(),current:d.getMonth()===m.getMonth()};});});

  readonly publishedCount=computed(()=>this.repo.views().filter(v=>v.published&&!v.archived).length);
  readonly draftCount=computed(()=>this.repo.views().filter(v=>!v.published||v.archived).length);
  toggleArchived(){this.showArchived.update(v=>!v);}
  nextPage(){this.page.update(p=>Math.min(p+1,this.pageCount()));}
  newDateMonth(){const d=new Date();return new Date(d.getFullYear(),d.getMonth(),1);}
  detailFields(m:Modal){return formFields(m.schema.nodes).map(f=>({key:f.id,label:f.label,value:m.initial[f.key]}));}
  refreshVersion(){const d=this.draft(),v=publishedVersion(this.model());if(!d||!v||v.version===d.modelVersion)return;if(!confirm('Upgrade to latest published model? Review column and form bindings afterwards.'))return;this.update(n=>{n.modelVersion=v.version;n.actions={create:'',edit:'',details:''};});}
  readonly errors=computed(()=>this.validate(this.draft()));
  async ngOnInit(){this.repo.ensureDemo();await this.reloadSources();}
  private assertSession(){if(this.auth.session()!==this.session)throw new Error('Client context changed. Reopen View Builder.');}
  async reloadSources(){this.loading.set(true);this.error.set('');try{this.assertSession();await this.modelsService.load(true);this.assertSession();}catch(e){this.error.set('Published models unavailable. Demo remains usable. '+this.modelsService.errorMessage(e));}
    try {const list=await this.formsRepo.list();this.assertSession();const available: ReturnType<typeof this.forms> = []; // published snapshots only
      for(const f of list.filter(f=>f.isPublished&&!f.isArchived)){const binding=this.bindings.read(f.id,f.version);if(!binding)continue;try{const v=await this.formsRepo.version(f.id,f.version);this.assertSession();available.push({id:f.id,name:v.schema.metadata.name,schema:v.schema,binding,version:f.version});}catch{/* unavailable published snapshots are not selectable */}}
      this.forms.set(available);
    }catch{this.error.update(e=>(e?e+' ':'')+'Published forms could not be loaded. Demo form remains available.');}finally{this.loading.set(false);}}
  update(fn:(d:ViewSchema)=>void){this.draft.update(d=>{if(!d)return d;const next=structuredClone(d);fn(next);return next;});}
  setName(name:string){this.update(d=>d.name=name);} setDescription(v:string){this.update(d=>d.description=v);} setType(type:ViewType){this.update(d=>d.type=type);this.resetFilters();}
  setting<K extends keyof ViewSchema['settings']>(key:K,value:ViewSchema['settings'][K]){this.update(d=>d.settings[key]=value);this.page.set(1);if(key==='filter'&&!value){this.filterField.set('');this.filterValue.set('');}}
  kanban<K extends keyof ViewSchema['kanban']>(key:K,value:ViewSchema['kanban'][K]){this.update(d=>d.kanban[key]=value);}
  calendar<K extends keyof ViewSchema['calendar']>(key:K,value:ViewSchema['calendar'][K]){this.update(d=>d.calendar[key]=value);}
  conditional<K extends keyof ViewSchema['conditional']>(key:K,value:ViewSchema['conditional'][K]){this.update(d=>d.conditional[key]=value);}
  formRef(f:{id:string;version:number}):string { return `${f.id}@${f.version}`; }
  action(action:ViewAction,id:string){this.update(d=>d.actions[action]=id);}
  create(){const m=this.models().find(x=>x.id===this.selectedModel());const v=publishedVersion(m);if(!m||!v)return;const d=newView(m,v,this.selectedType(),this.newName().trim());if(m.id===DEMO_MODEL_ID)d.actions={create:DEMO_FORM_ID,edit:DEMO_FORM_ID,details:DEMO_FORM_ID};this.open(d);this.createOpen.set(false);}
  open(d:ViewSchema){this.draft.set(structuredClone(d));this.activeColumn.set(d.columns[0]?.fieldId??'');this.screen.set('designer');this.tab.set('source');this.resetFilters();this.notice.set('');}
  back(){this.modalRequest++;this.modal.set(null);this.screen.set('dashboard');this.draft.set(null);this.notice.set('');}
  changeModel(id:string){const d=this.draft(),m=this.models().find(x=>x.id===id);const v=publishedVersion(m);if(!d||!m||!v||id===d.modelId)return;if(!confirm('Changing the data source resets columns and form bindings. Continue?'))return;const next=newView(m,v,d.type,d.name);next.id=d.id;next.description=d.description;if(id===DEMO_MODEL_ID)next.actions={create:DEMO_FORM_ID,edit:DEMO_FORM_ID,details:DEMO_FORM_ID};this.open(next);}
  resetFilters(){this.query.set('');this.filterField.set('');this.filterValue.set('');this.sortField.set('');this.page.set(1);}
  field(id:string):ModelField|undefined{return this.fields().find(f=>f.id===id);}
  value(r:PreviewRecord,id:string){const f=this.field(id);return f?r[f.key]:null;}
  format(r:PreviewRecord,c:ViewColumn):string {const v=this.value(r,c.fieldId);if(v===undefined||v===null||v==='')return '—';if(c.format==='currency'&&Number.isFinite(Number(v)))return Number(v).toLocaleString('en-IN',{style:'currency',currency:'INR'});if(c.format==='date'&&typeof v==='string'){const date=new Date(v.length===10?v+'T00:00:00':v);if(!Number.isNaN(date.getTime()))return date.toLocaleDateString('en-IN');}return typeof v==='boolean'?(v?'Yes':'No'):String(v);}
  hasColumn(id:string){return this.draft()?.columns.some(c=>c.fieldId===id)??false;}
  toggleColumn(f:ModelField,checked:boolean){this.update(d=>{if(checked&&!d.columns.some(c=>c.fieldId===f.id))d.columns.push(defaultColumn(f));else if(!checked)d.columns=d.columns.filter(c=>c.fieldId!==f.id);});if(checked)this.activeColumn.set(f.id);}
  column<K extends keyof ViewColumn>(id:string,key:K,value:ViewColumn[K]){this.update(d=>{const c=d.columns.find(c=>c.fieldId===id);if(c)c[key]=value;});}
  moveColumn(id:string,delta:number){this.update(d=>{const i=d.columns.findIndex(c=>c.fieldId===id),j=i+delta;if(i<0||j<0||j>=d.columns.length)return;const [col]=d.columns.splice(i,1);d.columns.splice(j,0,col);});}
  dragColumn(e:DragEvent,id:string){this.draggedColumn=id;e.dataTransfer?.setData('text/plain',id);}
  dropColumn(e:DragEvent,id:string){e.preventDefault();const from=this.draggedColumn;this.draggedColumn='';this.update(d=>{const i=d.columns.findIndex(c=>c.fieldId===from),j=d.columns.findIndex(c=>c.fieldId===id);if(i<0||j<0||i===j)return;const [col]=d.columns.splice(i,1);d.columns.splice(j,0,col);});}
  toggleCard(id:string,on:boolean){this.update(d=>d.kanban.cardFieldIds=on?[...new Set([...d.kanban.cardFieldIds,id])]:d.kanban.cardFieldIds.filter(x=>x!==id));}
  addGroup(){const g=this.groupInput().trim();if(g)this.update(d=>d.kanban.groups=[...new Set([...d.kanban.groups,g])]);this.groupInput.set('');}
  removeGroup(g:string){this.update(d=>d.kanban.groups=d.kanban.groups.filter(x=>x!==g));}
  groupRows(g:string){return this.filtered().filter(r=>(String(this.value(r,this.draft()?.kanban.groupFieldId??'')??'')||'(Unassigned)')===g);}
  dragRecord(e:DragEvent,r:PreviewRecord){this.draggedRecord=r.id;e.dataTransfer?.setData('text/plain',r.id);}
  dropRecord(e:DragEvent,group:string){e.preventDefault();const id=this.draggedRecord;this.draggedRecord='';const d=this.draft(),r=this.rows().find(r=>r.id===id),f=this.field(d?.kanban.groupFieldId??'');if(!d?.kanban.movable||!d.actions.edit||!r||!f||f.type!=='text')return;this.writeRecord({...r,[f.key]:group==='(Unassigned)'?'':group});}
  sort(id:string){if(!this.draft()?.settings.sort)return;if(this.sortField()===id)this.ascending.update(v=>!v);else{this.sortField.set(id);this.ascending.set(true);}this.page.set(1);}
  dateKey(d:Date){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
  shiftMonth(delta:number){const d=this.month();this.month.set(new Date(d.getFullYear(),d.getMonth()+delta,1));}
  events(day:string){const id=this.draft()?.calendar.dateFieldId??'';return this.filtered().filter(r=>String(this.value(r,id)??'').slice(0,10)===day);}
  colorClass(r:PreviewRecord){const d=this.draft();return d?.conditional.fieldId&&String(this.value(r,d.conditional.fieldId)??'')===d.conditional.equals?`tone-${d.conditional.color}`:'';}
  eventColor(r:PreviewRecord){const id=this.draft()?.calendar.colorFieldId??'';const s=String(this.value(r,id)??'');return ['event-blue','event-green','event-amber','event-purple'][[...s].reduce((n,c)=>n+c.charCodeAt(0),0)%4];}
  modelName(id:string){return this.models().find(m=>m.id===id)?.name??'Unavailable model';}
  state(v:ViewDefinition){return v.archived?'Archived':!v.published?'Draft':JSON.stringify(v.published)===JSON.stringify(v.draft)?'Published':'Published · draft changes';}
  validate(d:ViewSchema|null):string[]{if(!d)return ['No view selected.'];const errors:string[]=[];const v=publishedVersion(this.models().find(m=>m.id===d.modelId),d.modelVersion);if(!v)return ['Published model version is unavailable.'];const fields=modelFields(v),ids=new Set(fields.map(f=>f.id));if(!d.name.trim())errors.push('View name is required.');if(!d.columns.length&&d.type==='table')errors.push('Select at least one column.');if(d.columns.some(c=>!ids.has(c.fieldId)||!c.label.trim()||!Number.isFinite(c.width)||c.width<60||c.width>600))errors.push('Invalid column configuration.');if(new Set(d.columns.map(c=>c.fieldId)).size!==d.columns.length)errors.push('Duplicate columns.');if(![5,10,20,50].includes(d.settings.pageSize))errors.push('Invalid page size.');if(d.type==='kanban'&&(!fields.some(f=>f.id===d.kanban.groupFieldId&&f.type==='text')||!ids.has(d.kanban.titleFieldId)||d.kanban.cardFieldIds.some(id=>!ids.has(id))))errors.push('Kanban requires a text grouping field, title and valid card fields.');if(d.type==='calendar'&&(!fields.some(f=>f.id===d.calendar.dateFieldId&&['date','datetime'].includes(f.type))||!ids.has(d.calendar.titleFieldId)||(d.calendar.colorFieldId&&!ids.has(d.calendar.colorFieldId))))errors.push('Calendar requires a date field and title.');if(d.conditional.fieldId&&!ids.has(d.conditional.fieldId))errors.push('Conditional formatting references a missing field.');for(const a of this.actionTypes){const id=d.actions[a];if(!id)continue;if(id===DEMO_FORM_ID&&d.modelId===DEMO_MODEL_ID)continue;const form=this.forms().find(f=>this.formRef(f)===id);if(!form||form.binding.modelId!==d.modelId||form.binding.modelVersion!==d.modelVersion)errors.push(`${a}: form unavailable or bound to a different model version.`);else errors.push(...this.bindings.validate(form.schema,form.binding,this.models(),a).map(e=>`${a}: ${e}`));}return errors;}
  save(publish=false){const d=this.draft();if(!d)return;try{this.assertSession();if(publish&&this.errors().length)throw new Error(this.errors().join('\n'));this.repo.save(d,publish);this.notice.set(publish?'View published locally. No backend changes.':'Draft saved locally.');}catch(e){this.notice.set(String(e));}}
  duplicate(v:ViewDefinition){const d=structuredClone(v.draft);d.id=crypto.randomUUID();d.name+=' (copy)';this.repo.save(d);this.open(d);}
  archive(v:ViewDefinition){this.repo.archive(v.draft.id,!v.archived);}
  remove(v:ViewDefinition){if(confirm('Remove this local view definition? Shared records will remain.'))this.repo.remove(v.draft.id);}
  preview(){if(this.errors().length){this.notice.set('Resolve validation errors before full preview.');return;}this.screen.set('runtime');this.resetFilters();}
  publishedPreview(v:ViewDefinition){if(v.published){this.open(v.published);this.preview();}}
  closePreview(){this.screen.set('designer');}
  private demoForm():{schema:FormSchema;binding:FormBinding}{return this.bindings.generate(this.engine.createEmptySchema('Work item','demo_work_item'),DEMO_MODEL.versions[0],DEMO_MODEL_ID);}
  async openRecord(action:ViewAction,record:PreviewRecord|null=null,day?:string,group?:string){const d=this.draft(),v=this.version();if(!d||!v||!d.actions[action]||this.modalBusy())return;this.modalError.set('');this.modalBusy.set(true);const request=++this.modalRequest;try{this.assertSession();const id=d.actions[action],f=id===DEMO_FORM_ID&&d.modelId===DEMO_MODEL_ID?this.demoForm():this.forms().find(f=>this.formRef(f)===id);if(!f)throw new Error('Published bound form is unavailable.');const errs=this.bindings.validate(f.schema,f.binding,this.models(),action);if(errs.length)throw new Error(errs.join('\n'));const source:JsonObject=record?{...record}:{};if(day){const field=this.field(d.calendar.dateFieldId);if(field)source[field.key]=field.type==='datetime'?day+'T09:00':day;}if(group){const field=this.field(d.kanban.groupFieldId);if(field)source[field.key]=group;}if(request!==this.modalRequest)return;this.modal.set({action,record,schema:f.schema,binding:f.binding,initial:this.bindings.initialData(f.schema,f.binding,v,source)});}catch(e){this.notice.set(String(e));}finally{this.modalBusy.set(false);}}
  closeRecord(){this.modalRequest++;this.modal.set(null);this.modalError.set('');}
  submit(data:JsonObject){const m=this.modal(),d=this.draft(),v=this.version();if(!m||!d||!v||m.action==='details')return;const record={...m.record,...this.bindings.toRecord(m.schema,m.binding,v,data),id:m.record?.id??crypto.randomUUID()};if(this.writeRecord(record,true))this.closeRecord();}
  writeRecord(record:PreviewRecord,modal=false){const d=this.draft(),v=this.version();if(!d||!v)return false;try{this.assertSession();const errors=this.bindings.validateRecord(v,record,this.rows());if(errors.length)throw new Error(errors.join('\n'));this.repo.upsert(d.modelId,record);this.notice.set('Mock record updated. All connected views share these records.');return true;}catch(e){(modal?this.modalError:this.notice).set(String(e));return false;}}
  deleteRecord(r:PreviewRecord){const d=this.draft();if(d?.settings.delete&&confirm('Delete this dummy record from all connected views?')){this.assertSession();this.repo.deleteRecord(d.modelId,r.id);}}
  download(name:string,text:string,type:string){const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),0);}
  exportJson(){const d=this.draft();if(d)this.download('view-definition.json',JSON.stringify(d,null,2),'application/json');}
  exportCsv(){const d=this.draft();if(!d?.settings.csv)return;const safe=(v:unknown)=>{let s=String(v??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};this.download('preview-records.csv',[d.columns.map(c=>safe(c.label)).join(','),...this.filtered().map(r=>d.columns.map(c=>safe(this.value(r,c.fieldId))).join(','))].join('\n'),'text/csv');}
  async importJson(event:Event){const input=event.target as HTMLInputElement;const file=input.files?.[0];input.value='';if(!file)return;try{if(file.size>1024*1024)throw new Error('File too large.');const d=JSON.parse(await file.text()) as ViewSchema;if(d.schemaVersion!==1||!this.types.includes(d.type)||!Array.isArray(d.columns)||!d.settings||!d.actions||!d.kanban||!d.calendar||!d.conditional||typeof d.name!=='string')throw new Error('Invalid view definition.');d.id=crypto.randomUUID();const errs=this.validate(d);if(errs.length)throw new Error(errs.join('\n'));this.open(d);}catch(e){this.notice.set(String(e));}}
}
