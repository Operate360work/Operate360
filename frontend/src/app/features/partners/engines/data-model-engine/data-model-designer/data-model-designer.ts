import { AuthService } from '../../../../../core/services/auth.service';
import {
  Component,
  ChangeDetectorRef,
  ElementRef,
  ViewChild,
  inject
} from '@angular/core';

import {
  ActivatedRoute,
  Router
} from '@angular/router';

import { FormsModule } from '@angular/forms';
import { EngineAccessService } from '../../../../../core/services/engine-access.service';
import { DatePipe } from '@angular/common';

import {
  DataModel,
  DataModelService,
  ModelField,
  ModelRelationship,
  ModelVersion,
  StorageStrategy
} from '../../../../../core/services/data-models.service';


// ==========================================
// CANVAS INTERFACES
// ==========================================

interface CanvasPosition {
  x: number;
  y: number;
}

interface DragState {
  modelId: string;
  pointerId: number;
  offsetX: number;
  offsetY: number;
}

interface RelationshipLine {
  id: string;
  path: string;
  label: string;
  labelX: number;
  labelY: number;
  active: boolean;
}

interface ConnectionSource {
  modelId: string;
  fieldId: string;
}


// ==========================================
// COMPONENT
// ==========================================

@Component({
  selector: 'app-data-model-designer',
  standalone: true,

  imports: [
    FormsModule,
    DatePipe
  ],

  templateUrl: './data-model-designer.html',
  styleUrl: './data-model-designer.css'
})
export class DataModelDesigner {
  readonly clientOrganization = inject(AuthService).currentOrganization;

  readonly service = inject(DataModelService);
  private readonly access = inject(EngineAccessService);
  canSave(): boolean { return this.access.hasPermission('data_model_designer', this.isNewModel(this.model) ? 'create' : 'edit'); }
  canPublish(): boolean { return this.access.hasPermission('data_model_designer', 'publish') &&
    ((!this.isNewModel(this.model) && !this.isDirty(this.model)) || this.canSave()); }
  private readonly cdr = inject(ChangeDetectorRef);

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly fromDashboard = this.router.getCurrentNavigation()?.extras.state?.['fromDataModelDashboard'] === true;

  @ViewChild('viewport')
  private viewport?: ElementRef<HTMLDivElement>;


  // ========================================
  // CONFIGURATION
  // ========================================

  readonly dashboardUrl =
    '/partner/engines/data-model-designer';

  readonly tabs = [
    'General',
    'Fields',
    'Relationships',
    'Constraints',
    'Indexes',
    'Version History'
  ];

  readonly fieldTypes = [
    'uuid',
    'text',
    'integer',
    'decimal',
    'boolean',
    'date',
    'datetime'
  ];

  readonly storageStrategies = [
    {
      key: 'strict',
      label: 'Strict Schema',
      description: 'Physical database columns'
    },
    {
      key: 'jsonb',
      label: 'Dynamic Schema',
      description: 'Flexible JSONB attributes'
    },
    {
      key: 'hybrid',
      label: 'Hybrid Schema',
      description: 'Physical columns and JSONB'
    }
  ];

  readonly tableWidth = 280;
  readonly tableHeaderHeight = 56;
  readonly fieldRowHeight = 32;
  readonly gridSize = 20;


  // ========================================
  // WORKSPACE STATE
  // ========================================

  workspaceModels: DataModel[] = [];

  model: DataModel = this.service.createModel();

  activeTab = 'General';

  selectedFieldId = '';

  selectedVersion: ModelVersion | null = null;

  search = '';

  unavailable = false;

  message = '';

  errors: string[] = [];

  showReview = false;


  // ========================================
  // CANVAS STATE
  // ========================================

  positions: Record<string, CanvasPosition> = {};

  zoom = 1;

  snapToGrid = true;

  dragState: DragState | null = null;

  connectMode = false;

  connectionSource: ConnectionSource | null = null;


  // ========================================
  // INITIALIZATION
  // ========================================

  loading = true;
  busy = false;
  loadError = '';

  ngOnInit(): void { void this.initialize(); }

