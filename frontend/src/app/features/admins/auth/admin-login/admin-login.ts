import {
  Component,
  computed,
  inject,
  signal
} from '@angular/core';

import {
  FormBuilder,
  ReactiveFormsModule,
  Validators
} from '@angular/forms';

import { Router } from '@angular/router';

import { AuthService } from '../../../../core/services/auth.service';

import type { AdminLoginRequest } from '../../../../core/services/auth.service';


// ==========================================
// LOGIN PORTAL TYPES
// ==========================================

type LoginPortal =
  | 'admin'
  | 'partner';


// ==========================================
// PORTAL CONFIGURATION
// ==========================================

interface PortalConfiguration {

  id: LoginPortal;

  tabLabel: string;

  title: string;

  description: string;

  badge: string;

  brandingHeading: string;

  brandingHighlight: string;

  brandingDescription: string;

  emailLabel: string;

  emailPlaceholder: string;

  submitLabel: string;

  accessNotice: string;

}


// ==========================================
// COMPONENT
// ==========================================

@Component({

  selector: 'app-admin-login',

  imports: [ReactiveFormsModule],

  templateUrl: './admin-login.html',

  styleUrl: './admin-login.css'

})
export class AdminLogin {


  // ========================================
  // DEPENDENCY INJECTION
  // ========================================

  private readonly fb = inject(FormBuilder);

  private readonly router = inject(Router);

  private readonly auth = inject(AuthService);


  // ========================================
  // LOGIN PORTAL CONFIGURATION
  // ========================================

  readonly portals: readonly PortalConfiguration[] = [


    // ======================================
    // PLATFORM ADMINISTRATOR PORTAL
    // ======================================

    {

      id: 'admin',

      tabLabel: 'Platform Admin',

      title: 'Administrator login',

      description:
        'Sign in to manage the Operate360 platform.',

      badge:
        'Platform administration',

      brandingHeading:
        'Manage your platform',

      brandingHighlight:
        'with confidence.',

      brandingDescription:
        'Manage implementation partners, registered customers, ' +
        'platform licenses, users and system operations ' +
        'from a centralized administration portal.',

      emailLabel:
        'Admin email address',

      emailPlaceholder:
        'admin@operate360.com',

      submitLabel:
        'Sign in to admin portal',

      accessNotice:
        'Restricted to authorized Operate360 platform administrators.'

    },


    // ======================================
    // IMPLEMENTATION PARTNER PORTAL
    // ======================================

    {

      id: 'partner',

      tabLabel: 'Partner Login',

      title: 'Partner login',

      description:
        'Manage and configure your customer solutions.',

      badge:
        'Implementation partner',

      brandingHeading:
        'Build better solutions',

      brandingHighlight:
        'for your customers.',

      brandingDescription:
        'Manage customer implementations, configure enterprise ' +
        'applications and deliver tailored business solutions ' +
        'using the Operate360 low-code platform.',

      emailLabel:
        'Organizational email address',

      emailPlaceholder:
        'consultant@company.com',

      submitLabel:
        'Sign in to partner portal',

      accessNotice:
        'For licensed implementation partners and their authorized ' +
        'consultants. Sign in using your company-provided email address.'

    }

  ];


  // ========================================
  // DASHBOARD ROUTES
  // ========================================

  private readonly dashboardRoutes: Record<LoginPortal, string> = {

    admin: '/admin/dashboard',

    partner: '/partner/dashboard'

  };


  // ========================================
  // ACTIVE LOGIN PORTAL
  // ========================================

  readonly activePortal = signal<LoginPortal>('admin');


  // ========================================
  // ACTIVE PORTAL INDEX
  // ========================================

  readonly activeIndex = computed(() => {

    return this.portals.findIndex(

      portal => portal.id === this.activePortal()

    );

  });


  // ========================================
  // ACTIVE PORTAL DETAILS
  // ========================================

  readonly activePortalDetails = computed(() => {

    return this.portals[this.activeIndex()]!;

  });


  // ========================================
  // UI STATES
  // ========================================

  readonly showPassword = signal(false);

  readonly submitted = signal(false);

  readonly isLoggingIn = signal(false);

  readonly isLoading = this.isLoggingIn.asReadonly();

  readonly loginError = signal('');


  // ========================================
  // LOGIN FORM FACTORY
  // ========================================

  private createLoginForm() {

    return this.fb.nonNullable.group({

      email: [

        '',

        [

          Validators.required,

          Validators.email

        ]

      ],

      password: [

        '',

        [

          Validators.required,

          Validators.minLength(8)

        ]

      ],

      rememberMe: [false]

    });

  }


  // ========================================
  // PLATFORM ADMINISTRATOR LOGIN FORM
  // ========================================

  readonly loginForm = this.createLoginForm();


  // ========================================
  // IMPLEMENTATION PARTNER LOGIN FORM
  // ========================================

  readonly partnerLoginForm = this.createLoginForm();


  // ========================================
  // LOGIN FORM MAPPING
  // ========================================

  readonly loginForms = {

    admin: this.loginForm,

    partner: this.partnerLoginForm

  };


  // ========================================
  // ACTIVE LOGIN FORM
  // ========================================

  readonly activeLoginForm = computed(() => {

    return this.loginForms[this.activePortal()];

  });


  // ========================================
  // FORM CONTROL GETTERS
  // ========================================

  get email() {

    return this.activeLoginForm().controls.email;

  }


