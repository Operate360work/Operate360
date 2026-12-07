
import { Component, inject, signal } from '@angular/core';

import {
  FormBuilder,
  ReactiveFormsModule,
  Validators
} from '@angular/forms';

import { Router } from '@angular/router';

@Component({
  selector: 'app-admin-login',
  imports: [ReactiveFormsModule],
  templateUrl: './admin-login.html',
  styleUrl: './admin-login.css'
})
export class AdminLogin {

  // ==========================================
  // DEPENDENCIES
  // ==========================================

  private readonly fb = inject(FormBuilder);

  private readonly router = inject(Router);


  // ==========================================
  // UI STATES
  // ==========================================

  readonly showPassword = signal(false);

  readonly submitted = signal(false);

  readonly isLoggingIn = signal(false);

  readonly loginError = signal('');


  // ==========================================
  // DUMMY ADMIN CREDENTIALS
  // DEVELOPMENT ONLY
  // ==========================================

  private readonly dummyAdmin = {
    email: 'admin@operate360.com',
    password: 'Admin@123'
  };


  // ==========================================
  // REACTIVE FORM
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
  // FORM CONTROL ACCESSORS
  // ==========================================

  get email() {
    return this.loginForm.controls.email;
  }

  get password() {
    return this.loginForm.controls.password;
  }


  // ==========================================
  // TOGGLE PASSWORD VISIBILITY
  // ==========================================

  togglePassword(): void {

    this.showPassword.update(value => !value);

  }


  // ==========================================
  // ADMIN LOGIN SUBMISSION
  // ==========================================

  async onSubmit(): Promise<void> {

    if (this.isLoggingIn()) {
      return;
    }

    this.submitted.set(true);

    this.loginError.set('');


    // Validate form
    if (this.loginForm.invalid) {

      this.loginForm.markAllAsTouched();

      return;

    }


    this.isLoggingIn.set(true);


    const { email, password } =
      this.loginForm.getRawValue();


    try {

      // Simulate backend API request
      await new Promise<void>(resolve => {
        setTimeout(resolve, 700);
      });


      // Validate dummy credentials
      const isValidAdmin =
        email.trim().toLowerCase() === this.dummyAdmin.email &&
        password === this.dummyAdmin.password;


      if (!isValidAdmin) {

        this.loginError.set(
          'Invalid administrator email or password.'
        );

        return;

      }


      // Successful authentication
      const navigated = await this.router.navigate([
        '/admin/dashboard'
      ]);


      if (!navigated) {

        this.loginError.set(
          'Unable to navigate to the administrator dashboard.'
        );

        return;

      }


      // Reset form after successful login
      this.loginForm.reset();

      this.submitted.set(false);

      this.showPassword.set(false);


    } catch {

      this.loginError.set(
        'Unable to complete login. Please try again.'
      );

    } finally {

      this.isLoggingIn.set(false);

    }

  }


  // ==========================================
  // BACK TO ORGANIZATION LOGIN
  // ==========================================

  backToOrganizationLogin(): void {

    if (this.isLoggingIn()) {
      return;
    }

    this.router.navigate(['/login']);

  }

}
