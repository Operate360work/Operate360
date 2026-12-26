import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { EngineAccessService, PARTNER_ENGINE_CATALOG, type EngineAccess } from '../../../core/services/engine-access.service';
import { FormRepositoryService } from '../../../core/services/form-repository.service';
import { PartnerOrganizationService } from '../../../core/services/partner-organization.service';
import type { Organization, OrganizationCreateRequest, OrganizationStatus } from '../../../core/models/organizations.model';

const blank = (): OrganizationCreateRequest => ({
  organizationName:'',workspace:'',fullName:'',email:'',password:'',confirmPassword:''
});

@Component({
  selector:'app-partners-dashboard',
  standalone:true,
  imports:[FormsModule],
  templateUrl:'./partners-dashboard.html'
})
export class PartnersDashboard {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly accessService = inject(EngineAccessService);
  private readonly clients = inject(PartnerOrganizationService);
  private readonly forms = inject(FormRepositoryService);
  readonly menu = signal<'dashboard'|'organizations'>('dashboard');
  readonly organizations = signal<Organization[]>([]);
  readonly access = signal<EngineAccess>({});
  readonly selected = computed(()=>this.auth.currentOrganization());
  readonly independent = computed(()=>!!this.auth.session()?.partnerId);
  readonly partnerName = computed(()=>this.auth.session()?.partnerName || this.auth.currentUser()?.fullName || 'Partner');
  readonly userName = computed(()=>this.auth.currentUser()?.fullName || '');
  readonly tools = computed(()=>PARTNER_ENGINE_CATALOG.filter(e=>e.implemented&&this.access()[e.code]?.includes('view')));
  readonly busy = signal(false);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly feedback = signal('');
  readonly search = signal('');
  readonly filtered = computed(()=>this.organizations().filter(o=>[o.name,o.workspace,o.email,o.owner].join(' ').toLowerCase().includes(this.search().trim().toLowerCase())));
  readonly formCount = signal<number|null>(null);
  readonly publishedCount = signal<number|null>(null);
  readonly modal = signal<'create'|'edit'|null>(null);
  readonly editingId = signal('');
  draft = blank();
  status: OrganizationStatus = 'Active';
  private generation=0;

  async ngOnInit(){await this.load();}
  async load(){
    const generation=++this.generation;
    this.loading.set(true);this.error.set('');this.access.set({});
    try{
      const session=await this.auth.refreshSession();
      if(!session.authenticated||session.scope!=='partner'){
        await this.router.navigate(['/admin/login']);return;
      }
      const [access,organizations]=await Promise.all([
        this.accessService.mine(true),
        session.partnerId?this.clients.list():Promise.resolve(session.organization?[{
          id:session.organization.id,name:session.organization.name,workspace:session.organization.workspace,
          owner:'',email:'',users:0,registeredDate:'',status:session.organization.status
        }]:[])
      ]);
      if(generation!==this.generation)return;
      this.access.set(access);this.organizations.set(organizations);
      await this.loadStats(generation);
    }catch(e){if(generation===this.generation)this.error.set(this.auth.getErrorMessage(e,'Unable to load partner dashboard.'));}
    finally{if(generation===this.generation)this.loading.set(false);}
  }

  private async loadStats(generation=this.generation){
    this.formCount.set(null);this.publishedCount.set(null);
    if(!this.selected()||!this.access()['form_builder']?.includes('view'))return;
    try{
      const rows=await this.forms.list();
      if(generation!==this.generation)return;
      this.formCount.set(rows.filter(f=>!f.isArchived).length);
      this.publishedCount.set(rows.filter(f=>f.isPublished).length);
    }catch(e){if(generation===this.generation)this.error.set(this.forms.errorMessage(e,'Unable to load form statistics.'));}
  }

  selectById(id:string){void this.selectClient(this.organizations().find(o=>o.id===id)??null);}

  async selectClient(o: Organization|null){
    if(this.busy()||this.loading()||!this.independent()||(o&&o.status!=='Active'))return;
    this.busy.set(true);this.error.set('');this.feedback.set('');
    try{
      await this.auth.selectPartnerClient(o?.id??null);
      this.accessService.invalidateAccess();
      await this.load();
      if(o)this.feedback.set('Selected '+o.name+'.');
    }catch(e){this.error.set(this.auth.getErrorMessage(e,'Unable to select customer.'));}
    finally{this.busy.set(false);}
  }

  openEngine(route:string){
    if(!this.busy()&&this.selected()?.status==='Active'&&this.tools().some(e=>e.route===route)){
      void this.router.navigateByUrl(route);
    }
  }

  openCreate(){
    if(!this.independent()||this.busy()||this.loading())return;
    this.draft=blank();this.status='Active';this.editingId.set('');
    this.error.set('');this.feedback.set('');this.modal.set('create');
  }

  openEdit(o:Organization){
    if(!this.independent()||this.busy()||this.loading())return;
    this.draft={...blank(),organizationName:o.name,workspace:o.workspace};
    this.status=o.status;this.editingId.set(o.id);
    this.error.set('');this.feedback.set('');this.modal.set('edit');
  }

  clearPasswords(){this.draft.password='';this.draft.confirmPassword='';}
  close(){if(this.busy())return;this.clearPasswords();this.modal.set(null);this.error.set('');}

  async save(){
    if(this.busy()||!this.modal())return;
    this.error.set('');this.feedback.set('');
    if(this.modal()==='create'&&this.draft.password!==this.draft.confirmPassword){
      this.error.set('Passwords do not match.');return;
    }
    this.busy.set(true);
    const creating=this.modal()==='create';
    try{
      if(creating){
        await this.clients.create({...this.draft});
      }else{
        await this.clients.update(this.editingId(),{name:this.draft.organizationName,workspace:this.draft.workspace,status:this.status});
      }
      this.modal.set(null);
      await this.load();
      this.feedback.set(creating?'Customer organization and owner account created.':'Customer organization updated.');
    }catch(e){this.error.set(this.clients.errorMessage(e));}
    finally{this.clearPasswords();this.busy.set(false);}
  }

  async logout(){
    if(this.busy())return;
    this.generation++;
    this.busy.set(true);
    try{await this.auth.logout();this.accessService.invalidateAccess();await this.router.navigate(['/admin/login']);}
    catch(e){this.error.set(this.auth.getErrorMessage(e,'Unable to sign out.'));}
    finally{this.busy.set(false);}
  }
}
