import { Injectable, inject } from '@angular/core';

import { ApiService } from './api.service';

import type {
  WorkspaceDashboard
} from '../models/workspace.model';


// ==========================================
// WORKSPACE SERVICE
// ==========================================

@Injectable({
  providedIn: 'root'
})
export class WorkspaceService {

  private readonly api = inject(ApiService);

  private readonly endpoint = '/workspace';


  // ==========================================
  // GET WORKSPACE DASHBOARD
  // ==========================================

  getWorkspaceDashboard(): Promise<WorkspaceDashboard> {

    return this.api.get<WorkspaceDashboard>(

      `${this.endpoint}/dashboard/`

    );

  }

}