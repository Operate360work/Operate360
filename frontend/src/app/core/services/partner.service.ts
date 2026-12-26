import { Injectable, computed, signal } from '@angular/core';
import type { Partner, PartnerCreateRequest, PartnerUpdateRequest } from '../models/partners.model';

/** FRONTEND PREVIEW ONLY. Replace the implementation with APIs when ready. */
@Injectable({ providedIn: 'root' })
export class PartnerService {
  private readonly records = signal<Partner[]>([]);
  readonly allPartners = computed(() => this.records().map(p => ({...p})));

  async getPartners(): Promise<Partner[]> {
    return this.allPartners().filter(p => p.status !== 'Archived');
  }
  async getPartner(id: string): Promise<Partner> {
    const partner = this.allPartners().find(p => p.id === id);
    if (!partner) throw new Error('Partner not found.');
    return partner;
  }
  private validate(data: PartnerCreateRequest, id?: string): void {
    if (!data.name.trim() || !data.contactPerson.trim() || !data.email.trim() ||
        !/^[a-zA-Z0-9]+(?:[-_][a-zA-Z0-9]+)*$/.test(data.code)) {
      throw new Error('Name, valid code, contact person and email are required.');
    }
    if (this.records().some(p => p.id !== id && p.code.toLowerCase() === data.code.toLowerCase())) {
      throw new Error('Partner code already exists.');
    }
  }
  async createPartner(data: PartnerCreateRequest): Promise<Partner> {
    this.validate(data);
    const partner: Partner = {...data, id: crypto.randomUUID(), status: 'Pending', registeredDate: new Date().toISOString()};
    this.records.update(items => [...items, partner]);
    return {...partner};
  }
  async updatePartner(id: string, data: PartnerUpdateRequest): Promise<Partner> {
    const current = await this.getPartner(id);
    if (current.status === 'Archived' || data.status === 'Archived') throw new Error('Use the archive or restore action.');
    this.validate(data, id);
    const updated: Partner = {...current, ...data};
    this.records.update(items => items.map(p => p.id === id ? updated : p));
    return {...updated};
  }
  async archivePartner(id: string): Promise<void> {
    const current = await this.getPartner(id);
    if (current.status === 'Archived') throw new Error('Partner is already archived.');
    this.records.update(items => items.map(p => p.id === id ? {...p, status: 'Archived'} : p));
  }
  async restorePartner(id: string): Promise<Partner> {
    const current = await this.getPartner(id);
    if (current.status !== 'Archived') throw new Error('Only archived partners can be restored.');
    const restored: Partner = {...current, status: 'Pending'};
    this.records.update(items => items.map(p => p.id === id ? restored : p));
    return {...restored};
  }
  resetPreview(): void { this.records.set([]); }
}
