import { inject } from '@angular/core';

import {
  CanActivateFn,
  Router
} from '@angular/router';

import { AuthService } from '../services/auth.service';
import { ApiService } from '../services/api.service';


// ==========================================
// SHARED PARTNER SESSION VALIDATION
// ==========================================

async function getPartnerSession(auth: AuthService) {

  // Reuse the centralized session signal.
  let session = await auth.getSession();

  // Only revalidate if an independent partner
  // session is missing its required role.
  //
  // Normal navigation does not enter this block.

  if (
    session.authenticated &&
    session.scope === 'partner' &&
    session.partnerId &&
    !session.partnerRole
  ) {

    session = await auth.refreshSession();

  }

  return session;

}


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


// ==========================================
// LOGIN SESSION GUARD
// ==========================================

export const loginSessionGuard: CanActivateFn =
  async route => {

    const auth = inject(AuthService);
    const router = inject(Router);

    const adminLogin =
      route.data['adminLogin'] === true;

    try {

      const session = await auth.getSession();

      if (session.authenticated) {

        // Platform administrator

        if (

          session.scope === 'platform' &&

          session.user?.isPlatformAdmin

        ) {

          return router.createUrlTree([
            '/admin/dashboard'
          ]);

        }


        // Organization user

        if (

          !adminLogin &&

          session.scope === 'organization' &&

          session.organization?.status === 'Active'

        ) {

          return router.createUrlTree([
            '/workspace/dashboard'
          ]);

        }

      }

    } catch {

      // Allow normal sign-in if the session
      // is expired or unavailable.

    }

    return true;

  };


// ==========================================
// GENERAL PARTNER GUARD
// ==========================================

export const partnerGuard: CanActivateFn =
  async () => {

    const auth = inject(AuthService);
    const router = inject(Router);

    try {

      // Reuse existing centralized session.

      const session = await auth.getSession();

      if (

        session.authenticated &&

        session.scope === 'partner' &&

        (

          !!session.partnerId ||

          session.organization?.status === 'Active'

        )

      ) {

        return true;

      }

    } catch {

      // Reject unavailable sessions.

    }

    return router.createUrlTree(['/admin/login']);

  };


// ==========================================
// PARTNER ADMIN GUARD
// ==========================================

export const partnerAdminGuard: CanActivateFn =
  async () => {

    const auth = inject(AuthService);
    const router = inject(Router);

    try {

      // Reuse the session instead of forcing
      // another session API request.

      const session = await getPartnerSession(auth);

      if (

        !session.authenticated ||

        session.scope !== 'partner'

      ) {

        return router.createUrlTree([
          '/admin/login'
        ]);

      }


      // Partner employee must use the
      // dedicated Partner User Dashboard.

      if (session.partnerRole === 'partner-user') {

        if (session.partnerId) {

          return router.createUrlTree([
            '/partner/user-dashboard'
          ]);

        }

        return router.createUrlTree([
          '/admin/login'
        ]);

      }


      // Independent partner administrator.

      if (session.partnerRole === 'partner-admin') {

        return true;

      }


      // Maintain legacy organization-based
      // partner session compatibility.

      if (

        !session.partnerId &&

        session.organization?.status === 'Active'

      ) {

        return true;

      }

    } catch {

      // Reject invalid authentication context.

    }

    return router.createUrlTree(['/admin/login']);

  };


// ==========================================
// PARTNER USER GUARD
// ==========================================

export const partnerUserGuard: CanActivateFn =
  async () => {

    const auth = inject(AuthService);
    const router = inject(Router);

    try {

      const session = await getPartnerSession(auth);

      if (

        !session.authenticated ||

        session.scope !== 'partner'

      ) {

        return router.createUrlTree([
          '/admin/login'
        ]);

      }


      // Authorized partner employee.

      if (

        session.partnerRole === 'partner-user' &&

        !!session.partnerId

      ) {

        return true;

      }


      // Partner administrator must use
      // the administrator dashboard.

      if (

        session.partnerRole === 'partner-admin' ||

        (

          session.partnerRole !== 'partner-user' &&

          !session.partnerId &&

          session.organization?.status === 'Active'

        )

      ) {

        return router.createUrlTree([
          '/partner/dashboard'
        ]);

      }

    } catch {

      // Reject invalid authentication context.

    }

    return router.createUrlTree(['/admin/login']);

  };


// ==========================================
// PARTNER MANAGEMENT GUARD MODELS
// ==========================================

interface PartnerManagementContext {

  partnerId: string;

  actorId: string;

  capabilities: string[];

}


// ==========================================
// PARTNER MANAGEMENT GUARD
// ==========================================

export const partnerManagementGuard: CanActivateFn =
  async route => {

    const auth = inject(AuthService);
    const router = inject(Router);
    const api = inject(ApiService);

    try {

      // Reuse the centralized authentication session.

      const session = await getPartnerSession(auth);

      if (

        !session.authenticated ||

        session.scope !== 'partner' ||

        !session.partnerId

      ) {

        return router.createUrlTree([
          '/admin/login'
        ]);

      }


      // Partner owners manage everything
      // from their own dashboard.

      if (session.partnerRole === 'partner-admin') {

        return router.createUrlTree([
          '/partner/dashboard'
        ]);

      }


      // Only independent partner employees
      // can access delegated management pages.

      if (

        session.partnerRole !== 'partner-user' ||

        !session.user?.id

      ) {

        return router.createUrlTree([
          '/admin/login'
        ]);

      }


      // ======================================
      // VERIFY DELEGATED MANAGEMENT PERMISSIONS
      // ======================================

      const context =
        await api.get<PartnerManagementContext>(
          '/partner/team/workspace/'
        );


      // Reject outdated responses if authentication
      // changed during the permission request.

      if (auth.session() !== session) {

        return false;

      }


      // Verify that the workspace belongs to
      // the currently authenticated partner user.

      if (

        context.partnerId !== session.partnerId ||

        context.actorId !== session.user.id

      ) {

        return router.createUrlTree([
          '/partner/user-dashboard'
        ]);

      }


      // ======================================
      // TEAM MANAGEMENT PERMISSIONS
      // ======================================

      const section = route.data['section'];

      if (section === 'team') {

        if (

          context.capabilities.includes(
            'manage_users'
          ) &&

          context.capabilities.includes(
            'delegate_permissions'
          )

        ) {

          return true;

        }

      }


      // ======================================
      // CLIENT MANAGEMENT PERMISSIONS
      // ======================================

      if (section === 'organizations') {

        if (

          context.capabilities.includes(
            'manage_organizations'
          )

        ) {

          return true;

        }

      }


      // User does not possess the required
      // management permissions.

      return router.createUrlTree([
        '/partner/user-dashboard'
      ]);

    } catch {

      // Reject failed authorization requests.

    }

    return router.createUrlTree(['/admin/login']);

  };