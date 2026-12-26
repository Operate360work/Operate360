import { Injectable, inject } from '@angular/core';
import { ApiService } from './api.service';
import type { Organization, OrganizationCreateRequest, OrganizationUpdateRequest } from '../models/organizations.model';

@Injectable({providedIn:'root'})
export class PartnerOrganizationService {
  private readonly api = inject(ApiService);
  private readonly endpoint = '/partner/organizations/';
  list() { return this.api.get<Organization[]>(this.endpoint); }
  create(data: OrganizationCreateRequest) { return this.api.post<Organization>(this.endpoint,data); }
  update(id: string,data: OrganizationUpdateRequest) {
    return this.api.patch<Organization>(this.endpoint+encodeURIComponent(id)+'/',data);
  }
  errorMessage(e: unknown){return this.api.getErrorMessage(e,'Unable to manage customer organizations.');}
}
