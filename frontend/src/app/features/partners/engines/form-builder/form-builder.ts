import { buildOutline, isFormBinding, parseQuickFields, preferredFieldKey, QUICK_FIELD_TYPES, QUICK_PRESETS, type OutlineEntry } from './builder-authoring';
import { FIELD_REGISTRY } from '../../../../core/registry/dynamic-form-field-registry';
import { EngineBindingService, FormBinding, formFields, modelFields, publishedVersion, compatible, detailGroups, autoUuid } from '../../../../core/services/engine-binding.service';
import { DataModelService, ModelField, ModelVersion } from '../../../../core/services/data-models.service';
import { AuthService } from '../../../../core/services/auth.service';
import { ActivatedRoute, Router } from '@angular/router';
import { EngineAccessService } from '../../../../core/services/engine-access.service';
import { FormRepositoryService } from '../../../../core/services/form-repository.service';

import {
  Component,
  HostListener,
  computed,
  effect,
  inject,
  signal
} from '@angular/core';

import { JsonPipe } from '@angular/common';

import {
  DynamicForm
} from '../../../../shared/reusable-components/dynamic-form/dynamic-form';

import {
  FieldPalette
} from '../../../../shared/reusable-components/field-palette/field-palette';

import type {
  PaletteItem
} from '../../../../shared/reusable-components/field-palette/field-palette';

import {
  FormCanvas,
  ROOT_CANVAS,
  resolveCanvasPath,
  sameCanvasContainer
} from '../../../../shared/reusable-components/form-canvas/form-canvas';

import type {
  CanvasAction,
  CanvasContainerRef,
  CanvasMetadataChange
} from '../../../../shared/reusable-components/form-canvas/form-canvas';

import {
  PropertiesPanel
} from '../../../../shared/reusable-components/properties-panel/properties-panel';

import type {
  PropertiesAction
} from '../../../../shared/reusable-components/properties-panel/properties-panel';

import type { RuleScope } from '../../../../shared/reusable-components/rule-builder/rule-builder';

import {
  DynamicFormEngineService
} from '../../../../core/services/dynamic-form-engine.service';

import type {
  FormSchema,
  FieldType,
  FormField,
  FormNode,
  JsonObject
} from '../../../../core/models/dynamic-form-schema.model';


/* ==========================================================
   BUILDER TYPES
   ========================================================== */

type BuilderMode = 'design' | 'preview';
type BuilderPanel = 'binding' | 'palette' | 'properties' | 'quick' | 'outline';

interface BuilderMessage {
  type: 'success' | 'error' | 'info';
  text: string;
}

interface BuilderSnapshot {
  schema: FormSchema;
  binding: FormBinding | null;
  path: CanvasContainerRef[];
  selectedNodeId: string | null;
}

type ReferenceProperty = 'fieldId' | 'nodeId';

type ReferenceVisitor = (
  reference: Record<string, unknown>,
  property: ReferenceProperty
) => void;


/* ==========================================================
   COMPONENT
   ========================================================== */

@Component({
  selector: 'app-form-builder',
  standalone: true,
  imports: [
    JsonPipe,
    DynamicForm,
    FieldPalette,
    FormCanvas,
    PropertiesPanel
  ],
  templateUrl: './form-builder.html',
  host: {
    class: 'block w-full min-w-0'
  }
})
export class FormBuilder {
  private readonly bindingAuth = inject(AuthService);
  readonly clientOrganization = this.bindingAuth.currentOrganization;
  private localRoute=inject(ActivatedRoute);
  private localRouter=inject(Router);
  private localAccess=inject(EngineAccessService);
  private localRepo=inject(FormRepositoryService);
  private localId='';
  private readonly bindingService = inject(EngineBindingService);
  private readonly dataModels = inject(DataModelService);
  readonly binding = signal<FormBinding | null>(null);
  readonly activePanel = signal<BuilderPanel | null>('palette');
  readonly panelTitle = computed(() => ({
    binding: 'Data binding', palette: 'Field palette', properties: 'Properties',
    quick: 'Quick add fields', outline: 'Form outline'
  }[this.activePanel() ?? 'palette']));
  togglePanel(panel: BuilderPanel): void {
    if (this.activePanel() === panel) { this.activePanel.set(null); return; }
    if (panel === 'binding') { void this.openBindings(); return; }
    this.activePanel.set(panel);
  }
  readonly bindingLoading = signal(false);
  readonly bindingError = signal('');
  readonly chosenModel = signal('');
  readonly generationSelection = signal<Record<string,string[]>>({});
  readonly chosenChildren = signal<Record<string,string>>({});
  readonly generationVersion = computed(() => publishedVersion(this.models().find(m => m.id === this.chosenModel())));
  generationFields(version: ModelVersion, fk?: string): ModelField[] {
    return modelFields(version).filter(f => f.id !== fk);
  }
  selectedGenerationIds(key: string, version: ModelVersion, fk?: string): string[] {
    return this.generationSelection()[key+':'+version.version] ?? this.generationFields(version, fk).filter(f => !autoUuid(f, version)).map(f => f.id);
  }
  setGenerationField(key: string, version: ModelVersion, id: string, checked: boolean, fk?: string): void {
    if (this.editingLocked()) return;
    const ids = new Set(this.selectedGenerationIds(key, version, fk));
    if (checked) ids.add(id); else ids.delete(id);
    this.generationSelection.update(all => ({...all, [key+':'+version.version]: [...ids]}));
  }
  setAllGenerationFields(key: string, version: ModelVersion, select: boolean, fk?: string): void {
    if (this.editingLocked()) return;
    const ids = select ? this.generationFields(version, fk).map(f => f.id) : [];
    this.generationSelection.update(all => ({...all, [key+':'+version.version]: ids}));
  }
  generationHint(f: ModelField, version: ModelVersion): string {
    return autoUuid(f, version) ? 'Auto UUID if omitted' : f.required ? 'Required — map or make optional in model' : 'Optional — blank if omitted';
  }
  childSelection(gid: string): string {
    return this.chosenChildren()[gid] ?? this.binding()?.details?.[gid]?.relationshipId ?? '';
  }
  chooseChild(gid: string, rid: string): void {
    this.chosenChildren.update(all => ({...all, [gid]: rid}));
  }
  selectedChild(gid: string) { return this.childChoices().find(c => c.id === this.childSelection(gid)); }
  childVersion(gid: string) {
    const d = this.binding()?.details?.[gid];
    return d ? publishedVersion(this.models().find(m=>m.id===d.modelId),d.modelVersion) : undefined;
  }
  childFormFields(gid: string) {
    const group = this.detailGroups().find(g => g.id === gid);
    return group ? formFields(this.schema().groupTemplates[group.templateId]?.nodes ?? []) : [];
  }
  compatibleChildFields(gid: string, field: import('../../../../core/models/dynamic-form-schema.model').FormField) {
    const v=this.childVersion(gid), d=this.binding()?.details?.[gid];
    const fk=v?.schema.relationships.find(r=>r.id===d?.relationshipId)?.fieldId;
    return v ? this.generationFields(v,fk).filter(f=>compatible(field,f)) : [];
  }
  childFieldMapping(gid: string, id: string): string {
    const fields=this.binding()?.details?.[gid]?.fields;
    return fields && Object.hasOwn(fields,id) ? fields[id] ?? '__temporary__' : '';
  }
  mapChildField(gid: string,id: string,value: string): void {
    if(this.editingLocked()||this.savingDraft()||!this.binding()?.details?.[gid]) return;
    this.undoHistory.update(h=>[...h,this.createSnapshot()].slice(-this.MAX_HISTORY)); this.redoHistory.set([]);
    this.binding.update(b=>{
      const d=b?.details?.[gid]; if(!b||!d)return b;
      const fields={...d.fields}; if(!value)delete fields[id]; else fields[id]=value==='__temporary__'?null:value;
      return {...b,details:{...b.details,[gid]:{...d,fields}}};
    });
  }

