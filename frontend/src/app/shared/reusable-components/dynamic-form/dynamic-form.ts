
import {
  Component,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  effect,
  inject,
  input,
  output,
  signal,
  untracked
} from '@angular/core';

import {
  ReactiveFormsModule
} from '@angular/forms';

import {
  DynamicField
} from '../dynamic-field/dynamic-field';

import type {
  DynamicAttachmentRequest
} from '../dynamic-field/dynamic-field';

import {
  DynamicFormEngineService
} from '../../../core/services/dynamic-form-engine.service';

import type {
  DynamicFormSession,
  DynamicFormExternalData,
  DynamicNodeRuntime
} from '../../../core/services/dynamic-form-engine.service';

import type {
  FormSchema,
  JsonObject
} from '../../../core/models/dynamic-form-schema.model';


/* ==========================================================
   TAILWIND GRID CONFIGURATION

   Static class names allow Tailwind to detect all supported
   grid configurations during compilation.
   ========================================================== */

const GRID_COLUMNS = [

  'md:grid-cols-1',
  'md:grid-cols-2',
  'md:grid-cols-3',
  'md:grid-cols-4',
  'md:grid-cols-5',
  'md:grid-cols-6',
  'md:grid-cols-7',
  'md:grid-cols-8',
  'md:grid-cols-9',
  'md:grid-cols-10',
  'md:grid-cols-11',
  'md:grid-cols-12'

] as const;


const GRID_SPANS = [

  'md:col-span-1',
  'md:col-span-2',
  'md:col-span-3',
  'md:col-span-4',
  'md:col-span-5',
  'md:col-span-6',
  'md:col-span-7',
  'md:col-span-8',
  'md:col-span-9',
  'md:col-span-10',
  'md:col-span-11',
  'md:col-span-12'

] as const;


/* ==========================================================
   COMPONENT
   ========================================================== */

@Component({

  selector: 'app-dynamic-form',

  standalone: true,

  imports: [

    ReactiveFormsModule,
    DynamicField

  ],

  templateUrl: './dynamic-form.html',

  changeDetection: ChangeDetectionStrategy.Default,

  host: {

    class: 'block w-full min-w-0'

  }

})
export class DynamicForm {


  /* ========================================================
     DEPENDENCY INJECTION
     ======================================================== */

  private readonly formEngine = inject(

    DynamicFormEngineService

  );


  private readonly changeDetector = inject(

    ChangeDetectorRef

  );


  /* ========================================================
     COMPONENT INPUTS
     ======================================================== */


  // Complete JSON form definition.

  readonly schema = input.required<FormSchema>();
  readonly step = signal(0);
  readonly reviewAll = signal(false);
  stepGroups(session:DynamicFormSession):{name:string;nodes:DynamicNodeRuntime[]}[]{
    const visible=this.getVisibleRootNodes(session);
    if(!session.schema.settings.stepSections || !this.showActions())return [{name:'Form',nodes:visible}];
    const groups:{name:string;nodes:DynamicNodeRuntime[]}[]=[];
    let loose:DynamicNodeRuntime[]=[];
    const flush=()=>{if(loose.length){groups.push({name:'Details',nodes:loose});loose=[];}};
    for(const node of visible){if(node.kind==='layout'&&node.definition.type==='section'){flush();groups.push({name:node.definition.label||'Section',nodes:[node]});}else loose.push(node);}
    flush();return groups.length?groups:[{name:'Form',nodes:[]}];
  }
  activeStep(session:DynamicFormSession){return Math.max(0,Math.min(this.step(),this.stepGroups(session).length-1));}
  stepNodes(session:DynamicFormSession){return this.reviewAll()?this.getVisibleRootNodes(session):this.stepGroups(session)[this.activeStep(session)].nodes;}
  moveStep(session:DynamicFormSession,by:number){this.step.set(Math.max(0,Math.min(this.activeStep(session)+by,this.stepGroups(session).length-1)));this.reviewAll.set(false);this.submissionError.set(null);}



  // Existing data for editing or restoring a form.

  readonly initialData = input<JsonObject>({});


  // Externally supplied dropdown options and file metadata.

  readonly externalData = input<DynamicFormExternalData>({});


  // Control form header visibility.

  readonly showHeader = input(true);


  // Control submit and reset button visibility.

  readonly showActions = input(true);


  // Control reset button visibility.

  readonly allowReset = input(true);


  // Indicates an external operation such as saving or uploading.

  readonly busy = input(false);


  /* ========================================================
     COMPONENT OUTPUTS
     ======================================================== */


  // Emits validated submission JSON.

  readonly submitted = output<JsonObject>();


  // Forwards attachment requests to the parent component.

  readonly attachmentRequested =

    output<DynamicAttachmentRequest>();


  // Notifies the parent when the form is reset.

  readonly resetCompleted = output<void>();


  /* ========================================================
     COMPONENT STATE
     ======================================================== */

