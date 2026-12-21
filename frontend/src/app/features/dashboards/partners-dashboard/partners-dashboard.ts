import { AuthService } from '../../../core/services/auth.service';
import { Component, inject } from '@angular/core';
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


  // ========================================
  // DEPENDENCY INJECTION
  // ========================================

  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);


  // ========================================
  // PARTNER DETAILS
  // ========================================

  readonly partner = DUMMY_PARTNER_DATA.profile;


  // ========================================
  // CUSTOMER ORGANIZATIONS
  // ========================================

  readonly customers = DUMMY_PARTNER_DATA.customers;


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

const DUMMY_PARTNER_DATA = {

  profile: {

    id: 'PTR-0001',

    name: 'Rahul Sharma',

    initials: 'RS',

    companyName: 'Infosys',

    email: 'rahul.sharma@infosys.com',

    role: 'Implementation Partner',

    designation: 'Implementation Consultant',

    licenseType: 'Enterprise Partner',

    status: 'Active'

  },

  customers: [

    {
      id: 'ORG-0001',

      name: 'Apex Manufacturing',

      industry: 'Manufacturing',

      totalApplications: 3,

      publishedApplications: 2,

      status: 'Live'

    },

    {
      id: 'ORG-0002',

      name: 'Vertex Technologies',

      industry: 'Information Technology',

      totalApplications: 2,

      publishedApplications: 1,

      status: 'In Progress'

    },

    {
      id: 'ORG-0003',

      name: 'Horizon Retail',

      industry: 'Retail',

      totalApplications: 2,

      publishedApplications: 1,

      status: 'In Progress'

    },

    {
      id: 'ORG-0004',

      name: 'Nova Logistics',

      industry: 'Logistics',

      totalApplications: 1,

      publishedApplications: 1,

      status: 'Live'

    }

  ] as CustomerOrganization[]

};

// ============================================
// END TEMPORARY DUMMY DATA
// ============================================