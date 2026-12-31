
import {
  Injectable,
  inject
} from '@angular/core';

import { ApiService } from './api.service';

import {
  PartnerDashboardCacheService
} from './partner-dashboard-cache.service';

import type {
  Organization,
  OrganizationCreateRequest,
  OrganizationUpdateRequest
} from '../models/organizations.model';


@Injectable({
  providedIn: 'root'
})
export class PartnerOrganizationService {

  private readonly api =
    inject(ApiService);

  private readonly cache =
    inject(PartnerDashboardCacheService);

  private readonly endpoint =
    '/partner/organizations/';


  // ========================================
  // GET CUSTOMER ORGANIZATIONS
  // ========================================

  list(
    forceRefresh = false
  ): Promise<Organization[]> {

    return this.cache.organizations(
      forceRefresh
    );

  }


  // ========================================
  // CREATE CUSTOMER ORGANIZATION
  // ========================================

  async create(
    data: OrganizationCreateRequest
  ): Promise<Organization> {

    const response =
      await this.api.post<Organization>(
        this.endpoint,
        data
      );

    // Organization creation may also affect
    // the partner's client grants.

    this.cache.invalidate();

    return response;

  }


  // ========================================
  // UPDATE CUSTOMER ORGANIZATION
  // ========================================

  async update(
    id: string,
    data: OrganizationUpdateRequest
  ): Promise<Organization> {

    const response =
      await this.api.patch<Organization>(
        this.endpoint +
        encodeURIComponent(id) +
        '/',
        data
      );

    // Do not reuse outdated organization status
    // or team workspace information.

    this.cache.invalidate();

    return response;

  }


  // ========================================
  // MANUAL CACHE INVALIDATION
  // ========================================

  invalidateCache(): void {

    this.cache.invalidate();

  }


  // ========================================
  // FORCE REFRESH
  // ========================================

  refresh(): Promise<Organization[]> {

    return this.list(true);

  }


  // ========================================
  // ERROR HANDLING
  // ========================================

  errorMessage(e: unknown) {

    return this.api.getErrorMessage(
      e,
      'Unable to manage customer organizations.'
    );

  }

}