  async initialize(): Promise<void> {
    this.loading = true;
    this.unavailable = false;
    this.loadError = "";
    this.cdr.markForCheck();
    try {
      await this.service.loadDesigner(this.route.snapshot.paramMap.get('id'), this.fromDashboard);


    this.workspaceModels = this.service.models()
      .filter(model => !model.archived)
      .map(model => structuredClone(model));

    const id = this.route.snapshot.paramMap.get('id');

    if (id) {

      const existing = this.workspaceModels.find(
        model => model.id === id
      );

      if (!existing) {

        this.unavailable = true;
        return;
      }

      this.model = existing;

      this.activeTab = 'Fields';

    } else {

      this.workspaceModels.unshift(this.model);
    }

    this.selectedFieldId =
      this.model.fields[0]?.id ?? '';

    this.autoLayout();
    } catch (error) {
      this.loadError = this.service.errorMessage(error);
      this.unavailable = true;
    } finally {
      this.loading = false;
      this.cdr.markForCheck();
    }
  }


  // ========================================
  // COMPUTED PROPERTIES
  // ========================================

  get activeFields(): ModelField[] {

    return this.model.fields.filter(
      field => !field.deprecated
    );
  }


  get primaryKeys(): ModelField[] {

    return this.service.getPrimaryKeys(this.model);
  }


  get selectedField(): ModelField | null {

    return this.model.fields.find(
      field => field.id === this.selectedFieldId
    ) ?? null;
  }


  get relationshipModels(): DataModel[] {

    return this.service.models().filter(
      model =>
        model.id !== this.model.id &&
        !model.archived &&
        model.versions.length > 0
    );
  }


  get relationshipSourceFields(): ModelField[] {

    return this.activeFields.filter(
      field =>
        !field.system &&
        field.storage === 'column'
    );
  }


  get filteredModels(): DataModel[] {

    const search = this.search.trim().toLowerCase();

    return this.workspaceModels.filter(
      model =>
        `${model.name} ${model.key}`
          .toLowerCase()
          .includes(search)
    );
  }


  get unsavedModelsCount(): number {

    return this.workspaceModels.filter(
      model => this.isDirty(model)
    ).length;
  }


  isDirty(model: DataModel): boolean {

    const saved = this.service.modelById().get(model.id);

    if (!saved) {
      return true;
    }

    return JSON.stringify(
      this.service.schemaView(saved)
    ) !== JSON.stringify(
      this.service.schemaView(model)
    );
  }


  isNewModel(model: DataModel): boolean {

    return !this.service.modelById().has(model.id);
  }


  // ========================================
  // MODEL SELECTION
  // ========================================

  selectModel(id: string): void {

    const selected = this.workspaceModels.find(
      model => model.id === id
    );

    if (!selected) {
      return;
    }

    if (this.model.id !== selected.id) {

      this.model = selected;

      this.selectedFieldId =
        selected.fields[0]?.id ?? '';

      this.selectedVersion = null;

      this.errors = [];

      this.message = '';
    }
  }


  focusModel(id: string): void {

    this.selectModel(id);

    const position = this.getPosition(id);

    requestAnimationFrame(() => {

      this.viewport?.nativeElement.scrollTo({

        left: Math.max(
          0,
          position.x * this.zoom - 40
        ),

        top: Math.max(
          0,
          position.y * this.zoom - 40
        ),

        behavior: 'smooth'
      });
    });
  }


  // ========================================
  // TABLE CREATION
  // ========================================

  createTable(): void {

    this.connectMode = false;
    this.connectionSource = null;

    const newModel = this.service.createModel();

    const bottom = this.workspaceModels.reduce(
      (max, item) => {

        const position = this.getPosition(item.id);

        return Math.max(
          max,
          position.y + this.getTableHeight(item)
        );
      },
      0
    );

    this.workspaceModels.push(newModel);

    this.positions[newModel.id] = {
      x: 40,
      y: Math.ceil(
        (bottom + 60) / this.gridSize
      ) * this.gridSize
    };

    this.selectModel(newModel.id);

    this.activeTab = 'General';

    this.focusModel(newModel.id);
  }


