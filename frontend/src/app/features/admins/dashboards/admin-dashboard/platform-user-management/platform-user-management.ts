import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { AdminPreviewService } from '../../../../../core/services/admin-preview.service';
import type { PlatformUser } from '../../../../../core/services/admin-preview.service';
type Draft=Pick<PlatformUser,'name'|'email'|'roleId'|'active'>;
@Component({selector:'app-platform-user-management',imports:[FormsModule,DatePipe],templateUrl:'./platform-user-management.html'})
export class PlatformUserManagement{
  readonly admin=inject(AdminPreviewService);
  readonly search=signal('');
  readonly status=signal('All');
  readonly modal=signal(false);
  readonly editingId=signal('');
  readonly error=signal('');
  readonly feedback=signal('');
  readonly filtered=computed(()=>this.admin.users().filter(u=>
    (this.status()==='All'||u.active===(this.status()==='Active')) &&
    [u.name,u.email,this.roleName(u.roleId)].join(' ').toLowerCase().includes(this.search().trim().toLowerCase())));
  draft:Draft={name:'',email:'',roleId:'',active:true};
  roleName(id:string){return this.admin.roles().find(r=>r.id===id)?.name??'Unknown';}
  open(u?:PlatformUser){this.error.set('');this.feedback.set('');this.editingId.set(u?.id??'');this.draft=u?{name:u.name,email:u.email,roleId:u.roleId,active:u.active}:{name:'',email:'',roleId:this.admin.roles().find(r=>!r.protected)?.id??'',active:true};this.modal.set(true);}
  close(){this.modal.set(false);this.error.set('');}
  save(){this.error.set('');try{this.admin.saveUser(this.draft,this.editingId()||undefined);this.modal.set(false);this.feedback.set('Platform user saved in preview.');}catch(e){this.error.set(e instanceof Error?e.message:'Unable to save user.');}}
  toggle(u:PlatformUser){if(!window.confirm(u.active?'Deactivate this preview user?':'Activate this preview user?'))return;this.error.set('');this.feedback.set('');try{this.admin.saveUser({...u,active:!u.active},u.id);this.feedback.set('Status updated in preview.');}catch(e){this.error.set(e instanceof Error?e.message:'Unable to update user.');}}
  invite(u:PlatformUser){this.error.set('');this.feedback.set('');try{this.admin.prepareUserInvitation(u.id);this.feedback.set('Invitation prepared; no email was sent.');}catch(e){this.error.set(e instanceof Error?e.message:'Unable to prepare invitation.');}}
}
