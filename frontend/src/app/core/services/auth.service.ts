import { Injectable, inject } from '@angular/core';

import { ApiService } from './api.service';


// ==========================================
// MODEL IMPORTS
// ==========================================

import type {
  AdminLoginRequest,
  OrganizationLoginRequest,
  AuthSession
} from '../models/auth.model';

import type {
  Organization,
  OrganizationCreateRequest,
  OrganizationUpdateRequest
} from '../models/organizations.model';

import type {
  WorkspaceDashboard
} from '../models/workspace.model';


// ==========================================
// TEMPORARY BACKWARD COMPATIBILITY
// ==========================================

export type {
  AdminLoginRequest,
  OrganizationLoginRequest,
  AuthUser,
  AuthOrganization,
  AuthSession,
  OrganizationRole
} from '../models/auth.model';

export type {
  Organization,
  OrganizationStatus,
  OrganizationCreateRequest,
  OrganizationUpdateRequest
} from '../models/organizations.model';

export type {
  WorkspaceDashboard
} from '../models/workspace.model';


// ==========================================
// AUTHENTICATION SERVICE
// ==========================================

@Injectable({
  providedIn: 'root'
})
export class AuthService {

  private readonly api = inject(ApiService);


  // ==========================================
  // PLATFORM ADMINISTRATOR LOGIN
  // ==========================================

  adminLogin(
    data: AdminLoginRequest
  ): Promise<AuthSession> {

    return this.api.post<AuthSession>(
      '/auth/admin/login/',
      data
    );

  }


  // ==========================================
  // ORGANIZATION LOGIN
  // ==========================================

  organizationLogin(
    data: OrganizationLoginRequest
  ): Promise<AuthSession> {

    return this.api.post<AuthSession>(
      '/auth/organization/login/',
      data
    );

  }


  // ==========================================
  // PUBLIC ORGANIZATION REGISTRATION
  // ==========================================

  userLogin(data: OrganizationLoginRequest): Promise<AuthSession> {
    return this.api.post<AuthSession>('/auth/user/login/', data);
  }

  registerOrganization(
    data: OrganizationCreateRequest
  ): Promise<unknown> {

    return this.api.post(
      '/auth/organization/register/',
      data
    );

  }


  // ==========================================
  // CHECK CURRENT SESSION
  // ==========================================

  getSession(): Promise<AuthSession> {

    return this.api.get<AuthSession>(
      '/auth/session/'
    );

  }


  // ==========================================
  // LOGOUT
  // ==========================================

  logout(): Promise<unknown> {

    return this.api.post(
      '/auth/logout/',
      {}
    );

  }


  // ==========================================
  // LIST ORGANIZATIONS
  // ==========================================

  getOrganizations(): Promise<Organization[]> {

    return this.api.get<Organization[]>(
      '/admin/organizations/'
    );

  }


  // ==========================================
  // CREATE ORGANIZATION
  // ==========================================

  createOrganization(
    data: OrganizationCreateRequest
  ): Promise<Organization> {

    return this.api.post<Organization>(
      '/admin/organizations/',
      data
    );

  }


  // ==========================================
  // GET ORGANIZATION DETAILS
  // ==========================================

  getOrganization(
    id: string
  ): Promise<Organization> {

    return this.api.get<Organization>(
      `/admin/organizations/${id}/`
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
      `/admin/organizations/${id}/`,
      data
    );

  }


  // ==========================================
  // DELETE ORGANIZATION
  // ==========================================

  deleteOrganization(
    id: string
  ): Promise<void> {

    return this.api.delete<void>(
      `/admin/organizations/${id}/`
    );

  }


  // ==========================================
  // WORKSPACE DASHBOARD
  // ==========================================

  getWorkspaceDashboard(): Promise<WorkspaceDashboard> {

    return this.api.get<WorkspaceDashboard>(
      '/workspace/dashboard/'
    );

  }


  // ==========================================
  // API ERROR HANDLING
  // ==========================================

  getErrorMessage(
    error: unknown,
    fallback = 'Something went wrong. Please try again.'
  ): string {

    return this.api.getErrorMessage(
      error,
      fallback
    );

  }

}