import {
  Component,
  inject,
  OnInit,
  signal
} from '@angular/core';

import { Router } from '@angular/router';


// ==========================================
// SERVICE IMPORTS
// ==========================================

import {
  AuthService
} from '../../../core/services/auth.service';

import {
  ApiService
} from '../../../core/services/api.service';

import {
  WorkspaceService
} from '../../../core/services/workspace.service';


// ==========================================
// MODEL IMPORTS
// ==========================================

import type {
  WorkspaceDashboard
} from '../../../core/models/workspace.model';


// ==========================================
// COMPONENT
// ==========================================

@Component({

  selector: 'app-workspace-dashboard',

  standalone: true,

  template: `

    <div class="min-h-screen bg-slate-100">

      <header
        class="flex items-center justify-between
               border-b border-slate-200
               bg-white px-8 py-5"
      >

        <div>

          <h1 class="text-xl font-bold text-slate-900">
            Operate360
          </h1>

          <p class="text-xs text-slate-500">
            Universal Business Operating System
          </p>

        </div>

        <button
          type="button"
          (click)="logout()"
          class="rounded-lg bg-slate-900
                 px-4 py-2 text-sm text-white"
        >
          Logout
        </button>

      </header>

      <main class="mx-auto max-w-7xl p-8">

        @if (loading()) {

          <p class="text-slate-500">
            Loading workspace...
          </p>

        }

        @if (error()) {

          <p
            class="mb-4 rounded-lg
                   bg-red-50 p-4 text-red-700"
          >
            {{ error() }}
          </p>

        }

        @if (dashboard(); as data) {

          <h2 class="text-2xl font-bold text-slate-900">

            Welcome, {{ data.fullName }}

          </h2>

          <p class="mt-2 text-slate-500">

            {{ data.organizationName }} Workspace

          </p>

          <div class="mt-8 grid gap-5 md:grid-cols-3">

            <div
              class="rounded-xl border
                     border-slate-200 bg-white p-6"
            >

              <p class="text-sm text-slate-500">
                Organization
              </p>

              <h3 class="mt-2 text-xl font-semibold">

                {{ data.organizationName }}

              </h3>

            </div>

            <div
              class="rounded-xl border
                     border-slate-200 bg-white p-6"
            >

              <p class="text-sm text-slate-500">
                Active users
              </p>

              <h3 class="mt-2 text-xl font-semibold">

                {{ data.totalUsers }}

              </h3>

            </div>

            <div
              class="rounded-xl border
                     border-slate-200 bg-white p-6"
            >

              <p class="text-sm text-slate-500">
                Your role
              </p>

              <h3 class="mt-2 text-xl font-semibold">

                {{ data.role }}

              </h3>

            </div>

          </div>

          <div
            class="mt-8 rounded-xl border
                   border-slate-200 bg-white p-6"
          >

            <h3 class="font-semibold">
              Workspace information
            </h3>

            <div class="mt-4 space-y-3 text-sm">

              <p>Workspace: {{ data.workspace }}</p>

              <p>Email: {{ data.email }}</p>

              <p>Status: {{ data.status }}</p>

              <p>Organization ID: {{ data.organizationId }}</p>

            </div>

          </div>

        }

      </main>

    </div>

  `

})
export class WorkspaceDashboardComponent implements OnInit {


  // ==========================================
  // DEPENDENCY INJECTION
  // ==========================================

  private readonly auth = inject(AuthService);

  private readonly api = inject(ApiService);

  private readonly workspaceService =
    inject(WorkspaceService);

  private readonly router = inject(Router);


  // ==========================================
  // WORKSPACE DASHBOARD DATA
  // ==========================================

  readonly dashboard =
    signal<WorkspaceDashboard | null>(null);


  // ==========================================
  // LOADING AND ERROR STATES
  // ==========================================

  readonly loading = signal(true);

  readonly error = signal('');


  // ==========================================
  // COMPONENT INITIALIZATION
  // ==========================================

  async ngOnInit(): Promise<void> {

    await this.loadDashboard();

  }


  // ==========================================
  // LOAD WORKSPACE DASHBOARD
  // ==========================================

  async loadDashboard(): Promise<void> {

    this.loading.set(true);

    this.error.set('');

    this.dashboard.set(null);


    try {


      // Fetch dashboard using WorkspaceService

      const data =

        await this.workspaceService.getWorkspaceDashboard();


      // Update dashboard state

      this.dashboard.set(data);


    } catch (error) {


      // Centralized API error handling

      this.error.set(

        this.api.getErrorMessage(

          error,

          'Unable to load workspace dashboard.'

        )

      );


    } finally {


      // Restore loading state

      this.loading.set(false);

    }

  }


  // ==========================================
  // LOGOUT
  // ==========================================

  async logout(): Promise<void> {

    this.error.set('');


    try {


      // Logout using AuthService

      await this.auth.logout();


      // Redirect to organization login

      const navigated = await this.router.navigate([

        '/login'

      ]);


      // Handle unsuccessful navigation

      if (!navigated) {

        this.error.set(

          'Unable to open the login page.'

        );

      }


    } catch (error) {


      // Centralized API error handling

      this.error.set(

        this.api.getErrorMessage(

          error,

          'Unable to log out.'

        )

      );

    }

  }

}