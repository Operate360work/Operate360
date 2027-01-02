
import { summarizeRows, type ViewFilter } from '../../../../core/services/view-analysis';
import {
  Component,
  computed,
  inject,
  signal
} from '@angular/core';

import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { AuthService } from '../../../../core/services/auth.service';

import {
  DataModelService,
  ModelField
} from '../../../../core/services/data-models.service';

import {
  FormRepositoryService
} from '../../../../core/services/form-repository.service';

import {
  EngineBindingService,
  FormBinding,
  formFields,
  modelFields,
  publishedVersion
} from '../../../../core/services/engine-binding.service';

import {
  EngineAccessService
} from '../../../../core/services/engine-access.service';

import {
  ViewPreviewRepository,
  newView,
  defaultColumn
} from '../../../../core/services/view-preview-repository.service';

import {
  PreviewRecord,
  ViewAction,
  ViewColumn,
  ViewDefinition,
  ViewSchema,
  ViewType,
  ViewVersionRecord
} from '../../../../core/models/dynamic-view-schema.model';

import {
  FormSchema,
  JsonObject
} from '../../../../core/models/dynamic-form-schema.model';

import {
  DynamicForm
} from '../../../../shared/reusable-components/dynamic-form/dynamic-form';


// ==========================================
// TYPES
// ==========================================

type Tab =
  | 'source'
  | 'columns'
  | 'behaviour'
  | 'actions'
  | 'appearance';

type Modal = {
  action: ViewAction;
  record: PreviewRecord | null;
  schema: FormSchema;
  binding: FormBinding;
  initial: JsonObject;
};


// ==========================================
// VIEW BUILDER COMPONENT
// ==========================================

@Component({
  selector: 'app-view-builder-studio',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    DynamicForm
  ],
  providers: [ViewPreviewRepository],
  templateUrl: './view-builder-studio.html'
})
export class ViewBuilderStudio {


  // ========================================
  // SERVICES
  // ========================================

  private readonly auth = inject(AuthService);

  private readonly modelsService =
    inject(DataModelService);

  private readonly formsRepo =
    inject(FormRepositoryService);

  private readonly bindings =
    inject(EngineBindingService);

  private readonly access =
    inject(EngineAccessService);

  readonly repo =
    inject(ViewPreviewRepository);


  // ========================================
  // CLIENT CONTEXT AND BACK NAVIGATION
  // ========================================

  readonly client =
    this.auth.currentOrganization;

  readonly dashboardRoute = computed(() =>

    this.auth.session()?.partnerRole === 'partner-user'

      ? '/partner/user-dashboard'

      : '/partner/dashboard'

  );


  // ========================================
  // DATA SOURCES
  // ========================================

  readonly models = computed(() =>

    this.modelsService.models().filter(
      model => !model.archived && model.versions.length
    )

  );

  // Only published models can be used
  // when creating a new view.

  readonly publishedModels = computed(() =>

    this.models().filter(
      model => !!publishedVersion(model)
    )

  );

  readonly forms = signal<{
    id: string;
    name: string;
    schema: FormSchema;
    binding: FormBinding;
    version: number;
  }[]>([]);


  // ========================================
  // GENERAL STATE
  // ========================================

  readonly loading = signal(true);

  readonly error = signal('');

  readonly notice = signal('');

  readonly busy = signal(false);

  readonly recordsLoading = signal(false);

  readonly recordError = signal('');

  readonly screen = signal<
    'dashboard' | 'designer' | 'runtime'
  >('dashboard');

  readonly tab = signal<Tab>('source');

  readonly tabs: {
    id: Tab;
    label: string;
  }[] = [
    {
      id: 'source',
      label: 'Data source'
    },
    {
      id: 'columns',
      label: 'Columns & layout'
    },
    {
      id: 'behaviour',
      label: 'Search, filters & sorting'
    },
    {
      id: 'actions',
      label: 'Form & action bindings'
    },
    {
      id: 'appearance',
      label: 'Appearance'
    }
  ];

  readonly activeTabLabel = computed(() =>

    this.tabs.find(
      item => item.id === this.tab()
    )?.label ?? 'Configuration'

  );

  readonly types: ViewType[] = [
    'table',
    'kanban',
    'calendar'
  ];

  readonly actionTypes: ViewAction[] = [
    'create',
    'edit',
    'details'
  ];


  // ========================================
  // VIEW CONFIGURATION STATE
  // ========================================

  readonly draft =
    signal<ViewSchema | null>(null);

  readonly selectedModel = signal('');

  readonly selectedType =
    signal<ViewType>('table');

  readonly newName = signal('');

  readonly createOpen = signal(false);

  readonly activeColumn = signal('');

  readonly groupInput = signal('');

  readonly publication =
    signal<number | null>(null);

  readonly history =
    signal<ViewVersionRecord[] | null>(null);


  // ========================================
  // LIBRARY SEARCH AND PAGINATION
  // ========================================

  readonly dashboardSearch = signal('');

  readonly showArchived = signal(false);

  readonly libraryPage = signal(1);

  readonly libraryPageSize = signal(10);

  readonly matches = computed(() =>

    this.repo.views().filter(view =>

      view.archived === this.showArchived() &&

      `${view.draft.name} ${view.draft.type}`
        .toLowerCase()
        .includes(
          this.dashboardSearch().trim().toLowerCase()
        )

    )

  );

  readonly libraryPageCount = computed(() =>

    Math.max(
      1,
      Math.ceil(
        this.matches().length / this.libraryPageSize()
      )
    )

  );

  readonly libraryCurrentPage = computed(() =>

    Math.max(
      1,
      Math.min(
        this.libraryPage(),
        this.libraryPageCount()
      )
    )

  );

