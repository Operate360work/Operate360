
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';

import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import {
  EngineAccessService,
  PARTNER_ENGINE_CATALOG,
  type EngineAccess
} from '../../../core/services/engine-access.service';
import { FormRepositoryService } from '../../../core/services/form-repository.service';
import { PartnerOrganizationService } from '../../../core/services/partner-organization.service';
import type {
  Organization,
  OrganizationCreateRequest,
  OrganizationStatus
} from '../../../core/models/organizations.model';


// ==========================================
// PARTNER TEAM API CONFIGURATION
// ==========================================

// Enable only after backend APIs and
// delegated partner authorization are ready.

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
// PARTNER DASHBOARD
// ==========================================

@Component({
  selector: 'app-partners-dashboard',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './partners-dashboard.html'
})
export class PartnersDashboard {

  readonly auth = inject(AuthService);

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(ApiService);
  private readonly accessService = inject(EngineAccessService);
  private readonly clients = inject(PartnerOrganizationService);
  private readonly forms = inject(FormRepositoryService);

  readonly menu = signal<
    'dashboard' |
    'organizations' |
    'team' |
    'roles' |
    'hierarchy'
  >('dashboard');

  readonly organizations = signal<Organization[]>([]);

  readonly access = signal<EngineAccess>({});

  readonly selected = computed(
    () => this.auth.currentOrganization()
  );

  readonly independent = computed(
    () => !!this.auth.session()?.partnerId
  );

  readonly partnerName = computed(
    () => this.auth.session()?.partnerName ||
      this.auth.currentUser()?.fullName ||
      'Partner'
  );

  readonly userName = computed(
    () => this.auth.currentUser()?.fullName || ''
  );

  readonly tools = computed(() => {

    const selected = this.selected();

    const root = this.isOwner() || !this.independent();

    return PARTNER_ENGINE_CATALOG.filter(e =>
      e.implemented &&
      this.access()[e.code]?.includes('view') &&
      (
        root ||
        (
          !!selected &&
          this.team()?.actorGrants.some(g =>
            g.organizationId === selected.id &&
            g.engines.some(a =>
              a.engine === e.code &&
              a.actions.includes('view')
            )
          )
        )
      )
    );

  });

  readonly busy = signal(false);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly feedback = signal('');
  readonly search = signal('');

  readonly filtered = computed(() =>

    this.organizations().filter(o =>
      [o.name, o.workspace, o.email, o.owner]
        .join(' ')
        .toLowerCase()
        .includes(this.search().trim().toLowerCase())
    )

  );

  readonly formCount = signal<number | null>(null);
  readonly publishedCount = signal<number | null>(null);

  readonly modal = signal<'create' | 'edit' | null>(null);
  readonly editingId = signal('');

  draft = blank();
  status: OrganizationStatus = 'Active';

  private generation = 0;


  // ==========================================
  // PARTNER TEAM STATE
  // ==========================================

  readonly teamApiReady = PARTNER_TEAM_API_READY;

  readonly managementPermissions = MANAGEMENT_PERMISSIONS;

  readonly team = signal<TeamWorkspace | null>(null);

  readonly teamError = signal('');
  readonly teamBusy = signal(false);
  readonly teamSearch = signal('');

  readonly memberModal = signal(false);
  readonly roleModal = signal(false);

  readonly memberEditId = signal<string | null>(null);
  readonly roleEditId = signal<string | null>(null);

  readonly previewMemberId = signal<string | null>(null);
  readonly grantClientId = signal('');

  memberDraft: MemberDraft = EMPTY_MEMBER();
  memberPassword = '';
  memberConfirmPassword = '';

  roleDraft: RoleDraft = {
    name: '',
    permissions: []
  };

  readonly isOwner = computed(
    () => this.team()?.isOwner === true
  );

  readonly portalTitle = computed(
    () => this.isOwner() ? 'Partner Admin' : 'Partner User'
  );

  readonly members = computed(
    () => this.team()?.members ?? []
  );

