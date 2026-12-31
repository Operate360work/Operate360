import { EngineAccessService, EngineAccess, ENGINE_CODES } from '../../../../../core/services/engine-access.service';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { UserService } from '../../../../../core/services/user.service';
import { OrganizationService } from '../../../../../core/services/organization.service';
import { ApiService } from '../../../../../core/services/api.service';
import type { ManagedUser, UserInput, UserRole } from '../../../../../core/models/users.model';
import type { Organization } from '../../../../../core/models/organizations.model';

@Component({ selector: 'app-user-management', imports: [ReactiveFormsModule, DatePipe], templateUrl: './user-management.html' })
export class UserManagement implements OnInit {
  private readonly service = inject(UserService);
  private readonly orgService = inject(OrganizationService);
  private readonly api = inject(ApiService);
  private readonly fb = inject(FormBuilder);
  readonly users = signal<ManagedUser[]>([]);
  readonly organizations = signal<Organization[]>([]);
  readonly search = signal('');
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly mode = signal<'list' | 'create' | 'edit' | 'view' | 'delete' | 'access'>('list');
  readonly selected = signal<ManagedUser | null>(null);
  readonly status = signal('all');
  readonly page = signal(1);
  readonly pageSize = 5;
  readonly filtered = computed(() => this.users().filter(u =>
    `${u.full_name} ${u.email} ${u.memberships.map(m => `${m.organization} ${m.role}`).join(' ')}`.toLowerCase().includes(this.search().trim().toLowerCase()) &&
    (this.status() === 'all' || u.is_active === (this.status() === 'active'))));
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.filtered().length / this.pageSize)));
  readonly currentPage = computed(() => Math.min(this.page(), this.totalPages()));
  readonly start = computed(() => (this.currentPage() - 1) * this.pageSize);
  readonly end = computed(() => Math.min(this.start() + this.pageSize, this.filtered().length));
  readonly pageUsers = computed(() => this.filtered().slice(this.start(), this.end()));
  clearFilters() { this.search.set(''); this.status.set('all'); this.page.set(1); }
  openDelete(user: ManagedUser) { this.selected.set(user); this.error.set(''); this.mode.set('delete'); }

  private engineService = inject(EngineAccessService);
  readonly engines = ENGINE_CODES;
  readonly dataModelPermissions = ['view','create','edit','delete','export','publish','view_records','create_records','edit_records','delete_records','import_records','export_records'];
  readonly viewPermissions = ['view','create','edit','delete','archive','publish'];
  readonly permissions = ['view','create','edit','delete','export','publish'];
  readonly access = signal<EngineAccess>({});
  readonly accessOrg = signal('');
  async openAccess(user: ManagedUser) {
    this.selected.set(user); this.mode.set('access');
    await this.loadAccess(user.memberships[0]?.organization_id || '');
  }
  async loadAccess(org: string) {
    this.accessOrg.set(org); this.access.set({}); this.error.set(''); this.saving.set(true);
    try { this.access.set(await this.engineService.get(this.selected()!.id, org)); }
    catch(e) { this.error.set(this.api.getErrorMessage(e)); }
    finally { this.saving.set(false); }
  }
  toggleEngine(code:string, checked:boolean) {
    const next = {...this.access()}; if(checked) next[code] = ['form_builder','data_model_designer','view_builder','rule_engine','workflow_designer'].includes(code) ? ['view'] : []; else delete next[code]; this.access.set(next);
  }
  togglePermission(code:string, checked:boolean, engine = 'form_builder') {
    const current = this.access()[engine] || [];
    this.access.set({...this.access(), [engine]: checked ? [...new Set([...current,code])] : current.filter(p=>p!==code)});
  }
  async saveAccess() {
    if(this.saving() || this.error() || !this.accessOrg()) return;
    this.saving.set(true);
    try { await this.engineService.save(this.selected()!.id,this.accessOrg(),this.access()); this.mode.set('list'); this.selected.set(null); }
    catch(e) { this.error.set(this.api.getErrorMessage(e)); }
    finally { this.saving.set(false); }
  }
  readonly active = computed(() => this.users().filter(u => u.is_active).length);
  readonly form = this.fb.nonNullable.group({
    full_name: ['', [Validators.required, Validators.maxLength(150)]],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    password: ['', Validators.maxLength(128)], confirmPassword: [''],
    organization_id: [''], role: ['Employee' as UserRole], is_active: [true]
  });
  ngOnInit() { void this.load(); }
  async load() {
    this.loading.set(true); this.error.set('');
    try {
      const [users, organizations] = await Promise.all([this.service.list(), this.orgService.getOrganizations()]);
      this.users.set(users); this.organizations.set(organizations.filter(o => o.status === 'Active'));
    } catch (e) { this.error.set(this.api.getErrorMessage(e)); }
    finally { this.loading.set(false); }
  }
  open(mode: 'create' | 'edit' | 'view', user: ManagedUser | null = null) {
    this.selected.set(user); this.error.set('');
    this.form.reset({full_name: user?.full_name ?? '', email: user?.email ?? '', password: '', confirmPassword: '', organization_id: user?.memberships[0]?.organization_id ?? '', role: user?.memberships[0]?.role ?? 'Employee', is_active: user?.is_active ?? true});
    this.mode.set(mode);
  }
  close() { if (!this.saving()) { this.mode.set('list'); this.selected.set(null); this.form.reset(); this.error.set(''); } }
  async save() {
    if (this.saving() || this.form.invalid) { this.form.markAllAsTouched(); return; }
    const v = this.form.getRawValue(); const user = this.selected();
    if (!user && (!v.password || !v.organization_id)) { this.error.set('Password and organization are required.'); return; }
    if (v.password !== v.confirmPassword) { this.error.set('Passwords do not match.'); return; }
    const data: UserInput = {full_name: v.full_name, email: v.email, is_active: v.is_active};
    if (v.password) data.password = v.password;
    if (!user || (user.memberships.length === 1 && v.organization_id !== user.memberships[0].organization_id)) data.organization_id = v.organization_id;
    if (!user || (user.memberships.length === 1 && v.role !== user.memberships[0].role)) data.role = v.role;
    this.saving.set(true); this.error.set('');
    try {
      if (user) await this.service.update(user.id, data); else await this.service.create(data);
      this.mode.set('list'); this.selected.set(null); this.form.reset(); await this.load();
    } catch (e) { this.error.set(this.api.getErrorMessage(e)); }
    finally { this.saving.set(false); }
  }
  async remove(user: ManagedUser) {
    if (this.saving() || this.mode() !== 'delete') return;
    this.saving.set(true); this.error.set('');
    try { await this.service.remove(user.id); this.mode.set('list'); this.selected.set(null); await this.load(); }
    catch (e) { this.error.set(this.api.getErrorMessage(e)); }
    finally { this.saving.set(false); }
  }
}
