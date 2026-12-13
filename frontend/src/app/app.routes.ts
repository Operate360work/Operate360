import { Routes } from '@angular/router';

import {
  adminGuard,
  organizationGuard,
  userGuard,
  loginSessionGuard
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
    canActivate: [loginSessionGuard],

    loadComponent: () =>

      import(
        './features/auth/multi-tenant-login/multi-tenant-login'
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
        canActivate: [loginSessionGuard],
        data: { adminLogin: true },

        loadComponent: () =>

          import(
            './features/auth/admin-login/admin-login'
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
  // AUTHENTICATED PARTNER PORTAL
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

        canActivate: [userGuard],

        loadComponent: () =>

          import(
            './features/dashboards/partners-dashboard/partners-dashboard'
          ).then(m => m.PartnersDashboard),

        title: 'Partner Dashboard | Operate360'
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
    path: 'user/login',
    canActivate: [loginSessionGuard],
    data: { userLogin: true },
    loadComponent: () => import('./features/auth/multi-tenant-login/multi-tenant-login').then(m => m.MultiTenantLogin),
    title: 'User Login | Operate360'
  },
  {
    path: 'user/dashboard',
    redirectTo: 'partner/dashboard',
    pathMatch: 'full'
  },
  {
    path: '**',

    redirectTo: 'login'
  }

];