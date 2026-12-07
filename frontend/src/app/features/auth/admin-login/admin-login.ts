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

  private readonly fb = inject(FormBuilder);

  private readonly router = inject(Router);

  private readonly auth = inject(AuthService);


  // UI states

  readonly showPassword = signal(false);

  readonly submitted = signal(false);

  readonly isLoggingIn = signal(false);

  readonly loginError = signal('');


  // Login form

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


  get email() {

    return this.loginForm.controls.email;

  }


  get password() {

    return this.loginForm.controls.password;

  }


  togglePassword(): void {

    this.showPassword.update(value => !value);

  }


  // Administrator login

  async onSubmit(): Promise<void> {

    if (this.isLoggingIn()) {

      return;

    }

    this.submitted.set(true);

    this.loginError.set('');

    if (this.loginForm.invalid) {

      this.loginForm.markAllAsTouched();

      return;

    }

    this.isLoggingIn.set(true);

    const data = this.loginForm.getRawValue();

    try {

      await this.auth.adminLogin({

        email: data.email.trim().toLowerCase(),

        password: data.password,

        rememberMe: data.rememberMe

      });

      const navigated = await this.router.navigate([

        '/admin/dashboard'

      ]);

      if (!navigated) {

        this.loginError.set(

          'Unable to open administrator dashboard.'

        );

        return;

      }

      this.loginForm.reset();

      this.submitted.set(false);

      this.showPassword.set(false);

    } catch (error) {

      this.loginError.set(

        this.auth.getErrorMessage(

          error,

          'Unable to complete administrator login.'

        )

      );

    } finally {

      this.isLoggingIn.set(false);

    }

  }


  // Return to organization login

  backToOrganizationLogin(): void {

    if (this.isLoggingIn()) {

      return;

    }

    this.router.navigate(['/login']);

  }

}