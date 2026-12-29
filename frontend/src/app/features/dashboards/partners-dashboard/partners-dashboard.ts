import {
  Component,
  computed,
  inject,
  signal
} from '@angular/core';

import { FormsModule } from '@angular/forms';

import {
  ActivatedRoute,
  Router
} from '@angular/router';

import { ApiService } from '../../../core/services/api.service';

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
  FormRepositoryService
} from '../../../core/services/form-repository.service';

import {
  PartnerOrganizationService
} from '../../../core/services/partner-organization.service';

import type {
  Organization,
  OrganizationCreateRequest,
  OrganizationStatus
} from '../../../core/models/organizations.model';


// ==========================================
// PARTNER TEAM API CONFIGURATION
// ==========================================

const PARTNER_TEAM_API_READY = true;


// ==========================================
// MODELS
// ==========================================

const MANAGEMENT_PERMISSIONS = [

  {
    code: 'manage_users',
    label: 'Create and manage subordinate users'
  },

  {
    code: 'delegate_permissions',
    label: 'Delegate client, engine and role permissions'
  },

  {
    code: 'manage_organizations',
    label: 'Create and manage customer organizations'
  }

] as const;

type ManagementPermission =
  typeof MANAGEMENT_PERMISSIONS[number]['code'];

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

type MemberDraft = Omit<PartnerMember, 'id'>;

type RoleDraft = Omit<PartnerRole, 'id'>;

const allManagementPermissions =
  MANAGEMENT_PERMISSIONS.map(p => p.code);

const copy = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value)) as T;

let previewSequence = 0;

const uid = () =>
  globalThis.crypto?.randomUUID?.() ??
  'preview-' + Date.now() + '-' + (++previewSequence);

const EMPTY_MEMBER = (): MemberDraft => ({
  fullName: '',
  email: '',
  designation: '',
  roleId: '',
  managerId: '',
  status: 'Active',
  grants: []
});

const blank = (): OrganizationCreateRequest => ({
  organizationName: '',
  workspace: '',
  fullName: '',
  email: '',
  password: '',
  confirmPassword: ''
});


// ==========================================
// PARTNER DASHBOARD COMPONENT
// ==========================================

@Component({
  selector: 'app-partners-dashboard',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './partners-dashboard.html'
})
export class PartnersDashboard {


  // ========================================
  // SERVICES
  // ========================================

  readonly auth = inject(AuthService);

  private readonly router = inject(Router);

  private readonly route = inject(ActivatedRoute);

  private readonly api = inject(ApiService);

  private readonly accessService =
    inject(EngineAccessService);

  private readonly clients =
    inject(PartnerOrganizationService);

  private readonly forms =
    inject(FormRepositoryService);


  // ========================================
  // DASHBOARD STATE
  // ========================================

  readonly menu = signal<
    'dashboard' |
    'organizations' |
    'team' |
    'roles' |
    'hierarchy'
  >('dashboard');

  readonly organizations =
    signal<Organization[]>([]);

  readonly busy = signal(false);

  readonly loading = signal(true);

  readonly error = signal('');

  readonly feedback = signal('');

  readonly search = signal('');

  readonly formCount =
    signal<number | null>(null);

  readonly publishedCount =
    signal<number | null>(null);

  readonly modal =
    signal<'create' | 'edit' | null>(null);

  readonly editingId = signal('');

  draft = blank();

  status: OrganizationStatus = 'Active';


  // Prevent outdated requests and duplicate loads.

  private generation = 0;

  private loadInProgress = false;


  // ========================================
  // CENTRALIZED AUTHENTICATION SIGNALS
  // ========================================

  readonly selected = computed(() =>

    this.auth.currentOrganization()

  );

  readonly independent = computed(() =>

    !!this.auth.session()?.partnerId

  );

  readonly partnerName = computed(() =>

    this.auth.session()?.partnerName ||

    this.auth.currentUser()?.fullName ||

    'Partner'

  );

  readonly userName = computed(() =>

    this.auth.currentUser()?.fullName || ''

  );


  // ========================================
  // CENTRALIZED ENGINE ACCESS SIGNAL
  // ========================================

  readonly access = computed<EngineAccess>(() =>

    !this.independent() || this.validTeam()

      ? this.accessService.engineAccess() ?? {}

      : {}

  );

  readonly tools = computed(() => {

    const selected = this.selected();

    const root =
      this.isOwner() || !this.independent();

    return PARTNER_ENGINE_CATALOG.filter(engine =>

      engine.implemented &&

      this.access()[engine.code]?.includes('view') &&

      (

        root ||

        (

          !!selected &&

          this.team()?.actorGrants.some(grant =>

            grant.organizationId === selected.id &&

            grant.engines.some(access =>

              access.engine === engine.code &&

              access.actions.includes('view')

            )

          )

        )

      )

    );

  });


  // ========================================
  // SEARCH ORGANIZATIONS
  // ========================================

  readonly filtered = computed(() =>

    this.organizations().filter(organization =>

      [
        organization.name,
        organization.workspace,
        organization.email,
        organization.owner
      ]

        .join(' ')

        .toLowerCase()

        .includes(
          this.search().trim().toLowerCase()
        )

    )

  );


  // ========================================
  // PARTNER TEAM STATE
  // ========================================

  readonly teamApiReady =
    PARTNER_TEAM_API_READY;

  readonly managementPermissions =
    MANAGEMENT_PERMISSIONS;

  readonly team =
    signal<TeamWorkspace | null>(null);

  readonly teamError = signal('');

  readonly teamBusy = signal(false);

  readonly teamSearch = signal('');

  readonly memberModal = signal(false);

