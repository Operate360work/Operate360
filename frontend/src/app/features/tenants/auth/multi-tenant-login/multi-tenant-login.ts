import {
  Component,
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

import type { OrganizationLoginRequest } from '../../../../core/services/auth.service';


// ==========================================
// COMPONENT
// ==========================================

@Component({

  selector: 'app-multi-tenant-login',

  imports: [ReactiveFormsModule],

  templateUrl: './multi-tenant-login.html',

  host: { class: 'block w-full min-w-0 m-0 p-0' }

})
export class MultiTenantLogin {


  // ==========================================
  // DEPENDENCY INJECTION
  // ==========================================

  private readonly fb = inject(FormBuilder);

  private readonly router = inject(Router);

  private readonly auth = inject(AuthService);


  // ==========================================
  // UI STATES
  // ==========================================

  readonly showLoginPassword = signal(false);

  readonly isLoggingIn = signal(false);


  // ==========================================
  // LOGIN MESSAGES
  // ==========================================

  readonly loginError = signal('');

  readonly loginSuccess = signal('');


  // ==========================================
  // ORGANIZATION LOGIN FORM
  // ==========================================

  readonly loginForm = this.fb.nonNullable.group({

    workspace: [

      '',

      [

        Validators.required,

        Validators.pattern(
          /^[a-z0-9]+(?:-[a-z0-9]+)*$/
        )

      ]

    ],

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

        Validators.required

      ]

    ],

    rememberMe: [false]

  });


  // ==========================================
  // PASSWORD VISIBILITY
  // ==========================================

  toggleLoginPassword(): void {

    this.showLoginPassword.update(

      value => !value

    );

  }


  // ==========================================
  // LOGIN FIELD VALIDATION
  // ==========================================

  isLoginFieldInvalid(

    field: keyof typeof this.loginForm.controls

  ): boolean {

    const control = this.loginForm.controls[field];

    return control.invalid &&

      (control.touched || control.dirty);

  }


  // ==========================================
  // LOGIN VALIDATION ERROR MESSAGES
  // ==========================================

  getLoginError(

    field: keyof typeof this.loginForm.controls

  ): string {

    const control = this.loginForm.controls[field];


    // Required field validation

    if (control.hasError('required')) {

      return 'This field is required.';

    }


    // Email validation

    if (control.hasError('email')) {

      return 'Enter a valid email address.';

    }


    // Organization workspace validation

    if (control.hasError('pattern')) {

      return 'Use lowercase letters, numbers and hyphens.';

    }


    return '';

  }


  // ==========================================
  // ORGANIZATION LOGIN
  // ==========================================
  //
  // Allows authorized organization users to
  // access their configured business workspace.
  //
  // ==========================================

  async onLogin(): Promise<void> {


    // Prevent duplicate login requests

    if (this.isLoggingIn()) {

      return;

    }


    // Clear previous login messages

    this.clearMessages();


    // Validate login form

    if (this.loginForm.invalid) {

      this.loginForm.markAllAsTouched();

      return;

    }


    // Start loading state

    this.isLoggingIn.set(true);


    try {


      // ======================================
      // PREPARE LOGIN REQUEST
      // ======================================

      const data = this.loginForm.getRawValue();


      const credentials: OrganizationLoginRequest = {

        workspace: data.workspace.trim(),

        email: data.email.trim().toLowerCase(),

        password: data.password,

        rememberMe: data.rememberMe

      };


      // ======================================
      // AUTHENTICATE ORGANIZATION USER
      // ======================================

      const session = await this.auth.organizationLogin(

        credentials

      );


      // ======================================
      // VERIFY SUCCESSFUL AUTHENTICATION
      // ======================================

      if (session?.authenticated !== true) {

        this.loginError.set(

          'Unable to authenticate organization account.'

        );

        return;

      }


      // ======================================
      // VERIFY ORGANIZATION ACCESS
      // ======================================

      if (

        session.scope !== 'organization' ||

        !session.organization ||

        !session.user

      ) {

        this.loginError.set(

          'You are not authorized to access the organization workspace.'

        );

        return;

      }


      // ======================================
      // VERIFY AUTHENTICATED WORKSPACE
      // ======================================

      if (

        session.organization.workspace !==
        credentials.workspace

      ) {

        this.loginError.set(

          'The authenticated workspace does not match the requested workspace.'

        );

        return;

      }


      // ======================================
      // SET SUCCESSFUL LOGIN MESSAGE
      // ======================================

      this.loginSuccess.set(

        'Login successful.'

      );


      // ======================================
      // NAVIGATE TO ORGANIZATION DASHBOARD
      // ======================================

      const navigated = await this.router.navigate([

        '/workspace/dashboard'

      ]);


      // Handle unsuccessful navigation

      if (!navigated) {

        this.loginSuccess.set('');

        this.loginError.set(

          'Unable to open organization dashboard.'

        );

        return;

      }


      // ======================================
      // RESET SENSITIVE FORM DATA
      // ======================================

      this.loginForm.reset();

      this.showLoginPassword.set(false);


    } catch (error) {


      // ======================================
      // CENTRALIZED API ERROR HANDLING
      // ======================================

      this.loginSuccess.set('');

      this.loginError.set(

        this.auth.getErrorMessage(

          error,

          'Unable to complete organization login.'

        )

      );


    } finally {


      // ======================================
      // RESTORE UI STATE
      // ======================================

      this.isLoggingIn.set(false);

    }

  }


  // ==========================================
  // FORGOT PASSWORD
  // ==========================================

  forgotPassword(): void {

    this.clearMessages();

    this.loginError.set(

      'Contact your administrator to reset your password.'

    );

  }


  // ==========================================
  // COMMON MESSAGE HELPERS
  // ==========================================

  private clearMessages(): void {

    this.loginError.set('');

    this.loginSuccess.set('');

  }

}