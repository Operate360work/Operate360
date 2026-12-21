import { UserManagement } from './user-management/user-management';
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


// ==========================================
// SERVICE IMPORTS
// ==========================================

import {
  AuthService
} from '../../../core/services/auth.service';

import {
  ApiService
} from '../../../core/services/api.service';

import {
  OrganizationService
} from '../../../core/services/organization.service';


// ==========================================
// MODEL IMPORTS
// ==========================================

import type {
  Organization,
  OrganizationStatus,
  OrganizationCreateRequest,
  OrganizationUpdateRequest
} from '../../../core/models/organizations.model';


// ==========================================
// COMPONENT
// ==========================================

@Component({

  selector: 'app-multi-tenant-dashboard',

  imports: [
    SideNavigationBar,
    UserManagement,
    ReactiveFormsModule
  ],

  templateUrl: './multi-tenant-dashboard.html',

  styleUrl: './multi-tenant-dashboard.css'

})
export class MultiTenantDashboard implements OnInit {


  // ==========================================
  // DEPENDENCY INJECTION
  // ==========================================

  private readonly auth = inject(AuthService);

  private readonly api = inject(ApiService);

  private readonly organizationService =
    inject(OrganizationService);

  private readonly router = inject(Router);

  private readonly fb = inject(FormBuilder);


  // ==========================================
  // SIDEBAR STATES
  // ==========================================

  readonly sidebarCollapsed = signal(false);

  readonly mobileSidebarOpen = signal(false);

  readonly activeMenu = signal('dashboard');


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

      owner: [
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
          Validators.email,
          Validators.maxLength(254)
        ]
      ],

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

  readonly organizations =
    signal<Organization[]>([]);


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

    const search =
      this.searchQuery().trim().toLowerCase();

    const status = this.statusFilter();


    return this.organizations().filter(org => {

      const matchesSearch =

        org.name.toLowerCase().includes(search) ||

        org.workspace.toLowerCase().includes(search) ||

        org.owner.toLowerCase().includes(search) ||

        org.email.toLowerCase().includes(search) ||

        org.id.toLowerCase().includes(search);


      const matchesStatus =

        status === 'All' ||
        org.status === status;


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


      // ======================================
      // GET CURRENT ADMINISTRATOR SESSION
      // ======================================

      const session = await this.auth.getSession();


      // ======================================
      // UPDATE SIDEBAR PROFILE
      // ======================================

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


      // ======================================
      // LOAD ORGANIZATIONS
      // ======================================

      await this.loadOrganizations();


    } catch (error) {

      this.organizationsLoadFailed.set(true);

      this.dashboardError.set(

        this.api.getErrorMessage(error)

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


      // Fetch organizations using OrganizationService

      const organizations =

        await this.organizationService.getOrganizations();


      this.organizations.set(organizations);


    } catch (error) {

      this.organizationsLoadFailed.set(true);

      this.dashboardError.set(

        this.api.getErrorMessage(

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

    this.sidebarCollapsed.update(

      value => !value

    );

  }


  toggleMobileSidebar(): void {

    this.mobileSidebarOpen.update(

      value => !value

    );

  }


  closeMobileSidebar(): void {

    this.mobileSidebarOpen.set(false);

  }


  // ==========================================
  // SIDEBAR MENU SELECTION
  // ==========================================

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


  // ==========================================
  // CLOSE CREATE ORGANIZATION FORM
  // ==========================================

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


    // Prevent duplicate submissions

    if (this.isSaving()) {

      return;

    }


    this.organizationError.set('');


    // Validate organization form

    if (this.organizationForm.invalid) {

      this.organizationForm.markAllAsTouched();

      this.organizationError.set(

        'Please complete all fields correctly.'

      );

      return;

    }


    const data = this.organizationForm.getRawValue();


    // Validate password confirmation

    if (data.password !== data.confirmPassword) {

      this.organizationError.set(

        'Passwords do not match.'

      );

      return;

    }


    this.isSaving.set(true);


    try {


      // ======================================
      // PREPARE CREATE ORGANIZATION REQUEST
      // ======================================

      const payload: OrganizationCreateRequest = {

        organizationName: data.organizationName.trim(),

        workspace: data.workspace.trim(),

        fullName: data.fullName.trim(),

        email: data.email.trim().toLowerCase(),

        password: data.password,

        confirmPassword: data.confirmPassword

      };


      // ======================================
      // CREATE ORGANIZATION USING SERVICE
      // ======================================

      await this.organizationService.createOrganization(

        payload

      );


      // Close modal and reset form

      this.showCreateOrganization.set(false);

      this.organizationForm.reset();


      // Refresh organization list

      await this.loadOrganizations();


    } catch (error) {

      this.organizationError.set(

        this.api.getErrorMessage(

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


      // Fetch organization details

      const result =

        await this.organizationService.getOrganization(

          organization.id

        );


      this.selectedOrganization.set(result);

      this.showEditOrganization.set(false);

      this.organizationError.set('');


    } catch (error) {

      this.dashboardError.set(

        this.api.getErrorMessage(error)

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


      // Fetch latest organization details

      const result =

        await this.organizationService.getOrganization(

          organization.id

        );


      this.selectedOrganization.set(result);

      this.organizationError.set('');


      // Populate edit form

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

        this.api.getErrorMessage(error)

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


      // ======================================
      // PREPARE UPDATE ORGANIZATION REQUEST
      // ======================================

      const payload: OrganizationUpdateRequest =

        this.editForm.getRawValue();


      // ======================================
      // UPDATE ORGANIZATION USING SERVICE
      // ======================================

      await this.organizationService.updateOrganization(

        organization.id,

        payload

      );


      // Close organization details

      this.selectedOrganization.set(null);

      this.showEditOrganization.set(false);


      // Refresh organization list

      await this.loadOrganizations();


    } catch (error) {

      this.organizationError.set(

        this.api.getErrorMessage(error)

      );


    } finally {

      this.isSaving.set(false);

    }

  }


  // ==========================================
  // DELETE ORGANIZATION
  // ==========================================

  async deleteOrganization(

    organization: Organization

  ): Promise<void> {


    // Prevent duplicate operations

    if (this.isSaving()) {

      return;

    }


    // Confirm organization deletion

    const confirmed = window.confirm(

      `Delete ${organization.name}? It will be hidden and workspace access will be disabled. The data will be retained.`

    );


    if (!confirmed) {

      return;

    }


    this.isSaving.set(true);

    this.dashboardError.set('');


    try {


      // ======================================
      // DELETE ORGANIZATION USING SERVICE
      // ======================================

      await this.organizationService.deleteOrganization(

        organization.id

      );


      // Remove organization from local state

      this.organizations.update(

        items => items.filter(

          item => item.id !== organization.id

        )

      );


      // Refresh organization list

      await this.loadOrganizations();


    } catch (error) {

      this.dashboardError.set(

        this.api.getErrorMessage(

          error,

          'Unable to delete organization.'

        )

      );


    } finally {

      this.isSaving.set(false);

    }

  }


  // ==========================================
  // CLOSE ORGANIZATION DETAILS
  // ==========================================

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


      // Logout using AuthService

      await this.auth.logout();


      // Navigate to administrator login

      await this.router.navigate([

        '/admin/login'

      ]);


    } catch (error) {

      this.dashboardError.set(

        this.api.getErrorMessage(

          error,

          'Unable to log out.'

        )

      );

    }

  }

}