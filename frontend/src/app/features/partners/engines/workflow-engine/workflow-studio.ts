import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { JsonPipe } from '@angular/common';
import { EngineHeader } from '../../../../shared/reusable-components/engine-header/engine-header';
import { ExpressionBuilder } from '../../../../shared/reusable-components/expression-builder/expression-builder';
import { WorkflowCanvas } from '../../../../shared/reusable-components/workflow-canvas/workflow-canvas';
import { DynamicForm } from '../../../../shared/reusable-components/dynamic-form/dynamic-form';
import { AutomationRepositoryService } from '../../../../core/services/automation-repository.service';
import { AutomationResourcesService } from '../../../../core/services/automation-resources.service';
import { ViewPreviewRepository } from '../../../../core/services/view-preview-repository.service';
import { EngineAccessService } from '../../../../core/services/engine-access.service';
import { EngineBindingService } from '../../../../core/services/engine-binding.service';
import { NODE_LABELS, outcomes, newNode, newWorkflow, literal, type WorkflowDefinition, type WorkflowNode, type NodeKind, type Outcome, type AutomationRecord, type RuleDefinition, type Expression } from '../../../../core/models/automation-schema.model';
import type { FormSchema, JsonObject } from '../../../../core/models/dynamic-form-schema.model';
import { validateWorkflow, wouldCycle, startSimulation, resumeSimulation, lookupFields, type WorkflowResources, type WorkflowSimulation } from '../../../../core/services/workflow-engine.service';
import { parseObject } from '../../../../core/services/expression-engine.service';
import { lifecycle, downloadJson, readJson } from '../../../../core/services/automation-utils';
@Component({ selector: 'app-workflow-studio', standalone: true, imports: [FormsModule, JsonPipe, EngineHeader, ExpressionBuilder, WorkflowCanvas, DynamicForm], providers: [AutomationResourcesService, ViewPreviewRepository], templateUrl: './workflow-studio.html', host: { class: 'block w-full min-w-0' } })
export class WorkflowStudio {
    readonly resources = inject(AutomationResourcesService);
    private repo = inject(AutomationRepositoryService);
    private access = inject(EngineAccessService);
    private binding = inject(EngineBindingService);
    readonly workflows = this.repo.workflows;
    readonly ruleLibrary = this.repo.rules;
    readonly labels = NODE_LABELS;
    readonly palette: {
        label: string;
        kinds: NodeKind[];
    }[] = [{ label: 'Flow control', kinds: ['trigger', 'condition', 'merge', 'end'] }, { label: 'Human tasks', kinds: ['approval', 'task', 'input'] }, { label: 'Data and operations', kinds: ['rule', 'lookup', 'create', 'update', 'notification', 'delay'] }];
    readonly draft = signal<WorkflowDefinition | null>(null);
    readonly selected = signal('');
    readonly tab = signal<'design' | 'test' | 'runs'>('design');
    readonly error = signal('');
    readonly notice = signal('');
    readonly busy = signal(false);
    readonly search = signal('');
    readonly statusFilter = signal('Active');
    readonly page = signal(1);
    readonly pageSize = signal(10);
    readonly history = signal<AutomationRecord<WorkflowDefinition> | null>(null);
    readonly createOpen = signal(false);
    readonly name = signal('');
    readonly description = signal('');
    readonly modelId = signal('');
    readonly modelVersion = signal(0);
    readonly trigger = signal<WorkflowDefinition['trigger']>('created');
    readonly currentInput = signal('{}');
    readonly previousInput = signal('{}');
    readonly sampleInput = signal('{}');
    readonly humanInput = signal('{}');
    readonly sim = signal<WorkflowSimulation | null>(null);
    readonly simDefinition = signal<WorkflowDefinition | null>(null);
    readonly taskSchema = signal<FormSchema | null>(null);
    readonly simRuns = signal<{
        id: string;
        workflow: string;
        at: string;
        state: WorkflowSimulation;
    }[]>([]);
    private runId = '';
    private undoStack = signal<WorkflowDefinition[]>([]);
    private redoStack = signal<WorkflowDefinition[]>([]);
    readonly canUndo = computed(() => this.undoStack().length > 0);
    readonly canRedo = computed(() => this.redoStack().length > 0);
    readonly stats = computed(() => [{ label: 'Total workflows', value: this.workflows().length }, { label: 'Published', value: this.workflows().filter(r => !r.archived && r.versions.length).length }, { label: 'Draft', value: this.workflows().filter(r => !r.archived && !r.versions.length).length }, { label: 'Archived', value: this.workflows().filter(r => r.archived).length }]);
    readonly filtered = computed(() => this.workflows().filter(r => (this.statusFilter() === 'All' || (this.statusFilter() === 'Active' ? !r.archived : lifecycle(r) === this.statusFilter())) && `${r.draft.name} ${this.modelName(r.draft.modelId)}`.toLowerCase().includes(this.search().trim().toLowerCase())));
    readonly pageCount = computed(() => Math.max(1, Math.ceil(this.filtered().length / this.pageSize())));
    readonly pageNow = computed(() => Math.min(this.page(), this.pageCount()));
    readonly rows = computed(() => this.filtered().slice((this.pageNow() - 1) * this.pageSize(), this.pageNow() * this.pageSize()));
    readonly selectedRecord = computed(() => this.workflows().find(r => r.draft.id === this.draft()?.id));
    readonly editable = computed(() => !!this.draft() && !this.selectedRecord()?.archived && this.can(this.selectedRecord() ? 'edit' : 'create') && !this.busy());
    readonly node = computed(() => this.draft()?.nodes.find(n => n.id === this.selected()) ?? null);
    readonly fields = computed(() => { const d = this.draft(); return d ? this.resources.fields(d.modelId, d.modelVersion) : []; });
    readonly targetFields = computed(() => { const n = this.node(); return n && (n.kind === 'create' || n.kind === 'lookup') ? this.resources.fields(n.modelId, n.modelVersion) : this.fields(); });
    readonly res = computed<WorkflowResources>(() => ({ fields: (id, v) => this.resources.fields(id, v), rules: this.ruleLibrary(), formAvailable: (id, v) => this.resources.forms().some(f => f.id === id && f.isPublished && f.version === v) }));
    readonly sourceFields = computed(() => { const d = this.draft(); return d ? lookupFields(d, this.res()) : {}; });
    readonly validations = computed(() => { const d = this.draft(); if (!d)
        return []; try {
        return validateWorkflow(d, this.res());
    }
    catch (e) {
        return [e instanceof Error ? e.message : 'Invalid workflow.'];
    } });
    readonly versionOptions = computed(() => this.resources.models().find(m => m.id === this.modelId())?.versions ?? []);
    readonly connections = computed(() => { const d = this.draft(), id = this.selected(); return d?.edges.filter(e => e.from === id || e.to === id) ?? []; });
    readonly compatibleRules = computed(() => { const d = this.draft(), n = this.node(); if (!d || !n)
        return []; return this.ruleLibrary().flatMap(r => r.archived ? [] : r.versions.filter(v => v.schema.enabled && (v.schema.category === 'expression' || (n.kind === 'rule' && v.schema.category === 'business' && v.schema.trigger === 'manual')) && (!v.schema.modelId || (v.schema.modelId === d.modelId && v.schema.modelVersion === d.modelVersion))).map(v => ({ id: r.draft.id, version: v.version, label: v.schema.name + ' · v' + v.version, key: r.draft.id + ':' + v.version }))); });
    readonly waitingNode = computed(() => this.simDefinition()?.nodes.find(n => n.id === this.sim()?.nodeId));
    async ngOnInit() { await this.reload(false); }
    can(p: string) { return this.resources.active() && this.access.hasPermission('workflow_designer', p); }
    state(r: AutomationRecord<WorkflowDefinition>) { return lifecycle(r); }
    modelName(id: string) { return this.resources.models().find(m => m.id === id)?.name ?? 'Unavailable model'; }
    nodeName(id: string) { return this.draft()?.nodes.find(n => n.id === id)?.name ?? 'Missing node'; }
    out(n: WorkflowNode) { return outcomes(n.kind); }
    fail(e: unknown) { this.error.set(e instanceof Error ? e.message : 'Unable to complete operation.'); }
    clear() { this.error.set(''); this.notice.set(''); }
    async reload(force = true) { if (this.busy()) return; this.clear(); this.busy.set(true); try {
        await this.access.mine();
        this.resources.assert();
        await Promise.all([this.resources.load(false, force), this.repo.load('workflow', force), ...(this.access.hasPermission('rule_engine', 'view') ? [this.repo.load('rule', force)] : [])]);
    }
    catch (e) {
        this.fail(e);
    }
    finally { this.busy.set(false); } }
    startCreate() { this.clear(); this.name.set(''); this.description.set(''); this.modelId.set(''); this.modelVersion.set(0); this.trigger.set('created'); this.createOpen.set(true); }
    setModel(id: string) { this.modelId.set(id); this.modelVersion.set(this.resources.version(id)); }
    create() { if (!this.can('create'))
        return; try {
        if (!this.name().trim() || !this.modelId() || !this.resources.fields(this.modelId(), this.modelVersion()).length)
            throw new Error('Enter a name and select a published model version.');
        const d = newWorkflow(this.name().trim(), this.modelId(), this.modelVersion(), this.trigger());
        d.description = this.description();
        this.open(d);
        this.createOpen.set(false);
    }
    catch (e) {
        this.fail(e);
    } }
    open(d: WorkflowDefinition) { if (this.busy()) return; this.clear(); try {
        this.resources.assert();
        this.draft.set(structuredClone(d));
        this.selected.set(d.nodes[0]?.id ?? '');
        this.undoStack.set([]);
        this.redoStack.set([]);
        this.tab.set('design');
        this.resetSim();
        this.currentInput.set(JSON.stringify(Object.fromEntries(this.fields().map(f => [f.key, null])), null, 2));
        this.previousInput.set('{}');
        this.sampleInput.set('{}');
    }
    catch (e) {
        this.fail(e);
    } }
    close() { if (this.busy()) return; if (this.editable() && !confirm('Return to workflow library? Unsaved changes will be discarded.'))
        return; this.draft.set(null); this.resetSim(); this.clear(); }
    resetSim() { this.sim.set(null); this.simDefinition.set(null); this.taskSchema.set(null); this.humanInput.set('{}'); }
    private change(fn: (d: WorkflowDefinition) => void) { const d = this.draft(); if (!d || !this.editable())
        return; try {
        const c = structuredClone(d);
        fn(c);
        this.undoStack.update(s => [...s, structuredClone(d)].slice(-50));
        this.redoStack.set([]);
        this.draft.set(c);
        this.resetSim();
        this.error.set('');
    }
    catch (e) {
        this.fail(e);
    } }
    patch(p: Partial<WorkflowDefinition>) { this.change(d => Object.assign(d, p)); }
    patchNode(p: Partial<WorkflowNode>) { const id = this.selected(); this.change(d => { const n = d.nodes.find(n => n.id === id); if (n)
        Object.assign(n, p); }); }
    undo() { const d = this.draft(), u = this.undoStack().at(-1); if (!d || !u || !this.editable())
        return; this.redoStack.update(s => [...s, d]); this.undoStack.update(s => s.slice(0, -1)); this.draft.set(u); this.resetSim(); }
    redo() { const d = this.draft(), r = this.redoStack().at(-1); if (!d || !r || !this.editable())
        return; this.undoStack.update(s => [...s, d]); this.redoStack.update(s => s.slice(0, -1)); this.draft.set(r); this.resetSim(); }
    dragPalette(e: DragEvent, k: NodeKind) { if (!this.editable()) {
        e.preventDefault();
        return;
    } e.dataTransfer?.setData('application/operate360-node', k); if (e.dataTransfer)
        e.dataTransfer.effectAllowed = 'copy'; }
    add(kind: NodeKind, x?: number, y?: number) { const d = this.draft(); if (!d || !this.editable())
        return; if (d.nodes.length >= 150) {
        this.fail(new Error('Node limit reached.'));
        return;
    } if (kind === 'trigger' && d.nodes.some(n => n.kind === 'trigger')) {
        this.fail(new Error('Only one trigger is allowed.'));
        return;
    } const n = newNode(kind, x ?? 80 + ((d.nodes.length % 3) * 230), y ?? 80 + Math.floor(d.nodes.length / 3) * 150); this.change(v => v.nodes.push(n)); this.selected.set(n.id); }
    move(e: {
        id: string;
        x: number;
        y: number;
    }) { this.change(d => { const n = d.nodes.find(n => n.id === e.id); if (n) {
        n.x = Math.round(e.x);
        n.y = Math.round(e.y);
    } }); }
    connect(e: {
        from: string;
        to: string;
        outcome: Outcome;
    }) { this.change(d => { const a = d.nodes.find(n => n.id === e.from), b = d.nodes.find(n => n.id === e.to); if (!a || !b || a === b || b.kind === 'trigger' || !outcomes(a.kind).includes(e.outcome))
        throw new Error('Invalid connection.'); if (d.edges.some(v => v.from === e.from && v.outcome === e.outcome))
        throw new Error('That output is already connected. Remove its existing connection first.'); if (wouldCycle(d, e.from, e.to))
        throw new Error('Cycles are not supported in version 1.'); d.edges.push({ id: crypto.randomUUID(), ...e }); }); }
    disconnect(id: string) { this.change(d => { d.edges = d.edges.filter(e => e.id !== id); }); }
    deleteNode() { const n = this.node(); if (!n || n.kind === 'trigger' || !confirm('Remove this node and its connections?'))
        return; this.change(d => { d.nodes = d.nodes.filter(v => v.id !== n.id); d.edges = d.edges.filter(e => e.from !== n.id && e.to !== n.id); }); this.selected.set(''); }
    duplicateNode() { const n = this.node(); if (!n || n.kind === 'trigger')
        return; const copy = structuredClone(n); copy.id = crypto.randomUUID(); copy.name += ' copy'; copy.x += 35; copy.y += 35; this.change(d => { if (d.nodes.length >= 150)
        throw new Error('Node limit reached.'); d.nodes.push(copy); }); this.selected.set(copy.id); }
    autoLayout() { this.change(d => { const root = d.nodes.find(n => n.kind === 'trigger'); if (!root)
        return; const levels = new Map<string, number>([[root.id, 0]]), queue = [root.id]; let count = 0; while (queue.length && count++ < 10000) {
        const id = queue.shift()!, level = levels.get(id)!;
        for (const e of d.edges.filter(e => e.from === id)) {
            if (!levels.has(e.to) || levels.get(e.to)! < level + 1) {
                levels.set(e.to, level + 1);
                if (level + 1 <= d.nodes.length)
                    queue.push(e.to);
            }
        }
    } const rows = new Map<number, WorkflowNode[]>(); for (const n of d.nodes) {
        const level = levels.get(n.id) ?? Math.max(0, ...levels.values()) + 1;
        const a = rows.get(level) ?? [];
        a.push(n);
        rows.set(level, a);
    } for (const [l, ns] of rows)
        ns.forEach((n, i) => { n.x = 40 + i * 250; n.y = 40 + l * 155; }); }); }
    setNodeModel(id: string) { const version = this.resources.version(id); this.patchNode({ modelId: id, modelVersion: version, fieldId: this.resources.fields(id, version)[0]?.id ?? '', assignments: [] }); }
    chooseRule(key: string) { const r = this.compatibleRules().find(r => r.key === key); this.patchNode({ ruleId: r?.id ?? '', ruleVersion: r?.version ?? 0 }); }
    chooseForm(id: string) { const form = this.resources.forms().find(f => f.id === id && f.isPublished); this.patchNode({ formId: id, formVersion: form?.version ?? 0 }); }
    addAssignment() { const n = this.node(); if (!n)
        return; const f = this.targetFields().find(f => !n.assignments.some(a => a.fieldId === f.id)); if (f)
        this.patchNode({ assignments: [...n.assignments, { fieldId: f.id, value: literal(null) }] }); }
    patchAssignment(i: number, p: Partial<{
        fieldId: string;
        value: Expression;
    }>) { const n = this.node(); if (n)
        this.patchNode({ assignments: n.assignments.map((a, k) => k === i ? { ...a, ...p } : a) }); }
    removeAssignment(i: number) { const n = this.node(); if (n)
        this.patchNode({ assignments: n.assignments.filter((_, k) => k !== i) }); }
    restoreVersion(schema: WorkflowDefinition) {
        const h = this.history();
        if (!h || h.archived || this.busy() || !this.can('edit') || schema.id !== h.draft.id) return;
        if (!confirm('Load this version into the editor? Unsaved changes are discarded. The published version stays unchanged until you publish again.')) return;
        this.history.set(null);
        void this.open(structuredClone(schema));
    }
    async save(publish = false) { const d = this.draft(); if (!d || !this.editable())
        return; this.clear(); this.busy.set(true); try {
        this.resources.assert();
        if (!d.name.trim())
            throw new Error('Enter workflow name.');
        if (publish && this.validations().length)
            throw new Error(this.validations().join(' · '));
        await this.repo.save('workflow', d, publish);
        this.notice.set(publish ? 'Workflow published on the server.' : 'Draft saved on the server.');
    }
    catch (e) {
        this.fail(e);
    }
    finally { this.busy.set(false); } }
    duplicate(d: WorkflowDefinition) { if (!this.can('create'))
        return; const c = structuredClone(d); c.id = crypto.randomUUID(); c.name += ' copy'; this.open(c); }
    async archive(r: AutomationRecord<WorkflowDefinition>) { if (this.busy()) return; this.clear(); this.busy.set(true); try {
        this.resources.assert();
        await this.repo.archive('workflow', r.draft.id, !r.archived);
    }
    catch (e) {
        this.fail(e);
    }
    finally { this.busy.set(false); } }
    async remove(r: AutomationRecord<WorkflowDefinition>) { if (this.busy() || !confirm('Delete this workflow from the library?'))
        return; this.clear(); this.busy.set(true); try {
        this.resources.assert();
        await this.repo.remove('workflow', r.draft.id);
    }
    catch (e) {
        this.fail(e);
    }
    finally { this.busy.set(false); } }
    exportWorkflow(d: WorkflowDefinition) { if (this.can('export'))
        downloadJson(d.name, d); }
    async importWorkflow(e: Event) { if (!this.can('create'))
        return; try {
        const w = await readJson(e) as WorkflowDefinition;
        this.resources.assert();
        if (w?.schemaVersion !== 1 || typeof w.name !== 'string' || !Array.isArray(w.nodes) || !Array.isArray(w.edges) || w.nodes.length > 150 || w.edges.length > 400 || w.nodes.some(n => !n || !Object.hasOwn(NODE_LABELS, n.kind) || !Array.isArray(n.assignments) || !Number.isFinite(n.x) || !Number.isFinite(n.y)))
            throw new Error('Invalid workflow graph.');
        w.id = crypto.randomUUID();
        this.open(w);
    }
    catch (e) {
        this.fail(e);
    } }
    private logRun(s: WorkflowSimulation) { const d = this.simDefinition(); if (!d)
        return; const row = { id: this.runId, workflow: d.name, at: new Date().toISOString(), state: structuredClone(s) }; this.simRuns.update(rows => [row, ...rows.filter(r => r.id !== row.id)].slice(0, 25)); }
    async run() { const d = this.draft(); if (!d || this.busy())
        return; this.clear(); this.resetSim(); this.busy.set(true); try {
        this.resources.assert();
        const copy = structuredClone(d);
        const samples = parseObject(this.sampleInput()) as unknown as Record<string, JsonObject[]>;
        const s = startSimulation(copy, this.res(), parseObject(this.currentInput()), parseObject(this.previousInput()), samples);
        this.simDefinition.set(copy);
        this.runId = crypto.randomUUID();
        this.sim.set(s);
        this.logRun(s);
        await this.loadTask();
    }
    catch (e) {
        this.fail(e);
    }
    finally {
        this.busy.set(false);
    } }
    async loadTask() { this.taskSchema.set(null); this.humanInput.set('{}'); const n = this.waitingNode(); if (this.sim()?.status === 'waiting' && n?.kind === 'input') {
        try {
            const schema = await this.resources.formSchema(n.formId, n.formVersion);
            this.taskSchema.set(schema);
        }
        catch (e) {
            this.fail(e);
        }
    } }
    pendingReviewers(n: WorkflowNode): string[] { return [n.assignee, ...(n.additionalApprovers ?? [])].filter(a=>!(this.sim()?.approvedReviewers ?? []).includes(a)); }
    setAdditionalApprovers(value:string) { this.patchNode({additionalApprovers:value.split(',').map(a=>a.trim()).filter(Boolean)}); }
    async resume(outcome: Outcome, data?: JsonObject, reviewer?: string) { const d = this.simDefinition(), s = this.sim(); if (!d || !s || this.busy())
        return; this.busy.set(true); try {
        this.resources.assert();
        const result = resumeSimulation(d, this.res(), s, outcome, data, reviewer);
        this.sim.set(result);
        this.logRun(result);
        await this.loadTask();
    }
    catch (e) {
        this.fail(e);
    }
    finally {
        this.busy.set(false);
    } }
    formSubmit(data: JsonObject) { const schema = this.taskSchema(), d = this.simDefinition(); if (!schema || !d)
        return; try {
        const binding = schema.modelBinding;
        if (binding) {
            const v = this.resources.models().find(m => m.id === d.modelId)?.versions.find(v => v.version === d.modelVersion);
            if (binding.modelId !== d.modelId || binding.modelVersion !== d.modelVersion || !v)
                throw new Error('Input form must match the workflow model and version.');
            void this.resume('completed', this.binding.toRecord(schema, binding, v, data));
        }
        else
            void this.resume('completed', data);
    }
    catch (e) {
        this.fail(e);
    } }
    resumeJson() { try {
        void this.resume('completed', parseObject(this.humanInput()));
    }
    catch (e) {
        this.fail(e);
    } }
}