  readonly libraryRows = computed(() => {

    const size = this.libraryPageSize();

    const start =
      (this.libraryCurrentPage() - 1) * size;

    return this.matches().slice(
      start,
      start + size
    );

  });

  setDashboardSearch(value: string): void {

    this.dashboardSearch.set(value);

    this.libraryPage.set(1);

  }

  setLibraryPageSize(size: number): void {

    this.libraryPageSize.set(size);

    this.libraryPage.set(1);

  }

  changeLibraryPage(delta: number): void {

    this.libraryPage.set(

      Math.max(
        1,
        Math.min(
          this.libraryCurrentPage() + delta,
          this.libraryPageCount()
        )
      )

    );

  }

  toggleArchived(): void {

    this.showArchived.update(value => !value);

    this.libraryPage.set(1);

  }


  // ========================================
  // LIBRARY STATISTICS
  // ========================================

  readonly publishedCount = computed(() =>

    this.repo.views().filter(
      view => view.published && !view.archived
    ).length

  );

  readonly draftCount = computed(() =>

    this.repo.views().filter(
      view => !view.published && !view.archived
    ).length

  );

  readonly archivedCount = computed(() =>

    this.repo.views().filter(
      view => view.archived
    ).length

  );


  // ========================================
  // RUNTIME FILTERING STATE
  // ========================================

  readonly query = signal('');

  readonly filterField = signal('');

  readonly filterValue = signal('');
  readonly extraFilters = signal<ViewFilter[]>([]);
  readonly summaryGroup = signal('');
  readonly summaryNumber = signal('');
  readonly summaryRows = computed(() => summarizeRows(this.filtered(), this.summaryGroup(), this.summaryNumber(), (r,id)=>this.value(r,id)));
  readonly numericColumns = computed(() => (this.draft()?.columns ?? []).filter(c=>['integer','decimal'].includes(this.field(c.fieldId)?.type ?? '')));
  addFilter() {
    const fieldId=this.filterField(), value=this.filterValue();
    if(!fieldId || !value || !this.draft()?.settings.filter) return;
    this.extraFilters.update(rows=>[...rows.filter(r=>r.fieldId!==fieldId),{fieldId,value}].slice(-20));
    this.filterField.set(''); this.filterValue.set(''); this.page.set(1);
  }
  removeFilter(fieldId:string) {this.extraFilters.update(rows=>rows.filter(r=>r.fieldId!==fieldId));this.page.set(1);}
  formatSummary(value:number|null) {return value===null?'—':new Intl.NumberFormat(undefined,{maximumFractionDigits:4}).format(value);}


  readonly sortField = signal('');

  readonly ascending = signal(true);

  readonly page = signal(1);

  readonly month = signal(
    new Date(
      new Date().getFullYear(),
      new Date().getMonth(),
      1
    )
  );


  // ========================================
  // MODAL STATE
  // ========================================

  readonly modal =
    signal<Modal | null>(null);

  readonly modalError = signal('');

  readonly modalBusy = signal(false);


  // ========================================
  // REQUEST AND SESSION MANAGEMENT
  // ========================================

  private recordRequest = 0;

  private modalRequest = 0;

  private draggedColumn = '';

  private draggedRecord = '';

  private session =
    this.auth.session();


  // ========================================
  // PERMISSIONS
  // ========================================

  readonly canWrite = computed(() =>

    this.screen() === 'runtime' &&

    this.publication() !== null &&

    !this.recordsLoading() &&

    !this.recordError()

  );

  can(action: string): boolean {

    return this.access.hasPermission(
      'view_builder',
      action
    );

  }

  canRecord(
    action: 'create' | 'edit' | 'delete'
  ): boolean {

    const modelAction = this.session?.partnerId

      ? action

      : `${action}_records`;

    return this.canWrite() &&

      this.can(action) &&

      this.access.hasPermission(
        'data_model_designer',
        modelAction
      );

  }


  // ========================================
  // MODEL AND FIELD BINDINGS
  // ========================================

  readonly model = computed(() =>

    this.models().find(
      model => model.id === this.draft()?.modelId
    )

  );

  readonly version = computed(() =>

    publishedVersion(
      this.model(),
      this.draft()?.modelVersion
    )

  );

  readonly fields = computed(() => {

    const version = this.version();

    return version
      ? modelFields(version)
      : [];

  });

  readonly currentColumn = computed(() =>

    this.draft()?.columns.find(
      column => column.fieldId === this.activeColumn()
    )

  );

  readonly rows = computed(() =>

    this.repo.rows(
      this.draft()?.modelId ?? ''
    )

  );

  readonly formOptions = computed(() =>

    this.forms().filter(form =>

      form.binding.modelId === this.draft()?.modelId &&

      form.binding.modelVersion === this.draft()?.modelVersion

    )

  );


  // ========================================
  // SEARCH, FILTERING AND SORTING
  // ========================================

  readonly filtered = computed(() => {

    const draft = this.draft();

    if (!draft) {
      return [];
    }

    let rows = [...this.rows()];

    const query =
      this.query().trim().toLowerCase();

    if (draft.settings.search && query) {

      rows = rows.filter(record =>

        draft.columns
          .filter(column => column.searchable)
          .some(column =>

            String(
              this.value(record, column.fieldId) ?? ''
            )
              .toLowerCase()
              .includes(query)

          )

      );

    }

    if (
      draft.settings.filter &&
      this.filterField() &&
      this.filterValue()
    ) {

      rows = rows.filter(record =>

        String(
          this.value(record, this.filterField()) ?? ''
        ) === this.filterValue()

      );

    }

    if(draft.settings.filter){
      for(const f of this.extraFilters()) if(draft.columns.some(c=>c.fieldId===f.fieldId && c.filterable)) rows=rows.filter(r=>String(this.value(r,f.fieldId)??'')===f.value);
    }

    if (
      draft.settings.sort &&
      this.sortField()
    ) {

      rows.sort((a, b) => {

        const x = this.value(a, this.sortField());

        const y = this.value(b, this.sortField());

        const result =

          typeof x === 'number' &&
          typeof y === 'number'

            ? x - y

            : String(x ?? '').localeCompare(
                String(y ?? ''),
                undefined,
                { numeric: true }
              );

        return result * (this.ascending() ? 1 : -1);

      });

    }

    return rows;

  });

