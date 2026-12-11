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

import {
  AuthService
} from '../../../core/services/auth.service';


@Component({

  selector: 'app-admin-login',

  imports: [ReactiveFormsModule],

  templateUrl: './admin-login.html',

  styleUrl: './admin-login.css'

})
export class AdminLogin {

  // ==========================================
  // DEPENDENCY INJECTION
  // ==========================================

  private readonly fb = inject(FormBuilder);

  private readonly router = inject(Router);

  private readonly auth = inject(AuthService);


  // ==========================================
  // UI STATES
  // ==========================================

  readonly showPassword = signal(false);

  readonly submitted = signal(false);

  readonly isLoggingIn = signal(false);

  readonly isLoading = this.isLoggingIn.asReadonly();

  readonly loginError = signal('');


  // ==========================================
  // LOGIN FORM
  // ==========================================

  readonly loginForm = this.fb.nonNullable.group({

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


  // ==========================================
  // FORM CONTROL GETTERS
  // ==========================================

  get email() {

    return this.loginForm.controls.email;

  }


  get password() {

    return this.loginForm.controls.password;

  }


  // ==========================================
  // SHOW / HIDE PASSWORD
  // ==========================================

  togglePassword(): void {

    this.showPassword.update(value => !value);

  }


  // ==========================================
  // ADMINISTRATOR LOGIN
  // ==========================================

  async onSubmit(): Promise<void> {

    // Prevent duplicate login requests

    if (this.isLoggingIn()) {

      return;

    }


    // Reset previous validation and API error state

    this.submitted.set(true);

    this.loginError.set('');


    // Validate login form

    if (this.loginForm.invalid) {

      this.loginForm.markAllAsTouched();

      return;

    }


    // Start loading spinner and disable submit button

    this.isLoggingIn.set(true);


    try {

      // Get login form values

      const data = this.loginForm.getRawValue();


      // Send administrator login request

      await this.auth.adminLogin({

        email: data.email.trim().toLowerCase(),

        password: data.password,

        rememberMe: data.rememberMe

      });


      // Navigate to administrator dashboard

      const navigated = await this.router.navigate([

        '/admin/dashboard'

      ]);


      // Handle unsuccessful navigation

      if (!navigated) {

        this.loginError.set(

          'Unable to open administrator dashboard.'

        );

        return;

      }


      // Reset login form after successful authentication

      this.loginForm.reset();

      this.submitted.set(false);

      this.showPassword.set(false);


    } catch (error) {

      // Handle authentication or navigation errors

      this.loginError.set(

        this.auth.getErrorMessage(

          error,

          'Unable to complete administrator login.'

        )

      );


    } finally {

      // Stop spinner and restore submit button
      // Executes on both success and failure

      this.isLoggingIn.set(false);

    }

  }


  // ==========================================
  // RETURN TO ORGANIZATION LOGIN
  // ==========================================

  backToOrganizationLogin(): void {

    // Prevent navigation during login

    if (this.isLoggingIn()) {

      return;

    }

    this.router.navigate(['/login']);

  }

}