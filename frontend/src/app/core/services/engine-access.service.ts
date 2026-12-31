
import {
  Injectable,
  inject,
  signal,
  computed
} from '@angular/core';

import { ApiService } from './api.service';

import { AuthService } from './auth.service';


// ==========================================
// ENGINE ACCESS MODEL
// ==========================================

export type EngineAccess = Record<string, string[]>;


// ==========================================
// AVAILABLE ENGINE CODES
// ==========================================

export const ENGINE_CODES = [

  'form_builder',

  'application_builder',

  'dashboard_builder',

  'report_builder',

  'workflow_designer',

  'rule_engine',

  'data_model_designer',

  'view_builder',

  'access_management'

];


export const PARTNER_ENGINE_CATALOG = [
  {code:'form_builder', name:'Form Builder', implemented:true, route:'/partner/engines/form-builder'},
  {code:'data_model_designer', name:'Data Model Engine', implemented:true, route:'/partner/engines/data-model-designer'},
  {code:'view_builder', name:'View Builder', implemented:true, route:'/partner/engines/view-builder'},
  {code:'application_builder', name:'Application Builder', implemented:false, route:''},
  {code:'dashboard_builder', name:'Dashboard Builder', implemented:false, route:''},
  {code:'report_builder', name:'Report Builder', implemented:false, route:''},
  {code:'workflow_designer', name:'Workflow Designer', implemented:true, route:'/partner/engines/workflow-designer'},
  {code:'rule_engine', name:'Rule Engine', implemented:true, route:'/partner/engines/rule-engine'},
  {code:'access_management', name:'Access Management', implemented:false, route:''}
] as const;


// ==========================================
// ENGINE ACCESS SERVICE
// ==========================================

@Injectable({
  providedIn: 'root'
})
export class EngineAccessService {

  private readonly api = inject(ApiService);

  private readonly auth = inject(AuthService);


  // ==========================================
  // CENTRALIZED ENGINE ACCESS STATE
  // ==========================================

  private readonly accessState = signal<{

    session: AuthSessionReference;

    access: EngineAccess;

  } | null>(null);


  // ==========================================
  // PENDING REQUEST STATE
  // ==========================================

  private pendingRequest: {

    session: AuthSessionReference;

    promise: Promise<EngineAccess>;

  } | null = null;


  private cacheVersion = 0;


  // ==========================================
  // PUBLIC READONLY SIGNALS
  // ==========================================

  readonly engineAccess = computed<EngineAccess | null>(() => {

    const cached = this.accessState();

    const session = this.auth.session();

    if (

      !session?.authenticated ||

      session.scope !== 'partner' ||

      !cached ||

      cached.session !== session

    ) {

      return null;

    }

    return cached.access;

  });


  readonly accessLoaded = computed(() =>

    this.engineAccess() !== null

  );


  readonly availableEngines = computed(() =>

    Object.keys(this.engineAccess() ?? {})

  );


  // ==========================================
  // INVALIDATE ENGINE ACCESS CACHE
  // ==========================================

  invalidateAccess(): void {

    this.cacheVersion++;

    this.accessState.set(null);

    this.pendingRequest = null;

  }


  // ==========================================
  // GET CURRENT PARTNER ENGINE ACCESS
  //
  // 1. Verify current authentication context.
  // 2. Return cached permissions if available.
  // 3. Reuse an existing pending request.
  // 4. Fetch from backend when necessary.
  // ==========================================

  async mine(

    forceRefresh = false

  ): Promise<EngineAccess> {

    const session = await this.auth.getSession();


    // ========================================
    // VERIFY PARTNER CONTEXT
    // ========================================

    if (

      !session.authenticated ||

      session.scope !== 'partner' ||

      (!session.partnerId && session.organization?.status !== 'Active')

    ) {

      this.invalidateAccess();

      throw new Error(
        'An active partner session is required.'
      );

    }


    if (this.auth.session() !== session) {

      throw new Error(
        'Authentication context has changed.'
      );

    }


    // ========================================
    // RETURN EXISTING CACHED ACCESS
    // ========================================

    const cached = this.accessState();

    if (

      !forceRefresh &&

      cached?.session === session

    ) {

      return cached.access;

    }


    // ========================================
    // REUSE PENDING REQUEST
    // ========================================

    if (

      this.pendingRequest?.session === session

    ) {

      return this.pendingRequest.promise;

    }


    // ========================================
    // PREPARE NEW REQUEST
    // ========================================

    this.invalidateAccess();

    const version = this.cacheVersion;


    // ========================================
    // FETCH PARTNER ENGINE ACCESS
    // ========================================

    const request: Promise<EngineAccess> = this.api

      .get<EngineAccess>('/partner/engines/')

      .then(access => {

        // Prevent old requests from restoring permissions
        // after logout or authentication context changes.

        if (

          version !== this.cacheVersion ||

          this.auth.session() !== session

        ) {

          throw new Error(
            'Engine access context has changed.'
          );

        }


        this.accessState.set({

          session,

          access

        });


        return access;

      })

      .finally(() => {

        // Only clear the request that actually finished.

        if (

          this.pendingRequest?.promise === request

        ) {

          this.pendingRequest = null;

        }

      });


    this.pendingRequest = {

      session,

      promise: request

    };


    return request;

  }


  // ==========================================
  // FORCE ENGINE ACCESS REFRESH
  // ==========================================

  refreshAccess(): Promise<EngineAccess> {

    return this.mine(true);

  }


  // ==========================================
  // CHECK ENGINE ACCESS
  // ==========================================

  hasEngine(

    engineCode: string

  ): boolean {

    const access = this.engineAccess();

    return access !== null &&

      Object.prototype.hasOwnProperty.call(

        access,

        engineCode

      );

  }


  // ==========================================
  // GET ENGINE PERMISSIONS
  // ==========================================

  getEnginePermissions(

    engineCode: string

  ): string[] {

    return [

      ...(this.engineAccess()?.[engineCode] ?? [])

    ];

  }


  // ==========================================
  // CHECK SPECIFIC ENGINE PERMISSION
  // ==========================================

  hasPermission(

    engineCode: string,

    permission: string

  ): boolean {

    return this.getEnginePermissions(

      engineCode

    ).includes(permission);

  }


  // ==========================================
  // GET USER ENGINE ACCESS
  //
  // Administrative operation.
  // Always retrieve fresh permissions.
  // ==========================================

  get(

    user: string,

    org: string

  ): Promise<EngineAccess> {

    return this.api.get<EngineAccess>(

      `/admin/users/${user}/engine-access/${org}/`

    );

  }


  // ==========================================
  // SAVE USER ENGINE ACCESS
  // ==========================================

  async save(

    user: string,

    org: string,

    access: EngineAccess

  ): Promise<EngineAccess> {

    const response = await this.api.put<EngineAccess>(

      `/admin/users/${user}/engine-access/${org}/`,

      access

    );


    // Invalidate existing permissions after a successful
    // administrative update in this application instance.

    this.invalidateAccess();


    return response;

  }

}


// ==========================================
// AUTHENTICATION SESSION REFERENCE
// ==========================================

type AuthSessionReference = NonNullable<

  ReturnType<AuthService['session']>

>;
