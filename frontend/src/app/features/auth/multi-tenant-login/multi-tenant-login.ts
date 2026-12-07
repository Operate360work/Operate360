
import { Component, inject, signal } from '@angular/core';

import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators
} from '@angular/forms';

import { Router } from '@angular/router';


// ==============================================
// CUSTOM VALIDATORS
// ==============================================

function passwordMatchValidator(
  control: AbstractControl
): ValidationErrors | null {

  const password = control.get('password')?.value;

  const confirmPassword = control.get('confirmPassword')?.value;

  if (!password || !confirmPassword) {
    return null;
  }

  return password === confirmPassword
    ? null
    : { passwordMismatch: true };

}


function whitespaceValidator(
  control: AbstractControl
): ValidationErrors | null {

  const value = control.value;

  return typeof value === 'string' && !value.trim()
    ? { whitespace: true }
    : null;

}


// ==============================================
// TEMPORARY DUMMY ACCOUNT MODEL
// ==============================================

interface TenantAccount {
  organizationName: string;
  workspace: string;
  fullName: string;
  email: string;
  password: string;
}


// ==============================================
// COMPONENT
// ==============================================

@Component({
  selector: 'app-multi-tenant-login',
  imports: [ReactiveFormsModule],
  templateUrl: './multi-tenant-login.html',
  styleUrl: './multi-tenant-login.css'
})
export class MultiTenantLogin {

  // ============================================
  // DEPENDENCIES
  // ============================================

  private readonly fb = inject(FormBuilder);

  private readonly router = inject(Router);


  // ============================================
  // UI STATE
  // ============================================

  readonly showRegistration = signal(false);

  readonly showLoginPassword = signal(false);

  readonly showRegistrationPassword = signal(false);

  readonly showConfirmPassword = signal(false);

  readonly isLoggingIn = signal(false);

  readonly isRegistering = signal(false);


  // ============================================
  // FORM MESSAGES
  // ============================================

  readonly loginError = signal('');

  readonly loginSuccess = signal('');

  readonly registrationError = signal('');


  // ============================================
  // DEVELOPMENT ONLY - DUMMY ACCOUNTS
  // ============================================

  private readonly dummyAccounts: TenantAccount[] = [
    {
      organizationName: 'Acme Technologies',
      workspace: 'acme-tech',
      fullName: 'Rahul Sharma',
      email: 'admin@acme.com',
      password: 'Tenant@123'
    }
  ];


  // ============================================
  // LOGIN REACTIVE FORM
  // ============================================

