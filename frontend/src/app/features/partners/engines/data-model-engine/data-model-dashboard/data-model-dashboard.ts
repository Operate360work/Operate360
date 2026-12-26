import { AuthService } from '../../../../../core/services/auth.service';
import {
  Component,
  computed,
  inject,
  signal
} from '@angular/core';

import { EngineAccessService } from '../../../../../core/services/engine-access.service';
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
  readonly clientOrganization = inject(AuthService).currentOrganization;

  readonly service = inject(DataModelService);
  readonly access = inject(EngineAccessService);
  readonly canCreate = computed(() => this.access.hasPermission("data_model_designer", "create"));
  readonly canEdit = computed(() => this.access.hasPermission("data_model_designer", "edit"));
  readonly canPublish = computed(() => this.access.hasPermission("data_model_designer", "publish"));
  canArchive(model: DataModel) { return this.access.hasPermission("data_model_designer", model.archived ? "restore" : "archive"); }
  readonly canDelete = computed(() => this.access.hasPermission("data_model_designer", "delete"));

  readonly models = this.service.models;

  readonly search = signal('');
  readonly statusFilter = signal('All');
  readonly error = signal('');
  readonly loading = signal(true);
  readonly busy = signal(false);
  async ngOnInit(): Promise<void> {
    // Warm the lazy designer chunk while the dashboard is visible.
    void import('../data-model-designer/data-model-designer').catch(() => undefined);
    try { await this.service.load(); } catch (error) { this.error.set(this.service.errorMessage(error)); } finally { this.loading.set(false); }
  }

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

  async deleteModel(model: DataModel): Promise<void> {
    if (this.busy() || !this.canDelete() || model.versions.length) return;
    if (!confirm(`Delete draft ${model.name}?`)) return;
    this.busy.set(true);
    this.error.set('');
    try { await this.service.deleteDraft(model.id); }
    catch (error) { this.error.set(this.service.errorMessage(error)); }
    finally { this.busy.set(false); }
  }

  async archiveModel(model: DataModel): Promise<void> {
    if (this.busy() || !this.canArchive(model)) return;

    const action = model.archived
      ? 'restore'
      : 'archive';

    if (
      !confirm(`Do you want to ${action} ${model.name}?`)
    ) {
      return;
    }

    this.error.set('');

    this.busy.set(true);
    try {

      await this.service.archive(model.id);

    } catch (error) {

      this.error.set(
        this.service.errorMessage(error)
      );
    } finally { this.busy.set(false); }
  }
}