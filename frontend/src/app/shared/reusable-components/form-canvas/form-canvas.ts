
import {
  Component,
  computed,
  input,
  output
} from '@angular/core';

import {
  CdkDrag,
  CdkDragHandle,
  CdkDragPreview,
  CdkDropList
} from '@angular/cdk/drag-drop';

import type {
  CdkDragDrop
} from '@angular/cdk/drag-drop';

import {
  FIELD_REGISTRY
} from '../../../core/registry/dynamic-form-field-registry';

import type {
  FormSchema,
  FormNode,
  FormField
} from '../../../core/models/dynamic-form-schema.model';

import type {
  PaletteItem
} from '../field-palette/field-palette';


/* ==========================================================
   1. CANVAS CONTAINER REFERENCE

   Identifies where fields are being designed.

   A container may represent:
   - Root form
   - Reusable group template
   - Layout section or columns
   ========================================================== */

export type CanvasContainerRef =

  | {
      kind: 'root';
    }

  | {
      kind: 'template';

      templateId: string;
    }

  | {
      kind: 'layout';

      nodeId: string;
    };


export const ROOT_CANVAS: CanvasContainerRef = {

  kind: 'root'

};


/* ==========================================================
   2. CANVAS CONTAINER VIEW
   ========================================================== */

export interface CanvasContainerView {

  reference: CanvasContainerRef;

  label: string;

  nodes: FormNode[];

}


/* ==========================================================
   3. EXISTING CANVAS NODE DRAG PAYLOAD

   This is different from the FieldPalette payload.
   ========================================================== */

export interface CanvasDragPayload {

  source: 'canvas';

  canvasId: string;

  nodeId: string;
  rowId?: string;

}


/* ==========================================================
   4. CANVAS ACTION CONTRACT

   FormBuilder receives these actions and performs the
   corresponding schema modifications.
   ========================================================== */

export type CanvasAction =

  // Insert a new field, group or layout.

  | {
      kind: 'insert';

      container: CanvasContainerRef;

      item: PaletteItem;

      index: number;
    }

  | { kind: 'rowDrop'; container: CanvasContainerRef; rowId?: string; sourceRowId?: string; nodeId?: string; item?: PaletteItem; index: number }

  // Reorder an existing node.

  | {
      kind: 'move';

      container: CanvasContainerRef;

      nodeId: string;

      toIndex: number;
    }

  // Duplicate or remove an existing node.

  | {
      kind: 'duplicate' | 'remove';

      container: CanvasContainerRef;

      nodeId: string;
    };


/* ==========================================================
   5. FORM METADATA CHANGE EVENT
   ========================================================== */

export interface CanvasMetadataChange {

  property: 'name' | 'description';

  value: string;

}


/* ==========================================================
   6. COMPARE CONTAINER REFERENCES
   ========================================================== */

export function sameCanvasContainer(

  first: CanvasContainerRef,

  second: CanvasContainerRef

): boolean {

  if (

    first.kind === 'root'

    && second.kind === 'root'

  ) {

    return true;

  }


  if (

    first.kind === 'template'

    && second.kind === 'template'

  ) {

    return first.templateId === second.templateId;

  }


  if (

    first.kind === 'layout'

    && second.kind === 'layout'

  ) {

    return first.nodeId === second.nodeId;

  }


  return false;

}


/* ==========================================================
   7. RESOLVE CANVAS NAVIGATION PATH

   Traverses the actual schema structure.

   Invalid paths are automatically shortened. This is
   useful when undo/redo removes a previously opened node.
   ========================================================== */

export function resolveCanvasPath(

  schema: FormSchema,

  path: readonly CanvasContainerRef[]

): CanvasContainerView[] {

  const root: CanvasContainerView = {

    reference: ROOT_CANVAS,

    label: 'Form',

    nodes: schema.nodes

  };


  const resolved: CanvasContainerView[] = [root];


  let current = root;


  if (path[0]?.kind !== 'root') {

    return resolved;

  }


  for (const reference of path.slice(1)) {


    // Prevent recursive navigation into an ancestor.

    if (

      resolved.some(view =>

        sameCanvasContainer(

          view.reference,

          reference

        )

      )

    ) {

      break;

    }


    if (reference.kind === 'template') {

      const exists = current.nodes.some(node =>

        node.kind === 'group'

        && node.templateId === reference.templateId

      );


      const template =

        schema.groupTemplates[reference.templateId];


      if (!exists || !template) {

        break;

      }


      current = {

        reference,

        label: template.name,

        nodes: template.nodes

      };

    }


    else if (reference.kind === 'layout') {

      const layout = current.nodes.find(node =>

        node.id === reference.nodeId

      );


      if (

        !layout

        || layout.kind !== 'layout'

        || (

          layout.type !== 'section'

          && layout.type !== 'columns'

        )

      ) {

        break;

      }


      current = {

        reference,

        label: layout.label,

        nodes: layout.children ?? []

      };

    }


    else {

      break;

    }


    resolved.push(current);

  }


  return resolved;

}


