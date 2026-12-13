
import {
  Component,
  computed,
  inject,
  OnInit,
  signal
} from '@angular/core';

import {
  FormBuilder,
  ReactiveFormsModule,
  Validators
} from '@angular/forms';

import { Router } from '@angular/router';

import {
  SideNavigationBar,
  NavigationItem,
  SidebarProfile
} from '../../../shared/reusable-components/side-navigation-bar/side-navigation-bar';

import {
  AuthService,
  Organization,
  OrganizationStatus
} from '../../../core/services/auth.service';


// ==========================================
// COMPONENT
// ==========================================

@Component({
  selector: 'app-multi-tenant-dashboard',
  imports: [SideNavigationBar, ReactiveFormsModule],
  templateUrl: './multi-tenant-dashboard.html',
  styleUrl: './multi-tenant-dashboard.css'
})
export class MultiTenantDashboard implements OnInit {

  readonly sidebarCollapsed = signal(false);

  readonly mobileSidebarOpen = signal(false);

  readonly activeMenu = signal('dashboard');

  private readonly auth = inject(AuthService);

  private readonly router = inject(Router);

  private readonly fb = inject(FormBuilder);


  // ==========================================
  // LOADING AND ERROR STATES
  // ==========================================

  readonly isLoading = signal(true);

  readonly organizationsLoadFailed = signal(false);

  readonly isSaving = signal(false);

  readonly dashboardError = signal('');

  readonly organizationError = signal('');

  readonly showCreateOrganization = signal(false);

  readonly selectedOrganization =
    signal<Organization | null>(null);

  readonly showEditOrganization = signal(false);


  // ==========================================
  // CREATE ORGANIZATION FORM
  // ==========================================

  readonly organizationForm =
    this.fb.nonNullable.group({

      organizationName: [
        '',
        [
          Validators.required,
          Validators.maxLength(255)
        ]
      ],

      workspace: [
        '',
        [
          Validators.required,
          Validators.minLength(3),
          Validators.maxLength(63),
          Validators.pattern(
            /^[a-z0-9]+(?:-[a-z0-9]+)*$/
          )
        ]
      ],

      fullName: [
        '',
        [
          Validators.required,
          Validators.maxLength(150)
        ]
      ],

      email: [
        '',
        [
          Validators.required,
          Validators.email
        ]
      ],

      password: [
        '',
        [
          Validators.required,
          Validators.minLength(8),
          Validators.maxLength(128)
        ]
      ],

      confirmPassword: [
        '',
        [Validators.required]
      ]

    });


  // ==========================================
  // EDIT ORGANIZATION FORM
  // ==========================================

