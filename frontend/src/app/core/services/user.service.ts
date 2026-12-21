import { Injectable, inject } from '@angular/core';
import { ApiService } from './api.service';
import type { ManagedUser, UserInput } from '../models/users.model';
@Injectable({ providedIn: 'root' })
export class UserService {
  private readonly api = inject(ApiService);
  private readonly endpoint = '/admin/users/';
  list() { return this.api.get<ManagedUser[]>(this.endpoint); }
  create(data: UserInput) { return this.api.post<ManagedUser>(this.endpoint, data); }
  update(id: string, data: UserInput) { return this.api.patch<ManagedUser>(`${this.endpoint}${encodeURIComponent(id)}/`, data); }
  remove(id: string) { return this.api.delete<void>(`${this.endpoint}${encodeURIComponent(id)}/`); }
}
