
import {
  Component,
  inject,
  input,
  output,
  signal
} from '@angular/core';

import { NgTemplateOutlet } from '@angular/common';

import { ReactiveFormsModule } from '@angular/forms';

import { DynamicFormEngineService } from '../../../core/services/dynamic-form-engine.service';

import type {
  DynamicFormSession,
  DynamicFormScope,
  DynamicNodeRuntime,
  DynamicFieldRuntime,
  DynamicGroupRuntime,
  DynamicLayoutRuntime
} from '../../../core/services/dynamic-form-engine.service';

import type {
  AttachmentRef,
  FieldOption,
  DateRangeValue
} from '../../../core/models/dynamic-form-schema.model';

import {
  getFieldRegistryEntry
} from '../../../core/registry/dynamic-form-field-registry';


/* ==========================================================
   ATTACHMENT REQUEST EVENT

   The parent component handles file uploads.
   This component does not perform HTTP requests.
   ========================================================== */

export interface DynamicAttachmentRequest {

  session: DynamicFormSession;

  scope: DynamicFormScope;

  field: DynamicFieldRuntime;

  files: File[];

}


/* ==========================================================
   COMPONENT
   ========================================================== */

@Component({

  selector: 'app-dynamic-field',

  standalone: true,

  imports: [
    NgTemplateOutlet,
    ReactiveFormsModule
  ],

  styleUrl: './dynamic-field.css',

  templateUrl: './dynamic-field.html'

})
export class DynamicField {


  /* ========================================================
     ENGINE SERVICE
     ======================================================== */

  private readonly formEngine = inject(
    DynamicFormEngineService
  );


  /* ========================================================
     COMPONENT INPUTS
     ======================================================== */

  readonly session = input.required<DynamicFormSession>();

  readonly scope = input.required<DynamicFormScope>();

  readonly node = input.required<DynamicNodeRuntime>();

  readonly showErrors = input(false);


  /* ========================================================
     COMPONENT OUTPUTS
     ======================================================== */

  readonly attachmentRequested =
    output<DynamicAttachmentRequest>();

  readonly runtimeChanged = output<void>();


  /* ========================================================
     LOCAL COMPONENT STATE
     ======================================================== */

  readonly actionError = signal<string | null>(null);


  /* ========================================================
     FIELD IDENTIFICATION
     ======================================================== */

  getFieldId(
    scope: DynamicFormScope,
    node: DynamicNodeRuntime
  ): string {

    return [
      'ubos',
      this.session().id,
      scope.instanceId,
      node.definition.id
    ]
      .map(part => encodeURIComponent(part))
      .join('-');

  }


  /* ========================================================
     FIELD VISIBILITY
     ======================================================== */

  isVisible(
    scope: DynamicFormScope,
    node: DynamicNodeRuntime
  ): boolean {

    return this.formEngine.isNodeVisible(
      scope,
      node
    );

  }


  /* ========================================================
     REQUIRED STATE
     ======================================================== */

  isRequired(field: DynamicFieldRuntime): boolean {

    return (

      field.validation['required'] === true

      || field.validation['mustBeTrue'] === true

    );

  }


  /* ========================================================
     READ-ONLY STATE
     ======================================================== */

  isReadOnly(field: DynamicFieldRuntime): boolean {

    return (

      field.definition.readOnly === true

      || field.definition.type === 'calculated'

    );

  }


  /* ========================================================
     DISABLED STATE
     ======================================================== */

  isDisabled(field: DynamicFieldRuntime): boolean {

    return (

      field.disabled

      || field.control.disabled

      || this.isReadOnly(field)

    );

  }


  /* ========================================================
     FIELD PLACEHOLDER
     ======================================================== */

  getPlaceholder(field: DynamicFieldRuntime): string {

    const placeholder =
      field.definition.config.placeholder;

    return typeof placeholder === 'string'

      ? placeholder

      : `Enter ${field.definition.label.toLowerCase()}`;

  }


  /* ========================================================
     FIELD TYPE LABEL
     ======================================================== */

  getFieldTypeLabel(field: DynamicFieldRuntime): string {

    return getFieldRegistryEntry(
      field.definition.type
    ).label;

  }


  /* ========================================================
     NATIVE HTML INPUT TYPE
     ======================================================== */

