import { Injectable, inject, signal, computed } from '@angular/core';
import { AuthService } from './auth.service';
import { EngineAccessService } from './engine-access.service';
import { DataModelService } from './data-models.service';
import { FormRepositoryService, type FormRecord } from './form-repository.service';
import { ViewPreviewRepository } from './view-preview-repository.service';
import { publishedVersion, modelFields } from './engine-binding.service';
import type { FormSchema } from '../models/dynamic-form-schema.model';
import type { FieldInfo } from '../models/automation-schema.model';
@Injectable()
export class AutomationResourcesService {
    private auth = inject(AuthService);
    private access = inject(EngineAccessService);
    private data = inject(DataModelService);
    private formsRepo = inject(FormRepositoryService);
    private viewsRepo = inject(ViewPreviewRepository);
    private session = this.auth.session();
    readonly models = computed(() => this.auth.session() === this.session && this.access.hasPermission('data_model_designer', 'view') ? this.data.models().filter(m => !m.archived && m.versions.length) : []);
    readonly active = computed(() => this.auth.session() === this.session && !!this.session?.authenticated && this.session.organization?.status === 'Active');
    private readonly formState = signal<FormRecord[]>([]);
    readonly forms = computed(() => this.active() && this.access.hasPermission('form_builder', 'view') ? this.formState() : []);
    readonly views = computed(() => this.active() && this.access.hasPermission('view_builder', 'view') ? this.viewsRepo.views() : []);
    readonly errors = signal<string[]>([]);
    readonly loading = signal(false);
    assert() { if (this.auth.session() !== this.session || !this.session?.authenticated || this.session.organization?.status !== 'Active')
        throw new Error('Client changed. Reopen the engine.'); }
    async load(includeViews = true, force = false) { this.assert(); if (this.loading())
        return; this.loading.set(true); this.errors.set([]); try {
        await this.access.mine();
        this.assert();
        const jobs: Promise<unknown>[] = [];
        if (this.access.hasPermission('data_model_designer', 'view'))
            jobs.push(this.data.load(force));
        if (this.access.hasPermission('form_builder', 'view'))
            jobs.push(this.formsRepo.list().then(rows => { this.assert(); this.formState.set(rows.filter(r => !r.isArchived)); }));
        if (includeViews && this.access.hasPermission('view_builder', 'view'))
            jobs.push(this.viewsRepo.load());
        const results = await Promise.allSettled(jobs);
        this.assert();
        this.errors.set(results.flatMap(r => r.status === 'rejected' ? [r.reason instanceof Error ? r.reason.message : 'Resource load failed.'] : []));
    }
    finally {
        this.loading.set(false);
    } }
    fields(id: string, version: number): FieldInfo[] { const v = publishedVersion(this.models().find(m => m.id === id), version); return v ? modelFields(v).map(f => ({ id: f.id, key: f.key, label: f.label || f.key, type: f.type })) : []; }
    version(id: string): number { return publishedVersion(this.models().find(m => m.id === id))?.version ?? 0; }
    private readonly versionCache = new Map<string, Promise<FormSchema>>();
    async formSchema(id: string, version: number): Promise<FormSchema> { this.assert(); if (!this.access.hasPermission('form_builder', 'view'))
        throw new Error('Form view permission required.'); const row = this.forms().find(r => r.id === id); if (!row)
        throw new Error('Form unavailable.'); if (version === 0) { const result = await this.formsRepo.get(id); this.assert(); return structuredClone(result.schema); }
        const key = `${id}@${version}`;
        let request = this.versionCache.get(key);
        if (!request) {
            request = this.formsRepo.version(id, version).then(result => { this.assert(); return result.schema; }).catch(e => { this.versionCache.delete(key); throw e; });
            this.versionCache.set(key, request);
        }
        const schema = await request; this.assert(); return structuredClone(schema); }
}
