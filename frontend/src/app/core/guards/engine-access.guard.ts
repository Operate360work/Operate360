import { inject } from '@angular/core';

import {
  CanActivateFn,
  Router
} from '@angular/router';

import {
  EngineAccessService
} from '../services/engine-access.service';

import {
  AuthService
} from '../services/auth.service';


// ==========================================
// ENGINE ACCESS GUARD
// ==========================================

export const engineAccessGuard: CanActivateFn =
  async route => {


    // ========================================
    // SERVICES
    // ========================================

    const accessService =
      inject(EngineAccessService);

    const auth =
      inject(AuthService);

    const router =
      inject(Router);


    try {


      // ======================================
      // REUSE CENTRALIZED AUTHENTICATION SESSION
      // ======================================

      const session = await auth.getSession();


      // ======================================
      // VALIDATE ACTIVE PARTNER CLIENT
      // ======================================

      if (

        session.authenticated &&

        session.scope === 'partner' &&

        session.organization?.status === 'Active'

      ) {


        // ====================================
        // ROUTE-SPECIFIC ENGINE PERMISSIONS
        // ====================================

        const engineCode: string =

          route.data['engine'] || 'form_builder';


        const requiredPermission: string =

          route.data['permission'] || 'view';


        // ====================================
        // REUSE CENTRALIZED ENGINE ACCESS
        // ====================================

        // mine() returns cached engine permissions
        // when they belong to the current session.
        //
        // If permissions have not been loaded,
        // the service fetches them from the backend.
        //
        // Concurrent requests are automatically reused.

        const access = await accessService.mine();


        // ====================================
        // VERIFY SESSION CONTEXT
        // ====================================

        if (auth.session() !== session) {

          return false;

        }


        // ====================================
        // VALIDATE REQUIRED PERMISSION
        // ====================================

        if (

          access[engineCode]?.includes(
            requiredPermission
          )

        ) {

          return true;

        }

      }

    } catch {

      // Reject unavailable or invalid permissions.

    }


    // ========================================
    // ROLE-BASED FALLBACK REDIRECTION
    // ========================================

    // Read the existing signal directly.
    // No additional session API request.

    const session = auth.session();


    // Unauthenticated or invalid partner context.

    if (

      !session?.authenticated ||

      session.scope !== 'partner'

    ) {

      return router.createUrlTree([
        '/admin/login'
      ]);

    }


    // Partner employee redirection.

    if (session.partnerRole === 'partner-user') {

      return router.createUrlTree(

        session.partnerId

          ? ['/partner/user-dashboard']

          : ['/admin/login']

      );

    }


    // Partner administrator or legacy partner.

    if (

      session.partnerRole === 'partner-admin' ||

      (

        !session.partnerId &&

        session.organization?.status === 'Active'

      )

    ) {

      return router.createUrlTree([
        '/partner/dashboard'
      ]);

    }


    // Unknown partner role.

    return router.createUrlTree(['/admin/login']);

  };