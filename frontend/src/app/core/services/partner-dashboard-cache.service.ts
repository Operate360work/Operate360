
import {
  Injectable,
  inject,
  signal
} from '@angular/core';

import { ApiService } from './api.service';

import {
  AuthService,
  type AuthSession
} from './auth.service';

import type {
  Organization
} from '../models/organizations.model';


// ==========================================
// CACHE CONFIGURATION
// ==========================================

// Revalidate cached dashboard data after 60 seconds
// when the dashboard requests it again.

const CACHE_TTL = 60_000;


// ==========================================
// PARTNER TEAM WORKSPACE MODEL
// ==========================================

type ManagementPermission =
  | 'manage_users'
  | 'delegate_permissions'
  | 'manage_organizations';

interface EngineGrant {
  engine: string;
  actions: string[];
  delegableActions: string[];
}

interface ClientGrant {
  organizationId: string;
  delegateClient: boolean;
  engines: EngineGrant[];
}

interface PartnerRole {
  id: string;
  name: string;
  permissions: ManagementPermission[];
}

interface PartnerMember {
  id: string;
  fullName: string;
  email: string;
  designation: string;
  roleId: string;
  managerId: string;
  status: 'Active' | 'Suspended';
  grants: ClientGrant[];
}

export interface PartnerTeamWorkspace {
  partnerId: string;
  actorId: string;
  isOwner: boolean;
  actorDesignation: string;
  capabilities: ManagementPermission[];
  delegableCapabilities: ManagementPermission[];
  actorGrants: ClientGrant[];
  roles: PartnerRole[];
  members: PartnerMember[];
}


// ==========================================
// GENERIC CACHE MODELS
// ==========================================

interface CacheEntry<T> {
  session: AuthSession;
  data: T;
  expiresAt: number;
}

interface PendingRequest<T> {
  session: AuthSession;
  promise: Promise<T>;
}


// ==========================================
// REUSABLE SESSION-AWARE CACHE
// ==========================================

class PartnerSessionCache<T> {

  private readonly state =
    signal<CacheEntry<T> | null>(null);

  private pending:
    PendingRequest<T> | null = null;

  private generation = 0;

  constructor(
    private readonly auth: AuthService,
    private readonly fetcher:
      (session: AuthSession) => Promise<T>
  ) {}


  // ========================================
  // INVALIDATE CACHE
  // ========================================

  invalidate(): void {

    this.generation++;

    this.state.set(null);

    this.pending = null;

  }


  // ========================================
  // GET CACHED DATA
  // ========================================

  async get(
    forceRefresh = false
  ): Promise<T> {

    const session =
      await this.auth.getSession();


    // Validate the authenticated partner context.

    if (
      !session.authenticated ||
      session.scope !== 'partner' ||
      !session.partnerId ||
      !session.user?.id ||
      this.auth.session() !== session
    ) {

      throw new Error(
        'A valid partner session is required.'
      );

    }


    // Reuse an already-running request.

    if (
      this.pending?.session === session
    ) {

      return this.pending.promise;

    }


    // Return cached data when it is still valid.

    const cached = this.state();

    if (
      !forceRefresh &&
      cached?.session === session &&
      Date.now() < cached.expiresAt
    ) {

      return cached.data;

    }


    // Prepare a new request.

    this.invalidate();

    const generation = this.generation;


    // Fetch and cache the result.

    const request: Promise<T> =
      this.fetcher(session)

        .then(data => {

          // Prevent old requests from restoring data
          // after logout, client switching or cache
          // invalidation.

          if (
            generation !== this.generation ||
            this.auth.session() !== session
          ) {

            throw new Error(
              'Partner cache context has changed.'
            );

          }

          this.state.set({
            session,
            data,
            expiresAt: Date.now() + CACHE_TTL
          });

          return data;

        })

        .finally(() => {

          if (
            this.pending?.promise === request
          ) {

            this.pending = null;

          }

        });


    this.pending = {
      session,
      promise: request
    };

    return request;

  }

}


// ==========================================
// PARTNER DASHBOARD CACHE SERVICE
// ==========================================

@Injectable({
  providedIn: 'root'
})
export class PartnerDashboardCacheService {

  private readonly api =
    inject(ApiService);

  private readonly auth =
    inject(AuthService);


  // ========================================
  // CUSTOMER ORGANIZATION CACHE
  // ========================================

  private readonly organizationCache =
    new PartnerSessionCache<Organization[]>(
      this.auth,
      () => this.api.get<Organization[]>(
        '/partner/organizations/'
      )
    );


  // ========================================
  // TEAM WORKSPACE CACHE
  // ========================================

  private readonly workspaceCache =
    new PartnerSessionCache<PartnerTeamWorkspace>(
      this.auth,
      async session => {

        const context =
          await this.api.get<PartnerTeamWorkspace>(
            '/partner/team/workspace/'
          );

        if (
          context.partnerId !== session.partnerId ||
          context.actorId !== session.user?.id
        ) {

          throw new Error(
            'Invalid partner team context.'
          );

        }

        return context;

      }
    );


  // ========================================
  // GET CUSTOMER ORGANIZATIONS
  // ========================================

  organizations(
    forceRefresh = false
  ): Promise<Organization[]> {

    return this.organizationCache.get(
      forceRefresh
    );

  }


  // ========================================
  // GET TEAM WORKSPACE
  // ========================================

  workspace(
    forceRefresh = false
  ): Promise<PartnerTeamWorkspace> {

    return this.workspaceCache.get(
      forceRefresh
    );

  }


  // ========================================
  // INVALIDATE INDIVIDUAL CACHES
  // ========================================

  invalidateOrganizations(): void {

    this.organizationCache.invalidate();

  }

  invalidateWorkspace(): void {

    this.workspaceCache.invalidate();

  }


  // ========================================
  // INVALIDATE ALL DASHBOARD DATA
  // ========================================

  invalidate(): void {

    this.invalidateOrganizations();

    this.invalidateWorkspace();

  }

}
