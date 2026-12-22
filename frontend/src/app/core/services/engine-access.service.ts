import { Injectable, inject } from '@angular/core';
import { ApiService } from './api.service';
export type EngineAccess = Record<string, string[]>;
export const ENGINE_CODES = ['form_builder','application_builder','dashboard_builder','report_builder','workflow_designer','rule_engine','data_model_designer','access_management'];
@Injectable({providedIn:'root'})
export class EngineAccessService {
 private api = inject(ApiService);
 mine() { return this.api.get<EngineAccess>('/partner/engines/'); }
 get(user:string, org:string) { return this.api.get<EngineAccess>(`/admin/users/${user}/engine-access/${org}/`); }
 save(user:string, org:string, access:EngineAccess) { return this.api.put<EngineAccess>(`/admin/users/${user}/engine-access/${org}/`,access); }
}
