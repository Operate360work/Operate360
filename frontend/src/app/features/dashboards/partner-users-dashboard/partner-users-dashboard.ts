
import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';

import {
  SideNavigationBar,
  type NavigationItem,
  type SidebarProfile
} from '../../../shared/reusable-components/side-navigation-bar/side-navigation-bar';

import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';

import {
  EngineAccessService,
  PARTNER_ENGINE_CATALOG,
  type EngineAccess
} from '../../../core/services/engine-access.service';

import {
  PartnerOrganizationService
} from '../../../core/services/partner-organization.service';

import type {
  Organization
} from '../../../core/models/organizations.model';


// ==========================================
// API CONFIGURATION
// ==========================================

const PARTNER_USER_API_READY = true;


// ==========================================
// MODELS
// ==========================================

type ManagementPermission =
  'manage_users' |
  'delegate_permissions' |
  'manage_organizations';

interface EngineGrant {
  engine: string;
  actions: string[];
  delegableActions: string[];
}

interface ClientGrant {
  organizationId: string;
  delegateClient: boolean;
  engines: EngineGrant[];
}

interface PartnerRole {
  id: string;
  name: string;
  permissions: ManagementPermission[];
}

interface PartnerMember {
  id: string;
  fullName: string;
  email: string;
  designation: string;
  roleId: string;
  managerId: string;
  status: 'Active' | 'Suspended';
  grants: ClientGrant[];
}

interface TeamWorkspace {
  partnerId: string;
  actorId: string;
  isOwner: boolean;
  actorDesignation: string;
  capabilities: ManagementPermission[];
  delegableCapabilities: ManagementPermission[];
  actorGrants: ClientGrant[];
  roles: PartnerRole[];
  members: PartnerMember[];
}

type Menu =
  'dashboard' |
  'clients' |
  'team';


// ==========================================
// FRONTEND PREVIEW DATA
// ==========================================

const previewOrganizations: Organization[] = [

  {
    id: 'preview-a',
    name: 'Company A',
    workspace: 'company-a',
    owner: '',
    email: '',
    users: 0,
    registeredDate: '',
    status: 'Active'
  },

  {
    id: 'preview-b',
    name: 'Company B',
    workspace: 'company-b',
    owner: '',
    email: '',
    users: 0,
    registeredDate: '',
    status: 'Active'
  },

  {
    id: 'preview-c',
    name: 'Company C',
    workspace: 'company-c',
    owner: '',
    email: '',
    users: 0,
    registeredDate: '',
    status: 'Suspended'
  }

];


const previewWorkspace: TeamWorkspace = {

  partnerId: 'preview-partner',

  actorId: 'preview-manager',

  isOwner: false,

  actorDesignation: 'Implementation Manager',

  capabilities: [
    'manage_users',
    'delegate_permissions'
  ],

  delegableCapabilities: [],

  actorGrants: [

    {
      organizationId: 'preview-a',

      delegateClient: true,

      engines: [

        {
          engine: 'data_model_designer',

          actions: [
            'view',
            'create',
            'edit'
          ],

          delegableActions: [
            'view',
            'create'
          ]
        },

        {
          engine: 'form_builder',

          actions: [
            'view',
            'create'
          ],

          delegableActions: [
            'view'
          ]
        }

      ]

    },

    {
      organizationId: 'preview-b',

      delegateClient: false,

      engines: [

        {
          engine: 'data_model_designer',

          actions: ['view'],

          delegableActions: []
        }

      ]

    },

    {
      organizationId: 'preview-c',

      delegateClient: false,

      engines: []
    }

  ],

  roles: [

    {
      id: 'preview-role',

      name: 'Implementation User',

      permissions: []
    }

  ],

  members: [

    {
      id: 'preview-employee',

      fullName: 'Suresh Patil',

      email: 'suresh@example.test',

      designation: 'Developer',

      roleId: 'preview-role',

      managerId: 'preview-manager',

      status: 'Active',

      grants: [

        {
          organizationId: 'preview-a',

          delegateClient: false,

          engines: [

            {
              engine: 'data_model_designer',

              actions: ['view'],

              delegableActions: []
            }

          ]
        }

      ]
    }

  ]

};


// ==========================================
// PARTNER USER DASHBOARD COMPONENT
// ==========================================

@Component({
  selector: 'app-partner-user-dashboard',
  standalone: true,
  imports: [SideNavigationBar],
  templateUrl: './partner-users-dashboard.html'
})
export class PartnerUserDashboard {