  readonly roleModal = signal(false);

  readonly memberEditId =
    signal<string | null>(null);

  readonly roleEditId =
    signal<string | null>(null);

  readonly previewMemberId =
    signal<string | null>(null);

  readonly grantClientId = signal('');

  memberDraft: MemberDraft = EMPTY_MEMBER();

  memberPassword = '';

  memberConfirmPassword = '';

  roleDraft: RoleDraft = {
    name: '',
    permissions: []
  };


  // ========================================
  // VALIDATE PARTNER TEAM CONTEXT
  // ========================================

  private matchesTeam(
    session: AuthSession | null,
    context: TeamWorkspace | null
  ): boolean {

    return !!session?.authenticated &&

      session.scope === 'partner' &&

      !!session.partnerId &&

      !!session.user?.id &&

      !!context &&

      context.partnerId === session.partnerId &&

      context.actorId === session.user.id;

  }

  private readonly validTeam = computed(() =>

    this.matchesTeam(
      this.auth.session(),
      this.team()
    )

  );


  // ========================================
  // PARTNER MANAGEMENT PERMISSIONS
  // ========================================

  readonly isOwner = computed(() =>

    this.validTeam() &&

    this.team()?.isOwner === true

  );

  readonly portalTitle = computed(() =>

    this.isOwner()

      ? 'Partner Admin'

      : 'Partner User'

  );

  readonly members = computed(() =>

    this.validTeam()

      ? this.team()?.members ?? []

      : []

  );

  readonly activeMemberCount = computed(() =>

    this.members().filter(
      member => member.status === 'Active'
    ).length

  );

  readonly roles = computed(() =>

    this.validTeam()

      ? this.team()?.roles ?? []

      : []

  );

  readonly canManageUsers = computed(() =>

    this.canManage('manage_users')

  );

  readonly canDelegate = computed(() =>

    this.canManage('delegate_permissions')

  );

  readonly canManageOrganizations = computed(() =>

    this.independent() &&

    this.canManage('manage_organizations')

  );

  readonly teamFiltered = computed(() => {

    const query =
      this.teamSearch().trim().toLowerCase();

    return this.members().filter(member =>

      [

        member.fullName,

        member.email,

        member.designation,

        this.roleName(member.roleId)

      ]

        .join(' ')

        .toLowerCase()

        .includes(query)

    );

  });


  // ========================================
  // DYNAMIC REPORTING HIERARCHY
  // ========================================

  readonly hierarchy = computed(() => {

    const rows: {
      member: PartnerMember;
      depth: number;
    }[] = [];

    const visited = new Set<string>();

    const walk = (
      parentId: string,
      depth: number
    ) => {

      for (const member of this.members().filter(
        m => m.managerId === parentId
      )) {

        if (visited.has(member.id)) {

          continue;

        }

        visited.add(member.id);

        rows.push({
          member,
          depth
        });

        walk(member.id, depth + 1);

      }

    };

    walk(
      this.team()?.actorId ?? '',
      0
    );

    return rows;

  });

  readonly previewMember = computed(() =>

    this.members().find(

      member => member.id === this.previewMemberId()

    ) ?? null

  );


  // ========================================
  // MANAGEMENT PERMISSION VALIDATION
  // ========================================

  canManage(
    permission: ManagementPermission
  ): boolean {

    const context = this.team();

    return this.validTeam() &&

      !!context &&

      (

        context.isOwner ||

        context.capabilities.includes(permission)

      );

  }


  // ========================================
  // LOAD PARTNER TEAM
  // ========================================

  private async loadTeam(

    partnerId: string | undefined,

    actorId: string,

    session: AuthSession

  ): Promise<TeamWorkspace | null> {

    if (!partnerId) {

      return null;

    }


    // ======================================
    // LIVE API
    // ======================================

    if (PARTNER_TEAM_API_READY) {

      const context =
        await this.api.get<TeamWorkspace>(
          '/partner/team/workspace/'
        );

      if (

        this.auth.session() !== session ||

        context.partnerId !== partnerId ||

        context.actorId !== actorId

      ) {

        throw new Error(
          'Invalid partner team context.'
        );

      }

      return context;

    }


    // ======================================
    // FRONTEND PREVIEW
    // ======================================

    if (

      this.team()?.partnerId === partnerId &&

      this.team()?.actorId === actorId

    ) {

      return this.team();

    }

    return {

      partnerId,

      actorId,

      isOwner: true,

      actorDesignation: 'Partner Owner',

      capabilities: [...allManagementPermissions],

      delegableCapabilities: [...allManagementPermissions],

      actorGrants: [],

      roles: [

        {
          id: 'preview-user',
          name: 'Implementation User',
          permissions: []
        },

        {
          id: 'preview-manager',
          name: 'Team Manager',

          permissions: [
            'manage_users',
            'delegate_permissions'
          ]
        }

      ],

      members: []

    };

  }


  // ========================================
  // DISPLAY HELPERS
  // ========================================

  menuTitle(): string {

    switch (this.menu()) {

      case 'dashboard':

        return this.portalTitle() + ' Dashboard';

      case 'organizations':

        return this.canManageOrganizations()

          ? 'Organization Management'

          : 'My Organizations';

      case 'team':

        return 'Partner User Management';

      case 'roles':

        return 'Roles & Permissions';

      case 'hierarchy':

        return 'Reporting Hierarchy';

    }

  }

  hierarchyIndent(depth: number): number {

    return Math.min(depth + 1, 12) * 24;

  }

  roleName(id: string) {

    return this.roles().find(
      role => role.id === id
    )?.name ?? 'Unknown role';

  }

