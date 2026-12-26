
import {
  Injectable,
  inject,
  signal,
  computed
} from '@angular/core';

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
  // CENTRALIZED SESSION STATE
  // ==========================================

  private readonly sessionState =
    signal<AuthSession | null>(null);


  // Prevent multiple simultaneous session requests.

  private pendingSessionRequest:
    Promise<AuthSession> | null = null;


  // Prevent outdated requests from restoring
  // an invalidated session.

  private sessionVersion = 0;


  // ==========================================
  // PUBLIC READONLY AUTHENTICATION SIGNALS
  // ==========================================

  readonly session =
    this.sessionState.asReadonly();


  readonly sessionInitialized = computed(() =>

    this.session() !== null

  );


  readonly isAuthenticated = computed(() =>

    this.session()?.authenticated === true

  );


  readonly currentUser = computed(() =>

    this.session()?.user ?? null

  );


  readonly currentOrganization = computed(() =>

    this.session()?.organization ?? null

  );


  readonly currentScope = computed(() =>

    this.session()?.scope ?? null

  );


  readonly currentRole = computed(() =>

    this.currentOrganization()?.role ?? null

  );


  readonly isPlatformAdmin = computed(() =>

    this.isAuthenticated() &&

    this.currentScope() === 'platform' &&

    this.currentUser()?.isPlatformAdmin === true

  );


  readonly isPartner = computed(() =>

    this.isAuthenticated() &&

    this.currentScope() === 'partner' &&

    (!!this.session()?.partnerId || this.currentOrganization()?.status === 'Active')

  );


  readonly isOrganizationUser = computed(() =>

    this.isAuthenticated() &&

    this.currentScope() === 'organization' &&

    this.currentOrganization()?.status === 'Active'

  );


  // ==========================================
  // INVALIDATE CACHED SESSION
  // ==========================================

  invalidateSession(): void {

    // Invalidate any previously started requests.

    this.sessionVersion++;
    this.api.setEngineClient(null);

    this.pendingSessionRequest = null;

    this.sessionState.set(null);

  }


  // ==========================================
  // UPDATE CENTRALIZED SESSION
  // ==========================================

  private setSession(
    session: AuthSession
  ): void {

    this.api.setEngineClient(session.authenticated && session.scope === "partner" ? session.organization?.id ?? null : null);

    if (!session.authenticated) {

      this.sessionState.set({
        authenticated: false
      });

      return;

    }

    this.sessionState.set(session);

  }


  // ==========================================
  // CHECK LOGIN SESSION COMPLETENESS
  // ==========================================

  private hasCompleteSession(
    session: AuthSession
  ): boolean {

    if (!session.authenticated) {

      return true;

    }

    if (!session.scope || !session.user) {

      return false;

    }

    if (

      session.scope === 'organization'

    ) {

      return !!session.organization;

    }

    if (session.scope === 'partner') return !!session.partnerId || !!session.organization;
    return session.scope === 'platform';

  }


  // ==========================================
  // SHARED LOGIN IMPLEMENTATION
  // ==========================================

  private async authenticate(

    endpoint: string,

    data: AdminLoginRequest | OrganizationLoginRequest

  ): Promise<AuthSession> {

    // Remove any previous user or organization context.

    this.invalidateSession();

    const version = this.sessionVersion;

    try {

      const session = await this.api.post<AuthSession>(

        endpoint,

        data

      );


      // Do not restore a session if it was invalidated
      // while the login request was running.

      if (version !== this.sessionVersion) {

        throw new Error(
          'The authentication state changed during login.'
        );

      }


      // Invalidate any session verification request
      // that may have started during login.

      this.invalidateSession();


      // Reuse the login response when it contains
      // sufficient session information.

      if (this.hasCompleteSession(session)) {

        this.setSession(session);

      }


      return session;

    } catch (error) {

      if (version === this.sessionVersion) {

        this.invalidateSession();

      }

      throw error;

    }

  }


  // ==========================================
  // PARTNER LOGIN
  // ==========================================

  partnerLogin(

    data: AdminLoginRequest

  ): Promise<AuthSession> {

    return this.authenticate(

      '/auth/partner/login/',

      data

    );

  }



  async selectPartnerClient(organizationId: string | null): Promise<AuthSession> {
    const current = this.session();
    if (!current?.authenticated || current.scope !== 'partner' || !current.partnerId) {
      throw new Error('Independent partner login required.');
    }
    const version = this.sessionVersion;
    const result = await this.api.post<AuthSession>('/partner/organizations/select/', {organizationId});
    if (version !== this.sessionVersion || current !== this.session() || result.partnerId !== current.partnerId) {
      throw new Error('The session changed. Sign in again.');
    }
    this.invalidateSession();
    this.setSession(result);
    return result;
  }

  // ==========================================
  // PLATFORM ADMINISTRATOR LOGIN
  // ==========================================

  adminLogin(

    data: AdminLoginRequest

  ): Promise<AuthSession> {

    return this.authenticate(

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

    return this.authenticate(

      '/auth/organization/login/',

      data

    );

  }


  // ==========================================
  // PUBLIC ORGANIZATION REGISTRATION
  // ==========================================

  registerOrganization(

    data: OrganizationCreateRequest

  ): Promise<unknown> {

    return this.api.post(

      '/auth/organization/register/',

      data

    );

  }


  // ==========================================
  // GET CURRENT SESSION
  //
  // 1. Return cached session if available.
  // 2. Reuse an existing pending request.
  // 3. Otherwise request session from backend.
  // ==========================================

  getSession(

    forceRefresh = false

  ): Promise<AuthSession> {

    const cachedSession = this.sessionState();


    // ========================================
    // RETURN CACHED SESSION
    // ========================================

    if (

      !forceRefresh &&

      cachedSession !== null

    ) {

      return Promise.resolve(cachedSession);

    }


    // ========================================
    // REUSE PENDING SESSION REQUEST
    // ========================================

    if (this.pendingSessionRequest) {

      return this.pendingSessionRequest;

    }


    // ========================================
    // CLEAR CACHE FOR EXPLICIT REVALIDATION
    // ========================================

    if (forceRefresh) {

      this.api.setEngineClient(null);
      this.sessionState.set(null);

    }


    // ========================================
    // CAPTURE CURRENT SESSION VERSION
    // ========================================

    const version = this.sessionVersion;


    // ========================================
    // FETCH SESSION FROM BACKEND
    // ========================================

    const request: Promise<AuthSession> = this.api

      .get<AuthSession>('/auth/session/')

      .then(session => {

        // Ignore outdated responses after logout,
        // login or session invalidation.

        if (version !== this.sessionVersion) {

          throw new Error(
            'The session changed during verification.'
          );

        }

        this.setSession(session);

        return session;

      })

      .catch(error => {

        // A failed network request should not become
        // a permanently cached session result.

        if (version === this.sessionVersion) {

          this.api.setEngineClient(null);
          this.sessionState.set(null);

        }

        throw error;

      })

      .finally(() => {

        // Only clear the request that actually finished.

        if (this.pendingSessionRequest === request) {

          this.pendingSessionRequest = null;

        }

      });


    this.pendingSessionRequest = request;


    return request;

  }


  // ==========================================
  // FORCE SESSION REVALIDATION
  // ==========================================

  refreshSession(): Promise<AuthSession> {

    return this.getSession(true);

  }


  // ==========================================
  // LOGOUT
  // ==========================================

  async logout(): Promise<unknown> {

    // Remove the current frontend session immediately.

    this.invalidateSession();

    const version = this.sessionVersion;

    try {

      const response = await this.api.post(

        '/auth/logout/',

        {}

      );


      if (version === this.sessionVersion) {

        // Discard requests started during logout.

        this.invalidateSession();


        // Mark the session as explicitly unauthenticated.

        this.setSession({

          authenticated: false

        });

      }


      return response;

    } catch (error) {

      // Server logout could not be confirmed.
      // Leave the state uninitialized so the session
      // can be verified again if necessary.

      if (version === this.sessionVersion) {

        this.invalidateSession();

      }


      throw error;

    }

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