  readonly models = computed(() => this.dataModels.models().filter(m => !m.archived && m.versions.length));
  readonly boundVersion = computed(() => publishedVersion(this.models().find(m => m.id === this.binding()?.modelId), this.binding()?.modelVersion));
  readonly availableModelFields = computed(() => { const v=this.boundVersion(); return v ? modelFields(v) : []; });
  readonly rootFormFields = computed(() => formFields(this.schema().nodes));
  readonly bindingErrors = computed(() => this.bindingService.validate(this.schema(), this.binding(), this.models()));
  readonly canUseModels = computed(() => this.localAccess.hasPermission('data_model_designer','view'));
  async openBindings() {
    if (!this.canUseModels()) { this.message.set({type:'error',text:'Data Model view permission is required.'}); return; }
    this.activePanel.set('binding'); this.bindingLoading.set(true); this.bindingError.set('');
    try { await this.dataModels.load(true); this.chosenModel.set(this.binding()?.modelId || this.localRoute.snapshot.queryParamMap.get('modelId') || this.models()[0]?.id || ''); }
    catch(error) { this.bindingError.set(this.dataModels.errorMessage(error)); }
    finally { this.bindingLoading.set(false); }
  }
  bindModel(generate: boolean) {
    if (this.editingLocked() || this.savingDraft() || this.bindingLoading()) return;
    const model=this.models().find(m=>m.id===this.chosenModel()); const version=publishedVersion(model);
    if (!model || !version) return;
    if (generate && this.schema().nodes.length && !confirm('Replace the current form fields, groups and rules with the model fields?')) return;
    if (generate) {
      const base=this.formEngine.cloneSchema(this.schema()); base.nodes=[]; base.rules=[]; base.groupTemplates={};
      if(base.metadata.code==='untitled_form' && base.metadata.name==='Untitled Form') {
        base.metadata.name=version.schema.name+' Form';
        base.metadata.code=version.schema.key+'_form';
      }
      const next=this.bindingService.generate(base,version,model.id,new Set(this.selectedGenerationIds(model.id,version)));
      try { this.assertDesignStructure(next.schema); } catch(error) { this.handleError(error); return; }
      this.commitSchema(next.schema,null,next.binding);
      this.canvasPath.set([ROOT_CANVAS]);
    } else {
      const previous = this.binding();
      const sameModel = previous?.modelId === model.id;
      if (previous && !sameModel && !confirm('Switch models? Existing root and child mappings will be replaced.')) return;
      const fields: Record<string,string|null>={};
      const targets = modelFields(version);
      const occupied = new Set<string>();
      // Preserve manually mapped fields and explicitly temporary fields first.
      for (const field of this.rootFormFields()) {
        if (!sameModel || !previous || !Object.hasOwn(previous.fields, field.id)) continue;
        const oldId = previous.fields[field.id];
        if (oldId === null) { fields[field.id] = null; continue; }
        if (targets.some(f => f.id === oldId && compatible(field, f)) && !occupied.has(oldId)) {
          fields[field.id] = oldId; occupied.add(oldId);
        }
      }
      for (const field of this.rootFormFields()) {
        if (Object.hasOwn(fields, field.id)) continue;
        const match = targets.find(f => f.key === field.key && compatible(field,f) && !occupied.has(f.id));
        if (match) { fields[field.id] = match.id; occupied.add(match.id); }
      }
      const next: FormBinding = {modelId:model.id,modelVersion:version.version,fields};
      if (sameModel && previous?.details) next.details = structuredClone(previous.details);
      this.commitSchema(this.schema(), undefined, next);
    }
  }
  fieldMapping(id:string):string { const b=this.binding(); return b&&Object.hasOwn(b.fields,id) ? b.fields[id] ?? '__temporary__' : ''; }
  compatibleFields(field: import('../../../../core/models/dynamic-form-schema.model').FormField) { return this.availableModelFields().filter(f=>compatible(field,f)); }
  mapField(id:string,value:string) {
    if(this.editingLocked()||this.savingDraft()||!this.binding()) return;
    this.undoHistory.update(h=>[...h,this.createSnapshot()].slice(-this.MAX_HISTORY)); this.redoHistory.set([]);
    this.binding.update(b=>{if(!b)return b; const fields={...b.fields}; if(!value) delete fields[id]; else fields[id]=value==='__temporary__'?null:value; return {...b,fields};});
  }
  unlinkModel() { if(this.editingLocked()||!this.binding()||!confirm('Disconnect the model? This form will become a standalone form.')) return; this.undoHistory.update(h=>[...h,this.createSnapshot()].slice(-this.MAX_HISTORY));this.redoHistory.set([]);this.binding.set(null); }

  // Resolve the actual mapped model field, including fields inside detail layouts.
  readonly selectedMappingId = computed(() => {
    const node = this.selectedNode(), binding = this.binding();
    if (node?.kind !== 'field' || !binding) return undefined;
    const template = [...this.canvasPath()].reverse().find(p => p.kind === 'template');
    if (template?.kind === 'template') {
      const group = this.detailGroups().find(g => g.templateId === template.templateId);
      return group ? binding.details?.[group.id]?.fields[node.id] : undefined;
    }
    return binding.fields[node.id];
  });
  readonly selectedModelField = computed(() => {
    const id = this.selectedMappingId();
    if (!id) return undefined;
    const template = [...this.canvasPath()].reverse().find(p => p.kind === 'template');
    if (template?.kind === 'template') {
      const group = this.detailGroups().find(g => g.templateId === template.templateId);
      const version = group ? this.childVersion(group.id) : undefined;
      return version ? modelFields(version).find(f => f.id === id) : undefined;
    }
    return this.availableModelFields().find(f => f.id === id);
  });

  readonly selectedFieldType = computed<FieldType | null>(() => {
    const node = this.selectedNode();
    return node?.kind === 'field' ? node.type : null;
  });

  readonly allowedControlTypes = computed(() => {
    const model = this.selectedModelField();
    if (!this.selectedFieldType() || (this.selectedMappingId() && !model)) return [];
    return (Object.keys(FIELD_REGISTRY) as FieldType[])
      .filter(type => !model || compatible({type} as FormField, model))
      .map(type => ({type, label: FIELD_REGISTRY[type].label}));
  });

  changeBoundControlType(value: string): void {
    if (this.editingLocked() || this.savingDraft()) return;
    const current = this.selectedNode(), model = this.selectedModelField();
    const option = this.allowedControlTypes().find(o => o.type === value);
    if (current?.kind !== 'field' || !option || current.type === option.type) return;
    if (!confirm('Change control type? Control-specific settings, default value and validation will be reset. The field key, ID and any model mapping will be retained. Review dependent rules after changing type.')) return;
    this.mutateSchema(draft => {
      const nodes = this.getContainerNodes(draft);
      const index = this.getNodeIndex(nodes, current.id);
      const fresh = this.formEngine.createField(option.type, current.label);
      const replacement = {
        ...fresh, id: current.id, key: current.key, layout: current.layout,
        description: current.description, hidden: current.hidden,
        disabled: current.disabled, readOnly: option.type === 'calculated' || (current.type !== 'calculated' && !!current.readOnly),
        validation: { required: model?.type !== 'boolean' && (!!model?.required || !!current.validation?.required) }
      } as FormField;
      nodes[index] = replacement;
      return current.id;
    });
  }

  readonly selectedRow = computed(() => {
    const node = this.selectedNode();
    if (node?.kind === 'layout' && node.type === 'columns') return node;
    const ref = this.activeContainer();
    if (ref.kind !== 'layout') return null;
    const parent = this.resolvedPath().at(-2)?.nodes.find(n => n.id === ref.nodeId);
    return parent?.kind === 'layout' && parent.type === 'columns' ? parent : null;
  });

  setRowColumns(columns: number): void {
    if (this.editingLocked() || columns < 1 || columns > 6) return;
    const row = this.selectedRow();
    if (!row) { this.addLayoutRow(columns); return; }
    this.mutateSchema(draft => {
      const views = resolveCanvasPath(draft, this.canvasPath());
      const target = views.flatMap(v => v.nodes).find(n => n.id === row.id);
      if (target?.kind !== 'layout' || target.type !== 'columns') throw new Error('Row not found.');
      target.columns = columns;
      for (const child of target.children ?? []) {
        child.layout = {...child.layout, columnSpan: Math.min(columns, child.layout?.columnSpan ?? 1)};
      }
      return undefined;
    });
  }