  managerName(id: string) {

    return id === this.team()?.actorId

      ? this.userName()

      : this.members().find(
          member => member.id === id
        )?.fullName ?? 'Unavailable';

  }

  clientName(id: string) {

    return this.organizations().find(
      organization => organization.id === id
    )?.name ?? 'Unavailable client';

  }

  engineName(code: string) {

    return PARTNER_ENGINE_CATALOG.find(
      engine => engine.code === code
    )?.name ?? code;

  }

  managementLabel(code: ManagementPermission) {

    return MANAGEMENT_PERMISSIONS.find(
      permission => permission.code === code
    )?.label ?? code;

  }

  isDraftEngineAllowed(
    id: string,
    engine: string
  ): boolean {

    return this.allowedEngines(id).some(
      item => item.engine === engine
    );

  }

  removeDraftEngine(
    grant: ClientGrant,
    engine: string
  ) {

    grant.engines = grant.engines.filter(
      item => item.engine !== engine
    );

  }


  // ========================================
  // CURRENT ACTOR ENGINE ACCESS
  // ========================================

  private actorGrants(): ClientGrant[] {

    const context = this.team();

    if (

      !context ||

      !this.validTeam()

    ) {

      return [];

    }

    if (

      PARTNER_TEAM_API_READY ||

      !context.isOwner

    ) {

      return context.actorGrants;

    }

    return this.organizations()

      .filter(
        organization => organization.status === 'Active'
      )

      .map(organization => ({

        organizationId: organization.id,

        delegateClient: true,

        engines: Object.entries(this.access())

          .filter(([, actions]) =>
            actions.includes('view')
          )

          .map(([engine, actions]) => ({

            engine,

            actions: [...actions],

            delegableActions: [...actions]

          }))

      }));

  }

  private actorDelegableCapabilities(): ManagementPermission[] {

    return this.canDelegate()

      ? this.team()?.delegableCapabilities ?? []

      : [];

  }


  // ========================================
  // HIERARCHICAL MANAGEMENT PERMISSIONS
  // ========================================

  effectiveCapabilities(

    member: PartnerMember,

    seen = new Set<string>()

  ): ManagementPermission[] {

    if (

      member.status !== 'Active' ||

      seen.has(member.id)

    ) {

      return [];

    }

    const next =
      new Set(seen).add(member.id);

    const declared = this.roles().find(

      role => role.id === member.roleId

    )?.permissions ?? [];

    const parent = this.members().find(

      item => item.id === member.managerId

    );

    const allowed =

      member.managerId === this.team()?.actorId

        ? this.actorDelegableCapabilities()

        : parent

          ? this.effectiveCapabilities(parent, next)

          : [];

    const parentCanDelegate =

      member.managerId === this.team()?.actorId

        ? this.canDelegate()

        : !!parent &&
          allowed.includes('delegate_permissions');

    return parentCanDelegate

      ? declared.filter(
          permission => allowed.includes(permission)
        )

      : [];

  }


  // ========================================
  // CLIENT-WISE ENGINE PERMISSION VALIDATION
  // ========================================

  private intersectGrants(

    requested: ClientGrant[],

    ceiling: ClientGrant[]

  ): ClientGrant[] {

    return requested.flatMap(grant => {

      const allowed = ceiling.find(item =>

        item.organizationId === grant.organizationId &&

        item.delegateClient

      );

      if (!allowed) {

        return [];

      }

      return [{

        organizationId: grant.organizationId,

        delegateClient:
          grant.delegateClient &&
          allowed.delegateClient,

        engines: grant.engines.flatMap(engine => {

          const upper = allowed.engines.find(

            item => item.engine === engine.engine

          );

          if (!upper) {

            return [];

          }

          const actions = engine.actions.filter(

            action => upper.delegableActions.includes(action)

          );

          if (!actions.includes('view')) {

            return [];

          }

          let delegableActions =
            engine.delegableActions.filter(action =>

              actions.includes(action) &&

              upper.delegableActions.includes(action)

            );

          if (!delegableActions.includes('view')) {

            delegableActions = [];

          }

          return [{

            engine: engine.engine,

            actions,

            delegableActions

          }];

        })

      }];

    });

  }


  effectiveGrants(

    member: PartnerMember,

    seen = new Set<string>()

  ): ClientGrant[] {

    if (

      member.status !== 'Active' ||

      seen.has(member.id)

    ) {

      return [];

    }

    const next =
      new Set(seen).add(member.id);

    const parent = this.members().find(

      item => item.id === member.managerId

    );

    const ceiling =

      member.managerId === this.team()?.actorId

        ? this.actorGrants()

        : parent

          ? this.effectiveGrants(parent, next)

          : [];

    const parentCanDelegate =

      member.managerId === this.team()?.actorId

        ? this.canDelegate()

        : !!parent &&
          this.effectiveCapabilities(parent)
            .includes('delegate_permissions');

    if (!parentCanDelegate) {

      return [];

    }

    const grants = this.intersectGrants(

      member.grants,

      ceiling

    ).filter(grant =>

      this.organizations().some(organization =>

        organization.id === grant.organizationId &&

        organization.status === 'Active'

      )

    );

    return this.effectiveCapabilities(member)
      .includes('delegate_permissions')

        ? grants

        : grants.map(grant => ({

            ...grant,

            delegateClient: false,

            engines: grant.engines.map(engine => ({

              ...engine,

              delegableActions: []

            }))

          }));

  }


  // ========================================
  // REPORTING MANAGER VALIDATION
  // ========================================

  private descendants(id: string): Set<string> {

    const found = new Set<string>([id]);

    let changed = true;

    while (changed) {

      changed = false;

      for (const member of this.members()) {

        if (

          found.has(member.managerId) &&

          !found.has(member.id)

        ) {

          found.add(member.id);

          changed = true;

        }

      }

    }

    return found;

  }