  // ========================================
  // SERVICES
  // ========================================

  private readonly router = inject(Router);

  private readonly api = inject(ApiService);

  private readonly auth = inject(AuthService);

  private readonly clientsService =
    inject(PartnerOrganizationService);

  private readonly accessService =
    inject(EngineAccessService);


  // ========================================
  // DASHBOARD STATE
  // ========================================

  readonly preview = !PARTNER_USER_API_READY;

  readonly menu = signal<Menu>('dashboard');

  readonly sidebarCollapsed = signal(false);

  readonly mobileSidebarOpen = signal(false);

  readonly partnerName = signal('');

  readonly fullName = signal('');

  readonly email = signal('');

  readonly workspace =
    signal<TeamWorkspace | null>(null);

  readonly organizations =
    signal<Organization[]>([]);

  readonly engineAccess =
    signal<EngineAccess>({});

  readonly activeClientId = signal('');

  readonly search = signal('');

  readonly loading = signal(true);

  readonly busy = signal(false);

  readonly error = signal('');

  readonly notice = signal('');


  // ========================================
  // USER DETAILS AND MANAGEMENT PERMISSIONS
  // ========================================

  readonly designation = computed(() =>

    this.workspace()?.actorDesignation ||
    'Partner user'

  );

  readonly canManageUsers = computed(() =>

    this.workspace()?.capabilities
      .includes('manage_users') === true

  );

  readonly canDelegate = computed(() =>

    this.workspace()?.capabilities
      .includes('delegate_permissions') === true

  );


  // ========================================
  // DYNAMIC SIDEBAR MENU
  // ========================================

  readonly menuItems = computed<NavigationItem[]>(() => {

    const items: NavigationItem[] = [

      {
        id: 'dashboard',
        label: 'Dashboard',
        icon: 'dashboard'
      },

      {
        id: 'clients',
        label: 'My Clients',
        icon: 'building'
      }

    ];


    // Only authorized users will see My Team.

    if (this.canManageUsers()) {

      items.push({

        id: 'team',

        label: 'My Team',

        icon: 'users'

      });

    }

    return items;

  });


  // ========================================
  // SIDEBAR PROFILE
  // ========================================

  readonly sidebarProfile = computed<SidebarProfile>(() => {

    const name =
      this.fullName().trim() || 'Partner User';

    return {

      name,

      role: this.designation(),

      initials: name

        .split(/\s+/)

        .filter(Boolean)

        .slice(0, 2)

        .map(part => part.charAt(0))

        .join('')

        .toUpperCase()

    };

  });


  // ========================================
  // ACTIVE PAGE TITLE
  // ========================================

  readonly title = computed(() =>

    this.menu() === 'dashboard'

      ? 'Partner User Dashboard'

      : this.menu() === 'clients'

        ? 'My Clients'

        : 'My Team'

  );


  // ========================================
  // ASSIGNED CLIENTS
  // ========================================

  readonly clients = computed(() => {

    const grants = new Map(

      (this.workspace()?.actorGrants ?? [])
        .map(g => [g.organizationId, g])

    );

    return this.organizations().flatMap(

      organization => {

        const grant = grants.get(
          organization.id
        );

        return grant

          ? [{ organization, grant }]

          : [];

      }

    );

  });


  // ========================================
  // SEARCH CLIENTS
  // ========================================

  readonly filteredClients = computed(() => {

    const query =
      this.search().trim().toLowerCase();

    return this.clients().filter(c =>

      [
        c.organization.name,
        c.organization.workspace
      ]

        .join(' ')

        .toLowerCase()

        .includes(query)

    );

  });


  // ========================================
  // DASHBOARD STATISTICS
  // ========================================

  readonly activeClientCount = computed(() =>

    this.clients().filter(

      c => c.organization.status === 'Active'

    ).length

  );

  readonly engineCount = computed(() =>

    new Set(

      this.clients()

        .filter(c =>
          c.organization.status === 'Active'
        )

        .flatMap(c => c.grant.engines)

        .filter(e => e.actions.includes('view'))

        .map(e => e.engine)

    ).size

  );


  // ========================================
  // ACTIVE CLIENT
  // ========================================

  readonly selected = computed(() =>

    this.clients().find(c =>

      c.organization.id === this.activeClientId() &&

      c.organization.status === 'Active'

    ) ?? null

  );


