import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PartnerService } from '../../../../../core/services/partner.service';
import { AdminPreviewService } from '../../../../../core/services/admin-preview.service';
import type { Partner, PartnerUpdateRequest } from '../../../../../core/models/partners.model';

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
  readonly invitation=computed(()=>this.admin.invitations()[this.selectedId()]);
  draft=blank();
  engineDraft:string[]=[];

  setSearch(value:string){this.search.set(value);this.page.set(1);}
  setStatus(value:string){this.status.set(value);this.page.set(1);}
  add(){this.selectedId.set('');this.draft=blank();this.error.set('');this.feedback.set('');this.mode.set('create');}
  open(p:Partner){this.selectedId.set(p.id);this.draft={name:p.name,code:p.code,type:p.type,contactPerson:p.contactPerson,email:p.email,phone:p.phone,status:p.status};this.engineDraft=[...(this.admin.grants()[p.id]??[])];this.tab.set('Overview');this.error.set('');this.feedback.set('');this.mode.set('manage');}
  close(){if(!this.busy()){this.mode.set(null);this.selectedId.set('');this.error.set('');this.feedback.set('');}}
  selectTab(value:string){this.tab.set(value);this.error.set('');this.feedback.set('');}
  private fail(e:unknown){this.error.set(e instanceof Error?e.message:'Operation failed.');}
  async save(){
    if(this.busy()||!this.mode())return;
    this.busy.set(true);this.error.set('');this.feedback.set('');
    const data={...this.draft,name:this.draft.name.trim(),code:this.draft.code.trim(),contactPerson:this.draft.contactPerson.trim(),email:this.draft.email.trim().toLowerCase(),phone:this.draft.phone.trim()};
    try{
      if(this.mode()==='create'){
        const {status: _status,...payload}=data;
        const p=await this.service.createPartner(payload);
        this.admin.record('Partners','Partner registered',p.name,null,p,p.id);
        this.setStatus('All');this.setSearch('');this.mode.set(null);
      }else{
        const old=this.selected();
        if(!old)throw new Error('Select a partner.');
        const p=await this.service.updatePartner(old.id,data);
        this.admin.record('Partners','Partner updated',p.name,old,p,p.id);
        this.feedback.set('Partner profile saved in preview.');
      }
    }catch(e){this.fail(e);}finally{this.busy.set(false);}
  }
  async lifecycle(p:Partner){
    if(this.busy())return;
    const restoring=p.status==='Archived';
    if(!window.confirm(restoring?'Restore this partner as Pending?':'Archive this partner? Its preview record will be retained.'))return;
    this.busy.set(true);this.error.set('');this.feedback.set('');
    try{
      if(restoring)await this.service.restorePartner(p.id);else await this.service.archivePartner(p.id);
      this.admin.record('Partners',restoring?'Partner restored':'Partner archived',p.name,p,await this.service.getPartner(p.id),p.id);
      this.mode.set(null);this.selectedId.set('');
    }catch(e){this.fail(e);}finally{this.busy.set(false);}
  }
  toggleEngine(code:string,checked:boolean){this.engineDraft=checked?[...new Set([...this.engineDraft,code])]:this.engineDraft.filter(c=>c!==code);}
  saveEngines(){this.error.set('');this.feedback.set('');try{this.admin.saveGrants(this.selectedId(),this.engineDraft);this.feedback.set('Engine grants saved in preview.');}catch(e){this.fail(e);}}
  prepareInvitation(){this.error.set('');this.feedback.set('');try{this.admin.preparePartnerInvitation(this.selectedId());this.feedback.set('Invitation prepared in preview. No email was sent.');}catch(e){this.fail(e);}}
}