  readonly editForm =
    this.fb.nonNullable.group({

      name: [
        '',
        [
          Validators.required,
          Validators.maxLength(255)
        ]
      ],

      workspace: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(63), Validators.pattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)]],
      owner: ['', [Validators.required, Validators.maxLength(150)]],
      email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
      status: [
        'Active' as OrganizationStatus,
        Validators.required
      ]

    });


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

  sidebarProfile: SidebarProfile = {

    name: 'Administrator',

    role: 'Platform Administrator',

    initials: 'AD'

  };


  // ==========================================
  // SEARCH AND FILTER STATE
  // ==========================================

  readonly searchQuery = signal('');

  readonly statusFilter = signal('All');


  // ==========================================
  // ORGANIZATION DATA
  // ==========================================

  readonly organizations = signal<Organization[]>([]);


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
  // COMPONENT INITIALIZATION
  // ==========================================

  async ngOnInit(): Promise<void> {

    this.isLoading.set(true);

    this.organizationsLoadFailed.set(false);

    this.dashboardError.set('');

    try {

      const session = await this.auth.getSession();

      if (session.user) {

        const name = session.user.fullName;

        this.sidebarProfile = {

          name,

          role: 'Platform Administrator',

          initials: name
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map(value => value.charAt(0))
            .join('')
            .toUpperCase()

        };

      }

      await this.loadOrganizations();

    } catch (error) {

      this.organizationsLoadFailed.set(true);

      this.dashboardError.set(
        this.auth.getErrorMessage(error)
      );

    } finally {

      this.isLoading.set(false);

    }

  }


  // ==========================================
  // LOAD ORGANIZATIONS
  // ==========================================

  async loadOrganizations(): Promise<void> {

    this.isLoading.set(true);

    this.organizationsLoadFailed.set(false);

    this.dashboardError.set('');

    try {

      const organizations =
        await this.auth.getOrganizations();

      this.organizations.set(organizations);

    } catch (error) {

      this.organizationsLoadFailed.set(true);

      this.dashboardError.set(

        this.auth.getErrorMessage(
          error,
          'Unable to load organizations.'
        )

      );

    } finally {

      this.isLoading.set(false);

    }

  }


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

    switch (item.id) {

      case 'dashboard':

      case 'all-organizations':

        this.resetFilters();

        break;

      case 'add-organization':

        this.addOrganization();

        break;

      case 'active-organizations':

        this.statusFilter.set('Active');

        break;

      case 'pending-organizations':

        this.statusFilter.set('Pending');

        break;

      case 'suspended-organizations':

        this.statusFilter.set('Suspended');

        break;

    }

  }


  // ==========================================
  // FILTER ACTIONS
  // ==========================================

  resetFilters(): void {

    this.searchQuery.set('');

    this.statusFilter.set('All');

  }


  // ==========================================
  // OPEN CREATE ORGANIZATION FORM
  // ==========================================

  addOrganization(): void {

    this.organizationForm.reset();

    this.organizationError.set('');

    this.showCreateOrganization.set(true);

  }


  closeCreateOrganization(): void {

    if (this.isSaving()) {

      return;

    }

    this.showCreateOrganization.set(false);

    this.organizationForm.reset();

    this.organizationError.set('');

  }


  // ==========================================
  // CREATE ORGANIZATION
  // ==========================================

  async createOrganization(): Promise<void> {

    if (this.isSaving()) {

      return;

    }

    this.organizationError.set('');

    if (this.organizationForm.invalid) {

      this.organizationForm.markAllAsTouched();

      this.organizationError.set(
        'Please complete all fields correctly.'
      );

      return;

    }

    const data = this.organizationForm.getRawValue();

    if (data.password !== data.confirmPassword) {

      this.organizationError.set(
        'Passwords do not match.'
      );

      return;

    }

    this.isSaving.set(true);

    try {

      await this.auth.createOrganization({

        organizationName: data.organizationName.trim(),

        workspace: data.workspace.trim(),

        fullName: data.fullName.trim(),

        email: data.email.trim().toLowerCase(),

        password: data.password,

        confirmPassword: data.confirmPassword

      });

      this.showCreateOrganization.set(false);

      this.organizationForm.reset();

      await this.loadOrganizations();

    } catch (error) {

      this.organizationError.set(

        this.auth.getErrorMessage(
          error,
          'Unable to create organization.'
        )

      );

    } finally {

      this.isSaving.set(false);

    }

  }


  // ==========================================
  // VIEW ORGANIZATION
  // ==========================================

  async viewOrganization(
    organization: Organization
  ): Promise<void> {

    this.dashboardError.set('');

    try {

      const result = await this.auth.getOrganization(
        organization.id
      );

      this.selectedOrganization.set(result);

      this.showEditOrganization.set(false);

      this.organizationError.set('');

    } catch (error) {

      this.dashboardError.set(
        this.auth.getErrorMessage(error)
      );

    }

  }


  // ==========================================
  // EDIT ORGANIZATION
  // ==========================================

  async editOrganization(
    organization: Organization
  ): Promise<void> {

    this.dashboardError.set('');

    try {

      const result = await this.auth.getOrganization(
        organization.id
      );

      this.selectedOrganization.set(result);

      this.organizationError.set('');

      this.editForm.reset({

        name: result.name,
        workspace: result.workspace,
        owner: result.owner,
        email: result.email,

        status: result.status

      });

      this.showEditOrganization.set(true);

    } catch (error) {

      this.dashboardError.set(
        this.auth.getErrorMessage(error)
      );

    }

  }


  // ==========================================
  // UPDATE ORGANIZATION
  // ==========================================

  async updateOrganization(): Promise<void> {

    const organization = this.selectedOrganization();

    if (
      !organization ||
      this.editForm.invalid ||
      this.isSaving()
    ) {

      return;

    }

    this.isSaving.set(true);

    this.organizationError.set('');

    try {

      await this.auth.updateOrganization(

        organization.id,

        this.editForm.getRawValue()

      );

      this.selectedOrganization.set(null);

      this.showEditOrganization.set(false);

      await this.loadOrganizations();

    } catch (error) {

      this.organizationError.set(
        this.auth.getErrorMessage(error)
      );

    } finally {

      this.isSaving.set(false);

    }

  }


  // ==========================================
  // CLOSE ORGANIZATION DETAILS
  // ==========================================

  async deleteOrganization(organization: Organization): Promise<void> {
    if (this.isSaving() || !window.confirm(`Delete ${organization.name}? It will be hidden and workspace access will be disabled. The data will be retained.`)) return;
    this.isSaving.set(true);
    this.dashboardError.set('');
    try {
      await this.auth.deleteOrganization(organization.id);
      this.organizations.update(items => items.filter(item => item.id !== organization.id));
      await this.loadOrganizations();
    } catch (error) {
      this.dashboardError.set(this.auth.getErrorMessage(error, 'Unable to delete organization.'));
    } finally {
      this.isSaving.set(false);
    }
  }

  closeOrganizationDetails(): void {

    if (this.isSaving()) {

      return;

    }

    this.selectedOrganization.set(null);

    this.showEditOrganization.set(false);

    this.organizationError.set('');

  }


  // ==========================================
  // LOGOUT
  // ==========================================

  async logout(): Promise<void> {

    try {

      await this.auth.logout();

      await this.router.navigate(['/admin/login']);

    } catch (error) {

      this.dashboardError.set(

        this.auth.getErrorMessage(
          error,
          'Unable to log out.'
        )

      );

    }

  }

}
