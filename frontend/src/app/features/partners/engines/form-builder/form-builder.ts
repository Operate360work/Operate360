import { EngineBindingService, FormBinding, formFields, modelFields, publishedVersion, compatible } from '../../../../core/services/engine-binding.service';
import { DataModelService } from '../../../../core/services/data-models.service';
import { AuthService } from '../../../../core/services/auth.service';
import { ActivatedRoute, Router } from '@angular/router';
import { EngineAccessService } from '../../../../core/services/engine-access.service';
import { FormRepositoryService } from '../../../../core/services/form-repository.service';

import {
  Component,
  computed,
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

import {
  RuleBuilder
} from '../../../../shared/reusable-components/rule-builder/rule-builder';

import type {
  RuleBuilderAction,
  RuleScope,
  LogicTarget
} from '../../../../shared/reusable-components/rule-builder/rule-builder';

import {
  DynamicFormEngineService
} from '../../../../core/services/dynamic-form-engine.service';

import type {
  FormSchema,
  FormNode,
  FormRule,
  JsonObject
} from '../../../../core/models/dynamic-form-schema.model';


/* ==========================================================
   BUILDER TYPES
   ========================================================== */

type BuilderMode = 'design' | 'preview';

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

interface LogicEditorState {
  target: LogicTarget;
  nodeId: string | null;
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
    PropertiesPanel,
    RuleBuilder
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
  readonly bindingOpen = signal(false);
  readonly bindingLoading = signal(false);
  readonly bindingError = signal('');
  readonly chosenModel = signal('');
  readonly models = computed(() => this.dataModels.models().filter(m => !m.archived && m.versions.length));
  readonly boundVersion = computed(() => publishedVersion(this.models().find(m => m.id === this.binding()?.modelId), this.binding()?.modelVersion));
  readonly availableModelFields = computed(() => { const v=this.boundVersion(); return v ? modelFields(v) : []; });
  readonly rootFormFields = computed(() => formFields(this.schema().nodes));
  readonly bindingErrors = computed(() => this.bindingService.validate(this.schema(), this.binding(), this.models()));
  readonly canUseModels = computed(() => this.localAccess.hasPermission('data_model_designer','view'));
  async openBindings() {
    if (!this.canUseModels()) { this.message.set({type:'error',text:'Data Model view permission is required.'}); return; }
    this.bindingOpen.set(true); this.bindingLoading.set(true); this.bindingError.set('');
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
      const next=this.bindingService.generate(base,version,model.id);
      try { this.assertDesignStructure(next.schema); } catch(error) { this.handleError(error); return; }
      this.commitSchema(next.schema,null); this.binding.set(next.binding);
      this.canvasPath.set([ROOT_CANVAS]);
    } else {
      const fields: Record<string,string|null>={};
      for(const field of this.rootFormFields()) { const match=modelFields(version).find(f=>f.key===field.key&&compatible(field,f)); if(match) fields[field.id]=match.id; }
      this.undoHistory.update(h=>[...h,this.createSnapshot()].slice(-this.MAX_HISTORY)); this.redoHistory.set([]);
      this.binding.set({modelId:model.id,modelVersion:version.version,fields});
    }
  }
  fieldMapping(id:string):string { const b=this.binding(); return b&&Object.hasOwn(b.fields,id) ? b.fields[id] ?? '__temporary__' : ''; }
  compatibleFields(field: import('../../../../core/models/dynamic-form-schema.model').FormField) { return this.availableModelFields().filter(f=>compatible(field,f)); }
  mapField(id:string,value:string) {
    if(this.editingLocked()||this.savingDraft()||!this.binding()) return;
    this.undoHistory.update(h=>[...h,this.createSnapshot()].slice(-this.MAX_HISTORY)); this.redoHistory.set([]);
    this.binding.update(b=>{if(!b)return b; const fields={...b.fields}; if(!value) delete fields[id]; else fields[id]=value==='__temporary__'?null:value; return {...b,fields};});
  }
  unlinkModel() { if(!this.binding()||!confirm('Disconnect the model? This form will become a standalone form.')) return; this.undoHistory.update(h=>[...h,this.createSnapshot()].slice(-this.MAX_HISTORY));this.redoHistory.set([]);this.binding.set(null); }

  readonly localReady=signal(false);
  readonly savingDraft=signal(false);
  async ngOnInit(){
    try {
      this.localId=this.localRoute.snapshot.paramMap.get('id') || '';
      if(this.localId){const record=await this.localRepo.get(this.localId); if(record.isArchived){this.message.set({type:'error',text:'Restore this archived form before editing.'}); return;} this.assertDesignStructure(record.schema); this.schema.set(record.schema); this.binding.set(this.bindingService.read(this.localId));}
      this.localReady.set(true);
      if(this.binding() || this.localRoute.snapshot.queryParamMap.has('modelId')) await this.openBindings();
    } catch {this.message.set({type:'error',text:'Unable to open form.'});}
  }
  async saveLocalDraft(){
    if(!this.localReady() || this.savingDraft()) return;
    this.savingDraft.set(true);
    try {
      const session=this.bindingAuth.session();
      const schema=this.formEngine.cloneSchema(this.schema());
      const binding=structuredClone(this.binding());
      this.assertDesignStructure(schema);
      const record=await this.localRepo.save(this.localId,schema);
      if(this.bindingAuth.session()!==session) throw new Error('Client changed while saving. Reopen the form.');
      this.localId=record.id;
      // TODO(BACKEND-INTEGRATION): persist bindings atomically with the form once supported.
      try { this.bindingService.write(record.id,binding); }
      catch { this.message.set({type:'error',text:'Form saved on the server, but local binding storage failed. Do not publish until bindings can be saved.'}); return; }
      this.message.set({type:'success',text:binding?'Form saved to server. Model bindings are stored locally for this frontend preview.':'Form saved to server.'});
    } catch (error) {this.message.set({type:'error',text:this.localRepo.errorMessage(error, 'Unable to save form. Check permissions and form metadata.')});}
    finally {this.savingDraft.set(false);}
  }
  backToForms(){ if(confirm('Return to forms? Unsaved changes will be lost.')) void this.localRouter.navigate(['/partner/engines/form-builder']); }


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

  readonly connectedDropLists = [this.canvasId];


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

  readonly logicEditor = signal<LogicEditorState | null>(null);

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

  readonly activeScope = computed<RuleScope>(() =>
    this.getScopeFromPath(this.canvasPath())
  );


  /* ========================================================
     EDITING LOCK

     Prevent conflicting schema modifications while
     importing or editing a rule/formula.
     ======================================================== */

  readonly editingLocked = computed(() =>
    this.importing()
    || this.logicEditor() !== null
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
    selection?: string | null
  ): void {

    if (
      JSON.stringify(this.schema())
      === JSON.stringify(next)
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

    this.logicEditor.set(null);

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


    // Opening a logic editor is a UI operation,
    // not a master schema mutation.

    if (action.kind === 'editLogic') {

      this.openLogicEditor(
        action.target,
        action.nodeId ?? null
      );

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
     OPEN RULE BUILDER
     ======================================================== */

  openRuleBuilder(): void {

    this.openLogicEditor('rules', null);

  }


  /* ========================================================
     OPEN LOGIC EDITOR

     Supported modes:
     - rules
     - formula
     - groupCondition
     ======================================================== */

  openLogicEditor(
    target: LogicTarget,
    nodeId: string | null = null
  ): void {

    if (this.editingLocked()) {
      return;
    }

    const node = this.activeView().nodes.find(
      item => item.id === nodeId
    );

    if (
      target === 'formula'
      && (
        node?.kind !== 'field'
        || node.type !== 'calculated'
      )
    ) {

      this.handleError(
        new Error('Select a calculated field first.')
      );

      return;

    }

    if (
      target === 'groupCondition'
      && node?.kind !== 'group'
    ) {

      this.handleError(
        new Error('Select a reusable group first.')
      );

      return;

    }

    this.message.set(null);

    this.logicEditor.set({
      target,
      nodeId
    });

  }


  closeRuleBuilder(): void {

    this.logicEditor.set(null);

  }


  /* ========================================================
     RESOLVE RULE COLLECTION

     Rules belong to the root form or a group template.
     Layout containers do not introduce separate rule scopes.
     ======================================================== */

  private getRuleCollection(
    draft: FormSchema,
    scope: RuleScope
  ): FormRule[] {

    if (scope.kind === 'root') {
      return draft.rules;
    }

    const template =
      draft.groupTemplates[scope.templateId];

    if (!template) {
      throw new Error('Rule template scope not found.');
    }

    return template.rules;

  }


  /* ========================================================
     RULE BUILDER ACTION HANDLER
     ======================================================== */

  handleRuleBuilderAction(
    action: RuleBuilderAction
  ): void {

    const editor = this.logicEditor();

    if (
      this.importing()
      || this.mode() !== 'design'
      || !editor
    ) {
      return;
    }

    // Verify that the action belongs to the open editor.

    if (
      (
        action.kind === 'upsertRule'
        || action.kind === 'removeRule'
      )
      && editor.target !== 'rules'
    ) {
      return;
    }

    if (
      action.kind === 'updateFormula'
      && (
        editor.target !== 'formula'
        || editor.nodeId !== action.nodeId
      )
    ) {
      return;
    }

    if (
      action.kind === 'updateGroupCondition'
      && (
        editor.target !== 'groupCondition'
        || editor.nodeId !== action.nodeId
      )
    ) {
      return;
    }


    const committed = this.mutateSchema(draft => {

      switch (action.kind) {

        /* ==================================================
           ADD OR UPDATE RULE
           ================================================== */

        case 'upsertRule': {

          if (
            !sameCanvasContainer(
              this.activeScope(),
              action.scope
            )
          ) {
            throw new Error('The active rule scope has changed.');
          }

          const rules = this.getRuleCollection(
            draft,
            action.scope
          );

          const rule = structuredClone(action.rule);

          const index = rules.findIndex(
            item => item.id === rule.id
          );

          if (index >= 0) {
            rules[index] = rule;
          } else {
            rules.push(rule);
          }

          return undefined;

        }


        /* ==================================================
           REMOVE EXISTING RULE
           ================================================== */

        case 'removeRule': {

          if (
            !sameCanvasContainer(
              this.activeScope(),
              action.scope
            )
          ) {
            throw new Error('The active rule scope has changed.');
          }

          const rules = this.getRuleCollection(
            draft,
            action.scope
          );

          const index = rules.findIndex(
            rule => rule.id === action.ruleId
          );

          if (index < 0) {
            throw new Error('Rule not found.');
          }

          rules.splice(index, 1);

          return undefined;

        }


        /* ==================================================
           UPDATE CALCULATED FIELD EXPRESSION
           ================================================== */

        case 'updateFormula': {

          const nodes = this.getContainerNodes(draft);

          const index = this.getNodeIndex(
            nodes,
            action.nodeId
          );

          const node = nodes[index];

          if (
            node.kind !== 'field'
            || node.type !== 'calculated'
          ) {
            throw new Error('Calculated field not found.');
          }

          node.config.expression = structuredClone(
            action.expression
          );

          node.readOnly = true;

          return node.id;

        }


        /* ==================================================
           CONFIGURE CONDITIONAL GROUP GENERATION
           ================================================== */

        case 'updateGroupCondition': {

          const nodes = this.getContainerNodes(draft);

          const index = this.getNodeIndex(
            nodes,
            action.nodeId
          );

          const node = nodes[index];

          if (node.kind !== 'group') {
            throw new Error('Reusable group not found.');
          }

          node.generation = {
            kind: 'conditional',
            when: structuredClone(action.condition)
          };

          return node.id;

        }

      }

    });


    if (!committed) {
      return;
    }


    // Keep the rule list open after removing a rule.
    // Other successful Apply operations return to the canvas.

    if (action.kind === 'removeRule') {

      this.message.set({
        type: 'success',
        text: 'Rule removed. You can undo this change.'
      });

      return;

    }

    this.closeRuleBuilder();

    this.message.set({
      type: 'success',
      text:
        action.kind === 'upsertRule'
          ? 'Rule applied successfully.'
          : action.kind === 'updateFormula'
            ? 'Formula configuration updated.'
            : 'Group generation condition updated.'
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
    showSuccess = true
  ): boolean {

    if (this.importing()) {
      return false;
    }

    try {

      const schema = this.schema();

      this.assertDesignStructure(schema);

      const errors = [...this.formEngine.validateSchema(schema), ...this.bindingErrors()];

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
      || this.importing()
      || this.logicEditor()
    ) {
      return;
    }

    if (!this.validateDefinition(false)) {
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
    try { if (!(await this.localAccess.mine())['form_builder']?.includes('export')) { this.message.set({type:'error',text:'Export permission required.'}); return; } } catch { return; }

    if (
      this.importing()
      || this.logicEditor()
    ) {
      return;
    }

    try {

      const content = JSON.stringify(
        this.schema(),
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

      this.commitSchema(
        this.formEngine.cloneSchema(imported),
        null
      );

      this.canvasPath.set([
        ROOT_CANVAS
      ]);

      this.selectedNodeId.set(null);

      this.logicEditor.set(null);

      this.mode.set('design');

      this.message.set({
        type: 'success',
        text: 'Form definition imported successfully.'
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
