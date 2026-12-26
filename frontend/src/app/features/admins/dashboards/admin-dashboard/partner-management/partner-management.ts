import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PARTNER_ENGINE_CATALOG } from '../../../../../core/services/engine-access.service';
import { PartnerService } from '../../../../../core/services/partner.service';
import { AdminPreviewService } from '../../../../../core/services/admin-preview.service';
import type { Partner, PartnerUpdateRequest, PartnerEngineAccess } from '../../../../../core/models/partners.model';

const blank = (): PartnerUpdateRequest => ({name:'',code:'',type:'External',contactPerson:'',email:'',phone:'',status:'Pending'});
@Component({selector:'app-partner-management', imports:[FormsModule,DatePipe], templateUrl:'./partner-management.html'})
export class PartnerManagement {
  readonly service=inject(PartnerService);
  readonly admin=inject(AdminPreviewService);
  readonly search=signal('');
  readonly status=signal('All');
  readonly page=signal(1);
  readonly pageSize=5;
  readonly mode=signal<'create'|'manage'|null>(null);
  readonly tab=signal('Overview');
  readonly tabs=['Overview','Engine access','Account','Subscription','Activity'];
  readonly selectedId=signal('');
  readonly busy=signal(false);
  readonly error=signal('');
  readonly feedback=signal('');
  readonly selected=computed(()=>this.service.allPartners().find(p=>p.id===this.selectedId()));
  readonly filtered=computed(()=>this.service.allPartners().filter(p=>{
    const matchesStatus=this.status()==='All'?p.status!=='Archived':p.status===this.status();
    return matchesStatus && [p.name,p.code,p.contactPerson,p.email,p.id,p.type].join(' ').toLowerCase().includes(this.search().trim().toLowerCase());
  }));
  readonly totalPages=computed(()=>Math.max(1,Math.ceil(this.filtered().length/this.pageSize)));
  readonly currentPage=computed(()=>Math.min(Math.max(1,this.page()),this.totalPages()));
  readonly rows=computed(()=>this.filtered().slice((this.currentPage()-1)*this.pageSize,this.currentPage()*this.pageSize));
  readonly activity=computed(()=>this.admin.audit().filter(e=>e.partnerId===this.selectedId()));
  readonly subscription=computed(()=>this.admin.subscriptions().find(s=>s.partnerId===this.selectedId()));
  readonly plan=computed(()=>this.admin.plans().find(p=>p.id===this.subscription()?.planId));
  readonly engines = PARTNER_ENGINE_CATALOG;
  readonly actions = [{code:'create',label:'Create'},{code:'edit',label:'Modify'},{code:'delete',label:'Delete'},{code:'archive',label:'Archive'},{code:'publish',label:'Publish'}];
  engineDraft: PartnerEngineAccess = {};
  password = '';
  confirmPassword = '';
  draft=blank();


