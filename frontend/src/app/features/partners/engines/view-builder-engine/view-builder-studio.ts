import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../../../core/services/auth.service';
import { DataModelService, ModelField } from '../../../../core/services/data-models.service';
import { FormRepositoryService } from '../../../../core/services/form-repository.service';
import { EngineBindingService, FormBinding, formFields, modelFields, publishedVersion } from '../../../../core/services/engine-binding.service';
import { EngineAccessService } from '../../../../core/services/engine-access.service';
import { ViewPreviewRepository, newView, defaultColumn } from '../../../../core/services/view-preview-repository.service';
import { PreviewRecord, ViewAction, ViewColumn, ViewDefinition, ViewSchema, ViewType, ViewVersionRecord } from '../../../../core/models/dynamic-view-schema.model';
import { FormSchema, JsonObject } from '../../../../core/models/dynamic-form-schema.model';
import { DynamicForm } from '../../../../shared/reusable-components/dynamic-form/dynamic-form';

type Tab='source'|'columns'|'behaviour'|'actions'|'appearance';
type Modal={action:ViewAction; record:PreviewRecord|null; schema:FormSchema; binding:FormBinding; initial:JsonObject};
@Component({selector:'app-view-builder-studio',standalone:true,imports:[FormsModule,RouterLink,DynamicForm],providers:[ViewPreviewRepository],templateUrl:'./view-builder-studio.html',styleUrl:'./view-builder-studio.css'})
export class ViewBuilderStudio {
  private auth=inject(AuthService); private modelsService=inject(DataModelService); private formsRepo=inject(FormRepositoryService); private bindings=inject(EngineBindingService); private access=inject(EngineAccessService); readonly repo=inject(ViewPreviewRepository);
  readonly client=this.auth.currentOrganization;
  readonly models=computed(()=>this.modelsService.models().filter(m=>!m.archived&&m.versions.length));
  readonly forms=signal<{id:string;name:string;schema:FormSchema;binding:FormBinding;version:number}[]>([]);
  readonly loading=signal(true); readonly error=signal('');readonly notice=signal('');
  readonly screen=signal<'dashboard'|'designer'|'runtime'>('dashboard'); readonly tab=signal<Tab>('source');
  readonly tabs: {id:Tab;label:string}[]=[{id:'source',label:'Data source'},{id:'columns',label:'Columns & layout'},{id:'behaviour',label:'Search, filters & sorting'},{id:'actions',label:'Form & action bindings'},{id:'appearance',label:'Appearance'}];
  readonly types:ViewType[]=['table','kanban','calendar']; readonly actionTypes:ViewAction[]=['create','edit','details'];
  readonly draft=signal<ViewSchema|null>(null); readonly selectedModel=signal(''); readonly selectedType=signal<ViewType>('table'); readonly newName=signal(''); readonly createOpen=signal(false);readonly dashboardSearch=signal('');readonly showArchived=signal(false);
  readonly query=signal('');readonly filterField=signal('');readonly filterValue=signal('');readonly sortField=signal('');readonly ascending=signal(true);readonly page=signal(1); readonly month=signal(new Date(new Date().getFullYear(),new Date().getMonth(),1));
  readonly activeColumn=signal(''); readonly modal=signal<Modal|null>(null);readonly modalError=signal(''); readonly modalBusy=signal(false); readonly groupInput=signal('');
  readonly busy=signal(false); readonly recordsLoading=signal(false); readonly recordError=signal('');
  readonly publication=signal<number|null>(null); readonly history=signal<ViewVersionRecord[]|null>(null);
  readonly canWrite=computed(()=>this.screen()==='runtime'&&this.publication()!==null&&!this.recordsLoading()&&!this.recordError());
  private recordRequest=0;
  can(action:string){return this.access.hasPermission('view_builder',action);}
  canRecord(action:'create'|'edit'|'delete'){const modelAction=this.session?.partnerId?action:`${action}_records`;return this.canWrite()&&this.can(action)&&this.access.hasPermission('data_model_designer',modelAction);}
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
  refreshVersion(){const d=this.draft(),v=publishedVersion(this.model());if(!d||!v||v.version===d.modelVersion)return;if(!confirm('Upgrade to latest published model? Review column and form bindings afterwards.'))return;this.update(n=>{n.modelVersion=v.version;n.actions={create:'',edit:'',details:''};});void this.loadRows();}
  readonly errors=computed(()=>this.validate(this.draft()));
  async ngOnInit(){await this.reloadSources();}
  private assertSession(){if(this.auth.session()!==this.session)throw new Error('Client context changed. Reopen View Builder.');}
  async reloadSources(){
    if(this.busy())return;
    this.loading.set(true);this.error.set('');this.forms.set([]);
    const report=(e:unknown)=>this.error.update(old=>[old,this.repo.errorMessage(e)].filter(Boolean).join(' · '));
    try {
      this.assertSession();
      await Promise.all([this.repo.load().catch(report),this.modelsService.load(true).catch(report),this.access.mine().catch(report)]);
      this.assertSession();
      if(!this.models().some(m=>m.id===this.selectedModel()))this.selectedModel.set(this.models()[0]?.id??'');
      if(this.access.hasPermission('form_builder','view')) {
        const list=await this.formsRepo.list(); this.assertSession();
        const candidates=list.filter(f=>f.isPublished&&!f.isArchived);
        // Limit parallel calls; published snapshots (not mutable drafts) are authoritative.
        const available: ReturnType<typeof this.forms> = [];
        for(let i=0;i<candidates.length;i+=8){
          const batch=await Promise.allSettled(candidates.slice(i,i+8).map(async f=>{
            const v=await this.formsRepo.version(f.id,f.version);
            const binding=v.schema.modelBinding;
            return binding?{id:f.id,name:v.schema.metadata.name,schema:v.schema,binding,version:f.version}:null;
          }));
          this.assertSession();
          for(const r of batch){if(r.status==='fulfilled'&&r.value)available.push(r.value);else if(r.status==='rejected')report(r.reason);}
        }
        this.forms.set(available);
      }
    }catch(e){report(e);}finally{this.loading.set(false);}
    if(this.draft())void this.loadRows();
  }
  async loadRows(){
    const d=this.draft(), request=++this.recordRequest; this.repo.clearRows();this.recordError.set('');this.recordsLoading.set(false);
    if(!d)return;
    if(!this.version()){this.recordError.set('Published data model is unavailable. Check access or restore the source model.');return;}
    this.recordsLoading.set(true);
    try{this.assertSession();await this.repo.loadRows(d,this.fields(),this.publication());}
    catch(e){if(request===this.recordRequest)this.recordError.set(this.repo.errorMessage(e));}
    finally{if(request===this.recordRequest)this.recordsLoading.set(false);}
  }
  update(fn:(d:ViewSchema)=>void){if(this.busy()||this.screen()!=='designer')return;this.draft.update(d=>{if(!d)return d;const next=structuredClone(d);fn(next);return next;});}
  setName(name:string){this.update(d=>d.name=name);} setDescription(v:string){this.update(d=>d.description=v);} setType(type:ViewType){this.update(d=>d.type=type);this.resetFilters();}
  setting<K extends keyof ViewSchema['settings']>(key:K,value:ViewSchema['settings'][K]){this.update(d=>d.settings[key]=value);this.page.set(1);if(key==='filter'&&!value){this.filterField.set('');this.filterValue.set('');}}
  kanban<K extends keyof ViewSchema['kanban']>(key:K,value:ViewSchema['kanban'][K]){this.update(d=>d.kanban[key]=value);}
  calendar<K extends keyof ViewSchema['calendar']>(key:K,value:ViewSchema['calendar'][K]){this.update(d=>d.calendar[key]=value);}
  conditional<K extends keyof ViewSchema['conditional']>(key:K,value:ViewSchema['conditional'][K]){this.update(d=>d.conditional[key]=value);}
  formRef(f:{id:string;version:number}):string { return `${f.id}@${f.version}`; }
  action(action:ViewAction,id:string){this.update(d=>d.actions[action]=id);}
  create(){if(!this.can('create')||this.loading()||this.busy())return;const m=this.models().find(x=>x.id===this.selectedModel());const v=publishedVersion(m);if(!m||!v)return;const d=newView(m,v,this.selectedType(),this.newName().trim());this.open(d);this.createOpen.set(false);}
  open(d:ViewSchema){if(this.busy())return;this.publication.set(null);this.draft.set(structuredClone(d));this.activeColumn.set(d.columns[0]?.fieldId??'');this.screen.set('designer');this.tab.set('source');this.resetFilters();this.notice.set('');void this.loadRows();}
  back(){if(this.busy()||this.modalBusy())return;this.publication.set(null);this.recordRequest++;this.repo.clearRows();this.recordsLoading.set(false);this.modalRequest++;this.modal.set(null);this.screen.set('dashboard');this.draft.set(null);this.notice.set('');}
  changeModel(id:string){const d=this.draft(),m=this.models().find(x=>x.id===id);const v=publishedVersion(m);if(!d||!m||!v||id===d.modelId)return;if(!confirm('Changing the data source resets columns and form bindings. Continue?'))return;const next=newView(m,v,d.type,d.name);next.id=d.id;next.description=d.description;this.open(next);}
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
  dropRecord(e:DragEvent,group:string){e.preventDefault();const id=this.draggedRecord;this.draggedRecord='';const d=this.draft(),r=this.rows().find(r=>r.id===id),f=this.field(d?.kanban.groupFieldId??'');if(!d?.kanban.movable||!d.actions.edit||!r||!f||f.type!=='text')return;if(this.canRecord('edit'))void this.writeRecord({[f.key]:group==='(Unassigned)'?'':group},r.id,false,true);}
  sort(id:string){if(!this.draft()?.settings.sort)return;if(this.sortField()===id)this.ascending.update(v=>!v);else{this.sortField.set(id);this.ascending.set(true);}this.page.set(1);}
  dateKey(d:Date){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
  shiftMonth(delta:number){const d=this.month();this.month.set(new Date(d.getFullYear(),d.getMonth()+delta,1));}
  events(day:string){const id=this.draft()?.calendar.dateFieldId??'';return this.filtered().filter(r=>String(this.value(r,id)??'').slice(0,10)===day);}
  colorClass(r:PreviewRecord){const d=this.draft();return d?.conditional.fieldId&&String(this.value(r,d.conditional.fieldId)??'')===d.conditional.equals?`tone-${d.conditional.color}`:'';}
  eventColor(r:PreviewRecord){const id=this.draft()?.calendar.colorFieldId??'';const s=String(this.value(r,id)??'');return ['event-blue','event-green','event-amber','event-purple'][[...s].reduce((n,c)=>n+c.charCodeAt(0),0)%4];}
  modelName(id:string){return this.models().find(m=>m.id===id)?.name??'Unavailable model';}
  state(v:ViewDefinition){return v.archived?'Archived':!v.published?'Draft':JSON.stringify(v.published)===JSON.stringify(v.draft)?'Published':'Published · draft changes';}
  validate(d:ViewSchema|null):string[]{if(!d)return ['No view selected.'];const errors:string[]=[];const v=publishedVersion(this.models().find(m=>m.id===d.modelId),d.modelVersion);if(!v)return ['Published model version is unavailable.'];const fields=modelFields(v),ids=new Set(fields.map(f=>f.id));if(!d.name.trim())errors.push('View name is required.');if(!d.columns.length&&d.type==='table')errors.push('Select at least one column.');if(d.columns.some(c=>!ids.has(c.fieldId)||!c.label.trim()||!Number.isFinite(c.width)||c.width<60||c.width>600))errors.push('Invalid column configuration.');if(new Set(d.columns.map(c=>c.fieldId)).size!==d.columns.length)errors.push('Duplicate columns.');if(![5,10,20,50].includes(d.settings.pageSize))errors.push('Invalid page size.');if(d.type==='kanban'&&(!fields.some(f=>f.id===d.kanban.groupFieldId&&f.type==='text')||!ids.has(d.kanban.titleFieldId)||d.kanban.cardFieldIds.some(id=>!ids.has(id))))errors.push('Kanban requires a text grouping field, title and valid card fields.');if(d.type==='calendar'&&(!fields.some(f=>f.id===d.calendar.dateFieldId&&['date','datetime'].includes(f.type))||!ids.has(d.calendar.titleFieldId)||(d.calendar.colorFieldId&&!ids.has(d.calendar.colorFieldId))))errors.push('Calendar requires a date field and title.');if(d.conditional.fieldId&&!ids.has(d.conditional.fieldId))errors.push('Conditional formatting references a missing field.');for(const a of this.actionTypes){const id=d.actions[a];if(!id)continue;const form=this.forms().find(f=>this.formRef(f)===id);if(!form||form.binding.modelId!==d.modelId||form.binding.modelVersion!==d.modelVersion)errors.push(`${a}: form unavailable or bound to a different model version.`);else errors.push(...this.bindings.validate(form.schema,form.binding,this.models(),a).map(e=>`${a}: ${e}`));}return errors;}
  async save(publish=false){const d=this.draft();if(!d||this.busy())return;this.busy.set(true);try{this.assertSession();if(publish&&this.errors().length)throw new Error(this.errors().join('\n'));await this.repo.save(d,publish);this.notice.set(publish?'View published on the server. Open the published view from the library to manage records.':'Draft saved to the server.');}catch(e){this.notice.set(this.repo.errorMessage(e));}finally{this.busy.set(false);}}
  async duplicate(v:ViewDefinition){if(this.busy())return;const d=structuredClone(v.draft);d.id=crypto.randomUUID();d.name+=' (copy)';this.busy.set(true);try{await this.repo.save(d);}catch(e){this.notice.set(this.repo.errorMessage(e));return;}finally{this.busy.set(false);}this.open(d);}
  async archive(v:ViewDefinition){if(this.busy())return;this.busy.set(true);try{await this.repo.archive(v.draft.id,!v.archived);}catch(e){this.notice.set(this.repo.errorMessage(e));}finally{this.busy.set(false);}}
  async remove(v:ViewDefinition){if(this.busy()||!confirm('Remove this view definition? Shared business records will remain.'))return;this.busy.set(true);try{await this.repo.remove(v.draft.id);}catch(e){this.notice.set(this.repo.errorMessage(e));}finally{this.busy.set(false);}}
  async showHistory(v:ViewDefinition){if(this.busy())return;this.busy.set(true);try{this.history.set(await this.repo.versions(v.draft.id));}catch(e){this.notice.set(this.repo.errorMessage(e));}finally{this.busy.set(false);}}
  preview(){if(this.errors().length){this.notice.set('Resolve validation errors before full preview.');return;}this.publication.set(null);this.screen.set('runtime');this.resetFilters();void this.loadRows();}
  publishedPreview(v:ViewDefinition){if(!v.published||v.archived||this.busy())return;this.draft.set(structuredClone(v.published));this.publication.set(v.version);this.screen.set('runtime');this.resetFilters();this.notice.set('');void this.loadRows();}
  closePreview(){if(this.busy()||this.modalBusy())return;if(this.publication()!==null){this.back();return;}this.screen.set('designer');}
  async openRecord(action:ViewAction,record:PreviewRecord|null=null,day?:string,group?:string){const d=this.draft(),v=this.version();if(!d||!v||!d.actions[action]||this.recordsLoading()||this.recordError()||this.modalBusy()||(action!=='details'&&!this.canRecord(action)))return;this.modalError.set('');this.modalBusy.set(true);const request=++this.modalRequest;try{this.assertSession();const id=d.actions[action],f=this.forms().find(f=>this.formRef(f)===id);if(!f)throw new Error('Published bound form is unavailable.');const errs=this.bindings.validate(f.schema,f.binding,this.models(),action);if(errs.length)throw new Error(errs.join('\n'));const source:JsonObject=record?{...record}:{};if(day){const field=this.field(d.calendar.dateFieldId);if(field)source[field.key]=field.type==='datetime'?day+'T09:00':day;}if(group){const field=this.field(d.kanban.groupFieldId);if(field)source[field.key]=group;}if(request!==this.modalRequest)return;this.modal.set({action,record,schema:f.schema,binding:f.binding,initial:this.bindings.initialData(f.schema,f.binding,v,source)});}catch(e){this.notice.set(String(e));}finally{this.modalBusy.set(false);}}
  closeRecord(){if(this.modalBusy())return;this.modalRequest++;this.modal.set(null);this.modalError.set('');}
  async submit(data:JsonObject){const m=this.modal(),d=this.draft(),v=this.version();if(!m||!d||!v||m.action==='details'||!this.canRecord(m.action)||this.modalBusy())return;const values=this.bindings.toRecord(m.schema,m.binding,v,data);if(await this.writeRecord(values,m.record?.id,true))this.closeRecord();}
  async writeRecord(values:JsonObject,id?:string,modal=false,move=false){const d=this.draft(),v=this.version(),publication=this.publication();if(!d||!v||publication===null||!this.canRecord(id?'edit':'create')||this.modalBusy()||this.busy())return false;this.modalBusy.set(true);this.modalError.set('');try{this.assertSession();await this.repo.upsert(d,publication,values,id,move);this.notice.set('Business record saved to the shared data model.');await this.loadRows();return true;}catch(e){(modal?this.modalError:this.notice).set(this.repo.errorMessage(e));return false;}finally{this.modalBusy.set(false);}}
  async deleteRecord(r:PreviewRecord){const d=this.draft(),publication=this.publication();if(!d?.settings.delete||publication===null||!this.canRecord('delete')||this.busy()||this.modalBusy()||!confirm('Delete this database record from all connected views?'))return;this.modalBusy.set(true);try{this.assertSession();await this.repo.deleteRecord(d,publication,r.id);this.notice.set('Record deleted.');await this.loadRows();}catch(e){this.notice.set(this.repo.errorMessage(e));}finally{this.modalBusy.set(false);}}
  download(name:string,text:string,type:string){const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),0);}
  exportJson(){const d=this.draft();if(d)this.download('view-definition.json',JSON.stringify(d,null,2),'application/json');}
  exportCsv(){const d=this.draft();if(!d?.settings.csv)return;const safe=(v:unknown)=>{let s=String(v??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};this.download('view-records.csv',[d.columns.map(c=>safe(c.label)).join(','),...this.filtered().map(r=>d.columns.map(c=>safe(this.value(r,c.fieldId))).join(','))].join('\n'),'text/csv');}
  async importJson(event:Event){if(!this.can('create')||this.busy()||this.loading())return;const input=event.target as HTMLInputElement;const file=input.files?.[0];input.value='';if(!file)return;try{if(file.size>1024*1024)throw new Error('File too large.');const d=JSON.parse(await file.text()) as ViewSchema;if(d.schemaVersion!==1||!this.types.includes(d.type)||!Array.isArray(d.columns)||!d.settings||!d.actions||!d.kanban||!d.calendar||!d.conditional||typeof d.name!=='string')throw new Error('Invalid view definition.');d.id=crypto.randomUUID();const errs=this.validate(d);if(errs.length)throw new Error(errs.join('\n'));this.open(d);}catch(e){this.notice.set(String(e));}}
}