/* ==========================================================
   8. MAIN FORM CANVAS COMPONENT
   ========================================================== */

@Component({

  selector: 'app-form-canvas',

  standalone: true,

  imports: [

    CdkDrag,

    CdkDragHandle,

    CdkDragPreview,

    CdkDropList

  ],

  templateUrl: './form-canvas.html',

  host: {

    class: 'block w-full min-w-0'

  }

})
export class FormCanvas {


  /* ========================================================
     COMPONENT INPUTS
     ======================================================== */

  // Master schema supplied by FormBuilder.

  readonly schema = input.required<FormSchema>();


  // Currently selected design node.

  readonly selectedNodeId = input<string | null>(null);


  // Unique CDK canvas drop-list identifier.

  readonly canvasId = input('form-canvas-root');


  // ID of the connected FieldPalette.

  readonly paletteId = input('form-field-palette');


  // Current nested navigation path.

  readonly path = input<readonly CanvasContainerRef[]>([

    ROOT_CANVAS

  ]);


  // Disable design modifications when necessary.

  readonly disabled = input(false);


  /* ========================================================
     COMPONENT OUTPUTS
     ======================================================== */

  // Select or clear a node.

  readonly nodeSelected = output<string | null>();


  // Insert, move, duplicate or remove a node.

  readonly actionRequested = output<CanvasAction>();


  // Navigate into or out of nested containers.

  readonly pathChanged =

    output<CanvasContainerRef[]>();


  // Update form name or description.

  readonly metadataChanged =

    output<CanvasMetadataChange>();


  /* ========================================================
     RESOLVED NAVIGATION PATH
     ======================================================== */

  readonly breadcrumbs = computed(() =>

    resolveCanvasPath(

      this.schema(),

      this.path()

    )

  );


  /* ========================================================
     CURRENT ACTIVE CONTAINER
     ======================================================== */

  readonly activeView = computed<CanvasContainerView>(() => {

    const breadcrumbs = this.breadcrumbs();


    return breadcrumbs[breadcrumbs.length - 1] ?? {

      reference: ROOT_CANVAS,

      label: 'Form',

      nodes: this.schema().nodes

    };

  });


  readonly activeContainer = computed(

    () => this.activeView().reference

  );


  rowListId(id: string): string { return this.canvasId() + '-row-' + id; }
  rowListIds(): string[] {
    return this.nodes().filter(n => n.kind === 'layout' && n.type === 'columns').map(n => this.rowListId(n.id));
  }
  rowConnections(id?: string): string[] {
    return [...this.rowListIds().filter(x => x !== id), this.outsideListId(), this.canvasId()].filter(x => x !== id);
  }
  outsideListId(): string { return this.canvasId() + '-outside-row'; }

  readonly allowOutsideEntry = (drag: CdkDrag<PaletteItem | CanvasDragPayload>): boolean => {
    const data = drag.data;
    return !!data && data.source === 'canvas' && !!data.rowId && this.allowRowEntry(drag);
  };

  moveOutsideRow(rowId: string, nodeId: string): void {
    if (this.disabled()) return;
    const index = this.nodes().findIndex(node => node.id === rowId);
    const row = this.nodes()[index];
    if (row?.kind !== 'layout' || !row.children?.some(node => node.id === nodeId && node.kind !== 'layout')) return;
    this.actionRequested.emit({kind: 'rowDrop', container: this.activeContainer(),
      sourceRowId: rowId, nodeId, index: index + 1});
  }

  dropOutsideRow(event: CdkDragDrop<FormNode[], unknown, PaletteItem | CanvasDragPayload>): void {
    if (!event.isPointerOverContainer || !this.allowOutsideEntry(event.item)) return;
    const data = event.item.data;
    if (data.source === 'canvas' && data.rowId) this.moveOutsideRow(data.rowId, data.nodeId);
  }

