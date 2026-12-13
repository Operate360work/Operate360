import { Component, inject, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import type { AuthSession } from '../../../core/models/auth.model';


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
export class PartnersDashboard implements OnInit {


  // ========================================
  // DEPENDENCY INJECTION
  // ========================================

  private readonly router = inject(Router);


  // ========================================
  // PARTNER DETAILS
  // ========================================

  private readonly auth = inject(AuthService);
  private readonly session = signal<AuthSession | null>(null);
  readonly error = signal('');
  readonly busy = signal(false);

  get partner() {
    const session = this.session();
    const name = session?.user?.fullName || session?.user?.email || '';
    return {
      id: session?.user?.id || '', name,
      initials: name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase(),
      companyName: session?.organization?.name || '',
      email: session?.user?.email || '',
      role: session?.organization?.role || '',
      designation: session?.organization?.role || '',
      licenseType: 'Not configured',
      status: session?.organization?.status || ''
    };
  }

  async ngOnInit(): Promise<void> {
    try {
      const session = await this.auth.getSession();
      if (!session.authenticated || session.scope !== 'organization' ||
          !session.user || session.organization?.status !== 'Active' ||
          !['Manager', 'Employee'].includes(session.organization.role)) {
        await this.router.navigateByUrl('/admin/login');
        return;
      }
      this.session.set(session);
    } catch (error) {
      this.error.set(this.auth.getErrorMessage(error, 'Unable to load your profile.'));
    }
  }


  // ========================================
  // CUSTOMER ORGANIZATIONS
  // ========================================

  readonly customers: CustomerOrganization[] = [];


  // ========================================
  // DASHBOARD STATISTICS
  // ========================================

  readonly dashboardStats = [

    {
      title: 'Total Customers',

      value: this.customers.length,

      description: 'Assigned customer organizations'
    },

    {
      title: 'Total Applications',

      value: this.customers.reduce(
        (total, customer) =>
          total + customer.totalApplications,
        0
      ),

      description: 'Applications across customers'
    },

    {
      title: 'Published Solutions',

      value: this.customers.reduce(
        (total, customer) =>
          total + customer.publishedApplications,
        0
      ),

      description: 'Published business applications'
    },

    {
      title: 'Draft Applications',

      value: this.customers.reduce(
        (total, customer) =>
          total +
          customer.totalApplications -
          customer.publishedApplications,
        0
      ),

      description: 'Applications under development'
    }

  ];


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
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.auth.logout();
      this.session.set(null);
      await this.router.navigateByUrl('/admin/login');
    } catch (error) {
      this.error.set(this.auth.getErrorMessage(error, 'Logout failed. Please retry.'));
    } finally {
      this.busy.set(false);
    }
  }
}
