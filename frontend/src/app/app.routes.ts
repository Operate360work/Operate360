
import { Routes } from '@angular/router';

import { engineAccessGuard } from './core/guards/engine-access.guard';

import {
  adminGuard,
  organizationGuard,
  partnerGuard,
  partnerAdminGuard,
  partnerUserGuard,
  partnerManagementGuard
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
            './features/admins/dashboards/admin-dashboard/admin-dashboard'
          ).then(m => m.AdminDashboard),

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


      // ======================================
      // PARTNER ADMIN DASHBOARD
      // ======================================

      {
        path: 'dashboard',

        canActivate: [partnerAdminGuard],

        loadComponent: () =>
          import(
            './features/dashboards/partners-dashboard/partners-dashboard'
          ).then(m => m.PartnersDashboard),

        title: 'Partner Admin Dashboard | Operate360'
      },


      // ======================================
      // PARTNER USER DASHBOARD
      // ======================================

      {
        path: 'user-dashboard',

        canActivate: [partnerUserGuard],

        loadComponent: () =>
          import(
            './features/dashboards/partner-users-dashboard/partner-users-dashboard'
          ).then(m => m.PartnerUserDashboard),

        title: 'Partner User Dashboard | Operate360'
      },


      {
        path: 'team-management',
        canActivate: [partnerManagementGuard],
        data: { section: 'team' },
        loadComponent: () => import('./features/dashboards/partners-dashboard/partners-dashboard').then(m => m.PartnersDashboard),
        title: 'Partner Team Management | Operate360'
      },
      {
        path: 'client-management',
        canActivate: [partnerManagementGuard],
        data: { section: 'organizations' },
        loadComponent: () => import('./features/dashboards/partners-dashboard/partners-dashboard').then(m => m.PartnersDashboard),
        title: 'Partner Client Management | Operate360'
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


          // New automation engines (browser preview; existing permission guard).
          {
            path: 'rule-engine',
            canActivate: [engineAccessGuard],
            data: { engine: 'rule_engine', permission: 'view' },
            loadComponent: () => import('./features/partners/engines/rule-engine/rule-studio').then(m => m.RuleStudio),
            title: 'Rule & Expression Engine | Operate360'
          },
          {
            path: 'workflow-designer',
            canActivate: [engineAccessGuard],
            data: { engine: 'workflow_designer', permission: 'view' },
            loadComponent: () => import('./features/partners/engines/workflow-engine/workflow-studio').then(m => m.WorkflowStudio),
            title: 'Workflow Designer | Operate360'
          },

          // Persistent View Builder engine.
          {
            path: 'view-builder',
            canActivate: [engineAccessGuard],
            data: { engine: 'view_builder', permission: 'view' },
            loadComponent: () => import('./features/partners/engines/view-builder-engine/view-builder-studio').then(m => m.ViewBuilderStudio),
            title: 'View Builder | Operate360'
          },

          // ==================================
          // DYNAMIC FORM BUILDER DASHBOARD
          // ==================================

          {
            path: 'form-builder',

            canActivate: [engineAccessGuard],

            loadComponent: () =>
              import(
                './features/partners/engines/form-builder-dashboard/form-builder-dashboard'
              ).then(m => m.FormBuilderDashboard),

            title: 'Form Builder Dashboard | Operate360'
          },


          // CREATE FORM

          {
            path: 'form-builder/create',

            canActivate: [engineAccessGuard],
            canDeactivate: [(component: {canLeave(): boolean}) => component.canLeave()],

            data: {
              permission: 'create'
            },

            loadComponent: () =>
              import(
                './features/partners/engines/form-builder/form-builder'
              ).then(m => m.FormBuilder),

            title: 'Create Form | Operate360'
          },


          // EDIT FORM

          {
            path: 'form-builder/edit/:id',

            canActivate: [engineAccessGuard],
            canDeactivate: [(component: {canLeave(): boolean}) => component.canLeave()],

            data: {
              permission: 'edit'
            },

            loadComponent: () =>
              import(
                './features/partners/engines/form-builder/form-builder'
              ).then(m => m.FormBuilder),

            title: 'Edit Form | Operate360'
          },


          // ==================================
          // DATA MODEL ENGINE
          // ==================================


          // DATA MODEL DASHBOARD

          {
            path: 'data-model-designer',

            canActivate: [engineAccessGuard],

            data: {
              engine: 'data_model_designer',
              permission: 'view'
            },

            loadComponent: () =>
              import(
                './features/partners/engines/data-model-engine/data-model-dashboard/data-model-dashboard'
              ).then(m => m.DataModelDashboard),

            title: 'Data Model Dashboard | Operate360'
          },


          // CREATE DATA MODEL

          {
            path: 'data-model-designer/create',

            canActivate: [engineAccessGuard],

            data: {
              engine: 'data_model_designer',
              permission: 'create'
            },

            loadComponent: () =>
              import(
                './features/partners/engines/data-model-engine/data-model-designer/data-model-designer'
              ).then(m => m.DataModelDesigner),

            title: 'Create Data Model | Operate360'
          },


          // EDIT DATA MODEL

          {
            path: 'data-model-designer/edit/:id',

            canActivate: [engineAccessGuard],

            data: {
              engine: 'data_model_designer',
              permission: 'view'
            },

            loadComponent: () =>
              import(
                './features/partners/engines/data-model-engine/data-model-designer/data-model-designer'
              ).then(m => m.DataModelDesigner),

            title: 'Edit Data Model | Operate360'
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