  addLayoutRow(columns: number, includeSelection = true): void {
    if (this.editingLocked() || columns < 1 || columns > 6) return;
    const selected = includeSelection ? this.selectedNode() : null;
    let rowId = '';
    const success = this.mutateSchema(draft => {
      const nodes = this.getContainerNodes(draft);
      const row = this.formEngine.createLayoutNode('columns', 'Row');
      row.columns = columns;
      row.layout = {columnSpan: 12};
      row.children = [];
      rowId = row.id;
      if (selected?.kind === 'field') {
        const index = this.getNodeIndex(nodes, selected.id);
        const field = nodes[index];
        field.layout = {...field.layout, columnSpan: 1};
        row.children.push(field);
        nodes.splice(index, 1, row);
      } else {
        nodes.push(row);
      }
      return row.id;
    });
    if (success) this.handleCanvasNavigation([...this.canvasPath(), {kind: 'layout', nodeId: rowId}]);
  }
  addEditableGrid() {
    if (this.editingLocked()) return;
    // Grids are inserted in the active layout. A bound child template cannot
    // contain another repeating group (the current backend supports one level).
    if (this.binding() && this.getScopeFromPath(this.canvasPath()).kind === 'template') {
      this.message.set({type:'error', text:'Nested grids are not supported in model-bound forms.'}); return;
    }
    let templateId = '';
    const success = this.mutateSchema(draft => {
      const template = this.formEngine.createGroupTemplate('Grid columns');
      templateId = template.id;
      draft.groupTemplates[template.id] = template;
      const group = this.formEngine.createGroupNode(template.id, 'Items', {kind:'manual',minInstances:0,maxInstances:100,initialInstances:1,allowAdd:true,allowRemove:true});
      group.key = this.createUniqueKey('items', this.collectScopeKeys(draft));
      group.layout = {columnSpan:12};
      group.presentation = 'table';
      this.getContainerNodes(draft).push(group);
      return group.id;
    });
    if (success) {
      this.handleCanvasNavigation([...this.canvasPath(), {kind:'template', templateId}]);
      this.activePanel.set('palette');
    }
  }
  readonly detailGroups = computed(()=>detailGroups(this.schema().nodes));
  childChoices() { return this.models().flatMap(m=>{const v=publishedVersion(m);return (v?.schema.relationships??[]).filter(r=>r.targetModelId===this.binding()?.modelId&&r.type==='many-to-one').map(r=>({id:r.id,model:m,version:v!,relationship:r}));}); }
  connectDetail(groupId:string, relationshipId:string, generate = true) {
    if(this.editingLocked()||this.savingDraft()) return;
    const choice=this.childChoices().find(c=>c.id===relationshipId); const group=this.detailGroups().find(g=>g.id===groupId);
    if(!choice||!group||!this.binding()) return;
    const draft=this.formEngine.cloneSchema(this.schema()); const template=draft.groupTemplates[group.templateId];
    const fk=choice.relationship.fieldId;
    let fields: Record<string,string|null> = {};
    if (generate) {
      if(template.nodes.length && !confirm('Replace grid columns with selected child model fields?')) return;
      const selected=new Set(this.selectedGenerationIds(groupId+':'+relationshipId,choice.version,fk));
      selected.delete(fk);
      const generated=this.bindingService.generate({...draft,nodes:[]},choice.version,choice.model.id,selected);
      template.rules=[];
      template.nodes=generated.schema.nodes;
      fields=generated.binding.fields;
      this.commitSchema(draft,null);
    } else {
      for(const field of formFields(template.nodes)) {
        const match=this.generationFields(choice.version,fk).find(f=>f.key===field.key&&compatible(field,f));
        if(match) fields[field.id]=match.id;
      }
      this.undoHistory.update(h=>[...h,this.createSnapshot()].slice(-this.MAX_HISTORY)); this.redoHistory.set([]);
    }
    this.binding.update(b=>b?{...b,details:{...b.details,[groupId]:{modelId:choice.model.id,modelVersion:choice.version.version,relationshipId,fields}}}:b);
  }
  readonly localReady = signal(false);
  readonly savingDraft = signal(false);
  readonly validatingDraft = signal(false);
  readonly savedAt = signal<string | null>(null);
  private readonly loadedContext = signal('');
  private readonly savedFingerprint = signal('');
  private readonly clientContext = computed(() => {
    const session = this.bindingAuth.session();
    return session?.authenticated && session.scope === 'partner' && session.organization?.id
      ? JSON.stringify([session.user?.id, session.partnerId, session.organization.id]) : '';
  });
  readonly contextCurrent = computed(() => !!this.loadedContext() && this.loadedContext() === this.clientContext());
  readonly hasWritePermission = computed(() => this.localAccess.hasPermission('form_builder', this.savedAt() ? 'edit' : 'create'));
  readonly canSaveDraft = computed(() => this.localReady() && this.contextCurrent() && this.hasWritePermission()
    && !this.savingDraft() && !this.importing() && !this.validatingDraft());

  private fingerprint(): string {
    return JSON.stringify({...this.schema(), modelBinding: this.binding()});
  }
  readonly dirty = computed(() => this.localReady() && this.fingerprint() !== this.savedFingerprint());

  readonly autoSave = signal(false);
  private lastAutoAttempt = '';
  private readonly autoSaveEffect = effect(onCleanup => {
    if (!this.autoSave() || !this.localId || !this.dirty() || !this.canSaveDraft()) return;
    const fingerprint = this.fingerprint();
    if (fingerprint === this.lastAutoAttempt) return;
    const timer = setTimeout(() => {
      if (!this.autoSave() || !this.localId || !this.canSaveDraft() || !this.dirty() || this.fingerprint() !== fingerprint) return;
      this.lastAutoAttempt = fingerprint;
      void this.saveLocalDraft();
    }, 1800);
    onCleanup(() => clearTimeout(timer));
  });
  toggleAutoSave() { this.lastAutoAttempt = ''; this.autoSave.update(v => !v); }
  toggleStepSections(){if(this.editingLocked())return;this.mutateSchema(d=>{d.settings.stepSections=!d.settings.stepSections;return undefined;});}

  async ngOnInit() {
    const context = this.clientContext();
    this.loadedContext.set(context);
    try {
      if (!context) throw new Error('Select an active client.');
      this.localId = this.localRoute.snapshot.paramMap.get('id') || '';
      if (this.localId) {
        const record = await this.localRepo.get(this.localId);
        if (!this.contextCurrent()) throw new Error('Client changed. Reopen the form.');
        if (record.isArchived) throw new Error('Restore this archived form before editing.');
        this.assertDesignStructure(record.schema);
        const binding = record.schema.modelBinding === undefined ? this.bindingService.read(this.localId) : record.schema.modelBinding;
        if (binding !== null && !isFormBinding(binding)) throw new Error('Invalid model binding. Reconnect the form.');
        this.schema.set(record.schema);
        this.binding.set(binding);
        this.savedAt.set(record.updatedAt);
        // Legacy local mappings are deliberately dirty until saved to the server.
        this.savedFingerprint.set(JSON.stringify({...record.schema, modelBinding: record.schema.modelBinding ?? null}));
      } else {
        this.savedFingerprint.set(this.fingerprint());
      }
      this.localReady.set(true);
      if (this.binding() || this.localRoute.snapshot.queryParamMap.has('modelId')) await this.openBindings();
    } catch (error) {
      this.message.set({type:'error',text:error instanceof Error && !('status' in error) ? error.message : this.localRepo.errorMessage(error,'Unable to open form.')});
    }
  }

  // Use the live binding signal, never the stale schema.modelBinding property.
  // Drop references to removed nodes without dropping incomplete draft mappings.
  private draftForServer(): FormSchema {
    const schema = this.formEngine.cloneSchema(this.schema());
    const binding = structuredClone(this.binding());
    this.assertDesignStructure(schema);
    if (binding) {
      const rootIds = new Set(formFields(schema.nodes).map(f => f.id));
      binding.fields = Object.fromEntries(Object.entries(binding.fields).filter(([id]) => rootIds.has(id)));
      if (binding.details) {
        const groups = new Map(detailGroups(schema.nodes).map(g => [g.id, g]));
        binding.details = Object.fromEntries(Object.entries(binding.details)
          .filter(([id]) => groups.has(id)).map(([id,d]) => {
            const group = groups.get(id)!;
            const ids = new Set(formFields(schema.groupTemplates[group.templateId].nodes).map(f=>f.id));
            return [id,{...d,fields:Object.fromEntries(Object.entries(d.fields).filter(([nodeId])=>ids.has(nodeId)))}];
          }));
      }
    }
    schema.modelBinding = binding;
    return schema;
  }