  readonly activeMemberCount = computed(
    () => this.members().filter(m => m.status === 'Active').length
  );

  readonly roles = computed(
    () => this.team()?.roles ?? []
  );

  readonly canManageUsers = computed(
    () => this.canManage('manage_users')
  );

  readonly canDelegate = computed(
    () => this.canManage('delegate_permissions')
  );

  readonly canManageOrganizations = computed(
    () => this.independent() &&
      this.canManage('manage_organizations')
  );

  readonly teamFiltered = computed(() => {

    const q = this.teamSearch().trim().toLowerCase();

    return this.members().filter(m =>
      [
        m.fullName,
        m.email,
        m.designation,
        this.roleName(m.roleId)
      ]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );

  });


  // ==========================================
  // DYNAMIC REPORTING HIERARCHY
  // ==========================================

  readonly hierarchy = computed(() => {

    const rows: {
      member: PartnerMember;
      depth: number;
    }[] = [];

    const visited = new Set<string>();

    const walk = (parentId: string, depth: number) => {

      for (const member of this.members().filter(
        m => m.managerId === parentId
      )) {

        if (visited.has(member.id)) {
          continue;
        }

        visited.add(member.id);

        rows.push({ member, depth });

        walk(member.id, depth + 1);
      }
    };

    walk(this.team()?.actorId ?? '', 0);

    return rows;

  });

  readonly previewMember = computed(() =>

    this.members().find(
      m => m.id === this.previewMemberId()
    ) ?? null

  );


  // ==========================================
  // MANAGEMENT PERMISSION VALIDATION
  // ==========================================

  canManage(permission: ManagementPermission): boolean {

    const context = this.team();

    return !!context &&
      (
        context.isOwner ||
        context.capabilities.includes(permission)
      );

  }


  // ==========================================
  // LOAD PARTNER TEAM
  // ==========================================

  private async loadTeam(
    partnerId: string | undefined,
    actorId: string,
    generation: number
  ) {

    if (!partnerId) {

      this.team.set(null);

      return;

    }

    // LIVE BACKEND API

    if (PARTNER_TEAM_API_READY) {

      const context = await this.api.get<TeamWorkspace>(
        '/partner/team/workspace/'
      );

      if (generation !== this.generation) {
        return;
      }

      if (
        context.partnerId !== partnerId ||
        context.actorId !== actorId
      ) {
        throw new Error('Invalid partner team context.');
      }

      this.team.set(context);

      return;

    }

    // FRONTEND PREVIEW ONLY

    if (
      this.team()?.partnerId === partnerId &&
      this.team()?.actorId === actorId
    ) {
      return;
    }

    this.team.set({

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

    });

  }