  // ========================================
  // CLIENT-SPECIFIC ENGINE PERMISSIONS
  // ========================================

  readonly selectedEngines = computed(() => {

    const client = this.selected();

    if (!client) {

      return [];

    }

    return client.grant.engines

      .filter(grant =>
        grant.actions.includes('view')
      )

      .map(grant => {

        const catalog =
          PARTNER_ENGINE_CATALOG.find(

            item => item.code === grant.engine

          );


        // Actual API rights must agree with
        // assigned client-specific permissions.

        const actions = this.preview

          ? grant.actions

          : grant.actions.filter(action =>

              this.engineAccess()[grant.engine]
                ?.includes(action)

            );

        const canView =
          actions.includes('view');

        return {

          code: grant.engine,

          name:
            catalog?.name ?? grant.engine,

          route:
            catalog?.route ?? '',

          implemented:
            catalog?.implemented ?? false,

          actions:

            canView

              ? actions

              : [],

          delegableActions:

            canView &&

            this.canDelegate() &&

            client.grant.delegateClient

              ? grant.delegableActions.filter(

                  action => actions.includes(action)

                )

              : [],

          canOpen:

            canView &&

            !!catalog?.implemented &&

            !!catalog.route

        };

      });

  });


  // ========================================
  // AUTHORIZED SUBORDINATE TEAM
  // ========================================

  readonly teamMembers = computed(() =>

    this.canManageUsers()

      ? this.workspace()?.members ?? []

      : []

  );


  // ========================================
  // INITIALIZATION
  // ========================================

  readonly canManageOrganizations = computed(() =>
    this.workspace()?.capabilities.includes('manage_organizations') === true
  );

  openTeamManagement() {
    if (this.canManageUsers() && this.canDelegate()) void this.router.navigate(['/partner/team-management']);
  }

  openClientManagement() {
    if (this.canManageOrganizations()) void this.router.navigate(['/partner/client-management']);
  }

  async ngOnInit() {

    await this.load();

  }


  // ========================================
  // LOAD DASHBOARD
  // ========================================

  async load() {

    this.loading.set(true);

    this.error.set('');

    this.notice.set('');

    try {


      // ====================================
      // FRONTEND PREVIEW
      // ====================================

      if (this.preview) {

        this.fullName.set('Amit Sharma');

        this.email.set('amit@example.test');

        this.partnerName.set('ABC Consultants');

        this.workspace.set(previewWorkspace);

        this.organizations.set(
          previewOrganizations
        );

        this.activeClientId.set('preview-a');

        return;

      }


      // ====================================
      // LIVE API INTEGRATION
      // ====================================

      const session =
        await this.auth.refreshSession();

      if (

        !session.authenticated ||

        session.scope !== 'partner' ||

        !session.partnerId

      ) {

        this.workspace.set(null);

        this.organizations.set([]);

        this.engineAccess.set({});

        this.activeClientId.set('');

        await this.router.navigate(
          ['/admin/login']
        );

        return;

      }


      // FETCH PARTNER USER WORKSPACE

      const context =
        await this.api.get<TeamWorkspace>(

          '/partner/team/workspace/'

        );

      if (

        context.isOwner ||

        context.partnerId !== session.partnerId ||

        context.actorId !== session.user?.id

      ) {

        throw new Error(
          'Partner user access is required.'
        );

      }


      // FETCH CLIENTS AND ENGINE ACCESS

      const [organizations, access] =
        await Promise.all([

          this.clientsService.list(),

          this.accessService.mine(true)

        ]);

      this.fullName.set(
        session.user?.fullName ?? ''
      );

      this.email.set(
        session.user?.email ?? ''
      );

      this.partnerName.set(
        session.partnerName ?? 'Partner'
      );

      this.workspace.set(context);

      this.organizations.set(organizations);

      this.engineAccess.set(access);

      const activeId =
        this.auth.currentOrganization()?.id ?? '';

      this.activeClientId.set(

        this.clients().some(c =>

          c.organization.id === activeId &&

          c.organization.status === 'Active'

        )

          ? activeId

          : ''

      );

      if (

        this.menu() === 'team' &&

        !this.canManageUsers()

      ) {

        this.menu.set('dashboard');

      }

    } catch (e) {

      // Never fall back to preview mode
      // after a real API failure.

      this.workspace.set(null);

      this.organizations.set([]);

      this.engineAccess.set({});

      this.activeClientId.set('');

      this.error.set(

        this.auth.getErrorMessage(

          e,

          'Unable to load partner user dashboard.'

        )

      );

    } finally {

      this.loading.set(false);

    }

  }


