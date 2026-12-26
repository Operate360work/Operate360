import { Injectable, computed, inject, signal } from '@angular/core';
import { ApiService } from './api.service';
import type { Partner, PartnerCreateRequest, PartnerUpdateRequest, PartnerEngineAccess } from '../models/partners.model';

@Injectable({ providedIn: 'root' })
export class PartnerService {
  private readonly api = inject(ApiService);
  private readonly records = signal<Partner[]>([]);
  readonly allPartners = computed(() => this.records().map(p => ({...p})));
  private readonly endpoint = '/admin/partners/';
  private revision = 0;

  private url(id: string) { return this.endpoint + encodeURIComponent(id) + '/'; }
  private store(p: Partner): Partner {
    this.records.update(items => items.some(x => x.id === p.id)
      ? items.map(x => x.id === p.id ? p : x) : [p, ...items]);
    return p;
  }
  async load(): Promise<void> {
    const revision = ++this.revision;
    const records = await this.api.get<Partner[]>(this.endpoint);
    if (revision === this.revision) this.records.set(records);
  }
  async getPartners(): Promise<Partner[]> {
    await this.load();
    return this.allPartners().filter(p => p.status !== 'Archived');
  }
  async getPartner(id: string): Promise<Partner> {
    return this.store(await this.api.get<Partner>(this.url(id)));
  }
  async createPartner(data: PartnerCreateRequest): Promise<Partner> {
    return this.store(await this.api.post<Partner>(this.endpoint, data));
  }
  async updatePartner(id: string, data: PartnerUpdateRequest): Promise<Partner> {
    return this.store(await this.api.patch<Partner>(this.url(id), data));
  }
  async archivePartner(id: string): Promise<void> {
    this.store(await this.api.post<Partner>(this.url(id) + 'archive/', {}));
  }
  async restorePartner(id: string): Promise<Partner> {
    return this.store(await this.api.post<Partner>(this.url(id) + 'restore/', {}));
  }
  async createAccount(id: string, password: string, confirmPassword: string): Promise<Partner> {
    return this.store(await this.api.post<Partner>(this.url(id) + 'account/', {password, confirmPassword}));
  }
  async saveEngineAccess(id: string, access: PartnerEngineAccess): Promise<PartnerEngineAccess> {
    const result = await this.api.put<PartnerEngineAccess>(this.url(id) + 'engine-access/', access);
    this.records.update(items => items.map(p => p.id === id ? {...p, engineAccess: result} : p));
    return result;
  }
  errorMessage(error: unknown): string {
    return this.api.getErrorMessage(error, error instanceof Error ? error.message : 'Operation failed.');
  }
  resetPreview(): void { this.revision++; this.records.set([]); }
}