  readonly pageCount = computed(() =>

    Math.max(
      1,
      Math.ceil(
        this.filtered().length /
        (this.draft()?.settings.pageSize || 10)
      )
    )

  );

  readonly pageRows = computed(() => {

    const settings =
      this.draft()?.settings;

    if (!settings?.pagination) {
      return this.filtered();
    }

    const page =
      Math.min(this.page(), this.pageCount());

    return this.filtered().slice(
      (page - 1) * settings.pageSize,
      page * settings.pageSize
    );

  });

  readonly filterValues = computed(() =>

    [...new Set(

      this.rows()
        .map(record =>

          String(
            this.value(
              record,
              this.filterField()
            ) ?? ''
          )

        )
        .filter(Boolean)

    )]

  );

  nextPage(): void {

    this.page.update(page =>

      Math.min(
        page + 1,
        this.pageCount()
      )

    );

  }


  // ========================================
  // KANBAN GROUPS
  // ========================================

  readonly groups = computed(() => {

    const kanban = this.draft()?.kanban;

    if (!kanban) {
      return [];
    }

    return [...new Set([

      ...kanban.groups,

      ...this.rows().map(record =>

        String(
          this.value(record, kanban.groupFieldId) ?? ''
        ) || '(Unassigned)'

      )

    ])];

  });


  // ========================================
  // CALENDAR STATE
  // ========================================

  readonly monthLabel = computed(() =>

    this.month().toLocaleDateString(
      undefined,
      {
        month: 'long',
        year: 'numeric'
      }
    )

  );

  readonly days = computed(() => {

    const month = this.month();

    const start = new Date(
      month.getFullYear(),
      month.getMonth(),
      1
    );

    start.setDate(1 - start.getDay());

    return Array.from(
      { length: 42 },
      (_, index) => {

        const date = new Date(start);

        date.setDate(
          start.getDate() + index
        );

        return {
          key: this.dateKey(date),
          day: date.getDate(),
          current:
            date.getMonth() === month.getMonth()
        };

      }
    );

  });

  newDateMonth(): Date {

    const date = new Date();

    return new Date(
      date.getFullYear(),
      date.getMonth(),
      1
    );

  }


  // ========================================
  // VALIDATION
  // ========================================

  readonly errors = computed(() =>

    this.validate(this.draft())

  );


  // ========================================
  // INITIALIZATION
  // ========================================

  async ngOnInit() {

    await this.reloadSources();

  }

  private assertSession(): void {

    if (this.auth.session() !== this.session) {

      throw new Error(
        'Client context changed. Reopen View Builder.'
      );

    }

  }


  // ========================================
  // LOAD LIVE DATA SOURCES
  // ========================================

  async reloadSources() {

    if (this.busy()) {
      return;
    }

    this.loading.set(true);

    this.error.set('');

    this.forms.set([]);

    const report = (e: unknown) =>

      this.error.update(old =>

        [
          old,
          this.repo.errorMessage(e)
        ]
          .filter(Boolean)
          .join(' · ')

      );

    try {

      this.assertSession();

      await Promise.all([

        this.repo.load().catch(report),

        this.modelsService.load(true).catch(report),

        this.access.mine().catch(report)

      ]);

      this.assertSession();

      if (!this.publishedModels().some(

        model => model.id === this.selectedModel()

      )) {

        this.selectedModel.set(
          this.publishedModels()[0]?.id ?? ''
        );

      }

      if (
        this.access.hasPermission(
          'form_builder',
          'view'
        )
      ) {

        const list =
          await this.formsRepo.list();

        this.assertSession();

        const candidates = list.filter(
          form => form.isPublished && !form.isArchived
        );

        // Preserve existing published-version loading.
        // Do not replace with mutable form drafts.

        const available:
          ReturnType<typeof this.forms> = [];

        for (
          let i = 0;
          i < candidates.length;
          i += 8
        ) {

          const batch = await Promise.allSettled(

            candidates.slice(i, i + 8).map(async form => {

              const version =
                await this.formsRepo.version(
                  form.id,
                  form.version
                );

              const binding =
                version.schema.modelBinding;

              return binding

                ? {
                    id: form.id,
                    name: version.schema.metadata.name,
                    schema: version.schema,
                    binding,
                    version: form.version
                  }

                : null;

            })

          );

          this.assertSession();

          for (const result of batch) {

            if (
              result.status === 'fulfilled' &&
              result.value
            ) {

              available.push(result.value);

            } else if (
              result.status === 'rejected'
            ) {

              report(result.reason);

            }

          }

        }

        this.forms.set(available);

      }

    } catch (e) {

      report(e);

    } finally {

      this.loading.set(false);

    }

    if (this.draft()) {

      void this.loadRows();

    }

  }


  // ========================================
  // LOAD DATABASE RECORDS
  // ========================================

  async loadRows() {

    const draft = this.draft();

    const request = ++this.recordRequest;

    this.repo.clearRows();

    this.recordError.set('');

    this.recordsLoading.set(false);

    if (!draft) {
      return;
    }

    if (!this.version()) {

      this.recordError.set(
        'Published data model is unavailable. Check access or restore the source model.'
      );

      return;

    }

    this.recordsLoading.set(true);

    try {

      this.assertSession();

      await this.repo.loadRows(
        draft,
        this.fields(),
        this.publication()
      );

    } catch (e) {

      if (request === this.recordRequest) {

        this.recordError.set(
          this.repo.errorMessage(e)
        );

      }

    } finally {

      if (request === this.recordRequest) {

        this.recordsLoading.set(false);

      }

    }

  }