  getInputType(field: DynamicFieldRuntime): string {

    switch (field.definition.type) {

      case 'email':
        return 'email';

      case 'phone':
        return 'tel';

      case 'url':
        return 'url';

      case 'date':
        return 'date';

      case 'time':
        return 'time';

      case 'datetime':
        return 'datetime-local';

      default:
        return 'text';

    }

  }


  /* ========================================================
     NUMERIC INPUT CHECK
     ======================================================== */

  isNumericInput(field: DynamicFieldRuntime): boolean {

    return [

      'number',

      'percentage',

      'rating'

    ].includes(field.definition.type);

  }


  /* ========================================================
     ATTACHMENT FIELD CHECK
     ======================================================== */

  isAttachmentField(field: DynamicFieldRuntime): boolean {

    return [

      'file',

      'image',

      'signature'

    ].includes(field.definition.type);

  }


  /* ========================================================
     TEXTAREA ROWS
     ======================================================== */

  getTextareaRows(field: DynamicFieldRuntime): number {

    return field.definition.config.rows ?? 3;

  }


  /* ========================================================
     NUMERIC FIELD CONFIGURATION
     ======================================================== */

  getMinimum(field: DynamicFieldRuntime): number | null {

    const value = field.validation['min'];

    return typeof value === 'number'

      ? value

      : null;

  }


  getMaximum(field: DynamicFieldRuntime): number | null {

    const value = field.validation['max'];

    return typeof value === 'number'

      ? value

      : null;

  }


  getStep(field: DynamicFieldRuntime): number | string {

    return field.definition.config.step ?? 'any';

  }


  /* ========================================================
     DATE FIELD CONFIGURATION
     ======================================================== */

  getMinimumDate(field: DynamicFieldRuntime): string | null {

    const value = field.validation['minDate'];

    return typeof value === 'string'

      ? value

      : null;

  }


  getMaximumDate(field: DynamicFieldRuntime): string | null {

    const value = field.validation['maxDate'];

    return typeof value === 'string'

      ? value

      : null;

  }


  getMinimumTime(field: DynamicFieldRuntime): string | null {

    const value = field.validation['minTime'];

    return typeof value === 'string'

      ? value

      : null;

  }


  getMaximumTime(field: DynamicFieldRuntime): string | null {

    const value = field.validation['maxTime'];

    return typeof value === 'string'

      ? value

      : null;

  }


  /* ========================================================
     FIELD VALIDATION ERRORS
     ======================================================== */

  hasErrors(field: DynamicFieldRuntime): boolean {

    return (

      field.control.invalid

      && (

        field.control.touched

        || field.control.dirty

        || this.showErrors()

      )

    );

  }


  getErrorMessages(field: DynamicFieldRuntime): string[] {

    if (!this.hasErrors(field)) {

      return [];

    }

    const errors = field.control.errors ?? {};

    return Object.values(errors).flatMap(error => {

      if (typeof error === 'string') {

        return [error];

      }

      if (Array.isArray(error)) {

        return error.map(item => String(item));

      }

      return ['Invalid field value.'];

    });

  }


  /* ========================================================
     DYNAMIC FIELD OPTIONS
     ======================================================== */

  getOptions(
    scope: DynamicFormScope,
    field: DynamicFieldRuntime
  ): readonly FieldOption[] | undefined {

    return this.formEngine.getFieldOptions(

      this.session(),

      scope,

      field.definition

    );

  }


  /* ========================================================
     UPDATE FIELD THROUGH THE ENGINE

     Used by custom controls such as radio buttons,
     date ranges, sliders and attachment references.
     ======================================================== */

  private updateFieldValue(

    scope: DynamicFormScope,

    field: DynamicFieldRuntime,

    value: unknown

  ): void {

    this.actionError.set(null);

    if (this.isDisabled(field)) {

      return;

    }

    try {

      this.formEngine.setFieldValue(

        this.session(),

        scope,

        field.definition.id,

        value

      );

      field.control.markAsTouched();

      this.runtimeChanged.emit();

    } catch (error) {

      this.handleError(error);

    }

  }


  /* ========================================================
     RADIO BUTTON UPDATE
     ======================================================== */

  selectRadioOption(

    scope: DynamicFormScope,

    field: DynamicFieldRuntime,

    value: string

  ): void {

    this.updateFieldValue(
      scope,
      field,
      value
    );

  }