  canEditMember(member: PartnerMember): boolean {

    return this.canManageUsers() &&

      this.canDelegate() &&

      member.id !== this.team()?.actorId &&

      (

        this.isOwner() ||

        this.descendants(
          this.team()?.actorId ?? ''
        ).has(member.id)

      );

  }

  managerOptions(): {
    id: string;
    name: string;
  }[] {

    const blocked = this.memberEditId()

      ? this.descendants(this.memberEditId()!)

      : new Set<string>();

    const actorId = this.team()?.actorId;

    if (

      !actorId ||

      !this.canDelegate()

    ) {

      return [];

    }

    return [

      {
        id: actorId,
        name: this.userName() + ' (you)'
      },

      ...this.members().filter(member =>

        member.status === 'Active' &&

        member.id !== actorId &&

        !blocked.has(member.id) &&

        this.effectiveCapabilities(member)
          .includes('manage_users') &&

        this.effectiveCapabilities(member)
          .includes('delegate_permissions') &&

        (

          this.isOwner() ||

          this.descendants(actorId).has(member.id)

        )

      ).map(member => ({

        id: member.id,

        name: member.fullName

      }))

    ];

  }

  private managerCapabilities(): ManagementPermission[] {

    const allowed =
      this.actorDelegableCapabilities();

    if (

      this.memberDraft.managerId ===
      this.team()?.actorId

    ) {

      return allowed;

    }

    const manager = this.members().find(

      member => member.id === this.memberDraft.managerId

    );

    return manager

      ? this.effectiveCapabilities(manager)
          .filter(permission => allowed.includes(permission))

      : [];

  }

  assignableRoles(): PartnerRole[] {

    const allowed =
      this.managerCapabilities();

    return this.roles().filter(role =>

      role.permissions.every(

        permission => allowed.includes(permission)

      )

    );

  }

  private managerGrants(): ClientGrant[] {

    if (!this.canDelegate()) {

      return [];

    }

    const actor = this.actorGrants();

    if (

      this.memberDraft.managerId ===
      this.team()?.actorId

    ) {

      return actor.filter(
        grant => grant.delegateClient
      );

    }

    const manager = this.members().find(

      member => member.id === this.memberDraft.managerId

    );

    if (

      !manager ||

      !this.effectiveCapabilities(manager)
        .includes('delegate_permissions')

    ) {

      return [];

    }

    return this.intersectGrants(

      this.effectiveGrants(manager),

      actor

    ).filter(grant => grant.delegateClient);

  }


  // ========================================
  // AVAILABLE CLIENTS AND ENGINES
  // ========================================

  availableClients(): Organization[] {

    return this.organizations().filter(organization =>

      organization.status === 'Active' &&

      this.managerGrants().some(

        grant => grant.organizationId === organization.id

      ) &&

      !this.memberDraft.grants.some(

        grant => grant.organizationId === organization.id

      )

    );

  }

  allowedEngines(id: string): EngineGrant[] {

    return (

      this.managerGrants().find(

        grant => grant.organizationId === id

      )?.engines ?? []

    ).filter(engine =>

      engine.delegableActions.includes('view')

    );

  }

  engineGrant(

    client: ClientGrant,

    engine: string

  ): EngineGrant | undefined {

    return client.engines.find(

      item => item.engine === engine

    );

  }

  draftCanDelegate(): boolean {

    return this.roles().find(

      role => role.id === this.memberDraft.roleId

    )?.permissions.includes('delegate_permissions')
      === true;

  }


  // ========================================
  // MEMBER FORM CHANGES
  // ========================================

  changeManager(id: string) {

    if (id === this.memberDraft.managerId) {

      return;

    }

    this.memberDraft.managerId = id;

    this.memberDraft.roleId = '';

    this.memberDraft.grants = [];

    this.grantClientId.set('');

  }

  changeRole(id: string) {

    this.memberDraft.roleId = id;

    if (!this.draftCanDelegate()) {

      for (const grant of this.memberDraft.grants) {

        grant.delegateClient = false;

        for (const engine of grant.engines) {

          engine.delegableActions = [];

        }

      }

    }

  }

  addGrantClient() {

    const id = this.grantClientId();

    if (!this.availableClients().some(

      organization => organization.id === id

    )) {

      return;

    }

    this.memberDraft.grants.push({

      organizationId: id,

      delegateClient: false,

      engines: []

    });

    this.grantClientId.set('');

  }

  removeGrantClient(id: string) {

    this.memberDraft.grants =
      this.memberDraft.grants.filter(

        grant => grant.organizationId !== id

      );

  }

  toggleClientDelegation(

    grant: ClientGrant,

    checked: boolean

  ) {

    grant.delegateClient =

      checked && this.draftCanDelegate();

    if (!grant.delegateClient) {

      for (const engine of grant.engines) {

        engine.delegableActions = [];

      }

    }

  }

  toggleEngine(

    grant: ClientGrant,

    engine: string,

    checked: boolean

  ) {

    if (

      !this.allowedEngines(grant.organizationId)
        .some(item => item.engine === engine)

    ) {

      return;

    }

    grant.engines = grant.engines.filter(

      item => item.engine !== engine

    );

    if (checked) {

      grant.engines.push({

        engine,

        actions: ['view'],

        delegableActions: []

      });

    }

  }