  // ========================================
  // UPDATE VIEW CONFIGURATION
  // ========================================

  update(fn: (draft: ViewSchema) => void) {

    if (
      this.busy() ||
      this.screen() !== 'designer'
    ) {

      return;

    }

    this.draft.update(draft => {

      if (!draft) {
        return draft;
      }

      const next = structuredClone(draft);

      fn(next);

      return next;

    });

  }

  setName(name: string) {

    this.update(draft => draft.name = name);

  }

  setDescription(value: string) {

    this.update(
      draft => draft.description = value
    );

  }

  setType(type: ViewType) {

    this.update(draft => draft.type = type);

    this.resetFilters();

  }

  setting<K extends keyof ViewSchema['settings']>(
    key: K,
    value: ViewSchema['settings'][K]
  ) {

    this.update(
      draft => draft.settings[key] = value
    );

    this.page.set(1);

    if (key === 'filter' && !value) {

      this.filterField.set('');

      this.filterValue.set('');
      this.extraFilters.set([]);

    }

  }

  kanban<K extends keyof ViewSchema['kanban']>(
    key: K,
    value: ViewSchema['kanban'][K]
  ) {

    this.update(
      draft => draft.kanban[key] = value
    );

  }

  calendar<K extends keyof ViewSchema['calendar']>(
    key: K,
    value: ViewSchema['calendar'][K]
  ) {

    this.update(
      draft => draft.calendar[key] = value
    );

  }

  conditional<K extends keyof ViewSchema['conditional']>(
    key: K,
    value: ViewSchema['conditional'][K]
  ) {

    this.update(
      draft => draft.conditional[key] = value
    );

  }

  formRef(form: {
    id: string;
    version: number;
  }): string {

    return `${form.id}@${form.version}`;

  }

  action(
    action: ViewAction,
    id: string
  ) {

    this.update(
      draft => draft.actions[action] = id
    );

  }


  // ========================================
  // CREATE AND OPEN VIEW
  // ========================================

  create() {

    if (
      !this.can('create') ||
      this.loading() ||
      this.busy()
    ) {

      return;

    }

    const model = this.publishedModels().find(
      item => item.id === this.selectedModel()
    );

    const version =
      publishedVersion(model);

    if (!model || !version) {
      return;
    }

    const draft = newView(
      model,
      version,
      this.selectedType(),
      this.newName().trim()
    );

    this.open(draft);

    this.createOpen.set(false);

  }

  open(draft: ViewSchema) {

    if (this.busy()) {
      return;
    }

    this.publication.set(null);

    this.draft.set(
      structuredClone(draft)
    );

    this.activeColumn.set(
      draft.columns[0]?.fieldId ?? ''
    );

    this.screen.set('designer');

    this.tab.set('source');

    this.resetFilters();

    this.notice.set('');

    void this.loadRows();

  }


  // ========================================
  // BACK TO VIEW LIBRARY
  // ========================================

  back() {

    if (
      this.busy() ||
      this.modalBusy()
    ) {

      return;

    }

    this.publication.set(null);

    this.recordRequest++;

    this.repo.clearRows();

    this.recordsLoading.set(false);

    this.modalRequest++;

    this.modal.set(null);

    this.screen.set('dashboard');

    this.draft.set(null);

    this.notice.set('');

  }


  // ========================================
  // CHANGE MODEL AND VERSION
  // ========================================

  changeModel(id: string) {

    const draft = this.draft();

    const model = this.models().find(
      item => item.id === id
    );

    const version =
      publishedVersion(model);

    if (
      !draft ||
      !model ||
      !version ||
      id === draft.modelId
    ) {

      return;

    }

    if (!confirm(
      'Changing the data source resets columns and form bindings. Continue?'
    )) {

      return;

    }

    const next = newView(
      model,
      version,
      draft.type,
      draft.name
    );

    next.id = draft.id;

    next.description = draft.description;

    this.open(next);

  }

  refreshVersion() {

    const draft = this.draft();

    const version =
      publishedVersion(this.model());

    if (
      !draft ||
      !version ||
      version.version === draft.modelVersion
    ) {

      return;

    }

    if (!confirm(
      'Upgrade to latest published model? Review column and form bindings afterwards.'
    )) {

      return;

    }

    this.update(next => {

      next.modelVersion = version.version;

      next.actions = {
        create: '',
        edit: '',
        details: ''
      };

    });

    void this.loadRows();

  }


  // ========================================
  // FIELD AND DISPLAY HELPERS
  // ========================================

  resetFilters() {

    this.query.set('');
    this.extraFilters.set([]); this.summaryGroup.set(''); this.summaryNumber.set('');

    this.filterField.set('');

    this.filterValue.set('');

    this.sortField.set('');

    this.page.set(1);

  }

  field(id: string): ModelField | undefined {

    return this.fields().find(
      field => field.id === id
    );

  }

  value(
    record: PreviewRecord,
    id: string
  ) {

    const field = this.field(id);

    return field
      ? record[field.key]
      : null;

  }

  format(
    record: PreviewRecord,
    column: ViewColumn
  ): string {

    const value =
      this.value(record, column.fieldId);

    if (
      value === undefined ||
      value === null ||
      value === ''
    ) {

      return '—';

    }

    if (
      column.format === 'currency' &&
      Number.isFinite(Number(value))
    ) {

      return Number(value).toLocaleString(
        'en-IN',
        {
          style: 'currency',
          currency: 'INR'
        }
      );

    }

    if (
      column.format === 'date' &&
      typeof value === 'string'
    ) {

      const date = new Date(

        value.length === 10

          ? value + 'T00:00:00'

          : value

      );

      if (!Number.isNaN(date.getTime())) {

        return date.toLocaleDateString('en-IN');

      }

    }

    return typeof value === 'boolean'

      ? value ? 'Yes' : 'No'

      : String(value);

  }

