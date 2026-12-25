import { EngineAccessService, EngineAccess } from '../../../core/services/engine-access.service';
import { AuthService } from '../../../core/services/auth.service';
import { FormRepositoryService } from '../../../core/services/form-repository.service';
import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';


// ==========================================
// CUSTOMER IMPLEMENTATION TYPES
// ==========================================

type ImplementationStatus =
  | 'Live'
  | 'In Progress'
  | 'Planning';

interface CustomerOrganization {

  id: string;

  name: string;

  industry: string;

  totalApplications: number;

  publishedApplications: number;

  status: ImplementationStatus;

}


// ==========================================
// COMPONENT
// ==========================================

@Component({

  selector: 'app-partners-dashboard',

  standalone: true,

  imports: [],

  templateUrl: './partners-dashboard.html',

  styleUrl: './partners-dashboard.css'

})
export class PartnersDashboard {

  openDataModelDesigner(): void {

  if (this.assigned('Data Model Designer')) {

    void this.router.navigate([
      '/partner/engines/data-model-designer'
    ]);
  }
}


  // ========================================
  // DEPENDENCY INJECTION
  // ========================================

  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);


  // ========================================
  // PARTNER DETAILS
  // ========================================

  partner = signal({id:'',name:'',initials:'',companyName:'',email:'',role:'',designation:'',licenseType:'Not configured',status:''});
  private engineService = inject(EngineAccessService);
  private formsRepo=inject(FormRepositoryService);
  readonly formCount=signal(0);
  readonly publishedCount=signal(0);
  readonly access = signal<EngineAccess>({});
  readonly accessError = signal('');
  readonly accessLoading = signal(true);
  readonly statsError = signal('');
  async ngOnInit() {
    await this.loadAccess();
  }
  async loadAccess() {
    this.accessLoading.set(true);
    this.accessError.set('');
    this.statsError.set('');
    this.access.set({});
    this.formCount.set(0);
    this.publishedCount.set(0);
    try {
      const session = await this.auth.getSession();
      const u = session.user, o = session.organization;
      if (!session.authenticated || session.scope !== 'partner' || !u || !o) {
        this.accessError.set('Partner session unavailable. Please sign in again.');
        return;
      }
      this.partner.set({id:u.id,name:u.fullName,initials:u.fullName.slice(0,2).toUpperCase(),companyName:o.name,email:u.email,role:o.role,designation:o.role,licenseType:'Not configured',status:o.status});
      this.customers.set([{id:o.id,name:o.name,industry:'Not configured',totalApplications:0,publishedApplications:0,status:'Planning'}]);
      this.access.set(await this.engineService.mine());
    } catch (error) {
      this.accessError.set(this.auth.getErrorMessage(error, 'Unable to load engine access.'));
    } finally {
      this.accessLoading.set(false);
    }
    if (this.canOpenFormBuilder()) {
      try {
        const forms = await this.formsRepo.list();
        this.formCount.set(forms.filter(f => !f.isArchived).length);
        this.publishedCount.set(forms.filter(f => f.isPublished).length);
      } catch (error) {
        this.statsError.set(this.auth.getErrorMessage(error, 'Unable to load form statistics.'));
      }
    }
  }
  assigned(name: string) { return this.access()[name.toLowerCase().replaceAll(' ', '_')] !== undefined; }
  canOpenFormBuilder() { return this.access()['form_builder']?.includes('view') === true; }
  openFormBuilder() {
    if (this.canOpenFormBuilder()) void this.router.navigate(['/partner/engines/form-builder']);
  }


  // ========================================
  // CUSTOMER ORGANIZATIONS
  // ========================================

  readonly customers = signal<CustomerOrganization[]>([]);


  // ========================================
  // DASHBOARD STATISTICS
  // ========================================

  get dashboardStats() { return [

    {
      title: 'Total Customers',

      value: this.customers().length,

      description: 'Assigned customer organizations'
    },

    {
      title: 'My Forms',

      value: this.formCount(),

      description: 'Non-archived forms in current organization'
    },

    {
      title: 'Published Forms',

      value: this.publishedCount(),

      description: 'Published form definitions'
    },

    {
      title: 'Not Published',

      value: this.formCount()-this.publishedCount(),

      description: 'Draft or unpublished forms'
    }

  ]; }


  // ========================================
  // SIDEBAR NAVIGATION
  // ========================================

  readonly menuItems = [

    'Customer Organizations',

    'Applications',

    'Low-Code Studio',

    'Templates',

    'Reports',

    'Settings'

  ];


  // ========================================
  // LOW-CODE STUDIO TOOLS
  // ========================================

  readonly studioTools = [

    {
      name: 'Application Builder',

      description:
        'Create and configure business applications.'
    },

    {
      name: 'Form Builder',

      description:
        'Design dynamic forms and data entry screens.'
    },

    {
      name: 'Dashboard Builder',

      description:
        'Build configurable business dashboards.'
    },

    {
      name: 'Report Builder',

      description:
        'Design and generate business reports.'
    },

    {
      name: 'Workflow Designer',

      description:
        'Configure business processes and approvals.'
    },

    {
      name: 'Rule Engine',

      description:
        'Define business rules and automated actions.'
    },

    {
      name: 'Data Model Designer',

      description:
        'Create entities, fields and relationships.'
    },

    {
      name: 'Access Management',

      description:
        'Configure roles and application permissions.'
    }

  ];


  // ========================================
  // CUSTOMER STATUS STYLING
  // ========================================

  getStatusClass(status: ImplementationStatus): string {

    switch (status) {

      case 'Live':

        return 'bg-emerald-50 text-emerald-700';

      case 'In Progress':

        return 'bg-blue-50 text-blue-700';

      case 'Planning':

        return 'bg-amber-50 text-amber-700';

      default:

        return 'bg-slate-100 text-slate-600';

    }

  }


  // ========================================
  // TEMPORARY LOGOUT
  // ========================================

  async logout(): Promise<void> {
    try {
      await this.auth.logout();
      await this.router.navigate(['/admin/login']);
    } catch (error) {
      alert(this.auth.getErrorMessage(error, 'Unable to sign out. Please try again.'));
    }
  }

}


// ============================================
// TEMPORARY PARTNER DASHBOARD DATA
// DEVELOPMENT AND TESTING ONLY
//
// REPLACE THIS SECTION AFTER API INTEGRATION
// ============================================