  async ngOnInit(){this.busy.set(true);try{await this.service.load();}catch(e){this.fail(e);}finally{this.busy.set(false);}}
  setSearch(value:string){this.search.set(value);this.page.set(1);}
  setStatus(value:string){this.status.set(value);this.page.set(1);}
  add(){this.clearPasswords();this.selectedId.set('');this.draft=blank();this.error.set('');this.feedback.set('');this.mode.set('create');}
  open(p:Partner){this.selectedId.set(p.id);this.draft={name:p.name,code:p.code,type:p.type,contactPerson:p.contactPerson,email:p.email,phone:p.phone,status:p.status};this.engineDraft=Object.fromEntries(Object.entries(p.engineAccess).map(([code,permissions])=>[code,[...permissions]]));this.clearPasswords();this.tab.set('Overview');this.error.set('');this.feedback.set('');this.mode.set('manage');}
  close(){if(!this.busy()){this.mode.set(null);this.selectedId.set('');this.error.set('');this.feedback.set('');this.clearPasswords();}}
  selectTab(value:string){if(this.busy())return;this.clearPasswords();this.tab.set(value);this.error.set('');this.feedback.set('');}
  private fail(e:unknown){this.error.set(this.service.errorMessage(e));}
  async save(){
    if(this.busy()||!this.mode())return;
    this.busy.set(true);this.error.set('');this.feedback.set('');
    const data={...this.draft,name:this.draft.name.trim(),code:this.draft.code.trim(),contactPerson:this.draft.contactPerson.trim(),email:this.draft.email.trim().toLowerCase(),phone:this.draft.phone.trim()};
    try{
      if(this.mode()==='create'){
        const {status: _status,...payload}=data;
        const p=await this.service.createPartner(payload);
        this.admin.record('Partners','Partner registered',p.name,null,p,p.id);
        this.setStatus('All');this.setSearch('');this.open(p);this.tab.set('Account');this.feedback.set('Partner registered. Create its login account below.');
      }else{
        const old=this.selected();
        if(!old)throw new Error('Select a partner.');
        const p=await this.service.updatePartner(old.id,data);
        this.draft.code=p.code;this.draft.status=p.status;
        this.admin.record('Partners','Partner updated',p.name,old,p,p.id);
        this.feedback.set('Partner profile saved.');
      }
    }catch(e){this.fail(e);}finally{this.busy.set(false);}
  }
  async lifecycle(p:Partner){
    if(this.busy())return;
    const restoring=p.status==='Archived';
    if(!window.confirm(restoring?'Restore this partner as Pending?':'Archive this partner? Login will be disabled and its records retained.'))return;
    this.busy.set(true);this.error.set('');this.feedback.set('');
    try{
      if(restoring)await this.service.restorePartner(p.id);else await this.service.archivePartner(p.id);
      this.admin.record('Partners',restoring?'Partner restored':'Partner archived',p.name,p,await this.service.getPartner(p.id),p.id);
      this.mode.set(null);this.selectedId.set('');
    }catch(e){this.fail(e);}finally{this.busy.set(false);}
  }
  clearPasswords(){this.password='';this.confirmPassword='';}
  toggleEngine(code:string,checked:boolean){
    if(!this.engines.some(e=>e.code===code&&e.implemented)||!this.selected()?.accountCreated)return;
    if(checked){this.engineDraft={...this.engineDraft,[code]:['view']};}
    else {const next={...this.engineDraft};delete next[code];this.engineDraft=next;}
  }
  hasEngine(code:string){return Object.prototype.hasOwnProperty.call(this.engineDraft,code);}
  togglePermission(code:string,action:string,checked:boolean){
    if(!this.engines.some(e=>e.code===code&&e.implemented)||!this.hasEngine(code))return;
    const current=this.engineDraft[code];
    this.engineDraft={...this.engineDraft,[code]:checked?[...new Set([...current,action])]:current.filter(p=>p!==action)};
  }
  async saveEngines(){
    if(this.busy()||!this.selected()?.accountCreated)return;
    this.busy.set(true);this.error.set('');this.feedback.set('');
    try{
      const result=await this.service.saveEngineAccess(this.selectedId(),this.engineDraft);
      this.engineDraft=Object.fromEntries(Object.entries(result).map(([code,permissions])=>[code,[...permissions]]));
      this.admin.record('Partners','Engine permissions updated',this.selected()?.name??'',null,result,this.selectedId());
      this.feedback.set('Engine permissions saved.');
    }catch(e){this.fail(e);}finally{this.busy.set(false);}
  }
  async createAccount(){
    if(this.busy()||this.selected()?.accountCreated)return;
    this.error.set('');this.feedback.set('');
    if(this.password!==this.confirmPassword){this.error.set('Passwords do not match.');return;}
    this.busy.set(true);
    try{
      const p=await this.service.createAccount(this.selectedId(),this.password,this.confirmPassword);
      this.draft={...this.draft,status:p.status};
      this.admin.record('Partners','Partner account created',p.name,null,{email:p.email},p.id);
      this.feedback.set('Account created. The partner can sign in with the registered email and the password you entered.');
    }catch(e){this.fail(e);}finally{this.clearPasswords();this.busy.set(false);}
  }
}
