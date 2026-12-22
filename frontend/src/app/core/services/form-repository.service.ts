import { Injectable, inject } from '@angular/core';
import { ApiService } from './api.service';
import type { FormSchema } from '../models/dynamic-form-schema.model';
export interface FormRecord { id:string; schema:FormSchema; updatedAt:string; status:'draft'|'published'; version:number; }
@Injectable({providedIn:'root'})
export class FormRepositoryService {
 private api=inject(ApiService);
 list(){return this.api.get<FormRecord[]>('/partner/forms/');}
 get(id:string){return this.api.get<FormRecord>(`/partner/forms/${id}/`);}
 save(id:string,schema:FormSchema){return id?this.api.patch<FormRecord>(`/partner/forms/${id}/`,{schema}):this.api.post<FormRecord>('/partner/forms/',{schema});}
 remove(id:string){return this.api.delete(`/partner/forms/${id}/`);}
 publish(id:string){return this.api.post<FormRecord>(`/partner/forms/${id}/publish/`,{});}
}