  // ==========================================
  // DISPLAY HELPERS
  // ==========================================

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
      r => r.id === id
    )?.name ?? 'Unknown role';

  }

  managerName(id: string) {

    return id === this.team()?.actorId
      ? this.userName()
      : this.members().find(
          m => m.id === id
        )?.fullName ?? 'Unavailable';

  }

  clientName(id: string) {

    return this.organizations().find(
      o => o.id === id
    )?.name ?? 'Unavailable client';

  }

  engineName(code: string) {

    return PARTNER_ENGINE_CATALOG.find(
      e => e.code === code
    )?.name ?? code;

  }

  managementLabel(code: ManagementPermission) {

    return MANAGEMENT_PERMISSIONS.find(
      p => p.code === code
    )?.label ?? code;

  }

  isDraftEngineAllowed(id: string, engine: string): boolean {

    return this.allowedEngines(id).some(
      e => e.engine === engine
    );

  }

  removeDraftEngine(grant: ClientGrant, engine: string) {

    grant.engines = grant.engines.filter(
      e => e.engine !== engine
    );

  }


  // ==========================================
  // CURRENT ACTOR ENGINE ACCESS
  // ==========================================

  private actorGrants(): ClientGrant[] {

    const context = this.team();

    if (!context) {
      return [];
    }

    if (PARTNER_TEAM_API_READY || !context.isOwner) {

      return context.actorGrants;

    }

    // Existing platform-assigned partner engine access.
    // This is used only for the owner preview.

    return this.organizations()
      .filter(o => o.status === 'Active')
      .map(o => ({

        organizationId: o.id,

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

    if (!this.canDelegate()) {
      return [];
    }

    return this.team()?.delegableCapabilities ?? [];

  }


  // ==========================================
  // HIERARCHICAL MANAGEMENT PERMISSIONS
  // ==========================================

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

    const next = new Set(seen).add(member.id);

    const declared = this.roles().find(
      r => r.id === member.roleId
    )?.permissions ?? [];

    const parent = this.members().find(
      m => m.id === member.managerId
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
      ? declared.filter(p => allowed.includes(p))
      : [];

  }


  // ==========================================
  // CLIENT-WISE ENGINE PERMISSION VALIDATION
  // ==========================================

  private intersectGrants(
    requested: ClientGrant[],
    ceiling: ClientGrant[]
  ): ClientGrant[] {

    return requested.flatMap(grant => {

      const allowed = ceiling.find(c =>
        c.organizationId === grant.organizationId &&
        c.delegateClient
      );

      if (!allowed) {
        return [];
      }

      return [{

        organizationId: grant.organizationId,

        delegateClient:
          grant.delegateClient && allowed.delegateClient,

        engines: grant.engines.flatMap(engine => {

          const upper = allowed.engines.find(
            e => e.engine === engine.engine
          );

          if (!upper) {
            return [];
          }

          const actions = engine.actions.filter(
            a => upper.delegableActions.includes(a)
          );

          if (!actions.includes('view')) {
            return [];
          }

          let delegableActions =
            engine.delegableActions.filter(a =>
              actions.includes(a) &&
              upper.delegableActions.includes(a)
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

    const next = new Set(seen).add(member.id);

    const parent = this.members().find(
      m => m.id === member.managerId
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
    ).filter(g =>

      this.organizations().some(o =>
        o.id === g.organizationId &&
        o.status === 'Active'
      )

    );

    return this.effectiveCapabilities(member)
      .includes('delegate_permissions')

      ? grants

      : grants.map(g => ({

          ...g,

          delegateClient: false,

          engines: g.engines.map(e => ({
            ...e,
            delegableActions: []
          }))

        }));

  }


  // ==========================================
  // REPORTING MANAGER VALIDATION
  // ==========================================

  private descendants(id: string): Set<string> {

    const found = new Set<string>([id]);

    let changed = true;

    while (changed) {

      changed = false;

      for (const m of this.members()) {

        if (
          found.has(m.managerId) &&
          !found.has(m.id)
        ) {

          found.add(m.id);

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

  managerOptions(): { id: string; name: string }[] {

    const blocked = this.memberEditId()
      ? this.descendants(this.memberEditId()!)
      : new Set<string>();

    const actorId = this.team()?.actorId;

    if (!actorId || !this.canDelegate()) {
      return [];
    }

    return [

      {
        id: actorId,
        name: this.userName() + ' (you)'
      },

      ...this.members().filter(m =>

        m.status === 'Active' &&

        m.id !== actorId &&

        !blocked.has(m.id) &&

        this.effectiveCapabilities(m)
          .includes('manage_users') &&

        this.effectiveCapabilities(m)
          .includes('delegate_permissions') &&

        (
          this.isOwner() ||
          this.descendants(actorId).has(m.id)
        )

      ).map(m => ({
        id: m.id,
        name: m.fullName
      }))

    ];

  }

  private managerCapabilities(): ManagementPermission[] {

    const allowed = this.actorDelegableCapabilities();

    if (
      this.memberDraft.managerId === this.team()?.actorId
    ) {
      return allowed;
    }

    const manager = this.members().find(
      m => m.id === this.memberDraft.managerId
    );

    return manager
      ? this.effectiveCapabilities(manager)
          .filter(p => allowed.includes(p))
      : [];

  }

  assignableRoles(): PartnerRole[] {

    const allowed = this.managerCapabilities();

    return this.roles().filter(r =>

      r.permissions.every(
        p => allowed.includes(p)
      )

    );

  }

  private managerGrants(): ClientGrant[] {

    if (!this.canDelegate()) {
      return [];
    }

    const actor = this.actorGrants();

    if (
      this.memberDraft.managerId === this.team()?.actorId
    ) {

      return actor.filter(g => g.delegateClient);

    }

    const manager = this.members().find(
      m => m.id === this.memberDraft.managerId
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
    ).filter(g => g.delegateClient);

  }


  // ==========================================
  // AVAILABLE CLIENTS AND ENGINES
  // ==========================================

  availableClients(): Organization[] {

    return this.organizations().filter(o =>

      o.status === 'Active' &&

      this.managerGrants().some(
        g => g.organizationId === o.id
      ) &&

      !this.memberDraft.grants.some(
        g => g.organizationId === o.id
      )

    );

  }

  allowedEngines(id: string): EngineGrant[] {

    return (
      this.managerGrants().find(
        g => g.organizationId === id
      )?.engines ?? []
    ).filter(e =>

      e.delegableActions.includes('view')

    );

  }

  engineGrant(
    client: ClientGrant,
    engine: string
  ): EngineGrant | undefined {

    return client.engines.find(
      e => e.engine === engine
    );

  }

  draftCanDelegate(): boolean {

    return this.roles().find(
      r => r.id === this.memberDraft.roleId
    )?.permissions.includes('delegate_permissions')
      === true;

  }


  // ==========================================
  // MEMBER FORM CHANGES
  // ==========================================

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

      for (const g of this.memberDraft.grants) {

        g.delegateClient = false;

        for (const e of g.engines) {
          e.delegableActions = [];
        }

      }

    }

  }

  addGrantClient() {

    const id = this.grantClientId();

    if (!this.availableClients().some(o => o.id === id)) {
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
        g => g.organizationId !== id
      );

  }

  toggleClientDelegation(
    grant: ClientGrant,
    checked: boolean
  ) {

    grant.delegateClient =
      checked && this.draftCanDelegate();

    if (!grant.delegateClient) {

      for (const e of grant.engines) {
        e.delegableActions = [];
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
        .some(e => e.engine === engine)
    ) {
      return;
    }

    grant.engines = grant.engines.filter(
      e => e.engine !== engine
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

    const e = this.engineGrant(grant, engine);

    const ceiling = this.allowedEngines(
      grant.organizationId
    ).find(a => a.engine === engine);

    if (
      !e ||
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
        !e.actions.includes(action)
      ) {
        return;
      }

      if (checked) {

        e.delegableActions = [
          ...new Set([
            ...e.delegableActions,
            'view',
            action
          ])
        ];

      } else {

        e.delegableActions =
          action === 'view'
            ? []
            : e.delegableActions.filter(a => a !== action);

      }

    } else {

      if (action === 'view') {
        return;
      }

      e.actions = checked

        ? [...new Set([...e.actions, action])]

        : e.actions.filter(a => a !== action);

      e.delegableActions =
        e.delegableActions.filter(
          a => e.actions.includes(a)
        );

    }

  }


  // ==========================================
  // OPEN / CLOSE PARTNER USER FORM
  // ==========================================

  openMember(member?: PartnerMember) {

    if (
      !this.canManageUsers() ||
      !this.canDelegate() ||
      this.loading() ||
      this.teamBusy()
    ) {
      return;
    }

    if (member && !this.canEditMember(member)) {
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


  // ==========================================
  // SAVE PARTNER USER VALIDATION
  // ==========================================

  private validateMember(): string {

    const draft = this.memberDraft;

    if (!this.memberEditId() || this.memberPassword || this.memberConfirmPassword) {
      if (!this.memberPassword || this.memberPassword !== this.memberConfirmPassword) {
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
        m => m.id === draft.managerId
      )
    ) {
      return 'Select an authorized reporting manager.';
    }

    if (
      !this.assignableRoles().some(
        r => r.id === draft.roleId
      )
    ) {
      return 'Select a role the reporting manager may delegate.';
    }

    if (
      draft.email.trim().toLowerCase() ===
      this.auth.currentUser()?.email?.toLowerCase() ||

      this.members().some(m =>

        m.id !== this.memberEditId() &&

        m.email.toLowerCase() ===
        draft.email.trim().toLowerCase()

      )
    ) {
      return 'This email is already in the partner team.';
    }

    const ceiling = this.managerGrants();

    const unique = new Set<string>();

    for (const grant of draft.grants) {

      const allowed = ceiling.find(c =>

        c.organizationId === grant.organizationId &&
        c.delegateClient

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
          e => e.engine === engine.engine
        );

        if (
          engines.has(engine.engine) ||
          !upper ||
          !engine.actions.includes('view') ||
          engine.actions.some(
            a => !upper.delegableActions.includes(a)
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

            engine.delegableActions.some(a =>

              !engine.actions.includes(a) ||

              !upper.delegableActions.includes(a)

            )
          )
        ) {
          return 'Invalid delegated engine actions.';
        }

      }

    }

    return '';

  }


  // ==========================================
  // CREATE / UPDATE PARTNER USER
  // ==========================================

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
      m => m.id === this.memberEditId()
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

      fullName: this.memberDraft.fullName.trim(),

      email: this.memberDraft.email.trim().toLowerCase(),

      designation: this.memberDraft.designation.trim()

    });

    this.teamBusy.set(true);
    this.teamError.set('');

    try {

      // BACKEND API INTEGRATION

      if (PARTNER_TEAM_API_READY) {

        const next = editing

          ? await this.api.patch<TeamWorkspace>(

              '/partner/team/members/' +
              encodeURIComponent(editing.id) + '/',

              {...payload, password: this.memberPassword, confirmPassword: this.memberConfirmPassword}

            )

          : await this.api.post<TeamWorkspace>(

              '/partner/team/members/',

              {...payload, password: this.memberPassword, confirmPassword: this.memberConfirmPassword}

            );

        this.applyTeamResponse(next);

      } else {

        // FRONTEND PREVIEW

        const row: PartnerMember = {

          id: editing?.id ?? uid(),

          ...payload

        };

        this.team.update(t =>

          t

            ? {

                ...t,

                members: editing

                  ? t.members.map(m =>
                      m.id === row.id ? row : m
                    )

                  : [...t.members, row]

              }

            : t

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

  private applyTeamResponse(next: TeamWorkspace) {

    const old = this.team();

    if (
      !old ||
      next.partnerId !== old.partnerId ||
      next.actorId !== old.actorId
    ) {

      throw new Error('Invalid team response.');

    }

    this.team.set(next);

  }


  // ==========================================
  // ROLE MANAGEMENT
  // ==========================================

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
          p => p !== code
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

    const name = this.roleDraft.name.trim();

    if (

      !name ||

      this.roles().some(r =>

        r.id !== this.roleEditId() &&

        r.name.toLowerCase() === name.toLowerCase()

      )

    ) {

      this.teamError.set('Enter a unique role name.');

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

        this.applyTeamResponse(next);

      } else {

        const row = {

          id: id ?? uid(),

          ...payload

        };

        this.team.update(t =>

          t

            ? {

                ...t,

                roles: id

                  ? t.roles.map(r =>
                      r.id === id ? row : r
                    )

                  : [...t.roles, row]

              }

            : t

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


  // ==========================================
  // INITIALIZATION AND EXISTING DASHBOARD
  // ==========================================

  goToUserDashboard() {
    void this.router.navigate(['/partner/user-dashboard']);
  }

  async ngOnInit() {

    const section = this.route.snapshot.data['section'];
    if (section === 'team' || section === 'organizations') this.menu.set(section);
    await this.load();

  }

  async load() {

    const generation = ++this.generation;

    this.loading.set(true);
    this.error.set('');
    this.access.set({});

    try {

      const session = await this.auth.refreshSession();

      if (
        !session.authenticated ||
        session.scope !== 'partner'
      ) {

        await this.router.navigate(['/admin/login']);

        return;

      }

      await this.loadTeam(
        session.partnerId,
        session.user?.id ?? '',
        generation
      );

      if (generation !== this.generation) {
        return;
      }

      const [access, organizations] =
        await Promise.all([

          this.accessService.mine(true),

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

              )

        ]);

      if (generation !== this.generation) {
        return;
      }

      this.access.set(access);

      const context = this.team();

      this.organizations.set(

        context && !context.isOwner

          ? organizations.filter(o =>
              context.actorGrants.some(
                g => g.organizationId === o.id
              )
            )

          : organizations

      );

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

      await this.loadStats(generation);

    } catch (e) {

      if (generation === this.generation) {

        this.access.set({});
        this.organizations.set([]);

        if (PARTNER_TEAM_API_READY) {
          this.team.set(null);
        }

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

    }

  }


  // ==========================================
  // DASHBOARD STATISTICS
  // ==========================================

  private async loadStats(
    generation = this.generation
  ) {

    this.formCount.set(null);
    this.publishedCount.set(null);

    if (
      !this.selected() ||
      !this.tools().some(e => e.code === 'form_builder')
    ) {
      return;
    }

    try {

      const rows = await this.forms.list();

      if (generation !== this.generation) {
        return;
      }

      this.formCount.set(
        rows.filter(f => !f.isArchived).length
      );

      this.publishedCount.set(
        rows.filter(f => f.isPublished).length
      );

    } catch (e) {

      if (generation === this.generation) {

        this.error.set(

          this.forms.errorMessage(
            e,
            'Unable to load form statistics.'
          )

        );

      }

    }

  }


  // ==========================================
  // CUSTOMER SELECTION
  // ==========================================

  selectById(id: string) {

    void this.selectClient(

      this.organizations().find(
        o => o.id === id
      ) ?? null

    );

  }

  async selectClient(o: Organization | null) {

    if (

      this.busy() ||

      this.loading() ||

      !this.independent() ||

      (
        o &&

        (
          o.status !== 'Active' ||

          !this.organizations().some(
            c => c.id === o.id
          )
        )
      )

    ) {
      return;
    }

    this.busy.set(true);
    this.error.set('');
    this.feedback.set('');

    try {

      await this.auth.selectPartnerClient(
        o?.id ?? null
      );

      this.accessService.invalidateAccess();

      await this.load();

      if (o) {

        this.feedback.set(
          'Selected ' + o.name + '.'
        );

      }

    } catch (e) {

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


  // ==========================================
  // OPEN ENGINE
  // ==========================================

  openEngine(route: string) {

    if (

      !this.busy() &&

      !this.loading() &&

      this.selected()?.status === 'Active' &&

      this.tools().some(e => e.route === route)

    ) {

      void this.router.navigateByUrl(route);

    }

  }


  // ==========================================
  // ORGANIZATION MANAGEMENT
  // ==========================================

  openCreate() {

    if (!this.isOwner()) return;
    if (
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

  openEdit(o: Organization) {

    if (
      !this.canManageOrganizations() ||
      this.busy() ||
      this.loading()
    ) {
      return;
    }

    this.draft = {

      ...blank(),

      organizationName: o.name,

      workspace: o.workspace

    };

    this.status = o.status;

    this.editingId.set(o.id);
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

  async save() {

    if (

      this.busy() ||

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

      this.error.set('Passwords do not match.');

      return;

    }

    this.busy.set(true);

    const creating = this.modal() === 'create';
    if (creating && !this.isOwner()) { this.busy.set(false); return; }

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

      await this.load();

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


  // ==========================================
  // LOGOUT
  // ==========================================

  async logout() {

    if (this.busy() || this.teamBusy()) {
      return;
    }

    this.generation++;

    this.team.set(null);
    this.previewMemberId.set(null);

    this.busy.set(true);

    try {

      await this.auth.logout();

      this.accessService.invalidateAccess();

      await this.router.navigate(['/admin/login']);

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
