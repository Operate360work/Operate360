import { inject } from '@angular/core';

import {
  CanActivateFn,
  Router
} from '@angular/router';

import { AuthService } from '../services/auth.service';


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