  readonly allowRowEntry = (drag: CdkDrag<PaletteItem | CanvasDragPayload>): boolean => {
    const d = drag.data;
    if (this.disabled() || !d) return false;
    if (d.source === 'palette') return true;
    if (d.canvasId !== this.canvasId()) return false;
    const row = this.nodes().find(n => n.id === d.rowId);
    const node = d.rowId && row?.kind === 'layout' ? row.children?.find(n => n.id === d.nodeId) : this.nodes().find(n => n.id === d.nodeId);
    return !!node && node.kind !== 'layout';
  };
  dropInRow(event: CdkDragDrop<FormNode[], unknown, PaletteItem | CanvasDragPayload>, rowId?: string): void {
    if (this.disabled() || !event.isPointerOverContainer) return;
    const d = event.item.data;
    if (!d) return;
    if (d.source === 'canvas' && d.canvasId !== this.canvasId()) return;
    this.actionRequested.emit({kind: 'rowDrop', container: this.activeContainer(), rowId,
      sourceRowId: d.source === 'canvas' ? d.rowId : undefined,
      nodeId: d.source === 'canvas' ? d.nodeId : undefined,
      item: d.source === 'palette' ? d : undefined, index: event.currentIndex});
  }
  rowSlots(node: FormNode): number[] {
    return Array.from({length: node.kind === 'layout' ? (node.columns ?? 2) : 1}, (_, i) => i + 1);
  }
  rowChildSpan(row: FormNode, child: FormNode): number {
    return Math.max(1, Math.min(row.kind === 'layout' ? (row.columns ?? 2) : 1, child.layout?.columnSpan ?? 1));
  }
  designColumns(): number {
    const ref = this.activeContainer();
    if (ref.kind === 'root') return Math.max(1, this.schema().settings.columns);
    if (ref.kind === 'layout') {
      const parent = this.breadcrumbs().at(-2)?.nodes.find(n => n.id === ref.nodeId);
      if (parent?.kind === 'layout' && parent.type === 'columns') return parent.columns ?? 2;
    }
    return 1;
  }
  designSpan(node: FormNode): number {
    return Math.max(1, Math.min(this.designColumns(), node.layout?.columnSpan ?? 1));
  }
  readonly nodes = computed(

    () => this.activeView().nodes

  );


  readonly isRoot = computed(

    () => this.activeContainer().kind === 'root'

  );


  readonly canNavigateBack = computed(

    () => this.breadcrumbs().length > 1

  );


  /* ========================================================
     CURRENT CONTAINER STATISTICS
     ======================================================== */

  readonly fieldCount = computed(() =>

    this.nodes().filter(

      node => node.kind === 'field'

    ).length

  );


  readonly groupCount = computed(() =>

    this.nodes().filter(

      node => node.kind === 'group'

    ).length

  );


  readonly layoutCount = computed(() =>

    this.nodes().filter(

      node => node.kind === 'layout'

    ).length

  );


  /* ========================================================
     SELECTED NODE
     ======================================================== */

  readonly selectedNode = computed(() =>

    this.nodes().find(

      node => node.id === this.selectedNodeId()

    ) ?? null

  );


  readonly selectedIndex = computed(() =>

    this.nodes().findIndex(

      node => node.id === this.selectedNodeId()

    )

  );


  /* ========================================================
     NODE SELECTION
     ======================================================== */

  selectNode(nodeId: string): void {

    if (

      this.nodes().some(node => node.id === nodeId)

    ) {

      this.nodeSelected.emit(nodeId);

    }

  }


  clearSelection(): void {

    this.nodeSelected.emit(null);

  }


  /* ========================================================
     CANVAS DRAG PAYLOAD
     ======================================================== */

  getDragPayload(node: FormNode, rowId?: string): CanvasDragPayload {

    return {

      source: 'canvas',

      canvasId: this.canvasId(),

      nodeId: node.id,
      rowId

    };

  }


  /* ========================================================
     DROP-LIST ENTRY PREDICATE

     Accept only palette items or nodes belonging to this
     canvas.
     ======================================================== */

  readonly allowCanvasEntry = (

    drag: CdkDrag<PaletteItem | CanvasDragPayload>

  ): boolean => {

    if (this.disabled()) {

      return false;

    }


    const data = drag.data;


    if (!data) {

      return false;

    }


    if (data.source === 'palette') {

      return true;

    }


    if (data.source === 'canvas') {

      return (

        data.canvasId === this.canvasId()

        && (data.rowId ? this.allowRowEntry(drag) : this.nodes().some(

          node => node.id === data.nodeId

        ))

      );

    }


    return false;

  };