  discardNewModel(): void {

    if (!this.isNewModel(this.model)) {
      return;
    }

    if (!confirm('Discard this unsaved data model?')) {
      return;
    }

    const id = this.model.id;

    this.connectMode = false;
    this.connectionSource = null;

    this.workspaceModels =
      this.workspaceModels.filter(
        item => item.id !== id
      );

    delete this.positions[id];

    if (this.workspaceModels.length) {

      this.selectModel(
        this.workspaceModels[0].id
      );

    } else {

      this.model = this.service.createModel();

      this.workspaceModels.push(this.model);

      this.positions[this.model.id] = {
        x: 40,
        y: 40
      };

      this.selectedFieldId =
        this.model.fields[0]?.id ?? '';

      this.activeTab = 'General';

      this.selectedVersion = null;

      this.errors = [];

      this.message = '';
    }
  }


  // ========================================
  // CANVAS DIMENSIONS
  // ========================================

  getPosition(id: string): CanvasPosition {

    return this.positions[id] ?? {
      x: 40,
      y: 40
    };
  }


  getTableHeight(model: DataModel): number {

    return (
      this.tableHeaderHeight +
      Math.max(1, model.fields.length) *
        this.fieldRowHeight +
      2
    );
  }


  get canvasWidth(): number {

    return this.workspaceModels.reduce(
      (max, model) => {

        const position = this.getPosition(model.id);

        return Math.max(
          max,
          position.x + this.tableWidth + 120
        );
      },
      1400
    );
  }


  get canvasHeight(): number {

    return this.workspaceModels.reduce(
      (max, model) => {

        const position = this.getPosition(model.id);

        return Math.max(
          max,
          position.y + this.getTableHeight(model) + 120
        );
      },
      900
    );
  }


  // ========================================
  // ZOOM
  // ========================================

  get zoomPercentage(): number {

    return Math.round(this.zoom * 100);
  }


  zoomIn(): void {

    this.zoom = Math.min(
      1.5,
      Math.round((this.zoom + 0.1) * 10) / 10
    );
  }


  zoomOut(): void {

    this.zoom = Math.max(
      0.5,
      Math.round((this.zoom - 0.1) * 10) / 10
    );
  }


  resetZoom(): void {

    this.zoom = 1;
  }


  toggleSnap(): void {

    this.snapToGrid = !this.snapToGrid;
  }


  // ========================================
  // AUTO LAYOUT
  // ========================================

  autoLayout(): void {

    const ordered = [
      this.model,
      ...this.workspaceModels.filter(
        model => model.id !== this.model.id
      )
    ];

    const columns = 3;

    const horizontalGap = 100;

    const verticalGap = 100;

    let x = 40;

    let y = 40;

    let rowHeight = 0;

    ordered.forEach((model, index) => {

      if (index > 0 && index % columns === 0) {

        x = 40;

        y += Math.ceil(
          (rowHeight + verticalGap) / this.gridSize
        ) * this.gridSize;

        rowHeight = 0;
      }

      this.positions[model.id] = { x, y };

      rowHeight = Math.max(
        rowHeight,
        this.getTableHeight(model)
      );

      x += this.tableWidth + horizontalGap;
    });
  }


  // ========================================
  // POSITION MANAGEMENT
  // ========================================

  private normalizePosition(
    x: number,
    y: number,
    snap = this.snapToGrid
  ): CanvasPosition {

    x = Math.max(20, x);

    y = Math.max(20, y);

    if (snap) {

      x = Math.round(x / this.gridSize)
        * this.gridSize;

      y = Math.round(y / this.gridSize)
        * this.gridSize;
    }

    return { x, y };
  }


  // ========================================
  // TABLE DRAGGING
  // ========================================

