import { Injectable, computed, inject, signal } from '@angular/core';
import { ENGINE_CODES, PARTNER_ENGINE_CATALOG } from './engine-access.service';
import { PartnerService } from './partner.service';

export interface PlatformRole { id: string; name: string; description: string; permissions: string[]; protected: boolean; }
export interface PlatformUser { id: string; name: string; email: string; roleId: string; active: boolean; invitationPreparedAt: string | null; }
export interface EngineCatalogItem { code: string; name: string; available: boolean; }
export interface SubscriptionPlan { id: string; name: string; description: string; maxOrganizations: number; storageGb: number; engineCodes: string[]; active: boolean; }
export interface PartnerSubscription { partnerId: string; planId: string; startDate: string; endDate: string; cancelled: boolean; }
export interface PreviewInvitation { email: string; preparedAt: string; count: number; }
export interface AuditEntry { id: string; at: string; actor: string; module: string; action: string; resource: string; partnerId?: string; before: unknown; after: unknown; }
export interface PlatformConfig { platformName: string; supportEmail: string; maintenanceMode: boolean; sessionTimeoutMinutes: number; }
export const PERMISSION_GROUPS = [
  { label: 'Dashboard', key: 'dashboard', actions: ['view'] },
  { label: 'Partners', key: 'partners', actions: ['view','create','edit','archive','restore','invite'] },
  { label: 'Engine access', key: 'engine_access', actions: ['view','assign','revoke'] },
  { label: 'Platform users', key: 'platform_users', actions: ['view','create','edit','deactivate','invite'] },
  { label: 'Roles', key: 'roles', actions: ['view','create','edit','delete'] },
  { label: 'Subscriptions', key: 'subscriptions', actions: ['view','create','edit','assign','cancel'] },
  { label: 'Platform settings', key: 'settings', actions: ['view','modify'] },
  { label: 'Audit logs', key: 'audit', actions: ['view','export'] }
];
export const ALL_ADMIN_PERMISSIONS = PERMISSION_GROUPS.flatMap(g => g.actions.map(a => g.key + '.' + a));
const ENGINE_NAMES: Record<string,string> = {
  data_model_designer:'Data Model Designer', view_builder:'View Builder', form_builder:'Form Builder', application_builder:'Application Builder',
  dashboard_builder:'Dashboard Builder', report_builder:'Report Builder', workflow_designer:'Workflow Designer',
  rule_engine:'Rule Engine', access_management:'Access Management'
};
const defaultRoles = (): PlatformRole[] => [
  { id:'super-admin', name:'Super Admin', description:'Protected platform role', permissions:[...ALL_ADMIN_PERMISSIONS], protected:true },
  { id:'viewer', name:'Viewer', description:'Read-only preview role', permissions:ALL_ADMIN_PERMISSIONS.filter(p=>p.endsWith('.view')), protected:false }
];
const defaultCatalog = (): EngineCatalogItem[] => ENGINE_CODES.map(code => ({code, name:ENGINE_NAMES[code] ?? code, available:PARTNER_ENGINE_CATALOG.some(e=>e.code===code && e.implemented)}));
const defaultConfig = (): PlatformConfig => ({platformName:'Operate360', supportEmail:'', maintenanceMode:false, sessionTimeoutMinutes:60});
const today = () => new Date().toISOString().slice(0,10);
const snapshot = (value: unknown): unknown => value == null ? null : JSON.parse(JSON.stringify(value));

/** Shared, in-memory mock state. Never use this for real authorization, invitations, billing or compliance logs. */
@Injectable({providedIn:'root'})
export class AdminPreviewService {
  private readonly partnerService = inject(PartnerService);
  private actor = 'Administrator';
  private readonly _roles = signal<PlatformRole[]>(defaultRoles());
  private readonly _users = signal<PlatformUser[]>([]);
  private readonly _catalog = signal<EngineCatalogItem[]>(defaultCatalog());
  private readonly _grants = signal<Record<string,string[]>>({});
  private readonly _invitations = signal<Record<string,PreviewInvitation>>({});
  private readonly _plans = signal<SubscriptionPlan[]>([]);
  private readonly _subscriptions = signal<PartnerSubscription[]>([]);
  private readonly _audit = signal<AuditEntry[]>([]);
  private readonly _config = signal<PlatformConfig>(defaultConfig());

  readonly roles = this._roles.asReadonly();
  readonly users = this._users.asReadonly();
  readonly catalog = this._catalog.asReadonly();
  readonly grants = this._grants.asReadonly();
  readonly invitations = this._invitations.asReadonly();
  readonly plans = this._plans.asReadonly();
  readonly subscriptions = this._subscriptions.asReadonly();
  readonly audit = this._audit.asReadonly();
  readonly config = this._config.asReadonly();
  readonly availableEngines = computed(() => this.catalog().filter(e => e.available).length);