  detailFields(modal: Modal) {

    return formFields(modal.schema.nodes).map(
      field => ({
        key: field.id,
        label: field.label,
        value: modal.initial[field.key]
      })
    );

  }

  modelName(id: string): string {

    return this.models().find(
      model => model.id === id
    )?.name ?? 'Unavailable model';

  }

  state(view: ViewDefinition): string {

    return view.archived

      ? 'Archived'

      : !view.published

        ? 'Draft'

        : JSON.stringify(view.published) ===
          JSON.stringify(view.draft)

          ? 'Published'

          : 'Published · draft changes';

  }


  // ========================================
  // COLUMN CONFIGURATION
  // ========================================

  hasColumn(id: string): boolean {

    return this.draft()?.columns.some(
      column => column.fieldId === id
    ) ?? false;

  }

  toggleColumn(
    field: ModelField,
    checked: boolean
  ) {

    this.update(draft => {

      if (
        checked &&
        !draft.columns.some(
          column => column.fieldId === field.id
        )
      ) {

        draft.columns.push(
          defaultColumn(field)
        );

      } else if (!checked) {

        draft.columns =
          draft.columns.filter(
            column => column.fieldId !== field.id
          );

      }

    });

    if (checked) {

      this.activeColumn.set(field.id);

    } else if (
      this.activeColumn() === field.id
    ) {

      this.activeColumn.set(
        this.draft()?.columns[0]?.fieldId ?? ''
      );

    }

  }

  column<K extends keyof ViewColumn>(
    id: string,
    key: K,
    value: ViewColumn[K]
  ) {

    this.update(draft => {

      const column = draft.columns.find(
        item => item.fieldId === id
      );

      if (column) {

        column[key] = value;

      }

    });

  }

  moveColumn(
    id: string,
    delta: number
  ) {

    this.update(draft => {

      const i = draft.columns.findIndex(
        column => column.fieldId === id
      );

      const j = i + delta;

      if (
        i < 0 ||
        j < 0 ||
        j >= draft.columns.length
      ) {

        return;

      }

      const [column] =
        draft.columns.splice(i, 1);

      draft.columns.splice(j, 0, column);

    });

  }

  dragColumn(
    event: DragEvent,
    id: string
  ) {

    this.draggedColumn = id;

    event.dataTransfer?.setData(
      'text/plain',
      id
    );

  }

  dropColumn(
    event: DragEvent,
    id: string
  ) {

    event.preventDefault();

    const from = this.draggedColumn;

    this.draggedColumn = '';

    this.update(draft => {

      const i = draft.columns.findIndex(
        column => column.fieldId === from
      );

      const j = draft.columns.findIndex(
        column => column.fieldId === id
      );

      if (
        i < 0 ||
        j < 0 ||
        i === j
      ) {

        return;

      }

      const [column] =
        draft.columns.splice(i, 1);

      draft.columns.splice(j, 0, column);

    });

  }


  // ========================================
  // KANBAN CONFIGURATION
  // ========================================

  toggleCard(
    id: string,
    checked: boolean
  ) {

    this.update(draft =>

      draft.kanban.cardFieldIds = checked

        ? [
            ...new Set([
              ...draft.kanban.cardFieldIds,
              id
            ])
          ]

        : draft.kanban.cardFieldIds.filter(
            field => field !== id
          )

    );

  }

  addGroup() {

    const group =
      this.groupInput().trim();

    if (group) {

      this.update(draft =>

        draft.kanban.groups = [

          ...new Set([
            ...draft.kanban.groups,
            group
          ])

        ]

      );

    }

    this.groupInput.set('');

  }

  removeGroup(group: string) {

    this.update(draft =>

      draft.kanban.groups =
        draft.kanban.groups.filter(
          item => item !== group
        )

    );

  }

  groupRows(group: string) {

    return this.filtered().filter(record =>

      (
        String(

          this.value(
            record,
            this.draft()?.kanban.groupFieldId ?? ''
          ) ?? ''

        ) || '(Unassigned)'

      ) === group

    );

  }

  dragRecord(
    event: DragEvent,
    record: PreviewRecord
  ) {

    this.draggedRecord = record._record_id!;

    event.dataTransfer?.setData(
      'text/plain',
      record._record_id!
    );

  }

  dropRecord(
    event: DragEvent,
    group: string
  ) {

    event.preventDefault();

    const id = this.draggedRecord;

    this.draggedRecord = '';

    const draft = this.draft();

    const record = this.rows().find(
      record => record._record_id! === id
    );

    const field = this.field(
      draft?.kanban.groupFieldId ?? ''
    );

    if (
      !draft?.kanban.movable ||
      !draft.actions.edit ||
      !record ||
      !field ||
      field.type !== 'text'
    ) {

      return;

    }

    if (this.canRecord('edit')) {

      void this.writeRecord(
        {
          [field.key]:
            group === '(Unassigned)' ? '' : group
        },
        record._record_id!,
        false,
        true
      );

    }

  }


  // ========================================
  // RECORD SORTING
  // ========================================

  sort(id: string) {

    if (!this.draft()?.settings.sort) {
      return;
    }

    if (this.sortField() === id) {

      this.ascending.update(
        value => !value
      );

    } else {

      this.sortField.set(id);

      this.ascending.set(true);

    }

    this.page.set(1);

  }


  // ========================================
  // CALENDAR HELPERS
  // ========================================

  dateKey(date: Date): string {

    return `${date.getFullYear()}-${String(
      date.getMonth() + 1
    ).padStart(2, '0')}-${String(
      date.getDate()
    ).padStart(2, '0')}`;

  }