  toggleAction(

    grant: ClientGrant,

    engine: string,

    action: string,

    checked: boolean,

    delegation = false

  ) {

    const current =
      this.engineGrant(grant, engine);

    const ceiling =
      this.allowedEngines(grant.organizationId)

        .find(item => item.engine === engine);

    if (

      !current ||

      (

        checked &&

        !ceiling?.delegableActions.includes(action)

      )

    ) {

      return;

    }

    if (delegation) {

      if (

        !grant.delegateClient ||

        !this.draftCanDelegate() ||

        !current.actions.includes(action)

      ) {

        return;

      }

      if (checked) {

        current.delegableActions = [

          ...new Set([

            ...current.delegableActions,

            'view',

            action

          ])

        ];

      } else {

        current.delegableActions =

          action === 'view'

            ? []

            : current.delegableActions.filter(
                item => item !== action
              );

      }

    } else {

      if (action === 'view') {

        return;

      }

      current.actions = checked

        ? [...new Set([
            ...current.actions,
            action
          ])]

        : current.actions.filter(
            item => item !== action
          );

      current.delegableActions =

        current.delegableActions.filter(
          item => current.actions.includes(item)
        );

    }

  }


  // ========================================
  // OPEN / CLOSE PARTNER USER FORM
  // ========================================

  openMember(member?: PartnerMember) {

    if (

      !this.canManageUsers() ||

      !this.canDelegate() ||

      this.loading() ||

      this.teamBusy()

    ) {

      return;

    }

    if (

      member &&

      !this.canEditMember(member)

    ) {

      return;

    }

    this.memberEditId.set(member?.id ?? null);

    this.memberPassword = '';

    this.memberConfirmPassword = '';

    this.memberDraft = member

      ? copy({

          fullName: member.fullName,

          email: member.email,

          designation: member.designation,

          roleId: member.roleId,

          managerId: member.managerId,

          status: member.status,

          grants: member.grants

        })

      : {

          ...EMPTY_MEMBER(),

          managerId: this.team()?.actorId ?? ''

        };

    this.grantClientId.set('');

    this.teamError.set('');

    this.feedback.set('');

    this.memberModal.set(true);

  }

  closeMember() {

    if (this.teamBusy()) {

      return;

    }

    this.memberModal.set(false);

    this.memberDraft = EMPTY_MEMBER();

    this.memberPassword = '';

    this.memberConfirmPassword = '';

    this.teamError.set('');

  }


  // ========================================
  // SAVE PARTNER USER VALIDATION
  // ========================================

  private validateMember(): string {

    const draft = this.memberDraft;

    if (

      !this.memberEditId() ||

      this.memberPassword ||

      this.memberConfirmPassword

    ) {

      if (

        !this.memberPassword ||

        this.memberPassword !== this.memberConfirmPassword

      ) {

        return 'Enter a password and matching confirmation.';

      }

    }

    if (

      !draft.fullName.trim() ||

      !draft.email.trim() ||

      !draft.designation.trim()

    ) {

      return 'Name, email and designation are required.';

    }

    if (

      !this.managerOptions().some(

        manager => manager.id === draft.managerId

      )

    ) {

      return 'Select an authorized reporting manager.';

    }

    if (

      !this.assignableRoles().some(

        role => role.id === draft.roleId

      )

    ) {

      return 'Select a role the reporting manager may delegate.';

    }

    if (

      draft.email.trim().toLowerCase() ===
        this.auth.currentUser()?.email?.toLowerCase() ||

      this.members().some(member =>

        member.id !== this.memberEditId() &&

        member.email.toLowerCase() ===
          draft.email.trim().toLowerCase()

      )

    ) {

      return 'This email is already in the partner team.';

    }

    const ceiling = this.managerGrants();

    const unique = new Set<string>();

    for (const grant of draft.grants) {

      const allowed = ceiling.find(item =>

        item.organizationId === grant.organizationId &&

        item.delegateClient

      );

      if (

        !allowed ||

        unique.has(grant.organizationId)

      ) {

        return 'A client is duplicated or outside the manager’s delegation scope. Remove it.';

      }

      unique.add(grant.organizationId);

      if (

        grant.delegateClient &&

        !this.draftCanDelegate()

      ) {

        return 'The selected role cannot delegate clients.';

      }

      const engines = new Set<string>();

      for (const engine of grant.engines) {

        const upper = allowed.engines.find(

          item => item.engine === engine.engine

        );

        if (

          engines.has(engine.engine) ||

          !upper ||

          !engine.actions.includes('view') ||

          engine.actions.some(

            action => !upper.delegableActions.includes(action)

          )

        ) {

          return 'An engine permission is outside your delegation scope. Reassign its permissions.';

        }

        engines.add(engine.engine);

        if (

          engine.delegableActions.length &&

          (

            !grant.delegateClient ||

            !this.draftCanDelegate() ||

            !engine.delegableActions.includes('view') ||

            engine.delegableActions.some(action =>

              !engine.actions.includes(action) ||

              !upper.delegableActions.includes(action)

            )

          )

        ) {

          return 'Invalid delegated engine actions.';

        }

      }

    }

    return '';

  }


  // ========================================
  // CREATE / UPDATE PARTNER USER
  // ========================================