  readonly session = signal<DynamicFormSession | null>(null);


  readonly showErrors = signal(false);


  readonly loadError = signal<string | null>(null);


  readonly submissionError = signal<string | null>(null);


  private readonly resetVersion = signal(0);


  /* ========================================================
     FORM INITIALIZATION AND LIFECYCLE
     ======================================================== */

  constructor() {


    /* ======================================================
       CREATE OR RECREATE FORM SESSION

       Automatically executes when:

       1. The form schema changes.
       2. Initial data changes.
       3. The form is reset.

       Previous sessions are automatically disposed.
       ====================================================== */

    effect(onCleanup => {

      const schema = this.schema();

      const initialData = this.initialData();

      const resetVersion = this.resetVersion();


      untracked(() => {

        this.session.set(null);
        this.step.set(0);this.reviewAll.set(false);

        this.loadError.set(null);

        this.submissionError.set(null);

        this.showErrors.set(false);


        try {

          const newSession = this.formEngine.buildForm(

            schema,

            initialData,

            this.externalData()

          );


          /* ==================================================
             REACTIVE FORM EVENT SUBSCRIPTION

             Ensures the UI updates when values, validation
             states or touched states change.
             ================================================== */

          const subscription =

            newSession.form.events.subscribe(() => {

              this.changeDetector.markForCheck();

            });


          /* ==================================================
             SESSION CLEANUP

             Executes when the schema changes or the
             component is destroyed.
             ================================================== */

          onCleanup(() => {

            subscription.unsubscribe();

            this.formEngine.disposeForm(newSession);

          });


          this.session.set(newSession);


          if (resetVersion > 0) {

            // Reset notifications are emitted by resetForm()
            // only after its replacement session is created.
            this.completePendingReset();

          }


          this.changeDetector.markForCheck();


        } catch (error) {

          this.pendingReset = false;

          this.loadError.set(

            error instanceof Error

              ? error.message

              : 'Unable to initialize the dynamic form.'

          );

        }

      });

    });


    /* ======================================================
       EXTERNAL DATA UPDATES

       Updated dropdown options or attachment metadata
       should refresh validation without recreating the form.
       ====================================================== */

    effect(() => {

      const externalData = this.externalData();

      const currentSession = this.session();

      if (!currentSession) {

        return;

      }

      untracked(() => {

        if (currentSession.externalData === externalData) {

          return;

        }

        currentSession.externalData = externalData;

        this.refreshForm();

      });

    });

  }


  /* ========================================================
     RESET NOTIFICATION STATE
     ======================================================== */

  private pendingReset = false;


  private completePendingReset(): void {

    if (!this.pendingReset) {

      return;

    }

    this.pendingReset = false;

    this.resetCompleted.emit();

  }


  /* ========================================================
     ROOT FORM NODES

     Layout children are rendered recursively inside their
     parent layout or group, not directly by this component.
     ======================================================== */

  getRootNodes(

    session: DynamicFormSession

  ): DynamicNodeRuntime[] {

    return Array.from(

      session.root.nodes.values()

    ).filter(node =>

      node.parentLayoutId === null

    );

  }


  /* ========================================================
     VISIBLE ROOT NODES

     Hidden fields remain in the engine but are not rendered.
     ======================================================== */

  getVisibleRootNodes(

    session: DynamicFormSession

  ): DynamicNodeRuntime[] {

    return this.getRootNodes(session).filter(node => {

      if (

        node.kind === 'field'

        && node.definition.type === 'hidden'

      ) {

        return false;

      }

      return this.formEngine.isNodeVisible(

        session.root,

        node

      );

    });

  }


  /* ========================================================
     FORM COLUMN CONFIGURATION
     ======================================================== */

  getColumnCount(

    session: DynamicFormSession

  ): number {

    const columns = session.schema.settings.columns;

    return Math.max(

      1,

      Math.min(

        12,

        Math.trunc(columns)

      )

    );

  }


  /* ========================================================
     DYNAMIC TAILWIND GRID CLASS
     ======================================================== */

  getGridClass(

    session: DynamicFormSession

  ): string {

    const columns = this.getColumnCount(session);

    return GRID_COLUMNS[columns - 1]

      ?? 'md:grid-cols-1';

  }


  /* ========================================================
     DYNAMIC TAILWIND COLUMN SPAN
     ======================================================== */

  getColumnSpanClass(

    session: DynamicFormSession,

    node: DynamicNodeRuntime

  ): string {

    const maxColumns = this.getColumnCount(session);

    const configuredSpan =

      node.definition.layout?.columnSpan ?? 1;

    const span = Math.max(

      1,

      Math.min(

        maxColumns,

        Math.trunc(configuredSpan)

      )

    );

    return GRID_SPANS[span - 1]

      ?? 'md:col-span-1';

  }


  /* ========================================================
     FORM TITLE
     ======================================================== */

