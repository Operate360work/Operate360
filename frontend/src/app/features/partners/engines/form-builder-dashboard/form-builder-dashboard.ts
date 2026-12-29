import { EngineBindingService } from '../../../../core/services/engine-binding.service';
import { DataModelService } from '../../../../core/services/data-models.service';
import { AuthService } from '../../../../core/services/auth.service';
import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe, JsonPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { EngineAccessService } from '../../../../core/services/engine-access.service';
import { FormRepositoryService, FormRecord, FormLifecycle, FormVersionRecord, FormVersionDetail } from '../../../../core/services/form-repository.service';

type FormAction = 'view' | 'delete' | 'publish' | 'unpublish' | 'archive' | 'restore';

@Component({selector: 'app-form-builder-dashboard', imports: [RouterLink, DatePipe, JsonPipe], templateUrl: './form-builder-dashboard.html'})
export class FormBuilderDashboard {
  private auth = inject(AuthService);
  readonly clientOrganization = this.auth.currentOrganization;
  private access = inject(EngineAccessService);
  private bindings = inject(EngineBindingService);
  private models = inject(DataModelService);
  readonly canOpenViewPreview = computed(()=>this.access.hasPermission('form_builder','view') && this.access.hasPermission('data_model_designer','view'));
  private repo = inject(FormRepositoryService);
  readonly forms = signal<FormRecord[]>([]);
  readonly permissions = signal<string[]>([]);
  readonly error = signal('');
  readonly busy = signal(false);
  readonly search = signal('');
  readonly status = signal('all');
  readonly selected = signal<FormRecord | null>(null);
  readonly action = signal<FormAction>('view');
  readonly history = signal<FormVersionRecord[]>([]);
  readonly snapshot = signal<FormVersionDetail | null>(null);
  readonly published = computed(() => this.forms().filter(f => f.isPublished).length);
  readonly archived = computed(() => this.forms().filter(f => f.isArchived).length);
  readonly filtered = computed(() => this.forms().filter(f =>
    (this.status() === 'all' || f.lifecycleStatus === this.status()) &&
    `${f.schema.metadata.name} ${f.schema.metadata.code}`.toLowerCase().includes(this.search().toLowerCase())));
  readonly labels: Record<FormLifecycle, string> = {draft: 'Draft', published: 'Published', published_with_changes: 'Published · unpublished changes', unpublished: 'Unpublished', archived: 'Archived'};
  readonly titles: Record<FormAction, string> = {view: 'Form details & versions', delete: 'Delete form', publish: 'Publish form', unpublish: 'Unpublish form', archive: 'Archive form', restore: 'Restore form'};
  readonly descriptions: Record<FormAction, string> = {view: '', delete: 'Soft-delete the form. Stored version history is retained but hidden from this dashboard.', publish: 'Validate and publish the saved draft. A new snapshot is stored if necessary.', unpublish: 'Remove the active publication without losing version history.', archive: 'Unpublish and archive the form. Restore it before editing or publishing.', restore: 'Restore the form as a draft or unpublished form. It will not be published automatically.'};

  async ngOnInit() { await this.load(); }
  async load() {
    this.busy.set(true); this.error.set('');
    try {
      this.permissions.set((await this.access.mine())['form_builder'] || []);
      this.forms.set(await this.repo.list());
    } catch (error) { this.error.set(this.repo.errorMessage(error, 'Unable to load forms.')); }
    finally { this.busy.set(false); }
  }
  async open(form: FormRecord, action: FormAction) {
    if (this.busy()) return;
    this.selected.set(form); this.action.set(action); this.error.set('');
    this.history.set([]); this.snapshot.set(null);
    if (action !== 'view') return;
    this.busy.set(true);
    try { this.history.set(await this.repo.versions(form.id)); }
    catch (error) { this.error.set(this.repo.errorMessage(error, 'Unable to load version history.')); }
    finally { this.busy.set(false); }
  }
  async showVersion(version: number) {
    const form = this.selected();
    if (!form || this.busy()) return;
    this.busy.set(true); this.error.set('');
    try { this.snapshot.set(await this.repo.version(form.id, version)); }
    catch (error) { this.error.set(this.repo.errorMessage(error, 'Unable to load version.')); }
    finally { this.busy.set(false); }
  }
  async confirm() {
    const form = this.selected();
    if (!form || this.busy() || this.action() === 'view') return;
    this.busy.set(true); this.error.set('');
    try {
      switch (this.action()) {
        case 'delete': await this.repo.remove(form.id); break;
        case 'publish': {
          const session=this.auth.session();
          const binding=this.bindings.read(form.id);
          if(binding) {
            if(!this.access.hasPermission('data_model_designer','view')) throw new Error('Data Model view permission is required to validate bindings.');
            await this.models.load(true);
            const fresh=await this.repo.get(form.id);
            if(this.auth.session()!==session) throw new Error('Client changed. Reopen the form dashboard.');
            const errors=this.bindings.validate(fresh.schema,binding,this.models.models());
            if(errors.length) throw new Error(errors.join('\n'));
          }
          const published=await this.repo.publish(form.id);
          // TODO(BACKEND-INTEGRATION): store versioned binding metadata on the server instead.
          if(this.auth.session()!==session) throw new Error('Client changed during publication. Reopen the form dashboard.');
          try { this.bindings.write(form.id,binding,published.version); } catch { throw new Error('Form published on the server, but local binding metadata could not be saved. Refresh and reconnect before using it in a View.'); }
          break;
        }
        case 'unpublish': await this.repo.unpublish(form.id); break;
        case 'archive': await this.repo.archive(form.id); break;
        case 'restore': await this.repo.restore(form.id); break;
      }
      this.selected.set(null); await this.load();
    } catch (error) { this.error.set(error instanceof Error && !('status' in error) ? error.message : this.repo.errorMessage(error, 'Operation failed. Check your permissions.')); }
    finally { this.busy.set(false); }
  }
}