  // ========================================
  // SIDEBAR CONTROLS
  // ========================================

  toggleSidebar() {

    this.sidebarCollapsed.update(

      value => !value

    );

  }

  toggleMobileSidebar() {

    this.mobileSidebarOpen.update(

      value => !value

    );

  }

  closeMobileSidebar() {

    this.mobileSidebarOpen.set(false);

  }


  // ========================================
  // HANDLE SIDEBAR MENU SELECTION
  // ========================================

  onMenuSelected(item: NavigationItem) {

    if (

      !item.disabled &&

      this.menuItems().some(

        menuItem => menuItem.id === item.id

      ) &&

      (

        item.id === 'dashboard' ||

        item.id === 'clients' ||

        item.id === 'team'

      )

    ) {

      this.setMenu(item.id);

    }

  }

  setMenu(menu: Menu) {

    if (

      menu === 'team' &&

      !this.canManageUsers()

    ) {

      return;

    }

    this.menu.set(menu);

    this.closeMobileSidebar();

  }


  // ========================================
  // DISPLAY HELPERS
  // ========================================

  engineCountFor(grant: ClientGrant): number {

    return grant.engines.filter(

      e => e.actions.includes('view')

    ).length;

  }

  permissionLabel(action: string): string {

    return action

      .split('_')

      .map(word =>

        word.charAt(0).toUpperCase() +

        word.slice(1)

      )

      .join(' ');

  }

  roleName(id: string): string {

    return this.workspace()?.roles.find(

      r => r.id === id

    )?.name ?? 'Custom role';

  }


  // ========================================
  // SELECT CUSTOMER ORGANIZATION
  // ========================================

  async selectClient(id: string) {

    if (

      this.loading() ||

      this.busy()

    ) {

      return;

    }

    if (!this.clients().some(c =>

      c.organization.id === id &&

      c.organization.status === 'Active'

    )) {

      return;

    }

    if (id === this.activeClientId()) {

      return;

    }

    this.notice.set('');

    this.error.set('');


    // PREVIEW CLIENT SELECTION

    if (this.preview) {

      this.activeClientId.set(id);

      return;

    }


    // LIVE CLIENT SELECTION

    this.busy.set(true);

    this.engineAccess.set({});

    try {

      await this.auth.selectPartnerClient(id);

      this.accessService.invalidateAccess();


      // Reload effective permissions for
      // the selected customer organization.

      await this.load();

    } catch (e) {

      this.activeClientId.set('');

      this.engineAccess.set({});

      this.error.set(

        this.auth.getErrorMessage(

          e,

          'Unable to select the client.'

        )

      );

    } finally {

      this.busy.set(false);

    }

  }


  // ========================================
  // OPEN ASSIGNED ENGINE
  // ========================================

  openEngine(code: string) {

    if (

      this.busy() ||

      this.loading() ||

      !this.selected()

    ) {

      return;

    }

    const engine =
      this.selectedEngines().find(

        e => e.code === code && e.canOpen

      );

    if (!engine) {

      return;

    }


    // FRONTEND PREVIEW

    if (this.preview) {

      this.notice.set(

        'Preview: ' +

        engine.name +

        ' would open for ' +

        this.selected()?.organization.name +

        '. Live engine navigation requires partner-user authentication.'

      );

      return;

    }


    // VALIDATE ACTIVE CLIENT

    if (

      this.auth.currentOrganization()?.id !==

      this.activeClientId()

    ) {

      this.error.set(

        'Select the client again before opening this engine.'

      );

      return;

    }


    // OPEN EXISTING ENGINE COMPONENT

    void this.router.navigateByUrl(
      engine.route
    );

  }


  // ========================================
  // LOGOUT
  // ========================================

  async logout() {

    if (

      this.preview ||

      this.busy()

    ) {

      return;

    }

    this.busy.set(true);

    try {

      await this.auth.logout();

      this.accessService.invalidateAccess();

      this.workspace.set(null);

      this.organizations.set([]);

      this.engineAccess.set({});

      this.activeClientId.set('');

      await this.router.navigate(
        ['/admin/login']
      );

    } catch (e) {

      this.error.set(

        this.auth.getErrorMessage(

          e,

          'Unable to sign out.'

        )

      );

    } finally {

      this.busy.set(false);

    }

  }

}
