import { inject } from '@angular/core';

import {
  CanActivateFn,
  Router
} from '@angular/router';

import { AuthService } from '../services/auth.service';
import { ApiService } from '../services/api.service';


// ==========================================
// PLATFORM ADMIN GUARD
// ==========================================

export const adminGuard: CanActivateFn = async () => {

  const auth = inject(AuthService);

  const router = inject(Router);

  try {

    const session = await auth.getSession();

    if (

      session.authenticated &&

      session.scope === 'platform' &&

      session.user?.isPlatformAdmin

    ) {

      return true;

    }

  } catch {

    // Reject access if session verification fails.

  }

  return router.createUrlTree(['/admin/login']);

};


// ==========================================
// ORGANIZATION GUARD
// ==========================================

export const organizationGuard: CanActivateFn =
  async () => {

    const auth = inject(AuthService);

    const router = inject(Router);

    try {

      const session = await auth.getSession();

      if (

        session.authenticated &&

        session.scope === 'organization' &&

        session.organization?.status === 'Active'

      ) {

        return true;

      }

    } catch {

      // Reject access if session verification fails.

    }

    return router.createUrlTree(['/login']);

  };

// Restore an existing server session before showing a login page.
// A remembered Django cookie survives browser restart; no credentials
// or authentication tokens need to be stored in localStorage.
export const loginSessionGuard: CanActivateFn = async (route) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const adminLogin = route.data['adminLogin'] === true;

  try {
    const session = await auth.getSession();

    if (session.authenticated) {
      if (session.scope === 'platform' && session.user?.isPlatformAdmin) {
        return router.createUrlTree(['/admin/dashboard']);
      }

      if (!adminLogin && session.scope === 'organization' &&
          session.organization?.status === 'Active') {
        return router.createUrlTree(['/workspace/dashboard']);
      }
    }
  } catch {
    // Expired or unavailable session: allow normal sign-in.
  }

  return true;
};

export const partnerGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  try {
    const session = await auth.getSession();
    if (session.authenticated && session.scope === 'partner' &&
        (!!session.partnerId || session.organization?.status === 'Active')) return true;
  } catch { /* Reject unavailable sessions. */ }
  return router.createUrlTree(['/admin/login']);
};


/** The API decides the role; old membership-based sessions keep their original route. */
export const partnerAdminGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  try {
    const session = await auth.refreshSession();
    if (session.authenticated && session.scope === 'partner') {
      if (session.partnerRole === 'partner-user') return router.createUrlTree(['/partner/user-dashboard']);
      if (session.partnerRole === 'partner-admin' || (!session.partnerId && session.organization?.status === 'Active')) return true;
    }
  } catch {}
  return router.createUrlTree(['/admin/login']);
};

export const partnerUserGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  try {
    const session = await auth.refreshSession();
    if (session.authenticated && session.scope === 'partner') {
      if (session.partnerRole === 'partner-user' && session.partnerId) return true;
      return router.createUrlTree(['/partner/dashboard']);
    }
  } catch {}
  return router.createUrlTree(['/admin/login']);
};

/** Delegated users may reuse the existing management component, not the owner dashboard route. */
export const partnerManagementGuard: CanActivateFn = async route => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const api = inject(ApiService);
  try {
    const session = await auth.refreshSession();
    if (session.authenticated && session.scope === 'partner' && session.partnerId) {
      if (session.partnerRole === 'partner-admin') return router.createUrlTree(['/partner/dashboard']);
      if (session.partnerRole === 'partner-user') {
        const context = await api.get<{partnerId: string; actorId: string; capabilities: string[]}>('/partner/team/workspace/');
        if (context.partnerId === session.partnerId && context.actorId === session.user?.id) {
          const team = route.data['section'] === 'team';
          if (team ? context.capabilities.includes('manage_users') && context.capabilities.includes('delegate_permissions')
                   : context.capabilities.includes('manage_organizations')) return true;
        }
        return router.createUrlTree(['/partner/user-dashboard']);
      }
    }
  } catch {}
  return router.createUrlTree(['/admin/login']);
};
