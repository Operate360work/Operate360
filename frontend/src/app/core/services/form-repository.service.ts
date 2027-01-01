import { Injectable, inject } from '@angular/core';
import { ApiService } from './api.service';
import type { FormSchema } from '../models/dynamic-form-schema.model';

export type FormLifecycle = 'draft' | 'published' | 'published_with_changes' | 'unpublished' | 'archived';
export interface FormRecord {
  id: string;
  schema: FormSchema;
  updatedAt: string;
  status: 'draft' | 'published'; // legacy API field
  lifecycleStatus: FormLifecycle;
  isPublished: boolean;
  isArchived: boolean;
  version: number;
}
export interface FormVersionRecord {
  id: string;
  version: number;
  publishedAt: string | null;
  publishedBy: string | null;
}
export interface FormVersionDetail extends FormVersionRecord { schema: FormSchema; }

@Injectable({providedIn: 'root'})
export class FormRepositoryService {
  private api = inject(ApiService);
  list() { return this.api.get<FormRecord[]>('/partner/forms/'); }
  get(id: string) { return this.api.get<FormRecord>(`/partner/forms/${id}/`); }
  save(id: string, schema: FormSchema, expectedUpdatedAt?: string) {
    const body = expectedUpdatedAt === undefined ? {schema} : {schema, expectedUpdatedAt};
    return id ? this.api.patch<FormRecord>(`/partner/forms/${id}/`, body) : this.api.post<FormRecord>('/partner/forms/', {schema});
  }
  remove(id: string) { return this.api.delete(`/partner/forms/${id}/`); }
  publish(id: string) { return this.api.post<FormRecord>(`/partner/forms/${id}/publish/`, {}); }
  unpublish(id: string) { return this.api.post<FormRecord>(`/partner/forms/${id}/unpublish/`, {}); }
  archive(id: string) { return this.api.post<FormRecord>(`/partner/forms/${id}/archive/`, {}); }
  restore(id: string) { return this.api.post<FormRecord>(`/partner/forms/${id}/restore/`, {}); }
  versions(id: string) { return this.api.get<FormVersionRecord[]>(`/partner/forms/${id}/versions/`); }
  version(id: string, version: number) { return this.api.get<FormVersionDetail>(`/partner/forms/${id}/versions/${version}/`); }
  validate(schema: FormSchema) { return this.api.post<{valid: boolean}>('/partner/forms/validate/', {schema}); }
  errorMessage(error: unknown, fallback: string) { return this.api.getErrorMessage(error, fallback); }
}