  getFormTitle(

    session: DynamicFormSession

  ): string {

    return session.schema.metadata.name

      || 'Untitled Form';

  }


  /* ========================================================
     FORM DESCRIPTION
     ======================================================== */

  getFormDescription(

    session: DynamicFormSession

  ): string {

    return session.schema.metadata.description ?? '';

  }


  /* ========================================================
     SUBMIT BUTTON LABEL
     ======================================================== */

  getSubmitLabel(

    session: DynamicFormSession

  ): string {

    return session.schema.settings.submitLabel

      || 'Submit';

  }


  /* ========================================================
     FORM DIRTY STATE
     ======================================================== */

  isDirty(): boolean {

    return this.session()?.form.dirty ?? false;

  }


  /* ========================================================
     FORM VALIDATION STATUS
     ======================================================== */

  isValid(): boolean {

    const currentSession = this.session();

    if (!currentSession) {

      return false;

    }

    return (

      !currentSession.form.invalid

      && !currentSession.form.pending

      && currentSession.errors.length === 0

    );

  }


  /* ========================================================
     REFRESH FORM

     Public method that can also be called after external
     dropdown options or attachment metadata are updated.
     ======================================================== */

  refreshForm(): void {

    const currentSession = this.session();

    if (

      !currentSession

      || currentSession.disposed

    ) {

      return;

    }


    try {

      this.formEngine.refresh(currentSession);

      this.changeDetector.markForCheck();

    } catch (error) {

      this.submissionError.set(

        error instanceof Error

          ? error.message

          : 'Unable to refresh the form.'

      );

    }

  }


  /* ========================================================
     RUNTIME CHANGE HANDLER

     Called by DynamicField when a custom input changes
     or a runtime group is added or removed.
     ======================================================== */

  handleRuntimeChange(): void {

    const currentSession = this.session();

    if (!currentSession) {

      return;

    }

    currentSession.form.markAsDirty();

    this.submissionError.set(null);

    this.changeDetector.markForCheck();

  }


  /* ========================================================
     ATTACHMENT REQUEST HANDLER

     Forward attachment requests to the parent component.
     No HTTP requests are performed here.
     ======================================================== */

  handleAttachment(

    request: DynamicAttachmentRequest

  ): void {

    if (

      request.session !== this.session()

      || request.session.disposed

    ) {

      return;

    }

    this.attachmentRequested.emit(request);

  }


  /* ========================================================
     GET CURRENT FORM DATA

     Does not guarantee the form is valid.
     Useful for previewing data or preparing local drafts.
     ======================================================== */

  getFormData(): JsonObject | null {

    const currentSession = this.session();

    if (!currentSession) {

      return null;

    }

    return this.formEngine.serializeForm(

      currentSession

    );

  }


  /* ========================================================
     GET CURRENT FORM SCHEMA
     ======================================================== */

  getFormSchema(): FormSchema | null {

    const currentSession = this.session();

    if (!currentSession) {

      return null;

    }

    return this.formEngine.cloneSchema(

      currentSession.schema

    );

  }


  /* ========================================================
     VALIDATE COMPLETE FORM
     ======================================================== */

  validateForm(): boolean {

    const currentSession = this.session();

    if (!currentSession) {

      return false;

    }


    this.showErrors.set(true);


    const result = this.formEngine.validateForm(

      currentSession

    );


    // Mark all generated controls as touched.

    currentSession.form.markAllAsTouched();


    this.changeDetector.markForCheck();


    return result.valid;

  }


  /* ========================================================
     FORM SUBMISSION

     1. Execute engine validation.
     2. Display validation errors.
     3. Generate submission JSON.
     4. Emit JSON to the parent component.

     No API calls are performed here.
     ======================================================== */

  submitForm(): void {

    if (this.busy()) {

      return;

    }


    const currentSession = this.session();

    if (!currentSession) {

      return;

    }


    this.submissionError.set(null);
    if(!this.reviewAll()&&this.activeStep(currentSession)<this.stepGroups(currentSession).length-1){this.moveStep(currentSession,1);return;}

    try {

      const valid = this.validateForm();


      if (!valid) {
        if(currentSession.schema.settings.stepSections)this.reviewAll.set(true);

        this.submissionError.set(

          'Please correct the validation errors before submitting the form.'

        );

        return;

      }


      const data = this.formEngine.serializeForm(

        currentSession

      );


      this.submitted.emit(data);


    } catch (error) {

      this.submissionError.set(

        error instanceof Error

          ? error.message

          : 'Unable to prepare form submission.'

      );

    }

  }


  /* ========================================================
     RESET COMPLETE FORM

     Recreates the form from its original schema and data,
     including runtime groups, values and conditional rules.
     ======================================================== */

  resetForm(): void {

    if (

      this.busy()

      || !this.allowReset()

      || !this.session()

    ) {

      return;

    }


    this.pendingReset = true;


    this.resetVersion.update(

      version => version + 1

    );

  }

}