  async saveLocalDraft() {
    if (!this.canSaveDraft()) return;
    const creating = !this.localId;
    let created = false;
    this.savingDraft.set(true);
    try {
      const schema = this.draftForServer();
      const record = await this.localRepo.save(this.localId, schema, this.savedAt() ?? undefined);
      if (!this.contextCurrent()) throw new Error('Client changed while saving. Reopen the form.');
      this.localId = record.id;
      this.schema.set(record.schema);
      this.binding.set(record.schema.modelBinding ?? null);
      this.savedAt.set(record.updatedAt);
      this.savedFingerprint.set(this.fingerprint());
      this.message.set({type:'success',text:'Draft saved to server.'});
      created = creating;
    } catch (error) {
      this.message.set({type:'error',text:error instanceof Error && !('status' in error) ? error.message : this.localRepo.errorMessage(error,'Unable to save form. Check permissions and form metadata.')});
    } finally {
      this.savingDraft.set(false);
    }
    // The create URL must not survive a successful create; refresh would start a
    // brand-new form and could create a duplicate record.
    if (created && this.contextCurrent()) {
      const route = this.localAccess.hasPermission('form_builder','edit')
        ? ['/partner/engines/form-builder/edit', this.localId] : ['/partner/engines/form-builder'];
      await this.localRouter.navigate(route, {replaceUrl:true});
    }
  }

  async validateForPublish() {
    if (!this.localReady() || !this.contextCurrent() || this.importing() || this.savingDraft() || this.validatingDraft()) return;
    if (!this.validateDefinition(false, false)) return;
    this.validatingDraft.set(true);
    try {
      await this.localRepo.validate(this.draftForServer());
      if (!this.contextCurrent()) throw new Error('Client changed. Reopen the form.');
      this.message.set({type:'success',text:'Form passed server publish validation. Save the draft before publishing.'});
    } catch (error) {
      this.message.set({type:'error',text:error instanceof Error && !('status' in error) ? error.message : this.localRepo.errorMessage(error,'Server validation failed.')});
    } finally { this.validatingDraft.set(false); }
  }