  shiftMonth(delta: number) {

    const date = this.month();

    this.month.set(

      new Date(
        date.getFullYear(),
        date.getMonth() + delta,
        1
      )

    );

  }

  events(day: string) {

    const id =
      this.draft()?.calendar.dateFieldId ?? '';

    return this.filtered().filter(record =>

      String(
        this.value(record, id) ?? ''
      ).slice(0, 10) === day

    );

  }


  // ========================================
  // TAILWIND CONDITIONAL FORMATTING
  // ========================================

  // All utility classes are written explicitly
  // so Tailwind can detect them during compilation.
  // No custom tone-* CSS classes are required.

  colorClass(record: PreviewRecord): string {

    const draft = this.draft();

    if (
      !draft?.conditional.fieldId ||
      String(

        this.value(
          record,
          draft.conditional.fieldId
        ) ?? ''

      ) !== draft.conditional.equals
    ) {

      return '';

    }

    switch (draft.conditional.color) {

      case 'amber':
        return 'bg-amber-100 text-amber-900';

      case 'green':
        return 'bg-green-100 text-green-900';

      case 'red':
        return 'bg-red-100 text-red-900';

      case 'blue':
        return 'bg-blue-100 text-blue-900';

      default:
        return '';

    }

  }

  eventColor(record: PreviewRecord): string {

    const id =
      this.draft()?.calendar.colorFieldId ?? '';

    const value =
      String(this.value(record, id) ?? '');

    const colors = [
      'bg-blue-100 text-blue-800 border-blue-200',
      'bg-green-100 text-green-800 border-green-200',
      'bg-amber-100 text-amber-800 border-amber-200',
      'bg-violet-100 text-violet-800 border-violet-200'
    ];

    const index =

      [...value].reduce(
        (total, character) =>
          total + character.charCodeAt(0),
        0
      ) % colors.length;

    return colors[index];

  }


  // ========================================
  // VALIDATE VIEW DEFINITION
  // ========================================

  validate(draft: ViewSchema | null): string[] {

    if (!draft) {

      return ['No view selected.'];

    }

    const errors: string[] = [];

    const version = publishedVersion(

      this.models().find(
        model => model.id === draft.modelId
      ),

      draft.modelVersion

    );

    if (!version) {

      return [
        'Published model version is unavailable.'
      ];

    }

    const fields =
      modelFields(version);

    const ids =
      new Set(fields.map(field => field.id));

    if (!draft.name.trim()) {

      errors.push('View name is required.');

    }

    if (
      !draft.columns.length &&
      draft.type === 'table'
    ) {

      errors.push('Select at least one column.');

    }

    if (draft.columns.some(column =>

      !ids.has(column.fieldId) ||

      !column.label.trim() ||

      !Number.isFinite(column.width) ||

      column.width < 60 ||

      column.width > 600

    )) {

      errors.push(
        'Invalid column configuration.'
      );

    }

    if (

      new Set(
        draft.columns.map(column => column.fieldId)
      ).size !== draft.columns.length

    ) {

      errors.push('Duplicate columns.');

    }

    if (
      ![5, 10, 20, 50].includes(
        draft.settings.pageSize
      )
    ) {

      errors.push('Invalid page size.');

    }

    if (

      draft.type === 'kanban' &&

      (

        !fields.some(field =>

          field.id === draft.kanban.groupFieldId &&
          field.type === 'text'

        ) ||

        !ids.has(draft.kanban.titleFieldId) ||

        draft.kanban.cardFieldIds.some(
          id => !ids.has(id)
        )

      )

    ) {

      errors.push(
        'Kanban requires a text grouping field, title and valid card fields.'
      );

    }

    if (

      draft.type === 'calendar' &&

      (

        !fields.some(field =>

          field.id === draft.calendar.dateFieldId &&

          ['date', 'datetime'].includes(field.type)

        ) ||

        !ids.has(draft.calendar.titleFieldId) ||

        (

          draft.calendar.colorFieldId &&

          !ids.has(draft.calendar.colorFieldId)

        )

      )

    ) {

      errors.push(
        'Calendar requires a date field and title.'
      );

    }

    if (

      draft.conditional.fieldId &&

      !ids.has(draft.conditional.fieldId)

    ) {

      errors.push(
        'Conditional formatting references a missing field.'
      );

    }

    for (const action of this.actionTypes) {

      const id = draft.actions[action];

      if (!id) {
        continue;
      }

      const form = this.forms().find(
        form => this.formRef(form) === id
      );

      if (
        !form ||
        form.binding.modelId !== draft.modelId ||
        form.binding.modelVersion !== draft.modelVersion
      ) {

        errors.push(
          `${action}: form unavailable or bound to a different model version.`
        );

      } else {

        errors.push(

          ...this.bindings.validate(
            form.schema,
            form.binding,
            this.models(),
            action
          ).map(error => `${action}: ${error}`)

        );

      }

    }

    return errors;

  }


  // ========================================
  // SAVE AND PUBLISH
  // ========================================

  async save(publish = false) {

    const draft = this.draft();

    if (!draft || this.busy()) {
      return;
    }

    this.busy.set(true);

    try {

      this.assertSession();

      if (
        publish &&
        this.errors().length
      ) {

        throw new Error(
          this.errors().join('\n')
        );

      }

      await this.repo.save(
        draft,
        publish
      );

      this.notice.set(

        publish

          ? 'View published on the server. Open the published view from the library to manage records.'

          : 'Draft saved to the server.'

      );

    } catch (e) {

      this.notice.set(
        this.repo.errorMessage(e)
      );

    } finally {

      this.busy.set(false);

    }

  }


  // ========================================
  // LIBRARY OPERATIONS
  // ========================================