  startDrag(
    event: PointerEvent,
    modelId: string,
    canvas: HTMLElement
  ): void {

    if (
      event.button !== 0 ||
      this.connectMode
    ) {
      return;
    }

    this.selectModel(modelId);

    const position = this.getPosition(modelId);

    const bounds = canvas.getBoundingClientRect();

    const mouseX =
      (event.clientX - bounds.left) / this.zoom;

    const mouseY =
      (event.clientY - bounds.top) / this.zoom;

    this.dragState = {

      modelId,

      pointerId: event.pointerId,

      offsetX: mouseX - position.x,

      offsetY: mouseY - position.y
    };

    const element =
      event.currentTarget as HTMLElement;

    element.setPointerCapture(event.pointerId);
  }


  moveDrag(
    event: PointerEvent,
    canvas: HTMLElement
  ): void {

    const drag = this.dragState;

    if (
      !drag ||
      drag.pointerId !== event.pointerId
    ) {
      return;
    }

    const bounds = canvas.getBoundingClientRect();

    const mouseX =
      (event.clientX - bounds.left) / this.zoom;

    const mouseY =
      (event.clientY - bounds.top) / this.zoom;

    this.positions[drag.modelId] =
      this.normalizePosition(
        mouseX - drag.offsetX,
        mouseY - drag.offsetY,
        false
      );
  }


  endDrag(event: PointerEvent): void {

    const drag = this.dragState;

    if (
      !drag ||
      drag.pointerId !== event.pointerId
    ) {
      return;
    }

    const position =
      this.getPosition(drag.modelId);

    this.positions[drag.modelId] =
      this.normalizePosition(
        position.x,
        position.y
      );

    this.dragState = null;

    const element =
      event.currentTarget as HTMLElement;

    if (element.hasPointerCapture(event.pointerId)) {

      element.releasePointerCapture(event.pointerId);
    }
  }


  // ========================================
  // KEYBOARD MOVEMENT
  // ========================================

  moveTableWithKeyboard(
    event: KeyboardEvent,
    id: string
  ): void {

    if (this.connectMode) {
      return;
    }

    const position = this.getPosition(id);

    let x = position.x;

    let y = position.y;

    switch (event.key) {

      case 'ArrowLeft':
        x -= this.gridSize;
        break;

      case 'ArrowRight':
        x += this.gridSize;
        break;

      case 'ArrowUp':
        y -= this.gridSize;
        break;

      case 'ArrowDown':
        y += this.gridSize;
        break;

      default:
        return;
    }

    event.preventDefault();

    this.positions[id] =
      this.normalizePosition(x, y);
  }


  // ========================================
  // LIBRARY DRAG AND DROP
  // ========================================

  startLibraryDrag(
    event: DragEvent,
    modelId: string
  ): void {

    if (this.connectMode) {

      event.preventDefault();
      return;
    }

    event.dataTransfer?.setData(
      'text/plain',
      modelId
    );

    if (event.dataTransfer) {

      event.dataTransfer.effectAllowed = 'move';
    }
  }


  allowDrop(event: DragEvent): void {

    if (this.connectMode) {
      return;
    }

    event.preventDefault();

    if (event.dataTransfer) {

      event.dataTransfer.dropEffect = 'move';
    }
  }


  dropOnCanvas(
    event: DragEvent,
    canvas: HTMLElement
  ): void {

    event.preventDefault();

    if (this.connectMode) {
      return;
    }

    const id =
      event.dataTransfer?.getData('text/plain');

    if (
      !id ||
      !this.workspaceModels.some(
        model => model.id === id
      )
    ) {
      return;
    }

    const bounds = canvas.getBoundingClientRect();

    const x =
      (event.clientX - bounds.left) / this.zoom;

    const y =
      (event.clientY - bounds.top) / this.zoom;

    this.positions[id] =
      this.normalizePosition(
        x - this.tableWidth / 2,
        y - 20
      );

    this.selectModel(id);
  }


  // ========================================
  // TECHNICAL KEY GENERATION
  // ========================================

  private toKey(value: string): string {

    return value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
  }


  changeModelName(name: string): void {

    if (
      !this.model.versions.length &&
      (
        !this.model.key ||
        this.model.key === this.toKey(this.model.name)
      )
    ) {

      this.model.key = this.toKey(name);
    }

    this.model.name = name;
  }


