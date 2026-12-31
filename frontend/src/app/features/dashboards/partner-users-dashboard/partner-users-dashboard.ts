
import {
  Component,
  computed,
  inject,
  OnInit,
  signal
} from '@angular/core';

import { Router } from '@angular/router';

import {
  SideNavigationBar,
  type NavigationItem,
  type SidebarProfile
} from '../../../shared/reusable-components/side-navigation-bar/side-navigation-bar';

import {
  AuthService,
  type AuthSession
} from '../../../core/services/auth.service';

import {
  EngineAccessService,
  PARTNER_ENGINE_CATALOG,
  type EngineAccess
} from '../../../core/services/engine-access.service';

import {
  PartnerOrganizationService
} from '../../../core/services/partner-organization.service';

import {
  PartnerDashboardCacheService
} from '../../../core/services/partner-dashboard-cache.service';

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
  | 'manage_users'
  | 'delegate_permissions'
  | 'manage_organizations';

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

type Menu = 'dashboard' | 'clients' | 'team';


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
          actions: ['view', 'create', 'edit'],
          delegableActions: ['view', 'create']
        },

        {
          engine: 'form_builder',
          actions: ['view', 'create'],
          delegableActions: ['view']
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
// PARTNER USER DASHBOARD
// ==========================================

@Component({
  selector: 'app-partner-user-dashboard',
  standalone: true,
  imports: [SideNavigationBar],
  templateUrl: './partner-users-dashboard.html'
})
export class PartnerUserDashboard implements OnInit {


  // ========================================
  // SERVICES
  // ========================================

  private readonly router = inject(Router);

  private readonly auth = inject(AuthService);

  private readonly clientsService =
    inject(PartnerOrganizationService);

  private readonly accessService =
    inject(EngineAccessService);

  // Shared root-level cache.
  // The same service is used by PartnersDashboard.
  // Cached data survives normal route navigation.

  private readonly dashboardCache =
    inject(PartnerDashboardCacheService);


  // ========================================
  // REQUEST MANAGEMENT
  // ========================================

  private loadInProgress = false;

  private generation = 0;


  // ========================================
  // DASHBOARD STATE
  // ========================================

  readonly preview = !PARTNER_USER_API_READY;

  readonly menu = signal<Menu>('dashboard');

  readonly sidebarCollapsed = signal(false);

  readonly mobileSidebarOpen = signal(false);

  readonly workspace =
    signal<TeamWorkspace | null>(null);

  readonly organizations =
    signal<Organization[]>([]);

  readonly search = signal('');

  readonly loading = signal(true);

  readonly busy = signal(false);

  readonly error = signal('');

  readonly notice = signal('');

  private readonly previewClientId =
    signal('preview-a');


  // ========================================
  // CENTRALIZED AUTHENTICATION SIGNALS
  // ========================================

  readonly partnerName = computed(() =>

    this.preview

      ? 'ABC Consultants'

      : this.auth.session()?.partnerName ?? 'Partner'

  );

  readonly fullName = computed(() =>

    this.preview

      ? 'Amit Sharma'

      : this.auth.currentUser()?.fullName ?? ''

  );

  readonly email = computed(() =>

    this.preview

      ? 'amit@example.test'

      : this.auth.currentUser()?.email ?? ''

  );


  // ========================================
  // VALIDATE CURRENT PARTNER USER
  // ========================================

  private matchesActor(
    session: AuthSession | null,
    context: TeamWorkspace | null
  ): boolean {

    return !!session?.authenticated &&

      session.scope === 'partner' &&

      session.partnerRole === 'partner-user' &&

      !!session.partnerId &&

      !!session.user?.id &&

      !!context &&

      !context.isOwner &&

      context.partnerId === session.partnerId &&

      context.actorId === session.user.id;

  }

  private readonly validWorkspace = computed(() =>

    this.preview ||

    this.matchesActor(
      this.auth.session(),
      this.workspace()
    )

  );


  // ========================================
  // USER MANAGEMENT PERMISSIONS
  // ========================================

  readonly designation = computed(() =>

    this.workspace()?.actorDesignation ||
    'Partner user'

  );

  readonly canManageUsers = computed(() =>

    this.validWorkspace() &&

    this.workspace()?.capabilities
      .includes('manage_users') === true

  );

  readonly canDelegate = computed(() =>

    this.validWorkspace() &&

    this.workspace()?.capabilities
      .includes('delegate_permissions') === true

  );

  readonly canManageOrganizations = computed(() =>

    this.validWorkspace() &&

    this.workspace()?.capabilities
      .includes('manage_organizations') === true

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

    if (!this.validWorkspace()) {

      return [];

    }

    const grants = new Map(

      (this.workspace()?.actorGrants ?? [])
        .map(grant => [

          grant.organizationId,

          grant

        ])

    );

    return this.organizations().flatMap(
      organization => {

        const grant =
          grants.get(organization.id);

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

    return this.clients().filter(client =>

      [

        client.organization.name,

        client.organization.workspace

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

    this.clients().filter(client =>

      client.organization.status === 'Active'

    ).length

  );

  readonly engineCount = computed(() =>

    new Set(

      this.clients()

        .filter(client =>
          client.organization.status === 'Active'
        )

        .flatMap(client => client.grant.engines)

        .filter(engine =>
          engine.actions.includes('view')
        )

        .map(engine => engine.engine)

    ).size

  );


  // ========================================
  // CENTRALIZED ACTIVE CLIENT SIGNAL
  // ========================================

  readonly activeClientId = computed(() => {

    const organization =
      this.auth.currentOrganization();

    const id = this.preview

      ? this.previewClientId()

      : organization?.status === 'Active'

        ? organization.id

        : '';

    return this.clients().some(client =>

      client.organization.id === id &&

      client.organization.status === 'Active'

    )

      ? id

      : '';

  });

  readonly selected = computed(() => {

    const id = this.activeClientId();

    if (

      !this.preview &&

      this.auth.currentOrganization()?.id !== id

    ) {

      return null;

    }

    return this.clients().find(client =>

      client.organization.id === id &&

      client.organization.status === 'Active'

    ) ?? null;

  });


  // ========================================
  // CENTRALIZED ENGINE ACCESS SIGNAL
  // ========================================

  readonly engineAccess = computed<EngineAccess>(() =>

    this.validWorkspace() &&

    this.activeClientId() &&

    !this.preview

      ? this.accessService.engineAccess() ?? {}

      : {}

  );

  private readonly engineAccessReady = computed(() =>

    this.preview ||

    (

      !!this.activeClientId() &&

      this.validWorkspace() &&

      this.accessService.accessLoaded()

    )

  );


  // ========================================
  // CLIENT-SPECIFIC ENGINE PERMISSIONS
  // ========================================

  readonly selectedEngines = computed(() => {

    const client = this.selected();

    if (!client) {

      return [];

    }

    const access = this.engineAccess();

    const ready =
      this.preview || this.engineAccessReady();

    return client.grant.engines

      .filter(grant =>
        grant.actions.includes('view')
      )

      .map(grant => {

        const catalog =
          PARTNER_ENGINE_CATALOG.find(
            item => item.code === grant.engine
          );

        const actions = this.preview

          ? grant.actions

          : ready

            ? grant.actions.filter(action =>
                access[grant.engine]?.includes(action)
              )

            : [];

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
            canView ? actions : [],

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

  ngOnInit(): void {

    // Normal route navigation must reuse
    // the centralized dashboard cache.

    void this.load();

  }


  // ========================================
  // CLEAR WORKSPACE STATE
  // ========================================

  private clearWorkspace(): void {

    this.workspace.set(null);

    this.organizations.set([]);

    this.menu.set('dashboard');

  }


  // ========================================
  // LOAD ENGINE PERMISSIONS
  // ========================================

  private async loadEngineAccess(
    id: string
  ): Promise<void> {

    const session = this.auth.session();

    if (

      !this.matchesActor(
        session,
        this.workspace()
      ) ||

      this.auth.currentOrganization()?.id !== id ||

      this.activeClientId() !== id

    ) {

      throw new Error(
        'Invalid active client context.'
      );

    }


    // ======================================
    // REUSE CENTRALIZED ENGINE ACCESS CACHE
    // ======================================

    // IMPORTANT:
    // Do not use mine(true) or refreshAccess()
    // during normal dashboard navigation.

    await this.accessService.mine();

    if (

      this.auth.session() !== session ||

      !this.validWorkspace() ||

      this.activeClientId() !== id

    ) {

      throw new Error(
        'The client context changed while permissions were loading.'
      );

    }

  }


  // ========================================
  // OPTIMIZED DASHBOARD LOADING
  // ========================================

  async load(): Promise<void> {

    if (

      this.loadInProgress ||

      this.busy()

    ) {

      return;

    }

    this.loadInProgress = true;

    const generation = ++this.generation;

    this.loading.set(true);

    this.error.set('');

    this.notice.set('');

    try {


      // ====================================
      // FRONTEND PREVIEW
      // ====================================

      if (this.preview) {

        this.workspace.set(previewWorkspace);

        this.organizations.set(
          previewOrganizations
        );

        return;

      }


      // ====================================
      // REUSE CENTRALIZED SESSION
      // ====================================

      // Do not force a session refresh during
      // ordinary navigation.

      const session =
        await this.auth.getSession();

      if (generation !== this.generation) {

        return;

      }

      if (

        !session.authenticated ||

        session.scope !== 'partner' ||

        session.partnerRole !== 'partner-user' ||

        !session.partnerId ||

        !session.user?.id

      ) {

        this.clearWorkspace();

        this.dashboardCache.invalidate();

        this.accessService.invalidateAccess();

        await this.router.navigate(
          ['/admin/login'],
          { replaceUrl: true }
        );

        return;

      }

      if (this.auth.session() !== session) {

        throw new Error(
          'Authentication context has changed.'
        );

      }


      // ====================================
      // CENTRALIZED DASHBOARD CACHE
      // ====================================

      // OPTIMIZATION:
      //
      // Previously, the workspace API was
      // called directly every time this
      // component was recreated.
      //
      // Both requests now use root-level
      // session-aware caching.
      //
      // APIs are called only when the cache
      // is missing, expired or invalidated.

      const [context, organizations] =
        await Promise.all([

          this.dashboardCache.workspace(),

          this.clientsService.list()

        ]);


      // ====================================
      // PREVENT OUTDATED RESPONSE UPDATES
      // ====================================

      if (generation !== this.generation) {

        return;

      }

      if (

        this.auth.session() !== session ||

        !this.matchesActor(session, context)

      ) {

        throw new Error(
          'Partner user access is required.'
        );

      }


      // ====================================
      // APPLY WORKSPACE AND CLIENT DATA
      // ====================================

      this.workspace.set(context);

      this.organizations.set(organizations);


      // ====================================
      // RESTORE ACTIVE CLIENT
      // ====================================

      const activeId =
        this.auth.currentOrganization()?.id ?? '';

      const validActive =
        this.clients().some(client =>

          client.organization.id === activeId &&

          client.organization.status === 'Active'

        );


      // ====================================
      // VALIDATE SIDEBAR PERMISSIONS
      // ====================================

      if (

        this.menu() === 'team' &&

        !this.canManageUsers()

      ) {

        this.menu.set('dashboard');

      }


      // ====================================
      // LOAD ENGINE ACCESS ONLY WHEN NEEDED
      // ====================================

      if (

        validActive &&

        activeId &&

        this.activeClientId() === activeId

      ) {

        try {

          await this.loadEngineAccess(activeId);

        } catch (e) {

          if (

            generation === this.generation &&

            this.auth.session() === session

          ) {

            this.error.set(

              this.auth.getErrorMessage(
                e,
                'Unable to load engine permissions.'
              )

            );

          }

        }

      } else {

        // No valid selected client.
        // Do not expose previously cached access.

        this.accessService.invalidateAccess();

      }

    } catch (e) {

      if (generation === this.generation) {

        this.clearWorkspace();

        this.error.set(

          this.auth.getErrorMessage(
            e,
            'Unable to load partner user dashboard.'
          )

        );

      }

    } finally {

      if (generation === this.generation) {

        this.loading.set(false);

      }

      this.loadInProgress = false;

    }

  }


  // ========================================
  // MANUAL DASHBOARD REFRESH
  // ========================================

  async refreshDashboard(): Promise<void> {

    if (

      this.loadInProgress ||

      this.busy() ||

      this.loading()

    ) {

      return;

    }

    if (!this.preview) {

      // Manual refresh is intentional.
      //
      // Retrieve fresh organizations, workspace
      // and engine permissions from the server.

      this.dashboardCache.invalidate();

      this.accessService.invalidateAccess();

    }

    await this.load();

  }


  // ========================================
  // SELECT CUSTOMER ORGANIZATION
  // ========================================

  async selectClient(id: string): Promise<void> {

    if (

      this.loading() ||

      this.busy() ||

      !this.validWorkspace()

    ) {

      return;

    }

    if (!this.clients().some(client =>

      client.organization.id === id &&

      client.organization.status === 'Active'

    )) {

      return;

    }

    const sameClient =
      id === this.activeClientId();

    if (

      sameClient &&

      this.engineAccessReady()

    ) {

      return;

    }

    this.notice.set('');

    this.error.set('');


    // ======================================
    // PREVIEW CLIENT SELECTION
    // ======================================

    if (this.preview) {

      this.previewClientId.set(id);

      return;

    }


    // ======================================
    // LIVE CLIENT SELECTION
    // ======================================

    this.busy.set(true);

    const generation = ++this.generation;

    const previous = this.auth.session();

    let selecting = !sameClient;

    try {

      if (selecting) {


        // ==================================
        // INVALIDATE OLD CLIENT PERMISSIONS
        // ==================================

        // This invalidation is intentional.
        // Permissions are client-specific.

        this.accessService.invalidateAccess();


        // The selection API updates the shared
        // session signal inside AuthService.

        const result =
          await this.auth.selectPartnerClient(id);

        if (generation !== this.generation) {

          return;

        }

        if (

          !this.matchesActor(
            result,
            this.workspace()
          ) ||

          result.organization?.id !== id ||

          result.organization?.status !== 'Active' ||

          this.auth.session() !== result

        ) {

          if (this.auth.session() === result) {

            this.auth.invalidateSession();

          }

          throw new Error(
            'Unable to establish the selected client context.'
          );

        }

        selecting = false;

      }


      // ====================================
      // LOAD SELECTED CLIENT PERMISSIONS
      // ====================================

      // Only the engine permission request
      // is required after changing clients.
      //
      // Existing organizations and workspace
      // remain available in this dashboard.

      await this.loadEngineAccess(id);

      if (generation !== this.generation) {

        return;

      }


      // IMPORTANT:
      //
      // Do not call this.load() here.
      //
      // The selected client and engine access
      // update through centralized signals.
      //
      // No unnecessary organization or
      // team workspace requests are required.

    } catch (e) {

      if (generation !== this.generation) {

        return;

      }

      if (selecting) {

        // The server may have changed the
        // selected client even if its
        // response was lost.

        this.dashboardCache.invalidate();

        this.accessService.invalidateAccess();

        if (this.auth.session() === previous) {

          this.auth.invalidateSession();

        }

        this.clearWorkspace();

      }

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
  // SIDEBAR CONTROLS
  // ========================================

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


  // ========================================
  // SIDEBAR MENU SELECTION
  // ========================================

  onMenuSelected(item: NavigationItem): void {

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

  setMenu(menu: Menu): void {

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
  // MANAGEMENT NAVIGATION
  // ========================================

  openTeamManagement(): void {

    if (

      !this.loading() &&

      !this.busy() &&

      this.canManageUsers() &&

      this.canDelegate()

    ) {

      void this.router.navigate(
        ['/partner/team-management']
      );

    }

  }

  openClientManagement(): void {

    if (

      !this.loading() &&

      !this.busy() &&

      this.canManageOrganizations()

    ) {

      void this.router.navigate(
        ['/partner/client-management']
      );

    }

  }


  // ========================================
  // DISPLAY HELPERS
  // ========================================

  engineCountFor(grant: ClientGrant): number {

    return grant.engines.filter(
      engine => engine.actions.includes('view')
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
      role => role.id === id
    )?.name ?? 'Custom role';

  }


  // ========================================
  // OPEN ASSIGNED ENGINE
  // ========================================

  openEngine(code: string): void {

    if (

      this.busy() ||

      this.loading() ||

      !this.selected()

    ) {

      return;

    }

    const engine =
      this.selectedEngines().find(

        item => item.code === code &&
          item.canOpen

      );

    if (!engine) {

      return;

    }


    // ======================================
    // FRONTEND PREVIEW
    // ======================================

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


    // ======================================
    // VALIDATE CURRENT CLIENT ACCESS
    // ======================================

    if (

      !this.validWorkspace() ||

      !this.engineAccessReady() ||

      this.auth.currentOrganization()?.id !==
        this.activeClientId()

    ) {

      this.error.set(
        'Select the client again before opening this engine.'
      );

      return;

    }


    // ======================================
    // OPTIMIZED ENGINE NAVIGATION
    // ======================================

    // Direct navigation using cached access.
    //
    // No forced session refresh.
    // No forced permission refresh.
    // No organization API request.
    // No team workspace API request.
    //
    // Existing route guards remain responsible
    // for checking route authorization.

    void this.router.navigateByUrl(
      engine.route
    );

  }


  // ========================================
  // LOGOUT
  // ========================================

  async logout(): Promise<void> {

    if (

      this.preview ||

      this.busy() ||

      this.loading()

    ) {

      return;

    }

    this.generation++;

    this.busy.set(true);

    this.error.set('');

    try {


      // ====================================
      // CLEAR CENTRALIZED DASHBOARD CACHE
      // ====================================

      // IMPORTANT:
      //
      // Never retain dashboard data across
      // authentication sessions.
      //
      // Also invalidate pending requests so
      // old responses cannot restore data.

      this.dashboardCache.invalidate();

      this.accessService.invalidateAccess();

      this.clearWorkspace();

      await this.auth.logout();


      // Clear again after logout to prevent
      // any requests started during logout
      // from remaining cached.

      this.dashboardCache.invalidate();

      this.accessService.invalidateAccess();

      this.search.set('');

      this.notice.set('');

      await this.router.navigate(
        ['/admin/login'],
        { replaceUrl: true }
      );

    } catch (e) {

      this.clearWorkspace();

      this.dashboardCache.invalidate();

      this.accessService.invalidateAccess();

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