  async duplicate(view: ViewDefinition) {

    if (this.busy()) {
      return;
    }

    const draft =
      structuredClone(view.draft);

    draft.id = crypto.randomUUID();

    draft.name += ' (copy)';

    this.busy.set(true);

    try {

      await this.repo.save(draft);

    } catch (e) {

      this.notice.set(
        this.repo.errorMessage(e)
      );

      return;

    } finally {

      this.busy.set(false);

    }

    this.open(draft);

  }

  async archive(view: ViewDefinition) {

    if (this.busy()) {
      return;
    }

    this.busy.set(true);

    try {

      await this.repo.archive(
        view.draft.id,
        !view.archived
      );

    } catch (e) {

      this.notice.set(
        this.repo.errorMessage(e)
      );

    } finally {

      this.busy.set(false);

    }

  }

  async remove(view: ViewDefinition) {

    if (

      this.busy() ||

      !confirm(
        'Remove this view definition? Shared business records will remain.'
      )

    ) {

      return;

    }

    this.busy.set(true);

    try {

      await this.repo.remove(
        view.draft.id
      );

    } catch (e) {

      this.notice.set(
        this.repo.errorMessage(e)
      );

    } finally {

      this.busy.set(false);

    }

  }

  restoreVersion(schema: ViewSchema) {
    if(this.busy() || !this.can('edit') || !this.repo.views().some(v=>v.draft.id===schema.id && !v.archived)) return;
    if(!confirm('Load this version into the editor? Save Draft to restore it; publishing is separate.')) return;
    this.history.set(null); this.open(schema);
    this.notice.set('Historical version loaded. Save Draft to restore it.');
  }
  canRestoreVersion(schema:ViewSchema) {return this.can('edit') && this.repo.views().some(v=>v.draft.id===schema.id && !v.archived);}
  async showHistory(view: ViewDefinition) {

    if (this.busy()) {
      return;
    }

    this.busy.set(true);

    try {

      this.history.set(

        await this.repo.versions(
          view.draft.id
        )

      );

    } catch (e) {

      this.notice.set(
        this.repo.errorMessage(e)
      );

    } finally {

      this.busy.set(false);

    }

  }


  // ========================================
  // PREVIEW AND PUBLISHED RUNTIME
  // ========================================

  preview() {

    if (this.errors().length) {

      this.notice.set(
        'Resolve validation errors before full preview.'
      );

      return;

    }

    this.publication.set(null);

    this.screen.set('runtime');

    this.resetFilters();

    void this.loadRows();

  }

  publishedPreview(view: ViewDefinition) {

    if (
      !view.published ||
      view.archived ||
      this.busy()
    ) {

      return;

    }

    this.draft.set(
      structuredClone(view.published)
    );

    this.publication.set(view.version);

    this.screen.set('runtime');

    this.resetFilters();

    this.notice.set('');

    void this.loadRows();

  }

  closePreview() {

    if (
      this.busy() ||
      this.modalBusy()
    ) {

      return;

    }

    if (this.publication() !== null) {

      this.back();

      return;

    }

    this.screen.set('designer');

  }


  // ========================================
  // OPEN BOUND RECORD FORM
  // ========================================

  async openRecord(
    action: ViewAction,
    record: PreviewRecord | null = null,
    day?: string,
    group?: string
  ) {

    const draft = this.draft();

    const version = this.version();

    if (

      !draft ||

      !version ||

      !draft.actions[action] ||

      this.recordsLoading() ||

      this.recordError() ||

      this.modalBusy() ||

      (

        action !== 'details' &&

        !this.canRecord(action)

      )

    ) {

      return;

    }

    this.modalError.set('');

    this.modalBusy.set(true);

    const request =
      ++this.modalRequest;

    try {

      this.assertSession();

      const id = draft.actions[action];

      const form = this.forms().find(
        form => this.formRef(form) === id
      );

      if (!form) {

        throw new Error(
          'Published bound form is unavailable.'
        );

      }

      const errors = this.bindings.validate(
        form.schema,
        form.binding,
        this.models(),
        action
      );

      if (errors.length) {

        throw new Error(
          errors.join('\n')
        );

      }

      const source: JsonObject = record
        ? { ...record }
        : {};

      if (day) {

        const field = this.field(
          draft.calendar.dateFieldId
        );

        if (field) {

          source[field.key] =

            field.type === 'datetime'

              ? day + 'T09:00'

              : day;

        }

      }

      if (group) {

        const field = this.field(
          draft.kanban.groupFieldId
        );

        if (field) {

          source[field.key] = group;

        }

      }

      if (request !== this.modalRequest) {

        return;

      }

      this.modal.set({
        action,
        record,
        schema: form.schema,
        binding: form.binding,
        initial: this.bindings.initialData(
          form.schema,
          form.binding,
          version,
          source
        )
      });

    } catch (e) {

      this.notice.set(String(e));

    } finally {

      this.modalBusy.set(false);

    }

  }

  closeRecord() {

    if (this.modalBusy()) {
      return;
    }

    this.modalRequest++;

    this.modal.set(null);

    this.modalError.set('');

  }


  // ========================================
  // SUBMIT BUSINESS RECORD
  // ========================================

  async submit(data: JsonObject) {

    const modal = this.modal();

    const draft = this.draft();

    const version = this.version();

    if (

      !modal ||

      !draft ||

      !version ||

      modal.action === 'details' ||

      !this.canRecord(modal.action) ||

      this.modalBusy()

    ) {

      return;

    }

    const values = this.bindings.toRecord(
      modal.schema,
      modal.binding,
      version,
      data
    );

    if (await this.writeRecord(
      values,
      modal.record?._record_id,
      true
    )) {

      this.closeRecord();

    }

  }


  // ========================================
  // PERSIST DATABASE RECORD
  // ========================================