  changeFieldLabel(
    field: ModelField,
    label: string
  ): void {

    if (field.system || field.deprecated) {
      return;
    }

    if (
      !this.isLocked(field) &&
      (
        !field.key ||
        field.key === this.toKey(field.label)
      )
    ) {

      field.key = this.toKey(label);
    }

    field.label = label;
  }


  // ========================================
  // STORAGE STRATEGY
  // ========================================

  changeStorage(strategy: StorageStrategy): void {

    if (this.model.versions.length) {
      return;
    }

    if (
      strategy === 'jsonb' &&
      this.model.fields.some(
        field =>
          field.primaryKey &&
          !field.system
      )
    ) {

      this.message =
        'Custom primary keys require Strict or Hybrid storage.';

      return;
    }

    if (
      strategy === 'jsonb' &&
      this.model.relationships.length
    ) {

      this.message =
        'Remove physical field relationships before switching to JSONB storage.';

      return;
    }

    this.model.strategy = strategy;

    if (strategy === 'hybrid') {
      return;
    }

    for (const field of this.model.fields) {

      if (!field.system) {

        field.storage = strategy === 'strict'
          ? 'column'
          : 'jsonb';
      }
    }
  }


  // ========================================
  // FIELD MANAGEMENT
  // ========================================

  addField(): void {

    const storage = this.model.strategy === 'jsonb'
      ? 'jsonb'
      : 'column';

    const field =
      this.service.createField(storage);

    this.model.fields.push(field);

    this.selectedFieldId = field.id;

    this.activeTab = 'Fields';
  }


  isLocked(field: ModelField): boolean {

    return field.system ||
      this.model.versions.some(
        version =>
          version.schema.fields.some(
            previous => previous.id === field.id
          )
      );
  }


  isReferenced(field: ModelField): boolean {

    return this.workspaceModels.some(item =>

      item.id !== this.model.id &&

      [
        ...item.relationships,
        ...(item.versions.at(-1)?.schema.relationships ?? [])
      ].some(relationship =>

        relationship.targetModelId === this.model.id &&
        relationship.targetFieldId === field.id
      )
    );
  }


  removeField(field: ModelField): void {

    if (field.system) {
      return;
    }

    if (field.primaryKey) {

      this.message =
        'Remove the primary key designation before removing this field.';

      return;
    }

    if (
      this.model.relationships.some(
        relationship =>
          relationship.fieldId === field.id
      )
    ) {

      this.message =
        'Remove the associated relationship first.';

      return;
    }

    if (this.isReferenced(field)) {

      this.message =
        'This field is referenced by another data model.';

      return;
    }

    if (this.isLocked(field)) {

      field.deprecated = true;

      this.message =
        'Field deprecated. Historical definition preserved.';

    } else {

      this.model.fields =
        this.model.fields.filter(
          item => item.id !== field.id
        );

      this.selectedFieldId =
        this.model.fields[0]?.id ?? '';
    }
  }


  restoreField(field: ModelField): void {

    field.deprecated = false;

    this.message = 'Field restored.';
  }


  // ========================================
  // PRIMARY KEY MANAGEMENT
  // ========================================

  canChangePrimaryKey(_field: ModelField): boolean { return false; }

  setPrimaryKey(
    field: ModelField,
    enabled: boolean
  ): void {

    if (!this.canChangePrimaryKey(field)) {

      this.message =
        'Primary key configuration cannot be changed.';

      return;
    }

    field.primaryKey = enabled;

    if (enabled) {

      field.required = true;

      this.message =
        `${field.label || field.key} added to the primary key.`;

    } else {

      this.message =
        `${field.label || field.key} removed from the primary key.`;
    }
  }


  makeSinglePrimaryKey(field: ModelField): void {

    if (!this.canChangePrimaryKey(field)) {
      return;
    }

    for (const item of this.model.fields) {

      item.primaryKey =
        item.id === field.id;
    }

    field.required = true;

    this.message =
      `${field.label || field.key} is now the sole primary key.`;
  }


