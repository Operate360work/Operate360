import { Routes } from '@angular/router';

import {
  adminGuard,
  organizationGuard
} from './core/guards/auth.guard';


export const routes: Routes = [

  // Default route

  {

    path: '',

    redirectTo: 'login',

    pathMatch: 'full'

  },


  // Organization login and registration

  {

    path: 'login',

    loadComponent: () =>

      import(
        './features/auth/multi-tenant-login/multi-tenant-login'
      ).then(m => m.MultiTenantLogin),

    title: 'Sign In | Operate360'

  },


  // Platform administration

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


  // Organization workspace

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


  // Fallback

  {

    path: '**',

    redirectTo: 'login'

  }

];