  async writeRecord(
    values: JsonObject,
    id?: string,
    modal = false,
    move = false
  ) {

    const draft = this.draft();

    const version = this.version();

    const publication = this.publication();

    if (

      !draft ||

      !version ||

      publication === null ||

      !this.canRecord(id ? 'edit' : 'create') ||

      this.modalBusy() ||

      this.busy()

    ) {

      return false;

    }

    this.modalBusy.set(true);

    this.modalError.set('');

    try {

      this.assertSession();

      await this.repo.upsert(
        draft,
        publication,
        values,
        id,
        move
      );

      this.notice.set(
        'Business record saved to the shared data model.'
      );

      await this.loadRows();

      return true;

    } catch (e) {

      (
        modal
          ? this.modalError
          : this.notice
      ).set(
        this.repo.errorMessage(e)
      );

      return false;

    } finally {

      this.modalBusy.set(false);

    }

  }


  // ========================================
  // DELETE DATABASE RECORD
  // ========================================

  async deleteRecord(record: PreviewRecord) {

    const draft = this.draft();

    const publication = this.publication();

    if (

      !draft?.settings.delete ||

      publication === null ||

      !this.canRecord('delete') ||

      this.busy() ||

      this.modalBusy() ||

      !confirm(
        'Delete this database record from all connected views?'
      )

    ) {

      return;

    }

    this.modalBusy.set(true);

    try {

      this.assertSession();

      await this.repo.deleteRecord(
        draft,
        publication,
        record._record_id!
      );

      this.notice.set('Record deleted.');

      await this.loadRows();

    } catch (e) {

      this.notice.set(
        this.repo.errorMessage(e)
      );

    } finally {

      this.modalBusy.set(false);

    }

  }


  // ========================================
  // EXPORT FUNCTIONALITY
  // ========================================

  download(
    name: string,
    text: string,
    type: string
  ) {

    const url = URL.createObjectURL(
      new Blob([text], { type })
    );

    const anchor =
      document.createElement('a');

    anchor.href = url;

    anchor.download = name;

    anchor.click();

    setTimeout(
      () => URL.revokeObjectURL(url),
      0
    );

  }

  exportJson() {

    const draft = this.draft();

    if (draft) {

      this.download(
        'view-definition.json',
        JSON.stringify(draft, null, 2),
        'application/json'
      );

    }

  }

  printRecords() {
    const d=this.draft();
    if(!d?.settings.csv || !this.can('view') || this.recordsLoading() || this.recordError()) return;
    try { this.assertSession(); } catch {return;}
    const frame=document.createElement('iframe');
    frame.style.cssText='position:fixed;left:-10000px;width:1px;height:1px;border:0';
    document.body.appendChild(frame);
    const doc=frame.contentDocument, win=frame.contentWindow;
    if(!doc || !win){frame.remove();return;}
    doc.title=d.name;
    const style=doc.createElement('style');style.textContent='body{font:11px Arial;color:#111}table{width:100%;border-collapse:collapse}td,th{border:1px solid #aaa;padding:5px;text-align:left;overflow-wrap:anywhere}thead{display:table-header-group}tr{break-inside:avoid}';doc.head.append(style);
    const heading=doc.createElement('h1'); heading.textContent=d.name;doc.body.append(heading);
    const caption=doc.createElement('p');caption.textContent=`${this.filtered().length} loaded filtered records${this.repo.truncated()?' (partial dataset)':''}`;doc.body.append(caption);
    const table=doc.createElement('table'), head=table.createTHead().insertRow(), body=table.createTBody();
    for(const c of d.columns){const cell=doc.createElement('th');cell.textContent=c.label;head.append(cell);}
    for(const row of this.filtered()){const tr=body.insertRow();for(const c of d.columns)tr.insertCell().textContent=String(this.value(row,c.fieldId)??'');}
    doc.body.append(table);
    win.addEventListener('afterprint',()=>frame.remove(),{once:true});
    try{win.focus();win.print();}catch{frame.remove();this.notice.set('Printing unavailable in this browser.');}
  }
  exportCsv() {

    const draft = this.draft();

    if (!draft?.settings.csv) {
      return;
    }

    const safe = (value: unknown) => {

      let text = String(value ?? '');

      if (/^[=+\-@\t\r]/.test(text)) {

        text = "'" + text;

      }

      return '"' +
        text.replace(/"/g, '""') +
        '"';

    };

    this.download(

      'view-records.csv',

      [

        draft.columns
          .map(column => safe(column.label))
          .join(','),

        ...this.filtered().map(record =>

          draft.columns.map(column =>

            safe(
              this.value(record, column.fieldId)
            )

          ).join(',')

        )

      ].join('\n'),

      'text/csv'

    );

  }


  // ========================================
  // IMPORT VIEW DEFINITION
  // ========================================

  async importJson(event: Event) {

    if (

      !this.can('create') ||

      this.busy() ||

      this.loading()

    ) {

      return;

    }

    const input =
      event.target as HTMLInputElement;

    const file = input.files?.[0];

    input.value = '';

    if (!file) {
      return;
    }

    try {

      if (file.size > 1024 * 1024) {

        throw new Error('File too large.');

      }

      const draft = JSON.parse(
        await file.text()
      ) as ViewSchema;

      if (

        draft.schemaVersion !== 1 ||

        !this.types.includes(draft.type) ||

        !Array.isArray(draft.columns) ||

        !draft.settings ||

        !draft.actions ||

        !draft.kanban ||

        !draft.calendar ||

        !draft.conditional ||

        typeof draft.name !== 'string'

      ) {

        throw new Error(
          'Invalid view definition.'
        );

      }

      draft.id = crypto.randomUUID();

      const errors =
        this.validate(draft);

      if (errors.length) {

        throw new Error(
          errors.join('\n')
        );

      }

      this.open(draft);

    } catch (e) {

      this.notice.set(String(e));

    }

  }

}