  isIndividuallyUnique(field: ModelField): boolean {

    return this.service.isUniqueKey(
      this.model,
      field
    );
  }


  // ========================================
  // FOREIGN KEY MANAGEMENT
  // ========================================

  hasForeignKey(
    model: DataModel,
    fieldId: string
  ): boolean {

    return model.relationships.some(
      relationship =>
        relationship.fieldId === fieldId &&
        !!relationship.targetModelId &&
        !!relationship.targetFieldId
    );
  }


  addRelationship(): void {

    this.model.relationships.push({

      id: crypto.randomUUID(),

      fieldId: '',

      targetModelId: '',

      targetFieldId: '',

      type: 'many-to-one'
    });
  }


  removeRelationship(id: string): void {

    this.model.relationships =
      this.model.relationships.filter(
        relationship => relationship.id !== id
      );
  }


  getRelationshipTargetFields(
    relationship: ModelRelationship
  ): ModelField[] {

    const source = this.model.fields.find(
      field => field.id === relationship.fieldId
    );

    if (!source || !relationship.targetModelId) {
      return [];
    }

    return this.service
      .getReferenceFields(relationship.targetModelId)
      .filter(target =>

        this.service.areCompatibleFields(
          source,
          target
        )
      );
  }


  changeRelationshipSource(
    relationship: ModelRelationship,
    fieldId: string
  ): void {

    relationship.fieldId = fieldId;

    relationship.targetFieldId = '';

    const targets =
      this.getRelationshipTargetFields(relationship);

    if (targets.length === 1) {

      relationship.targetFieldId = targets[0].id;
    }
  }


  changeRelationshipTarget(
    relationship: ModelRelationship,
    modelId: string
  ): void {

    relationship.targetModelId = modelId;

    relationship.targetFieldId = '';

    const targets =
      this.getRelationshipTargetFields(relationship);

    if (targets.length === 1) {

      relationship.targetFieldId = targets[0].id;
    }
  }


  // ========================================
  // VISUAL CONNECTION MODE
  // ========================================

  toggleConnectMode(): void {

    this.connectMode = !this.connectMode;

    this.connectionSource = null;

    this.message = this.connectMode

      ? 'Select a source field, then a compatible primary or unique target field.'

      : '';
  }


  isConnectionTarget(
    model: DataModel,
    field: ModelField
  ): boolean {

    if (
      !this.connectMode ||
      !this.connectionSource ||
      model.id === this.connectionSource.modelId
    ) {
      return false;
    }

    const sourceModel = this.workspaceModels.find(
      item =>
        item.id === this.connectionSource?.modelId
    );

    const sourceField = sourceModel?.fields.find(
      item =>
        item.id === this.connectionSource?.fieldId
    );

    if (!sourceField) {
      return false;
    }

    const publishedField = this.service
      .getReferenceFields(model.id)
      .find(item => item.id === field.id);

    return !!publishedField &&
      !field.deprecated &&
      this.service.areCompatibleFields(
        sourceField,
        publishedField
      );
  }


  onTableClick(modelId: string): void {

    if (!this.connectMode) {

      this.selectModel(modelId);

      return;
    }

    if (!this.connectionSource) {

      this.selectModel(modelId);

      this.message =
        'Select a physical field as the relationship source.';

      return;
    }

    if (
      this.connectionSource.modelId === modelId
    ) {

      this.message =
        'Select a different target table.';

      return;
    }

    const sourceModel = this.workspaceModels.find(
      item =>
        item.id === this.connectionSource?.modelId
    );

    const sourceField = sourceModel?.fields.find(
      field =>
        field.id === this.connectionSource?.fieldId
    );

    if (!sourceField) {
      return;
    }

    const targets = this.service
      .getReferenceFields(modelId)
      .filter(field =>
        this.service.areCompatibleFields(
          sourceField,
          field
        )
      );

    if (targets.length === 1) {

      this.completeConnection(
        modelId,
        targets[0].id
      );

    } else if (targets.length > 1) {

      this.message =
        'Multiple compatible keys found. Select the exact target field.';

    } else {

      this.message =
        'No compatible published primary or unique key found.';
    }
  }


