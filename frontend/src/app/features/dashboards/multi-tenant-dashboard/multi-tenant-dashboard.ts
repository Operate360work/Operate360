
import { Component, computed, signal } from '@angular/core';

import {
  SideNavigationBar,
  NavigationItem,
  SidebarProfile
} from '../../../shared/reusable-components/side-navigation-bar/side-navigation-bar';

// ==========================================
// ORGANIZATION MODELS
// ==========================================

type OrganizationStatus = 'Active' | 'Pending' | 'Suspended';

interface Organization {
  id: string;
  name: string;
  workspace: string;
  owner: string;
  email: string;
  users: number;
  registeredDate: string;
  status: OrganizationStatus;
}


// ==========================================
// COMPONENT
// ==========================================

@Component({
  selector: 'app-multi-tenant-dashboard',
  imports: [SideNavigationBar],
  templateUrl: './multi-tenant-dashboard.html',
  styleUrl: './multi-tenant-dashboard.css'
})
export class MultiTenantDashboard {

  // ==========================================
  // SIDEBAR STATE
  // ==========================================

  readonly sidebarCollapsed = signal(false);

  readonly mobileSidebarOpen = signal(false);

  readonly activeMenu = signal('dashboard');


 // ==========================================
// SIDEBAR CONFIGURATION
// ==========================================

readonly menuItems: NavigationItem[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    icon: 'dashboard',
    route: '/admin/dashboard'
  },
  {
    id: 'organizations',
    label: 'Organizations',
    icon: 'building',
    children: [
      {
        id: 'all-organizations',
        label: 'All organizations',
        icon: 'list',
        route: '/admin/organizations'
      },
      {
        id: 'add-organization',
        label: 'Add organization',
        icon: 'add',
        route: '/admin/organizations/create'
      },
      {
        id: 'organization-status',
        label: 'Organization status',
        icon: 'folder',
        children: [
          {
            id: 'active-organizations',
            label: 'Active',
            icon: 'building',
            route: '/admin/organizations/active'
          },
          {
            id: 'pending-organizations',
            label: 'Pending',
            icon: 'clock',
            route: '/admin/organizations/pending'
          },
          {
            id: 'suspended-organizations',
            label: 'Suspended',
            icon: 'building',
            route: '/admin/organizations/suspended'
          }
        ]
      }
    ]
  },
  {
    id: 'users',
    label: 'Users',
    icon: 'users',
    children: [
      {
        id: 'all-users',
        label: 'All users',
        icon: 'list',
        route: '/admin/users'
      },
      {
        id: 'roles-permissions',
        label: 'Roles & permissions',
        icon: 'settings',
        children: [
          {
            id: 'roles',
            label: 'Roles',
            icon: 'users',
            route: '/admin/users/roles'
          },
          {
            id: 'permissions',
            label: 'Permissions',
            icon: 'clipboard',
            route: '/admin/users/permissions'
          }
        ]
      }
    ]
  },
  {
    id: 'subscriptions',
    label: 'Subscriptions',
    icon: 'credit-card',
    children: [
      {
        id: 'subscription-plans',
        label: 'Plans',
        icon: 'list',
        route: '/admin/subscriptions/plans'
      },
      {
        id: 'active-subscriptions',
        label: 'Active subscriptions',
        icon: 'credit-card',
        route: '/admin/subscriptions/active'
      }
    ]
  },
  {
    id: 'audit-logs',
    label: 'Audit logs',
    icon: 'clipboard',
    route: '/admin/audit-logs'
  },
  {
    id: 'settings',
    label: 'Settings',
    icon: 'settings',
    route: '/admin/settings'
  }
];


  // ==========================================
  // SIDEBAR PROFILE CONFIGURATION
  // ==========================================

  readonly sidebarProfile: SidebarProfile = {
    name: 'Administrator',
    role: 'Super Admin',
    initials: 'AD'
  };


  // ==========================================
  // SEARCH AND FILTER STATE
  // ==========================================

  readonly searchQuery = signal('');

  readonly statusFilter = signal('All');


  // ==========================================
  // DUMMY ORGANIZATION DATA
  // ==========================================

  readonly organizations = signal<Organization[]>([
    {
      id: 'ORG-0001',
      name: 'Acme Technologies',
      workspace: 'acme-tech',
      owner: 'Rahul Sharma',
      email: 'admin@acme.com',
      users: 32,
      registeredDate: '01 Dec 2026',
      status: 'Active'
    },
    {
      id: 'ORG-0002',
      name: 'Nexus Solutions',
      workspace: 'nexus-solutions',
      owner: 'Priya Patel',
      email: 'admin@nexus.com',
      users: 18,
      registeredDate: '02 Dec 2026',
      status: 'Active'
    },
    {
      id: 'ORG-0003',
      name: 'Vertex Industries',
      workspace: 'vertex-industries',
      owner: 'Amit Shah',
      email: 'admin@vertex.com',
      users: 1,
      registeredDate: '03 Dec 2026',
      status: 'Pending'
    },
    {
      id: 'ORG-0004',
      name: 'Nova Enterprises',
      workspace: 'nova-enterprises',
      owner: 'Neha Joshi',
      email: 'admin@nova.com',
      users: 12,
      registeredDate: '04 Dec 2026',
      status: 'Suspended'
    },
    {
      id: 'ORG-0005',
      name: 'Cloudline Systems',
      workspace: 'cloudline',
      owner: 'Rohan Mehta',
      email: 'admin@cloudline.com',
      users: 24,
      registeredDate: '05 Dec 2026',
      status: 'Active'
    }
  ]);


  // ==========================================
  // DASHBOARD STATISTICS
  // ==========================================

  readonly totalOrganizations = computed(
    () => this.organizations().length
  );

  readonly activeOrganizations = computed(
    () => this.organizations().filter(
      org => org.status === 'Active'
    ).length
  );

  readonly pendingOrganizations = computed(
    () => this.organizations().filter(
      org => org.status === 'Pending'
    ).length
  );

  readonly suspendedOrganizations = computed(
    () => this.organizations().filter(
      org => org.status === 'Suspended'
    ).length
  );


  // ==========================================
  // SEARCH AND STATUS FILTERING
  // ==========================================

  readonly filteredOrganizations = computed(() => {

    const search = this.searchQuery().trim().toLowerCase();

    const status = this.statusFilter();

    return this.organizations().filter(org => {

      const matchesSearch =
        org.name.toLowerCase().includes(search) ||
        org.workspace.toLowerCase().includes(search) ||
        org.owner.toLowerCase().includes(search) ||
        org.email.toLowerCase().includes(search) ||
        org.id.toLowerCase().includes(search);

      const matchesStatus =
        status === 'All' || org.status === status;

      return matchesSearch && matchesStatus;

    });

  });


  // ==========================================
  // SIDEBAR ACTIONS
  // ==========================================

  toggleSidebar(): void {
    this.sidebarCollapsed.update(value => !value);
  }


  toggleMobileSidebar(): void {
    this.mobileSidebarOpen.update(value => !value);
  }


  closeMobileSidebar(): void {
    this.mobileSidebarOpen.set(false);
  }


  onMenuSelected(item: NavigationItem): void {

    this.activeMenu.set(item.id);

    console.info('Selected menu:', item.label);

    console.info('Selected route:', item.route);

    // Actual route navigation will be
    // implemented in the admin layout.

  }


  // ==========================================
  // FILTER ACTIONS
  // ==========================================

  resetFilters(): void {

    this.searchQuery.set('');

    this.statusFilter.set('All');

  }


  // ==========================================
  // ORGANIZATION ACTIONS
  // ==========================================

  addOrganization(): void {

    console.info('Add organization clicked');

  }


  viewOrganization(organization: Organization): void {

    console.info('View organization:', organization.id);

  }


  editOrganization(organization: Organization): void {

    console.info('Edit organization:', organization.id);

  }


  // ==========================================
  // LOGOUT
  // ==========================================

  logout(): void {

    console.info('Logout clicked');

    // Authentication service integration
    // will be implemented later.

  }

}
