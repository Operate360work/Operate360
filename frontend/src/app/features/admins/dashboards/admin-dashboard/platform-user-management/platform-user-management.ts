import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PlatformUserService } from '../../../../../core/services/platform-user.service';
import type { PlatformAccount } from '../../../../../core/services/platform-user.service';

@Component({selector:'app-platform-user-management',imports:[FormsModule],templateUrl:'./platform-user-management.html'})
export class PlatformUserManagement {
  readonly service=inject(PlatformUserService);
  readonly search=signal('');
  readonly status=signal('All');
  readonly modal=signal(false);
  readonly editingId=signal('');
  readonly error=signal('');
  readonly feedback=signal('');
  readonly busy=signal(false);
  readonly filtered=computed(()=>this.service.users().filter(u=>
    (this.status()==='All'||u.active===(this.status()==='Active')) &&
    [u.name,u.email,u.role].join(' ').toLowerCase().includes(this.search().trim().toLowerCase())));
  draft={name:'',email:'',active:true,password:'',confirmPassword:''};
  async ngOnInit(){this.busy.set(true);try{await this.service.load();}catch(e){this.error.set(this.service.errorMessage(e));}finally{this.busy.set(false);}}
  open(u?:PlatformAccount){
    if(this.busy()||!this.service.canManage()||u?.protected)return;
    this.error.set('');this.feedback.set('');this.editingId.set(u?.id??'');
    this.draft={name:u?.name??'',email:u?.email??'',active:u?.active??true,password:'',confirmPassword:''};
    this.modal.set(true);
  }
  close(){if(this.busy())return;this.clearPasswords();this.modal.set(false);this.error.set('');}
  clearPasswords(){this.draft.password='';this.draft.confirmPassword='';}
  async save(){
    if(this.busy())return;
    this.error.set('');this.feedback.set('');
    const {password,confirmPassword,...profile}=this.draft;
    if(password!==confirmPassword){this.error.set('Passwords do not match.');return;}
    this.busy.set(true);
    try{
      await this.service.save({...profile,...(password?{password,confirmPassword}:{})},this.editingId()||undefined);
      this.modal.set(false);this.feedback.set('Platform account saved.');
    }catch(e){this.error.set(this.service.errorMessage(e));}
    finally{this.clearPasswords();this.busy.set(false);}
  }
  async toggle(u:PlatformAccount){
    if(this.busy()||u.protected||!this.service.canManage()||!window.confirm(u.active?'Deactivate this account?':'Activate this account?'))return;
    this.error.set('');this.feedback.set('');this.busy.set(true);
    try{await this.service.save({active:!u.active},u.id);this.feedback.set('Account status updated.');}
    catch(e){this.error.set(this.service.errorMessage(e));}finally{this.busy.set(false);}
  }
}