  /* ========================================================
     MAIN DRAG-AND-DROP HANDLER

     Palette -> Canvas:
     Emit an insertion request.

     Canvas -> Canvas:
     Emit a reordering request.

     No direct schema or array mutation is performed.
     ======================================================== */

  onDrop(

    event: CdkDragDrop<

      FormNode[],

      unknown,

      PaletteItem | CanvasDragPayload

    >

  ): void {

    if (

      this.disabled()

      || !event.isPointerOverContainer

    ) {

      return;

    }


    const data = event.item.data;


    if (!data) {

      return;

    }


    /* ======================================================
       REORDER EXISTING CANVAS NODE
       ====================================================== */

    if (data.source === 'canvas' && data.rowId) { this.dropInRow(event); return; }

    if (event.previousContainer === event.container) {

      if (

        data.source !== 'canvas'

        || data.canvasId !== this.canvasId()

      ) {

        return;

      }


      this.requestMove(

        data.nodeId,

        event.currentIndex

      );


      return;

    }


    /* ======================================================
       INSERT NEW ELEMENT FROM FIELD PALETTE
       ====================================================== */

    if (

      event.previousContainer.id !== this.paletteId()

      || data.source !== 'palette'

    ) {

      return;

    }


    const index = Math.max(

      0,

      Math.min(

        this.nodes().length,

        event.currentIndex

      )

    );


    this.actionRequested.emit({

      kind: 'insert',

      container: this.activeContainer(),

      item: data,

      index

    });

  }


  /* ========================================================
     REQUEST NODE REORDERING

     Used by both CDK drag-and-drop and keyboard-accessible
     move buttons.
     ======================================================== */

  requestMove(

    nodeId: string,

    toIndex: number

  ): void {

    if (this.disabled()) {

      return;

    }


    const currentIndex = this.nodes().findIndex(

      node => node.id === nodeId

    );


    if (

      currentIndex < 0

      || !Number.isInteger(toIndex)

      || toIndex < 0

      || toIndex >= this.nodes().length

      || currentIndex === toIndex

    ) {

      return;

    }


    this.actionRequested.emit({

      kind: 'move',

      container: this.activeContainer(),

      nodeId,

      toIndex

    });

  }


  /* ========================================================
     MOVE SELECTED NODE UP OR DOWN
     ======================================================== */

  moveSelectedNode(direction: -1 | 1): void {

    const selected = this.selectedNode();

    const index = this.selectedIndex();


    if (!selected || index < 0) {

      return;

    }


    this.requestMove(

      selected.id,

      index + direction

    );

  }


  /* ========================================================
     DUPLICATE NODE REQUEST

     FormBuilder will generate new IDs and remap references.
     ======================================================== */

  duplicateNode(nodeId: string): void {

    if (

      this.disabled()

      || !this.nodes().some(node => node.id === nodeId)

    ) {

      return;

    }


    this.actionRequested.emit({

      kind: 'duplicate',

      container: this.activeContainer(),

      nodeId

    });

  }


  /* ========================================================
     REMOVE NODE REQUEST

     Dependency checking is handled by FormBuilder.
     ======================================================== */

  removeNode(nodeId: string): void {

    if (

      this.disabled()

      || !this.nodes().some(node => node.id === nodeId)

    ) {

      return;

    }


    this.actionRequested.emit({

      kind: 'remove',

      container: this.activeContainer(),

      nodeId

    });

  }


  /* ========================================================
     GET CHILD CONTAINER REFERENCE
     ======================================================== */

  getChildContainer(

    node: FormNode

  ): CanvasContainerRef | null {

    if (node.kind === 'group') {

      if (

        !this.schema().groupTemplates[node.templateId]

      ) {

        return null;

      }


      return {

        kind: 'template',

        templateId: node.templateId

      };

    }


    if (

      node.kind === 'layout'

      && (

        node.type === 'section'

        || node.type === 'columns'

      )

    ) {

      return {

        kind: 'layout',

        nodeId: node.id

      };

    }


    return null;

  }


  /* ========================================================
     CHECK NESTED CONTAINER NAVIGATION
     ======================================================== */

  canOpenContainer(node: FormNode): boolean {

    const reference = this.getChildContainer(node);


    if (!reference) {

      return false;

    }


    return !this.breadcrumbs().some(view =>

      sameCanvasContainer(

        view.reference,

        reference

      )

    );

  }


  /* ========================================================
     OPEN GROUP TEMPLATE OR LAYOUT

     A reusable group is edited at template level, not
     independently for each runtime instance.
     ======================================================== */