  onFieldClick(
    model: DataModel,
    field: ModelField
  ): void {

    if (!this.connectMode) {

      this.selectModel(model.id);

      this.selectedFieldId = field.id;

      this.activeTab = 'Fields';

      return;
    }

    if (this.connectionSource) {

      if (
        this.connectionSource.modelId === model.id
      ) {

        this.message =
          'Select a field from another table.';

        return;
      }

      if (field.deprecated) {

        this.message =
          'Deprecated fields cannot be selected.';

        return;
      }

      this.completeConnection(
        model.id,
        field.id
      );

      return;
    }

    if (
      field.system ||
      field.deprecated ||
      field.storage !== 'column'
    ) {

      this.message =
        'Select an active non-system physical field.';

      return;
    }

    if (
      model.relationships.some(
        relationship =>
          relationship.fieldId === field.id
      )
    ) {

      this.message =
        'This field already has a relationship.';

      return;
    }

    this.selectModel(model.id);

    this.connectionSource = {

      modelId: model.id,

      fieldId: field.id
    };

    this.message =
      'Select a compatible primary or unique target field.';
  }


  completeConnection(
    targetModelId: string,
    targetFieldId: string
  ): void {

    const source = this.connectionSource;

    if (!source) {
      return;
    }

    if (source.modelId === targetModelId) {

      this.message =
        'Self-referencing relationships are not supported yet.';

      return;
    }

    const sourceModel = this.workspaceModels.find(
      model => model.id === source.modelId
    );

    if (!sourceModel) {
      return;
    }

    const sourceField = sourceModel.fields.find(
      field => field.id === source.fieldId
    );

    if (
      !sourceField ||
      sourceField.system ||
      sourceField.deprecated ||
      sourceField.storage !== 'column'
    ) {

      this.message =
        'Invalid relationship source field.';

      return;
    }

    const targetField = this.service
      .getReferenceFields(targetModelId)
      .find(
        field => field.id === targetFieldId
      );

    if (!targetField) {

      this.message =
        'Target field must be a published primary or unique key.';

      return;
    }

    if (
      !this.service.areCompatibleFields(
        sourceField,
        targetField
      )
    ) {

      this.message =
        `Incompatible data types: ${sourceField.type} and ${targetField.type}.`;

      return;
    }

    if (
      sourceModel.relationships.some(
        relationship =>
          relationship.fieldId === sourceField.id
      )
    ) {

      this.message =
        'This field already has a relationship.';

      return;
    }

    sourceModel.relationships.push({

      id: crypto.randomUUID(),

      fieldId: sourceField.id,

      targetModelId,

      targetFieldId,

      type: 'many-to-one'
    });

    this.selectModel(sourceModel.id);

    this.activeTab = 'Relationships';

    this.connectionSource = null;

    this.connectMode = false;

    this.message =
      `Relationship created: ${sourceField.key} → ${targetField.key}`;
  }


  // ========================================
  // SVG RELATIONSHIP LINES
  // ========================================

