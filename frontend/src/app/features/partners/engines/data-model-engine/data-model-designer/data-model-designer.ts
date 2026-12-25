import {
  Component,
  inject
} from '@angular/core';

import {
  ActivatedRoute,
  Router,
  RouterLink
} from '@angular/router';

import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';

import {
  DataModel,
  DataModelService,
  ModelField,
  ModelVersion,
  StorageStrategy
} from '../../../../../core/services/data-models.service';

@Component({
  selector: 'app-data-model-designer',
  standalone: true,

  imports: [
    FormsModule,
    RouterLink,
    DatePipe
  ],

  templateUrl: './data-model-designer.html',
  styleUrl: './data-model-designer.css'
})
export class DataModelDesigner {

  readonly service = inject(DataModelService);

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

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

  activeTab = 'General';

  model: DataModel = this.service.createModel();

  errors: string[] = [];

  message = '';

  showReview = false;

  unavailable = false;

  selectedVersion: ModelVersion | null = null;


  constructor() {

    const id = this.route.snapshot.paramMap.get('id');

    if (id) {

      const existing = this.service.getModel(id);

      if (existing && !existing.archived) {

        this.model = existing;
        this.activeTab = 'Fields';

      } else {

        this.unavailable = true;
      }
    }
  }


  get activeFields(): ModelField[] {

    return this.model.fields.filter(
      field => !field.deprecated
    );
  }


  get relationshipModels(): DataModel[] {

    return this.service.models().filter(model =>
      model.id !== this.model.id &&
      !model.archived &&
      model.versions.length > 0
    );
  }


  changeModelName(name: string): void {

    const toKey = (value: string) =>
      value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');

    if (
      !this.model.versions.length &&
      (
        !this.model.key ||
        this.model.key === toKey(this.model.name)
      )
    ) {
      this.model.key = toKey(name);
    }

    this.model.name = name;
  }


  changeStorage(strategy: StorageStrategy): void {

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


  addField(): void {

    const storage = this.model.strategy === 'jsonb'
      ? 'jsonb'
      : 'column';

    this.model.fields.push(
      this.service.createField(storage)
    );
  }


  isLocked(field: ModelField): boolean {

    return field.system ||
      this.model.versions.some(version =>
        version.schema.fields.some(
          previous => previous.id === field.id
        )
      );
  }


  removeField(field: ModelField): void {

    if (field.system) {
      return;
    }

    if (
      this.model.relationships.some(
        relationship => relationship.fieldId === field.id
      )
    ) {

      this.message =
        'Remove the associated relationship first.';

      return;
    }

    if (this.isLocked(field)) {

      field.deprecated = true;

      this.message =
        'Field deprecated. Historical definition preserved.';

    } else {

      this.model.fields = this.model.fields.filter(
        item => item.id !== field.id
      );
    }
  }


  addRelationship(): void {

    this.model.relationships.push({
      id: crypto.randomUUID(),
      fieldId: '',
      targetModelId: '',
      type: 'many-to-one'
    });
  }


  removeRelationship(id: string): void {

    this.model.relationships =
      this.model.relationships.filter(
        relationship => relationship.id !== id
      );
  }


  saveDraft(): void {

    this.model = this.service.save(this.model);

    this.message = 'Draft saved in frontend memory.';

    this.updateRoute();
  }


  review(): void {

    this.errors = this.service.validate(this.model);

    this.showReview = true;
  }


  publish(): void {

    this.errors = this.service.validate(this.model);

    if (this.errors.length) {
      return;
    }

    try {

      this.model = this.service.publish(this.model);

      this.showReview = false;

      this.message =
        `Version ${this.model.versions.length} published in preview mode.`;

      this.updateRoute();

    } catch (error) {

      this.errors = [
        error instanceof Error
          ? error.message
          : 'Publishing failed.'
      ];
    }
  }


  private updateRoute(): void {

    if (!this.route.snapshot.paramMap.get('id')) {

      void this.router.navigate(
        [
          this.dashboardUrl,
          'edit',
          this.model.id
        ],
        {
          replaceUrl: true
        }
      );
    }
  }
}