  /* ========================================================
     DATE RANGE MANAGEMENT
     ======================================================== */

  getDateRangeValue(
    field: DynamicFieldRuntime
  ): DateRangeValue {

    const value = field.control.value as
      DateRangeValue | null;

    return {

      start: value?.start ?? '',

      end: value?.end ?? ''

    };

  }


  updateDateRange(

    scope: DynamicFormScope,

    field: DynamicFieldRuntime,

    property: 'start' | 'end',

    event: Event

  ): void {

    const target = event.target as HTMLInputElement;

    const current = this.getDateRangeValue(field);

    const value = {

      ...current,

      [property]: target.value

    };

    this.updateFieldValue(

      scope,

      field,

      !value.start && !value.end

        ? null

        : value

    );

  }


  /* ========================================================
     SLIDER MANAGEMENT
     ======================================================== */

  getSliderValue(field: DynamicFieldRuntime): number {

    const value = field.control.value;

    return typeof value === 'number'

      ? value

      : this.getMinimum(field) ?? 0;

  }


  updateSlider(

    scope: DynamicFormScope,

    field: DynamicFieldRuntime,

    event: Event

  ): void {

    const target = event.target as HTMLInputElement;

    const value = target.valueAsNumber;

    if (Number.isFinite(value)) {

      this.updateFieldValue(
        scope,
        field,
        value
      );

    }

  }


  /* ========================================================
     ATTACHMENT CONFIGURATION
     ======================================================== */

  allowsMultipleFiles(field: DynamicFieldRuntime): boolean {

    if (

      field.definition.type !== 'file'

      && field.definition.type !== 'image'

    ) {

      return false;

    }

    return field.definition.config.multiple;

  }


  getAcceptedFileTypes(
    field: DynamicFieldRuntime
  ): string | null {

    const types = field.validation['allowedMimeTypes'];

    if (Array.isArray(types) && types.length > 0) {

      return types.join(',');

    }

    if (

      field.definition.type === 'image'

      || field.definition.type === 'signature'

    ) {

      return 'image/*';

    }

    return null;

  }


  /* ========================================================
     FILE SELECTION

     Emit selected files to the parent component.
     Actual uploads happen outside this component.
     ======================================================== */

  onFilesSelected(

    scope: DynamicFormScope,

    field: DynamicFieldRuntime,

    event: Event

  ): void {

    if (this.isDisabled(field)) {

      return;

    }

    const target = event.target as HTMLInputElement;

    const files = Array.from(target.files ?? []);

    target.value = '';

    if (!files.length) {

      return;

    }

    this.attachmentRequested.emit({

      session: this.session(),

      scope,

      field,

      files

    });

  }


  /* ========================================================
     EXISTING ATTACHMENT REFERENCES
     ======================================================== */

  getAttachments(
    field: DynamicFieldRuntime
  ): AttachmentRef[] {

    const value = field.control.value;

    if (Array.isArray(value)) {

      return value as AttachmentRef[];

    }

    if (

      value

      && typeof value === 'object'

      && typeof value.id === 'string'

    ) {

      return [value as AttachmentRef];

    }

    return [];

  }


  /* ========================================================
     REMOVE ATTACHMENT REFERENCE

     This removes the reference from the current form.
     It does not delete files from server storage.
     ======================================================== */

  removeAttachment(

    scope: DynamicFormScope,

    field: DynamicFieldRuntime,

    attachmentId: string

  ): void {

    if (field.definition.type === 'signature') {

      this.updateFieldValue(
        scope,
        field,
        null
      );

      return;

    }

    const attachments = this.getAttachments(field).filter(

      attachment => attachment.id !== attachmentId

    );

    this.updateFieldValue(

      scope,

      field,

      attachments

    );

  }


  /* ========================================================
     READ-ONLY FIELD DISPLAY
     ======================================================== */

