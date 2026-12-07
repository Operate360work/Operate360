import { Routes } from '@angular/router';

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
  // PUBLIC AUTHENTICATION ROUTES
  // ==========================================

  {
    path: 'login',
    loadComponent: () =>
      import('./features/auth/multi-tenant-login/multi-tenant-login')
        .then(m => m.MultiTenantLogin),

    title: 'Sign In | Operate360'
  },


  // ==========================================
  // PLATFORM ADMINISTRATION ROUTES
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
          import('./features/auth/admin-login/admin-login')
            .then(m => m.AdminLogin),

        title: 'Admin Login | Operate360'
      },

      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/dashboards/multi-tenant-dashboard/multi-tenant-dashboard')
            .then(m => m.MultiTenantDashboard),

        title: 'Admin Dashboard | Operate360'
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