  async saveMember() {

    if (

      !this.memberModal() ||

      this.teamBusy() ||

      !this.canManageUsers() ||

      !this.canDelegate() ||

      !this.team()

    ) {

      return;

    }

    const editing = this.members().find(

      member => member.id === this.memberEditId()

    );

    if (

      this.memberEditId() &&

      (!editing || !this.canEditMember(editing))

    ) {

      return;

    }

    const error = this.validateMember();

    if (error) {

      this.teamError.set(error);

      return;

    }

    const payload = copy({

      ...this.memberDraft,

      fullName:
        this.memberDraft.fullName.trim(),

      email:
        this.memberDraft.email.trim().toLowerCase(),

      designation:
        this.memberDraft.designation.trim()

    });

    this.teamBusy.set(true);

    this.teamError.set('');

    try {

      if (PARTNER_TEAM_API_READY) {

        const body = {

          ...payload,

          password: this.memberPassword,

          confirmPassword: this.memberConfirmPassword

        };

        const next = editing

          ? await this.api.patch<TeamWorkspace>(

              '/partner/team/members/' +
              encodeURIComponent(editing.id) + '/',

              body

            )

          : await this.api.post<TeamWorkspace>(

              '/partner/team/members/',

              body

            );

        await this.applyTeamResponse(next);

      } else {

        const row: PartnerMember = {

          id: editing?.id ?? uid(),

          ...payload

        };

        this.team.update(context =>

          context

            ? {

                ...context,

                members: editing

                  ? context.members.map(member =>

                      member.id === row.id
                        ? row
                        : member

                    )

                  : [...context.members, row]

              }

            : context

        );

      }

      this.memberModal.set(false);

      this.memberDraft = EMPTY_MEMBER();

      this.memberPassword = '';

      this.memberConfirmPassword = '';

      this.feedback.set(

        PARTNER_TEAM_API_READY

          ? 'Partner user saved.'

          : 'Preview user saved for this session. No login account was created.'

      );

    } catch (e) {

      this.teamError.set(

        this.api.getErrorMessage(

          e,

          'Unable to save partner user.'

        )

      );

    } finally {

      this.teamBusy.set(false);

    }

  }


  // ========================================
  // APPLY UPDATED TEAM RESPONSE
  // ========================================

  private async applyTeamResponse(
    next: TeamWorkspace
  ) {

    const old = this.team();

    if (

      !old ||

      !this.matchesTeam(
        this.auth.session(),
        next
      ) ||

      next.partnerId !== old.partnerId ||

      next.actorId !== old.actorId

    ) {

      throw new Error(
        'Invalid team response.'
      );

    }

    this.team.set(next);


    // Permission-changing operations intentionally
    // invalidate cached engine permissions.

    this.accessService.invalidateAccess();

    try {

      await this.accessService.mine();

    } catch (e) {

      this.error.set(

        this.auth.getErrorMessage(

          e,

          'Changes saved, but engine permissions could not be refreshed.'

        )

      );

    }

  }


  // ========================================
  // ROLE MANAGEMENT
  // ========================================

  openRole(role?: PartnerRole) {

    if (

      !this.isOwner() ||

      this.teamBusy() ||

      this.loading()

    ) {

      return;

    }

    this.roleEditId.set(role?.id ?? null);

    this.roleDraft = role

      ? copy({

          name: role.name,

          permissions: role.permissions

        })

      : {

          name: '',

          permissions: []

        };

    this.teamError.set('');

    this.feedback.set('');

    this.roleModal.set(true);

  }

  closeRole() {

    if (!this.teamBusy()) {

      this.roleModal.set(false);

      this.teamError.set('');

    }

  }

  toggleRolePermission(

    code: ManagementPermission,

    checked: boolean

  ) {

    this.roleDraft.permissions = checked

      ? [

          ...new Set([

            ...this.roleDraft.permissions,

            code

          ])

        ]

      : this.roleDraft.permissions.filter(

          permission => permission !== code

        );

  }

  async saveRole() {

    if (

      !this.roleModal() ||

      !this.isOwner() ||

      this.teamBusy() ||

      !this.team()

    ) {

      return;

    }

    const name =
      this.roleDraft.name.trim();

    if (

      !name ||

      this.roles().some(role =>

        role.id !== this.roleEditId() &&

        role.name.toLowerCase() === name.toLowerCase()

      )

    ) {

      this.teamError.set(
        'Enter a unique role name.'
      );

      return;

    }

    this.teamBusy.set(true);

    this.teamError.set('');

    try {

      const payload = {

        name,

        permissions: [...this.roleDraft.permissions]

      };

      const id = this.roleEditId();

      if (PARTNER_TEAM_API_READY) {

        const next = id

          ? await this.api.patch<TeamWorkspace>(

              '/partner/team/roles/' +
              encodeURIComponent(id) + '/',

              payload

            )

          : await this.api.post<TeamWorkspace>(

              '/partner/team/roles/',

              payload

            );

        await this.applyTeamResponse(next);

      } else {

        const row = {

          id: id ?? uid(),

          ...payload

        };

        this.team.update(context =>

          context

            ? {

                ...context,

                roles: id

                  ? context.roles.map(role =>

                      role.id === id
                        ? row
                        : role

                    )

                  : [...context.roles, row]

              }

            : context

        );

      }

      this.roleModal.set(false);

      this.feedback.set(

        PARTNER_TEAM_API_READY

          ? 'Role saved.'

          : 'Preview role saved for this session.'

      );

    } catch (e) {

      this.teamError.set(

        this.api.getErrorMessage(

          e,

          'Unable to save role.'

        )

      );

    } finally {

      this.teamBusy.set(false);

    }

  }


  // ========================================
  // DASHBOARD NAVIGATION
  // ========================================

  goToUserDashboard() {

    void this.router.navigate(
      ['/partner/user-dashboard']
    );

  }


  // ========================================
  // INITIALIZATION
  // ========================================

  async ngOnInit() {

    const section =
      this.route.snapshot.data['section'];

    if (

      section === 'team' ||

      section === 'organizations'

    ) {

      this.menu.set(section);

    }

    await this.load();

  }


  // ========================================
  // OPTIMIZED DASHBOARD LOADING
  // ========================================

