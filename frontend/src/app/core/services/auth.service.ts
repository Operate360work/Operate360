import { Injectable, inject } from '@angular/core';

import {
  HttpClient,
  HttpErrorResponse
} from '@angular/common/http';

import {
  firstValueFrom,
  switchMap
} from 'rxjs';


// ==========================================
// INTERFACES
// ==========================================

export interface AdminLoginRequest {

  email: string;

  password: string;

  rememberMe: boolean;

}


export interface OrganizationLoginRequest
  extends AdminLoginRequest {

  workspace: string;

}


export interface OrganizationCreateRequest {

  organizationName: string;

  workspace: string;

  fullName: string;

  email: string;

  password: string;

  confirmPassword: string;

}


export type OrganizationStatus =
  'Active' | 'Pending' | 'Suspended';


export interface Organization {

  id: string;

  name: string;

  workspace: string;

  owner: string;

  email: string;

  users: number;

  registeredDate: string;

  status: OrganizationStatus;

}


export interface AuthUser {

  id: string;

  email: string;

  fullName: string;

  isPlatformAdmin: boolean;

}


export interface AuthOrganization {

  id: string;

  name: string;

  workspace: string;

  role: 'Owner' | 'Admin' | 'Manager' | 'Employee';

  status: OrganizationStatus;

}


export interface AuthSession {

  authenticated: boolean;

  scope?: 'platform' | 'organization';

  user?: AuthUser;

  organization?: AuthOrganization | null;

}


export interface WorkspaceDashboard {

  organizationId: string;

  organizationName: string;

  workspace: string;

  fullName: string;

  email: string;

  role: string;

  totalUsers: number;

  status: OrganizationStatus;

}


// ==========================================
// AUTHENTICATION SERVICE
// ==========================================

@Injectable({
  providedIn: 'root'
})
export class AuthService {

  private readonly http = inject(HttpClient);

  private readonly api = '/api/v1';


  // Initialize CSRF before modifying server data

  private csrf() {

    return this.http.get(
      `${this.api}/auth/csrf/`
    );

  }


  // Platform administrator login

  adminLogin(data: AdminLoginRequest) {

    return firstValueFrom(

      this.csrf().pipe(

        switchMap(() =>

          this.http.post<AuthSession>(

            `${this.api}/auth/admin/login/`,

            data

          )

        )

      )

    );

  }


  // Organization login

  organizationLogin(data: OrganizationLoginRequest) {

    return firstValueFrom(

      this.csrf().pipe(

        switchMap(() =>

          this.http.post<AuthSession>(

            `${this.api}/auth/organization/login/`,

            data

          )

        )

      )

    );

  }


  // Public organization registration

  registerOrganization(
    data: OrganizationCreateRequest
  ) {

    return firstValueFrom(

      this.csrf().pipe(

        switchMap(() =>

          this.http.post(

            `${this.api}/auth/organization/register/`,

            data

          )

        )

      )

    );

  }


  // Check current session

  getSession() {

    return firstValueFrom(

      this.http.get<AuthSession>(

        `${this.api}/auth/session/`

      )

    );

  }


  // Logout

  logout() {

    return firstValueFrom(

      this.csrf().pipe(

        switchMap(() =>

          this.http.post(

            `${this.api}/auth/logout/`,

            {}

          )

        )

      )

    );

  }


  // List organizations

  getOrganizations() {

    return firstValueFrom(

      this.http.get<Organization[]>(

        `${this.api}/admin/organizations/`

      )

    );

  }


  // Administrator creates organization

  createOrganization(
    data: OrganizationCreateRequest
  ) {

    return firstValueFrom(

      this.csrf().pipe(

        switchMap(() =>

          this.http.post<Organization>(

            `${this.api}/admin/organizations/`,

            data

          )

        )

      )

    );

  }


  // Organization details

  getOrganization(id: string) {

    return firstValueFrom(

      this.http.get<Organization>(

        `${this.api}/admin/organizations/${id}/`

      )

    );

  }


  // Update organization

  updateOrganization(
    id: string,

    data: Partial<Pick<
      Organization,
      'name' | 'workspace' | 'owner' | 'email' | 'status'
    >>
  ) {

    return firstValueFrom(

      this.csrf().pipe(

        switchMap(() =>

          this.http.patch<Organization>(

            `${this.api}/admin/organizations/${id}/`,

            data

          )

        )

      )

    );

  }


  // Soft-delete organization
  deleteOrganization(id: string): Promise<void> {
    return firstValueFrom(this.csrf().pipe(
      switchMap(() => this.http.delete<void>(`${this.api}/admin/organizations/${id}/`))
    ));
  }

  // Tenant dashboard

  getWorkspaceDashboard() {

    return firstValueFrom(

      this.http.get<WorkspaceDashboard>(

        `${this.api}/workspace/dashboard/`

      )

    );

  }


  // API error handling

  getErrorMessage(
    error: unknown,

    fallback = 'Something went wrong. Please try again.'
  ): string {

    if (!(error instanceof HttpErrorResponse)) {

      return fallback;

    }

    if (error.status === 0) {

      return 'Unable to connect to the UBOS server.';

    }

    if (error.status === 429) {

      return 'Too many requests. Please try again later.';

    }

    const body = error.error;

    if (body && typeof body === 'object') {

      if (typeof body.detail === 'string') {

        return body.detail;

      }

      const messages = Object.entries(body)

        .flatMap(([field, value]) => {

          if (Array.isArray(value)) {

            return value.map(

              message => `${field}: ${message}`

            );

          }

          if (typeof value === 'string') {

            return [`${field}: ${value}`];

          }

          return [];

        });

      if (messages.length) {

        return messages.join(' ');

      }

    }

    return fallback;

  }

}