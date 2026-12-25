import {
  Component,
  computed,
  inject,
  signal
} from '@angular/core';

import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';

import {
  DataModel,
  DataModelService
} from '../../../../../core/services/data-models.service';

@Component({
  selector: 'app-data-model-dashboard',
  standalone: true,

  imports: [
    RouterLink,
    FormsModule,
    DatePipe
  ],

  templateUrl: './data-model-dashboard.html',
  styleUrl: './data-model-dashboard.css'
})
export class DataModelDashboard {

  readonly service = inject(DataModelService);

  readonly models = this.service.models;

  readonly search = signal('');
  readonly statusFilter = signal('All');
  readonly error = signal('');

  readonly totalModels = computed(
    () => this.models().length
  );

  readonly publishedModels = computed(
    () => this.models().filter(model =>
      !model.archived && model.versions.length > 0
    ).length
  );

  readonly draftModels = computed(
    () => this.models().filter(model =>
      !model.archived && !model.versions.length
    ).length
  );

  readonly archivedModels = computed(
    () => this.models().filter(
      model => model.archived
    ).length
  );

  readonly filteredModels = computed(() => {

    const search = this.search().toLowerCase();
    const filter = this.statusFilter();

    return this.models().filter(model => {

      const matchesSearch =
        model.name.toLowerCase().includes(search) ||
        model.key.toLowerCase().includes(search);

      const matchesStatus =
        filter === 'All' ||
        this.service.getStatus(model) === filter;

      return matchesSearch && matchesStatus;
    });
  });

  archiveModel(model: DataModel): void {

    const action = model.archived
      ? 'restore'
      : 'archive';

    if (
      !confirm(`Do you want to ${action} ${model.name}?`)
    ) {
      return;
    }

    this.error.set('');

    try {

      this.service.archive(model.id);

    } catch (error) {

      this.error.set(
        error instanceof Error
          ? error.message
          : 'Operation failed.'
      );
    }
  }
}