  openContainer(node: FormNode): void {

    if (!this.canOpenContainer(node)) {

      return;

    }


    const reference = this.getChildContainer(node);


    if (!reference) {

      return;

    }


    const currentPath = this.breadcrumbs().map(

      view => view.reference

    );


    this.clearSelection();


    this.pathChanged.emit([

      ...currentPath,

      reference

    ]);

  }


  /* ========================================================
     NAVIGATE TO BREADCRUMB
     ======================================================== */

  navigateTo(index: number): void {

    const breadcrumbs = this.breadcrumbs();


    if (

      index < 0

      || index >= breadcrumbs.length

      || index === breadcrumbs.length - 1

    ) {

      return;

    }


    this.clearSelection();


    this.pathChanged.emit(

      breadcrumbs

        .slice(0, index + 1)

        .map(view => view.reference)

    );

  }


  /* ========================================================
     NAVIGATE BACK
     ======================================================== */

  navigateBack(): void {

    if (!this.canNavigateBack()) {

      return;

    }


    this.navigateTo(

      this.breadcrumbs().length - 2

    );

  }


  /* ========================================================
     RETURN TO ROOT FORM
     ======================================================== */

  navigateToRoot(): void {

    this.navigateTo(0);

  }


  /* ========================================================
     CHILD NODE COUNT
     ======================================================== */

  getChildCount(node: FormNode): number {

    if (node.kind === 'group') {

      return this.schema()

        .groupTemplates[node.templateId]

        ?.nodes.length ?? 0;

    }


    if (node.kind === 'layout') {

      return node.children?.length ?? 0;

    }


    return 0;

  }


  /* ========================================================
     GROUP TEMPLATE NAME
     ======================================================== */

  getGroupTemplateName(node: FormNode): string {

    if (node.kind !== 'group') {

      return '';

    }


    return this.schema()

      .groupTemplates[node.templateId]

      ?.name ?? 'Missing template';

  }


  /* ========================================================
     NODE TYPE DISPLAY LABEL
     ======================================================== */

  getNodeTypeLabel(node: FormNode): string {

    if (node.kind === 'field') {

      return FIELD_REGISTRY[node.type].label;

    }


    if (node.kind === 'group') {

      return 'Reusable Group';

    }


    switch (node.type) {

      case 'heading':

        return 'Heading';

      case 'paragraph':

        return 'Paragraph';

      case 'divider':

        return 'Divider';

      case 'section':

        return 'Section';

      case 'columns':

        return 'Columns';

    }

  }


  /* ========================================================
     FIELD PLACEHOLDER
     ======================================================== */

  getPlaceholder(field: FormField): string {

    const placeholder = field.config.placeholder;


    return typeof placeholder === 'string'

      && placeholder.trim()

        ? placeholder

        : `Enter ${field.label.toLowerCase()}`;

  }


  /* ========================================================
     FIELD COLUMN SPAN
     ======================================================== */

  getColumnSpan(node: FormNode): number {

    return node.layout?.columnSpan ?? 1;

  }


  /* ========================================================
     FIELD REQUIRED STATE
     ======================================================== */

  isRequired(node: FormNode): boolean {

    return (

      node.kind === 'field'

      && (

        node.validation?.required === true

        || node.validation?.mustBeTrue === true

      )

    );

  }


  /* ========================================================
     PREVIEW AVAILABLE SELECTION OPTIONS

     Registered sources are not fetched by FormCanvas.
     ======================================================== */

  getOptionLabels(field: FormField): string[] {

    if (

      field.type !== 'select'

      && field.type !== 'multiSelect'

      && field.type !== 'radio'

    ) {

      return [];

    }


    const source = field.config.source;


    if (source.kind === 'dependent') return ['Dependent options'];
    if (source.kind === 'registered') {

      return ['Dynamic data source'];

    }


    return source.options

      .slice(0, 3)

      .map(option => option.label);

  }


  /* ========================================================
     FIELD VALIDATION COUNT
     ======================================================== */

  getValidationCount(field: FormField): number {

    return Object.entries(

      field.validation ?? {}

    ).filter(([, value]) =>

      value !== false

      && value !== null

      && value !== undefined

    ).length;

  }


  /* ========================================================
     FORM METADATA EVENTS
     ======================================================== */

  updateMetadata(

    property: CanvasMetadataChange['property'],

    value: string

  ): void {

    if (this.disabled()) {

      return;

    }


    this.metadataChanged.emit({

      property,

      value

    });

  }

}