  get password() {

    return this.activeLoginForm().controls.password;

  }


  // ========================================
  // SWITCH LOGIN PORTAL
  // ========================================

  selectPortal(portal: LoginPortal): void {


    // Prevent switching during authentication

    if (this.isLoggingIn()) {

      return;

    }


    // Prevent unnecessary state resets

    if (this.activePortal() === portal) {

      return;

    }


    // Clear credentials from previous portal

    this.loginForms[this.activePortal()].reset();


    // Reset selected portal form

    this.loginForms[portal].reset();


    // Reset validation and API error states

    this.submitted.set(false);

    this.loginError.set('');

    this.showPassword.set(false);


    // Update active portal

    this.activePortal.set(portal);

  }


  // ========================================
  // SHOW / HIDE PASSWORD
  // ========================================

  togglePassword(): void {

    this.showPassword.update(value => !value);

  }


  // ========================================
  // UNIFIED LOGIN SUBMISSION
  // ========================================

  async onSubmit(

    portal: LoginPortal = this.activePortal()

  ): Promise<void> {


    // Prevent duplicate login requests

    if (this.isLoggingIn()) {

      return;

    }


    // Prevent submissions from inactive panels

    if (portal !== this.activePortal()) {

      return;

    }


    // Retrieve the selected portal form

    const form = this.loginForms[portal];


    // Reset previous validation and API errors

    this.submitted.set(true);

    this.loginError.set('');


    // ======================================
    // VALIDATE ACTIVE LOGIN FORM
    // ======================================

    if (form.invalid) {

      form.markAllAsTouched();

      return;

    }


    // Start loading spinner

    this.isLoggingIn.set(true);


    try {


      // ====================================
      // PREPARE LOGIN REQUEST
      // ====================================

      const data = form.getRawValue();


      const credentials: AdminLoginRequest = {

        email: data.email.trim().toLowerCase(),

        password: data.password,

        rememberMe: data.rememberMe

      };


      // ====================================
      // AUTHENTICATE SELECTED PORTAL
      // ====================================

      const authenticated = await this.authenticatePortal(

        portal,

        credentials

      );


      // Stop if authentication was unsuccessful

      if (!authenticated) {

        return;

      }


      // ====================================
      // RESET SENSITIVE FORM DATA
      // ====================================

      form.reset();

      this.submitted.set(false);

      this.showPassword.set(false);


      // ====================================
      // NAVIGATE TO AUTHORIZED DASHBOARD
      // ====================================

      const navigated = await this.router.navigate([

        this.dashboardRoutes[portal]

      ]);


      // Handle unsuccessful navigation

      if (!navigated) {

        this.loginError.set(

          portal === 'admin'
            ? 'Unable to open administrator dashboard.'
            : 'Unable to open partner dashboard.'

        );

      }


    } catch (error) {


      // ====================================
      // CENTRALIZED API ERROR HANDLING
      // ====================================

      this.loginError.set(

        this.auth.getErrorMessage(

          error,

          portal === 'admin'
            ? 'Unable to complete administrator login.'
            : 'Unable to complete partner login.'

        )

      );


    } finally {


      // ====================================
      // RESTORE UI STATE
      // ====================================

      this.isLoggingIn.set(false);

    }

  }


  // ========================================
  // PORTAL AUTHENTICATION
  // ========================================

  private async authenticatePortal(

    portal: LoginPortal,

    credentials: AdminLoginRequest

  ): Promise<boolean> {


    switch (portal) {


      // ====================================
      // PLATFORM ADMINISTRATOR LOGIN
      // ====================================

      case 'admin': {


        // Authenticate using AuthService

        const session = await this.auth.adminLogin(

          credentials

        );


        // Verify successful authentication

        if (session?.authenticated !== true) {

          this.loginError.set(

            'Unable to authenticate administrator account.'

          );

          return false;

        }


        // Verify platform administrator access

        if (

          session.scope !== 'platform' ||

          session.user?.isPlatformAdmin !== true

        ) {

          this.loginError.set(

            'You are not authorized to access the administrator portal.'

          );

          return false;

        }


        return true;

      }


      // ====================================
      // IMPLEMENTATION PARTNER LOGIN
      // ====================================
      //
      // Temporary hardcoded authentication.
      //
      // Replace this block with partnerLogin()
      // from AuthService after API integration.
      //
      // ====================================

      case 'partner': {


        // Validate temporary partner credentials

        const emailMatched =

          credentials.email.trim().toLowerCase() ===

          DUMMY_PARTNER.email.toLowerCase();


        const passwordMatched =

          credentials.password === DUMMY_PARTNER.password;


        // Handle invalid partner credentials

        if (!emailMatched || !passwordMatched) {

          this.loginError.set(

            'Invalid email or password.'

          );

          return false;

        }


        // Authentication successful.
        //
        // Dashboard navigation is handled
        // by the unified onSubmit() method.

        return true;

      }


      // ====================================
      // FALLBACK
      // ====================================

      default: {

        return false;

      }

    }

  }

}


// ==========================================
// TEMPORARY PARTNER LOGIN CREDENTIALS
// DEVELOPMENT AND TESTING ONLY
//
// DELETE AFTER PARTNER API INTEGRATION
// ==========================================

const DUMMY_PARTNER = {

  email: 'rahul.sharma@infosys.com',

  password: 'Infosys@123'

};

// ==========================================
// END TEMPORARY PARTNER LOGIN CREDENTIALS
// ==========================================