  setActor(name: string): void { this.actor = name.trim() || 'Administrator'; }
  record(module: string, action: string, resource: string, before: unknown = null, after: unknown = null, partnerId?: string): void {
    this._audit.update(items => [{id:crypto.randomUUID(), at:new Date().toISOString(), actor:this.actor, module, action, resource, partnerId, before:snapshot(before), after:snapshot(after)}, ...items]);
  }
  private partner(id: string) {
    const p = this.partnerService.allPartners().find(x=>x.id===id);
    if (!p || p.status === 'Archived') throw new Error('Select a non-archived partner.');
    return p;
  }
  saveGrants(partnerId: string, codes: string[]): void {
    const partner = this.partner(partnerId);
    const before = this.grants()[partnerId] ?? [];
    const catalog = this.catalog();
    const next = [...new Set(codes)];
    if (next.some(code => !catalog.some(e => e.code===code && (e.available || before.includes(code))))) throw new Error('An unavailable or unknown engine cannot be newly assigned.');
    this._grants.update(g=>({...g,[partnerId]:next}));
    this.record('Partners','Engine access updated',partner.name,before,next,partnerId);
  }
  effectiveEngines(partnerId: string): string[] {
    const partner = this.partnerService.allPartners().find(p=>p.id===partnerId);
    if (partner?.status !== 'Active') return [];
    const subscription = this.subscriptions().find(s=>s.partnerId===partnerId);
    const plan = subscription ? this.plans().find(p=>p.id===subscription.planId) : null;
    if (subscription && (this.subscriptionStatus(subscription)!=='Active' || !plan)) return [];
    return (this.grants()[partnerId] ?? []).filter(code=>this.catalog().some(e=>e.code===code && e.available) && (!plan || plan.engineCodes.includes(code)));
  }
  preparePartnerInvitation(partnerId: string): void {
    const p = this.partner(partnerId);
    if (p.status === 'Suspended') throw new Error('Activate the partner before preparing an invitation.');
    const old = this.invitations()[partnerId];
    const next = {email:p.email, preparedAt:new Date().toISOString(), count:(old?.count ?? 0)+1};
    this._invitations.update(i=>({...i,[partnerId]:next}));
    this.record('Partners','Owner invitation prepared (preview)',p.name,old,next,partnerId);
  }
  saveRole(data: Omit<PlatformRole,'id'|'protected'>, id?: string): void {
    const name = data.name.trim();
    const current = id ? this.roles().find(r=>r.id===id) : undefined;
    if (id && !current) throw new Error('Role not found.');
    if (current?.protected) throw new Error('The Super Admin role is protected.');
    if (!name || this.roles().some(r=>r.id!==id && r.name.toLowerCase()===name.toLowerCase())) throw new Error('Enter a unique role name.');
    if (data.permissions.some(p=>!ALL_ADMIN_PERMISSIONS.includes(p))) throw new Error('Unknown permission.');
    const next: PlatformRole = {...data, name, permissions:[...new Set(data.permissions)], id:id??crypto.randomUUID(), protected:false};
    this._roles.update(items=>id ? items.map(r=>r.id===id?next:r) : [...items,next]);
    this.record('Roles',id?'Role updated':'Role created',name,current,next);
  }
  deleteRole(id: string): void {
    const role = this.roles().find(r=>r.id===id);
    if (!role || role.protected) throw new Error('This role cannot be deleted.');
    if (this.users().some(u=>u.roleId===id)) throw new Error('Reassign all users before deleting this role.');
    this._roles.update(items=>items.filter(r=>r.id!==id));
    this.record('Roles','Role deleted',role.name,role);
  }
  saveUser(data: Pick<PlatformUser,'name'|'email'|'roleId'|'active'>, id?: string): void {
    const current = id ? this.users().find(u=>u.id===id) : undefined;
    if (id && !current) throw new Error('User not found.');
    const name=data.name.trim(), email=data.email.trim().toLowerCase();
    if (!name || !email || !this.roles().some(r=>r.id===data.roleId)) throw new Error('Name, email and valid role are required.');
    if (this.users().some(u=>u.id!==id && u.email.toLowerCase()===email)) throw new Error('Email already exists.');
    const updated: PlatformUser = {...data, name, email, id:id??crypto.randomUUID(), invitationPreparedAt:current && current.email===email ? current.invitationPreparedAt : null};
    this._users.update(items=>id ? items.map(u=>u.id===id?updated:u) : [...items,updated]);
    this.record('Platform users',id?'User updated':'User created',name,current,updated);
  }
  prepareUserInvitation(id: string): void {
    const user = this.users().find(u=>u.id===id);
    if (!user?.active) throw new Error('An active preview user is required.');
    const updated={...user, invitationPreparedAt:new Date().toISOString()};
    this._users.update(items=>items.map(u=>u.id===id?updated:u));
    this.record('Platform users','Invitation prepared (preview)',user.name,user,updated);
  }
  setEngineAvailability(code: string, available: boolean): void {
    const engine=this.catalog().find(e=>e.code===code);
    if (!engine) throw new Error('Unknown engine.');
    if (available && !PARTNER_ENGINE_CATALOG.some(e=>e.code===code&&e.implemented)) throw new Error('This engine is coming soon.');
    const next={...engine,available};
    this._catalog.update(items=>items.map(e=>e.code===code?next:e));
    this.record('Platform settings','Engine availability updated',engine.name,engine,next);
  }
  saveConfig(data: PlatformConfig): void {
    if (!data.platformName.trim() || !Number.isInteger(data.sessionTimeoutMinutes) || data.sessionTimeoutMinutes<5 || data.sessionTimeoutMinutes>1440) throw new Error('Enter a name and timeout from 5 to 1440 minutes.');
    const old=this.config(), next={...data,platformName:data.platformName.trim(),supportEmail:data.supportEmail.trim()};
    this._config.set(next);
    this.record('Platform settings','Settings updated','Platform',old,next);
  }
  savePlan(data: Omit<SubscriptionPlan,'id'>, id?: string): void {
    const current=id?this.plans().find(p=>p.id===id):undefined;
    if (id&&!current) throw new Error('Plan not found.');
    const name=data.name.trim();
    if (!name || this.plans().some(p=>p.id!==id&&p.name.toLowerCase()===name.toLowerCase())) throw new Error('Enter a unique plan name.');
    if (!Number.isInteger(data.maxOrganizations)||data.maxOrganizations<1||!Number.isFinite(data.storageGb)||data.storageGb<=0) throw new Error('Enter valid positive limits.');
    if (data.engineCodes.some(code=>!this.catalog().some(e=>e.code===code))) throw new Error('Unknown engine.');
    const next:SubscriptionPlan={...data,name,id:id??crypto.randomUUID(),engineCodes:[...new Set(data.engineCodes)]};
    this._plans.update(items=>id?items.map(p=>p.id===id?next:p):[...items,next]);
    this.record('Subscriptions',id?'Plan updated':'Plan created',name,current,next);
  }
  subscriptionStatus(s: PartnerSubscription): 'Cancelled'|'Scheduled'|'Expired'|'Active' {
    if(s.cancelled)return 'Cancelled';
    const date=today();
    return date<s.startDate?'Scheduled':date>s.endDate?'Expired':'Active';
  }
  assignSubscription(data: Omit<PartnerSubscription,'cancelled'>): void {
    const partner=this.partner(data.partnerId);
    const plan=this.plans().find(p=>p.id===data.planId);
    if(!plan?.active) throw new Error('Select an available plan.');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(data.startDate)||!/^\d{4}-\d{2}-\d{2}$/.test(data.endDate)||data.endDate<data.startDate) throw new Error('Enter a valid date range.');
    const old=this.subscriptions().find(s=>s.partnerId===data.partnerId);
    const next={...data,cancelled:false};
    this._subscriptions.update(items=>[...items.filter(s=>s.partnerId!==data.partnerId),next]);
    this.record('Subscriptions','Subscription assigned or renewed',partner.name,old,next,partner.id);
  }
  cancelSubscription(partnerId:string): void {
    const old=this.subscriptions().find(s=>s.partnerId===partnerId);
    if(!old||old.cancelled)throw new Error('No current subscription.');
    const next={...old,cancelled:true};
    this._subscriptions.update(items=>items.map(s=>s.partnerId===partnerId?next:s));
    this.record('Subscriptions','Subscription cancelled',this.partnerService.allPartners().find(p=>p.id===partnerId)?.name??partnerId,old,next,partnerId);
  }
  resetPreview():void {
    this._roles.set(defaultRoles()); this._users.set([]); this._catalog.set(defaultCatalog()); this._grants.set({});
    this._invitations.set({}); this._plans.set([]); this._subscriptions.set([]); this._audit.set([]); this._config.set(defaultConfig()); this.actor='Administrator';
  }
}
