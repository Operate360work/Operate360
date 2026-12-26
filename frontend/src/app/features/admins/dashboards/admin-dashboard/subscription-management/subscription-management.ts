import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminPreviewService } from '../../../../../core/services/admin-preview.service';
import type { PartnerSubscription, SubscriptionPlan } from '../../../../../core/services/admin-preview.service';
import { PartnerService } from '../../../../../core/services/partner.service';
const blankPlan=():Omit<SubscriptionPlan,'id'>=>({name:'',description:'',maxOrganizations:1,storageGb:5,engineCodes:[],active:true});
@Component({selector:'app-subscription-management',imports:[FormsModule],templateUrl:'./subscription-management.html'})
export class SubscriptionManagement{
  readonly admin=inject(AdminPreviewService);
  readonly partners=inject(PartnerService);
  readonly eligiblePartners=computed(()=>this.partners.allPartners().filter(p=>p.status!=='Archived'));
  readonly activePlans=computed(()=>this.admin.plans().filter(p=>p.active));
  readonly tab=signal<'plans'|'assignments'>('plans');
  readonly modal=signal<'plan'|'assign'|null>(null);
  readonly editId=signal('');
  readonly error=signal('');
  readonly feedback=signal('');
  planDraft=blankPlan();
  assignment={partnerId:'',planId:'',startDate:'',endDate:''};
  partnerName(id:string){return this.partners.allPartners().find(p=>p.id===id)?.name??id;}
  planName(id:string){return this.admin.plans().find(p=>p.id===id)?.name??'Unknown plan';}
  openPlan(p?:SubscriptionPlan){this.error.set('');this.feedback.set('');this.editId.set(p?.id??'');this.planDraft=p?{name:p.name,description:p.description,maxOrganizations:p.maxOrganizations,storageGb:p.storageGb,engineCodes:[...p.engineCodes],active:p.active}:blankPlan();this.modal.set('plan');}
  toggleEngine(code:string,checked:boolean){this.planDraft.engineCodes=checked?[...new Set([...this.planDraft.engineCodes,code])]:this.planDraft.engineCodes.filter(c=>c!==code);}
  savePlan(){this.error.set('');try{this.admin.savePlan(this.planDraft,this.editId()||undefined);this.modal.set(null);this.feedback.set('Plan saved in preview.');}catch(e){this.fail(e);}}
  openAssignment(s?:PartnerSubscription){this.error.set('');this.feedback.set('');this.assignment=s?{partnerId:s.partnerId,planId:s.planId,startDate:s.startDate,endDate:s.endDate}:{partnerId:'',planId:'',startDate:new Date().toISOString().slice(0,10),endDate:''};this.modal.set('assign');}
  saveAssignment(){this.error.set('');try{this.admin.assignSubscription(this.assignment);this.modal.set(null);this.feedback.set('Subscription saved in preview.');}catch(e){this.fail(e);}}
  cancel(s:PartnerSubscription){if(!window.confirm('Cancel this preview subscription?'))return;this.error.set('');try{this.admin.cancelSubscription(s.partnerId);this.feedback.set('Subscription cancelled in preview.');}catch(e){this.fail(e);}}
  close(){this.modal.set(null);this.error.set('');}
  private fail(e:unknown){this.error.set(e instanceof Error?e.message:'Operation failed.');}
}
