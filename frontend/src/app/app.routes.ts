import { engineAccessGuard } from './core/guards/engine-access.guard';

import { Routes } from '@angular/router';

import {
  adminGuard,
  organizationGuard,
  partnerGuard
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

        canActivate: [partnerGuard],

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

        canActivate: [partnerGuard],
        canActivateChild: [partnerGuard],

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
            canActivate: [engineAccessGuard],
            loadComponent: () => import('./features/partners/engines/form-builder-dashboard/form-builder-dashboard').then(m => m.FormBuilderDashboard),
          },
          { path: 'form-builder/create', canActivate: [engineAccessGuard], data: {permission:'create'},
            loadComponent: () =>

              import(
                './features/partners/engines/form-builder/form-builder'
              ).then(m => m.FormBuilder),

            title: 'Form Builder | Operate360'
          },
          { path: 'form-builder/edit/:id', canActivate: [engineAccessGuard], data: {permission:'edit'}, loadComponent: () => import('./features/partners/engines/form-builder/form-builder').then(m=>m.FormBuilder) }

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
