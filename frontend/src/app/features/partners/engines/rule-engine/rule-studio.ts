import { findRuleConflicts } from '../../../../core/services/rule-conflicts';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { JsonPipe } from '@angular/common';
import { EngineHeader } from '../../../../shared/reusable-components/engine-header/engine-header';
import { ExpressionBuilder } from '../../../../shared/reusable-components/expression-builder/expression-builder';
import { RuleBuilder, type RuleBuilderAction } from '../../../../shared/reusable-components/rule-builder/rule-builder';
import { ROOT_CANVAS, type CanvasContainerRef } from '../../../../shared/reusable-components/form-canvas/form-canvas';
import { DynamicForm } from '../../../../shared/reusable-components/dynamic-form/dynamic-form';
import { DynamicFormEngineService } from '../../../../core/services/dynamic-form-engine.service';
import { AutomationRepositoryService } from '../../../../core/services/automation-repository.service';
import { AutomationResourcesService } from '../../../../core/services/automation-resources.service';
import { ViewPreviewRepository } from '../../../../core/services/view-preview-repository.service';
import { EngineAccessService } from '../../../../core/services/engine-access.service';
import { FormRepositoryService } from '../../../../core/services/form-repository.service';
import { newRule, literal, type RuleDefinition, type RuleCategory, type BusinessAction, type DataSource, type Expression, type FieldInfo, type AutomationRecord } from '../../../../core/models/automation-schema.model';
import type { FormSchema, FormNode, JsonObject } from '../../../../core/models/dynamic-form-schema.model';
import { validateRule, executeRule, type RuleResult } from '../../../../core/services/rule-engine.service';
import { applyFormLogic } from '../../../../core/services/form-logic-adapter';
import { parseObject } from '../../../../core/services/expression-engine.service';
import { lifecycle, downloadJson, readJson, equalJson } from '../../../../core/services/automation-utils';
const CATEGORIES: {
    id: RuleCategory;
    label: string;
    description: string;
}[] = [{ id: 'form', label: 'Form rules', description: 'Visibility, required fields and conditional validation' }, { id: 'formula', label: 'Calculated expressions', description: 'Calculated field formulas' }, { id: 'group', label: 'Group conditions', description: 'Conditional repeating groups' }, { id: 'business', label: 'Business rules', description: 'Record-level validation and assignments' }, { id: 'expression', label: 'Reusable expressions', description: 'Typed calculations and functions' }, { id: 'view', label: 'View rules', description: 'Simulate conditional formatting' }];
@Component({ selector: 'app-rule-studio', standalone: true, imports: [FormsModule, JsonPipe, EngineHeader, ExpressionBuilder, RuleBuilder, DynamicForm], providers: [AutomationResourcesService, ViewPreviewRepository], templateUrl: './rule-studio.html', host: { class: 'block w-full min-w-0' } })
export class RuleStudio {
    readonly resources = inject(AutomationResourcesService);
    private repo = inject(AutomationRepositoryService);
    private access = inject(EngineAccessService);
    private formRepo = inject(FormRepositoryService);
    private formEngine = inject(DynamicFormEngineService);
    readonly categories = CATEGORIES;
    readonly rules = this.repo.rules;
    readonly draft = signal<RuleDefinition | null>(null);
    readonly formBase = signal<FormSchema | null>(null);
    readonly error = signal('');
    readonly notice = signal('');
    readonly busy = signal(false);
    readonly search = signal('');
    readonly filter = signal('all');
    readonly statusFilter = signal('Active');
    readonly page = signal(1);
    readonly pageSize = signal(10);
    readonly history = signal<AutomationRecord<RuleDefinition> | null>(null);
    readonly createOpen = signal(false);
    readonly name = signal('');
    readonly category = signal<RuleCategory>('business');
    readonly resourceId = signal('');
    readonly resourceVersion = signal(0);
    readonly trigger = signal<RuleDefinition['trigger']>('beforeCreate');
    readonly tab = signal<'definition' | 'test'>('definition');
    readonly scopeIndex = signal(0);
    readonly nodeId = signal('');
    readonly formResult = signal<JsonObject | null>(null);
    readonly currentInput = signal('{}');
    readonly previousInput = signal('{}');
    readonly lookupInput = signal('{}');
    readonly result = signal<RuleResult | null>(null);
    readonly testHistory = signal<{time:string; name:string; blocked:boolean; warnings:number; steps:number}[]>([]);
    readonly conflicts = computed(() => {
        const draft = this.draft();
        return draft ? findRuleConflicts(draft, this.rules().filter(r => !r.archived).flatMap(r => r.versions.at(-1)?.schema ?? [])) : [];
    });
    fieldLabel(id: string) { return this.fields().find(f=>f.id===id)?.label ?? id; }
    readonly stats = computed(() => [{ label: 'Total rules', value: this.rules().length }, { label: 'Published', value: this.rules().filter(r => !r.archived && r.versions.length).length }, { label: 'Draft', value: this.rules().filter(r => !r.archived && !r.versions.length).length }, { label: 'Archived', value: this.rules().filter(r => r.archived).length }]);
    readonly filtered = computed(() => this.rules().filter(r => (this.filter() === 'all' || r.draft.category === this.filter()) && (this.statusFilter() === 'All' || (this.statusFilter() === 'Active' ? !r.archived : lifecycle(r) === this.statusFilter())) && `${r.draft.name} ${this.resourceName(r.draft)}`.toLowerCase().includes(this.search().trim().toLowerCase())));
    readonly pageCount = computed(() => Math.max(1, Math.ceil(this.filtered().length / this.pageSize())));
    readonly pageNow = computed(() => Math.min(this.page(), this.pageCount()));
    readonly rows = computed(() => this.filtered().slice((this.pageNow() - 1) * this.pageSize(), this.pageNow() * this.pageSize()));
    readonly selectedRecord = computed(() => this.rules().find(r => r.draft.id === this.draft()?.id));
    readonly editable = computed(() => !!this.draft() && !this.selectedRecord()?.archived && this.can(this.selectedRecord() ? 'edit' : 'create') && !this.busy());
    readonly fields = computed(() => { const d = this.draft(); return d ? this.resources.fields(d.modelId, d.modelVersion) : []; });
    readonly sourceFields = computed<Record<string, FieldInfo[]>>(() => Object.fromEntries((this.draft()?.sources ?? []).map(s => [s.id, this.resources.fields(s.modelId, s.version)])));
    readonly formCategory = computed(() => ['form', 'formula', 'group'].includes(this.draft()?.category ?? ''));
    readonly scopeOptions = computed(() => { const base = this.formBase(); const result: {
        path: CanvasContainerRef[];
        label: string;
        nodes: FormNode[];
    }[] = []; if (!base)
        return result; const visit = (nodes: FormNode[], path: CanvasContainerRef[], label: string, depth: number) => { if (depth > 16 || result.length >= 500)
        return; result.push({ path, label, nodes }); for (const n of nodes) {
        if (n.kind === 'layout' && n.children)
            visit(n.children, [...path, { kind: 'layout', nodeId: n.id }], label + ' / ' + n.label, depth + 1);
        if (n.kind === 'group' && !path.some(p => p.kind === 'template' && p.templateId === n.templateId)) {
            const t = base.groupTemplates[n.templateId];
            if (t)
                visit(t.nodes, [...path, { kind: 'template', templateId: t.id }], label + ' / ' + n.label, depth + 1);
        }
    } }; visit(base.nodes, [ROOT_CANVAS], 'Root form', 0); return result; });
    readonly activePath = computed(() => this.scopeOptions()[this.scopeIndex()]?.path ?? [ROOT_CANVAS]);
    readonly targetNodes = computed(() => { const d = this.draft(); return (this.scopeOptions()[this.scopeIndex()]?.nodes ?? []).filter(n => d?.category === 'formula' ? n.kind === 'field' && n.type === 'calculated' : n.kind === 'group'); });
    readonly logicTarget = computed(() => this.draft()?.category === 'formula' ? 'formula' as const : this.draft()?.category === 'group' ? 'groupCondition' as const : 'rules' as const);
    readonly editorSchema = computed(() => { const b = this.formBase(); const l = this.draft()?.formLogic; if (!b)
        return null; try {
        return l ? applyFormLogic(b, l) : b;
    }
    catch {
        return b;
    } });
    readonly initialRule = computed(() => { const l = this.draft()?.formLogic; return l?.kind === 'rules' ? l.rule : null; });
    readonly testSchema = computed(() => { const b = this.formBase(), d = this.draft(); if (!b || !d)
        return null; return d.enabled ? this.editorSchema() : b; });
    readonly availableResources = computed(() => { const c = this.category(); if (['form', 'formula', 'group'].includes(c))
        return this.resources.forms().map(f => ({ id: f.id, label: f.schema.metadata.name, version: 0 })); if (c === 'view')
        return this.resources.views().filter(v => !v.archived && v.published).map(v => ({ id: v.draft.id, label: v.draft.name, version: v.version })); return this.resources.models().map(m => ({ id: m.id, label: m.name, version: this.resources.version(m.id) })); });
    readonly versionOptions = computed(() => { const c = this.category(), id = this.resourceId(); if (['form', 'formula', 'group'].includes(c)) {
        const f = this.resources.forms().find(x => x.id === id);
        return [{ value: 0, label: 'Current server draft' }, ...(f?.isPublished ? [{ value: f.version, label: `Published v${f.version}` }] : [])];
    } if (c === 'view') {
        const v = this.resources.views().find(x => x.draft.id === id);
        return v ? [{ value: v.version, label: `Published v${v.version}` }] : [];
    } return this.resources.models().find(m => m.id === id)?.versions.map(v => ({ value: v.version, label: `Published v${v.version}` })) ?? []; });
    async ngOnInit() { await this.reload(false); }
    can(p: string) { return this.resources.active() && this.access.hasPermission('rule_engine', p); }
    state(r: AutomationRecord<RuleDefinition>) { return lifecycle(r); }
    label(c: RuleCategory) { return this.categories.find(x => x.id === c)?.label ?? c; }
    resourceName(d: RuleDefinition) { if (['form', 'formula', 'group'].includes(d.category))
        return this.resources.forms().find(f => f.id === d.resourceId)?.schema.metadata.name ?? 'Unavailable form'; if (d.category === 'view')
        return this.resources.views().find(v => v.draft.id === d.resourceId)?.draft.name ?? 'Unavailable view'; return this.resources.models().find(m => m.id === d.modelId)?.name ?? (d.category === 'expression' && !d.modelId ? 'Standalone expression' : 'Unavailable model'); }
    fail(e: unknown) { this.error.set(e instanceof Error ? e.message : 'Unable to complete operation.'); }
    clear() { this.error.set(''); this.notice.set(''); }
    async reload(force = true) { if (this.busy()) return; this.clear(); this.busy.set(true); try {
        await this.access.mine();
        this.resources.assert();
        await Promise.all([this.resources.load(true, force), this.repo.load('rule', force)]);
    }
    catch (e) {
        this.fail(e);
    }
    finally { this.busy.set(false); } }
    startCreate() { this.clear(); this.name.set(''); this.category.set('business'); this.trigger.set('beforeCreate'); this.resourceId.set(''); this.resourceVersion.set(0); this.createOpen.set(true); }
    setCategory(c: RuleCategory) { this.category.set(c); this.resourceId.set(''); this.resourceVersion.set(0); this.trigger.set(c === 'business' ? 'beforeCreate' : c === 'expression' ? 'manual' : c === 'view' ? 'render' : 'reactive'); }
    setResource(id: string) { this.resourceId.set(id); this.resourceVersion.set(this.availableResources().find(r => r.id === id)?.version ?? 0); }
    async create() { if (!this.can('create'))
        return; try {
        const c = this.category(), id = this.resourceId(), version = Number(this.resourceVersion());
        if (!this.name().trim() || (!id && c !== 'expression'))
            throw new Error('Enter a name and select a target resource.');
        let modelId = ['business', 'expression'].includes(c) ? id : '', modelVersion = modelId ? version : 0;
        if (c === 'view') {
            const view = this.resources.views().find(v => v.draft.id === id)?.published;
            if (!view)
                throw new Error('Published view unavailable.');
            modelId = view.modelId;
            modelVersion = view.modelVersion;
        }
        const d = newRule(c, this.name().trim(), id, version, modelId, modelVersion);
        d.trigger = this.trigger();
        await this.open(d);
        if (this.draft())
            this.createOpen.set(false);
    }
    catch (e) {
        this.fail(e);
    } }
    async open(d: RuleDefinition) { if (this.busy())
        return; this.clear(); this.busy.set(true); try {
        this.resources.assert();
        const isForm = ['form', 'formula', 'group'].includes(d.category);
        const b = isForm ? await this.resources.formSchema(d.resourceId, d.resourceVersion) : null;
        this.formBase.set(b);
        this.scopeIndex.set(0);
        this.nodeId.set('');
        this.draft.set(structuredClone(d));
        const l = d.formLogic;
        if (l) {
            const i = this.scopeOptions().findIndex(s => equalJson(s.path, l.path));
            this.scopeIndex.set(Math.max(i, 0));
            if (l.kind !== 'rules')
                this.nodeId.set(l.nodeId);
        }
        this.tab.set('definition');
        this.result.set(null);
        this.testHistory.set([]);
        this.formResult.set(null);
        this.currentInput.set(JSON.stringify(Object.fromEntries(this.fields().map(f => [f.key, null])), null, 2));
        this.previousInput.set('{}');
        this.lookupInput.set('{}');
    }
    catch (e) {
        this.fail(e);
    }
    finally {
        this.busy.set(false);
    } }
    close() { if (this.busy()) return; if (this.editable() && !confirm('Return to the rule library? Unapplied changes will be discarded.'))
        return; this.draft.set(null); this.formBase.set(null); this.clear(); }
    patch(p: Partial<RuleDefinition>) { if (!this.editable())
        return; this.draft.update(d => d ? { ...d, ...p } : d); this.result.set(null); }
    selectScope(i: number) { if (!this.editable())
        return; this.scopeIndex.set(Number(i)); this.nodeId.set(''); this.patch({ formLogic: null }); }
    selectNode(id: string) { if (!this.editable())
        return; this.nodeId.set(id); this.patch({ formLogic: null }); }
    formAction(a: RuleBuilderAction) { const d = this.draft(); if (!d || !this.editable())
        return; const path = structuredClone(this.activePath()); if (a.kind === 'upsertRule')
        this.patch({ formLogic: { kind: 'rules', path, rule: { ...a.rule, id: d.id, name: d.name, priority: d.priority } } });
    else if (a.kind === 'updateFormula')
        this.patch({ formLogic: { kind: 'formula', path, nodeId: a.nodeId, expression: a.expression } });
    else if (a.kind === 'updateGroupCondition')
        this.patch({ formLogic: { kind: 'groupCondition', path, nodeId: a.nodeId, condition: a.condition } }); this.notice.set('Logic applied to the current rule draft. Save or publish from the header.'); }
    cancelLogic() { this.notice.set('Use the header to save or return to the library.'); }
    addSource() { const m = this.resources.models()[0]; if (!m)
        return; const version = this.resources.version(m.id), id = 'lookup_' + crypto.randomUUID().slice(0, 8); const s: DataSource = { id, modelId: m.id, version, matchFieldId: this.resources.fields(m.id, version)[0]?.id ?? '', match: literal(null), mode: 'one' }; this.patch({ sources: [...(this.draft()?.sources ?? []), s] }); }
    updateSource(i: number, p: Partial<DataSource>) { this.patch({ sources: (this.draft()?.sources ?? []).map((s, k) => k === i ? { ...s, ...p } : s) }); }
    sourceModel(i: number, id: string) { const version = this.resources.version(id); this.updateSource(i, { modelId: id, version, matchFieldId: this.resources.fields(id, version)[0]?.id ?? '' }); }
    removeSource(i: number) { this.patch({ sources: (this.draft()?.sources ?? []).filter((_, k) => k !== i) }); }
    addAction(b: 'then' | 'otherwise') { const d = this.draft(); if (d)
        this.patch({ [b]: [...d[b], d.category === 'view' ? { kind: 'highlight', color: 'amber' } : { kind: 'block', message: '' }] }); }
    actionKind(b: 'then' | 'otherwise', i: number, kind: string) { const a: BusinessAction = kind === 'set' ? { kind: 'set', fieldId: this.fields()[0]?.id ?? '', value: literal(null) } : kind === 'highlight' ? { kind: 'highlight', color: 'amber' } : { kind: kind === 'warn' ? 'warn' : 'block', message: '' }; this.updateAction(b, i, a); }
    updateAction(b: 'then' | 'otherwise', i: number, a: BusinessAction) { const d = this.draft(); if (d)
        this.patch({ [b]: d[b].map((v, k) => k === i ? a : v) }); }
    removeAction(b: 'then' | 'otherwise', i: number) { const d = this.draft(); if (d)
        this.patch({ [b]: d[b].filter((_, k) => k !== i) }); }
    moveAction(b: 'then' | 'otherwise', i: number, delta: number) { const d = this.draft(); if (!d || i + delta < 0 || i + delta >= d[b].length)
        return; const next = [...d[b]]; [next[i], next[i + delta]] = [next[i + delta], next[i]]; this.patch({ [b]: next }); }
    private normalized(d: RuleDefinition): RuleDefinition { const c = structuredClone(d); if (c.formLogic?.kind === 'rules') {
        c.formLogic.rule.name = c.name;
        c.formLogic.rule.priority = c.priority;
        c.formLogic.rule.id = c.id;
    } return c; }
    private validate(d: RuleDefinition) { validateRule(d, this.fields(), this.sourceFields()); if (this.formCategory()) {
        const base = this.formBase();
        if (!base || !d.formLogic)
            throw new Error('Form unavailable.');
        const s = applyFormLogic(base, d.formLogic), errors = this.formEngine.validateSchema(s);
        if (errors.length)
            throw new Error(errors.join(' '));
    } }
    restoreVersion(schema: RuleDefinition) {
        const h = this.history();
        if (!h || h.archived || this.busy() || !this.can('edit') || schema.id !== h.draft.id) return;
        if (!confirm('Load this version into the editor? Unsaved changes are discarded. The published version stays unchanged until you publish again.')) return;
        this.history.set(null);
        void this.open(structuredClone(schema));
    }
    async save(publish = false) { const d = this.draft(); if (!d || !this.editable())
        return; this.clear(); this.busy.set(true); try {
        this.resources.assert();
        const c = this.normalized(d);
        if (!c.name.trim())
            throw new Error('Enter a rule name.');
        if (publish)
            this.validate(c);
        await this.repo.save('rule', c, publish);
        this.draft.set(c);
        this.notice.set(publish ? 'Rule published on the server.' : 'Draft saved on the server.');
    }
    catch (e) {
        this.fail(e);
    }
    finally { this.busy.set(false); } }
    async applyServerDraft() { if (this.busy()) return; const d = this.draft(), base = this.formBase(), published = this.selectedRecord()?.versions.at(-1)?.schema; if (!d || !base || !published?.formLogic || d.resourceVersion !== 0 || !this.can('publish') || !this.access.hasPermission('form_builder', 'edit'))
        return; this.clear(); if (!confirm('Apply the last published rule to the current server form draft? This will not publish the form.'))
        return; this.busy.set(true); try {
        this.resources.assert();
        if (!published.enabled)
            throw new Error('Enable the rule before applying it.');
        if (!equalJson(this.normalized(d), published))
            throw new Error('Publish the current rule changes first.');
        const fresh = await this.formRepo.get(d.resourceId);
        this.resources.assert();
        if (fresh.isArchived || !equalJson(fresh.schema, base))
            throw new Error('Server form changed. Reopen this rule to refresh its schema.');
        const next = applyFormLogic(fresh.schema, published.formLogic);
        const errors = this.formEngine.validateSchema(next);
        if (errors.length)
            throw new Error(errors.join(' '));
        const validation = await this.formRepo.validate(next);
        if (validation?.valid === false)
            throw new Error('Server form validation failed.');
        this.resources.assert();
        const saved = await this.formRepo.save(d.resourceId, next);
        this.resources.assert();
        this.formBase.set(saved.schema);
        this.notice.set('Logic applied to the server form draft. Publish the form from Form Builder to deploy it.');
    }
    catch (e) {
        this.fail(e);
    }
    finally {
        this.busy.set(false);
    } }
    get canApplyServer() { const d = this.draft(); return !!d && d.resourceVersion === 0 && this.formCategory() && !!this.selectedRecord()?.versions.length && this.can('publish') && this.access.hasPermission('form_builder', 'edit'); }
    test() { const d = this.draft(); if (!d || this.formCategory())
        return; this.clear(); this.result.set(null); try {
        this.resources.assert();
        this.validate(d);
        const rows = parseObject(this.lookupInput()) as unknown as Record<string, JsonObject[]>;
        const result = executeRule(d, { current: parseObject(this.currentInput()), previous: parseObject(this.previousInput()), related: {}, fields: this.fields(), sources: this.sourceFields() }, rows);
        this.result.set(result);
        this.testHistory.update(h => [{time:new Date().toISOString(), name:d.name, blocked:result.blocked, warnings:result.warnings.length, steps:result.trace.length}, ...h].slice(0,20));
    }
    catch (e) {
        this.fail(e);
    } }
    duplicate(r: RuleDefinition) { if (!this.can('create'))
        return; const copy = structuredClone(r); copy.id = crypto.randomUUID(); copy.name += ' copy'; if (copy.formLogic?.kind === 'rules') {
        copy.formLogic.rule.id = copy.id;
        copy.formLogic.rule.name = copy.name;
    } void this.open(copy); }
    async archive(r: AutomationRecord<RuleDefinition>) { if (this.busy()) return; this.clear(); this.busy.set(true); try {
        this.resources.assert();
        await this.repo.archive('rule', r.draft.id, !r.archived);
    }
    catch (e) {
        this.fail(e);
    }
    finally { this.busy.set(false); } }
    async remove(r: AutomationRecord<RuleDefinition>) { if (this.busy() || !confirm('Delete this rule from the library? Existing server form snapshots are not affected.'))
        return; this.clear(); this.busy.set(true); try {
        this.resources.assert();
        await this.repo.remove('rule', r.draft.id);
    }
    catch (e) {
        this.fail(e);
    }
    finally { this.busy.set(false); } }
    exportRule(d: RuleDefinition) { if (this.can('export'))
        downloadJson(d.name, d); }
    async importRule(e: Event) { if (!this.can('create'))
        return; try {
        const raw = await readJson(e) as RuleDefinition;
        this.resources.assert();
        if (raw?.schemaVersion !== 1 || !CATEGORIES.some(c => c.id === raw.category) || typeof raw.name !== 'string' || !Array.isArray(raw.sources) || !Array.isArray(raw.then) || !Array.isArray(raw.otherwise))
            throw new Error('Invalid rule definition.');
        raw.id = crypto.randomUUID();
        if (raw.formLogic?.kind === 'rules')
            raw.formLogic.rule.id = raw.id;
        await this.open(raw);
    }
    catch (e) {
        this.fail(e);
    } }
}
