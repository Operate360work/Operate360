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