  getDisplayValue(

    scope: DynamicFormScope,

    field: DynamicFieldRuntime

  ): string {

    const value = field.control.value;

    if (

      value === null

      || value === undefined

      || value === ''

    ) {

      return '—';

    }

    if (typeof value === 'boolean') {

      return value ? 'Yes' : 'No';

    }

    if (this.isAttachmentField(field)) {

      return this.getAttachments(field)
        .map(attachment => attachment.name)
        .join(', ') || '—';

    }

    if (field.definition.type === 'dateRange') {

      const range = this.getDateRangeValue(field);

      return `${range.start || '—'} to ${range.end || '—'}`;

    }

    if (

      field.definition.type === 'select'

      || field.definition.type === 'radio'

      || field.definition.type === 'multiSelect'

    ) {

      const options = this.getOptions(scope, field) ?? [];

      const selected = Array.isArray(value)

        ? value

        : [value];

      return selected.map(item =>

        options.find(option => option.value === item)?.label

        ?? String(item)

      ).join(', ') || '—';

    }

    if (Array.isArray(value)) {

      return value.join(', ') || '—';

    }

    return String(value);

  }


  /* ========================================================
     ROOT NODES OF A FORM OR GROUP

     Layout children are rendered through their parent
     layouts, so they must not be rendered twice.
     ======================================================== */

  getRootNodes(
    scope: DynamicFormScope
  ): DynamicNodeRuntime[] {

    return Array.from(scope.nodes.values()).filter(

      node => node.parentLayoutId === null

    );

  }


  /* ========================================================
     CHILDREN OF A LAYOUT NODE
     ======================================================== */

  getLayoutChildren(

    scope: DynamicFormScope,

    layout: DynamicLayoutRuntime

  ): DynamicNodeRuntime[] {

    return Array.from(scope.nodes.values()).filter(

      node => node.parentLayoutId === layout.definition.id

    );

  }


  /* ========================================================
     LAYOUT COLUMN CONFIGURATION
     ======================================================== */

  getColumnCount(layout: DynamicLayoutRuntime): number {

    const columns = layout.definition.columns ?? 1;

    return Math.max(

      1,

      Math.min(12, Math.trunc(columns))

    );

  }


  getColumnSpan(node: DynamicNodeRuntime): number {

    const span = node.definition.layout?.columnSpan ?? 1;

    return Math.max(

      1,

      Math.min(12, Math.trunc(span))

    );

  }


  /* ========================================================
     GROUP ADDITION PERMISSION
     ======================================================== */

  canAddGroup(

    group: DynamicGroupRuntime

  ): boolean {

    const generation = group.definition.generation;

    return (

      generation.kind === 'manual'

      && generation.allowAdd

      && group.instances.length < generation.maxInstances

    );

  }


  /* ========================================================
     GROUP REMOVAL PERMISSION
     ======================================================== */

  canRemoveGroup(

    group: DynamicGroupRuntime

  ): boolean {

    const generation = group.definition.generation;

    return (

      generation.kind === 'manual'

      && generation.allowRemove

      && group.instances.length > generation.minInstances

    );

  }


  /* ========================================================
     ADD RUNTIME GROUP INSTANCE
     ======================================================== */

  addGroup(

    scope: DynamicFormScope,

    group: DynamicGroupRuntime

  ): void {

    this.actionError.set(null);

    if (!this.canAddGroup(group)) {

      return;

    }

    try {

      this.formEngine.addGroupInstance(

        this.session(),

        scope,

        group.definition.id

      );

      this.runtimeChanged.emit();

    } catch (error) {

      this.handleError(error);

    }

  }


  /* ========================================================
     REMOVE RUNTIME GROUP INSTANCE
     ======================================================== */

  removeGroup(

    scope: DynamicFormScope,

    group: DynamicGroupRuntime,

    instanceId: string

  ): void {

    this.actionError.set(null);

    if (!this.canRemoveGroup(group)) {

      return;

    }

    try {

      this.formEngine.removeGroupInstance(

        this.session(),

        scope,

        group.definition.id,

        instanceId

      );

      this.runtimeChanged.emit();

    } catch (error) {

      this.handleError(error);

    }

  }


  /* ========================================================
     GROUP GENERATION MODE LABEL
     ======================================================== */

  getGroupMode(group: DynamicGroupRuntime): string {

    switch (group.definition.generation.kind) {

      case 'single':

        return 'Single Group';

      case 'manual':

        return 'Repeatable Group';

      case 'count':

        return 'Quantity-based Group';

      case 'conditional':

        return 'Conditional Group';

    }

  }


  /* ========================================================
     ERROR HANDLING
     ======================================================== */

  private handleError(error: unknown): void {

    this.actionError.set(

      error instanceof Error

        ? error.message

        : 'An unexpected form error occurred.'

    );

  }

}
