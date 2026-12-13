import { Injectable, inject } from '@angular/core';

import { ApiService } from './api.service';

import type {
  Organization,
  OrganizationCreateRequest,
  OrganizationUpdateRequest
} from '../models/organizations.model';


// ==========================================
// ORGANIZATION SERVICE
// ==========================================

@Injectable({
  providedIn: 'root'
})
export class OrganizationService {

  private readonly api = inject(ApiService);

  private readonly endpoint = '/admin/organizations/';


  // ==========================================
  // GET ALL ORGANIZATIONS
  // ==========================================

  getOrganizations(): Promise<Organization[]> {

    return this.api.get<Organization[]>(

      this.endpoint

    );

  }


  // ==========================================
  // GET ORGANIZATION BY ID
  // ==========================================

  getOrganization(
    id: string
  ): Promise<Organization> {

    return this.api.get<Organization>(

      `${this.endpoint}${encodeURIComponent(id)}/`

    );

  }


  // ==========================================
  // CREATE ORGANIZATION
  // ==========================================

  createOrganization(
    data: OrganizationCreateRequest
  ): Promise<Organization> {

    return this.api.post<Organization>(

      this.endpoint,

      data

    );

  }


  // ==========================================
  // UPDATE ORGANIZATION
  // ==========================================

  updateOrganization(

    id: string,

    data: OrganizationUpdateRequest

  ): Promise<Organization> {

    return this.api.patch<Organization>(

      `${this.endpoint}${encodeURIComponent(id)}/`,

      data

    );

  }


  // ==========================================
  // SOFT DELETE ORGANIZATION
  // ==========================================

  deleteOrganization(
    id: string
  ): Promise<void> {

    return this.api.delete<void>(

      `${this.endpoint}${encodeURIComponent(id)}/`

    );

  }

}