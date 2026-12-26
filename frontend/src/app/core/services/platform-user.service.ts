import { Injectable, inject, signal } from '@angular/core';
import { ApiService } from './api.service';

export interface PlatformAccount {
  id: string;
  name: string;
  email: string;
  role: 'Super Admin' | 'Platform Administrator';
  active: boolean;
  protected: boolean;
}
export interface PlatformAccountInput {
  name: string;
  email: string;
  active: boolean;
  password?: string;
  confirmPassword?: string;
}

@Injectable({providedIn:'root'})
export class PlatformUserService {
  private readonly api = inject(ApiService);
  private readonly endpoint = '/admin/platform-users/';
  private readonly records = signal<PlatformAccount[]>([]);
  readonly users = this.records.asReadonly();
  readonly canManage = signal(false);
  private revision = 0;
  async load(): Promise<void> {
    const revision = ++this.revision;
    const result = await this.api.get<{users: PlatformAccount[]; canManage: boolean}>(this.endpoint);
    if (revision === this.revision) {
      this.records.set(result.users);
      this.canManage.set(result.canManage);
    }
  }
  async save(data: Partial<PlatformAccountInput>, id?: string): Promise<PlatformAccount> {
    const result = id
      ? await this.api.patch<PlatformAccount>(this.endpoint + encodeURIComponent(id) + '/', data)
      : await this.api.post<PlatformAccount>(this.endpoint, data);
    this.records.update(items => id ? items.map(u => u.id === id ? result : u) : [result, ...items]);
    return result;
  }
  errorMessage(error: unknown): string { return this.api.getErrorMessage(error, 'Unable to manage platform users.'); }
  reset(): void { this.revision++; this.records.set([]); this.canManage.set(false); }
}
