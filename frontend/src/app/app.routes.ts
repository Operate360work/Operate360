
import { Routes } from '@angular/router';

import {
  adminGuard,
  organizationGuard
} from './core/guards/auth.guard';


export const routes: Routes = [

  // ==========================================
  // DEFAULT ROUTE
  // ==========================================

  {
    path: '',

    redirectTo: 'login',

    pathMatch: 'full'
  },


  // ==========================================
  // ORGANIZATION LOGIN AND REGISTRATION
  // ==========================================

  {
    path: 'login',

    loadComponent: () =>

      import(
        './features/tenants/auth/multi-tenant-login/multi-tenant-login'
      ).then(m => m.MultiTenantLogin),

    title: 'Sign In | Operate360'
  },


  // ==========================================
  // PLATFORM ADMINISTRATION
  // ==========================================

  {
    path: 'admin',

    children: [

      {
        path: '',

        redirectTo: 'login',

        pathMatch: 'full'
      },

      {
        path: 'login',

        loadComponent: () =>

          import(
            './features/admins/auth/admin-login/admin-login'
          ).then(m => m.AdminLogin),

        title: 'Admin Login | Operate360'
      },

      {
        path: 'dashboard',

        canActivate: [adminGuard],

        loadComponent: () =>

          import(
            './features/dashboards/multi-tenant-dashboard/multi-tenant-dashboard'
          ).then(m => m.MultiTenantDashboard),

        title: 'Admin Dashboard | Operate360'
      }

    ]
  },


  // ==========================================
  // PARTNER PORTAL
  // TEMPORARY - WITHOUT API AUTHENTICATION
  // ==========================================

  {
    path: 'partner',

    children: [

      {
        path: '',

        redirectTo: 'dashboard',

        pathMatch: 'full'
      },

      {
        path: 'dashboard',

        // TODO: Add partnerGuard after API integration

        loadComponent: () =>

          import(
            './features/dashboards/partners-dashboard/partners-dashboard'
          ).then(m => m.PartnersDashboard),

        title: 'Partner Dashboard | Operate360'
      },


      // ======================================
      // PARTNER ENGINES
      // ======================================

      {
        path: 'engines',

        // TODO: Protect engine routes with partnerGuard

        children: [

          {
            path: '',

            redirectTo: 'form-builder',

            pathMatch: 'full'
          },


          // ==================================
          // DYNAMIC FORM BUILDER
          // ==================================

          {
            path: 'form-builder',

            loadComponent: () =>

              import(
                './features/partners/engines/form-builder/form-builder'
              ).then(m => m.FormBuilder),

            title: 'Form Builder | Operate360'
          }

        ]
      }

    ]
  },


  // ==========================================
  // ORGANIZATION WORKSPACE
  // ==========================================

  {
    path: 'workspace',

    children: [

      {
        path: '',

        redirectTo: 'dashboard',

        pathMatch: 'full'
      },

      {
        path: 'dashboard',

        canActivate: [organizationGuard],

        loadComponent: () =>

          import(
            './features/dashboards/workspace-dashboard/workspace-dashboard'
          ).then(m => m.WorkspaceDashboardComponent),

        title: 'Workspace | Operate360'
      }

    ]
  },


  // ==========================================
  // FALLBACK ROUTE
  // ==========================================

  {
    path: '**',

    redirectTo: 'login'
  }

];