  async load(fromSave = false) {


    // Prevent duplicate dashboard requests.

    if (

      this.loadInProgress ||

      (this.busy() && !fromSave) ||

      this.teamBusy()

    ) {

      return;

    }

    this.loadInProgress = true;

    const generation = ++this.generation;

    this.loading.set(true);

    this.error.set('');

    this.formCount.set(null);

    this.publishedCount.set(null);

    try {


      // ====================================
      // REUSE CENTRALIZED SESSION
      // ====================================

      // IMPORTANT:
      // Do not use refreshSession() during
      // normal dashboard initialization.

      const session =
        await this.auth.getSession();

      if (generation !== this.generation) {

        return;

      }

      if (

        !session.authenticated ||

        session.scope !== 'partner'

      ) {

        this.team.set(null);

        this.organizations.set([]);

        await this.router.navigate(

          ['/admin/login'],

          { replaceUrl: true }

        );

        return;

      }


      // ====================================
      // PARALLEL API REQUESTS
      // ====================================

      const [organizations, context] =
        await Promise.all([

          session.partnerId

            ? this.clients.list()

            : Promise.resolve(

                session.organization

                  ? [{

                      id: session.organization.id,

                      name: session.organization.name,

                      workspace: session.organization.workspace,

                      owner: '',

                      email: '',

                      users: 0,

                      registeredDate: '',

                      status: session.organization.status

                    }]

                  : []

              ),

          this.loadTeam(

            session.partnerId,

            session.user?.id ?? '',

            session

          )

        ]);

      if (generation !== this.generation) {

        return;

      }

      if (this.auth.session() !== session) {

        throw new Error(
          'Authentication context changed.'
        );

      }


      // ====================================
      // APPLY TEAM AND ORGANIZATION DATA
      // ====================================

      this.team.set(context);

      this.organizations.set(

        context && !context.isOwner

          ? organizations.filter(organization =>

              context.actorGrants.some(

                grant =>
                  grant.organizationId === organization.id

              )

            )

          : organizations

      );


      // ====================================
      // VALIDATE ACTIVE MENU
      // ====================================

      if (

        (

          this.menu() === 'roles' &&

          !this.isOwner()

        ) ||

        (

          ['team', 'hierarchy'].includes(this.menu()) &&

          !this.canManageUsers()

        )

      ) {

        this.menu.set('dashboard');

      }


      // ====================================
      // REUSE ENGINE ACCESS CACHE
      // ====================================

      try {

        // No forced permission refresh.
        // The service uses its centralized signal
        // and validates the current session.

        await this.accessService.mine();

      } catch (e) {

        if (

          generation === this.generation &&

          this.auth.session() === session

        ) {

          this.formCount.set(null);

          this.publishedCount.set(null);

          this.error.set(

            this.auth.getErrorMessage(

              e,

              'Unable to load engine permissions.'

            )

          );

        }

        return;

      }

      if (

        generation !== this.generation ||

        this.auth.session() !== session

      ) {

        return;

      }


      // ====================================
      // LOAD DASHBOARD STATISTICS
      // ====================================

      await this.loadStats(generation);

    } catch (e) {

      if (generation === this.generation) {

        this.organizations.set([]);

        if (PARTNER_TEAM_API_READY) {

          this.team.set(null);

        }

        this.formCount.set(null);

        this.publishedCount.set(null);

        this.error.set(

          this.auth.getErrorMessage(

            e,

            'Unable to load partner dashboard.'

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
  // DASHBOARD STATISTICS
  // ========================================

  private async loadStats(

    generation = this.generation

  ) {

    this.formCount.set(null);

    this.publishedCount.set(null);

    const session = this.auth.session();

    if (

      this.selected()?.status !== 'Active' ||

      !this.tools().some(
        engine => engine.code === 'form_builder'
      )

    ) {

      return;

    }

    try {

      const rows = await this.forms.list();

      if (

        generation !== this.generation ||

        this.auth.session() !== session

      ) {

        return;

      }

      this.formCount.set(

        rows.filter(
          form => !form.isArchived
        ).length

      );

      this.publishedCount.set(

        rows.filter(
          form => form.isPublished
        ).length

      );

    } catch (e) {

      if (

        generation === this.generation &&

        this.auth.session() === session

      ) {

        this.error.set(

          this.forms.errorMessage(

            e,

            'Unable to load form statistics.'

          )

        );

      }

    }

  }


  // ========================================
  // CUSTOMER SELECTION
  // ========================================

  selectById(id: string) {

    void this.selectClient(

      this.organizations().find(

        organization => organization.id === id

      ) ?? null

    );

  }


  // ========================================
  // OPTIMIZED CLIENT SWITCHING
  // ========================================

  async selectClient(organization: Organization | null) {

    if (

      this.busy() ||

      this.loading() ||

      this.teamBusy() ||

      !this.independent() ||

      !this.validTeam() ||

      (

        organization &&

        (

          organization.status !== 'Active' ||

          !this.organizations().some(client =>

            client.id === organization.id &&

            client.status === 'Active'

          )

        )

      )

    ) {

      return;

    }

    const id = organization?.id ?? null;

    const same =

      (this.selected()?.id ?? null) === id;

    if (

      same &&

      this.accessService.accessLoaded()

    ) {

      return;

    }

    this.busy.set(true);

    this.error.set('');

    this.feedback.set('');

    const generation = ++this.generation;

    const previous = this.auth.session();

    this.formCount.set(null);

    this.publishedCount.set(null);

    let selecting = !same;

    try {

      if (selecting) {


        // Remove previous client permissions.

        this.accessService.invalidateAccess();


        // The client selection response updates
        // the centralized authentication signal.

        const result =
          await this.auth.selectPartnerClient(id);


        // Validate the new client context.

        if (

          this.auth.session() !== result ||

          !this.matchesTeam(
            result,
            this.team()
          ) ||

          (result.organization?.id ?? null) !== id ||

          (

            id !== null &&

            result.organization?.status !== 'Active'

          )

        ) {

          if (this.auth.session() === result) {

            this.auth.invalidateSession();

          }

          throw new Error(
            'Invalid selected customer context.'
          );

        }

        selecting = false;

      }


      // ====================================
      // LOAD ONLY NEW CLIENT PERMISSIONS
      // ====================================

      await this.accessService.mine();

      if (generation !== this.generation) {

        return;

      }


      // Update client-specific statistics.

      await this.loadStats(generation);


      // No this.load() call here.
      //
      // Existing team members, roles, hierarchy
      // and organizations remain available.

      if (organization) {

        this.feedback.set(

          'Selected ' + organization.name + '.'

        );

      }

    } catch (e) {

      if (selecting) {

        // Recover from an uncertain server-side
        // client selection instead of continuing
        // with potentially outdated context.

        if (this.auth.session() === previous) {

          this.auth.invalidateSession();

        }

        this.team.set(null);

        this.organizations.set([]);

      }

      this.error.set(

        this.auth.getErrorMessage(

          e,

          'Unable to select customer.'

        )

      );

    } finally {

      this.busy.set(false);

    }

  }


  // ========================================
  // OPEN ENGINE
  // ========================================

  // TODO(BACKEND-INTEGRATION): remove this preview shortcut once view_builder is registered by the server.
  readonly canPreviewViews = computed(() => this.selected()?.status === 'Active' &&
    this.tools().some(e=>e.code==='form_builder') && this.tools().some(e=>e.code==='data_model_designer'));
  openViewPreview() {
    if(this.canPreviewViews() && !this.busy() && !this.loading() && !this.teamBusy())
      void this.router.navigateByUrl('/partner/engines/view-builder');
  }

  openEngine(route: string) {

    if (

      !this.busy() &&

      !this.loading() &&

      !this.teamBusy() &&

      this.selected()?.status === 'Active' &&

      this.tools().some(
        engine => engine.route === route
      )

    ) {

      // Direct navigation using cached permissions.

      void this.router.navigateByUrl(route);

    }

  }


  // ========================================
  // ORGANIZATION MANAGEMENT
  // ========================================

  openCreate() {

    if (

      !this.isOwner() ||

      !this.canManageOrganizations() ||

      this.busy() ||

      this.loading()

    ) {

      return;

    }

    this.draft = blank();

    this.status = 'Active';

    this.editingId.set('');

    this.error.set('');

    this.feedback.set('');

    this.modal.set('create');

  }

  openEdit(organization: Organization) {

    if (

      !this.canManageOrganizations() ||

      this.busy() ||

      this.loading()

    ) {

      return;

    }

    this.draft = {

      ...blank(),

      organizationName: organization.name,

      workspace: organization.workspace

    };

    this.status = organization.status;

    this.editingId.set(organization.id);

    this.error.set('');

    this.feedback.set('');

    this.modal.set('edit');

  }

  clearPasswords() {

    this.draft.password = '';

    this.draft.confirmPassword = '';

  }

  close() {

    if (this.busy()) {

      return;

    }

    this.clearPasswords();

    this.modal.set(null);

    this.error.set('');

  }


  // ========================================
  // SAVE ORGANIZATION
  // ========================================

  async save() {

    if (

      this.busy() ||

      this.loading() ||

      this.teamBusy() ||

      !this.modal() ||

      !this.canManageOrganizations()

    ) {

      return;

    }

    this.error.set('');

    this.feedback.set('');

    if (

      this.modal() === 'create' &&

      this.draft.password !==
        this.draft.confirmPassword

    ) {

      this.error.set(
        'Passwords do not match.'
      );

      return;

    }

    this.busy.set(true);

    const creating =
      this.modal() === 'create';

    if (

      creating &&

      !this.isOwner()

    ) {

      this.busy.set(false);

      return;

    }

    try {

      if (creating) {

        await this.clients.create({

          ...this.draft

        });

      } else {

        await this.clients.update(

          this.editingId(),

          {

            name: this.draft.organizationName,

            workspace: this.draft.workspace,

            status: this.status

          }

        );

      }

      this.modal.set(null);


      // ====================================
      // REFRESH AFTER ORGANIZATION CHANGES
      // ====================================

      this.accessService.invalidateAccess();


      // Intentional session revalidation only
      // when the currently active organization
      // has been modified.
      //
      // This is not normal route navigation.

      if (

        !creating &&

        this.editingId() === this.selected()?.id

      ) {

        await this.auth.refreshSession();

      }


      // Reload after an actual data mutation.
      // fromSave allows this operation while busy.

      await this.load(true);

      this.feedback.set(

        creating

          ? 'Customer organization and owner account created.'

          : 'Customer organization updated.'

      );

    } catch (e) {

      this.error.set(

        this.clients.errorMessage(e)

      );

    } finally {

      this.clearPasswords();

      this.busy.set(false);

    }

  }


  // ========================================
  // LOGOUT
  // ========================================

  async logout() {

    if (

      this.busy() ||

      this.teamBusy()

    ) {

      return;

    }

    this.generation++;

    this.team.set(null);

    this.previewMemberId.set(null);

    this.busy.set(true);

    try {

      await this.auth.logout();

      this.accessService.invalidateAccess();

      await this.router.navigate(

        ['/admin/login'],

        { replaceUrl: true }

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

      this.loading.set(false);

    }

  }

}