  readonly loginForm = this.fb.nonNullable.group({

    workspace: [
      '',
      [
        Validators.required,
        Validators.pattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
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


  // ============================================
  // REGISTRATION REACTIVE FORM
  // ============================================

  readonly registrationForm = this.fb.nonNullable.group({

    organizationName: [
      '',
      [
        Validators.required,
        whitespaceValidator
      ]
    ],

    workspace: [
      '',
      [
        Validators.required,
        Validators.minLength(3),
        Validators.maxLength(63),
        Validators.pattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      ]
    ],

    fullName: [
      '',
      [
        Validators.required,
        whitespaceValidator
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
        Validators.required,
        Validators.minLength(8)
      ]
    ],

    confirmPassword: [
      '',
      [
        Validators.required
      ]
    ]

  }, {
    validators: passwordMatchValidator
  });


  // ============================================
  // SWITCH BETWEEN LOGIN AND REGISTRATION
  // ============================================

  openRegistration(): void {

    if (this.isLoggingIn()) {
      return;
    }

    this.clearMessages();

    this.showLoginPassword.set(false);

    this.showRegistration.set(true);

  }


  openLogin(): void {

    if (this.isRegistering()) {
      return;
    }

    this.clearMessages();

    this.showRegistrationPassword.set(false);

    this.showConfirmPassword.set(false);

    this.showRegistration.set(false);

  }


  // ============================================
  // PASSWORD VISIBILITY
  // ============================================

  toggleLoginPassword(): void {

    this.showLoginPassword.update(value => !value);

  }


  toggleRegistrationPassword(): void {

    this.showRegistrationPassword.update(value => !value);

  }


  toggleConfirmPassword(): void {

    this.showConfirmPassword.update(value => !value);

  }


  // ============================================
  // VALIDATION HELPERS
  // ============================================

  isLoginFieldInvalid(
    field: keyof typeof this.loginForm.controls
  ): boolean {

    const control = this.loginForm.controls[field];

    return control.invalid &&
      (control.touched || control.dirty);

  }


  isRegistrationFieldInvalid(
    field: keyof typeof this.registrationForm.controls
  ): boolean {

    const control = this.registrationForm.controls[field];

    return control.invalid &&
      (control.touched || control.dirty);

  }


  hasPasswordMismatch(): boolean {

    const confirmPassword =
      this.registrationForm.controls.confirmPassword;

    return this.registrationForm.hasError('passwordMismatch') &&
      (confirmPassword.touched || confirmPassword.dirty);

  }


  // ============================================
  // VALIDATION ERROR MESSAGES
  // ============================================

  getLoginError(
    field: keyof typeof this.loginForm.controls
  ): string {

    const control = this.loginForm.controls[field];

    if (control.hasError('required')) {
      return 'This field is required.';
    }

    if (control.hasError('email')) {
      return 'Enter a valid email address.';
    }

    if (control.hasError('pattern')) {
      return 'Use lowercase letters, numbers and hyphens.';
    }

    return '';

  }


  getRegistrationError(
    field: keyof typeof this.registrationForm.controls
  ): string {

    const control = this.registrationForm.controls[field];

    if (
      control.hasError('required') ||
      control.hasError('whitespace')
    ) {
      return 'This field is required.';
    }

    if (control.hasError('email')) {
      return 'Enter a valid email address.';
    }

    if (control.hasError('pattern')) {
      return 'Use lowercase letters, numbers and hyphens.';
    }

    if (control.hasError('minlength')) {

      if (field === 'password') {
        return 'Password must contain at least 8 characters.';
      }

      if (field === 'workspace') {
        return 'Workspace must contain at least 3 characters.';
      }

    }

    if (control.hasError('maxlength')) {
      return 'Workspace cannot exceed 63 characters.';
    }

    return '';

  }


  // ============================================
  // LOGIN SUBMISSION
  // ============================================

  async onLogin(): Promise<void> {

    if (this.isLoggingIn()) {
      return;
    }

    this.clearMessages();

    if (this.loginForm.invalid) {

      this.loginForm.markAllAsTouched();

      return;

    }

    this.isLoggingIn.set(true);

    const {
      workspace,
      email,
      password
    } = this.loginForm.getRawValue();

    try {

      // Simulate an API request.
      await this.simulateRequest();

      const account = this.dummyAccounts.find(user =>
        user.workspace === workspace.trim() &&
        user.email.toLowerCase() === email.trim().toLowerCase() &&
        user.password === password
      );

      if (!account) {

        this.loginError.set(
          'Invalid workspace, email address or password.'
        );

        return;

      }

      this.loginSuccess.set('Login successful.');

      // Temporary tenant dashboard redirection.
      const navigated = await this.router.navigate([
        '/workspace/dashboard'
      ]);

      if (!navigated) {

        this.loginSuccess.set('');

        this.loginError.set(
          'Login verified, but dashboard navigation was unsuccessful.'
        );

      } else {

        this.loginForm.reset();

        this.showLoginPassword.set(false);

      }

    } catch {

      this.loginSuccess.set('');

      this.loginError.set(
        'Unable to complete login. Please try again.'
      );

    } finally {

      this.isLoggingIn.set(false);

    }

  }


  // ============================================
  // ORGANIZATION REGISTRATION
  // ============================================

  async onRegister(): Promise<void> {

    if (this.isRegistering()) {
      return;
    }

    this.registrationError.set('');

    if (this.registrationForm.invalid) {

      this.registrationForm.markAllAsTouched();

      return;

    }

    this.isRegistering.set(true);

    const {
      organizationName,
      workspace,
      fullName,
      email,
      password
    } = this.registrationForm.getRawValue();

    try {

      // Simulate an API request.
      await this.simulateRequest();

      const workspaceExists = this.dummyAccounts.some(
        account => account.workspace === workspace.trim()
      );

      if (workspaceExists) {

        this.registrationError.set(
          'This workspace name is already registered.'
        );

        return;

      }

      // Temporary in-memory registration.
      this.dummyAccounts.push({
        organizationName: organizationName.trim(),
        workspace: workspace.trim(),
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        password
      });

      // Reset registration form.
      this.registrationForm.reset();

      this.showRegistrationPassword.set(false);

      this.showConfirmPassword.set(false);

      // Prefill login credentials except password.
      this.loginForm.reset({
        workspace: workspace.trim(),
        email: email.trim().toLowerCase(),
        password: '',
        rememberMe: false
      });

      this.showRegistration.set(false);

      this.loginSuccess.set(
        'Organization created successfully. Please sign in.'
      );

    } catch {

      this.registrationError.set(
        'Unable to create organization. Please try again.'
      );

    } finally {

      this.isRegistering.set(false);

    }

  }


  // ============================================
  // ADMIN LOGIN NAVIGATION
  // ============================================

  async openAdminLogin(): Promise<void> {

    if (this.isLoggingIn()) {
      return;
    }

    try {

      const navigated = await this.router.navigate([
        '/admin/login'
      ]);

      if (!navigated) {

        this.loginError.set(
          'Administrator login route is not available.'
        );

      }

    } catch {

      this.loginError.set(
        'Administrator login route is not available.'
      );

    }

  }


  // ============================================
  // FORGOT PASSWORD
  // ============================================

  forgotPassword(): void {

    this.clearMessages();

    this.loginError.set(
      'Password reset is not available in development mode.'
    );

  }


  // ============================================
  // COMMON HELPERS
  // ============================================

  private clearMessages(): void {

    this.loginError.set('');

    this.loginSuccess.set('');

    this.registrationError.set('');

  }


  private simulateRequest(): Promise<void> {

    return new Promise(resolve => {

      setTimeout(resolve, 700);

    });

  }

}