  get relationshipLines(): RelationshipLine[] {

    const lines: RelationshipLine[] = [];

    for (const source of this.workspaceModels) {

      for (const relationship of source.relationships) {

        const target = this.workspaceModels.find(
          model =>
            model.id === relationship.targetModelId
        );

        if (!target) {
          continue;
        }

        const sourceFieldIndex =
          source.fields.findIndex(
            field =>
              field.id === relationship.fieldId
          );

        const targetFieldIndex =
          target.fields.findIndex(
            field =>
              field.id === relationship.targetFieldId
          );

        if (
          sourceFieldIndex === -1 ||
          targetFieldIndex === -1
        ) {
          continue;
        }

        const sourcePosition =
          this.getPosition(source.id);

        const targetPosition =
          this.getPosition(target.id);

        const sourceToRight =
          targetPosition.x >= sourcePosition.x;

        const sourceX = sourceToRight

          ? sourcePosition.x + this.tableWidth

          : sourcePosition.x;

        const targetX = sourceToRight

          ? targetPosition.x

          : targetPosition.x + this.tableWidth;

        const sourceY =
          sourcePosition.y +
          1 +
          this.tableHeaderHeight +
          sourceFieldIndex * this.fieldRowHeight +
          this.fieldRowHeight / 2;

        const targetY =
          targetPosition.y +
          1 +
          this.tableHeaderHeight +
          targetFieldIndex * this.fieldRowHeight +
          this.fieldRowHeight / 2;

        const direction =
          sourceToRight ? 1 : -1;

        const distance = Math.max(
          40,
          Math.min(
            120,
            Math.abs(targetX - sourceX) / 2
          )
        );

        const control1X =
          sourceX + direction * distance;

        const control2X =
          targetX - direction * distance;

        const path =
          `M ${sourceX} ${sourceY}
           C ${control1X} ${sourceY},
             ${control2X} ${targetY},
             ${targetX} ${targetY}`;

        lines.push({

          id: relationship.id,

          path,

          label: relationship.type === 'one-to-one'
            ? '1:1'
            : 'N:1',

          labelX: (sourceX + targetX) / 2,

          labelY: (sourceY + targetY) / 2 - 10,

          active:
            source.id === this.model.id ||
            target.id === this.model.id
        });
      }
    }

    return lines;
  }


  // ========================================
  // SAVE AND PUBLISH
  // ========================================

  private replaceWorkspaceModel(
    saved: DataModel, previousId = saved.id
  ): void {

    this.workspaceModels =
      this.workspaceModels.map(
        model =>
          model.id === previousId
            ? saved
            : model
      );

    if (previousId !== saved.id) {
      this.positions[saved.id] = this.getPosition(previousId);
      delete this.positions[previousId];
      for (const model of this.workspaceModels) {
        for (const rel of model.relationships) {
          if (rel.targetModelId === previousId) rel.targetModelId = saved.id;
        }
      }
    }
    this.model = saved;
  }


  async saveDraft(): Promise<void> {
    if (this.busy || this.loading || this.unavailable || !this.canSave()) return;
    this.busy = true;
    try {
      const previousId = this.model.id;
      const saved = await this.service.save(this.model);
      this.replaceWorkspaceModel(saved, previousId);
      this.message = 'Draft saved to database.';
    } catch (error) { this.message = this.service.errorMessage(error); }
    finally { this.busy = false; this.cdr.markForCheck(); }
  }

  async review(): Promise<void> {
    if (this.busy || this.loading || this.unavailable || !this.canPublish()) return;
    this.connectMode = false;
    this.connectionSource = null;
    this.errors = this.service.validate(this.model);
    this.showReview = true;
    if (this.errors.length) return;
    this.busy = true;
    try { await this.service.validateRemote(this.model); }
    catch (error) { this.errors = [this.service.errorMessage(error)]; }
    finally { this.busy = false; this.cdr.markForCheck(); }
  }

  async publish(): Promise<void> {
    if (this.busy || this.loading || this.unavailable || !this.canPublish()) return;
    this.errors = this.service.validate(this.model);
    if (this.errors.length) return;
    this.busy = true;
    try {
      const previousId = this.model.id;
      if (this.isNewModel(this.model) || this.isDirty(this.model)) {
        const draft = await this.service.save(this.model);
        this.replaceWorkspaceModel(draft, previousId);
      }
      const saved = await this.service.publish(this.model);
      this.replaceWorkspaceModel(saved);
      this.showReview = false;
      this.message = `Version ${saved.versions.length} published successfully.`;
    } catch (error) { this.errors = [this.service.errorMessage(error)]; }
    finally { this.busy = false; this.cdr.markForCheck(); }
  }

  // ========================================
  // NAVIGATION
  // ========================================

  goBack(): void {
    if (this.busy) return;

    if (
      !this.unavailable &&
      this.unsavedModelsCount > 0 &&
      !confirm(
        'There are unsaved model changes. Leave the workspace?'
      )
    ) {
      return;
    }

    void this.router.navigate([
      this.dashboardUrl
    ]);
  }
}