  canLeave(): boolean {
    if (this.savingDraft() || this.importing()) return false;
    return !this.dirty() || confirm('Leave this form without saving your changes?');
  }
  @HostListener('window:beforeunload', ['$event'])
  warnBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.dirty() || this.savingDraft() || this.importing()) {
      event.preventDefault();
      event.returnValue = '';
    }
  }
  @HostListener('document:keydown', ['$event'])
  handleShortcut(event: KeyboardEvent): void {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 's') {
      event.preventDefault(); void this.saveLocalDraft(); return;
    }
    if (event.target instanceof HTMLElement && (event.target.isContentEditable || ['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName))) return;
    if (this.editingLocked()) return;
    if (key === 'z' || key === 'y') {
      event.preventDefault();
      if (key === 'y' || event.shiftKey) this.redo(); else this.undo();
    }
  }
  readonly canOpenRuleEngine = computed(() => this.localAccess.hasPermission('rule_engine','view'));
  openCentralRules() { if (this.canOpenRuleEngine()) void this.localRouter.navigate(['/partner/engines/rule-engine']); }
  backToForms() { void this.localRouter.navigate(['/partner/engines/form-builder']); }

  readonly quickText = signal('');
  readonly quickPresets = QUICK_PRESETS;
  readonly quickTypes = QUICK_FIELD_TYPES.join(', ');
  readonly quickResult = computed(() => parseQuickFields(this.quickText()));
  loadQuickPreset(fields: string): void {
    if (this.editingLocked()) return;
    if (this.quickText().trim() && !confirm('Replace the current Quick Add text with this preset?')) return;
    this.quickText.set(fields);
  }
  addQuickFields(): void {
    const result = this.quickResult();
    if (this.editingLocked() || result.errors.length || !result.fields.length) return;
    if (this.mutateSchema(draft => {
      const nodes = this.getContainerNodes(draft);
      const usedKeys = this.collectScopeKeys(draft);
      for (const spec of result.fields) {
        const field = this.formEngine.createField(spec.type, spec.label);
        field.key = this.createUniqueKey(preferredFieldKey(spec.label), usedKeys);
        field.validation = {...field.validation, required:spec.required};
        if (field.type === 'select' || field.type === 'multiSelect' || field.type === 'radio') {
          field.config.source = { kind:'static', options:spec.options.map(label=>({label,value:label})) };
        }
        nodes.push(field);
      }
      return nodes.at(-1)?.id;
    })) {
      this.quickText.set('');
      this.message.set({type:'success',text:result.fields.length + ' fields added. ' + (this.binding() ? 'Map new fields in Data binding before publishing.' : 'Select a field to configure its properties.')});
    }
  }

  readonly outlineSearch = signal('');
  readonly outline = computed(() => buildOutline(this.schema()));
  readonly filteredOutline = computed(() => {
    const query = this.outlineSearch().trim().toLowerCase();
    return this.outline().filter(e => (e.label + ' ' + e.key + ' ' + e.type + ' ' + e.location).toLowerCase().includes(query));
  });
  selectOutline(entry: OutlineEntry): void {
    if (this.editingLocked()) return;
    this.handleCanvasNavigation(entry.path);
    this.handleNodeSelection(entry.id);
  }


  /* ========================================================
     DEPENDENCY INJECTION
     ======================================================== */

  private readonly formEngine = inject(
    DynamicFormEngineService
  );


  /* ========================================================
     CONSTANTS
     ======================================================== */

  private readonly MAX_HISTORY = 50;

  private readonly MAX_IMPORT_BYTES = 1024 * 1024;

  private readonly RESERVED_KEYS = new Set([
    '__proto__',
    'prototype',
    'constructor',
    'instanceId'
  ]);

  readonly paletteId = 'form-field-palette';

  readonly canvasId = 'form-canvas-root';

  readonly connectedDropLists = computed(() => [...this.activeView().nodes.filter(n => n.kind === 'layout' && n.type === 'columns').map(n => this.canvasId + '-row-' + n.id), this.canvasId]);


  /* ========================================================
     MASTER SCHEMA

     This is the only authoritative design state.
     Reusable components receive this schema as input.
     ======================================================== */

  readonly schema = signal<FormSchema>(
    this.formEngine.createEmptySchema()
  );


  /* ========================================================
     BUILDER STATE
     ======================================================== */

  readonly mode = signal<BuilderMode>('design');

  readonly selectedNodeId = signal<string | null>(null);

  readonly canvasPath = signal<CanvasContainerRef[]>([
    ROOT_CANVAS
  ]);

readonly message = signal<BuilderMessage | null>(null);

  readonly previewData = signal<JsonObject | null>(null);

  readonly importing = signal(false);


  /* ========================================================
     ACTIVE CONTAINER AND SELECTION
     ======================================================== */

  readonly resolvedPath = computed(() =>
    resolveCanvasPath(
      this.schema(),
      this.canvasPath()
    )
  );

  readonly activeView = computed(() => {
    const views = this.resolvedPath();
    return views[views.length - 1];
  });

  readonly activeContainer = computed(
    () => this.activeView().reference
  );

  readonly selectedNode = computed<FormNode | null>(() => {

    const id = this.selectedNodeId();

    return this.activeView().nodes.find(
      node => node.id === id
    ) ?? null;

  });

/* ========================================================
     EDITING LOCK

     Prevent conflicting schema modifications while
     importing or previewing a form.
     ======================================================== */

  readonly editingLocked = computed(() =>
    !this.localReady() || !this.contextCurrent() || !this.hasWritePermission()
    || this.savingDraft() || this.validatingDraft() || this.importing()
    || this.mode() !== 'design'
  );


  /* ========================================================
     UNDO / REDO HISTORY
     ======================================================== */

  private readonly undoHistory = signal<BuilderSnapshot[]>([]);

  private readonly redoHistory = signal<BuilderSnapshot[]>([]);

  readonly canUndo = computed(() =>
    this.undoHistory().length > 0
  );

  readonly canRedo = computed(() =>
    this.redoHistory().length > 0
  );


  /* ========================================================
     BUILDER STATISTICS

     Count definitions, not generated runtime instances.
     Each shared template is counted only once.
     ======================================================== */

  readonly statistics = computed(() => {

    const schema = this.schema();

    let fields = 0;
    let groups = 0;
    let layouts = 0;
    let rules = schema.rules.length;

    const countNode = (node: FormNode): void => {
      switch (node.kind) {
        case 'field':
          fields++;
          break;

        case 'group':
          groups++;
          break;

        case 'layout':
          layouts++;
          break;
      }
    };

    this.walkNodes(schema.nodes, countNode);

    for (const template of Object.values(schema.groupTemplates)) {

      this.walkNodes(template.nodes, countNode);

      rules += template.rules.length;

    }

    return {
      fields,
      groups,
      layouts,
      rules,
      templates: Object.keys(schema.groupTemplates).length
    };

  });


  /* ========================================================
     GENERAL TREE UTILITIES
     ======================================================== */

  private walkNodes(
    nodes: readonly FormNode[],
    visit: (node: FormNode) => void
  ): void {

    for (const node of nodes) {

      visit(node);

      if (node.kind === 'layout') {
        this.walkNodes(node.children ?? [], visit);
      }

    }

  }


  private getScopeFromPath(
    path: readonly CanvasContainerRef[]
  ): RuleScope {

    for (let index = path.length - 1; index >= 0; index--) {

      const reference = path[index];

      if (reference.kind === 'template') {
        return {
          kind: 'template',
          templateId: reference.templateId
        };
      }

    }

    return { kind: 'root' };

  }


  private getScopeNodes(
    schema: FormSchema,
    path: readonly CanvasContainerRef[]
  ): FormNode[] {

    const scope = this.getScopeFromPath(path);

    if (scope.kind === 'root') {
      return schema.nodes;
    }

    const template = schema.groupTemplates[scope.templateId];

    if (!template) {
      throw new Error('The active group template no longer exists.');
    }

    return template.nodes;

  }


  /* ========================================================
     RESOLVE MUTABLE CONTAINER

     Returns the actual node array belonging to the active
     root form, group template or layout inside a cloned schema.
     ======================================================== */

  private getContainerNodes(
    draft: FormSchema,
    container: CanvasContainerRef = this.activeContainer()
  ): FormNode[] {

    const path = this.canvasPath();

    const views = resolveCanvasPath(draft, path);

    if (views.length !== path.length) {
      throw new Error('The active canvas path is no longer valid.');
    }

    const current = views[views.length - 1];

    if (!sameCanvasContainer(current.reference, container)) {
      throw new Error('The requested canvas container is not active.');
    }

    switch (container.kind) {

      case 'root':
        return draft.nodes;

      case 'template': {

        const template =
          draft.groupTemplates[container.templateId];

        if (!template) {
          throw new Error('Group template not found.');
        }

        return template.nodes;

      }

      case 'layout': {

        const parent = views[views.length - 2];

        const layout = parent?.nodes.find(
          node => node.id === container.nodeId
        );

        if (
          !layout
          || layout.kind !== 'layout'
          || (
            layout.type !== 'section'
            && layout.type !== 'columns'
          )
        ) {
          throw new Error('Layout container not found.');
        }

        layout.children ??= [];

        return layout.children;

      }

    }

  }


  /* ========================================================
     FIND A NODE IN THE ACTIVE CONTAINER
     ======================================================== */

  private getNodeIndex(
    nodes: readonly FormNode[],
    nodeId: string
  ): number {

    const index = nodes.findIndex(
      node => node.id === nodeId
    );

    if (index < 0) {
      throw new Error('The selected element no longer exists.');
    }

    return index;

  }


  /* ========================================================
     DATA KEY MANAGEMENT

     Layouts share their owning data scope.

     Group templates introduce independent data scopes.
     ======================================================== */

  private isValidDataKey(key: string): boolean {

    return (
      /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key)
      && !this.RESERVED_KEYS.has(key)
    );

  }


  private collectScopeKeys(
    schema: FormSchema,
    excludeNodeId?: string
  ): Set<string> {

    const keys = new Set<string>();

    const nodes = this.getScopeNodes(
      schema,
      this.canvasPath()
    );

    this.walkNodes(nodes, node => {

      if (
        node.kind !== 'layout'
        && node.id !== excludeNodeId
      ) {
        keys.add(node.key);
      }

    });

    return keys;

  }


  private createUniqueKey(
    preferred: string,
    usedKeys: Set<string>
  ): string {

    let base = preferred
      .trim()
      .replace(/[^a-zA-Z0-9_]/g, '_');

    if (!base) {
      base = 'field';
    }

    if (!/^[a-zA-Z_]/.test(base)) {
      base = `field_${base}`;
    }

    if (this.RESERVED_KEYS.has(base)) {
      base = `field_${base}`;
    }

    let key = base;

    let suffix = 2;

    while (
      usedKeys.has(key)
      || !this.isValidDataKey(key)
    ) {
      key = `${base}_${suffix++}`;
    }

    usedKeys.add(key);

    return key;

  }


  /* ========================================================
     HISTORY SNAPSHOT
     ======================================================== */

  private createSnapshot(): BuilderSnapshot {

    return {
      schema: this.formEngine.cloneSchema(
        this.schema()
      ),
      binding: structuredClone(this.binding()),
      path: structuredClone(
        this.canvasPath()
      ),
      selectedNodeId: this.selectedNodeId()
    };

  }


  /* ========================================================
     NORMALIZE NAVIGATION AND SELECTION

     Used after mutations, import and undo/redo.
     ======================================================== */

  private normalizeNavigation(): void {

    const views = resolveCanvasPath(
      this.schema(),
      this.canvasPath()
    );

    if (views.length !== this.canvasPath().length) {

      this.canvasPath.set(
        views.map(view => view.reference)
      );

    }

    const current = views[views.length - 1];

    const selectedId = this.selectedNodeId();

    if (
      selectedId
      && !current.nodes.some(node => node.id === selectedId)
    ) {
      this.selectedNodeId.set(null);
    }

  }


  /* ========================================================
     COMMIT MASTER SCHEMA

     All successful design modifications pass through here.
     ======================================================== */

  private commitSchema(
    next: FormSchema,
    selection?: string | null,
    nextBinding: FormBinding | null = this.binding()
  ): void {

    if (
      JSON.stringify(this.schema()) === JSON.stringify(next)
      && JSON.stringify(this.binding()) === JSON.stringify(nextBinding)
    ) {

      if (selection !== undefined) {
        this.selectedNodeId.set(selection);
      }

      this.normalizeNavigation();

      this.message.set(null);

      return;

    }

    this.undoHistory.update(history => [
      ...history,
      this.createSnapshot()
    ].slice(-this.MAX_HISTORY));

    this.redoHistory.set([]);

    this.schema.set(next);
    this.binding.set(nextBinding);

    if (selection !== undefined) {
      this.selectedNodeId.set(selection);
    }

    this.previewData.set(null);

    this.message.set(null);

    this.normalizeNavigation();

  }


  /* ========================================================
     IMMUTABLE SCHEMA MUTATION

     The callback returns:
     - string: select that node
     - null: clear selection
     - undefined: preserve current selection

     Failed changes never enter the history.
     ======================================================== */

  private mutateSchema(
    update: (
      draft: FormSchema
    ) => string | null | undefined
  ): boolean {

    try {

      const draft = this.formEngine.cloneSchema(
        this.schema()
      );

      const selection = update(draft);

      // Structural checks only.
      // Full engine validation is performed before Preview
      // or when the user clicks Validate.

      this.assertDesignStructure(draft);

      this.commitSchema(draft, selection);

      return true;

    } catch (error) {

      this.handleError(error);

      return false;

    }

  }


  /* ========================================================
     RESTORE HISTORY SNAPSHOT
     ======================================================== */

  private restoreSnapshot(
    snapshot: BuilderSnapshot
  ): void {

    this.schema.set(snapshot.schema);
    this.binding.set(snapshot.binding);

    this.canvasPath.set(snapshot.path);

    this.selectedNodeId.set(snapshot.selectedNodeId);

    this.previewData.set(null);

    this.message.set(null);

    this.normalizeNavigation();

  }


  /* ========================================================
     UNDO
     ======================================================== */

  undo(): void {

    if (this.editingLocked()) {
      return;
    }

    const history = this.undoHistory();

    const snapshot = history[history.length - 1];

    if (!snapshot) {
      return;
    }

    this.redoHistory.update(items => [
      ...items,
      this.createSnapshot()
    ].slice(-this.MAX_HISTORY));

    this.undoHistory.set(
      history.slice(0, -1)
    );

    this.restoreSnapshot(snapshot);

  }


  /* ========================================================
     REDO
     ======================================================== */

  redo(): void {

    if (this.editingLocked()) {
      return;
    }

    const history = this.redoHistory();

    const snapshot = history[history.length - 1];

    if (!snapshot) {
      return;
    }

    this.undoHistory.update(items => [
      ...items,
      this.createSnapshot()
    ].slice(-this.MAX_HISTORY));

    this.redoHistory.set(
      history.slice(0, -1)
    );

    this.restoreSnapshot(snapshot);

  }


  /* ========================================================
     CANVAS NAVIGATION
     ======================================================== */

  handleCanvasNavigation(
    path: CanvasContainerRef[]
  ): void {

    if (this.editingLocked()) {
      return;
    }

    const views = resolveCanvasPath(
      this.schema(),
      path
    );

    if (views.length !== path.length) {

      this.handleError(
        new Error('Unable to open the requested container.')
      );

      return;

    }

    this.canvasPath.set(
      views.map(view => view.reference)
    );

    this.selectedNodeId.set(null);

    this.message.set(null);

  }


  /* ========================================================
     NODE SELECTION
     ======================================================== */

  handleNodeSelection(
    nodeId: string | null
  ): void {

    if (this.editingLocked()) {
      return;
    }

    if (nodeId === null) {

      this.selectedNodeId.set(null);

      return;

    }

    if (
      this.activeView().nodes.some(
        node => node.id === nodeId
      )
    ) {
      this.selectedNodeId.set(nodeId);
      this.activePanel.set('properties');
    }

  }


  /* ========================================================
     FIELD PALETTE CLICK-TO-ADD

     Click-to-add inserts into the currently open container,
     not always into the root form.
     ======================================================== */

  handlePaletteSelection(
    item: PaletteItem
  ): void {

    if (this.editingLocked()) {
      return;
    }

    this.handleCanvasAction({
      kind: 'insert',
      container: this.activeContainer(),
      item,
      index: this.activeView().nodes.length
    });

  }


  /* ========================================================
     CREATE NEW SCHEMA NODE

     Field definitions are created by the existing engine.
     ======================================================== */

  private createNodeFromPalette(
    draft: FormSchema,
    item: PaletteItem
  ): FormNode {

    let node: FormNode;

    switch (item.kind) {

      case 'field':

        node = this.formEngine.createField(item.type);

        break;

      case 'layout':

        node = this.formEngine.createLayoutNode(
          item.type,
          item.label
        );

        break;

      case 'group': {

        const template = this.formEngine.createGroupTemplate(
          'Group Details'
        );

        draft.groupTemplates[template.id] = template;

        node = this.formEngine.createGroupNode(
          template.id,
          'New Group',
          {
            kind: 'manual',
            minInstances: 1,
            maxInstances: 20,
            initialInstances: 1,
            allowAdd: true,
            allowRemove: true
          }
        );

        break;

      }

      default:

        throw new Error('Unsupported palette element.');

    }

    if (node.kind !== 'layout') {

      node.key = this.createUniqueKey(
        node.key,
        this.collectScopeKeys(draft)
      );

    }

    return node;

  }


  /* ========================================================
     CANVAS ACTION HANDLER

     Supports:
     - insertion
     - reordering
     - duplication
     - deletion
     ======================================================== */

  handleCanvasAction(
    action: CanvasAction
  ): void {

    if (this.editingLocked()) {
      return;
    }

    this.mutateSchema(draft => {

      const nodes = this.getContainerNodes(
        draft,
        action.container
      );

      switch (action.kind) {

        /* ==================================================
           INSERT NEW ELEMENT
           ================================================== */

        case 'rowDrop': {
          const rowNodes = (id?: string): FormNode[] => {
            if (!id) return nodes;
            const row = nodes.find(n => n.id === id);
            if (!row || row.kind !== 'layout' || row.type !== 'columns') throw new Error('Row not found.');
            return row.children ?? (row.children = []);
          };
          const target = rowNodes(action.rowId);
          let node: FormNode;
          if (action.item) node = this.createNodeFromPalette(draft, action.item);
          else {
            const source = rowNodes(action.sourceRowId);
            const index = source.findIndex(n => n.id === action.nodeId);
            if (index < 0 || source[index].kind === 'layout') throw new Error('Invalid field move.');
            [node] = source.splice(index, 1);
          }
          target.splice(Math.max(0, Math.min(target.length, action.index)), 0, node);
          return action.rowId ?? node.id;
        }
        case 'insert': {

          if (!Number.isInteger(action.index)) {
            throw new Error('Invalid insertion position.');
          }

          const node = this.createNodeFromPalette(
            draft,
            action.item
          );

          const index = Math.max(
            0,
            Math.min(nodes.length, action.index)
          );

          nodes.splice(index, 0, node);

          return node.id;

        }


        /* ==================================================
           MOVE EXISTING ELEMENT
           ================================================== */

        case 'move': {

          const fromIndex = this.getNodeIndex(
            nodes,
            action.nodeId
          );

          if (
            !Number.isInteger(action.toIndex)
            || action.toIndex < 0
            || action.toIndex >= nodes.length
          ) {
            throw new Error('Invalid destination position.');
          }

          if (fromIndex === action.toIndex) {
            return undefined;
          }

          const [node] = nodes.splice(fromIndex, 1);

          nodes.splice(action.toIndex, 0, node);

          return node.id;

        }


        /* ==================================================
           DUPLICATE ELEMENT
           ================================================== */

        case 'duplicate': {

          const index = this.getNodeIndex(
            nodes,
            action.nodeId
          );

          const copy = this.duplicateNodeDefinition(
            draft,
            nodes[index]
          );

          nodes.splice(index + 1, 0, copy);

          return copy.id;

        }


        /* ==================================================
           REMOVE ELEMENT
           ================================================== */

        case 'remove': {

          this.removeNodeDefinition(
            draft,
            nodes,
            action.nodeId
          );

          return this.selectedNodeId() === action.nodeId
            ? null
            : undefined;

        }

      }

    });

  }


  /* ========================================================
     REFERENCE VISITOR

     Visits field and node references contained in
     rules, calculations, group conditions and source
     parameters.

     Literal values are intentionally not treated as
     field references.
     ======================================================== */

  private visitReferences(
    value: unknown,
    visit: ReferenceVisitor
  ): void {

    if (Array.isArray(value)) {

      for (const item of value) {
        this.visitReferences(item, visit);
      }

      return;

    }

    if (
      typeof value !== 'object'
      || value === null
    ) {
      return;
    }

    const object = value as Record<string, unknown>;

    // These contain literal data rather than references.

    if (
      object['kind'] === 'literal'
      || object['kind'] === 'constant'
    ) {
      return;
    }

    // setValue contains arbitrary JSON.
    // Only its target is a field reference.

    if (object['kind'] === 'setValue') {

      this.visitReferences(
        object['target'],
        visit
      );

      return;

    }

    const scope = object['scope'];

    if (
      scope === 'root'
      || scope === 'currentGroup'
      || scope === 'parentGroup'
    ) {

      if (typeof object['fieldId'] === 'string') {
        visit(object, 'fieldId');
      }

      if (typeof object['nodeId'] === 'string') {
        visit(object, 'nodeId');
      }

    }

    for (const child of Object.values(object)) {
      this.visitReferences(child, visit);
    }

  }


  /* ========================================================
     VISIT REFERENCES INSIDE NODE CONFIGURATIONS
     ======================================================== */

  private visitNodeReferences(
    node: FormNode,
    visit: ReferenceVisitor
  ): void {

    if (node.kind === 'field') {

      this.visitReferences(
        node.config,
        visit
      );

    } else if (node.kind === 'group') {

      this.visitReferences(
        node.generation,
        visit
      );

    }

  }


  /* ========================================================
     VISIT ALL DESIGN REFERENCES
     ======================================================== */

  private visitSchemaReferences(
    schema: FormSchema,
    visit: ReferenceVisitor
  ): void {

    this.visitReferences(
      schema.rules,
      visit
    );

    this.walkNodes(schema.nodes, node => {
      this.visitNodeReferences(node, visit);
    });

    for (const template of Object.values(schema.groupTemplates)) {

      this.visitReferences(
        template.rules,
        visit
      );

      this.walkNodes(template.nodes, node => {
        this.visitNodeReferences(node, visit);
      });

    }

  }


  /* ========================================================
     DUPLICATE NODE DEFINITION

     New node IDs and data keys are generated.

     A duplicated group continues referencing its existing
     shared template.

     References between duplicated nodes in the same
     scope are remapped to their new IDs.
     ======================================================== */

  private duplicateNodeDefinition(
    draft: FormSchema,
    original: FormNode
  ): FormNode {

    const copy = structuredClone(original);

    const idMap = new Map<string, string>();

    const usedKeys = this.collectScopeKeys(draft);

    const scope = this.getScopeFromPath(
      this.canvasPath()
    );


    // Generate independent IDs and data keys.

    this.walkNodes([copy], node => {

      const previousId = node.id;

      const nextId = crypto.randomUUID();

      idMap.set(previousId, nextId);

      node.id = nextId;

      if (node.kind !== 'layout') {

        node.key = this.createUniqueKey(
          `${node.key}_copy`,
          usedKeys
        );

      }

    });


    // Remap references between nodes within the copied tree.

    this.walkNodes([copy], node => {

      this.visitNodeReferences(
        node,
        (reference, property) => {

          const referenceScope = reference['scope'];

          const belongsToCopiedScope =
            scope.kind === 'root'
              ? referenceScope === 'root'
              : referenceScope === 'currentGroup';

          if (!belongsToCopiedScope) {
            return;
          }

          const oldId = reference[property];

          if (typeof oldId !== 'string') {
            return;
          }

          const newId = idMap.get(oldId);

          if (newId) {
            reference[property] = newId;
          }

        }
      );

    });

    copy.label = `${original.label} (copy)`;

    return copy;

  }


  /* ========================================================
     FIND REACHABLE GROUP TEMPLATES

     A template is reachable if a group in the root form,
     or another reachable template, references it.
     ======================================================== */

  private getReachableTemplates(
    schema: FormSchema
  ): Set<string> {

    const reachable = new Set<string>();

    const visitNodes = (
      nodes: readonly FormNode[]
    ): void => {

      this.walkNodes(nodes, node => {

        if (node.kind !== 'group') {
          return;
        }

        const templateId = node.templateId;

        if (reachable.has(templateId)) {
          return;
        }

        const template =
          schema.groupTemplates[templateId];

        if (!template) {
          return;
        }

        reachable.add(templateId);

        visitNodes(template.nodes);

      });

    };

    visitNodes(schema.nodes);

    return reachable;

  }


  /* ========================================================
     REMOVE NODE WITH DEPENDENCY PROTECTION

     The operation is performed on a cloned schema.

     If remaining rules or configurations still reference
     a removed node, the entire operation is rejected.
     ======================================================== */

  private removeNodeDefinition(
    draft: FormSchema,
    nodes: FormNode[],
    nodeId: string
  ): void {

    const index = this.getNodeIndex(nodes, nodeId);

    const before = this.getReachableTemplates(draft);

    const removedIds = new Set<string>();

    const removed = nodes[index];


    // Collect the selected node and any layout descendants.

    this.walkNodes([removed], node => {
      removedIds.add(node.id);
    });


    // Remove the selected definition.

    nodes.splice(index, 1);


    // Remove group templates that became unreachable
    // because of this deletion.
    //
    // Templates still referenced elsewhere are retained.

    const after = this.getReachableTemplates(draft);

    for (const templateId of before) {

      if (after.has(templateId)) {
        continue;
      }

      const template =
        draft.groupTemplates[templateId];

      if (!template) {
        continue;
      }

      this.walkNodes(template.nodes, node => {
        removedIds.add(node.id);
      });

      delete draft.groupTemplates[templateId];

    }


    // Check only references that remain after the deletion.

    let referencedId: string | null = null;

    this.visitSchemaReferences(
      draft,
      (reference, property) => {

        const id = reference[property];

        if (
          typeof id === 'string'
          && removedIds.has(id)
        ) {
          referencedId = id;
        }

      }
    );

    if (referencedId !== null) {

      throw new Error(
        'This element or one of its descendants is still '
        + 'referenced by a rule, formula, group condition '
        + 'or registered data source. Remove the related '
        + 'reference before deleting the element.'
      );

    }

  }


  /* ========================================================
     FORM METADATA FROM CANVAS
     ======================================================== */

  handleMetadataChange(
    change: CanvasMetadataChange
  ): void {

    if (this.editingLocked()) {
      return;
    }

    this.mutateSchema(draft => {

      const value = change.value.trim();

      if (
        change.property === 'name'
        && !value
      ) {
        throw new Error('The form name cannot be empty.');
      }

      draft.metadata[change.property] = value;

      return undefined;

    });

  }


  /* ========================================================
     REPLACE SELECTED NODE

     Used by PropertiesPanel.

     Structural ownership stays with FormBuilder.
     PropertiesPanel cannot replace a group's template
     or overwrite a layout's child nodes.
     ======================================================== */

  private replaceNode(
    draft: FormSchema,
    nodeId: string,
    updated: FormNode
  ): void {

    const nodes = this.getContainerNodes(draft);

    const index = this.getNodeIndex(nodes, nodeId);

    const current = nodes[index];

    const replacement = structuredClone(updated);

    if (
      replacement.id !== current.id
      || replacement.kind !== current.kind
    ) {
      throw new Error('The element identity cannot be changed.');
    }

    if (
      current.kind === 'field'
      && replacement.kind === 'field'
      && current.type !== replacement.type
    ) {
      throw new Error('The field type cannot be changed here.');
    }

    if (
      current.kind === 'group'
      && replacement.kind === 'group'
    ) {
      replacement.templateId = current.templateId;
    }

    if (
      current.kind === 'layout'
      && replacement.kind === 'layout'
    ) {

      if (replacement.type !== current.type) {
        throw new Error('The layout type cannot be changed here.');
      }

      // Preserve the actual structural children.

      if (current.children !== undefined) {
        replacement.children = current.children;
      } else {
        delete replacement.children;
      }

    }

    if (replacement.kind !== 'layout') {

      if (!this.isValidDataKey(replacement.key)) {
        throw new Error('Invalid or reserved data key.');
      }

      const existingKeys = this.collectScopeKeys(
        draft,
        nodeId
      );

      if (existingKeys.has(replacement.key)) {
        throw new Error(
          'Another element in this data scope already '
          + 'uses the same key.'
        );
      }

    }

    if (!replacement.label.trim()) {
      throw new Error('The element label cannot be empty.');
    }

    nodes[index] = replacement;

  }


  /* ========================================================
     PROPERTIES PANEL ACTION HANDLER
     ======================================================== */

  handlePropertiesAction(
    action: PropertiesAction
  ): void {

    if (this.editingLocked()) {
      return;
    }


    this.mutateSchema(draft => {

      switch (action.kind) {

        /* ==================================================
           UPDATE SELECTED NODE
           ================================================== */

        case 'updateNode':

          if (this.selectedNodeId() !== action.nodeId) {
            throw new Error('The selected element has changed.');
          }

          this.replaceNode(
            draft,
            action.nodeId,
            action.node
          );

          return action.nodeId;


        /* ==================================================
           UPDATE FORM METADATA
           ================================================== */

        case 'updateMetadata':

          draft.metadata = {
            ...draft.metadata,
            ...action.patch
          };

          return undefined;


        /* ==================================================
           UPDATE FORM SETTINGS
           ================================================== */

        case 'updateSettings':

          draft.settings = {
            ...draft.settings,
            ...action.patch
          };

          return undefined;


        /* ==================================================
           RENAME SHARED GROUP TEMPLATE
           ================================================== */

        case 'renameTemplate': {

          const selected = this.selectedNode();

          if (
            selected?.kind !== 'group'
            || selected.templateId !== action.templateId
          ) {
            throw new Error('The selected template has changed.');
          }

          const template =
            draft.groupTemplates[action.templateId];

          if (!template) {
            throw new Error('Group template not found.');
          }

          const name = action.name.trim();

          if (!name) {
            throw new Error('The template name cannot be empty.');
          }

          template.name = name;

          return undefined;

        }

      }

    });

  }


  /* ========================================================
     BASIC DESIGN STRUCTURE VALIDATION

     This is not a replacement for engine validation.

     These checks protect the builder's assumptions about
     node identity, group references and data scopes.
     ======================================================== */

  private isRecord(
    value: unknown
  ): value is Record<string, unknown> {

    return (
      typeof value === 'object'
      && value !== null
      && !Array.isArray(value)
    );

  }


  private assertDesignStructure(
    schema: FormSchema
  ): void {

    if (
      schema.schemaVersion !== 1
      || !this.isRecord(schema.metadata)
      || !this.isRecord(schema.settings)
      || !Array.isArray(schema.nodes)
      || !Array.isArray(schema.rules)
      || !this.isRecord(schema.groupTemplates)
    ) {
      throw new Error('Invalid form schema structure.');
    }

    const globalIds = new Set<string>();


    const checkNodes = (
      nodes: FormNode[],
      scopeKeys: Set<string>,
      depth = 0
    ): void => {

      if (!Array.isArray(nodes)) {
        throw new Error('Invalid form node collection.');
      }

      if (depth > 16) {
        throw new Error('Maximum layout nesting depth exceeded.');
      }

      for (const node of nodes) {

        if (
          !node
          || typeof node !== 'object'
          || typeof node.id !== 'string'
          || !node.id.trim()
          || typeof node.label !== 'string'
        ) {
          throw new Error('Invalid form node definition.');
        }

        if (globalIds.has(node.id)) {
          throw new Error(`Duplicate node ID: ${node.id}`);
        }

        globalIds.add(node.id);

        switch (node.kind) {

          case 'field':
          case 'group':

            if (
              typeof node.key !== 'string'
              || !this.isValidDataKey(node.key)
            ) {
              throw new Error(
                `Invalid data key on element: ${node.label}`
              );
            }

            if (scopeKeys.has(node.key)) {
              throw new Error(
                `Duplicate data key in the same scope: ${node.key}`
              );
            }

            scopeKeys.add(node.key);

            if (node.kind === 'group') {

              if (
                typeof node.templateId !== 'string'
                || !Object.prototype.hasOwnProperty.call(
                  schema.groupTemplates,
                  node.templateId
                )
              ) {
                throw new Error(
                  `Missing group template for: ${node.label}`
                );
              }

            }

            break;

          case 'layout':

            if (node.children !== undefined) {

              checkNodes(
                node.children,
                scopeKeys,
                depth + 1
              );

            }

            break;

          default:

            throw new Error('Unsupported form node kind.');

        }

      }

    };


    // Root form data scope.

    checkNodes(
      schema.nodes,
      new Set<string>()
    );


    // Each reusable group template has its own data scope.

    for (
      const [templateId, template]
      of Object.entries(schema.groupTemplates)
    ) {

      if (
        this.RESERVED_KEYS.has(templateId)
        || !template
        || template.id !== templateId
        || !Array.isArray(template.nodes)
        || !Array.isArray(template.rules)
      ) {
        throw new Error(
          `Invalid group template: ${templateId}`
        );
      }

      checkNodes(
        template.nodes,
        new Set<string>()
      );

    }

  }


  /* ========================================================
     FULL SCHEMA VALIDATION
     ======================================================== */

  validateDefinition(
    showSuccess = true, checkBinding = true
  ): boolean {

    if (this.importing()) {
      return false;
    }

    try {

      const schema = this.schema();

      this.assertDesignStructure(schema);

      const errors = [...this.formEngine.validateSchema(schema), ...(checkBinding ? this.bindingErrors() : [])];

      if (errors.length > 0) {

        this.message.set({
          type: 'error',
          text: errors.join('\n')
        });

        return false;

      }

      this.message.set(
        showSuccess
          ? {
              type: 'success',
              text:
                'The form definition passed the current '
                + 'engine schema checks.'
            }
          : null
      );

      return true;

    } catch (error) {

      this.handleError(error);

      return false;

    }

  }


  /* ========================================================
     OPEN PREVIEW
     ======================================================== */

  openPreview(): void {

    if (
      this.mode() === 'preview'
      || !this.localReady() || !this.contextCurrent() || this.savingDraft() || this.validatingDraft()
      || this.importing()
    ) {
      return;
    }

    if (!this.validateDefinition(false, false)) {
      return;
    }

    this.previewData.set(null);

    this.mode.set('preview');

  }


  /* ========================================================
     RETURN TO DESIGN MODE

     Preserve the active container and selected node.
     ======================================================== */

  openDesigner(): void {

    if (
      this.importing()
      || this.mode() === 'design'
    ) {
      return;
    }

    this.mode.set('design');

    this.previewData.set(null);

    this.message.set(null);

    this.normalizeNavigation();

  }


  /* ========================================================
     PREVIEW SUBMISSION
     ======================================================== */

  handlePreviewSubmission(
    data: JsonObject
  ): void {

    this.previewData.set(
      structuredClone(data)
    );

    this.message.set({
      type: 'success',
      text:
        'Preview submission generated successfully. '
        + 'No data has been saved to the server.'
    });

  }


  handlePreviewReset(): void {

    this.previewData.set(null);

    this.message.set(null);

  }


  handlePreviewAttachment(): void {

    this.message.set({
      type: 'info',
      text:
        'File selection received. Attachment uploads '
        + 'will be connected during API integration.'
    });

  }


  /* ========================================================
     JSON EXPORT

     Export the current design definition locally.
     This does not publish or save to the backend.
     ======================================================== */

  async exportSchema(): Promise<void> {
    if (!this.localReady() || !this.contextCurrent() || this.savingDraft() || this.importing()) return;
    try { if (!(await this.localAccess.mine())['form_builder']?.includes('export')) { this.message.set({type:'error',text:'Export permission required.'}); return; } } catch { return; }

    if (
      this.importing()
    ) {
      return;
    }

    try {

      const content = JSON.stringify(
        this.draftForServer(),
        null,
        2
      );

      const blob = new Blob(
        [content],
        { type: 'application/json' }
      );

      const url = URL.createObjectURL(blob);

      const anchor = document.createElement('a');

      const filename =
        this.schema().metadata.code
          .replace(/[^a-zA-Z0-9_-]/g, '_')
        || 'dynamic_form';

      try {

        anchor.href = url;

        anchor.download = `${filename}.json`;

        document.body.appendChild(anchor);

        anchor.click();

      } finally {

        anchor.remove();

        // Allow the browser to begin the download first.

        setTimeout(() => {
          URL.revokeObjectURL(url);
        }, 1000);

      }

      this.message.set({
        type: 'success',
        text: 'Form definition export requested.'
      });

    } catch (error) {

      this.handleError(error);

    }

  }


  /* ========================================================
     JSON IMPORT

     Imports must pass the structural and existing engine
     checks before replacing the master schema.
     ======================================================== */

  async importSchema(
    event: Event
  ): Promise<void> {

    const input = event.target as HTMLInputElement;

    const file = input.files?.[0];

    input.value = '';

    if (
      !file
      || this.editingLocked()
    ) {
      return;
    }

    this.importing.set(true);

    this.message.set(null);

    try {

      if (file.size > this.MAX_IMPORT_BYTES) {

        throw new Error(
          'The JSON definition must not exceed 1 MB.'
        );

      }

      const content = await file.text();

      const parsed: unknown = JSON.parse(
        content,
        (key, value) => {

          // Reject potentially unsafe object keys in
          // externally imported JSON definitions.

          if (
            key === '__proto__'
            || key === 'constructor'
            || key === 'prototype'
          ) {
            throw new Error(
              `Unsupported object property: ${key}`
            );
          }

          return value;

        }
      );

      if (!this.isRecord(parsed)) {
        throw new Error('Invalid form definition.');
      }

      const imported = parsed as unknown as FormSchema;

      this.assertDesignStructure(imported);

      const errors = this.formEngine.validateSchema(
        imported
      );

      if (errors.length > 0) {
        throw new Error(errors.join('\n'));
      }

      const importedBinding = imported.modelBinding ?? null;
      if (importedBinding !== null && !isFormBinding(importedBinding)) throw new Error('Invalid model binding in imported JSON.');
      if (importedBinding && !this.canUseModels()) throw new Error('Data Model view permission is required to import a model-bound definition.');
      if (!this.contextCurrent()) throw new Error('Client changed. Reopen the form.');
      this.commitSchema(this.formEngine.cloneSchema(imported), null, importedBinding);

      this.canvasPath.set([
        ROOT_CANVAS
      ]);

      this.selectedNodeId.set(null);

      this.mode.set('design');

      this.message.set({
        type: 'success',
        text: importedBinding ? 'Form imported with model mappings. Validate against the active client before publishing.' : 'Form imported as a standalone definition.'
      });

    } catch (error) {

      this.handleError(error);

    } finally {

      this.importing.set(false);

    }

  }


  /* ========================================================
     MESSAGE MANAGEMENT
     ======================================================== */

  dismissMessage(): void {

    this.message.set(null);

  }


  private handleError(
    error: unknown
  ): void {

    this.message.set({
      type: 'error',
      text:
        error instanceof Error
          ? error.message
          : 'An unexpected Form Builder error occurred.'
    });

  }

}
