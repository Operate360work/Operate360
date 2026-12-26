import { Injectable, inject } from '@angular/core';

import {
  HttpClient,
  HttpErrorResponse
} from '@angular/common/http';

import {
  Observable,
  firstValueFrom,
  switchMap,
  timeout
} from 'rxjs';


// ==========================================
// CENTRALIZED API SERVICE
// ==========================================

@Injectable({
  providedIn: 'root'
})
export class ApiService {

  private readonly http = inject(HttpClient);

  private readonly baseUrl = '/api/v1';
  private engineClient: string | null = null;

  setEngineClient(clientId: string | null): void { this.engineClient = clientId; }

  private engineOptions(endpoint: string): {headers?: Record<string,string>} {
    // Capture the selected client at request creation, before async CSRF initialization.
    if (this.engineClient && /^\/?partner\/(forms|data-models)\//.test(endpoint)) {
      return {headers: {'X-UBOS-Client': this.engineClient}};
    }
    return {};
  }


  // ==========================================
  // BUILD API URL
  // ==========================================

  private buildUrl(endpoint: string): string {

    return `${this.baseUrl}/${endpoint.replace(/^\/+/, '')}`;

  }


  // ==========================================
  // CSRF INITIALIZATION
  // ==========================================

  private csrf(): Observable<unknown> {

    return this.http.get<unknown>(
      this.buildUrl('/auth/csrf/')
    );

  }


  // ==========================================
  // EXECUTE MUTATION WITH CSRF
  // ==========================================

  private executeMutation<T>(
    request: () => Observable<T>
  ): Promise<T> {

    return firstValueFrom(

      this.csrf().pipe(

        switchMap(() => request())

      )

    );

  }


  // ==========================================
  // GET REQUEST
  // ==========================================

  get<T>(endpoint: string, timeoutMs = 0): Promise<T> {

    const request = this.http.get<T>(this.buildUrl(endpoint), this.engineOptions(endpoint));
    return firstValueFrom(timeoutMs > 0 ? request.pipe(timeout(timeoutMs)) : request);

  }


  // ==========================================
  // POST REQUEST
  // ==========================================

  post<T = unknown>(
    endpoint: string,
    data: unknown
  ): Promise<T> {

    const options = this.engineOptions(endpoint);
    return this.executeMutation<T>(() =>

      this.http.post<T>(
        this.buildUrl(endpoint),
        data, options
      )

    );

  }


  // ==========================================
  // PUT REQUEST
  // ==========================================

  put<T = unknown>(
    endpoint: string,
    data: unknown
  ): Promise<T> {

    const options = this.engineOptions(endpoint);
    return this.executeMutation<T>(() =>

      this.http.put<T>(
        this.buildUrl(endpoint),
        data, options
      )

    );

  }


  // ==========================================
  // PATCH REQUEST
  // ==========================================

  patch<T = unknown>(
    endpoint: string,
    data: unknown
  ): Promise<T> {

    const options = this.engineOptions(endpoint);
    return this.executeMutation<T>(() =>

      this.http.patch<T>(
        this.buildUrl(endpoint),
        data, options
      )

    );

  }


  // ==========================================
  // DELETE REQUEST
  // ==========================================

  delete<T = void>(
    endpoint: string
  ): Promise<T> {

    const options = this.engineOptions(endpoint);
    return this.executeMutation<T>(() =>

      this.http.delete<T>(
        this.buildUrl(endpoint), options
      )

    );

  }


  // ==========================================
  // CENTRALIZED ERROR HANDLING
  // ==========================================

  getErrorMessage(
    error: unknown,

    fallback = 'Something went wrong. Please try again.'
  ): string {

    if (!(error instanceof HttpErrorResponse)) {

      return fallback;

    }


    if (error.status === 0) {

      return 'Unable to connect to the UBOS server.';

    }


    if (error.status === 429) {

      return 'Too many requests. Please try again later.';

    }


    const body = error.error;


    if (body && typeof body === 'object') {

      if (typeof body.detail === 'string') {

        return body.detail;

      }


      const messages = Object.entries(body)

        .flatMap(([field, value]) => {

          if (Array.isArray(value)) {

            return value.map(
              message => `${field}: ${message}`
            );

          }

          if (typeof value === 'string') {

            return [`${field}: ${value}`];

          }

          return [];

        });


      if (messages.length) {

        return messages.join(' ');

      }

    }


    return fallback;

  }

}