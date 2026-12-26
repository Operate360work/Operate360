import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminPreviewService, PERMISSION_GROUPS, ALL_ADMIN_PERMISSIONS } from '../../../../../core/services/admin-preview.service';
import type { PlatformRole } from '../../../../../core/services/admin-preview.service';
@Component({selector:'app-role-management',imports:[FormsModule],templateUrl:'./role-management.html'})
export class RoleManagement{
  readonly admin=inject(AdminPreviewService);
  readonly groups=PERMISSION_GROUPS;
  readonly search=signal('');
  readonly selectedId=signal<string|null>(null);
  readonly modal=signal(false);
  readonly error=signal('');
  readonly filtered=computed(()=>this.admin.roles().filter(r=>r.name.toLowerCase().includes(this.search().trim().toLowerCase())));
  readonly selected=computed(()=>this.admin.roles().find(r=>r.id===this.selectedId()));
  draft={name:'',description:'',permissions:[] as string[]};
  open(r?:PlatformRole){this.error.set('');this.selectedId.set(r?.id??null);this.draft=r?{name:r.name,description:r.description,permissions:[...r.permissions]}:{name:'',description:'',permissions:[]};this.modal.set(true);}
  close(){this.modal.set(false);this.error.set('');}
  count(id:string){return this.admin.users().filter(u=>u.roleId===id).length;}
  toggle(key:string,checked:boolean){this.draft.permissions=checked?[...new Set([...this.draft.permissions,key])]:this.draft.permissions.filter(p=>p!==key);}
  selectAll(checked:boolean){this.draft.permissions=checked?[...ALL_ADMIN_PERMISSIONS]:[];}
  save(){this.error.set('');try{this.admin.saveRole(this.draft,this.selectedId()??undefined);this.close();}catch(e){this.error.set(e instanceof Error?e.message:'Unable to save role.');}}
  remove(role:PlatformRole){if(!window.confirm('Delete '+role.name+'?'))return;this.error.set('');try{this.admin.deleteRole(role.id);}catch(e){this.error.set(e instanceof Error?e.message:'Unable to delete role.');}}
}
